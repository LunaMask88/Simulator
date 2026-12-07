import type { DistributionConfig, DistributionType, TimeUnit } from '../sim/types';

interface DistributionEditorProps {
  label: string;
  value: DistributionConfig;
  unit?: TimeUnit | string;
  onChange: (next: DistributionConfig) => void;
  idPrefix: string;
}

const DIST_OPTIONS: { value: DistributionType; label: string }[] = [
  { value: 'exponential', label: '指数分布 (Exponential)' },
  { value: 'triangular', label: '三角分布 (Triangular)' },
  { value: 'normal', label: '正态分布 (Normal)' },
  { value: 'uniform', label: '均匀分布 (Uniform)' },
  { value: 'constant', label: '固定值 (Constant)' },
];

export function DistributionEditor({
  label,
  value,
  unit = '',
  onChange,
  idPrefix,
}: DistributionEditorProps) {
  const handleTypeChange = (type: DistributionType) => {
    switch (type) {
      case 'constant':
        onChange({ type, value: value.value ?? value.mean ?? value.mode ?? 3 });
        break;
      case 'exponential':
        onChange({ type, mean: value.mean ?? value.value ?? 5 });
        break;
      case 'uniform':
        onChange({
          type,
          min: value.min ?? 1,
          max: value.max ?? Math.max((value.min ?? 1) + 2, 5),
        });
        break;
      case 'normal':
        onChange({
          type,
          mean: value.mean ?? value.value ?? 5,
          stdDev: value.stdDev ?? 1,
        });
        break;
      case 'triangular': {
        const min = value.min ?? 2;
        const max = value.max ?? Math.max(min + 4, 8);
        const mode = value.mode ?? Number(((min + max) / 2).toFixed(1));
        onChange({ type, min, mode, max });
        break;
      }
    }
  };

  const numChange = (field: keyof DistributionConfig, raw: string) => {
    const parsed = parseFloat(raw);
    onChange({
      ...value,
      [field]: Number.isFinite(parsed) ? Math.max(0, parsed) : 0,
    });
  };

  return (
    <div className="space-y-2.5">
      <div>
        <label
          htmlFor={`${idPrefix}-dist-type`}
          className="block text-xs font-medium text-slate-600 mb-1"
        >
          {label}
          {unit ? <span className="text-slate-400 font-mono ml-1">({unit})</span> : null}
        </label>
        <select
          id={`${idPrefix}-dist-type`}
          value={value.type}
          onChange={(e) => handleTypeChange(e.target.value as DistributionType)}
          className="w-full h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
        >
          {DIST_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {value.type === 'constant' && (
        <div>
          <label
            htmlFor={`${idPrefix}-val`}
            className="block text-[11px] text-slate-500 mb-1"
          >
            数值 (Value)
          </label>
          <input
            id={`${idPrefix}-val`}
            type="number"
            min={0}
            step={0.5}
            value={value.value ?? 1}
            onChange={(e) => numChange('value', e.target.value)}
            className="w-full h-8 px-2.5 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
          />
        </div>
      )}

      {value.type === 'exponential' && (
        <div>
          <label
            htmlFor={`${idPrefix}-mean`}
            className="block text-[11px] text-slate-500 mb-1"
          >
            均值 (Mean)
          </label>
          <input
            id={`${idPrefix}-mean`}
            type="number"
            min={0.1}
            step={0.5}
            value={value.mean ?? 5}
            onChange={(e) => numChange('mean', e.target.value)}
            className="w-full h-8 px-2.5 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
          />
        </div>
      )}

      {value.type === 'uniform' && (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label
              htmlFor={`${idPrefix}-min`}
              className="block text-[11px] text-slate-500 mb-1"
            >
              最小值 (Min)
            </label>
            <input
              id={`${idPrefix}-min`}
              type="number"
              min={0}
              step={0.5}
              value={value.min ?? 1}
              onChange={(e) => numChange('min', e.target.value)}
              className="w-full h-8 px-2.5 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
            />
          </div>
          <div>
            <label
              htmlFor={`${idPrefix}-max`}
              className="block text-[11px] text-slate-500 mb-1"
            >
              最大值 (Max)
            </label>
            <input
              id={`${idPrefix}-max`}
              type="number"
              min={0}
              step={0.5}
              value={value.max ?? 4}
              onChange={(e) => numChange('max', e.target.value)}
              className="w-full h-8 px-2.5 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
            />
          </div>
        </div>
      )}

      {value.type === 'normal' && (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label
              htmlFor={`${idPrefix}-nmean`}
              className="block text-[11px] text-slate-500 mb-1"
            >
              均值 (Mean)
            </label>
            <input
              id={`${idPrefix}-nmean`}
              type="number"
              min={0}
              step={0.5}
              value={value.mean ?? 5}
              onChange={(e) => numChange('mean', e.target.value)}
              className="w-full h-8 px-2.5 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
            />
          </div>
          <div>
            <label
              htmlFor={`${idPrefix}-nstd`}
              className="block text-[11px] text-slate-500 mb-1"
            >
              标准差 (StdDev)
            </label>
            <input
              id={`${idPrefix}-nstd`}
              type="number"
              min={0}
              step={0.2}
              value={value.stdDev ?? 1}
              onChange={(e) => numChange('stdDev', e.target.value)}
              className="w-full h-8 px-2.5 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
            />
          </div>
        </div>
      )}

      {value.type === 'triangular' && (
        <div className="grid grid-cols-3 gap-2">
          <div>
            <label
              htmlFor={`${idPrefix}-tmin`}
              className="block text-[11px] text-slate-500 mb-1"
            >
              Min
            </label>
            <input
              id={`${idPrefix}-tmin`}
              type="number"
              min={0}
              step={0.5}
              value={value.min ?? 2}
              onChange={(e) => numChange('min', e.target.value)}
              className="w-full h-8 px-2 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
            />
          </div>
          <div>
            <label
              htmlFor={`${idPrefix}-tmode`}
              className="block text-[11px] text-slate-500 mb-1"
            >
              Mode
            </label>
            <input
              id={`${idPrefix}-tmode`}
              type="number"
              min={0}
              step={0.5}
              value={value.mode ?? 5}
              onChange={(e) => numChange('mode', e.target.value)}
              className="w-full h-8 px-2 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
            />
          </div>
          <div>
            <label
              htmlFor={`${idPrefix}-tmax`}
              className="block text-[11px] text-slate-500 mb-1"
            >
              Max
            </label>
            <input
              id={`${idPrefix}-tmax`}
              type="number"
              min={0}
              step={0.5}
              value={value.max ?? 8}
              onChange={(e) => numChange('max', e.target.value)}
              className="w-full h-8 px-2 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
            />
          </div>
        </div>
      )}
    </div>
  );
}
