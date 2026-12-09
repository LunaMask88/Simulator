import type {
  DistributionConfig,
  EdgePort,
  GlobalVariableDef,
  NodeType,
  ResourceDef,
  SimEdge,
  SimModel,
  SimNode,
  TimeUnit,
} from './types.ts';

const VALID_NODE_TYPES = new Set<NodeType>([
  'input',
  'process',
  'assign',
  'decide',
  'batch',
  'disbatch',
  'hold',
  'pickup',
  'variable',
  'custom',
  'output',
]);

const PALETTE_COLORS = [
  '#2563EB',
  '#0D9488',
  '#0891B2',
  '#7C3AED',
  '#D97706',
  '#059669',
  '#4F46E5',
];

function sanitizeEmpirical(raw: unknown): {
  mode: 'sequence-loop' | 'random-sample';
  values: number[];
  dataName?: string;
} {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawVals = Array.isArray(obj.values) ? obj.values : [];
  const values = rawVals
    .map((v) => Number(v))
    .filter((n) => Number.isFinite(n) && n >= 0)
    .slice(0, 2000);
  return {
    mode: obj.mode === 'sequence-loop' ? 'sequence-loop' : 'random-sample',
    values: values.length > 0 ? values : [1, 2, 3],
    dataName: typeof obj.dataName === 'string' ? obj.dataName.slice(0, 60) : undefined,
  };
}

function sanitizeDist(raw: unknown, fallbackMean = 3): DistributionConfig {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const type = String(obj.type ?? 'exponential');
  const numberType = obj.numberType === 'integer' ? 'integer' : obj.numberType === 'decimal' ? 'decimal' : undefined;
  const withNumType = (d: DistributionConfig): DistributionConfig =>
    numberType ? { ...d, numberType } : d;
  if (type === 'formula') {
    return withNumType({
      type: 'formula',
      formula: String(obj.formula ?? String(fallbackMean)).slice(0, 300) || String(fallbackMean),
    });
  }
  if (type === 'empirical') {
    return withNumType({
      type: 'empirical',
      empirical: sanitizeEmpirical(obj.empirical),
    });
  }
  if (type === 'constant') {
    const val = Number(obj.value ?? obj.mean ?? fallbackMean);
    return withNumType({ type: 'constant', value: Math.max(0.1, Number.isFinite(val) ? val : fallbackMean) });
  }
  if (type === 'uniform') {
    const lo = Math.max(0.1, Number(obj.min ?? fallbackMean * 0.7) || 1);
    const hi = Math.max(lo + 0.1, Number(obj.max ?? fallbackMean * 1.3) || lo + 1);
    return withNumType({ type: 'uniform', min: lo, max: hi });
  }
  if (type === 'normal') {
    const mean = Math.max(0.1, Number(obj.mean ?? fallbackMean) || fallbackMean);
    const sd = Math.max(0.05, Number(obj.stdDev ?? mean * 0.2) || 0.5);
    return withNumType({ type: 'normal', mean, stdDev: sd });
  }
  if (type === 'triangular') {
    const min = Math.max(0.1, Number(obj.min ?? fallbackMean * 0.65) || 1);
    const mode = Math.max(min, Number(obj.mode ?? fallbackMean) || min + 1);
    const max = Math.max(mode + 0.1, Number(obj.max ?? fallbackMean * 1.45) || mode + 1);
    return withNumType({ type: 'triangular', min, mode, max });
  }
  const mean = Math.max(0.1, Number(obj.mean ?? obj.value ?? fallbackMean) || fallbackMean);
  return withNumType({ type: 'exponential', mean });
}

function sanitizeIdentifier(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_]/g, '');
  if (!cleaned || /^[0-9]/.test(cleaned)) {
    return `${fallback}${cleaned}`;
  }
  return cleaned;
}

/**
 * Computes clean non-overlapping canvas coordinates for any SimModel topology
 * using topological layering (BFS from inputs) + serpentine wrapping if > 5 layers.
 */
export function autoLayoutNodes(nodes: SimNode[], edges: SimEdge[]): SimNode[] {
  if (nodes.length === 0) return [];

  const inDeg = new Map<string, number>();
  const outMap = new Map<string, SimEdge[]>();
  const nodeById = new Map<string, SimNode>();

  for (const n of nodes) {
    nodeById.set(n.id, n);
    inDeg.set(n.id, 0);
    outMap.set(n.id, []);
  }
  for (const e of edges) {
    if (!nodeById.has(e.sourceId) || !nodeById.has(e.targetId)) continue;
    outMap.get(e.sourceId)!.push(e);
    inDeg.set(e.targetId, (inDeg.get(e.targetId) ?? 0) + 1);
  }

  // BFS topological depth assignment (cycles safely ignored by visited set)
  const depth = new Map<string, number>();
  const queue: string[] = [];

  for (const n of nodes) {
    if (n.type === 'input' || (inDeg.get(n.id) ?? 0) === 0) {
      depth.set(n.id, 0);
      queue.push(n.id);
    }
  }
  if (queue.length === 0) {
    depth.set(nodes[0].id, 0);
    queue.push(nodes[0].id);
  }

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const curD = depth.get(cur) ?? 0;
    for (const e of outMap.get(cur) ?? []) {
      if (!depth.has(e.targetId)) {
        depth.set(e.targetId, curD + 1);
        queue.push(e.targetId);
      }
    }
  }

  // Ensure Hold nodes linked to Pick-Up align right above Pick-Up's column
  for (const n of nodes) {
    if (n.type === 'pickup' && n.config.targetHoldNodeId && depth.has(n.id)) {
      const holdNode = nodeById.get(n.config.targetHoldNodeId);
      if (holdNode) {
        const pickupCol = depth.get(n.id)!;
        if ((depth.get(holdNode.id) ?? 0) < pickupCol) {
          depth.set(holdNode.id, pickupCol);
        }
      }
    }
  }

  // Fallback for any disconnected nodes
  let maxDepth = 0;
  for (const d of depth.values()) maxDepth = Math.max(maxDepth, d);
  for (const n of nodes) {
    if (!depth.has(n.id)) {
      depth.set(n.id, maxDepth + 1);
      maxDepth++;
    }
  }

  // Group nodes by column depth
  const columns = new Map<number, SimNode[]>();
  for (const n of nodes) {
    const d = depth.get(n.id) ?? 0;
    const arr = columns.get(d) ?? [];
    arr.push(n);
    columns.set(d, arr);
  }

  const colSpacing = 240;
  const rowSpacing = 155;
  const maxColsPerBand = 5;
  const positioned = new Map<string, { x: number; y: number }>();

  const sortedDepths = Array.from(columns.keys()).sort((a, b) => a - b);
  const bands = new Map<number, number[]>();
  for (const d of sortedDepths) {
    const band = Math.floor(d / maxColsPerBand);
    const arr = bands.get(band) ?? [];
    arr.push(d);
    bands.set(band, arr);
  }

  let currentBandY = 55;
  const sortedBands = Array.from(bands.keys()).sort((a, b) => a - b);
  for (const band of sortedBands) {
    const depthsInBand = bands.get(band)!;
    let maxRowsInBand = 1;
    for (const d of depthsInBand) {
      const colNodes = columns.get(d)!;
      maxRowsInBand = Math.max(maxRowsInBand, colNodes.length);
      const offsetInBand = d % maxColsPerBand;
      const colInBand =
        band % 2 === 1 ? maxColsPerBand - 1 - offsetInBand : offsetInBand;
      const x = 30 + colInBand * colSpacing;
      colNodes.forEach((n, rowIdx) => {
        const y = currentBandY + rowIdx * rowSpacing;
        positioned.set(n.id, { x, y });
      });
    }
    currentBandY += Math.max(260, maxRowsInBand * rowSpacing + 95);
  }

  return nodes.map((n) => {
    const pos = positioned.get(n.id) ?? { x: 40, y: 60 };
    return { ...n, x: pos.x, y: pos.y };
  });
}

/**
 * Strictly normalizes and sanitizes a raw JSON object (e.g. from Gemini API)
 * into a complete, runnable, auto-laid-out SimModel.
 */
export function normalizeGeneratedModel(raw: unknown): SimModel {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;

  const name = String(obj.name ?? 'AI 生成仿真模型').trim().slice(0, 80) || 'AI 生成仿真模型';
  const description = String(obj.description ?? '由自然语言需求自动生成的离散事件系统仿真模型。')
    .trim()
    .slice(0, 320);

  const rawSettings = (obj.settings && typeof obj.settings === 'object'
    ? obj.settings
    : {}) as Record<string, unknown>;
  const rawUnit = String(rawSettings.timeUnit ?? 'min');
  const timeUnit: TimeUnit =
    rawUnit === 'sec' || rawUnit === 'hr' || rawUnit === 'day' ? rawUnit : 'min';
  const horizon = Math.max(
    1,
    Math.min(100000, Number(rawSettings.horizon ?? 480) || 480)
  );
  const seed = Math.max(1, Math.round(Number(rawSettings.seed ?? 2026) || 2026));

  // Resources
  const rawResources = Array.isArray(obj.resources) ? obj.resources : [];
  const resources: ResourceDef[] = rawResources.slice(0, 12).map((r, idx) => {
    const ro = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
    return {
      id: String(ro.id ?? `res-${idx + 1}`).trim() || `res-${idx + 1}`,
      name: String(ro.name ?? `资源 ${idx + 1}`).trim().slice(0, 40),
      capacity: Math.max(1, Math.min(50, Math.round(Number(ro.capacity ?? 1) || 1))),
      costPerHour: Math.max(0, Math.min(100000, Number(ro.costPerHour ?? 80) || 80)),
      color:
        typeof ro.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(ro.color)
          ? ro.color
          : PALETTE_COLORS[idx % PALETTE_COLORS.length],
    };
  });
  const resourceIds = new Set(resources.map((r) => r.id));

  // Global Variables
  const rawVars = Array.isArray(obj.variables) ? obj.variables : [];
  const variables: GlobalVariableDef[] = rawVars.slice(0, 16).map((v, idx) => {
    const vo = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    const safeName = sanitizeIdentifier(String(vo.name ?? `var${idx + 1}`), `var${idx + 1}`);
    const numberType =
      vo.numberType === 'integer' ? 'integer' : vo.numberType === 'decimal' ? 'decimal' : undefined;
    const rawInit = Number.isFinite(Number(vo.initialValue)) ? Number(vo.initialValue) : 0;
    return {
      id: String(vo.id ?? `gv-${idx + 1}`).trim() || `gv-${idx + 1}`,
      name: safeName,
      label: String(vo.label ?? safeName).trim().slice(0, 32),
      initialValue: numberType === 'integer' ? Math.round(rawInit) : rawInit,
      unit: String(vo.unit ?? '').trim().slice(0, 12),
      kind: vo.kind === 'parameter' ? 'parameter' : 'accumulator',
      ...(numberType ? { numberType } : {}),
      description: vo.description ? String(vo.description).slice(0, 120) : undefined,
    };
  });

  // Nodes
  const rawNodes = Array.isArray(obj.nodes) ? obj.nodes : [];
  const nodes: SimNode[] = [];
  const seenNodeIds = new Set<string>();

  for (let i = 0; i < Math.min(rawNodes.length, 24); i++) {
    const rn = rawNodes[i];
    if (!rn || typeof rn !== 'object') continue;
    const no = rn as Record<string, unknown>;
    const rawType = String(no.type ?? 'process') as NodeType;
    const type: NodeType = VALID_NODE_TYPES.has(rawType) ? rawType : 'process';
    let id = String(no.id ?? `n-${i + 1}`).trim() || `n-${i + 1}`;
    if (seenNodeIds.has(id)) id = `${id}-${i + 1}`;
    seenNodeIds.add(id);

    const cfg = (no.config && typeof no.config === 'object'
      ? no.config
      : {}) as Record<string, unknown>;
    const DEFAULT_NODE_LABELS: Record<NodeType, string> = {
      input: cfg.entityType ? `${String(cfg.entityType).slice(0, 14)}到达` : '实体到达',
      process: '服务处理',
      assign: '属性赋值',
      decide: '条件分流',
      batch: '批次打包',
      disbatch: '批次拆包',
      hold: '队列暂存',
      pickup: '载具装载',
      variable: '变量统计',
      custom: cfg.functionName ? String(cfg.functionName).slice(0, 24) : '自定义函数',
      output: '离开系统',
    };
    const rawName = typeof no.name === 'string' ? no.name.trim() : '';
    const nodeName = (rawName || DEFAULT_NODE_LABELS[type] || `模块 ${i + 1}`).slice(0, 40);

    switch (type) {
      case 'input':
        nodes.push({
          id,
          type: 'input',
          name: nodeName,
          x: 0,
          y: 0,
          config: {
            entityType: String(cfg.entityType ?? '实体').slice(0, 28),
            entityColor:
              typeof cfg.entityColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(cfg.entityColor)
                ? cfg.entityColor
                : '#2563EB',
            arrivalDist: sanitizeDist(cfg.arrivalDist, 3),
            batchSize: Math.max(1, Math.min(20, Math.round(Number(cfg.batchSize ?? 1) || 1))),
            maxArrivals:
              cfg.maxArrivals === null || cfg.maxArrivals === undefined
                ? null
                : Math.max(1, Math.round(Number(cfg.maxArrivals))),
            firstCreation: Math.max(0, Number(cfg.firstCreation ?? 0) || 0),
            initialAttributes: Array.isArray(cfg.initialAttributes)
              ? cfg.initialAttributes.slice(0, 8).map((a, ai) => {
                  const ao = (a && typeof a === 'object' ? a : {}) as Record<string, unknown>;
                  const vType =
                    ao.valueType === 'string' ||
                    ao.valueType === 'distribution' ||
                    ao.valueType === 'formula' ||
                    ao.valueType === 'empirical'
                      ? ao.valueType
                      : 'number';
                  const numType =
                    ao.numberType === 'integer' ? 'integer' : ao.numberType === 'decimal' ? 'decimal' : undefined;
                  const rawNum = Number(ao.value ?? 1) || 0;
                  return {
                    id: String(ao.id ?? `ia-${i}-${ai}`),
                    key: sanitizeIdentifier(String(ao.key ?? 'priority'), 'attr'),
                    valueType: vType,
                    ...(numType && vType !== 'string' ? { numberType: numType } : {}),
                    value:
                      vType === 'number'
                        ? numType === 'integer'
                          ? Math.round(rawNum)
                          : rawNum
                        : String(ao.value ?? ''),
                    dist: vType === 'distribution' ? sanitizeDist(ao.dist, 2) : undefined,
                    expression:
                      vType === 'formula' ? String(ao.expression ?? '1').slice(0, 200) : undefined,
                    empirical:
                      vType === 'empirical' ? sanitizeEmpirical(ao.empirical) : undefined,
                  };
                })
              : [{ id: `ia-${i}-0`, key: 'priority', valueType: 'number', value: 1 }],
          },
        });
        break;

      case 'process': {
        const rawReqs = Array.isArray(cfg.resources) ? cfg.resources : [];
        const validReqs = rawReqs
          .map((req) => {
            const rq = (req && typeof req === 'object' ? req : {}) as Record<string, unknown>;
            const rid = String(rq.resourceId ?? '');
            return resourceIds.has(rid)
              ? { resourceId: rid, quantity: Math.max(1, Math.round(Number(rq.quantity ?? 1) || 1)) }
              : null;
          })
          .filter((x): x is { resourceId: string; quantity: number } => x !== null);

        const rawAction = String(cfg.action ?? 'seize-delay-release');
        const action =
          validReqs.length === 0
            ? 'delay'
            : rawAction === 'delay' ||
              rawAction === 'seize-delay' ||
              rawAction === 'delay-release'
            ? rawAction
            : 'seize-delay-release';

        const qd = String(cfg.queueDiscipline ?? 'fifo');
        const queueDiscipline =
          qd === 'lifo' || qd === 'priority-high' || qd === 'priority-low' ? qd : 'fifo';

        nodes.push({
          id,
          type: 'process',
          name: nodeName,
          x: 0,
          y: 0,
          config: {
            action,
            resources: validReqs,
            queueDiscipline,
            priorityAttribute: String(cfg.priorityAttribute ?? 'priority'),
            delaySource: cfg.delaySource === 'attribute' ? 'attribute' : 'distribution',
            delayDist: sanitizeDist(cfg.delayDist, 3),
            delayAttribute: String(cfg.delayAttribute ?? ''),
          },
        });
        break;
      }

      case 'assign':
        nodes.push({
          id,
          type: 'assign',
          name: nodeName,
          x: 0,
          y: 0,
          config: {
            assignments: Array.isArray(cfg.assignments)
              ? cfg.assignments.slice(0, 8).map((ar, ai) => {
                  const ao = (ar && typeof ar === 'object' ? ar : {}) as Record<string, unknown>;
                  const target =
                    ao.target === 'entityType' || ao.target === 'entityColor'
                      ? ao.target
                      : 'attribute';
                  const op = String(ao.operator ?? 'set');
                  const operator =
                    op === 'add' ||
                    op === 'sub' ||
                    op === 'mul' ||
                    op === 'sample' ||
                    op === 'formula' ||
                    op === 'empirical'
                      ? op
                      : 'set';
                  const numType =
                    ao.numberType === 'integer' ? 'integer' : ao.numberType === 'decimal' ? 'decimal' : undefined;
                  const rawNum = Number(ao.value ?? 1) || 0;
                  return {
                    id: String(ao.id ?? `as-${i}-${ai}`),
                    target,
                    key: String(ao.key ?? 'priority'),
                    operator,
                    valueType: ao.valueType === 'string' ? 'string' : 'number',
                    ...(numType ? { numberType: numType } : {}),
                    value:
                      ao.valueType === 'string'
                        ? String(ao.value ?? '')
                        : numType === 'integer'
                        ? Math.round(rawNum)
                        : rawNum,
                    dist: operator === 'sample' ? sanitizeDist(ao.dist, 2) : undefined,
                    expression:
                      operator === 'formula'
                        ? String(ao.expression ?? '1').slice(0, 200)
                        : undefined,
                    empirical:
                      operator === 'empirical' ? sanitizeEmpirical(ao.empirical) : undefined,
                  };
                })
              : [],
          },
        });
        break;

      case 'decide': {
        const comp = String(cfg.comparator ?? '>=');
        const comparator =
          comp === '==' || comp === '!=' || comp === '>' || comp === '<' || comp === '<='
            ? comp
            : '>=';
        const rawMode = String(cfg.mode ?? 'probability');
        const mode =
          rawMode === 'attribute' || rawMode === 'formula' || rawMode === 'empirical'
            ? rawMode
            : 'probability';
        nodes.push({
          id,
          type: 'decide',
          name: nodeName,
          x: 0,
          y: 0,
          config: {
            mode,
            probability: Math.max(0, Math.min(100, Number(cfg.probability ?? 70) || 70)),
            attributeKey: String(cfg.attributeKey ?? 'priority'),
            comparator,
            compareValue:
              typeof cfg.compareValue === 'number' || typeof cfg.compareValue === 'string'
                ? cfg.compareValue
                : 5,
            formulaExpression:
              mode === 'formula'
                ? String(cfg.formulaExpression ?? 'attr.priority >= 2').slice(0, 200)
                : undefined,
            empiricalData:
              mode === 'empirical' ? sanitizeEmpirical(cfg.empiricalData) : undefined,
          },
        });
        break;
      }

      case 'batch':
        nodes.push({
          id,
          type: 'batch',
          name: nodeName,
          x: 0,
          y: 0,
          config: {
            batchSize: Math.max(2, Math.min(50, Math.round(Number(cfg.batchSize ?? 4) || 4))),
            batchType: cfg.batchType === 'permanent' ? 'permanent' : 'temporary',
            rule:
              cfg.rule === 'by-attribute' ||
              cfg.rule === 'formula' ||
              cfg.rule === 'empirical'
                ? cfg.rule
                : 'any',
            matchAttribute: String(cfg.matchAttribute ?? ''),
            matchFormula:
              cfg.rule === 'formula'
                ? String(cfg.matchFormula ?? 'attr.priority').slice(0, 200)
                : undefined,
            matchEmpirical:
              cfg.rule === 'empirical' ? sanitizeEmpirical(cfg.matchEmpirical) : undefined,
            attributeRule:
              cfg.attributeRule === 'last' || cfg.attributeRule === 'sum'
                ? cfg.attributeRule
                : 'first',
            representativeType: String(cfg.representativeType ?? '打包批次'),
            representativeColor: '#0D9488',
          },
        });
        break;

      case 'disbatch': {
        const dupMode =
          cfg.duplicateMode === 'empirical'
            ? 'empirical'
            : cfg.duplicateMode === 'formula' || Boolean(cfg.duplicateFormula)
            ? 'formula'
            : 'count';
        nodes.push({
          id,
          type: 'disbatch',
          name: nodeName,
          x: 0,
          y: 0,
          config: {
            mode: cfg.mode === 'duplicate' ? 'duplicate' : 'split-batch',
            duplicateCount: Math.max(1, Math.min(10, Math.round(Number(cfg.duplicateCount ?? 1) || 1))),
            duplicateMode: dupMode,
            duplicateFormula:
              typeof cfg.duplicateFormula === 'string'
                ? cfg.duplicateFormula.slice(0, 160)
                : undefined,
            duplicateEmpirical:
              dupMode === 'empirical' ? sanitizeEmpirical(cfg.duplicateEmpirical) : undefined,
            inheritBatchAttributes: Boolean(cfg.inheritBatchAttributes),
          },
        });
        break;
      }

      case 'hold': {
        const mode = String(cfg.mode ?? 'wait-for-pickup');
        const validMode =
          mode === 'resource-available' ||
          mode === 'queue-threshold' ||
          mode === 'wip-below' ||
          mode === 'clock-interval' ||
          mode === 'formula' ||
          mode === 'empirical'
            ? mode
            : 'wait-for-pickup';
        const qd = String(cfg.queueDiscipline ?? 'fifo');
        const queueDiscipline =
          qd === 'lifo' || qd === 'priority-high' || qd === 'priority-low' ? qd : 'fifo';
        const rid = String(cfg.resourceId ?? '');
        nodes.push({
          id,
          type: 'hold',
          name: nodeName,
          x: 0,
          y: 0,
          config: {
            mode: validMode,
            queueDiscipline,
            priorityAttribute: String(cfg.priorityAttribute ?? 'priority'),
            resourceId: resourceIds.has(rid) ? rid : resources[0]?.id ?? '',
            threshold: Math.max(1, Math.round(Number(cfg.threshold ?? 1) || 1)),
            interval: Math.max(1, Number(cfg.interval ?? 10) || 10),
            releaseLimit: Math.max(0, Math.round(Number(cfg.releaseLimit ?? 0) || 0)),
            releaseFormula:
              validMode === 'formula'
                ? String(cfg.releaseFormula ?? 'queueLen >= 3').slice(0, 200)
                : undefined,
            releaseEmpirical:
              validMode === 'empirical' ? sanitizeEmpirical(cfg.releaseEmpirical) : undefined,
          },
        });
        break;
      }

      case 'pickup': {
        const dMode =
          cfg.dwellMode === 'empirical'
            ? 'empirical'
            : cfg.dwellMode === 'formula' || Boolean(cfg.dwellFormula)
            ? 'formula'
            : 'fixed';
        nodes.push({
          id,
          type: 'pickup',
          name: nodeName,
          x: 0,
          y: 0,
          config: {
            targetHoldNodeId: String(cfg.targetHoldNodeId ?? ''),
            maxQuantity: Math.max(1, Math.min(100, Math.round(Number(cfg.maxQuantity ?? 10) || 10))),
            pickupMode:
              cfg.pickupMode === 'release-together'
                ? 'release-together'
                : 'batch-into-carrier',
            loadCountAttribute: String(cfg.loadCountAttribute ?? 'loadCount'),
            dwellTime: Math.max(0, Number(cfg.dwellTime ?? 1) || 0),
            dwellMode: dMode,
            dwellFormula:
              typeof cfg.dwellFormula === 'string'
                ? cfg.dwellFormula.slice(0, 160)
                : undefined,
            dwellEmpirical:
              dMode === 'empirical' ? sanitizeEmpirical(cfg.dwellEmpirical) : undefined,
          },
        });
        break;
      }

      case 'variable':
        nodes.push({
          id,
          type: 'variable',
          name: nodeName,
          x: 0,
          y: 0,
          config: {
            rules: Array.isArray(cfg.rules)
              ? cfg.rules.slice(0, 8).map((r, ri) => {
                  const ro = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
                  const op = String(ro.operator ?? 'add');
                  const operator =
                    op === 'set' ||
                    op === 'sub' ||
                    op === 'mul' ||
                    op === 'formula' ||
                    op === 'empirical'
                      ? op
                      : 'add';
                  return {
                    id: String(ro.id ?? `vr-${i}-${ri}`),
                    variableName: sanitizeIdentifier(
                      String(ro.variableName ?? variables[0]?.name ?? 'totalCost'),
                      'var'
                    ),
                    operator,
                    value: Number.isFinite(Number(ro.value)) ? Number(ro.value) : 1,
                    expression: ro.expression ? String(ro.expression).slice(0, 200) : undefined,
                    empirical:
                      operator === 'empirical' ? sanitizeEmpirical(ro.empirical) : undefined,
                    empiricalOp: ro.empiricalOp === 'add' ? 'add' : 'set',
                  };
                })
              : [],
          },
        });
        break;

      case 'custom': {
        const delayMode = cfg.delayMode === 'empirical' ? 'empirical' : 'formula';
        nodes.push({
          id,
          type: 'custom',
          name: nodeName,
          x: 0,
          y: 0,
          config: {
            functionName: String(cfg.functionName ?? nodeName).slice(0, 48),
            description: String(cfg.description ?? '自定义业务逻辑函数').slice(0, 160),
            delayMode,
            delayExpression: String(cfg.delayExpression ?? '0').slice(0, 160),
            delayEmpirical:
              delayMode === 'empirical' ? sanitizeEmpirical(cfg.delayEmpirical) : undefined,
            statements: Array.isArray(cfg.statements)
              ? cfg.statements.slice(0, 8).map((st, si) => {
                  const so = (st && typeof st === 'object' ? st : {}) as Record<string, unknown>;
                  const numType =
                    so.numberType === 'integer' ? 'integer' : so.numberType === 'decimal' ? 'decimal' : undefined;
                  const stmtMode = so.mode === 'empirical' ? 'empirical' : 'formula';
                  return {
                    id: String(so.id ?? `cs-${i}-${si}`),
                    targetType: so.targetType === 'variable' ? 'variable' : 'attribute',
                    targetKey: sanitizeIdentifier(String(so.targetKey ?? 'score'), 'val'),
                    ...(numType ? { numberType: numType } : {}),
                    mode: stmtMode,
                    expression: String(so.expression ?? '1').slice(0, 200),
                    empirical:
                      stmtMode === 'empirical' ? sanitizeEmpirical(so.empirical) : undefined,
                  };
                })
              : [],
          },
        });
        break;
      }

      case 'output':
        nodes.push({
          id,
          type: 'output',
          name: nodeName,
          x: 0,
          y: 0,
          config: { recordStats: cfg.recordStats !== false },
        });
        break;
    }
  }

  // Ensure valid Hold targets on Pick-Up nodes
  const holdIds = nodes.filter((n) => n.type === 'hold').map((n) => n.id);
  for (const n of nodes) {
    if (n.type === 'pickup' && !holdIds.includes(n.config.targetHoldNodeId)) {
      n.config.targetHoldNodeId = holdIds[0] ?? '';
    }
  }

  // Ensure every Variable and Custom node's target variableName exists in model.variables
  const varNameSet = new Set(variables.map((v) => v.name));
  const registerAutoVar = (varName: string) => {
    if (varName && !varNameSet.has(varName)) {
      varNameSet.add(varName);
      variables.push({
        id: `gv-auto-${variables.length + 1}`,
        name: varName,
        label: varName,
        initialValue: 0,
        unit: '',
        kind: 'accumulator',
      });
    }
  };
  for (const n of nodes) {
    if (n.type === 'variable') {
      for (const r of n.config.rules) {
        registerAutoVar(r.variableName);
      }
    } else if (n.type === 'custom') {
      for (const st of n.config.statements) {
        if (st.targetType === 'variable') {
          registerAutoVar(st.targetKey);
        }
      }
    }
  }

  // Edges
  const rawEdges = Array.isArray(obj.edges) ? obj.edges : [];
  const edges: SimEdge[] = [];
  const usedPorts = new Set<string>();
  for (let i = 0; i < rawEdges.length; i++) {
    const re = rawEdges[i];
    if (!re || typeof re !== 'object') continue;
    const eo = re as Record<string, unknown>;
    const sourceId = String(eo.sourceId ?? '');
    const targetId = String(eo.targetId ?? '');
    if (!seenNodeIds.has(sourceId) || !seenNodeIds.has(targetId) || sourceId === targetId) {
      continue;
    }
    const rawPort = String(eo.sourcePort ?? 'out');
    const sourcePort: EdgePort =
      rawPort === 'true' || rawPort === 'false' ? rawPort : 'out';
    const portKey = `${sourceId}:${sourcePort}`;
    if (usedPorts.has(portKey)) continue;
    usedPorts.add(portKey);
    edges.push({
      id: String(eo.id ?? `e-${i + 1}`),
      sourceId,
      sourcePort,
      targetId,
    });
  }

  const laidOutNodes = autoLayoutNodes(nodes, edges);

  return {
    id: `ai-model-${Date.now()}`,
    name,
    description,
    resources,
    variables,
    nodes: laidOutNodes,
    edges,
    settings: {
      horizon,
      seed,
      timeUnit,
      maxEvents: 60000,
    },
  };
}

/**
 * Normalizes a model modified by conversational AI while preserving existing
 * model ID, pinned canvas charts, and coordinates of existing nodes.
 */
export function normalizeModifiedModelPreservingLayout(
  raw: unknown,
  previousModel: SimModel
): SimModel {
  const normalized = normalizeGeneratedModel(raw);
  const prevNodeCoords = new Map(
    previousModel.nodes.map((n) => [n.id, { x: n.x, y: n.y }])
  );
  const preservedCount = normalized.nodes.filter((n) =>
    prevNodeCoords.has(n.id)
  ).length;

  const nodes =
    preservedCount > 0
      ? normalized.nodes.map((n) => {
          const prev = prevNodeCoords.get(n.id);
          return prev ? { ...n, x: prev.x, y: prev.y } : n;
        })
      : normalized.nodes;

  const nextNodeIds = new Set(nodes.map((n) => n.id));
  const preservedCharts = (previousModel.pinnedCharts ?? []).filter(
    (c) => !c.attachedNodeId || nextNodeIds.has(c.attachedNodeId)
  );

  return {
    ...normalized,
    id: previousModel.id,
    nodes,
    ...(preservedCharts.length > 0 ? { pinnedCharts: preservedCharts } : {}),
  };
}
