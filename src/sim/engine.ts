import { evaluateSafeFormula, validateSafeFormula } from './expr.ts';
import { SeededRandom, drawEmpiricalValue, sampleDistribution } from './prng.ts';
import type {
  ActiveTransit,
  AssignNode,
  AttributeValue,
  BatchNode,
  CustomNode,
  DecideNode,
  DisbatchNode,
  EdgePort,
  EntityRecord,
  EntityTypeStats,
  HoldNode,
  InputNode,
  ModelValidationIssue,
  NodeRuntimeStats,
  NumberType,
  OutputNode,
  PickupNode,
  ProcessNode,
  QueueDiscipline,
  ResourceRuntimeStats,
  SimEdge,
  SimEntity,
  SimEvent,
  SimModel,
  SimNode,
  SimSnapshot,
  TimeSeriesPoint,
  TraceEntry,
  VariableNode,
} from './types.ts';

function formatNumericByType(val: number, numberType?: NumberType): number {
  if (!Number.isFinite(val)) return 0;
  if (numberType === 'integer') return Math.round(val);
  return Math.round(val * 10000) / 10000;
}

interface QueuedEntry {
  entityId: number;
  enqueuedAt: number;
  orderSeq: number;
  groupKey?: string;
}

interface ActiveServiceEntry {
  entityId: number;
  startedAt: number;
  duration: number;
}

const MAX_TRACE_ENTRIES = 280;
const MAX_TIMESERIES_POINTS = 160;
const MAX_TRANSITS = 45;

export function validateModel(model: SimModel): ModelValidationIssue[] {
  const issues: ModelValidationIssue[] = [];
  const inputNodes = model.nodes.filter((n) => n.type === 'input');
  const outputNodes = model.nodes.filter((n) => n.type === 'output');
  const resourceIds = new Set(model.resources.map((r) => r.id));
  const holdIds = new Set(
    model.nodes.filter((n) => n.type === 'hold').map((n) => n.id)
  );

  if (inputNodes.length === 0) {
    issues.push({
      severity: 'error',
      message: '模型至少需要一个 Input (创建) 模块来生成实体。',
    });
  }
  if (outputNodes.length === 0) {
    issues.push({
      severity: 'warning',
      message: '建议添加至少一个 Output (离开) 模块以统计系统吞吐与周期时间。',
    });
  }

  for (const node of model.nodes) {
    const outgoing = model.edges.filter((e) => e.sourceId === node.id);
    if (
      node.type !== 'output' &&
      !(node.type === 'hold' && node.config.mode === 'wait-for-pickup') &&
      outgoing.length === 0
    ) {
      issues.push({
        severity: 'warning',
        nodeId: node.id,
        message: `模块「${node.name}」没有下游连线，实体到达后将滞留。`,
      });
    }
    if (node.type === 'process') {
      const needsRes =
        node.config.action === 'seize-delay' ||
        node.config.action === 'seize-delay-release' ||
        node.config.action === 'delay-release';
      if (needsRes && node.config.resources.length === 0) {
        issues.push({
          severity: 'warning',
          nodeId: node.id,
          message: `处理模块「${node.name}」选择了 ${node.config.action}，但尚未绑定资源。`,
        });
      }
      for (const req of node.config.resources) {
        if (!resourceIds.has(req.resourceId)) {
          issues.push({
            severity: 'error',
            nodeId: node.id,
            message: `处理模块「${node.name}」引用了不存在的资源。`,
          });
        }
      }
    }
    if (node.type === 'pickup') {
      if (!node.config.targetHoldNodeId || !holdIds.has(node.config.targetHoldNodeId)) {
        issues.push({
          severity: 'warning',
          nodeId: node.id,
          message: `拾取模块「${node.name}」尚未关联有效的 Hold 排队队列。`,
        });
      }
    }
    if (
      node.type === 'hold' &&
      node.config.mode === 'resource-available' &&
      (!node.config.resourceId || !resourceIds.has(node.config.resourceId))
    ) {
      issues.push({
        severity: 'warning',
        nodeId: node.id,
        message: `暂存模块「${node.name}」处于资源监控模式，但未选择有效资源。`,
      });
    }
    const modelAttrVars: string[] = ['attr.priority', 'attr_priority', 'priority'];
    for (const mn of model.nodes) {
      if (mn.type === 'input') {
        for (const ia of mn.config.initialAttributes) {
          const k = ia.key.trim();
          if (k) {
            modelAttrVars.push(`attr.${k}`, `attr_${k}`, k);
          }
        }
      } else if (mn.type === 'assign') {
        for (const r of mn.config.assignments) {
          if (r.target === 'attribute' && r.key.trim()) {
            const k = r.key.trim();
            modelAttrVars.push(`attr.${k}`, `attr_${k}`, k);
          }
        }
      } else if (mn.type === 'custom') {
        for (const st of mn.config.statements) {
          if (st.targetType === 'attribute' && st.targetKey.trim()) {
            const k = st.targetKey.trim();
            modelAttrVars.push(`attr.${k}`, `attr_${k}`, k);
          }
        }
      }
    }

    const baseFormulaVars = [
      'clock',
      'wip',
      'created',
      'disposed',
      'arrivals',
      'entityId',
      'entityWait',
      'waitTime',
      'entityService',
      'entityAge',
      'cycleTime',
      'batchSize',
      'queueLen',
      ...(model.variables ?? []).map((v) => v.name),
      ...modelAttrVars,
    ];

    const checkDist = (
      dist: { type: string; formula?: string; empirical?: { values: number[] } } | undefined,
      contextLabel: string
    ) => {
      if (!dist) return;
      if (dist.type === 'formula') {
        const err = validateSafeFormula(dist.formula || '', baseFormulaVars, {
          allowUnknownAttr: true,
        });
        if (err) {
          issues.push({
            severity: 'error',
            nodeId: node.id,
            message: `${contextLabel}公式错误: ${err}`,
          });
        }
      } else if (dist.type === 'empirical' && (!dist.empirical || dist.empirical.values.length === 0)) {
        issues.push({
          severity: 'warning',
          nodeId: node.id,
          message: `${contextLabel}尚未导入有效的实测数值数据。`,
        });
      }
    };

    if (node.type === 'input') {
      checkDist(node.config.arrivalDist, `输入模块「${node.name}」到达间隔`);
      for (const ia of node.config.initialAttributes) {
        if (ia.valueType === 'distribution') {
          checkDist(ia.dist, `输入模块「${node.name}」属性(${ia.key})`);
        } else if (ia.valueType === 'formula') {
          const err = validateSafeFormula(ia.expression || '', baseFormulaVars, {
            allowUnknownAttr: true,
          });
          if (err) {
            issues.push({
              severity: 'error',
              nodeId: node.id,
              message: `输入模块「${node.name}」属性(${ia.key})公式错误: ${err}`,
            });
          }
        } else if (
          ia.valueType === 'empirical' &&
          (!ia.empirical || ia.empirical.values.length === 0)
        ) {
          issues.push({
            severity: 'warning',
            nodeId: node.id,
            message: `输入模块「${node.name}」属性(${ia.key})尚未导入有效的实测数据。`,
          });
        }
      }
    }
    if (node.type === 'process' && node.config.delaySource === 'distribution') {
      checkDist(node.config.delayDist, `处理模块「${node.name}」耗时`);
    }
    if (node.type === 'assign') {
      for (const ar of node.config.assignments) {
        if (ar.operator === 'sample') {
          checkDist(ar.dist, `赋值模块「${node.name}」(${ar.key})`);
        } else if (ar.operator === 'formula') {
          const err = validateSafeFormula(ar.expression || '', baseFormulaVars, {
            allowUnknownAttr: true,
          });
          if (err) {
            issues.push({
              severity: 'error',
              nodeId: node.id,
              message: `赋值模块「${node.name}」(${ar.key})公式错误: ${err}`,
            });
          }
        } else if (
          ar.operator === 'empirical' &&
          (!ar.empirical || ar.empirical.values.length === 0)
        ) {
          issues.push({
            severity: 'warning',
            nodeId: node.id,
            message: `赋值模块「${node.name}」(${ar.key})尚未导入有效的实测数据。`,
          });
        }
      }
    }
    if (node.type === 'decide') {
      if (node.config.mode === 'formula') {
        const err = validateSafeFormula(node.config.formulaExpression || '', baseFormulaVars, {
          allowUnknownAttr: true,
        });
        if (err) {
          issues.push({
            severity: 'error',
            nodeId: node.id,
            message: `分流模块「${node.name}」判断公式错误: ${err}`,
          });
        }
      } else if (
        node.config.mode === 'empirical' &&
        (!node.config.empiricalData || node.config.empiricalData.values.length === 0)
      ) {
        issues.push({
          severity: 'warning',
          nodeId: node.id,
          message: `分流模块「${node.name}」尚未导入实测分流数据。`,
        });
      }
    }
    if (node.type === 'batch') {
      if (node.config.rule === 'formula') {
        const err = validateSafeFormula(node.config.matchFormula || '', baseFormulaVars, {
          allowUnknownAttr: true,
        });
        if (err) {
          issues.push({
            severity: 'error',
            nodeId: node.id,
            message: `打包模块「${node.name}」分组公式错误: ${err}`,
          });
        }
      } else if (
        node.config.rule === 'empirical' &&
        (!node.config.matchEmpirical || node.config.matchEmpirical.values.length === 0)
      ) {
        issues.push({
          severity: 'warning',
          nodeId: node.id,
          message: `打包模块「${node.name}」尚未导入有效的实测分组数据。`,
        });
      }
    }
    if (node.type === 'disbatch' && node.config.mode === 'duplicate') {
      const dMode =
        node.config.duplicateMode ??
        (node.config.duplicateFormula?.trim() ? 'formula' : 'count');
      if (dMode === 'formula' && node.config.duplicateFormula?.trim()) {
        const err = validateSafeFormula(node.config.duplicateFormula, baseFormulaVars, {
          allowUnknownAttr: true,
        });
        if (err) {
          issues.push({
            severity: 'error',
            nodeId: node.id,
            message: `拆包模块「${node.name}」复制份数公式错误: ${err}`,
          });
        }
      } else if (
        dMode === 'empirical' &&
        (!node.config.duplicateEmpirical || node.config.duplicateEmpirical.values.length === 0)
      ) {
        issues.push({
          severity: 'warning',
          nodeId: node.id,
          message: `拆包模块「${node.name}」尚未导入有效的复制份数实测数据。`,
        });
      }
    }
    if (node.type === 'hold') {
      if (node.config.mode === 'formula') {
        const err = validateSafeFormula(node.config.releaseFormula || '', baseFormulaVars, {
          allowUnknownAttr: true,
        });
        if (err) {
          issues.push({
            severity: 'error',
            nodeId: node.id,
            message: `暂存模块「${node.name}」放行公式错误: ${err}`,
          });
        }
      } else if (
        node.config.mode === 'empirical' &&
        (!node.config.releaseEmpirical || node.config.releaseEmpirical.values.length === 0)
      ) {
        issues.push({
          severity: 'warning',
          nodeId: node.id,
          message: `暂存模块「${node.name}」尚未导入有效的实测放行数据。`,
        });
      }
    }
    if (node.type === 'pickup') {
      const pMode =
        node.config.dwellMode ?? (node.config.dwellFormula?.trim() ? 'formula' : 'fixed');
      if (pMode === 'formula' && node.config.dwellFormula?.trim()) {
        const err = validateSafeFormula(node.config.dwellFormula, baseFormulaVars, {
          allowUnknownAttr: true,
        });
        if (err) {
          issues.push({
            severity: 'error',
            nodeId: node.id,
            message: `拾取模块「${node.name}」停靠耗时公式错误: ${err}`,
          });
        }
      } else if (
        pMode === 'empirical' &&
        (!node.config.dwellEmpirical || node.config.dwellEmpirical.values.length === 0)
      ) {
        issues.push({
          severity: 'warning',
          nodeId: node.id,
          message: `拾取模块「${node.name}」尚未导入有效的停靠耗时实测数据。`,
        });
      }
    }

    if (node.type === 'variable') {
      for (const rule of node.config.rules) {
        if (!rule.variableName.trim()) {
          issues.push({
            severity: 'warning',
            nodeId: node.id,
            message: `变量模块「${node.name}」存在未指定变量名的更新规则。`,
          });
        } else if (rule.operator === 'formula' && rule.expression) {
          const err = validateSafeFormula(rule.expression, baseFormulaVars, {
            allowUnknownAttr: true,
          });
          if (err) {
            issues.push({
              severity: 'error',
              nodeId: node.id,
              message: `变量模块「${node.name}」公式错误: ${err}`,
            });
          }
        } else if (
          rule.operator === 'empirical' &&
          (!rule.empirical || rule.empirical.values.length === 0)
        ) {
          issues.push({
            severity: 'warning',
            nodeId: node.id,
            message: `变量模块「${node.name}」(${rule.variableName}) 尚未导入有效的实测数据。`,
          });
        }
      }
    }
    if (node.type === 'custom') {
      const localVars = [...baseFormulaVars];
      for (const stmt of node.config.statements) {
        const key = stmt.targetKey.trim();
        if (!key) continue;
        if (stmt.mode === 'empirical') {
          if (!stmt.empirical || stmt.empirical.values.length === 0) {
            issues.push({
              severity: 'warning',
              nodeId: node.id,
              message: `自定义函数「${node.name}」(${key}) 尚未导入有效的实测数据。`,
            });
          }
        } else {
          const err = validateSafeFormula(stmt.expression, localVars, {
            allowUnknownAttr: true,
          });
          if (err) {
            issues.push({
              severity: 'error',
              nodeId: node.id,
              message: `自定义函数「${node.name}」(${key}) 公式错误: ${err}`,
            });
          }
        }
        if (stmt.targetType === 'variable') {
          localVars.push(key);
        } else {
          localVars.push(`attr.${key}`, `attr_${key}`, key);
        }
      }
      if (node.config.delayMode === 'empirical') {
        if (!node.config.delayEmpirical || node.config.delayEmpirical.values.length === 0) {
          issues.push({
            severity: 'warning',
            nodeId: node.id,
            message: `自定义函数「${node.name}」延时尚未导入有效的实测数据。`,
          });
        }
      } else if (node.config.delayExpression.trim()) {
        const err = validateSafeFormula(node.config.delayExpression, localVars, {
          allowUnknownAttr: true,
        });
        if (err) {
          issues.push({
            severity: 'error',
            nodeId: node.id,
            message: `自定义函数「${node.name}」延时公式错误: ${err}`,
          });
        }
      }
    }
  }
  return issues;
}

export class DiscreteEventEngine {
  private model: SimModel;
  private rng: SeededRandom;
  private arrivalRngs: Map<string, SeededRandom> = new Map();
  private nodeMap: Map<string, SimNode>;
  private outgoingMap: Map<string, SimEdge[]>;

  private clock = 0;
  private lastIntegralTime = 0;
  private nextEventSeq = 1;
  private nextEntityId = 1;
  private nextQueueSeq = 1;
  private nextTraceId = 1;
  private eventsProcessed = 0;
  private isComplete = false;

  private fel: SimEvent[] = [];
  private arrivalCounts: Map<string, number> = new Map();
  private entities: Map<number, SimEntity> = new Map();
  private activeEntityIds: Set<number> = new Set();

  private queues: Map<string, QueuedEntry[]> = new Map();
  private inService: Map<string, ActiveServiceEntry[]> = new Map();

  private nodeStats: Map<string, NodeRuntimeStats> = new Map();
  private resourceStats: Map<string, ResourceRuntimeStats> = new Map();
  private entityTypeStats: Map<string, EntityTypeStats> = new Map();
  private globalVars: Map<string, number> = new Map();
  private varNumberTypes: Map<string, NumberType> = new Map();
  private empiricalCursors: Map<string, { index: number }> = new Map();
  private entityVisitCounts: Map<number, number> = new Map();
  private entityOutputInfo: Map<number, { nodeId: string; nodeName: string }> = new Map();
  private skipEntityRecords: boolean;

  private createdCount = 0;
  private disposedCount = 0;
  private totalCycleTime = 0;
  private totalDisposedWaitTime = 0;
  private totalDisposedServiceTime = 0;
  private maxSystemQueue = 0;

  private trace: TraceEntry[] = [];
  private recentTransits: ActiveTransit[] = [];
  private timeSeries: TimeSeriesPoint[] = [];
  private lastSampledClock = -Infinity;

  constructor(model: SimModel, options?: { skipEntityRecords?: boolean }) {
    this.model = structuredClone(model);
    this.skipEntityRecords = Boolean(options?.skipEntityRecords);
    this.rng = new SeededRandom(this.model.settings.seed);
    this.nodeMap = new Map(this.model.nodes.map((n) => [n.id, n]));
    this.outgoingMap = new Map();

    for (const edge of this.model.edges) {
      const list = this.outgoingMap.get(edge.sourceId) ?? [];
      list.push(edge);
      this.outgoingMap.set(edge.sourceId, list);
    }

    for (const node of this.model.nodes) {
      this.queues.set(node.id, []);
      this.inService.set(node.id, []);
      this.nodeStats.set(node.id, {
        nodeId: node.id,
        entries: 0,
        exits: 0,
        currentQueue: 0,
        maxQueue: 0,
        queueArea: 0,
        avgQueueLength: 0,
        currentInService: 0,
        totalWaitTime: 0,
        avgWaitTime: 0,
        maxWaitTime: 0,
        totalServiceTime: 0,
        avgServiceTime: 0,
        trueCount: 0,
        falseCount: 0,
        batchesFormed: 0,
        unpackedCount: 0,
        pickedUpCount: 0,
        queuedEntityIds: [],
        inServiceEntityIds: [],
      });
    }

    for (const res of this.model.resources) {
      this.resourceStats.set(res.id, {
        resourceId: res.id,
        name: res.name,
        capacity: Math.max(1, Math.floor(res.capacity)),
        busy: 0,
        busyArea: 0,
        utilization: 0,
        totalSeizes: 0,
        totalReleases: 0,
        color: res.color,
      });
    }

    for (const v of this.model.variables ?? []) {
      const key = v.name.trim();
      if (key) {
        const nType: NumberType = v.numberType === 'integer' ? 'integer' : 'decimal';
        this.varNumberTypes.set(key, nType);
        const initVal = Number.isFinite(v.initialValue) ? v.initialValue : 0;
        this.globalVars.set(key, formatNumericByType(initVal, nType));
      }
    }

    // Seed initial arrival events for Input nodes and periodic ticks for clock-interval Hold nodes
    for (const node of this.model.nodes) {
      if (node.type === 'input') {
        let h = this.model.settings.seed * 2654435761;
        for (let i = 0; i < node.id.length; i++) {
          h = Math.imul(h ^ node.id.charCodeAt(i), 2246822519) >>> 0;
        }
        this.arrivalRngs.set(node.id, new SeededRandom(h || 1));
        this.arrivalCounts.set(node.id, 0);
        const firstTime = Math.max(0, node.config.firstCreation || 0);
        const maxArr = node.config.maxArrivals;
        if (
          firstTime <= this.model.settings.horizon &&
          (maxArr === null || maxArr > 0)
        ) {
          this.scheduleEvent({
            time: firstTime,
            type: 'ARRIVAL',
            nodeId: node.id,
          });
        }
      } else if (node.type === 'hold' && node.config.mode === 'clock-interval') {
        const interval = Math.max(0.05, Number(node.config.interval) || 10);
        if (interval <= this.model.settings.horizon) {
          this.scheduleEvent({
            time: interval,
            type: 'HOLD_TICK',
            nodeId: node.id,
          });
        }
      }
    }

    this.recordTimeSeriesSample(true);
  }

  private getEmpiricalCursor(key: string): { index: number } {
    let ref = this.empiricalCursors.get(key);
    if (!ref) {
      ref = { index: 0 };
      this.empiricalCursors.set(key, ref);
    }
    return ref;
  }

  public getClock(): number {
    return this.clock;
  }

  public isDone(): boolean {
    return this.isComplete;
  }

  public peekNextEventTime(): number | null {
    return this.fel.length > 0 ? this.fel[0].time : null;
  }

  private scheduleEvent(ev: Omit<SimEvent, 'seq'>): void {
    const full: SimEvent = {
      ...ev,
      seq: this.nextEventSeq++,
    };
    let lo = 0;
    let hi = this.fel.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const cur = this.fel[mid];
      if (
        cur.time < full.time ||
        (cur.time === full.time && cur.seq < full.seq)
      ) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    this.fel.splice(lo, 0, full);
  }

  private updateTimeWeightedStats(newClock: number): void {
    const dt = newClock - this.lastIntegralTime;
    if (dt <= 0) return;

    for (const stat of this.resourceStats.values()) {
      stat.busyArea += stat.busy * dt;
      stat.utilization =
        newClock > 0 ? stat.busyArea / (stat.capacity * newClock) : 0;
    }

    let totalQ = 0;
    for (const [nodeId, stat] of this.nodeStats.entries()) {
      const q = this.queues.get(nodeId)?.length ?? 0;
      totalQ += q;
      stat.queueArea += q * dt;
      stat.avgQueueLength = newClock > 0 ? stat.queueArea / newClock : 0;
    }
    if (totalQ > this.maxSystemQueue) {
      this.maxSystemQueue = totalQ;
    }

    this.lastIntegralTime = newClock;
  }

  private trackSystemQueuePeak(): void {
    let totalQ = 0;
    for (const q of this.queues.values()) {
      totalQ += q.length;
    }
    if (totalQ > this.maxSystemQueue) {
      this.maxSystemQueue = totalQ;
    }
  }

  private pushTrace(
    category: TraceEntry['category'],
    entity: SimEntity,
    node: SimNode,
    message: string
  ): void {
    this.trace.unshift({
      id: this.nextTraceId++,
      time: this.clock,
      category,
      entityId: entity.id,
      entityType: entity.entityType,
      nodeId: node.id,
      nodeName: node.name,
      message,
    });
    if (this.trace.length > MAX_TRACE_ENTRIES) {
      this.trace.length = MAX_TRACE_ENTRIES;
    }
  }

  private ensureEntityTypeStats(
    entityType: string,
    color: string
  ): EntityTypeStats {
    let entry = this.entityTypeStats.get(entityType);
    if (!entry) {
      entry = {
        entityType,
        color,
        created: 0,
        disposed: 0,
        totalCycleTime: 0,
        avgCycleTime: 0,
        minCycleTime: Infinity,
        maxCycleTime: 0,
        totalWaitTime: 0,
        avgWaitTime: 0,
        totalServiceTime: 0,
        avgServiceTime: 0,
      };
      this.entityTypeStats.set(entityType, entry);
    }
    return entry;
  }

  private recordTimeSeriesSample(force = false): void {
    const sampleStep = Math.max(0.05, this.model.settings.horizon / 120);
    if (!force && this.clock - this.lastSampledClock < sampleStep) return;

    let totalQueue = 0;
    for (const q of this.queues.values()) {
      totalQueue += q.length;
    }
    if (totalQueue > this.maxSystemQueue) {
      this.maxSystemQueue = totalQueue;
    }

    let utilSum = 0;
    let resCount = 0;
    const resourceUtils: Record<string, number> = {};
    for (const [resId, r] of this.resourceStats.entries()) {
      const utilPct = Number((r.utilization * 100).toFixed(2));
      resourceUtils[resId] = utilPct;
      utilSum += r.utilization;
      resCount++;
    }

    this.timeSeries.push({
      time: Number(this.clock.toFixed(3)),
      wip: this.activeEntityIds.size,
      completed: this.disposedCount,
      totalQueue,
      avgUtilization: resCount > 0 ? utilSum / resCount : 0,
      throughput:
        this.clock > 0 ? Number((this.disposedCount / this.clock).toFixed(4)) : 0,
      avgCycleTime:
        this.disposedCount > 0
          ? Number((this.totalCycleTime / this.disposedCount).toFixed(3))
          : 0,
      variables: Object.fromEntries(this.globalVars.entries()),
      resourceUtils,
    });

    if (this.timeSeries.length > MAX_TIMESERIES_POINTS) {
      this.timeSeries.shift();
    }
    this.lastSampledClock = this.clock;
  }

  public stepEvent(): boolean {
    if (this.isComplete) return false;
    if (this.eventsProcessed >= this.model.settings.maxEvents) {
      this.updateTimeWeightedStats(this.clock);
      this.isComplete = true;
      this.recordTimeSeriesSample(true);
      return false;
    }

    const next = this.fel[0];
    if (!next || next.time > this.model.settings.horizon) {
      this.updateTimeWeightedStats(this.model.settings.horizon);
      this.clock = this.model.settings.horizon;
      this.isComplete = true;
      this.recordTimeSeriesSample(true);
      return false;
    }

    this.fel.shift();
    this.updateTimeWeightedStats(next.time);
    this.clock = next.time;
    this.eventsProcessed++;

    this.dispatchEvent(next);
    this.evaluateScanHoldNodes();
    this.trackSystemQueuePeak();
    this.recordTimeSeriesSample(false);

    if (
      this.fel.length === 0 ||
      this.eventsProcessed >= this.model.settings.maxEvents
    ) {
      if (this.fel.length === 0) {
        this.isComplete = true;
        this.recordTimeSeriesSample(true);
      }
    }

    return true;
  }

  public advanceTo(targetTime: number): number {
    if (this.isComplete) return 0;
    const clampedTarget = Math.min(targetTime, this.model.settings.horizon);
    let processed = 0;

    while (
      !this.isComplete &&
      this.fel.length > 0 &&
      this.fel[0].time <= clampedTarget &&
      this.eventsProcessed < this.model.settings.maxEvents
    ) {
      if (!this.stepEvent()) break;
      processed++;
    }

    if (!this.isComplete && clampedTarget > this.clock) {
      this.updateTimeWeightedStats(clampedTarget);
      this.clock = clampedTarget;
      this.recordTimeSeriesSample(false);
    }

    if (
      this.clock >= this.model.settings.horizon ||
      this.eventsProcessed >= this.model.settings.maxEvents
    ) {
      this.updateTimeWeightedStats(this.clock);
      this.isComplete = true;
      this.recordTimeSeriesSample(true);
    }

    this.recentTransits = this.recentTransits.filter(
      (t) => this.clock <= t.startTime + t.duration + 0.01
    );

    return processed;
  }

  public runToEnd(): SimSnapshot {
    while (!this.isComplete) {
      if (!this.stepEvent()) break;
    }
    return this.getSnapshot();
  }

  private dispatchEvent(event: SimEvent): void {
    const node = this.nodeMap.get(event.nodeId);
    if (!node) return;

    switch (event.type) {
      case 'ARRIVAL':
        if (node.type === 'input') {
          this.handleArrival(node);
        }
        break;
      case 'ENTER_NODE': {
        if (event.entityId == null) return;
        const entity = this.entities.get(event.entityId);
        if (!entity) return;
        this.handleEnterNode(node, entity);
        break;
      }
      case 'END_DELAY': {
        if (event.entityId == null || node.type !== 'process') return;
        const entity = this.entities.get(event.entityId);
        if (!entity) return;
        this.handleEndDelay(node, entity);
        break;
      }
      case 'HOLD_TICK': {
        if (node.type !== 'hold') return;
        this.handleHoldClockTick(node);
        break;
      }
      case 'END_PICKUP': {
        if (event.entityId == null || node.type !== 'pickup') return;
        const entity = this.entities.get(event.entityId);
        if (!entity) return;
        this.handleFinishPickup(node, entity);
        break;
      }
      case 'END_CUSTOM': {
        if (event.entityId == null || node.type !== 'custom') return;
        const entity = this.entities.get(event.entityId);
        if (!entity) return;
        this.handleFinishCustom(node, entity);
        break;
      }
    }
  }

  private handleArrival(node: InputNode): void {
    const cfg = node.config;
    const countSoFar = this.arrivalCounts.get(node.id) ?? 0;
    if (cfg.maxArrivals !== null && countSoFar >= cfg.maxArrivals) {
      return;
    }

    const batchSize = Math.max(1, Math.floor(cfg.batchSize || 1));
    const stat = this.nodeStats.get(node.id)!;
    const nodeRng = this.arrivalRngs.get(node.id) ?? this.rng;

    const nextCount = countSoFar + 1;
    for (let i = 0; i < batchSize; i++) {
      const attrs: Record<string, AttributeValue> = {};
      for (const init of cfg.initialAttributes) {
        const key = init.key.trim();
        if (!key) continue;
        if (init.valueType === 'distribution' && init.dist) {
          const sampled = sampleDistribution(init.dist, nodeRng, {
            formulaVars: this.buildFormulaContext(undefined, {
              arrivals: nextCount,
              ...this.numericAttrsToFormulaMap(attrs),
            }),
            empiricalCursorRef: this.getEmpiricalCursor(`${node.id}:init:${init.id}`),
          });
          attrs[key] =
            init.numberType === 'integer'
              ? Math.round(sampled)
              : Number(sampled.toFixed(3));
        } else if (init.valueType === 'formula' && init.expression?.trim()) {
          try {
            const val = evaluateSafeFormula(
              init.expression,
              this.buildFormulaContext(undefined, {
                arrivals: nextCount,
                ...this.numericAttrsToFormulaMap(attrs),
              }),
              { allowUnknownAttr: true, rng: nodeRng }
            );
            attrs[key] = formatNumericByType(val, init.numberType);
          } catch {
            attrs[key] = 0;
          }
        } else if (init.valueType === 'empirical') {
          const val = drawEmpiricalValue(
            init.empirical,
            nodeRng,
            this.getEmpiricalCursor(`${node.id}:init:${init.id}`)
          );
          attrs[key] = formatNumericByType(val, init.numberType);
        } else if (init.valueType === 'number') {
          const parsed = Number(init.value);
          attrs[key] = Number.isFinite(parsed)
            ? formatNumericByType(parsed, init.numberType)
            : 0;
        } else {
          attrs[key] = String(init.value ?? '');
        }
      }

      const entity: SimEntity = {
        id: this.nextEntityId++,
        entityType: cfg.entityType || '实体',
        color: cfg.entityColor || '#2563EB',
        createdAt: this.clock,
        currentNodeId: node.id,
        attributes: attrs,
        heldResources: {},
        totalWaitTime: 0,
        totalServiceTime: 0,
      };

      this.entities.set(entity.id, entity);
      this.activeEntityIds.add(entity.id);
      this.entityVisitCounts.set(entity.id, 1);
      this.createdCount++;
      stat.entries++;
      stat.exits++;

      const typeStat = this.ensureEntityTypeStats(
        entity.entityType,
        entity.color
      );
      typeStat.created++;

      this.pushTrace(
        'create',
        entity,
        node,
        `创建实体 #${entity.id} (${entity.entityType})`
      );

      this.routeEntityFrom(node, entity, 'out');
    }

    this.arrivalCounts.set(node.id, nextCount);

    if (cfg.maxArrivals === null || nextCount < cfg.maxArrivals) {
      const interArrival = Math.max(
        1e-6,
        sampleDistribution(cfg.arrivalDist, nodeRng, {
          formulaVars: this.buildFormulaContext(undefined, { arrivals: nextCount }),
          empiricalCursorRef: this.getEmpiricalCursor(`${node.id}:arrival`),
        })
      );
      const nextTime = this.clock + interArrival;
      if (nextTime <= this.model.settings.horizon) {
        this.scheduleEvent({
          time: nextTime,
          type: 'ARRIVAL',
          nodeId: node.id,
        });
      }
    }
  }

  private handleEnterNode(node: SimNode, entity: SimEntity): void {
    entity.currentNodeId = node.id;
    this.entityVisitCounts.set(entity.id, (this.entityVisitCounts.get(entity.id) ?? 0) + 1);
    const stat = this.nodeStats.get(node.id)!;
    stat.entries++;

    switch (node.type) {
      case 'assign':
        this.handleAssign(node, entity);
        break;
      case 'decide':
        this.handleDecide(node, entity);
        break;
      case 'process':
        this.handleEnterProcess(node, entity);
        break;
      case 'batch':
        this.handleEnterBatch(node, entity);
        break;
      case 'disbatch':
        this.handleEnterDisbatch(node, entity);
        break;
      case 'hold':
        this.handleEnterHold(node, entity);
        break;
      case 'pickup':
        this.handleEnterPickup(node, entity);
        break;
      case 'variable':
        this.handleEnterVariable(node, entity);
        break;
      case 'custom':
        this.handleEnterCustom(node, entity);
        break;
      case 'output':
        this.handleOutput(node, entity);
        break;
      case 'input':
        stat.exits++;
        this.routeEntityFrom(node, entity, 'out');
        break;
    }
  }

  private handleAssign(node: AssignNode, entity: SimEntity): void {
    const stat = this.nodeStats.get(node.id)!;
    const changes: string[] = [];

    for (const rule of node.config.assignments) {
      if (rule.target === 'entityType') {
        const nextType = String(rule.value || entity.entityType);
        entity.entityType = nextType;
        this.ensureEntityTypeStats(entity.entityType, entity.color);
        changes.push(`类型=${nextType}`);
      } else if (rule.target === 'entityColor') {
        entity.color = String(rule.value || entity.color);
        changes.push(`颜色=${entity.color}`);
      } else if (rule.key.trim()) {
        const key = rule.key.trim();
        const prevRaw = entity.attributes[key];
        const prevNum =
          typeof prevRaw === 'number' ? prevRaw : Number(prevRaw) || 0;

        if (rule.operator === 'sample' && rule.dist) {
          const rawSampled = sampleDistribution(rule.dist, this.rng, {
            formulaVars: this.buildFormulaContext(entity),
            empiricalCursorRef: this.getEmpiricalCursor(`${node.id}:assign:${rule.id}`),
          });
          const sampled =
            rule.numberType === 'integer'
              ? Math.round(rawSampled)
              : Number(rawSampled.toFixed(3));
          entity.attributes[key] = sampled;
          changes.push(`${key}=${sampled}`);
        } else if (rule.operator === 'formula' && rule.expression?.trim()) {
          try {
            const val = evaluateSafeFormula(
              rule.expression,
              this.buildFormulaContext(entity),
              { allowUnknownAttr: true, rng: this.rng }
            );
            const rounded = formatNumericByType(val, rule.numberType);
            entity.attributes[key] = rounded;
            changes.push(`${key}=${rounded}`);
          } catch {
            // Keep existing value if formula fails at runtime
          }
        } else if (rule.operator === 'empirical') {
          const rawVal = drawEmpiricalValue(
            rule.empirical,
            this.rng,
            this.getEmpiricalCursor(`${node.id}:assign:${rule.id}`)
          );
          const formatted = formatNumericByType(rawVal, rule.numberType);
          entity.attributes[key] = formatted;
          changes.push(`${key}=${formatted}`);
        } else if (rule.operator === 'set') {
          if (rule.valueType === 'number') {
            const numVal = Number(rule.value);
            entity.attributes[key] = Number.isFinite(numVal)
              ? formatNumericByType(numVal, rule.numberType)
              : 0;
          } else {
            entity.attributes[key] = String(rule.value ?? '');
          }
          changes.push(`${key}=${entity.attributes[key]}`);
        } else {
          const operand = Number(rule.value) || 0;
          let nextVal = prevNum;
          if (rule.operator === 'add') nextVal = prevNum + operand;
          if (rule.operator === 'sub') nextVal = prevNum - operand;
          if (rule.operator === 'mul') nextVal = prevNum * operand;
          nextVal = formatNumericByType(nextVal, rule.numberType);
          entity.attributes[key] = nextVal;
          changes.push(`${key}=${nextVal}`);
        }
      }
    }

    this.pushTrace(
      'assign',
      entity,
      node,
      changes.length > 0 ? `赋值: ${changes.join(', ')}` : '通过赋值模块'
    );

    stat.exits++;
    this.routeEntityFrom(node, entity, 'out');
  }

  private handleDecide(node: DecideNode, entity: SimEntity): void {
    const stat = this.nodeStats.get(node.id)!;
    const cfg = node.config;
    let passed = false;
    let reason = '';

    if (cfg.mode === 'probability') {
      const p = Math.max(0, Math.min(100, Number(cfg.probability) || 0)) / 100;
      passed = this.rng.next() < p;
      reason = `概率 ${(p * 100).toFixed(0)}% -> ${passed ? '是(True)' : '否(False)'}`;
    } else if (cfg.mode === 'formula') {
      try {
        const res = evaluateSafeFormula(
          cfg.formulaExpression || '0',
          this.buildFormulaContext(entity),
          { allowUnknownAttr: true, rng: this.rng }
        );
        passed = Math.abs(res) > 1e-9;
        reason = `公式(${cfg.formulaExpression || '0'})=${res.toFixed(2)} -> ${passed ? '是(True)' : '否(False)'}`;
      } catch {
        passed = false;
        reason = `公式异常 -> 否(False)`;
      }
    } else if (cfg.mode === 'empirical') {
      const val = drawEmpiricalValue(
        cfg.empiricalData,
        this.rng,
        this.getEmpiricalCursor(`${node.id}:decide`)
      );
      passed = val > 0;
      reason = `实测样本(${val}) -> ${passed ? '是(True)' : '否(False)'}`;
    } else {
      const attrVal = entity.attributes[cfg.attributeKey];
      const rhsRaw = cfg.compareValue;
      const lhsNum = Number(attrVal);
      const rhsNum = Number(rhsRaw);
      const bothNumeric =
        attrVal !== undefined &&
        attrVal !== '' &&
        rhsRaw !== '' &&
        Number.isFinite(lhsNum) &&
        Number.isFinite(rhsNum);

      switch (cfg.comparator) {
        case '==':
          passed = bothNumeric
            ? lhsNum === rhsNum
            : String(attrVal ?? '') === String(rhsRaw ?? '');
          break;
        case '!=':
          passed = bothNumeric
            ? lhsNum !== rhsNum
            : String(attrVal ?? '') !== String(rhsRaw ?? '');
          break;
        case '>':
          passed = bothNumeric && lhsNum > rhsNum;
          break;
        case '>=':
          passed = bothNumeric && lhsNum >= rhsNum;
          break;
        case '<':
          passed = bothNumeric && lhsNum < rhsNum;
          break;
        case '<=':
          passed = bothNumeric && lhsNum <= rhsNum;
          break;
      }
      reason = `${cfg.attributeKey}(${String(attrVal ?? '空')}) ${cfg.comparator} ${String(rhsRaw)} -> ${passed ? '是(True)' : '否(False)'}`;
    }

    if (passed) {
      stat.trueCount++;
    } else {
      stat.falseCount++;
    }

    this.pushTrace('decide', entity, node, `分流判断: ${reason}`);
    stat.exits++;
    this.routeEntityFrom(node, entity, passed ? 'true' : 'false');
  }

  // ==================== BATCH (打包) ====================
  private handleEnterBatch(node: BatchNode, entity: SimEntity): void {
    const cfg = node.config;
    const targetSize = Math.max(2, Math.floor(cfg.batchSize || 2));
    const queue = this.queues.get(node.id)!;
    const stat = this.nodeStats.get(node.id)!;

    let groupKey = '__any__';
    if (cfg.rule === 'by-attribute' && cfg.matchAttribute.trim()) {
      groupKey = String(entity.attributes[cfg.matchAttribute.trim()] ?? '__empty__');
    } else if (cfg.rule === 'formula' && cfg.matchFormula?.trim()) {
      try {
        const keyNum = evaluateSafeFormula(
          cfg.matchFormula,
          this.buildFormulaContext(entity),
          { allowUnknownAttr: true, rng: this.rng }
        );
        groupKey = String(Math.round(keyNum * 1000) / 1000);
      } catch {
        groupKey = '__err__';
      }
    } else if (cfg.rule === 'empirical') {
      const empVal = drawEmpiricalValue(
        cfg.matchEmpirical,
        this.rng,
        this.getEmpiricalCursor(`${node.id}:batch:rule`)
      );
      groupKey = String(Math.round(empVal * 1000) / 1000);
    }

    queue.push({
      entityId: entity.id,
      enqueuedAt: this.clock,
      orderSeq: this.nextQueueSeq++,
      groupKey,
    });
    stat.currentQueue = queue.length;
    if (queue.length > stat.maxQueue) stat.maxQueue = queue.length;

    const matchingIndices: number[] = [];
    for (let i = 0; i < queue.length; i++) {
      if (queue[i].groupKey === groupKey) {
        matchingIndices.push(i);
        if (matchingIndices.length === targetSize) break;
      }
    }

    if (matchingIndices.length < targetSize) {
      this.pushTrace(
        'batch',
        entity,
        node,
        `进入打包缓冲区 (${matchingIndices.length}/${targetSize}${cfg.rule === 'by-attribute' ? `, 分组=${groupKey}` : ''})`
      );
      return;
    }

    // Pop the matched entries from highest index down to preserve indices
    const pickedEntries: QueuedEntry[] = [];
    for (let i = matchingIndices.length - 1; i >= 0; i--) {
      const [removed] = queue.splice(matchingIndices[i], 1);
      pickedEntries.unshift(removed);
    }
    stat.currentQueue = queue.length;

    const members: SimEntity[] = [];
    for (const entry of pickedEntries) {
      const member = this.entities.get(entry.entityId);
      if (!member) continue;
      const wait = this.clock - entry.enqueuedAt;
      member.totalWaitTime += wait;
      stat.totalWaitTime += wait;
      if (wait > stat.maxWaitTime) stat.maxWaitTime = wait;
      // Member is now contained inside the batch entity, not independently active
      this.activeEntityIds.delete(member.id);
      members.push(member);
    }

    if (members.length === 0) return;

    // Merge attributes according to attributeRule
    const mergedAttrs: Record<string, AttributeValue> = {};
    if (cfg.attributeRule === 'first') {
      Object.assign(mergedAttrs, members[0].attributes);
    } else if (cfg.attributeRule === 'last') {
      Object.assign(mergedAttrs, members[members.length - 1].attributes);
    } else {
      // 'sum': numeric keys summed, string keys taken from first
      for (const m of members) {
        for (const [k, v] of Object.entries(m.attributes)) {
          if (typeof v === 'number') {
            mergedAttrs[k] = Number(
              (((mergedAttrs[k] as number) || 0) + v).toFixed(4)
            );
          } else if (mergedAttrs[k] === undefined) {
            mergedAttrs[k] = v;
          }
        }
      }
    }
    mergedAttrs['batchSize'] = members.length;

    const batchEntity: SimEntity = {
      id: this.nextEntityId++,
      entityType: cfg.representativeType || '打包批次',
      color: cfg.representativeColor || '#0D9488',
      createdAt: members[0].createdAt,
      currentNodeId: node.id,
      attributes: mergedAttrs,
      heldResources: {},
      totalWaitTime: 0,
      totalServiceTime: 0,
      batchedEntities: cfg.batchType === 'temporary' ? members : undefined,
      batchOriginType: 'batch',
    };

    this.entities.set(batchEntity.id, batchEntity);
    this.activeEntityIds.add(batchEntity.id);
    this.entityVisitCounts.set(batchEntity.id, 1);
    this.ensureEntityTypeStats(batchEntity.entityType, batchEntity.color);

    stat.batchesFormed++;
    stat.exits++;
    const waitSamples = stat.batchesFormed * targetSize;
    stat.avgWaitTime = waitSamples > 0 ? stat.totalWaitTime / waitSamples : 0;

    this.pushTrace(
      'batch',
      batchEntity,
      node,
      `打包完成: 合并 ${members.length} 个实体为 #${batchEntity.id} (${cfg.batchType === 'temporary' ? '临时可拆包' : '永久合并'})`
    );

    this.routeEntityFrom(node, batchEntity, 'out');
  }

  // ==================== DISBATCH (拆包 / 复制分离) ====================
  private handleEnterDisbatch(node: DisbatchNode, entity: SimEntity): void {
    const cfg = node.config;
    const stat = this.nodeStats.get(node.id)!;

    if (cfg.mode === 'split-batch') {
      const members = entity.batchedEntities;
      if (members && members.length > 0) {
        // Carrier/batch wrapper finishes or continues depending on origin
        const isPickupCarrier = entity.batchOriginType === 'pickup';
        const batchWaitDelta = entity.totalWaitTime;
        const batchServiceDelta = entity.totalServiceTime;

        if (!isPickupCarrier) {
          // Temporary Batch wrapper dissolves back into original member entities
          this.activeEntityIds.delete(entity.id);
          entity.currentNodeId = null;
        } else {
          // Carrier (e.g., Bus) unloads its passengers; passengers go downstream and carrier exits silently or continues
          entity.batchedEntities = [];
          this.activeEntityIds.delete(entity.id);
          entity.currentNodeId = null;
        }

        for (const member of members) {
          if (cfg.inheritBatchAttributes) {
            for (const [k, v] of Object.entries(entity.attributes)) {
              if (k !== 'batchSize') {
                member.attributes[k] = v;
              }
            }
          }
          member.totalWaitTime += batchWaitDelta;
          member.totalServiceTime += batchServiceDelta;
          member.currentNodeId = node.id;
          this.activeEntityIds.add(member.id);
          stat.unpackedCount++;
          stat.exits++;
          this.routeEntityFrom(node, member, 'out');
        }

        this.pushTrace(
          'disbatch',
          entity,
          node,
          `拆包/卸载 #${entity.id}: 释放 ${members.length} 个子实体继续流转`
        );
        return;
      }

      // Not a batch entity -> pass through unchanged
      stat.exits++;
      this.pushTrace(
        'disbatch',
        entity,
        node,
        `实体 #${entity.id} 无子包，直接通过`
      );
      this.routeEntityFrom(node, entity, 'out');
      return;
    }

    // Duplicate mode
    let copies = Math.max(1, Math.floor(cfg.duplicateCount || 1));
    const dupMode =
      cfg.duplicateMode ?? (cfg.duplicateFormula?.trim() ? 'formula' : 'count');
    if (dupMode === 'empirical') {
      const val = drawEmpiricalValue(
        cfg.duplicateEmpirical,
        this.rng,
        this.getEmpiricalCursor(`${node.id}:disbatch:dup`)
      );
      copies = Math.max(0, Math.min(50, Math.round(val)));
    } else if (dupMode === 'formula' && cfg.duplicateFormula?.trim()) {
      try {
        const computed = evaluateSafeFormula(
          cfg.duplicateFormula,
          this.buildFormulaContext(entity),
          { allowUnknownAttr: true, rng: this.rng }
        );
        copies = Math.max(0, Math.min(50, Math.round(computed)));
      } catch {
        // Fallback to duplicateCount
      }
    }
    stat.exits++;
    this.routeEntityFrom(node, entity, 'out');

    for (let i = 0; i < copies; i++) {
      const clone: SimEntity = {
        id: this.nextEntityId++,
        entityType: entity.entityType,
        color: entity.color,
        createdAt: this.clock,
        currentNodeId: node.id,
        attributes: { ...entity.attributes },
        heldResources: {},
        totalWaitTime: 0,
        totalServiceTime: 0,
      };
      this.entities.set(clone.id, clone);
      this.activeEntityIds.add(clone.id);
      this.entityVisitCounts.set(clone.id, 1);
      this.createdCount++;
      this.ensureEntityTypeStats(clone.entityType, clone.color).created++;
      stat.unpackedCount++;
      stat.exits++;
      this.routeEntityFrom(node, clone, 'out');
    }

    this.pushTrace(
      'disbatch',
      entity,
      node,
      `复制分离 #${entity.id}: 生成 ${copies} 个副本`
    );
  }

  // ==================== HOLD (暂存与条件排队) ====================
  private handleEnterHold(node: HoldNode, entity: SimEntity): void {
    const queue = this.queues.get(node.id)!;
    const stat = this.nodeStats.get(node.id)!;

    queue.push({
      entityId: entity.id,
      enqueuedAt: this.clock,
      orderSeq: this.nextQueueSeq++,
    });
    stat.currentQueue = queue.length;
    if (queue.length > stat.maxQueue) stat.maxQueue = queue.length;

    this.pushTrace(
      'hold',
      entity,
      node,
      `进入暂存队列 (当前队列 ${queue.length}, 规则 ${node.config.queueDiscipline})`
    );

    // Check immediate scan release if applicable
    this.tryReleaseHoldNode(node);
  }

  private handleHoldClockTick(node: HoldNode): void {
    this.releaseFromHoldNode(node, node.config.releaseLimit);
    const interval = Math.max(0.5, Number(node.config.interval) || 10);
    const nextTime = this.clock + interval;
    if (nextTime <= this.model.settings.horizon) {
      this.scheduleEvent({
        time: nextTime,
        type: 'HOLD_TICK',
        nodeId: node.id,
      });
    }
  }

  private evaluateScanHoldNodes(): void {
    for (const node of this.model.nodes) {
      if (node.type !== 'hold') continue;
      if (
        node.config.mode === 'resource-available' ||
        node.config.mode === 'queue-threshold' ||
        node.config.mode === 'wip-below' ||
        node.config.mode === 'formula' ||
        node.config.mode === 'empirical'
      ) {
        this.tryReleaseHoldNode(node);
      }
    }
  }

  private tryReleaseHoldNode(node: HoldNode): void {
    const queue = this.queues.get(node.id);
    if (!queue || queue.length === 0) return;
    const cfg = node.config;

    if (cfg.mode === 'wait-for-pickup' || cfg.mode === 'clock-interval') {
      return;
    }

    if (cfg.mode === 'empirical') {
      const val = drawEmpiricalValue(
        cfg.releaseEmpirical,
        this.rng,
        this.getEmpiricalCursor(`${node.id}:hold:release`)
      );
      if (val > 0) {
        const limit = cfg.releaseLimit > 0 ? cfg.releaseLimit : 1;
        this.releaseFromHoldNode(node, limit);
      }
      return;
    }

    if (cfg.mode === 'formula') {
      const expr = cfg.releaseFormula?.trim();
      if (!expr) return;
      const headEntity = this.entities.get(queue[0].entityId);
      try {
        const val = evaluateSafeFormula(
          expr,
          this.buildFormulaContext(headEntity, { queueLen: queue.length }),
          { allowUnknownAttr: true, rng: this.rng }
        );
        if (Math.abs(val) > 1e-9) {
          const limit = cfg.releaseLimit > 0 ? cfg.releaseLimit : 1;
          this.releaseFromHoldNode(node, limit);
        }
      } catch {
        // Skip invalid expression at runtime
      }
      return;
    }

    if (cfg.mode === 'queue-threshold') {
      const thresh = Math.max(1, Math.floor(cfg.threshold || 1));
      if (queue.length >= thresh) {
        const limit = cfg.releaseLimit > 0 ? cfg.releaseLimit : thresh;
        this.releaseFromHoldNode(node, limit);
      }
      return;
    }

    if (cfg.mode === 'resource-available') {
      const rStat = this.resourceStats.get(cfg.resourceId);
      if (!rStat) return;
      const neededFree = Math.max(1, Math.floor(cfg.threshold || 1));
      const free = rStat.capacity - rStat.busy;
      if (free >= neededFree) {
        const limit = cfg.releaseLimit > 0 ? cfg.releaseLimit : 1;
        this.releaseFromHoldNode(node, limit);
      }
      return;
    }

    if (cfg.mode === 'wip-below') {
      const cap = Math.max(1, Math.floor(cfg.threshold || 5));
      const outsideHoldWip = this.activeEntityIds.size - queue.length;
      if (outsideHoldWip < cap) {
        const room = cap - outsideHoldWip;
        const limit =
          cfg.releaseLimit > 0 ? Math.min(cfg.releaseLimit, room) : room;
        this.releaseFromHoldNode(node, limit);
      }
    }
  }

  private releaseFromHoldNode(node: HoldNode, releaseLimit: number): void {
    const queue = this.queues.get(node.id);
    if (!queue || queue.length === 0) return;
    const stat = this.nodeStats.get(node.id)!;

    const count =
      releaseLimit > 0 ? Math.min(releaseLimit, queue.length) : queue.length;

    for (let i = 0; i < count; i++) {
      const idx = this.pickIndexByDiscipline(
        queue,
        node.config.queueDiscipline,
        node.config.priorityAttribute
      );
      const [item] = queue.splice(idx, 1);
      stat.currentQueue = queue.length;

      const entity = this.entities.get(item.entityId);
      if (!entity) continue;
      const wait = this.clock - item.enqueuedAt;
      entity.totalWaitTime += wait;
      stat.totalWaitTime += wait;
      if (wait > stat.maxWaitTime) stat.maxWaitTime = wait;
      stat.exits++;
      stat.avgWaitTime = stat.exits > 0 ? stat.totalWaitTime / stat.exits : 0;

      this.pushTrace(
        'hold',
        entity,
        node,
        `条件满足放行 #${entity.id} (等待 ${wait.toFixed(2)})`
      );
      this.routeEntityFrom(node, entity, 'out');
    }
  }

  // ==================== PICK-UP (拾取 / 装载) ====================
  private handleEnterPickup(node: PickupNode, carrier: SimEntity): void {
    const cfg = node.config;
    const stat = this.nodeStats.get(node.id)!;
    const targetHold = this.nodeMap.get(cfg.targetHoldNodeId);

    const picked: SimEntity[] = [];
    if (targetHold && targetHold.type === 'hold') {
      const holdQueue = this.queues.get(targetHold.id)!;
      const holdStat = this.nodeStats.get(targetHold.id)!;
      const maxTake = Math.max(1, Math.floor(cfg.maxQuantity || 1));
      const takeCount = Math.min(maxTake, holdQueue.length);

      for (let i = 0; i < takeCount; i++) {
        const idx = this.pickIndexByDiscipline(
          holdQueue,
          targetHold.config.queueDiscipline,
          targetHold.config.priorityAttribute
        );
        const [item] = holdQueue.splice(idx, 1);
        holdStat.currentQueue = holdQueue.length;

        const passenger = this.entities.get(item.entityId);
        if (!passenger) continue;
        const wait = this.clock - item.enqueuedAt;
        passenger.totalWaitTime += wait;
        holdStat.totalWaitTime += wait;
        if (wait > holdStat.maxWaitTime) holdStat.maxWaitTime = wait;
        holdStat.exits++;
        holdStat.avgWaitTime =
          holdStat.exits > 0 ? holdStat.totalWaitTime / holdStat.exits : 0;

        picked.push(passenger);
        stat.pickedUpCount++;
      }
    }

    if (cfg.loadCountAttribute.trim()) {
      carrier.attributes[cfg.loadCountAttribute.trim()] = picked.length;
    }

    if (cfg.pickupMode === 'batch-into-carrier') {
      for (const p of picked) {
        this.activeEntityIds.delete(p.id);
        p.currentNodeId = node.id;
      }
      carrier.batchedEntities = [...(carrier.batchedEntities ?? []), ...picked];
      carrier.batchOriginType = 'pickup';
    } else {
      // release-together: route picked entities directly alongside carrier
      for (const p of picked) {
        p.currentNodeId = node.id;
        this.routeEntityFrom(node, p, 'out');
      }
    }

    this.pushTrace(
      'pickup',
      carrier,
      node,
      `载体 #${carrier.id} 从「${targetHold?.name ?? '队列'}」拾取 ${picked.length} 个实体`
    );

    let dwell = Math.max(0, Number(cfg.dwellTime) || 0);
    const dwellMode =
      cfg.dwellMode ?? (cfg.dwellFormula?.trim() ? 'formula' : 'fixed');
    if (dwellMode === 'empirical') {
      dwell = Math.max(
        0,
        drawEmpiricalValue(
          cfg.dwellEmpirical,
          this.rng,
          this.getEmpiricalCursor(`${node.id}:pickup:dwell`)
        )
      );
    } else if (dwellMode === 'formula' && cfg.dwellFormula?.trim()) {
      try {
        dwell = Math.max(
          0,
          evaluateSafeFormula(cfg.dwellFormula, this.buildFormulaContext(carrier), {
            allowUnknownAttr: true,
            rng: this.rng,
          })
        );
      } catch {
        // Fallback to dwellTime
      }
    }
    if (dwell > 0) {
      const svc = this.inService.get(node.id)!;
      svc.push({ entityId: carrier.id, startedAt: this.clock, duration: dwell });
      stat.currentInService = svc.length;
      carrier.totalServiceTime += dwell;
      this.scheduleEvent({
        time: this.clock + dwell,
        type: 'END_PICKUP',
        nodeId: node.id,
        entityId: carrier.id,
      });
    } else {
      stat.exits++;
      this.routeEntityFrom(node, carrier, 'out');
    }
  }

  private handleFinishPickup(node: PickupNode, carrier: SimEntity): void {
    const svc = this.inService.get(node.id)!;
    const idx = svc.findIndex((s) => s.entityId === carrier.id);
    if (idx !== -1) svc.splice(idx, 1);
    const stat = this.nodeStats.get(node.id)!;
    stat.currentInService = svc.length;
    stat.exits++;
    this.routeEntityFrom(node, carrier, 'out');
  }

  // ==================== PROCESS (Seize / Delay / Release) ====================
  private canSeizeResources(node: ProcessNode): boolean {
    for (const req of node.config.resources) {
      const rStat = this.resourceStats.get(req.resourceId);
      if (!rStat) return false;
      const qty = Math.max(1, Math.floor(req.quantity || 1));
      if (rStat.capacity - rStat.busy < qty) {
        return false;
      }
    }
    return true;
  }

  private seizeResources(node: ProcessNode, entity: SimEntity): string[] {
    const names: string[] = [];
    for (const req of node.config.resources) {
      const rStat = this.resourceStats.get(req.resourceId);
      if (!rStat) continue;
      const qty = Math.max(1, Math.floor(req.quantity || 1));
      rStat.busy += qty;
      rStat.totalSeizes += qty;
      entity.heldResources[req.resourceId] =
        (entity.heldResources[req.resourceId] ?? 0) + qty;
      names.push(`${rStat.name}×${qty}`);
    }
    return names;
  }

  private releaseResources(node: ProcessNode, entity: SimEntity): string[] {
    const releasedNames: string[] = [];
    for (const req of node.config.resources) {
      const rStat = this.resourceStats.get(req.resourceId);
      if (!rStat) continue;
      const requestedQty = Math.max(1, Math.floor(req.quantity || 1));
      const heldQty = entity.heldResources[req.resourceId] ?? 0;
      const qtyToRelease = Math.min(requestedQty, heldQty, rStat.busy);
      if (qtyToRelease > 0) {
        rStat.busy -= qtyToRelease;
        rStat.totalReleases += qtyToRelease;
        entity.heldResources[req.resourceId] = heldQty - qtyToRelease;
        if (entity.heldResources[req.resourceId] <= 0) {
          delete entity.heldResources[req.resourceId];
        }
        releasedNames.push(`${rStat.name}×${qtyToRelease}`);
      }
    }
    return releasedNames;
  }

  private sampleProcessDelay(node: ProcessNode, entity: SimEntity): number {
    if (node.config.delaySource === 'attribute') {
      const raw = entity.attributes[node.config.delayAttribute];
      const num = Number(raw);
      if (Number.isFinite(num) && num >= 0) return num;
    }
    return Math.max(
      0,
      sampleDistribution(node.config.delayDist, this.rng, {
        formulaVars: this.buildFormulaContext(entity),
        empiricalCursorRef: this.getEmpiricalCursor(`${node.id}:delay`),
      })
    );
  }

  private handleEnterProcess(node: ProcessNode, entity: SimEntity): void {
    const action = node.config.action;
    const needsSeize =
      action === 'seize-delay' || action === 'seize-delay-release';

    if (needsSeize && node.config.resources.length > 0) {
      if (this.canSeizeResources(node)) {
        const seized = this.seizeResources(node, entity);
        this.pushTrace(
          'seize',
          entity,
          node,
          `占用资源 [${seized.join(', ')}]`
        );
        this.startProcessDelay(node, entity, 0);
      } else {
        const queue = this.queues.get(node.id)!;
        queue.push({
          entityId: entity.id,
          enqueuedAt: this.clock,
          orderSeq: this.nextQueueSeq++,
        });
        const stat = this.nodeStats.get(node.id)!;
        stat.currentQueue = queue.length;
        if (queue.length > stat.maxQueue) {
          stat.maxQueue = queue.length;
        }
        this.pushTrace(
          'queue',
          entity,
          node,
          `资源不足，进入排队 (当前队列 ${queue.length})`
        );
      }
    } else {
      this.startProcessDelay(node, entity, 0);
    }
  }

  private startProcessDelay(
    node: ProcessNode,
    entity: SimEntity,
    waitTime: number
  ): void {
    const stat = this.nodeStats.get(node.id)!;
    const delay = this.sampleProcessDelay(node, entity);

    entity.totalWaitTime += waitTime;
    entity.totalServiceTime += delay;

    stat.totalWaitTime += waitTime;
    if (waitTime > stat.maxWaitTime) stat.maxWaitTime = waitTime;

    stat.totalServiceTime += delay;
    const serviceList = this.inService.get(node.id)!;
    serviceList.push({
      entityId: entity.id,
      startedAt: this.clock,
      duration: delay,
    });
    stat.currentInService = serviceList.length;

    const servedCount = stat.exits + serviceList.length;
    stat.avgWaitTime = servedCount > 0 ? stat.totalWaitTime / servedCount : 0;
    stat.avgServiceTime =
      servedCount > 0 ? stat.totalServiceTime / servedCount : 0;

    this.pushTrace(
      'delay',
      entity,
      node,
      `开始处理，耗时 ${delay.toFixed(2)} ${this.model.settings.timeUnit}${waitTime > 0 ? ` (等待 ${waitTime.toFixed(2)})` : ''}`
    );

    this.scheduleEvent({
      time: this.clock + delay,
      type: 'END_DELAY',
      nodeId: node.id,
      entityId: entity.id,
    });
  }

  private handleEndDelay(node: ProcessNode, entity: SimEntity): void {
    const stat = this.nodeStats.get(node.id)!;
    const serviceList = this.inService.get(node.id)!;
    const idx = serviceList.findIndex((s) => s.entityId === entity.id);
    if (idx !== -1) {
      serviceList.splice(idx, 1);
    }
    stat.currentInService = serviceList.length;
    stat.exits++;

    const action = node.config.action;
    const shouldRelease =
      action === 'seize-delay-release' || action === 'delay-release';

    if (shouldRelease && node.config.resources.length > 0) {
      const released = this.releaseResources(node, entity);
      if (released.length > 0) {
        this.pushTrace(
          'release',
          entity,
          node,
          `释放资源 [${released.join(', ')}]`
        );
      }
      this.tryDequeueAllWaitingProcesses();
    }

    this.routeEntityFrom(node, entity, 'out');
  }

  private pickIndexByDiscipline(
    queue: QueuedEntry[],
    disc: QueueDiscipline,
    priorityAttribute: string
  ): number {
    if (queue.length <= 1) return 0;
    if (disc === 'fifo') return 0;
    if (disc === 'lifo') return queue.length - 1;

    const prioKey = priorityAttribute || 'priority';
    let bestIdx = 0;
    let bestVal = this.getEntityPriority(queue[0].entityId, prioKey);

    for (let i = 1; i < queue.length; i++) {
      const val = this.getEntityPriority(queue[i].entityId, prioKey);
      if (disc === 'priority-high') {
        if (val > bestVal) {
          bestVal = val;
          bestIdx = i;
        }
      } else {
        if (val < bestVal) {
          bestVal = val;
          bestIdx = i;
        }
      }
    }
    return bestIdx;
  }

  private getEntityPriority(entityId: number, key: string): number {
    const ent = this.entities.get(entityId);
    if (!ent) return 0;
    const raw = ent.attributes[key];
    const num = Number(raw);
    return Number.isFinite(num) ? num : 0;
  }

  private tryDequeueAllWaitingProcesses(): void {
    let progressed = true;
    while (progressed) {
      progressed = false;
      let candidateNode: ProcessNode | null = null;
      let candidateQueueIdx = -1;
      let earliestSeq = Infinity;

      for (const node of this.model.nodes) {
        if (node.type !== 'process') continue;
        const queue = this.queues.get(node.id);
        if (!queue || queue.length === 0) continue;
        if (!this.canSeizeResources(node)) continue;

        const pickedIdx = this.pickIndexByDiscipline(
          queue,
          node.config.queueDiscipline,
          node.config.priorityAttribute
        );
        const item = queue[pickedIdx];
        if (item.orderSeq < earliestSeq) {
          earliestSeq = item.orderSeq;
          candidateNode = node;
          candidateQueueIdx = pickedIdx;
        }
      }

      if (candidateNode && candidateQueueIdx !== -1) {
        const queue = this.queues.get(candidateNode.id)!;
        const [item] = queue.splice(candidateQueueIdx, 1);
        const stat = this.nodeStats.get(candidateNode.id)!;
        stat.currentQueue = queue.length;

        const entity = this.entities.get(item.entityId);
        if (entity) {
          const waitTime = this.clock - item.enqueuedAt;
          const seized = this.seizeResources(candidateNode, entity);
          this.pushTrace(
            'seize',
            entity,
            candidateNode,
            `出队占用 [${seized.join(', ')}] (等待 ${waitTime.toFixed(2)})`
          );
          this.startProcessDelay(candidateNode, entity, waitTime);
        }
        progressed = true;
      }
    }
  }

  private numericAttrsToFormulaMap(attrs: Record<string, AttributeValue>): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(attrs)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        out[`attr.${k}`] = v;
        out[`attr_${k}`] = v;
      }
    }
    return out;
  }

  private buildFormulaContext(
    entity?: SimEntity,
    extra: Record<string, number> = {}
  ): Record<string, number> {
    const age = entity ? this.clock - entity.createdAt : 0;
    const ctx: Record<string, number> = {
      clock: this.clock,
      wip: this.activeEntityIds.size,
      created: this.createdCount,
      disposed: this.disposedCount,
      arrivals: this.createdCount,
      entityId: entity?.id ?? 0,
      entityWait: entity?.totalWaitTime ?? 0,
      waitTime: entity?.totalWaitTime ?? 0,
      entityService: entity?.totalServiceTime ?? 0,
      entityAge: age,
      cycleTime: age,
      batchSize: Math.max(1, entity?.batchedEntities?.length ?? 1),
      queueLen: 0,
    };
    for (const [k, v] of this.globalVars.entries()) {
      ctx[k] = v;
    }
    if (entity) {
      for (const [k, v] of Object.entries(entity.attributes)) {
        if (typeof v === 'number' && Number.isFinite(v)) {
          ctx[`attr.${k}`] = v;
          ctx[`attr_${k}`] = v;
          if (!(k in ctx)) {
            ctx[k] = v;
          }
        }
      }
    }
    for (const [k, v] of Object.entries(extra)) {
      if (Number.isFinite(v)) {
        ctx[k] = v;
      }
    }
    return ctx;
  }

  private handleEnterVariable(node: VariableNode, entity: SimEntity): void {
    const stat = this.nodeStats.get(node.id)!;
    const changes: string[] = [];

    for (const rule of node.config.rules) {
      const key = rule.variableName.trim();
      if (!key) continue;
      const prev = this.globalVars.get(key) ?? 0;
      let nextVal = prev;

      if (rule.operator === 'empirical') {
        const drawn = drawEmpiricalValue(
          rule.empirical,
          this.rng,
          this.getEmpiricalCursor(`${node.id}:var:${rule.id}`)
        );
        nextVal = rule.empiricalOp === 'add' ? prev + drawn : drawn;
      } else if (rule.operator === 'formula' && rule.expression?.trim()) {
        try {
          const ctx = this.buildFormulaContext(entity);
          nextVal = evaluateSafeFormula(rule.expression, ctx, {
            allowUnknownAttr: true,
            rng: this.rng,
          });
        } catch {
          nextVal = prev;
        }
      } else {
        const val = Number.isFinite(rule.value) ? rule.value : 0;
        switch (rule.operator) {
          case 'set':
            nextVal = val;
            break;
          case 'add':
            nextVal = prev + val;
            break;
          case 'sub':
            nextVal = prev - val;
            break;
          case 'mul':
            nextVal = prev * val;
            break;
        }
      }

      const rounded = formatNumericByType(nextVal, this.varNumberTypes.get(key));
      this.globalVars.set(key, rounded);
      changes.push(`${key}=${rounded}`);
    }

    this.pushTrace(
      'variable',
      entity,
      node,
      changes.length > 0 ? `更新全局变量: ${changes.join(', ')}` : '通过变量节点（无变更）'
    );
    stat.exits++;
    this.routeEntityFrom(node, entity, 'out');
  }

  private handleEnterCustom(node: CustomNode, entity: SimEntity): void {
    const cfg = node.config;
    const stat = this.nodeStats.get(node.id)!;
    let delay = 0;

    if (cfg.delayMode === 'empirical') {
      delay = Math.max(
        0,
        drawEmpiricalValue(
          cfg.delayEmpirical,
          this.rng,
          this.getEmpiricalCursor(`${node.id}:custom:delay`)
        )
      );
    } else if (cfg.delayExpression.trim()) {
      try {
        const ctx = this.buildFormulaContext(entity);
        delay = Math.max(
          0,
          evaluateSafeFormula(cfg.delayExpression, ctx, {
            allowUnknownAttr: true,
            rng: this.rng,
          })
        );
      } catch {
        delay = 0;
      }
    }

    if (delay > 1e-6) {
      const svc = this.inService.get(node.id)!;
      svc.push({
        entityId: entity.id,
        startedAt: this.clock,
        duration: delay,
      });
      stat.currentInService = svc.length;
      entity.totalServiceTime += delay;
      stat.totalServiceTime += delay;
      this.scheduleEvent({
        time: this.clock + delay,
        type: 'END_CUSTOM',
        nodeId: node.id,
        entityId: entity.id,
      });
      return;
    }

    this.executeCustomStatements(node, entity);
    stat.exits++;
    this.routeEntityFrom(node, entity, 'out');
  }

  private handleFinishCustom(node: CustomNode, entity: SimEntity): void {
    const stat = this.nodeStats.get(node.id)!;
    const svc = this.inService.get(node.id)!;
    const idx = svc.findIndex((s) => s.entityId === entity.id);
    if (idx !== -1) svc.splice(idx, 1);
    stat.currentInService = svc.length;

    this.executeCustomStatements(node, entity);
    stat.exits++;
    if (stat.exits > 0) {
      stat.avgServiceTime = stat.totalServiceTime / stat.exits;
    }
    this.routeEntityFrom(node, entity, 'out');
  }

  private executeCustomStatements(node: CustomNode, entity: SimEntity): void {
    const changes: string[] = [];
    for (const stmt of node.config.statements) {
      const key = stmt.targetKey.trim();
      if (!key) continue;
      const effType: NumberType | undefined =
        stmt.numberType ??
        (stmt.targetType === 'variable' ? this.varNumberTypes.get(key) : undefined);

      if (stmt.mode === 'empirical') {
        const drawn = drawEmpiricalValue(
          stmt.empirical,
          this.rng,
          this.getEmpiricalCursor(`${node.id}:custom:stmt:${stmt.id}`)
        );
        const rounded = formatNumericByType(drawn, effType);
        if (stmt.targetType === 'variable') {
          this.globalVars.set(key, rounded);
          changes.push(`var:${key}=${rounded}`);
        } else {
          entity.attributes[key] = rounded;
          changes.push(`attr.${key}=${rounded}`);
        }
        continue;
      }

      if (!stmt.expression.trim()) continue;
      try {
        const ctx = this.buildFormulaContext(entity);
        const val = evaluateSafeFormula(stmt.expression, ctx, {
          allowUnknownAttr: true,
          rng: this.rng,
        });
        const rounded = formatNumericByType(val, effType);
        if (stmt.targetType === 'variable') {
          this.globalVars.set(key, rounded);
          changes.push(`var:${key}=${rounded}`);
        } else {
          entity.attributes[key] = rounded;
          changes.push(`attr.${key}=${rounded}`);
        }
      } catch {
        // Skip invalid expression at runtime; validation already flags it
      }
    }

    this.pushTrace(
      'custom',
      entity,
      node,
      `函数「${node.config.functionName || node.name}」: ${changes.length > 0 ? changes.join(', ') : '已执行'}`
    );
  }

  private handleOutput(node: OutputNode, entity: SimEntity): void {
    const stat = this.nodeStats.get(node.id)!;
    let releasedAny = false;
    for (const [resId, qty] of Object.entries(entity.heldResources)) {
      const rStat = this.resourceStats.get(resId);
      if (rStat && qty > 0) {
        const rel = Math.min(qty, rStat.busy);
        rStat.busy -= rel;
        rStat.totalReleases += rel;
        releasedAny = true;
      }
    }
    entity.heldResources = {};
    if (releasedAny) {
      this.tryDequeueAllWaitingProcesses();
    }

    entity.disposedAt = this.clock;
    entity.currentNodeId = null;
    this.entityOutputInfo.set(entity.id, { nodeId: node.id, nodeName: node.name });
    this.activeEntityIds.delete(entity.id);

    const cycleTime = this.clock - entity.createdAt;
    this.disposedCount++;
    stat.exits++;

    if (node.config.recordStats) {
      this.totalCycleTime += cycleTime;
      this.totalDisposedWaitTime += entity.totalWaitTime;
      this.totalDisposedServiceTime += entity.totalServiceTime;

      const typeStat = this.ensureEntityTypeStats(
        entity.entityType,
        entity.color
      );
      typeStat.disposed++;
      typeStat.totalCycleTime += cycleTime;
      typeStat.avgCycleTime = typeStat.totalCycleTime / typeStat.disposed;
      typeStat.minCycleTime = Math.min(typeStat.minCycleTime, cycleTime);
      typeStat.maxCycleTime = Math.max(typeStat.maxCycleTime, cycleTime);
      typeStat.totalWaitTime += entity.totalWaitTime;
      typeStat.avgWaitTime = typeStat.totalWaitTime / typeStat.disposed;
      typeStat.totalServiceTime += entity.totalServiceTime;
      typeStat.avgServiceTime = typeStat.totalServiceTime / typeStat.disposed;
    }

    this.pushTrace(
      'dispose',
      entity,
      node,
      `实体 #${entity.id} 离开系统 (周期 ${cycleTime.toFixed(2)}, 等待 ${entity.totalWaitTime.toFixed(2)})`
    );
  }

  private routeEntityFrom(
    source: SimNode,
    entity: SimEntity,
    port: EdgePort
  ): void {
    const outgoing = this.outgoingMap.get(source.id) ?? [];
    const matching = outgoing.filter((e) => e.sourcePort === port);
    const chosen = matching[0] ?? (port === 'out' ? outgoing[0] : undefined);
    if (!chosen) return;

    this.recentTransits.push({
      id: `${chosen.id}-${entity.id}-${this.nextEventSeq}`,
      edgeId: chosen.id,
      entityId: entity.id,
      entityType: entity.entityType,
      color: entity.color,
      startTime: this.clock,
      duration: Math.max(0.05, Math.min(1.2, this.model.settings.horizon / 300)),
    });
    if (this.recentTransits.length > MAX_TRANSITS) {
      this.recentTransits.shift();
    }

    this.scheduleEvent({
      time: this.clock,
      type: 'ENTER_NODE',
      nodeId: chosen.targetId,
      entityId: entity.id,
    });
  }

  public getSnapshot(): SimSnapshot {
    const nodeStatsObj: Record<string, NodeRuntimeStats> = {};
    for (const [id, stat] of this.nodeStats.entries()) {
      const q = this.queues.get(id) ?? [];
      const svc = this.inService.get(id) ?? [];
      nodeStatsObj[id] = {
        ...stat,
        currentQueue: q.length,
        currentInService: svc.length,
        avgQueueLength: this.clock > 0 ? stat.queueArea / this.clock : 0,
        queuedEntityIds: q.map((item) => item.entityId),
        inServiceEntityIds: svc.map((item) => item.entityId),
      };
    }

    const resStatsObj: Record<string, ResourceRuntimeStats> = {};
    for (const [id, stat] of this.resourceStats.entries()) {
      resStatsObj[id] = {
        ...stat,
        utilization:
          this.clock > 0 ? stat.busyArea / (stat.capacity * this.clock) : 0,
      };
    }

    const entityTypeStatsObj: Record<string, EntityTypeStats> = {};
    for (const [k, v] of this.entityTypeStats.entries()) {
      entityTypeStatsObj[k] = {
        ...v,
        minCycleTime: Number.isFinite(v.minCycleTime) ? v.minCycleTime : 0,
      };
    }

    const activeEntities: SimEntity[] = [];
    for (const eid of this.activeEntityIds) {
      const ent = this.entities.get(eid);
      if (ent) activeEntities.push({ ...ent, attributes: { ...ent.attributes } });
    }

    let entityRecords: EntityRecord[] | undefined;
    if (!this.skipEntityRecords) {
      entityRecords = [];
      const MAX_RECORDS = 4000;
      for (const ent of this.entities.values()) {
        if (entityRecords.length >= MAX_RECORDS) break;
        const isDisposed = ent.disposedAt !== undefined;
        const outInfo = this.entityOutputInfo.get(ent.id);
        const curNode = ent.currentNodeId ? this.nodeMap.get(ent.currentNodeId) : undefined;
        entityRecords.push({
          id: ent.id,
          entityType: ent.entityType,
          color: ent.color,
          status: isDisposed ? 'disposed' : 'active',
          createdAt: ent.createdAt,
          disposedAt: ent.disposedAt ?? null,
          cycleTime: isDisposed ? ent.disposedAt! - ent.createdAt : this.clock - ent.createdAt,
          waitTime: ent.totalWaitTime,
          serviceTime: ent.totalServiceTime,
          outputNodeId: outInfo?.nodeId,
          outputNodeName: outInfo?.nodeName,
          currentNodeName: curNode?.name,
          visitedCount: this.entityVisitCounts.get(ent.id) ?? 1,
          attributes: { ...ent.attributes },
        });
      }
    }

    return {
      clock: this.clock,
      horizon: this.model.settings.horizon,
      isComplete: this.isComplete,
      eventsProcessed: this.eventsProcessed,
      createdCount: this.createdCount,
      disposedCount: this.disposedCount,
      wip: this.activeEntityIds.size,
      throughputPerUnit: this.clock > 0 ? this.disposedCount / this.clock : 0,
      avgCycleTime:
        this.disposedCount > 0 ? this.totalCycleTime / this.disposedCount : 0,
      avgWaitTime:
        this.disposedCount > 0
          ? this.totalDisposedWaitTime / this.disposedCount
          : 0,
      avgServiceTime:
        this.disposedCount > 0
          ? this.totalDisposedServiceTime / this.disposedCount
          : 0,
      maxSystemQueue: this.maxSystemQueue,
      nodeStats: nodeStatsObj,
      resourceStats: resStatsObj,
      entityTypeStats: entityTypeStatsObj,
      variables: Object.fromEntries(this.globalVars.entries()),
      activeEntities,
      entityRecords,
      recentTransits: [...this.recentTransits],
      trace: [...this.trace],
      timeSeries: [...this.timeSeries],
    };
  }
}
