import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  GripHorizontal,
  GripVertical,
  Pin,
  Plus,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { validateSafeFormula } from '../sim/expr';
import {
  DEFAULT_LIVE_METRICS,
  LIVE_METRIC_COLORS,
  evaluateMetricAtPoint,
  formatChartAxisValue,
  formatMetricReadout,
  getBuiltinMetricOptions,
  getMetricFormulaKnownVars,
} from '../sim/liveMetrics';
import type {
  ChartAxisFormat,
  ChartDisplayOptions,
  GlobalVariableDef,
  LiveMetricSeries,
  ResourceDef,
  SimSnapshot,
  TimeUnit,
  TraceEntry,
} from '../sim/types';

interface BottomTelemetryDrawerProps {
  snapshot: SimSnapshot;
  timeUnit: TimeUnit;
  variables?: GlobalVariableDef[];
  resources?: ResourceDef[];
  isOpen: boolean;
  onToggle: () => void;
  onPinChartToCanvas?: (metric: LiveMetricSeries) => void;
}

const DRAWER_PREFS_KEY = 'flowsim_drawer_chart_prefs_v1';

interface DrawerChartPrefs extends ChartDisplayOptions {
  drawerHeight: number;
}

const DEFAULT_DRAWER_PREFS: DrawerChartPrefs = {
  drawerHeight: 188,
  xAxisFormat: 'auto',
  yAxisFormat: 'auto',
  xUnit: '',
  yUnit: '',
  yMin: null,
  yMax: null,
  yTicks: 3,
};

function loadDrawerPrefs(): DrawerChartPrefs {
  try {
    const raw = localStorage.getItem(DRAWER_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DrawerChartPrefs>;
      return {
        ...DEFAULT_DRAWER_PREFS,
        ...parsed,
        drawerHeight: Math.min(380, Math.max(152, Number(parsed.drawerHeight) || 188)),
      };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_DRAWER_PREFS;
}

const AXIS_FORMAT_OPTIONS: { value: ChartAxisFormat; label: string }[] = [
  { value: 'auto', label: '自动' },
  { value: 'integer', label: '整数' },
  { value: 'decimal1', label: '1位小数' },
  { value: 'decimal2', label: '2位小数' },
  { value: 'percent', label: '百分比 %' },
  { value: 'currency', label: '金额 ¥' },
  { value: 'clock', label: '时钟 HH:MM' },
];

type TraceFilter =
  | 'all'
  | 'create'
  | 'resource'
  | 'queue'
  | 'batch'
  | 'hold'
  | 'variable'
  | 'assign'
  | 'decide'
  | 'dispose';

const CATEGORY_LABELS: Record<
  TraceEntry['category'],
  { label: string; color: string }
> = {
  create: { label: '创建', color: 'text-emerald-700' },
  seize: { label: '占用', color: 'text-blue-700' },
  queue: { label: '排队', color: 'text-amber-700' },
  delay: { label: '处理', color: 'text-slate-700' },
  release: { label: '释放', color: 'text-teal-700' },
  assign: { label: '赋值', color: 'text-amber-700' },
  decide: { label: '分流', color: 'text-violet-700' },
  batch: { label: '打包', color: 'text-teal-700' },
  disbatch: { label: '拆包', color: 'text-cyan-700' },
  hold: { label: '暂存', color: 'text-orange-700' },
  pickup: { label: '拾取', color: 'text-indigo-700' },
  variable: { label: '变量', color: 'text-sky-700' },
  custom: { label: '函数', color: 'text-fuchsia-700' },
  dispose: { label: '离开', color: 'text-rose-700' },
};

export function BottomTelemetryDrawer({
  snapshot,
  timeUnit,
  variables = [],
  resources: resourceDefs = [],
  isOpen,
  onToggle,
  onPinChartToCanvas,
}: BottomTelemetryDrawerProps) {
  const [activeTab, setActiveTab] = useState<'charts' | 'trace'>('charts');
  const [traceFilter, setTraceFilter] = useState<TraceFilter>('all');
  const [activeMetrics, setActiveMetrics] = useState<LiveMetricSeries[]>(
    () => DEFAULT_LIVE_METRICS
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [axisSettingsOpen, setAxisSettingsOpen] = useState(false);
  const [customLabel, setCustomLabel] = useState('');
  const [customFormula, setCustomFormula] = useState('');
  const [prefs, setPrefs] = useState<DrawerChartPrefs>(() => loadDrawerPrefs());
  const [resizingDrawer, setResizingDrawer] = useState<{
    startY: number;
    origH: number;
  } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(DRAWER_PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // ignore storage errors
    }
  }, [prefs]);

  useEffect(() => {
    if (!resizingDrawer) return;
    const onMove = (e: PointerEvent) => {
      const dy = resizingDrawer.startY - e.clientY;
      const nextH = Math.min(380, Math.max(152, Math.round(resizingDrawer.origH + dy)));
      setPrefs((prev) => ({ ...prev, drawerHeight: nextH }));
    };
    const onUp = () => setResizingDrawer(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [resizingDrawer]);

  const resources = Object.values(snapshot.resourceStats);
  const builtinOptions = useMemo(
    () => getBuiltinMetricOptions(timeUnit),
    [timeUnit]
  );

  const knownFormulaVars = useMemo(
    () => getMetricFormulaKnownVars(variables),
    [variables]
  );

  const customFormulaErr = useMemo(() => {
    if (!customFormula.trim()) return null;
    return validateSafeFormula(customFormula, knownFormulaVars);
  }, [customFormula, knownFormulaVars]);

  const toggleMetric = (metric: LiveMetricSeries) => {
    setActiveMetrics((prev) => {
      const exists = prev.some((m) => m.id === metric.id);
      if (exists) {
        return prev.length > 1 ? prev.filter((m) => m.id !== metric.id) : prev;
      }
      const nextColor =
        metric.color ||
        LIVE_METRIC_COLORS[prev.length % LIVE_METRIC_COLORS.length];
      return [...prev.slice(-4), { ...metric, color: nextColor }];
    });
  };

  const handleAddCustomFormulaMetric = () => {
    const expr = customFormula.trim();
    if (!expr || customFormulaErr) return;
    const label = customLabel.trim() || expr.slice(0, 16);
    const id = `formula:${Date.now()}`;
    const color =
      LIVE_METRIC_COLORS[activeMetrics.length % LIVE_METRIC_COLORS.length];
    const created: LiveMetricSeries = {
      id,
      label,
      source: 'formula',
      key: expr,
      color,
    };
    setActiveMetrics((prev) => [...prev.slice(-4), created]);
    setCustomLabel('');
    setCustomFormula('');
    setPickerOpen(false);
  };

  const filteredTrace = snapshot.trace.filter((entry) => {
    if (traceFilter === 'all') return true;
    if (traceFilter === 'resource') {
      return entry.category === 'seize' || entry.category === 'release';
    }
    if (traceFilter === 'batch') {
      return entry.category === 'batch' || entry.category === 'disbatch';
    }
    if (traceFilter === 'hold') {
      return entry.category === 'hold' || entry.category === 'pickup';
    }
    if (traceFilter === 'variable') {
      return entry.category === 'variable' || entry.category === 'custom';
    }
    return entry.category === traceFilter;
  });

  // Compute series paths (auto-normalized per series when magnitudes diverge > 4x)
  const points = snapshot.timeSeries;
  const maxTime =
    snapshot.isComplete || snapshot.clock >= snapshot.horizon * 0.85
      ? Math.max(1, snapshot.horizon)
      : Math.max(1, Math.ceil((snapshot.clock * 1.15) / 5) * 5 || 20);

  const seriesMeta = useMemo(() => {
    const computed = activeMetrics.map((metric) => {
      const vals = points.map((p) => evaluateMetricAtPoint(metric, p));
      const minV = vals.length > 0 ? Math.min(0, ...vals) : 0;
      const maxV = vals.length > 0 ? Math.max(1, ...vals) : 4;
      const latest = vals.length > 0 ? vals[vals.length - 1] : 0;
      return { metric, vals, minV, maxV, latest };
    });

    const maxes = computed.map((c) => Math.max(1e-6, c.maxV - c.minV));
    const maxSpan = Math.max(4, ...maxes);
    const minSpan = Math.min(...maxes);
    const multiScale = computed.length > 1 && maxSpan / Math.max(1e-6, minSpan) > 4;

    return { computed, maxSpan, multiScale };
  }, [activeMetrics, points]);

  const drawerH = prefs.drawerHeight;
  const chartW = 560;
  const chartH = Math.max(100, drawerH - 52);
  const padL = 48;
  const padR = 12;
  const padT = 10;
  const padB = 22;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;

  const toX = (t: number) => padL + (t / maxTime) * innerW;

  const primarySeries = seriesMeta.computed[0];
  const autoMin = primarySeries ? primarySeries.minV : 0;
  const autoMax = seriesMeta.multiScale
    ? primarySeries?.maxV ?? 4
    : Math.max(4, ...seriesMeta.computed.map((c) => c.maxV));

  const hasCustomMin =
    prefs.yMin !== null && prefs.yMin !== undefined && Number.isFinite(prefs.yMin);
  const hasCustomMax =
    prefs.yMax !== null && prefs.yMax !== undefined && Number.isFinite(prefs.yMax);
  const primaryMin = hasCustomMin ? Number(prefs.yMin) : autoMin;
  const primaryMax =
    hasCustomMax && Number(prefs.yMax) > primaryMin
      ? Number(prefs.yMax)
      : Math.max(primaryMin + 1, autoMax);

  const yTickFracs =
    prefs.yTicks === 5 ? [0, 0.25, 0.5, 0.75, 1] : [0, 0.5, 1];
  const xTickFracs =
    prefs.xTicks === 5 ? [0, 0.25, 0.5, 0.75, 1] : [0, 0.5, 1];

  const xFmt = prefs.xAxisFormat ?? 'auto';
  const yFmt = prefs.yAxisFormat ?? 'auto';
  const xUnitLabel = prefs.xUnit?.trim() || timeUnit;
  const yUnitLabel = prefs.yUnit?.trim() ?? primarySeries?.metric.unit ?? '';

  const startChartDrag = (
    e: React.DragEvent,
    kind: 'chart' | 'metric',
    metric: LiveMetricSeries
  ) => {
    e.stopPropagation();
    e.dataTransfer.setData(
      'application/flowsim-chart',
      JSON.stringify({ kind, metric })
    );
    e.dataTransfer.effectAllowed = 'copy';
  };

  return (
    <section
      aria-label="实时仿真监控台"
      className="bg-white border-t border-slate-200 shrink-0 flex flex-col relative"
    >
      {/* Top Drag-Resize Handle when drawer is open */}
      {isOpen && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="拖拽调整监控面板高度"
          title="上下拖拽调整实时曲线面板高度"
          onPointerDown={(e) => {
            e.preventDefault();
            setResizingDrawer({ startY: e.clientY, origH: drawerH });
          }}
          className="h-1.5 w-full cursor-ns-resize bg-transparent hover:bg-blue-500/20 transition-colors flex items-center justify-center group"
        >
          <GripHorizontal className="w-3.5 h-2.5 text-slate-300 group-hover:text-blue-600" />
        </div>
      )}

      {/* Drawer Header Bar */}
      <div className="h-9 px-4 border-b border-slate-100 flex items-center justify-between gap-4 bg-slate-50/70">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'charts'}
              onClick={() => {
                setActiveTab('charts');
                if (!isOpen) onToggle();
              }}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'charts' && isOpen
                  ? 'bg-white text-slate-900 shadow-2xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              实时曲线与自定义指标
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'trace'}
              onClick={() => {
                setActiveTab('trace');
                if (!isOpen) onToggle();
              }}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'trace' && isOpen
                  ? 'bg-white text-slate-900 shadow-2xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              离散事件日志 ({snapshot.eventsProcessed})
            </button>
          </div>

          <div className="hidden lg:flex items-center gap-3 text-xs text-slate-500 font-mono tabular-nums">
            <span>
              创建 <strong className="text-slate-900">{snapshot.createdCount}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              在制 WIP <strong className="text-blue-700">{snapshot.wip}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              完工 <strong className="text-emerald-700">{snapshot.disposedCount}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              均周期{' '}
              <strong className="text-slate-900">
                {snapshot.avgCycleTime.toFixed(2)} {timeUnit}
              </strong>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isOpen && (
            <div className="hidden sm:flex items-center border border-slate-200 rounded bg-white overflow-hidden">
              {(
                [
                  [168, 'S'],
                  [236, 'M'],
                  [320, 'L'],
                ] as [number, string][]
              ).map(([hVal, lbl]) => {
                const active = Math.abs(drawerH - hVal) < 20;
                return (
                  <button
                    key={lbl}
                    type="button"
                    onClick={() => setPrefs((p) => ({ ...p, drawerHeight: hVal }))}
                    title={`切换曲线高度为 ${lbl} (${hVal}px)`}
                    className={`px-1.5 py-0.5 text-[10px] font-mono cursor-pointer transition-colors ${
                      active
                        ? 'bg-blue-600 text-white font-semibold'
                        : 'text-slate-500 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    {lbl}
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            onClick={onToggle}
            aria-expanded={isOpen}
            className="text-xs text-slate-600 hover:text-slate-900 flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <span>{isOpen ? '收起面板' : '展开监控'}</span>
            {isOpen ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Custom Metric Picker Popover */}
      {isOpen && pickerOpen && (
        <div
          style={{ bottom: drawerH + 44 }}
          className="absolute left-4 z-40 w-[390px] max-w-[calc(100vw-2rem)] bg-white border border-slate-200 rounded-lg shadow-xl p-3 space-y-3"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <span className="text-xs font-semibold text-slate-900">
              添加实时曲线监控指标
            </span>
            <button
              type="button"
              onClick={() => setPickerOpen(false)}
              className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-slate-500">系统核心指标</div>
            <div className="flex flex-wrap gap-1.5">
              {builtinOptions.map((opt) => {
                const selected = activeMetrics.some((m) => m.id === opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => toggleMetric(opt)}
                    className={`px-2 py-1 text-[11px] rounded border cursor-pointer transition-colors ${
                      selected
                        ? 'bg-blue-50 border-blue-400 text-blue-800 font-medium'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {variables.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-slate-500">
                模型全局变量 (Variables)
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
                {variables.map((v, idx) => {
                  const id = `var:${v.name}`;
                  const selected = activeMetrics.some((m) => m.id === id);
                  const metricObj: LiveMetricSeries = {
                    id,
                    label: v.label || v.name,
                    source: 'variable',
                    key: v.name,
                    color: LIVE_METRIC_COLORS[(idx + 2) % LIVE_METRIC_COLORS.length],
                    unit: v.unit || undefined,
                  };
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => toggleMetric(metricObj)}
                      className={`px-2 py-1 text-[11px] rounded border cursor-pointer transition-colors font-mono ${
                        selected
                          ? 'bg-sky-50 border-sky-400 text-sky-800 font-medium'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {v.label || v.name} ({v.name})
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {resourceDefs.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-slate-500">
                单资源实时利用率 (%)
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-16 overflow-y-auto">
                {resourceDefs.map((r) => {
                  const id = `res:${r.id}`;
                  const selected = activeMetrics.some((m) => m.id === id);
                  const metricObj: LiveMetricSeries = {
                    id,
                    label: `${r.name}利用率`,
                    source: 'resource',
                    key: r.id,
                    color: r.color,
                    unit: '%',
                  };
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => toggleMetric(metricObj)}
                      className={`px-2 py-1 text-[11px] rounded border cursor-pointer transition-colors ${
                        selected
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-800 font-medium'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {r.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="pt-2 border-t border-slate-100 space-y-1.5">
            <div className="text-[11px] font-medium text-slate-600">
              自定义公式指标 (如 <code className="font-mono">totalRevenue - totalPenalty</code>)
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={customLabel}
                onChange={(e) => setCustomLabel(e.target.value)}
                placeholder="指标名称"
                className="w-24 h-7 px-2 text-xs border border-slate-200 rounded"
              />
              <input
                type="text"
                value={customFormula}
                onChange={(e) => setCustomFormula(e.target.value)}
                placeholder="公式: wip + totalQueue"
                className={`flex-1 h-7 px-2 text-xs font-mono border rounded ${
                  customFormulaErr ? 'border-rose-400' : 'border-slate-200'
                }`}
              />
              <button
                type="button"
                disabled={!customFormula.trim() || Boolean(customFormulaErr)}
                onClick={handleAddCustomFormulaMetric}
                className="h-7 px-2.5 text-xs font-medium bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white rounded cursor-pointer"
              >
                添加
              </button>
            </div>
            {customFormulaErr && (
              <p className="text-[10px] text-rose-600">{customFormulaErr}</p>
            )}
          </div>
        </div>
      )}

      {/* Axis Formatting & Size Settings Popover */}
      {isOpen && axisSettingsOpen && (
        <div
          style={{ bottom: drawerH + 44 }}
          className="absolute left-40 z-40 w-[330px] max-w-[calc(100vw-2rem)] bg-white border border-slate-200 rounded-lg shadow-xl p-3 space-y-2.5"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
            <span className="text-xs font-semibold text-slate-900">
              曲线坐标轴格式与尺寸
            </span>
            <button
              type="button"
              onClick={() => setAxisSettingsOpen(false)}
              className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] text-slate-500 mb-0.5">
                X 轴刻度格式
              </label>
              <select
                value={xFmt}
                onChange={(e) =>
                  setPrefs((p) => ({
                    ...p,
                    xAxisFormat: e.target.value as ChartAxisFormat,
                  }))
                }
                className="w-full h-7 px-1.5 text-xs border border-slate-200 rounded bg-white"
              >
                {AXIS_FORMAT_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] text-slate-500 mb-0.5">
                Y 轴数值格式
              </label>
              <select
                value={yFmt}
                onChange={(e) =>
                  setPrefs((p) => ({
                    ...p,
                    yAxisFormat: e.target.value as ChartAxisFormat,
                  }))
                }
                className="w-full h-7 px-1.5 text-xs border border-slate-200 rounded bg-white"
              >
                {AXIS_FORMAT_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] text-slate-500 mb-0.5">
                X 轴单位 (默认 {timeUnit})
              </label>
              <input
                type="text"
                value={prefs.xUnit ?? ''}
                onChange={(e) => setPrefs((p) => ({ ...p, xUnit: e.target.value }))}
                placeholder={timeUnit}
                className="w-full h-7 px-2 text-xs font-mono border border-slate-200 rounded"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-500 mb-0.5">
                Y 轴后缀/单位
              </label>
              <input
                type="text"
                value={prefs.yUnit ?? ''}
                onChange={(e) => setPrefs((p) => ({ ...p, yUnit: e.target.value }))}
                placeholder="如 件 / % / 元"
                className="w-full h-7 px-2 text-xs font-mono border border-slate-200 rounded"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-500 mb-0.5">
                Y 轴下限 (空=自动)
              </label>
              <input
                type="number"
                value={prefs.yMin ?? ''}
                onChange={(e) =>
                  setPrefs((p) => ({
                    ...p,
                    yMin: e.target.value === '' ? null : Number(e.target.value),
                  }))
                }
                placeholder="自动"
                className="w-full h-7 px-2 text-xs font-mono border border-slate-200 rounded"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-500 mb-0.5">
                Y 轴上限 (空=自动)
              </label>
              <input
                type="number"
                value={prefs.yMax ?? ''}
                onChange={(e) =>
                  setPrefs((p) => ({
                    ...p,
                    yMax: e.target.value === '' ? null : Number(e.target.value),
                  }))
                }
                placeholder="自动"
                className="w-full h-7 px-2 text-xs font-mono border border-slate-200 rounded"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-600">
              <span>刻度密度:</span>
              {[3, 5].map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() =>
                    setPrefs((p) => ({ ...p, yTicks: cnt, xTicks: cnt }))
                  }
                  className={`px-2 py-0.5 rounded border text-[10px] cursor-pointer ${
                    (prefs.yTicks ?? 3) === cnt
                      ? 'bg-blue-50 border-blue-400 text-blue-700 font-medium'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {cnt} 档
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setPrefs(DEFAULT_DRAWER_PREFS)}
              className="text-[11px] text-slate-500 hover:text-slate-900 underline cursor-pointer"
            >
              恢复默认
            </button>
          </div>
        </div>
      )}

      {/* Drawer Content */}
      {isOpen && (
        <div style={{ height: drawerH }} className="overflow-hidden">
          {activeTab === 'charts' ? (
            <div className="h-full grid grid-cols-12 divide-x divide-slate-200">
              {/* Custom Multi-Metric Time-Series (Draggable to Canvas!) */}
              <div
                draggable
                onDragStart={(e) =>
                  startChartDrag(
                    e,
                    'chart',
                    activeMetrics[0] ?? DEFAULT_LIVE_METRICS[0]
                  )
                }
                title="可直接拖拽此监控曲线到画布空白处，或直接拖放到画布上的 Variable 变量模块上！"
                className="col-span-7 px-4 py-2 flex flex-col justify-between group cursor-grab active:cursor-grabbing min-h-0"
              >
                <div className="flex items-center justify-between gap-2 text-xs min-w-0 shrink-0">
                  <div className="flex items-center gap-1.5 shrink-0">
                    <GripVertical className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="font-semibold text-slate-800 whitespace-nowrap">
                      实时曲线
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setAxisSettingsOpen(false);
                        setPickerOpen((v) => !v);
                      }}
                      className="px-1.5 py-0.5 text-[11px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded flex items-center gap-0.5 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3 h-3" />
                      <span>自定义指标</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPickerOpen(false);
                        setAxisSettingsOpen((v) => !v);
                      }}
                      title="配置 X/Y 轴数字格式、单位、刻度范围与面板尺寸"
                      className={`px-1.5 py-0.5 text-[11px] font-medium rounded flex items-center gap-0.5 cursor-pointer whitespace-nowrap shrink-0 border ${
                        axisSettingsOpen
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 border-slate-200'
                      }`}
                    >
                      <SlidersHorizontal className="w-3 h-3" />
                      <span>坐标轴</span>
                    </button>
                    {onPinChartToCanvas && activeMetrics[0] && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onPinChartToCanvas(activeMetrics[0]);
                        }}
                        title="固定当前主指标监控图到画布（也可直接拖拽曲线到画布或 Variable 模块上）"
                        className="px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded flex items-center gap-0.5 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Pin className="w-3 h-3" />
                        <span>固定到画布</span>
                      </button>
                    )}
                  </div>

                  {/* Draggable Metric Legend Chips */}
                  <div className="flex-1 min-w-0 flex items-center justify-end gap-1.5 overflow-x-auto py-0.5">
                    {seriesMeta.computed.map(({ metric, latest }) => (
                      <div
                        key={metric.id}
                        draggable
                        onDragStart={(e) => startChartDrag(e, 'metric', metric)}
                        title={`拖拽「${metric.label}」曲线到画布或 Variable 节点`}
                        className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-50 border border-slate-200 text-[10px] text-slate-700 whitespace-nowrap shrink-0 cursor-grab hover:border-blue-300"
                      >
                        <span
                          className="w-2 h-2 rounded-xs shrink-0"
                          style={{ backgroundColor: metric.color }}
                        />
                        <span className="truncate max-w-[74px]">{metric.label}</span>
                        <strong className="font-mono text-slate-900">
                          {formatMetricReadout(latest, metric.unit)}
                        </strong>
                        {activeMetrics.length > 1 && (
                          <button
                            type="button"
                            aria-label={`移除指标 ${metric.label}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleMetric(metric);
                            }}
                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <svg
                  viewBox={`0 0 ${chartW} ${chartH}`}
                  style={{ height: Math.max(96, drawerH - 46) }}
                  className="w-full overflow-visible"
                  role="img"
                  aria-label="自定义实时指标时间序列曲线"
                >
                  {/* Grid lines */}
                  {yTickFracs.map((frac) => {
                    const y = padT + innerH * (1 - frac);
                    const val = primaryMin + (primaryMax - primaryMin) * frac;
                    const yLabel = seriesMeta.multiScale
                      ? `${Math.round(frac * 100)}%`
                      : formatChartAxisValue(val, yFmt, {
                          unit: yUnitLabel,
                          timeUnit,
                          maxAxisVal: primaryMax,
                        });
                    return (
                      <g key={frac}>
                        <line
                          x1={padL}
                          y1={y}
                          x2={chartW - padR}
                          y2={y}
                          stroke="#E2E8F0"
                          strokeWidth={1}
                        />
                        <text
                          x={padL - 6}
                          y={y + 3}
                          textAnchor="end"
                          fontSize={9}
                          fill="#94A3B8"
                          className="font-mono"
                        >
                          {yLabel}
                        </text>
                      </g>
                    );
                  })}

                  {/* X-axis labels */}
                  {xTickFracs.map((frac) => {
                    const x = padL + innerW * frac;
                    const tVal = maxTime * frac;
                    const xText = formatChartAxisValue(tVal, xFmt, {
                      unit: xFmt === 'clock' ? undefined : ` ${xUnitLabel}`,
                      timeUnit,
                      maxAxisVal: maxTime,
                    });
                    return (
                      <text
                        key={frac}
                        x={x}
                        y={chartH - 4}
                        textAnchor={
                          frac === 0 ? 'start' : frac === 1 ? 'end' : 'middle'
                        }
                        fontSize={9}
                        fill="#94A3B8"
                        className="font-mono"
                      >
                        {xText}
                      </text>
                    );
                  })}

                  {points.length > 1 &&
                    seriesMeta.computed.map(({ metric, vals, minV, maxV }, sIdx) => {
                      const low =
                        seriesMeta.multiScale
                          ? minV
                          : primaryMin;
                      const high =
                        seriesMeta.multiScale
                          ? maxV
                          : primaryMax;
                      const span = Math.max(1e-6, high - low);
                      const d = vals
                        .map((v, i) => {
                          const x = toX(points[i].time);
                          const clamped = Math.min(high, Math.max(low, v));
                          const y = padT + innerH - ((clamped - low) / span) * innerH;
                          return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                        })
                        .join(' ');
                      return (
                        <path
                          key={metric.id}
                          d={d}
                          fill="none"
                          stroke={metric.color}
                          strokeWidth={sIdx === 0 ? 1.85 : 1.5}
                          strokeDasharray={sIdx % 2 === 1 ? '4 2' : undefined}
                        />
                      );
                    })}
                </svg>
              </div>

              {/* Resource Utilization Bars (Each resource bar also draggable to canvas!) */}
              <div className="col-span-5 px-4 py-2.5 overflow-y-auto space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800">
                    资源瞬时占用与时间加权利用率
                  </span>
                  <span className="text-[11px] font-mono text-slate-400">
                    BUSY / CAP
                  </span>
                </div>

                {resources.length === 0 ? (
                  <p className="text-xs text-slate-400">尚未定义共享资源。</p>
                ) : (
                  <div className="space-y-2.5">
                    {resources.map((res) => {
                      const pct = Math.min(100, res.utilization * 100);
                      const resMetric: LiveMetricSeries = {
                        id: `res:${res.resourceId}`,
                        label: `${res.name}利用率`,
                        source: 'resource',
                        key: res.resourceId,
                        color: res.color,
                        unit: '%',
                      };
                      return (
                        <div
                          key={res.resourceId}
                          draggable
                          onDragStart={(e) => startChartDrag(e, 'metric', resMetric)}
                          title="可拖拽此资源利用率曲线到画布监控"
                          className="space-y-1 cursor-grab"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-slate-800 truncate">
                              {res.name}
                            </span>
                            <span className="font-mono tabular-nums text-[11px] text-slate-600 shrink-0">
                              忙 {res.busy}/{res.capacity} · 利用率{' '}
                              <strong className="text-slate-900">
                                {pct.toFixed(1)}%
                              </strong>
                            </span>
                          </div>
                          <div className="w-full h-2 bg-slate-100 rounded-xs overflow-hidden">
                            <div
                              style={{
                                width: `${pct}%`,
                                backgroundColor: res.color,
                              }}
                              className="h-full transition-all duration-150"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="h-full flex flex-col">
              {/* Filter strip */}
              <div className="px-4 py-1.5 border-b border-slate-100 flex items-center gap-1.5 overflow-x-auto shrink-0">
                {(
                  [
                    ['all', '全部事件'],
                    ['create', '创建'],
                    ['resource', '占用/释放'],
                    ['batch', '打包/拆包'],
                    ['hold', '暂存/拾取'],
                    ['queue', '排队'],
                    ['assign', '赋值'],
                    ['variable', '变量/函数'],
                    ['decide', '分流'],
                    ['dispose', '离开'],
                  ] as [TraceFilter, string][]
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTraceFilter(key)}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                      traceFilter === key
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Trace Table */}
              <div className="flex-1 overflow-y-auto px-4">
                {filteredTrace.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400">
                    暂无事件记录。点击“运行仿真”或“单步执行”查看离散事件调度轨迹。
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-white text-[11px] text-slate-400 border-b border-slate-100">
                      <tr>
                        <th className="py-1.5 font-medium w-24">仿真时钟</th>
                        <th className="py-1.5 font-medium w-16">事件</th>
                        <th className="py-1.5 font-medium w-28">实体</th>
                        <th className="py-1.5 font-medium w-36">所在模块</th>
                        <th className="py-1.5 font-medium">动作明细</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredTrace.slice(0, 80).map((entry) => {
                        const meta = CATEGORY_LABELS[entry.category];
                        return (
                          <tr key={entry.id} className="hover:bg-slate-50">
                            <td className="py-1 font-mono tabular-nums text-slate-500">
                              {entry.time.toFixed(2)} {timeUnit}
                            </td>
                            <td className={`py-1 font-medium ${meta.color}`}>
                              {meta.label}
                            </td>
                            <td className="py-1 font-mono text-slate-700 truncate">
                              #{entry.entityId} {entry.entityType}
                            </td>
                            <td className="py-1 text-slate-700 truncate">
                              {entry.nodeName}
                            </td>
                            <td className="py-1 text-slate-600 truncate">
                              {entry.message}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
