import { evaluateSafeFormula, validateSafeFormula } from '../sim/expr';
import type { DistributionConfig, DistributionType, TimeUnit } from '../sim/types';
import { EmpiricalDataEditor } from './EmpiricalDataEditor';

interface DistributionEditorProps {
  label: string;
  value: DistributionConfig;
  unit?: TimeUnit | string;
  onChange: (next: DistributionConfig) => void;
  idPrefix: string;
  knownFormulaVars?: string[];
  formulaSampleVars?: Record<string, number>;
}

const DIST_OPTIONS: { value: DistributionType; label: string }[] = [
  { value: 'exponential', label: '指数分布 (Exponential)' },
  { value: 'triangular', label: '三角分布 (Triangular)' },
  { value: 'normal', label: '正态分布 (Normal)' },
  { value: 'uniform', label: '均匀分布 (Uniform)' },
  { value: 'constant', label: '固定值 (Constant)' },
  { value: 'formula', label: '自定义函数 (Custom Formula)' },
  { value: 'empirical', label: '导入实测数据 (Empirical Data)' },
];

const FORMULA_CHIPS = [
  { label: '均匀随机', expr: 'uniform(2, 5)' },
  { label: '随队列加快', expr: 'max(0.8, 3.5 - 0.15 * wip)' },
  { label: '按优先级分级', expr: 'if(attr.priority >= 2, 1.5, 4.0)' },
];

export function DistributionEditor({
  label,
  value,
  unit = '',
  onChange,
  idPrefix,
  knownFormulaVars = [],
  formulaSampleVars = {},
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
      case 'formula':
        onChange({
          type,
          formula:
            value.formula ||
            `max(0.5, ${value.mean ?? value.value ?? value.mode ?? 3})`,
        });
        break;
      case 'empirical':
        onChange({
          type,
          empirical: value.empirical ?? {
            mode: 'random-sample',
            values: [2.4, 3.1, 1.8, 4.2, 2.9, 3.5, 2.2, 3.8],
          },
        });
        break;
    }
  };

  const numChange = (field: keyof DistributionConfig, raw: string) => {
    const parsed = parseFloat(raw);
    onChange({
      ...value,
      [field]: Number.isFinite(parsed) ? Math.max(0, parsed) : 0,
    });
  };

  const allKnownVars = [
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
    ...knownFormulaVars,
  ];

  const formulaErr =
    value.type === 'formula'
      ? validateSafeFormula(value.formula || '', allKnownVars, {
          allowUnknownAttr: true,
        })
      : null;

  const sampleResult = (() => {
    if (value.type !== 'formula' || formulaErr) return null;
    try {
      const val = evaluateSafeFormula(
        value.formula || '',
        {
          clock: 60,
          wip: 4,
          created: 20,
          disposed: 16,
          arrivals: 20,
          entityId: 12,
          entityWait: 2.5,
          waitTime: 2.5,
          entityService: 3.0,
          entityAge: 10,
          cycleTime: 10,
          batchSize: 1,
          'attr.priority': 2,
          priority: 2,
          ...formulaSampleVars,
        },
        { allowUnknownAttr: true }
      );
      return Math.max(0, val).toFixed(2);
    } catch {
      return null;
    }
  })();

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

      {value.type === 'formula' && (
        <div className="p-2.5 rounded-md border border-slate-200 bg-slate-50/70 space-y-2">
          <div className="flex items-center justify-between">
            <label
              htmlFor={`${idPrefix}-formula`}
              className="text-[11px] font-medium text-slate-700"
            >
              自定义函数表达式
            </label>
            {sampleResult !== null && (
              <span className="text-[10px] font-mono tabular-nums text-blue-700">
                试算={sampleResult}
                {unit ? ` ${unit}` : ''}
              </span>
            )}
          </div>
          <input
            id={`${idPrefix}-formula`}
            type="text"
            value={value.formula ?? ''}
            onChange={(e) => onChange({ ...value, formula: e.target.value })}
            placeholder="如: max(0.5, 3 - 0.1 * wip + uniform(0, 1))"
            className={`w-full h-8 px-2.5 text-xs font-mono bg-white border rounded ${
              formulaErr ? 'border-rose-400' : 'border-slate-200'
            }`}
          />
          {formulaErr && <p className="text-[10px] text-rose-600">{formulaErr}</p>}
          <div className="flex flex-wrap gap-1">
            {FORMULA_CHIPS.map((c) => (
              <button
                key={c.label}
                type="button"
                onClick={() => onChange({ ...value, formula: c.expr })}
                className="px-1.5 py-0.5 text-[10px] rounded border border-slate-200 bg-white hover:bg-blue-50 text-slate-600 cursor-pointer"
              >
                {c.label}
              </button>
            ))}
          </div>
          <p className="text-[10px] text-slate-400 leading-relaxed">
            支持 <code className="font-mono">clock, wip, arrivals, attr.*, uniform(a,b), normal(m,s), exponential(m), if()</code>
          </p>
        </div>
      )}

      {value.type === 'empirical' && (
        <EmpiricalDataEditor
          idPrefix={idPrefix}
          label="导入真实观测数据"
          unit={unit}
          value={value.empirical}
          onChange={(empirical) => onChange({ ...value, empirical })}
        />
      )}
    </div>
  );
}
