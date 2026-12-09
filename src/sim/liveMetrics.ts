import { evaluateSafeFormula } from './expr.ts';
import type {
  ChartAxisFormat,
  GlobalVariableDef,
  LiveMetricSeries,
  TimeSeriesPoint,
  TimeUnit,
} from './types.ts';

export const LIVE_METRIC_COLORS = [
  '#2563EB',
  '#D97706',
  '#059669',
  '#7C3AED',
  '#E11D48',
  '#0891B2',
  '#EA580C',
];

export const DEFAULT_LIVE_METRICS: LiveMetricSeries[] = [
  {
    id: 'builtin:wip',
    label: '系统 WIP',
    source: 'builtin',
    key: 'wip',
    color: '#2563EB',
  },
  {
    id: 'builtin:totalQueue',
    label: '排队总数',
    source: 'builtin',
    key: 'totalQueue',
    color: '#D97706',
  },
];

export function getBuiltinMetricOptions(timeUnit: TimeUnit): LiveMetricSeries[] {
  return [
    {
      id: 'builtin:wip',
      label: '系统 WIP',
      source: 'builtin',
      key: 'wip',
      color: '#2563EB',
      unit: '件',
    },
    {
      id: 'builtin:totalQueue',
      label: '排队总数',
      source: 'builtin',
      key: 'totalQueue',
      color: '#D97706',
      unit: '件',
    },
    {
      id: 'builtin:completed',
      label: '累计完工数',
      source: 'builtin',
      key: 'completed',
      color: '#059669',
      unit: '件',
    },
    {
      id: 'builtin:avgUtilization',
      label: '平均资源利用率',
      source: 'builtin',
      key: 'avgUtilization',
      color: '#7C3AED',
      unit: '%',
    },
    {
      id: 'builtin:throughput',
      label: '实时吞吐率',
      source: 'builtin',
      key: 'throughput',
      color: '#0891B2',
      unit: `/${timeUnit}`,
    },
    {
      id: 'builtin:avgCycleTime',
      label: '平均周期时间',
      source: 'builtin',
      key: 'avgCycleTime',
      color: '#E11D48',
      unit: timeUnit,
    },
  ];
}

export function getMetricFormulaKnownVars(variables: GlobalVariableDef[]): string[] {
  return [
    'clock',
    'wip',
    'completed',
    'disposed',
    'totalQueue',
    'queueLen',
    'avgUtilization',
    'throughput',
    'avgCycleTime',
    'cycleTime',
    ...variables.map((v) => v.name).filter(Boolean),
  ];
}

export function evaluateMetricAtPoint(
  metric: LiveMetricSeries,
  point: TimeSeriesPoint
): number {
  switch (metric.source) {
    case 'builtin': {
      switch (metric.key) {
        case 'wip':
          return point.wip;
        case 'totalQueue':
          return point.totalQueue;
        case 'completed':
          return point.completed;
        case 'avgUtilization':
          return Number(((point.avgUtilization ?? 0) * 100).toFixed(2));
        case 'throughput':
          return (
            point.throughput ??
            (point.time > 0 ? point.completed / point.time : 0)
          );
        case 'avgCycleTime':
          return point.avgCycleTime ?? 0;
        default:
          return 0;
      }
    }
    case 'variable': {
      return point.variables?.[metric.key] ?? 0;
    }
    case 'resource': {
      return point.resourceUtils?.[metric.key] ?? 0;
    }
    case 'formula': {
      try {
        const ctx: Record<string, number> = {
          clock: point.time,
          wip: point.wip,
          completed: point.completed,
          disposed: point.completed,
          totalQueue: point.totalQueue,
          queueLen: point.totalQueue,
          avgUtilization: Number(((point.avgUtilization ?? 0) * 100).toFixed(2)),
          throughput:
            point.throughput ??
            (point.time > 0 ? point.completed / point.time : 0),
          avgCycleTime: point.avgCycleTime ?? 0,
          cycleTime: point.avgCycleTime ?? 0,
          ...(point.variables ?? {}),
        };
        const val = evaluateSafeFormula(metric.key, ctx);
        return Number.isFinite(val) ? val : 0;
      } catch {
        return 0;
      }
    }
  }
}

export function formatMetricReadout(val: number, unit?: string): string {
  if (!Number.isFinite(val)) return '0';
  const abs = Math.abs(val);
  const numStr =
    abs >= 1000
      ? val.toFixed(0)
      : abs >= 10 || Number.isInteger(val)
      ? val.toFixed(1)
      : val.toFixed(2);
  return unit ? `${numStr}${unit}` : numStr;
}

export function formatChartAxisValue(
  val: number,
  format: ChartAxisFormat = 'auto',
  options?: {
    unit?: string;
    timeUnit?: TimeUnit;
    maxAxisVal?: number;
  }
): string {
  if (!Number.isFinite(val)) return '0';
  const customUnit = options?.unit?.trim() ?? '';

  switch (format) {
    case 'integer': {
      const s = String(Math.round(val));
      return customUnit ? `${s}${customUnit}` : s;
    }
    case 'decimal1': {
      const s = val.toFixed(1);
      return customUnit ? `${s}${customUnit}` : s;
    }
    case 'decimal2': {
      const s = val.toFixed(2);
      return customUnit ? `${s}${customUnit}` : s;
    }
    case 'percent': {
      const pct =
        options?.maxAxisVal && options.maxAxisVal > 0 && options.maxAxisVal <= 1.05
          ? val * 100
          : val;
      return `${Math.abs(pct) >= 10 || Number.isInteger(pct) ? pct.toFixed(0) : pct.toFixed(1)}%`;
    }
    case 'currency': {
      const abs = Math.abs(val);
      const s = abs >= 1000 ? val.toFixed(0) : val.toFixed(1);
      return `${customUnit || '¥'}${s}`;
    }
    case 'clock': {
      const tu = options?.timeUnit ?? 'min';
      let totalMinutes = val;
      if (tu === 'sec') totalMinutes = val / 60;
      else if (tu === 'hr') totalMinutes = val * 60;
      else if (tu === 'day') totalMinutes = val * 1440;

      if (tu === 'day' && val >= 1) {
        const d = Math.floor(val);
        const h = Math.round((val - d) * 24);
        return h > 0 ? `D${d} ${String(h).padStart(2, '0')}h` : `D${d}`;
      }
      const totalMins = Math.max(0, Math.round(totalMinutes));
      const hh = Math.floor(totalMins / 60);
      const mm = totalMins % 60;
      return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    }
    case 'auto':
    default: {
      const abs = Math.abs(val);
      const s =
        abs >= 100
          ? String(Math.round(val))
          : Number.isInteger(val)
          ? String(val)
          : val.toFixed(1);
      return customUnit ? `${s}${customUnit}` : s;
    }
  }
}
