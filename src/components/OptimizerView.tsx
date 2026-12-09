import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Square,
  Target,
  Trash2,
} from 'lucide-react';
import {
  applyCandidateToModel,
  buildDefaultOptimizationConfig,
  createOptimizationStepper,
  evaluateModelMetrics,
  getVariableDomainValues,
  isCandidateBetter,
  isDecisionVarInteger,
  listAvailableVariables,
  METRIC_CATALOG,
  METRIC_MAP,
  validateCustomFormula,
  type DecisionVariable,
  type GuardrailOperator,
  type MetricKey,
  type MetricOrVarKey,
  type ObjectiveDirection,
  type OptimizationCandidate,
  type OptimizationConfig,
  type OptimizationGuardrail,
  type OptimizationResult,
  type OptimizationStepper,
  type SearchStrategy,
} from '../sim/optimizer';
import type { GlobalVariableDef, NumberType, SimModel } from '../sim/types';

interface OptimizerViewProps {
  model: SimModel;
  config: OptimizationConfig;
  result: OptimizationResult | null;
  onChangeConfig: (next: OptimizationConfig) => void;
  onChangeResult: (next: OptimizationResult | null) => void;
  onApplyOptimizedModel: (nextModel: SimModel) => void;
}

const QUICK_OBJECTIVES: Array<{
  label: string;
  metric: MetricKey;
  direction: ObjectiveDirection;
}> = [
  { label: '最小周期', metric: 'avgCycleTime', direction: 'minimize' },
  { label: '最低总成本', metric: 'resourceCost', direction: 'minimize' },
  { label: '最低单件成本', metric: 'unitCost', direction: 'minimize' },
  { label: '最短等待', metric: 'avgWaitTime', direction: 'minimize' },
  { label: '最大吞吐', metric: 'disposedCount', direction: 'maximize' },
];

const FORMULA_TOKENS: Array<{ key: MetricKey; hint: string }> = [
  { key: 'avgCycleTime', hint: '周期' },
  { key: 'resourceCost', hint: '总成本' },
  { key: 'unitCost', hint: '单件成本' },
  { key: 'avgWaitTime', hint: '等待' },
  { key: 'disposedCount', hint: '吞吐' },
  { key: 'maxSystemQueue', hint: '峰值队列' },
  { key: 'avgUtilization', hint: '利用率%' },
];

function getMetricOrVarMeta(
  key: MetricOrVarKey,
  modelVars?: GlobalVariableDef[]
): {
  label: string;
  shortLabel: string;
  unit: string;
  defaultDirection: ObjectiveDirection;
  precision: number;
} {
  if (key.startsWith('var:')) {
    const varName = key.slice(4);
    const found = (modelVars ?? []).find((v) => v.name === varName);
    const isRevenueLike = /rev|profit|income|收益|营收|利润/i.test(
      `${varName} ${found?.label ?? ''}`
    );
    return {
      label: found ? `${found.label} (${found.name})` : `变量 ${varName}`,
      shortLabel: found?.label || varName,
      unit: found?.unit || '',
      defaultDirection: isRevenueLike ? 'maximize' : 'minimize',
      precision: 1,
    };
  }
  const meta = METRIC_MAP[key as MetricKey];
  return (
    meta ?? {
      label: key,
      shortLabel: key,
      unit: '',
      defaultDirection: 'minimize',
      precision: 2,
    }
  );
}

function formatMetricVal(
  key: MetricOrVarKey,
  value: number,
  modelVars?: GlobalVariableDef[]
): string {
  const meta = getMetricOrVarMeta(key, modelVars);
  if (!Number.isFinite(value)) return '—';
  return value.toFixed(meta.precision);
}

function formatObjVal(
  config: OptimizationConfig,
  value: number,
  modelVars?: GlobalVariableDef[]
): string {
  if (!Number.isFinite(value)) return '—';
  if (config.objective.mode === 'custom') {
    return Math.abs(value) >= 100 ? value.toFixed(1) : value.toFixed(2);
  }
  return formatMetricVal(config.objective.metric, value, modelVars);
}

function formatDelta(
  before: number,
  after: number,
  lowerIsBetter: boolean
): { text: string; tone: string } {
  if (!Number.isFinite(before) || !Number.isFinite(after) || Math.abs(before) < 1e-9) {
    return { text: '0.0%', tone: 'text-slate-500' };
  }
  const pct = ((after - before) / Math.abs(before)) * 100;
  if (Math.abs(pct) < 0.05) {
    return { text: '0.0%', tone: 'text-slate-500' };
  }
  const improved = lowerIsBetter ? pct < 0 : pct > 0;
  return {
    text: `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`,
    tone: improved ? 'text-emerald-700 font-semibold' : 'text-rose-700 font-semibold',
  };
}

function ConvergenceChart({
  candidates,
  direction,
  bestFeasibleIter,
}: {
  candidates: OptimizationCandidate[];
  direction: ObjectiveDirection;
  bestFeasibleIter: number | null;
}) {
  if (candidates.length === 0) return null;

  const width = 620;
  const height = 196;
  const padL = 56;
  const padR = 18;
  const padT = 16;
  const padB = 28;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const allVals = candidates.map((c) => c.objectiveValue).filter(Number.isFinite);
  const feasVals = candidates
    .filter((c) => c.feasible && Number.isFinite(c.objectiveValue))
    .map((c) => c.objectiveValue);
  const focusVals = feasVals.length >= 2 ? feasVals : allVals;

  const rawMin = Math.min(...focusVals);
  const rawMax = Math.max(...focusVals);
  const span = Math.max(1e-3, rawMax - rawMin);
  const yMin = rawMin - span * 0.15;
  const yMax = rawMax + span * 0.28;
  const maxIter = Math.max(1, candidates.length - 1);

  const xOf = (iter: number) => padL + (iter / maxIter) * innerW;
  const yOf = (val: number) => {
    const clamped = Math.max(yMin, Math.min(yMax, val));
    return padT + innerH - ((clamped - yMin) / (yMax - yMin)) * innerH;
  };

  // Compute running best feasible step curve
  const bestPoints: Array<{ x: number; y: number }> = [];
  let runningBest: OptimizationCandidate | null = null;
  for (const c of candidates) {
    if (c.feasible) {
      if (!runningBest || isCandidateBetter(c, runningBest, direction)) {
        runningBest = c;
      }
    }
    if (runningBest) {
      const cx = xOf(c.iteration);
      const cy = yOf(runningBest.objectiveValue);
      if (bestPoints.length > 0) {
        bestPoints.push({ x: cx, y: bestPoints[bestPoints.length - 1].y });
      }
      bestPoints.push({ x: cx, y: cy });
    }
  }

  const bestPath =
    bestPoints.length > 1
      ? bestPoints
          .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
          .join(' ')
      : '';

  const yTicks = [0, 0.5, 1].map((r) => yMin + (yMax - yMin) * r);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-48 overflow-visible"
      role="img"
      aria-label="优化目标收敛轨迹图"
    >
      {/* Horizontal Grid */}
      {yTicks.map((val, i) => {
        const y = yOf(val);
        return (
          <g key={i}>
            <line
              x1={padL}
              y1={y}
              x2={width - padR}
              y2={y}
              stroke="#E2E8F0"
              strokeDasharray="3 3"
            />
            <text
              x={padL - 8}
              y={y + 3}
              textAnchor="end"
              fontSize={10}
              fill="#64748B"
              className="font-mono"
            >
              {Math.abs(val) >= 100 ? val.toFixed(0) : val.toFixed(1)}
            </text>
          </g>
        );
      })}

      {/* X Axis ticks */}
      {[0, Math.floor(maxIter / 2), maxIter].map((iter, i) => (
        <text
          key={i}
          x={xOf(iter)}
          y={height - 6}
          textAnchor="middle"
          fontSize={10}
          fill="#64748B"
          className="font-mono"
        >
          #{iter}
        </text>
      ))}

      {/* Best Feasible Step Line */}
      {bestPath && (
        <path
          d={bestPath}
          fill="none"
          stroke="#2563EB"
          strokeWidth={2}
          strokeLinejoin="round"
        />
      )}

      {/* Candidate points */}
      {candidates.map((c) => {
        const cx = xOf(c.iteration);
        const cy = yOf(c.objectiveValue);
        const isBest = bestFeasibleIter === c.iteration;

        if (!c.feasible) {
          return (
            <g key={c.iteration} transform={`translate(${cx}, ${cy})`}>
              <circle
                r={3.2}
                fill="#FFF1F2"
                stroke="#E11D48"
                strokeWidth={1.3}
              />
            </g>
          );
        }

        return (
          <g key={c.iteration} transform={`translate(${cx}, ${cy})`}>
            {isBest && (
              <circle
                r={8}
                fill="none"
                stroke="#059669"
                strokeWidth={1.5}
                strokeDasharray="2 2"
              />
            )}
            <circle
              r={isBest ? 4.8 : c.isBaseline ? 4.2 : 3.4}
              fill={isBest ? '#059669' : c.isBaseline ? '#0F172A' : '#3B82F6'}
              stroke="#FFFFFF"
              strokeWidth={1.2}
            />
          </g>
        );
      })}
    </svg>
  );
}

export function OptimizerView({
  model,
  config,
  result,
  onChangeConfig,
  onChangeResult,
  onApplyOptimizedModel,
}: OptimizerViewProps) {
  const [isSolving, setIsSolving] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number }>({
    current: 0,
    total: 0,
  });
  const [tableFilter, setTableFilter] = useState<'all' | 'feasible'>('all');
  const [sortMode, setSortMode] = useState<'rank' | 'iteration'>('rank');
  const [addVarSelection, setAddVarSelection] = useState<string>('');

  const stepperRef = useRef<OptimizationStepper | null>(null);
  const timerRef = useRef<number | null>(null);

  // Cleanup timer on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const availableOptions = useMemo(() => listAvailableVariables(model), [model]);

  const unaddedOptions = useMemo(() => {
    const existingKeys = new Set(
      config.variables.map((v) => `${v.kind}:${v.targetId}`)
    );
    return availableOptions.filter(
      (opt) => !existingKeys.has(`${opt.kind}:${opt.targetId}`)
    );
  }, [availableOptions, config.variables]);

  // Baseline live preview metrics before running
  const baselinePreview = useMemo(() => evaluateModelMetrics(model, 1), [model]);

  const enabledVariables = useMemo(
    () => config.variables.filter((v) => v.enabled),
    [config.variables]
  );

  const totalSpaceSize = useMemo(() => {
    if (enabledVariables.length === 0) return 0;
    return enabledVariables.reduce(
      (prod, v) => Math.min(1_000_000, prod * getVariableDomainValues(v).length),
      1
    );
  }, [enabledVariables]);

  const modelVars = model.variables ?? [];
  const extraVarNames = useMemo(() => modelVars.map((v) => v.name), [modelVars]);

  const formulaError = useMemo(() => {
    if (config.objective.mode !== 'custom') return null;
    return validateCustomFormula(config.objective.customFormula, extraVarNames);
  }, [config.objective.mode, config.objective.customFormula, extraVarNames]);

  const canRun = enabledVariables.length > 0 && !formulaError;

  const stopOptimization = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    stepperRef.current = null;
    setIsSolving(false);
  };

  const handleStartOptimization = () => {
    if (!canRun) return;
    stopOptimization();

    const stepper = createOptimizationStepper(model, config);
    stepperRef.current = stepper;
    setIsSolving(true);
    setProgress({ current: 1, total: stepper.totalPlanned });

    const pump = () => {
      if (!stepperRef.current) return;
      const stepRes = stepperRef.current.stepBatch(3);
      onChangeResult(stepRes.result);
      setProgress({
        current: stepRes.evaluatedCount,
        total: Math.max(stepRes.evaluatedCount, stepperRef.current.totalPlanned),
      });

      if (stepRes.done) {
        stepperRef.current = null;
        timerRef.current = null;
        setIsSolving(false);
        return;
      }

      timerRef.current = window.setTimeout(pump, 12);
    };

    timerRef.current = window.setTimeout(pump, 10);
  };

  const handleResetDefaults = () => {
    stopOptimization();
    onChangeConfig(buildDefaultOptimizationConfig(model));
    onChangeResult(null);
  };

  // --- Objective Handlers ---
  const updateObjective = (patch: Partial<OptimizationConfig['objective']>) => {
    onChangeConfig({
      ...config,
      objective: { ...config.objective, ...patch },
    });
  };

  // --- Guardrail Handlers ---
  const handleAddGuardrail = () => {
    const usedMetrics = new Set(config.guardrails.map((g) => g.metric));
    const nextMetric: MetricKey = !usedMetrics.has('avgWaitTime')
      ? 'avgWaitTime'
      : !usedMetrics.has('maxSystemQueue')
      ? 'maxSystemQueue'
      : !usedMetrics.has('resourceCost')
      ? 'resourceCost'
      : 'avgCycleTime';
    const meta = METRIC_MAP[nextMetric];
    const baseVal = baselinePreview[nextMetric];
    const threshold =
      meta.defaultDirection === 'minimize'
        ? Math.max(1, Math.round(baseVal * 1.1 * 10) / 10)
        : Math.max(1, Math.floor(baseVal * 0.9));

    const newGuardrail: OptimizationGuardrail = {
      id: `gr-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      enabled: true,
      metric: nextMetric,
      operator: meta.defaultDirection === 'minimize' ? '<=' : '>=',
      threshold,
    };
    onChangeConfig({
      ...config,
      guardrails: [...config.guardrails, newGuardrail],
    });
  };

  const updateGuardrail = (
    id: string,
    patch: Partial<OptimizationGuardrail>
  ) => {
    onChangeConfig({
      ...config,
      guardrails: config.guardrails.map((g) =>
        g.id === id ? { ...g, ...patch } : g
      ),
    });
  };

  const removeGuardrail = (id: string) => {
    onChangeConfig({
      ...config,
      guardrails: config.guardrails.filter((g) => g.id !== id),
    });
  };

  // --- Decision Variable Handlers ---
  const handleAddVariable = (optionKey: string) => {
    if (!optionKey) return;
    const found = unaddedOptions.find(
      (opt) => `${opt.kind}:${opt.targetId}` === optionKey
    );
    if (!found) return;
    const newVar: DecisionVariable = {
      id: `var-${Date.now()}-${found.targetId}`,
      enabled: true,
      kind: found.kind,
      targetId: found.targetId,
      label: found.label,
      numberType: found.numberType,
      ...(found.integerLocked ? { integerLocked: true } : {}),
      currentValue: found.currentValue,
      min: found.defaultMin,
      max: found.defaultMax,
      step: found.defaultStep,
      unit: found.unit,
    };
    onChangeConfig({
      ...config,
      variables: [...config.variables, newVar],
    });
    setAddVarSelection('');
  };

  const updateVariable = (id: string, patch: Partial<DecisionVariable>) => {
    onChangeConfig({
      ...config,
      variables: config.variables.map((v) =>
        v.id === id ? { ...v, ...patch } : v
      ),
    });
  };

  const removeVariable = (id: string) => {
    onChangeConfig({
      ...config,
      variables: config.variables.filter((v) => v.id !== id),
    });
  };

  const handleApplyCandidate = (candidate: OptimizationCandidate) => {
    const nextModel = applyCandidateToModel(
      model,
      config.variables,
      candidate.values
    );
    onApplyOptimizedModel(nextModel);
  };

  // Displayed candidates table
  const displayedCandidates = useMemo(() => {
    if (!result) return [];
    const list =
      tableFilter === 'feasible'
        ? result.candidates.filter((c) => c.feasible)
        : [...result.candidates];
    if (sortMode === 'rank') {
      list.sort((a, b) => {
        if (a.iteration === b.iteration) return 0;
        return isCandidateBetter(a, b, config.objective.direction) ? -1 : 1;
      });
    } else {
      list.sort((a, b) => a.iteration - b.iteration);
    }
    return list;
  }, [result, tableFilter, sortMode, config.objective.direction]);

  const winner = result?.bestFeasible ?? result?.bestOverall ?? null;
  const objectiveLabel =
    config.objective.mode === 'custom'
      ? `自定义 (${config.objective.customFormula})`
      : getMetricOrVarMeta(config.objective.metric, modelVars).shortLabel;

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-6">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* Page Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">
              仿真参数优化器 (Optimizer)
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              针对当前模型「{model.name}」自定义优化目标、护栏约束与决策变量，自动搜索全局最优参数配置。
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetDefaults}
              disabled={isSolving}
              className="h-9 px-3.5 bg-white hover:bg-slate-50 disabled:opacity-50 border border-slate-200 text-slate-700 text-xs font-medium rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>恢复默认配置</span>
            </button>

            {isSolving ? (
              <button
                type="button"
                onClick={stopOptimization}
                className="h-9 px-4 bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Square className="w-3.5 h-3.5" />
                <span>
                  停止求解 ({progress.current}/{progress.total})
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStartOptimization}
                disabled={!canRun}
                className="h-9 px-4 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-xs font-medium rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                <span>开始优化求解</span>
              </button>
            )}
          </div>
        </div>

        {/* Main 2-Column Optimization Workbench */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT COLUMN: Objectives, Guardrails, Decision Variables */}
          <div className="lg:col-span-5 space-y-4">
            {/* 1. Objectives Card */}
            <section
              aria-label="优化目标设置"
              className="bg-white border border-slate-200 rounded-lg p-4 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Target className="w-4 h-4 text-blue-600" />
                  <h2 className="text-sm font-semibold text-slate-900">
                    1. 优化目标 (Objectives)
                  </h2>
                </div>
                <div
                  role="tablist"
                  aria-label="目标模式切换"
                  className="flex items-center bg-slate-100 p-0.5 rounded-md"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={config.objective.mode === 'preset'}
                    onClick={() => updateObjective({ mode: 'preset' })}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                      config.objective.mode === 'preset'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    标准 KPI
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={config.objective.mode === 'custom'}
                    onClick={() => updateObjective({ mode: 'custom' })}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                      config.objective.mode === 'custom'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    自定义公式
                  </button>
                </div>
              </div>

              {config.objective.mode === 'preset' ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-12 gap-2">
                    <div className="col-span-4">
                      <label
                        htmlFor="opt-direction"
                        className="block text-[11px] text-slate-500 mb-1"
                      >
                        优化方向
                      </label>
                      <select
                        id="opt-direction"
                        value={config.objective.direction}
                        onChange={(e) =>
                          updateObjective({
                            direction: e.target.value as ObjectiveDirection,
                          })
                        }
                        className="w-full h-8 px-2 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-500"
                      >
                        <option value="minimize">最小化 (Min)</option>
                        <option value="maximize">最大化 (Max)</option>
                      </select>
                    </div>
                    <div className="col-span-8">
                      <label
                        htmlFor="opt-metric"
                        className="block text-[11px] text-slate-500 mb-1"
                      >
                        目标指标
                      </label>
                      <select
                        id="opt-metric"
                        value={config.objective.metric}
                        onChange={(e) => {
                          const nextKey = e.target.value as MetricOrVarKey;
                          updateObjective({
                            metric: nextKey,
                            direction: getMetricOrVarMeta(nextKey, modelVars)
                              .defaultDirection,
                          });
                        }}
                        className="w-full h-8 px-2 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-500"
                      >
                        <optgroup label="标准仿真 KPI">
                          {METRIC_CATALOG.map((m) => (
                            <option key={m.key} value={m.key}>
                              {m.label}
                            </option>
                          ))}
                        </optgroup>
                        {modelVars.length > 0 && (
                          <optgroup label="模型全局变量 (Variables)">
                            {modelVars.map((v) => (
                              <option key={v.id} value={`var:${v.name}`}>
                                {v.label} ({v.name}
                                {v.unit ? ` · ${v.unit}` : ''})
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                    </div>
                  </div>

                  {/* Quick Objective Presets */}
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_OBJECTIVES.map((q) => {
                      const active =
                        config.objective.metric === q.metric &&
                        config.objective.direction === q.direction;
                      return (
                        <button
                          key={q.label}
                          type="button"
                          onClick={() =>
                            updateObjective({
                              metric: q.metric,
                              direction: q.direction,
                            })
                          }
                          className={`px-2 py-1 text-[11px] rounded border transition-colors cursor-pointer whitespace-nowrap ${
                            active
                              ? 'bg-blue-50 border-blue-300 text-blue-700 font-medium'
                              : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {q.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-12 gap-2">
                    <div className="col-span-4">
                      <label
                        htmlFor="opt-custom-dir"
                        className="block text-[11px] text-slate-500 mb-1"
                      >
                        优化方向
                      </label>
                      <select
                        id="opt-custom-dir"
                        value={config.objective.direction}
                        onChange={(e) =>
                          updateObjective({
                            direction: e.target.value as ObjectiveDirection,
                          })
                        }
                        className="w-full h-8 px-2 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-500"
                      >
                        <option value="minimize">最小化 (Min)</option>
                        <option value="maximize">最大化 (Max)</option>
                      </select>
                    </div>
                    <div className="col-span-8">
                      <label
                        htmlFor="opt-custom-formula"
                        className="block text-[11px] text-slate-500 mb-1"
                      >
                        目标函数表达式 (支持 + - * / 与括号)
                      </label>
                      <input
                        id="opt-custom-formula"
                        type="text"
                        value={config.objective.customFormula}
                        onChange={(e) =>
                          updateObjective({ customFormula: e.target.value })
                        }
                        placeholder="例如: resourceCost + 40 * avgCycleTime"
                        className={`w-full h-8 px-2.5 text-xs font-mono bg-white border rounded focus:outline-none ${
                          formulaError
                            ? 'border-rose-400 focus:border-rose-500'
                            : 'border-slate-200 focus:border-blue-500'
                        }`}
                      />
                    </div>
                  </div>

                  {formulaError && (
                    <div
                      role="alert"
                      className="text-[11px] text-rose-600 bg-rose-50 border border-rose-200 rounded px-2.5 py-1.5"
                    >
                      {formulaError}
                    </div>
                  )}

                  <div className="space-y-1">
                    <div className="text-[11px] text-slate-400">
                      点击插入可用指标变量：
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {FORMULA_TOKENS.map((t) => (
                        <button
                          key={t.key}
                          type="button"
                          onClick={() => {
                            const cur = config.objective.customFormula.trim();
                            const sep =
                              cur.length === 0 || /[+\-*/(]$/.test(cur)
                                ? ' '
                                : ' + ';
                            updateObjective({
                              customFormula: `${cur}${cur ? sep : ''}${t.key}`,
                            });
                          }}
                          className="px-2 py-0.5 text-[11px] font-mono bg-slate-50 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-slate-700 rounded cursor-pointer"
                        >
                          {t.key}
                          <span className="text-slate-400 ml-1 font-sans">
                            {t.hint}
                          </span>
                        </button>
                      ))}
                      {modelVars.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => {
                            const cur = config.objective.customFormula.trim();
                            const sep =
                              cur.length === 0 || /[+\-*/(]$/.test(cur)
                                ? ' '
                                : ' + ';
                            updateObjective({
                              customFormula: `${cur}${cur ? sep : ''}${v.name}`,
                            });
                          }}
                          className="px-2 py-0.5 text-[11px] font-mono bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 rounded cursor-pointer"
                        >
                          {v.name}
                          <span className="text-sky-600 ml-1 font-sans">
                            {v.label}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* 2. Guardrails / Constraints Card */}
            <section
              aria-label="护栏与约束条件"
              className="bg-white border border-slate-200 rounded-lg p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <h2 className="text-sm font-semibold text-slate-900">
                    2. 护栏与约束条件 (Guardrails)
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={handleAddGuardrail}
                  className="h-7 px-2.5 text-[11px] font-medium bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 rounded flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3 h-3" />
                  <span>添加护栏</span>
                </button>
              </div>

              {config.guardrails.length === 0 ? (
                <p className="text-xs text-slate-500 py-2">
                  暂无护栏约束。可添加成本上限、最大排队长度或最低吞吐量要求作为可行解筛选条件。
                </p>
              ) : (
                <div className="space-y-2">
                  {config.guardrails.map((g, idx) => {
                    const meta = getMetricOrVarMeta(g.metric, modelVars);
                    return (
                      <div
                        key={g.id}
                        className={`flex items-center gap-1.5 p-2 rounded border ${
                          g.enabled
                            ? 'bg-slate-50/70 border-slate-200'
                            : 'bg-slate-50/30 border-slate-100 opacity-60'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={g.enabled}
                          aria-label={`启用护栏 ${idx + 1}`}
                          onChange={(e) =>
                            updateGuardrail(g.id, { enabled: e.target.checked })
                          }
                          className="accent-blue-600 cursor-pointer shrink-0"
                        />
                        <select
                          aria-label={`护栏 ${idx + 1} 指标`}
                          value={g.metric}
                          onChange={(e) =>
                            updateGuardrail(g.id, {
                              metric: e.target.value as MetricOrVarKey,
                            })
                          }
                          className="flex-1 min-w-0 h-7 px-1.5 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-500"
                        >
                          <optgroup label="标准仿真 KPI">
                            {METRIC_CATALOG.map((m) => (
                              <option key={m.key} value={m.key}>
                                {m.shortLabel} ({m.unit})
                              </option>
                            ))}
                          </optgroup>
                          {modelVars.length > 0 && (
                            <optgroup label="模型全局变量">
                              {modelVars.map((v) => (
                                <option key={v.id} value={`var:${v.name}`}>
                                  {v.label} ({v.name})
                                </option>
                              ))}
                            </optgroup>
                          )}
                        </select>
                        <select
                          aria-label={`护栏 ${idx + 1} 比较符`}
                          value={g.operator}
                          onChange={(e) =>
                            updateGuardrail(g.id, {
                              operator: e.target.value as GuardrailOperator,
                            })
                          }
                          className="w-14 h-7 px-1 text-xs font-mono bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-500"
                        >
                          <option value="<=">&lt;=</option>
                          <option value=">=">&gt;=</option>
                          <option value="<">&lt;</option>
                          <option value=">">&gt;</option>
                        </select>
                        <input
                          type="number"
                          aria-label={`护栏 ${idx + 1} 阈值`}
                          step="any"
                          value={g.threshold}
                          onChange={(e) =>
                            updateGuardrail(g.id, {
                              threshold: Number(e.target.value),
                            })
                          }
                          className="w-20 h-7 px-2 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-500"
                        />
                        <span className="text-[10px] font-mono text-slate-400 w-7 truncate shrink-0">
                          {meta.unit}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeGuardrail(g.id)}
                          aria-label={`删除护栏 ${idx + 1}`}
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 3. Decision Variables Card */}
            <section
              aria-label="决策变量设置"
              className="bg-white border border-slate-200 rounded-lg p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-indigo-600" />
                  <h2 className="text-sm font-semibold text-slate-900">
                    3. 优化变量 (Decision Variables)
                  </h2>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-slate-500">
                  空间 {totalSpaceSize.toLocaleString()} 组合
                </span>
              </div>

              {/* Add Variable Selector */}
              {unaddedOptions.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="选择要添加的决策变量"
                    value={addVarSelection}
                    onChange={(e) => setAddVarSelection(e.target.value)}
                    className="flex-1 h-8 px-2 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-500"
                  >
                    <option value="">选择资源或模块参数加入优化...</option>
                    {unaddedOptions.map((opt) => (
                      <option
                        key={`${opt.kind}:${opt.targetId}`}
                        value={`${opt.kind}:${opt.targetId}`}
                      >
                        {opt.label} [{opt.numberType === 'integer' ? '整数' : '小数'}] (当前 {opt.currentValue} {opt.unit})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!addVarSelection}
                    onClick={() => handleAddVariable(addVarSelection)}
                    className="h-8 px-2.5 text-xs font-medium bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white rounded flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>添加</span>
                  </button>
                </div>
              )}

              {config.variables.length === 0 ? (
                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded p-2.5">
                  请至少添加 1 个优化变量（如资源数量、打包批量或发车间隔）才能运行优化。
                </p>
              ) : (
                <div className="space-y-2">
                  {config.variables.map((v) => {
                    const count = getVariableDomainValues(v).length;
                    const isInt = isDecisionVarInteger(v);
                    const handleNumTypeChange = (nextType: NumberType) => {
                      if (v.integerLocked) return;
                      if (nextType === 'integer') {
                        const nextMin = Math.round(v.min);
                        const nextMax = Math.max(nextMin, Math.round(v.max));
                        const nextStep = Math.max(1, Math.round(v.step || 1));
                        updateVariable(v.id, {
                          numberType: 'integer',
                          min: nextMin,
                          max: nextMax,
                          step: nextStep,
                        });
                      } else {
                        updateVariable(v.id, {
                          numberType: 'decimal',
                        });
                      }
                    };
                    return (
                      <div
                        key={v.id}
                        className={`p-2.5 rounded border space-y-2 ${
                          v.enabled
                            ? 'bg-slate-50/70 border-slate-200'
                            : 'bg-slate-50/30 border-slate-100 opacity-60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <label className="flex items-center gap-2 min-w-0 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={v.enabled}
                              onChange={(e) =>
                                updateVariable(v.id, { enabled: e.target.checked })
                              }
                              className="accent-blue-600 cursor-pointer shrink-0"
                            />
                            <span className="text-xs font-medium text-slate-800 truncate">
                              {v.label}
                            </span>
                          </label>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-[11px] font-mono tabular-nums text-slate-500">
                              当前 {isInt ? Math.round(v.currentValue) : v.currentValue} {v.unit} · {count} 档
                            </span>
                            <button
                              type="button"
                              onClick={() => removeVariable(v.id)}
                              aria-label={`移除变量 ${v.label}`}
                              className="text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-4 gap-1.5">
                          <div>
                            <label
                              htmlFor={`${v.id}-numtype`}
                              className="block text-[10px] text-slate-500 mb-0.5"
                            >
                              数值属性
                            </label>
                            <select
                              id={`${v.id}-numtype`}
                              aria-label={`${v.label} 数值属性`}
                              disabled={Boolean(v.integerLocked)}
                              title={
                                v.integerLocked
                                  ? '数量/批量类参数固定为整数'
                                  : '选择参数为整数或小数'
                              }
                              value={isInt ? 'integer' : 'decimal'}
                              onChange={(e) =>
                                handleNumTypeChange(e.target.value as NumberType)
                              }
                              className="w-full h-7 px-1 text-[11px] bg-white disabled:bg-slate-100 disabled:text-slate-500 border border-slate-200 rounded focus:outline-none focus:border-blue-500"
                            >
                              <option value="integer">整数</option>
                              <option value="decimal">小数</option>
                            </select>
                          </div>
                          <div>
                            <label
                              htmlFor={`${v.id}-min`}
                              className="block text-[10px] text-slate-500 mb-0.5"
                            >
                              下限 (Min)
                            </label>
                            <input
                              id={`${v.id}-min`}
                              type="number"
                              step={isInt ? 1 : 'any'}
                              value={v.min}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                updateVariable(v.id, {
                                  min: isInt ? Math.round(val) : val,
                                });
                              }}
                              className="w-full h-7 px-2 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-500"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`${v.id}-max`}
                              className="block text-[10px] text-slate-500 mb-0.5"
                            >
                              上限 (Max)
                            </label>
                            <input
                              id={`${v.id}-max`}
                              type="number"
                              step={isInt ? 1 : 'any'}
                              value={v.max}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                updateVariable(v.id, {
                                  max: isInt ? Math.round(val) : val,
                                });
                              }}
                              className="w-full h-7 px-2 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-500"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`${v.id}-step`}
                              className="block text-[10px] text-slate-500 mb-0.5"
                            >
                              步长 (Step)
                            </label>
                            <input
                              id={`${v.id}-step`}
                              type="number"
                              min={isInt ? 1 : 0.01}
                              step={isInt ? 1 : 'any'}
                              value={v.step}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                updateVariable(v.id, {
                                  step: isInt
                                    ? Math.max(1, Math.round(val || 1))
                                    : Math.max(0.01, val),
                                });
                              }}
                              className="w-full h-7 px-2 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-500"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Solver Settings Footer */}
              <div className="pt-2.5 border-t border-slate-100 grid grid-cols-3 gap-2">
                <div>
                  <label
                    htmlFor="opt-strategy"
                    className="block text-[10px] text-slate-500 mb-1"
                  >
                    搜索策略
                  </label>
                  <select
                    id="opt-strategy"
                    value={config.strategy}
                    onChange={(e) =>
                      onChangeConfig({
                        ...config,
                        strategy: e.target.value as SearchStrategy,
                      })
                    }
                    className="w-full h-7 px-1.5 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-500"
                  >
                    <option value="smart">智能混合搜索</option>
                    <option value="grid">全网格穷举</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="opt-max-eval"
                    className="block text-[10px] text-slate-500 mb-1"
                  >
                    最大评估次数
                  </label>
                  <input
                    id="opt-max-eval"
                    type="number"
                    min={6}
                    max={150}
                    value={config.maxEvaluations}
                    onChange={(e) =>
                      onChangeConfig({
                        ...config,
                        maxEvaluations: Math.max(
                          6,
                          Math.min(150, Number(e.target.value) || 24)
                        ),
                      })
                    }
                    className="w-full h-7 px-2 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label
                    htmlFor="opt-replications"
                    className="block text-[10px] text-slate-500 mb-1"
                  >
                    重复次数 (Reps)
                  </label>
                  <input
                    id="opt-replications"
                    type="number"
                    min={1}
                    max={5}
                    value={config.replications}
                    onChange={(e) =>
                      onChangeConfig({
                        ...config,
                        replications: Math.max(
                          1,
                          Math.min(5, Number(e.target.value) || 1)
                        ),
                      })
                    }
                    className="w-full h-7 px-2 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>
            </section>
          </div>

          {/* RIGHT COLUMN: Live Results, Best Feasible Summary, Convergence Chart, Candidates Table */}
          <div className="lg:col-span-7 space-y-4">
            {!result ? (
              <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
                <div className="space-y-1.5">
                  <div className="text-xs font-mono text-blue-700">
                    BASELINE PREVIEW · SEED {model.settings.seed} ·{' '}
                    {model.settings.horizon} {model.settings.timeUnit}
                  </div>
                  <h2 className="text-base font-semibold text-slate-900">
                    当前基准模型指标基线
                  </h2>
                  <p className="text-xs text-slate-500">
                    确认左侧优化目标、护栏约束与决策变量范围后，点击右上角「开始优化求解」，求解器将在同随机数种子下评估候选方案并收敛至最优配置。
                  </p>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3.5 rounded-md bg-slate-50 border border-slate-200/80">
                    <div className="text-[11px] text-slate-500">平均驻留周期</div>
                    <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-1">
                      {baselinePreview.avgCycleTime.toFixed(2)}
                      <span className="text-xs font-normal text-slate-400 ml-1">
                        {model.settings.timeUnit}
                      </span>
                    </div>
                  </div>
                  <div className="p-3.5 rounded-md bg-slate-50 border border-slate-200/80">
                    <div className="text-[11px] text-slate-500">资源运营总成本</div>
                    <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-1">
                      ¥{baselinePreview.resourceCost.toFixed(0)}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-md bg-slate-50 border border-slate-200/80">
                    <div className="text-[11px] text-slate-500">系统完工吞吐</div>
                    <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-1">
                      {baselinePreview.disposedCount.toFixed(0)}
                      <span className="text-xs font-normal text-slate-400 ml-1">
                        件
                      </span>
                    </div>
                  </div>
                  <div className="p-3.5 rounded-md bg-slate-50 border border-slate-200/80">
                    <div className="text-[11px] text-slate-500">平均排队等待</div>
                    <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-1">
                      {baselinePreview.avgWaitTime.toFixed(2)}
                      <span className="text-xs font-normal text-slate-400 ml-1">
                        {model.settings.timeUnit}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-between text-xs text-slate-500 border-t border-slate-100">
                  <span>
                    已启用 {enabledVariables.length} 个决策变量，共{' '}
                    <strong className="font-mono text-slate-800">
                      {totalSpaceSize.toLocaleString()}
                    </strong>{' '}
                    种离散组合
                  </span>
                  <button
                    type="button"
                    disabled={!canRun}
                    onClick={handleStartOptimization}
                    className="h-8 px-3.5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-xs font-medium rounded-md flex items-center gap-1.5 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>立即运行优化</span>
                  </button>
                </div>
              </section>
            ) : (
              <>
                {/* Best Solution Comparison Card */}
                {winner && (
                  <section
                    aria-label="最优求解方案"
                    className={`bg-white border rounded-lg p-5 space-y-4 ${
                      result.bestFeasible
                        ? 'border-emerald-200'
                        : 'border-amber-300'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          {result.bestFeasible ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                          )}
                          <h2 className="text-sm font-semibold text-slate-900">
                            {result.bestFeasible
                              ? `最优可行方案 · 迭代 #${winner.iteration}`
                              : `未找到完全满足护栏的方案（以下展示最接近约束的 #${winner.iteration}）`}
                          </h2>
                        </div>
                        <p className="text-xs text-slate-500 font-mono tabular-nums">
                          已评估 {result.candidates.length} 组配置 · 可行解{' '}
                          {result.candidates.filter((c) => c.feasible).length} 组 ·{' '}
                          {result.exhaustedSpace ? '已遍历完整空间' : '智能启发式收敛'}{' '}
                          ({result.elapsedMs} ms)
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleApplyCandidate(winner)}
                        className="h-8 px-3.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>应用最优方案到画布</span>
                      </button>
                    </div>

                    {/* KPI Before -> After Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {(() => {
                        const objDelta = formatDelta(
                          result.baseline.objectiveValue,
                          winner.objectiveValue,
                          config.objective.direction === 'minimize'
                        );
                        const companionPool: MetricKey[] = [
                          'avgCycleTime',
                          'avgWaitTime',
                          'resourceCost',
                          'disposedCount',
                          'maxSystemQueue',
                        ];
                        const companionMetrics = companionPool
                          .filter(
                            (k) =>
                              config.objective.mode === 'custom' ||
                              k !== config.objective.metric
                          )
                          .slice(0, 3);

                        return (
                          <>
                            <div className="p-3 rounded-md bg-blue-50/60 border border-blue-200/70 space-y-1">
                              <div className="text-[11px] text-blue-700 font-medium truncate">
                                目标: {objectiveLabel}
                              </div>
                              <div className="flex items-center gap-1.5 font-mono tabular-nums text-xs">
                                <span className="text-slate-500">
                                  {formatObjVal(config, result.baseline.objectiveValue, modelVars)}
                                </span>
                                <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                                <span className="font-semibold text-slate-900 text-sm">
                                  {formatObjVal(config, winner.objectiveValue, modelVars)}
                                </span>
                              </div>
                              <div className={`text-[11px] font-mono tabular-nums ${objDelta.tone}`}>
                                {objDelta.text}
                              </div>
                            </div>

                            {companionMetrics.map((mKey) => {
                              const meta = METRIC_MAP[mKey];
                              const beforeVal = result.baseline.metrics[mKey];
                              const afterVal = winner.metrics[mKey];
                              const delta = formatDelta(
                                beforeVal,
                                afterVal,
                                meta.defaultDirection === 'minimize'
                              );
                              return (
                                <div
                                  key={mKey}
                                  className="p-3 rounded-md bg-slate-50 border border-slate-200/80 space-y-1"
                                >
                                  <div className="text-[11px] text-slate-500 truncate">
                                    {meta.shortLabel} ({meta.unit})
                                  </div>
                                  <div className="flex items-center gap-1.5 font-mono tabular-nums text-xs">
                                    <span className="text-slate-500">
                                      {formatMetricVal(mKey, beforeVal)}
                                    </span>
                                    <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                                    <span className="font-semibold text-slate-900 text-sm">
                                      {formatMetricVal(mKey, afterVal)}
                                    </span>
                                  </div>
                                  <div
                                    className={`text-[11px] font-mono tabular-nums ${delta.tone}`}
                                  >
                                    {delta.text}
                                  </div>
                                </div>
                              );
                            })}
                          </>
                        );
                      })()}
                    </div>

                    {/* Recommended Parameter Values */}
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-slate-500">
                        最优参数配置方案：
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {enabledVariables.map((v) => {
                          const baseV = result.baseline.values[v.id] ?? v.currentValue;
                          const optV = winner.values[v.id] ?? baseV;
                          const changed = Math.abs(optV - baseV) > 1e-6;
                          return (
                            <div
                              key={v.id}
                              className={`px-3 py-2 rounded border flex items-center justify-between text-xs ${
                                changed
                                  ? 'bg-emerald-50/60 border-emerald-200'
                                  : 'bg-slate-50 border-slate-200/70'
                              }`}
                            >
                              <span className="text-slate-700 truncate pr-2">
                                {v.label}
                              </span>
                              <span className="font-mono tabular-nums shrink-0 flex items-center gap-1.5">
                                <span className="text-slate-400">{baseV}</span>
                                <ArrowRight className="w-3 h-3 text-slate-400" />
                                <strong
                                  className={
                                    changed ? 'text-emerald-700' : 'text-slate-700'
                                  }
                                >
                                  {optV} {v.unit}
                                </strong>
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </section>
                )}

                {/* Convergence Trajectory Chart */}
                <section
                  aria-label="收敛轨迹图"
                  className="bg-white border border-slate-200 rounded-lg p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-slate-800">
                      目标函数收敛轨迹 ({config.objective.direction === 'minimize' ? '越低越优' : '越高越优'})
                    </h3>
                    <div className="flex items-center gap-3 text-[11px] text-slate-500">
                      <span className="flex items-center gap-1">
                        <span className="w-3 h-0.5 bg-blue-600 inline-block" />
                        最优可行轨迹
                      </span>
                      <span className="flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full bg-emerald-600 inline-block" />
                        最优点
                      </span>
                      <span className="flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full border border-rose-600 bg-rose-50 inline-block" />
                        违反护栏
                      </span>
                    </div>
                  </div>
                  <ConvergenceChart
                    candidates={result.candidates}
                    direction={config.objective.direction}
                    bestFeasibleIter={result.bestFeasible?.iteration ?? null}
                  />
                </section>

                {/* Evaluated Candidates Table */}
                <section
                  aria-label="候选方案评估明细"
                  className="bg-white border border-slate-200 rounded-lg overflow-hidden"
                >
                  <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-slate-800">
                      候选参数组合明细 ({displayedCandidates.length} /{' '}
                      {result.candidates.length})
                    </h3>
                    <div className="flex items-center gap-2">
                      <div className="flex items-center bg-slate-100 p-0.5 rounded text-[11px]">
                        <button
                          type="button"
                          onClick={() => setTableFilter('all')}
                          className={`px-2 py-0.5 rounded cursor-pointer ${
                            tableFilter === 'all'
                              ? 'bg-white text-slate-900 font-medium'
                              : 'text-slate-500'
                          }`}
                        >
                          全部
                        </button>
                        <button
                          type="button"
                          onClick={() => setTableFilter('feasible')}
                          className={`px-2 py-0.5 rounded cursor-pointer ${
                            tableFilter === 'feasible'
                              ? 'bg-white text-slate-900 font-medium'
                              : 'text-slate-500'
                          }`}
                        >
                          仅可行解
                        </button>
                      </div>
                      <select
                        aria-label="候选列表排序方式"
                        value={sortMode}
                        onChange={(e) =>
                          setSortMode(e.target.value as 'rank' | 'iteration')
                        }
                        className="h-6 px-2 text-[11px] bg-white border border-slate-200 rounded"
                      >
                        <option value="rank">按优劣排序</option>
                        <option value="iteration">按迭代顺序</option>
                      </select>
                    </div>
                  </div>

                  <div className="overflow-x-auto max-h-72 overflow-y-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-50 sticky top-0 border-b border-slate-200 text-[11px] text-slate-500">
                        <tr>
                          <th className="py-2 px-3 font-medium whitespace-nowrap">
                            迭代
                          </th>
                          <th className="py-2 px-3 font-medium whitespace-nowrap">
                            护栏状态
                          </th>
                          {enabledVariables.map((v) => (
                            <th
                              key={v.id}
                              className="py-2 px-2.5 font-medium whitespace-nowrap max-w-[110px] truncate"
                              title={v.label}
                            >
                              {v.label.split(' · ')[0]}
                            </th>
                          ))}
                          <th className="py-2 px-2.5 font-medium text-right whitespace-nowrap">
                            目标值
                          </th>
                          <th className="py-2 px-2.5 font-medium text-right whitespace-nowrap">
                            周期
                          </th>
                          <th className="py-2 px-2.5 font-medium text-right whitespace-nowrap">
                            成本 ¥
                          </th>
                          <th className="py-2 px-3 font-medium text-right whitespace-nowrap">
                            操作
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                        {displayedCandidates.map((cand) => {
                          const isBest =
                            result.bestFeasible?.iteration === cand.iteration;
                          return (
                            <tr
                              key={cand.iteration}
                              className={
                                isBest
                                  ? 'bg-emerald-50/50'
                                  : cand.isBaseline
                                  ? 'bg-slate-50/70'
                                  : 'hover:bg-slate-50/60'
                              }
                            >
                              <td className="py-2 px-3 whitespace-nowrap text-slate-700">
                                #{cand.iteration}
                                {cand.isBaseline && (
                                  <span className="ml-1 font-sans text-[10px] text-slate-400">
                                    基准
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-3 whitespace-nowrap font-sans">
                                {cand.feasible ? (
                                  <span className="text-[11px] text-emerald-700 font-medium">
                                    {isBest ? '最优可行' : '可行'}
                                  </span>
                                ) : (
                                  <span
                                    className="text-[11px] text-rose-600"
                                    title={cand.violations
                                      .map(
                                        (vi) =>
                                          `${getMetricOrVarMeta(vi.metric, modelVars).shortLabel} ${vi.actual.toFixed(1)} 不满足 ${vi.operator} ${vi.threshold}`
                                      )
                                      .join('；')}
                                  >
                                    违约 {cand.violations.length} 项
                                  </span>
                                )}
                              </td>
                              {enabledVariables.map((v) => (
                                <td
                                  key={v.id}
                                  className="py-2 px-2.5 text-slate-800 whitespace-nowrap"
                                >
                                  {cand.values[v.id]}
                                </td>
                              ))}
                              <td className="py-2 px-2.5 text-right font-semibold text-slate-900 whitespace-nowrap">
                                {formatObjVal(config, cand.objectiveValue, modelVars)}
                              </td>
                              <td className="py-2 px-2.5 text-right text-slate-600 whitespace-nowrap">
                                {cand.metrics.avgCycleTime.toFixed(2)}
                              </td>
                              <td className="py-2 px-2.5 text-right text-slate-600 whitespace-nowrap">
                                {cand.metrics.resourceCost.toFixed(0)}
                              </td>
                              <td className="py-2 px-3 text-right font-sans whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => handleApplyCandidate(cand)}
                                  className="text-[11px] text-blue-600 hover:text-blue-800 font-medium cursor-pointer"
                                >
                                  采用
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
