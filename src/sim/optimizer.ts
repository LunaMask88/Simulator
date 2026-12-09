import { DiscreteEventEngine } from './engine.ts';
import { evaluateSafeFormula, validateSafeFormula } from './expr.ts';
import { SeededRandom } from './prng.ts';
import type { DistributionConfig, NumberType, SimModel, SimNode, TimeUnit } from './types.ts';

export type MetricKey =
  | 'avgCycleTime'
  | 'avgWaitTime'
  | 'resourceCost'
  | 'unitCost'
  | 'disposedCount'
  | 'throughputPerHour'
  | 'maxSystemQueue'
  | 'avgUtilization'
  | 'maxUtilization'
  | 'wip'
  | 'totalCapacity';

export interface MetricMetadata {
  key: MetricKey;
  label: string;
  shortLabel: string;
  unit: string;
  defaultDirection: 'minimize' | 'maximize';
  precision: number;
}

export const METRIC_CATALOG: MetricMetadata[] = [
  {
    key: 'avgCycleTime',
    label: '平均驻留周期 (Cycle Time)',
    shortLabel: '平均周期',
    unit: 'min',
    defaultDirection: 'minimize',
    precision: 2,
  },
  {
    key: 'resourceCost',
    label: '资源运营总成本 (Total Cost)',
    shortLabel: '资源总成本',
    unit: '¥',
    defaultDirection: 'minimize',
    precision: 0,
  },
  {
    key: 'unitCost',
    label: '单位产出成本 (Unit Cost)',
    shortLabel: '单位成本',
    unit: '¥/件',
    defaultDirection: 'minimize',
    precision: 2,
  },
  {
    key: 'avgWaitTime',
    label: '平均排队等待 (Wait Time)',
    shortLabel: '平均等待',
    unit: 'min',
    defaultDirection: 'minimize',
    precision: 2,
  },
  {
    key: 'disposedCount',
    label: '系统完工吞吐 (Throughput)',
    shortLabel: '完工吞吐',
    unit: '件',
    defaultDirection: 'maximize',
    precision: 1,
  },
  {
    key: 'throughputPerHour',
    label: '小时产出速率 (Rate/hr)',
    shortLabel: '小时产能',
    unit: '件/hr',
    defaultDirection: 'maximize',
    precision: 2,
  },
  {
    key: 'maxSystemQueue',
    label: '系统峰值排队长度 (Peak Queue)',
    shortLabel: '峰值队列',
    unit: '件',
    defaultDirection: 'minimize',
    precision: 1,
  },
  {
    key: 'avgUtilization',
    label: '资源平均利用率 (Avg Util)',
    shortLabel: '平均利用率',
    unit: '%',
    defaultDirection: 'maximize',
    precision: 1,
  },
  {
    key: 'maxUtilization',
    label: '瓶颈最高利用率 (Peak Util)',
    shortLabel: '最高利用率',
    unit: '%',
    defaultDirection: 'minimize',
    precision: 1,
  },
  {
    key: 'wip',
    label: '期末在制品 (End WIP)',
    shortLabel: '期末 WIP',
    unit: '件',
    defaultDirection: 'minimize',
    precision: 1,
  },
  {
    key: 'totalCapacity',
    label: '总资源配置规模 (Total Cap)',
    shortLabel: '总资源数',
    unit: '台/人',
    defaultDirection: 'minimize',
    precision: 0,
  },
];

export const METRIC_MAP: Record<MetricKey, MetricMetadata> = Object.fromEntries(
  METRIC_CATALOG.map((m) => [m.key, m])
) as Record<MetricKey, MetricMetadata>;

export type ObjectiveDirection = 'minimize' | 'maximize';

export type MetricOrVarKey = MetricKey | `var:${string}`;

export interface OptimizationObjective {
  mode: 'preset' | 'custom';
  metric: MetricOrVarKey;
  direction: ObjectiveDirection;
  customFormula: string;
}

export type GuardrailOperator = '<=' | '>=' | '<' | '>';

export interface OptimizationGuardrail {
  id: string;
  enabled: boolean;
  metric: MetricOrVarKey;
  operator: GuardrailOperator;
  threshold: number;
}

export type DecisionVariableKind =
  | 'resource_capacity'
  | 'global_variable'
  | 'batch_size'
  | 'pickup_max_qty'
  | 'input_arrival_interval'
  | 'decide_probability'
  | 'hold_threshold'
  | 'process_delay_scale';

export interface DecisionVariable {
  id: string;
  enabled: boolean;
  kind: DecisionVariableKind;
  targetId: string; // resourceId or nodeId
  label: string;
  numberType?: NumberType;
  integerLocked?: boolean;
  currentValue: number;
  min: number;
  max: number;
  step: number;
  unit: string;
}

export type SearchStrategy = 'smart' | 'grid';

export interface OptimizationConfig {
  objective: OptimizationObjective;
  guardrails: OptimizationGuardrail[];
  variables: DecisionVariable[];
  strategy: SearchStrategy;
  maxEvaluations: number;
  replications: number;
}

export interface EvaluatedMetrics {
  avgCycleTime: number;
  avgWaitTime: number;
  resourceCost: number;
  unitCost: number;
  disposedCount: number;
  throughputPerHour: number;
  maxSystemQueue: number;
  avgUtilization: number;
  maxUtilization: number;
  wip: number;
  totalCapacity: number;
  variables: Record<string, number>;
}

export interface GuardrailViolation {
  guardrailId: string;
  metric: MetricOrVarKey;
  operator: GuardrailOperator;
  threshold: number;
  actual: number;
  relativeGap: number;
}

export interface OptimizationCandidate {
  iteration: number;
  isBaseline: boolean;
  values: Record<string, number>; // variable.id -> value
  metrics: EvaluatedMetrics;
  objectiveValue: number;
  feasible: boolean;
  violations: GuardrailViolation[];
  violationScore: number;
}

export interface OptimizationResult {
  baseline: OptimizationCandidate;
  bestFeasible: OptimizationCandidate | null;
  bestOverall: OptimizationCandidate;
  candidates: OptimizationCandidate[];
  totalSpaceSize: number;
  exhaustedSpace: boolean;
  elapsedMs: number;
}

// ============================================================
// Safe Arithmetic Expression Wrapper (delegated to ./expr)
// ============================================================

export function evaluateSafeExpression(
  expr: string,
  variables: Record<string, number>
): number {
  return evaluateSafeFormula(expr, variables);
}

export function validateCustomFormula(
  formula: string,
  extraVarNames: string[] = []
): string | null {
  const builtInNames = [
    'avgCycleTime',
    'avgWaitTime',
    'resourceCost',
    'unitCost',
    'disposedCount',
    'throughputPerHour',
    'maxSystemQueue',
    'avgUtilization',
    'maxUtilization',
    'wip',
    'totalCapacity',
    ...extraVarNames,
  ];
  return validateSafeFormula(formula, builtInNames);
}

export function getMetricOrVarValue(
  metrics: EvaluatedMetrics,
  key: MetricOrVarKey
): number {
  if (key.startsWith('var:')) {
    const varName = key.slice(4);
    return metrics.variables[varName] ?? 0;
  }
  return metrics[key as MetricKey];
}

// ============================================================
// Candidate Model Parameter Mapping & Metric Extraction
// ============================================================

function toHours(duration: number, unit: TimeUnit): number {
  if (unit === 'day') return duration * 24;
  if (unit === 'hr') return duration;
  if (unit === 'sec') return duration / 3600;
  return duration / 60;
}

function getDistPrimaryParam(dist: DistributionConfig): number {
  switch (dist.type) {
    case 'constant':
      return dist.value ?? 1;
    case 'exponential':
    case 'normal':
      return dist.mean ?? 1;
    case 'uniform':
      return ((dist.min ?? 1) + (dist.max ?? 2)) / 2;
    case 'triangular':
      return dist.mode ?? ((dist.min ?? 1) + (dist.max ?? 3)) / 2;
    case 'empirical': {
      const vals = dist.empirical?.values ?? [];
      if (vals.length === 0) return 1;
      return vals.reduce((s, v) => s + v, 0) / vals.length;
    }
    case 'formula':
      return 1;
  }
}

function setDistPrimaryParam(
  dist: DistributionConfig,
  targetValue: number,
  integerOnly = false
): DistributionConfig {
  const safeVal = integerOnly
    ? Math.max(1, Math.round(targetValue))
    : Math.max(0.05, targetValue);
  const current = Math.max(0.05, getDistPrimaryParam(dist));
  const ratio = safeVal / current;
  const fmt = (n: number, minBound = 0.05) =>
    integerOnly ? Math.max(1, Math.round(n)) : roundVal(Math.max(minBound, n));
  switch (dist.type) {
    case 'constant':
      return { ...dist, value: fmt(safeVal) };
    case 'exponential':
      return { ...dist, mean: fmt(safeVal) };
    case 'normal':
      return {
        ...dist,
        mean: fmt(safeVal),
        stdDev: roundVal(Math.max(0.05, (dist.stdDev ?? current * 0.2) * ratio)),
      };
    case 'uniform':
      return {
        ...dist,
        min: fmt((dist.min ?? current * 0.7) * ratio),
        max: fmt((dist.max ?? current * 1.3) * ratio, 0.1),
      };
    case 'triangular':
      return {
        ...dist,
        min: fmt((dist.min ?? current * 0.7) * ratio),
        mode: fmt(safeVal),
        max: fmt((dist.max ?? current * 1.3) * ratio, 0.1),
      };
    case 'empirical': {
      if (!dist.empirical) return dist;
      return {
        ...dist,
        empirical: {
          ...dist.empirical,
          values: dist.empirical.values.map((v) => fmt(v * ratio)),
        },
      };
    }
    case 'formula':
      return dist;
  }
}

function scaleDistribution(dist: DistributionConfig, scale: number): DistributionConfig {
  const s = Math.max(0.1, scale);
  switch (dist.type) {
    case 'constant':
      return { ...dist, value: roundVal(Math.max(0.05, (dist.value ?? 1) * s)) };
    case 'exponential':
      return { ...dist, mean: roundVal(Math.max(0.05, (dist.mean ?? 1) * s)) };
    case 'normal':
      return {
        ...dist,
        mean: roundVal(Math.max(0.05, (dist.mean ?? 1) * s)),
        stdDev: roundVal(Math.max(0.05, (dist.stdDev ?? 0.5) * s)),
      };
    case 'uniform':
      return {
        ...dist,
        min: roundVal(Math.max(0.05, (dist.min ?? 1) * s)),
        max: roundVal(Math.max(0.1, (dist.max ?? 2) * s)),
      };
    case 'triangular':
      return {
        ...dist,
        min: roundVal(Math.max(0.05, (dist.min ?? 1) * s)),
        mode: roundVal(Math.max(0.05, (dist.mode ?? 2) * s)),
        max: roundVal(Math.max(0.1, (dist.max ?? 3) * s)),
      };
    case 'empirical': {
      if (!dist.empirical) return dist;
      return {
        ...dist,
        empirical: {
          ...dist.empirical,
          values: dist.empirical.values.map((v) => roundVal(Math.max(0.05, v * s))),
        },
      };
    }
    case 'formula':
      return {
        ...dist,
        formula: dist.formula?.trim() ? `(${dist.formula}) * ${roundVal(s)}` : `${roundVal(s)}`,
      };
  }
}

function roundVal(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function isDecisionVarInteger(v: Pick<DecisionVariable, 'kind' | 'numberType' | 'integerLocked'>): boolean {
  if (v.integerLocked) return true;
  if (v.numberType) return v.numberType === 'integer';
  return (
    v.kind === 'resource_capacity' ||
    v.kind === 'batch_size' ||
    v.kind === 'pickup_max_qty'
  );
}

export function getVariableDomainValues(v: DecisionVariable): number[] {
  const intOnly = isDecisionVarInteger(v);
  const step = intOnly
    ? Math.max(1, Math.round(Math.abs(v.step) || 1))
    : Math.max(0.001, Math.abs(v.step));
  const lo = intOnly ? Math.round(Math.min(v.min, v.max)) : Math.min(v.min, v.max);
  const hi = intOnly ? Math.round(Math.max(v.min, v.max)) : Math.max(v.min, v.max);
  const values: number[] = [];
  const maxSteps = 200;
  for (let i = 0; i <= maxSteps; i++) {
    const val = intOnly ? Math.round(lo + i * step) : roundVal(lo + i * step);
    if (val > hi + 1e-6) break;
    values.push(val);
  }
  if (values.length === 0) {
    values.push(intOnly ? Math.round(lo) : roundVal(lo));
  }
  return values;
}

export function getBaselineVariableValues(variables: DecisionVariable[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const v of variables) {
    out[v.id] = isDecisionVarInteger(v)
      ? Math.round(v.currentValue)
      : roundVal(v.currentValue);
  }
  return out;
}

export function applyCandidateToModel(
  baseModel: SimModel,
  variables: DecisionVariable[],
  values: Record<string, number>
): SimModel {
  const clone = structuredClone(baseModel);
  for (const v of variables) {
    if (!v.enabled) continue;
    const rawVal = values[v.id];
    if (rawVal === undefined) continue;
    const intOnly = isDecisionVarInteger(v);

    if (v.kind === 'resource_capacity') {
      const res = clone.resources.find((r) => r.id === v.targetId);
      if (res) {
        res.capacity = Math.max(1, Math.round(rawVal));
      }
      continue;
    }

    if (v.kind === 'global_variable') {
      const gVar = (clone.variables ?? []).find((gv) => gv.id === v.targetId);
      if (gVar) {
        const useInt = v.numberType
          ? v.numberType === 'integer'
          : gVar.numberType === 'integer';
        gVar.initialValue = useInt ? Math.round(rawVal) : roundVal(rawVal);
      }
      continue;
    }

    const node = clone.nodes.find((n) => n.id === v.targetId);
    if (!node) continue;

    switch (v.kind) {
      case 'batch_size':
        if (node.type === 'batch') {
          node.config.batchSize = Math.max(1, Math.round(rawVal));
        }
        break;
      case 'pickup_max_qty':
        if (node.type === 'pickup') {
          node.config.maxQuantity = Math.max(1, Math.round(rawVal));
        }
        break;
      case 'input_arrival_interval':
        if (node.type === 'input') {
          node.config.arrivalDist = setDistPrimaryParam(
            node.config.arrivalDist,
            rawVal,
            intOnly
          );
        }
        break;
      case 'decide_probability':
        if (node.type === 'decide' && node.config.mode === 'probability') {
          const val = intOnly ? Math.round(rawVal) : roundVal(rawVal);
          node.config.probability = Math.max(0, Math.min(100, val));
        }
        break;
      case 'hold_threshold':
        if (node.type === 'hold') {
          if (node.config.mode === 'clock-interval') {
            node.config.interval = intOnly
              ? Math.max(1, Math.round(rawVal))
              : Math.max(0.05, roundVal(rawVal));
          } else {
            node.config.threshold = Math.max(1, Math.round(rawVal));
          }
        }
        break;
      case 'process_delay_scale':
        if (node.type === 'process') {
          const s = intOnly ? Math.max(1, Math.round(rawVal)) : rawVal;
          node.config.delayDist = scaleDistribution(node.config.delayDist, s);
        }
        break;
    }
  }
  return clone;
}

export function evaluateModelMetrics(
  model: SimModel,
  replications = 1
): EvaluatedMetrics {
  const reps = Math.max(1, Math.min(10, Math.round(replications)));
  const horizonHours = Math.max(1e-6, toHours(model.settings.horizon, model.settings.timeUnit));
  const resourceCost = model.resources.reduce(
    (sum, r) => sum + r.capacity * r.costPerHour * horizonHours,
    0
  );
  const totalCapacity = model.resources.reduce((sum, r) => sum + r.capacity, 0);

  let sumCycle = 0;
  let sumWait = 0;
  let sumDisposed = 0;
  let sumPeakQ = 0;
  let sumAvgUtil = 0;
  let sumMaxUtil = 0;
  let sumWip = 0;
  const sumVars: Record<string, number> = {};

  for (let r = 0; r < reps; r++) {
    const runModel =
      r === 0
        ? model
        : {
            ...model,
            settings: {
              ...model.settings,
              seed: model.settings.seed + r * 97,
            },
          };
    const eng = new DiscreteEventEngine(runModel, { skipEntityRecords: true });
    const snap = eng.runToEnd();
    const resStats = Object.values(snap.resourceStats);
    const avgUtilPct =
      resStats.length > 0
        ? (resStats.reduce((acc, s) => acc + s.utilization, 0) / resStats.length) * 100
        : 0;
    const maxUtilPct =
      resStats.length > 0
        ? Math.max(...resStats.map((s) => s.utilization)) * 100
        : 0;

    sumCycle += snap.avgCycleTime;
    sumWait += snap.avgWaitTime;
    sumDisposed += snap.disposedCount;
    sumPeakQ += snap.maxSystemQueue;
    sumAvgUtil += avgUtilPct;
    sumMaxUtil += maxUtilPct;
    sumWip += snap.wip;
    for (const [k, v] of Object.entries(snap.variables)) {
      sumVars[k] = (sumVars[k] ?? 0) + v;
    }
  }

  const disposedCount = sumDisposed / reps;
  const avgCycleTime = sumCycle / reps;
  const avgWaitTime = sumWait / reps;
  const maxSystemQueue = sumPeakQ / reps;
  const avgUtilization = sumAvgUtil / reps;
  const maxUtilization = sumMaxUtil / reps;
  const wip = sumWip / reps;
  const throughputPerHour = disposedCount / horizonHours;
  const unitCost = disposedCount > 0 ? resourceCost / disposedCount : resourceCost;
  const avgVars: Record<string, number> = {};
  for (const [k, v] of Object.entries(sumVars)) {
    avgVars[k] = roundVal(v / reps);
  }

  return {
    avgCycleTime,
    avgWaitTime,
    resourceCost,
    unitCost,
    disposedCount,
    throughputPerHour,
    maxSystemQueue,
    avgUtilization,
    maxUtilization,
    wip,
    totalCapacity,
    variables: avgVars,
  };
}

export function computeObjectiveValue(
  objective: OptimizationObjective,
  metrics: EvaluatedMetrics
): number {
  if (objective.mode === 'custom') {
    const scope: Record<string, number> = {
      avgCycleTime: metrics.avgCycleTime,
      avgWaitTime: metrics.avgWaitTime,
      resourceCost: metrics.resourceCost,
      unitCost: metrics.unitCost,
      disposedCount: metrics.disposedCount,
      throughputPerHour: metrics.throughputPerHour,
      maxSystemQueue: metrics.maxSystemQueue,
      avgUtilization: metrics.avgUtilization,
      maxUtilization: metrics.maxUtilization,
      wip: metrics.wip,
      totalCapacity: metrics.totalCapacity,
      ...metrics.variables,
    };
    return evaluateSafeExpression(objective.customFormula, scope);
  }
  return getMetricOrVarValue(metrics, objective.metric);
}

export function evaluateGuardrails(
  guardrails: OptimizationGuardrail[],
  metrics: EvaluatedMetrics
): { feasible: boolean; violations: GuardrailViolation[]; violationScore: number } {
  const violations: GuardrailViolation[] = [];
  let violationScore = 0;

  for (const g of guardrails) {
    if (!g.enabled) continue;
    const actual = getMetricOrVarValue(metrics, g.metric);
    let pass = true;
    let diff = 0;

    switch (g.operator) {
      case '<=':
        pass = actual <= g.threshold + 1e-9;
        diff = Math.max(0, actual - g.threshold);
        break;
      case '<':
        pass = actual < g.threshold - 1e-9;
        diff = Math.max(0, actual - g.threshold + 1e-4);
        break;
      case '>=':
        pass = actual >= g.threshold - 1e-9;
        diff = Math.max(0, g.threshold - actual);
        break;
      case '>':
        pass = actual > g.threshold + 1e-9;
        diff = Math.max(0, g.threshold - actual + 1e-4);
        break;
    }

    if (!pass) {
      const denom = Math.max(1, Math.abs(g.threshold));
      const relativeGap = diff / denom;
      violationScore += relativeGap;
      violations.push({
        guardrailId: g.id,
        metric: g.metric,
        operator: g.operator,
        threshold: g.threshold,
        actual,
        relativeGap,
      });
    }
  }

  return {
    feasible: violations.length === 0,
    violations,
    violationScore,
  };
}

export function isCandidateBetter(
  a: OptimizationCandidate,
  b: OptimizationCandidate,
  direction: ObjectiveDirection
): boolean {
  // Feasible always beats infeasible
  if (a.feasible !== b.feasible) return a.feasible;
  if (!a.feasible && !b.feasible) {
    if (Math.abs(a.violationScore - b.violationScore) > 1e-6) {
      return a.violationScore < b.violationScore;
    }
  }
  if (direction === 'minimize') {
    return a.objectiveValue < b.objectiveValue - 1e-9;
  }
  return a.objectiveValue > b.objectiveValue + 1e-9;
}

// ============================================================
// Available Candidate Variables Discovery & Default Config
// ============================================================

export interface AvailableVariableOption {
  kind: DecisionVariableKind;
  targetId: string;
  label: string;
  numberType: NumberType;
  integerLocked?: boolean;
  currentValue: number;
  defaultMin: number;
  defaultMax: number;
  defaultStep: number;
  unit: string;
}

export function listAvailableVariables(model: SimModel): AvailableVariableOption[] {
  const options: AvailableVariableOption[] = [];

  for (const res of model.resources) {
    options.push({
      kind: 'resource_capacity',
      targetId: res.id,
      label: `${res.name} · 数量`,
      numberType: 'integer',
      integerLocked: true,
      currentValue: res.capacity,
      defaultMin: Math.max(1, res.capacity - 1),
      defaultMax: Math.max(res.capacity + 2, 3),
      defaultStep: 1,
      unit: '台/人',
    });
  }

  for (const gv of model.variables ?? []) {
    if (gv.kind !== 'parameter') continue;
    const nType: NumberType = gv.numberType === 'integer' ? 'integer' : 'decimal';
    const cur = nType === 'integer' ? Math.round(gv.initialValue) : gv.initialValue;
    const rawStep = Math.abs(cur) >= 50 ? 10 : Math.abs(cur) >= 10 ? 2 : 1;
    const step = nType === 'integer' ? Math.max(1, Math.round(rawStep)) : rawStep;
    options.push({
      kind: 'global_variable',
      targetId: gv.id,
      label: `${gv.label || gv.name} · 参数`,
      numberType: nType,
      currentValue: cur,
      defaultMin: nType === 'integer' ? Math.max(0, Math.round(cur - step * 2)) : roundVal(Math.max(0, cur - step * 2)),
      defaultMax: nType === 'integer' ? Math.round(cur + step * 3) : roundVal(cur + step * 3),
      defaultStep: step,
      unit: gv.unit || '',
    });
  }

  for (const node of model.nodes) {
    if (node.type === 'batch') {
      const cur = node.config.batchSize;
      options.push({
        kind: 'batch_size',
        targetId: node.id,
        label: `${node.name} · 打包批量`,
        numberType: 'integer',
        integerLocked: true,
        currentValue: cur,
        defaultMin: Math.max(2, cur - 2),
        defaultMax: cur + 2,
        defaultStep: 1,
        unit: '件/批',
      });
    } else if (node.type === 'pickup') {
      const cur = node.config.maxQuantity;
      const step = cur >= 8 ? 2 : 1;
      options.push({
        kind: 'pickup_max_qty',
        targetId: node.id,
        label: `${node.name} · 最大拾取量`,
        numberType: 'integer',
        integerLocked: true,
        currentValue: cur,
        defaultMin: Math.max(2, cur - step * 2),
        defaultMax: cur + step * 4,
        defaultStep: step,
        unit: '件/人',
      });
    } else if (node.type === 'decide' && node.config.mode === 'probability') {
      const cur = node.config.probability;
      options.push({
        kind: 'decide_probability',
        targetId: node.id,
        label: `${node.name} · True 概率`,
        numberType: Number.isInteger(cur) ? 'integer' : 'decimal',
        currentValue: cur,
        defaultMin: Math.max(5, cur - 15),
        defaultMax: Math.min(98, cur + 15),
        defaultStep: 5,
        unit: '%',
      });
    } else if (node.type === 'input' && node.config.arrivalDist.type !== 'formula') {
      const cur = roundVal(getDistPrimaryParam(node.config.arrivalDist));
      const step = cur >= 6 ? 2 : cur >= 2 ? 0.5 : 0.2;
      options.push({
        kind: 'input_arrival_interval',
        targetId: node.id,
        label: `${node.name} · 到达间隔`,
        numberType: node.config.arrivalDist.numberType === 'integer' ? 'integer' : 'decimal',
        currentValue: cur,
        defaultMin: roundVal(Math.max(step, cur - step * 3)),
        defaultMax: roundVal(cur + step * 2),
        defaultStep: step,
        unit: model.settings.timeUnit,
      });
    } else if (node.type === 'hold' && node.config.mode !== 'wait-for-pickup') {
      const isClock = node.config.mode === 'clock-interval';
      const cur = isClock ? node.config.interval : node.config.threshold;
      const step = isClock ? 2 : 1;
      options.push({
        kind: 'hold_threshold',
        targetId: node.id,
        label: `${node.name} · ${isClock ? '放行周期' : '放行阈值'}`,
        numberType: isClock && !Number.isInteger(cur) ? 'decimal' : 'integer',
        integerLocked: !isClock,
        currentValue: cur,
        defaultMin: Math.max(1, cur - step * 2),
        defaultMax: cur + step * 2,
        defaultStep: step,
        unit: isClock ? model.settings.timeUnit : '个',
      });
    } else if (node.type === 'process' && node.config.delaySource === 'distribution') {
      options.push({
        kind: 'process_delay_scale',
        targetId: node.id,
        label: `${node.name} · 耗时倍率`,
        numberType: 'decimal',
        currentValue: 1,
        defaultMin: 0.7,
        defaultMax: 1.2,
        defaultStep: 0.1,
        unit: 'x',
      });
    }
  }

  return options;
}

export function buildDefaultOptimizationConfig(model: SimModel): OptimizationConfig {
  const available = listAvailableVariables(model);
  const variables: DecisionVariable[] = [];

  // Prefer all resource capacities first, plus Batch / Pick-Up / constant Bus dispatch if present
  const preferred = available.filter(
    (opt) =>
      opt.kind === 'resource_capacity' ||
      opt.kind === 'batch_size' ||
      opt.kind === 'pickup_max_qty'
  );

  // Also include constant-interval Input (e.g. Bus dispatch schedule) when Pickup exists
  const hasPickup = model.nodes.some((n) => n.type === 'pickup');
  if (hasPickup) {
    const constInput = model.nodes.find(
      (n): n is Extract<SimNode, { type: 'input' }> =>
        n.type === 'input' && n.config.arrivalDist.type === 'constant'
    );
    if (constInput) {
      const found = available.find(
        (o) => o.kind === 'input_arrival_interval' && o.targetId === constInput.id
      );
      if (found && !preferred.includes(found)) {
        preferred.push(found);
      }
    }
  }

  const picked = (preferred.length > 0 ? preferred : available).slice(0, 4);
  picked.forEach((opt, idx) => {
    variables.push({
      id: `var-${idx + 1}-${opt.targetId}`,
      enabled: true,
      kind: opt.kind,
      targetId: opt.targetId,
      label: opt.label,
      numberType: opt.numberType,
      ...(opt.integerLocked ? { integerLocked: true } : {}),
      currentValue: opt.currentValue,
      min: opt.defaultMin,
      max: opt.defaultMax,
      step: opt.defaultStep,
      unit: opt.unit,
    });
  });

  // Evaluate baseline once to set realistic default guardrails
  const baseMetrics = evaluateModelMetrics(model, 1);
  const defaultBudgetCap = Math.max(
    500,
    Math.round((baseMetrics.resourceCost * 1.45) / 100) * 100
  );
  const defaultMinThroughput = Math.max(1, Math.floor(baseMetrics.disposedCount * 0.95));

  return {
    objective: {
      mode: 'preset',
      metric: 'avgCycleTime',
      direction: 'minimize',
      customFormula: 'resourceCost + 40 * avgCycleTime',
    },
    guardrails: [
      {
        id: 'gr-cost',
        enabled: baseMetrics.resourceCost > 0,
        metric: 'resourceCost',
        operator: '<=',
        threshold: defaultBudgetCap,
      },
      {
        id: 'gr-tp',
        enabled: baseMetrics.disposedCount > 0,
        metric: 'disposedCount',
        operator: '>=',
        threshold: defaultMinThroughput,
      },
    ],
    variables,
    strategy: 'smart',
    maxEvaluations: 36,
    replications: 1,
  };
}

// ============================================================
// Candidate Generation & Synchronous / Chunked Optimizer
// ============================================================

function vectorKey(vars: DecisionVariable[], vals: Record<string, number>): string {
  return vars.map((v) => `${v.id}=${vals[v.id]}`).join('|');
}

function enumerateCartesian(
  vars: DecisionVariable[],
  domains: number[][],
  limit: number
): Record<string, number>[] {
  const results: Record<string, number>[] = [];
  const current: Record<string, number> = {};

  const dfs = (idx: number) => {
    if (results.length >= limit) return;
    if (idx === vars.length) {
      results.push({ ...current });
      return;
    }
    const v = vars[idx];
    for (const val of domains[idx]) {
      current[v.id] = val;
      dfs(idx + 1);
      if (results.length >= limit) return;
    }
  };

  dfs(0);
  return results;
}

export interface OptimizationStepper {
  totalPlanned: number;
  totalSpaceSize: number;
  exhaustedSpace: boolean;
  stepBatch: (batchSize: number) => {
    done: boolean;
    evaluatedCount: number;
    result: OptimizationResult;
  };
}

export function createOptimizationStepper(
  baseModel: SimModel,
  config: OptimizationConfig
): OptimizationStepper {
  const startedAt = Date.now();
  const activeVars = config.variables.filter((v) => v.enabled);
  const domains = activeVars.map((v) => getVariableDomainValues(v));

  let totalSpaceSize = 1;
  for (const dom of domains) {
    totalSpaceSize = Math.min(1_000_000, totalSpaceSize * Math.max(1, dom.length));
  }

  const maxEval = Math.max(2, Math.min(200, Math.round(config.maxEvaluations)));
  const rng = new SeededRandom(baseModel.settings.seed + 7919);
  const visited = new Set<string>();
  const candidates: OptimizationCandidate[] = [];

  let baselineCandidate: OptimizationCandidate | null = null;
  let bestFeasible: OptimizationCandidate | null = null;
  let bestOverall: OptimizationCandidate | null = null;

  const evaluateVector = (
    vals: Record<string, number>,
    isBaseline: boolean
  ): OptimizationCandidate => {
    const candidateModel = isBaseline
      ? baseModel
      : applyCandidateToModel(baseModel, activeVars, vals);
    const metrics = evaluateModelMetrics(candidateModel, config.replications);
    const objectiveValue = computeObjectiveValue(config.objective, metrics);
    const gr = evaluateGuardrails(config.guardrails, metrics);

    const cand: OptimizationCandidate = {
      iteration: candidates.length,
      isBaseline,
      values: { ...vals },
      metrics,
      objectiveValue,
      feasible: gr.feasible,
      violations: gr.violations,
      violationScore: gr.violationScore,
    };

    candidates.push(cand);
    if (isBaseline) {
      baselineCandidate = cand;
    }
    if (!bestOverall || isCandidateBetter(cand, bestOverall, config.objective.direction)) {
      bestOverall = cand;
    }
    if (
      cand.feasible &&
      (!bestFeasible || isCandidateBetter(cand, bestFeasible, config.objective.direction))
    ) {
      bestFeasible = cand;
    }
    return cand;
  };

  // Evaluate Baseline as iteration #0
  const baseVals = getBaselineVariableValues(activeVars);
  visited.add(vectorKey(activeVars, baseVals));
  evaluateVector(baseVals, true);

  // Decide exhaustive vs smart scatter + coordinate refinement
  const useExhaustive =
    activeVars.length === 0 ||
    config.strategy === 'grid' ||
    totalSpaceSize <= maxEval;

  let pendingQueue: Record<string, number>[] = [];

  if (activeVars.length > 0 && useExhaustive) {
    const allCombos = enumerateCartesian(activeVars, domains, maxEval + 1);
    pendingQueue = allCombos.filter((vec) => !visited.has(vectorKey(activeVars, vec)));
  } else if (activeVars.length > 0) {
    // Phase 1: Stratified Latin-like exploration + boundary corners + single-variable probes from baseline
    const explorationTarget = Math.max(8, Math.floor((maxEval - 1) * 0.55));

    // Single-variable step probes around baseline (fast gradient insight)
    for (let i = 0; i < activeVars.length; i++) {
      const v = activeVars[i];
      const dom = domains[i];
      for (const val of [dom[0], dom[Math.floor(dom.length / 2)], dom[dom.length - 1]]) {
        const probe = { ...baseVals, [v.id]: val };
        const k = vectorKey(activeVars, probe);
        if (!visited.has(k)) {
          pendingQueue.push(probe);
        }
      }
    }

    // Stratified random draws across full domain
    let attempts = 0;
    while (pendingQueue.length < explorationTarget && attempts < explorationTarget * 8) {
      attempts++;
      const vec: Record<string, number> = {};
      for (let i = 0; i < activeVars.length; i++) {
        const dom = domains[i];
        vec[activeVars[i].id] = dom[Math.floor(rng.next() * dom.length)];
      }
      const k = vectorKey(activeVars, vec);
      if (!visited.has(k) && !pendingQueue.some((p) => vectorKey(activeVars, p) === k)) {
        pendingQueue.push(vec);
      }
    }
  }

  const totalPlanned = Math.min(maxEval, totalSpaceSize + (visited.size > 0 ? 1 : 0));

  const generateLocalNeighbor = (): Record<string, number> | null => {
    if (activeVars.length === 0) return null;
    const anchor = bestFeasible ?? bestOverall ?? baselineCandidate!;

    // 1. Try systematic 1-step coordinate neighbors around best anchor
    for (let i = 0; i < activeVars.length; i++) {
      const v = activeVars[i];
      const dom = domains[i];
      const curVal = anchor.values[v.id];
      let nearestIdx = 0;
      let bestDist = Infinity;
      for (let d = 0; d < dom.length; d++) {
        const dist = Math.abs(dom[d] - curVal);
        if (dist < bestDist) {
          bestDist = dist;
          nearestIdx = d;
        }
      }
      for (const delta of [-1, 1, -2, 2]) {
        const idx = nearestIdx + delta;
        if (idx >= 0 && idx < dom.length) {
          const cand = { ...anchor.values, [v.id]: dom[idx] };
          if (!visited.has(vectorKey(activeVars, cand))) {
            return cand;
          }
        }
      }
    }

    // 2. Try 2-variable coupled perturbations around best anchor
    for (let tries = 0; tries < 40; tries++) {
      const cand = { ...anchor.values };
      const count = Math.min(activeVars.length, 2);
      for (let c = 0; c < count; c++) {
        const varIdx = Math.floor(rng.next() * activeVars.length);
        const v = activeVars[varIdx];
        const dom = domains[varIdx];
        cand[v.id] = dom[Math.floor(rng.next() * dom.length)];
      }
      if (!visited.has(vectorKey(activeVars, cand))) {
        return cand;
      }
    }
    return null;
  };

  let done = activeVars.length === 0;

  const buildResult = (): OptimizationResult => ({
    baseline: baselineCandidate!,
    bestFeasible,
    bestOverall: bestOverall!,
    candidates: [...candidates],
    totalSpaceSize,
    exhaustedSpace: visited.size >= totalSpaceSize,
    elapsedMs: Date.now() - startedAt,
  });

  return {
    totalPlanned: activeVars.length === 0 ? 1 : maxEval,
    totalSpaceSize,
    exhaustedSpace: totalSpaceSize <= maxEval,
    stepBatch(batchSize: number) {
      let ran = 0;
      while (!done && ran < batchSize && candidates.length < maxEval) {
        let nextVec: Record<string, number> | null = null;
        while (pendingQueue.length > 0 && !nextVec) {
          const popped = pendingQueue.shift()!;
          const k = vectorKey(activeVars, popped);
          if (!visited.has(k)) {
            nextVec = popped;
          }
        }
        if (!nextVec && !useExhaustive) {
          nextVec = generateLocalNeighbor();
        }
        if (!nextVec) {
          done = true;
          break;
        }
        visited.add(vectorKey(activeVars, nextVec));
        evaluateVector(nextVec, false);
        ran++;
      }

      if (
        candidates.length >= maxEval ||
        (useExhaustive && pendingQueue.length === 0) ||
        visited.size >= totalSpaceSize
      ) {
        done = true;
      }

      return {
        done,
        evaluatedCount: candidates.length,
        result: buildResult(),
      };
    },
  };
}

export function runOptimizationSync(
  baseModel: SimModel,
  config: OptimizationConfig
): OptimizationResult {
  const stepper = createOptimizationStepper(baseModel, config);
  let status = stepper.stepBatch(config.maxEvaluations + 5);
  while (!status.done) {
    status = stepper.stepBatch(config.maxEvaluations + 5);
  }
  return status.result;
}
