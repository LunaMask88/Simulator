import { useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, Upload } from 'lucide-react';
import { parseEmpiricalText } from '../sim/dataImport';
import type { EmpiricalDataConfig, EmpiricalMode } from '../sim/types';

interface EmpiricalDataEditorProps {
  idPrefix: string;
  label?: string;
  unit?: string;
  value: EmpiricalDataConfig | undefined;
  onChange: (next: EmpiricalDataConfig) => void;
  placeholder?: string;
  hint?: string;
}

interface SavedDatasetItem {
  id: string;
  name: string;
  values: number[];
  mode: EmpiricalMode;
  unit?: string;
}

const DEFAULT_SAMPLE_TEXT = '2.4, 3.1, 1.8, 4.2, 2.9, 3.5, 2.2, 3.8';
const RECENT_DATASETS_KEY = 'flowsim_recent_datasets_v1';

function loadSavedDatasets(): SavedDatasetItem[] {
  try {
    const raw = window.localStorage.getItem(RECENT_DATASETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 12) : [];
  } catch {
    return [];
  }
}

function persistSavedDatasets(items: SavedDatasetItem[]) {
  try {
    window.localStorage.setItem(RECENT_DATASETS_KEY, JSON.stringify(items.slice(0, 12)));
  } catch {
    // ignore quota errors
  }
}

export function EmpiricalDataEditor({
  idPrefix,
  label = '实测数据序列',
  unit = '',
  value,
  onChange,
  placeholder = '粘贴数字序列或 CSV，例如：2.1, 3.4, 1.8 或时间戳 09:00, 09:03, 09:07',
  hint,
}: EmpiricalDataEditorProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const current: EmpiricalDataConfig = value ?? {
    mode: 'random-sample',
    values: [2.4, 3.1, 1.8, 4.2, 2.9, 3.5, 2.2, 3.8],
  };

  const [rawText, setRawText] = useState<string>(() =>
    current.values.length > 0 ? current.values.join(', ') : DEFAULT_SAMPLE_TEXT
  );
  const [selectedCol, setSelectedCol] = useState<number>(0);
  const [convertTs, setConvertTs] = useState<boolean>(false);
  const [savedDatasets, setSavedDatasets] = useState<SavedDatasetItem[]>(() =>
    typeof window !== 'undefined' ? loadSavedDatasets() : []
  );
  const [justSaved, setJustSaved] = useState(false);
  const isFocusedRef = useRef(false);

  // Keep rawText synced if parent switches nodes or updates values externally
  const valueSignature = `${current.dataName ?? ''}:${current.values.slice(0, 8).join(',')}:${current.values.length}`;
  useEffect(() => {
    if (isFocusedRef.current) return;
    if (current.values.length > 0) {
      setRawText(current.values.join(', '));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idPrefix, valueSignature]);

  const parsed = useMemo(
    () =>
      parseEmpiricalText(rawText, {
        columnIndex: selectedCol,
        convertTimestampsToIntervals: convertTs,
      }),
    [rawText, selectedCol, convertTs]
  );

  const registerRecentDataset = (name: string, values: number[], mode: EmpiricalMode) => {
    if (!name.trim() || values.length === 0) return;
    const item: SavedDatasetItem = {
      id: `ds-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      name: name.trim(),
      values: values.slice(0, 2000),
      mode,
      unit: unit || current.sourceUnit,
    };
    const next = [item, ...savedDatasets.filter((d) => d.name !== item.name)].slice(0, 12);
    setSavedDatasets(next);
    persistSavedDatasets(next);
  };

  const applyParsed = (
    nextText: string,
    colIdx = selectedCol,
    asIntervals = convertTs,
    fileName?: string
  ) => {
    const res = parseEmpiricalText(nextText, {
      columnIndex: colIdx,
      convertTimestampsToIntervals: asIntervals,
    });
    if (res.values.length > 0) {
      const colName = res.columns.find((c) => c.index === colIdx)?.name;
      const finalName =
        fileName && colName && res.columns.length > 1
          ? `${fileName} (${colName})`
          : fileName ?? current.dataName;
      const nextCfg: EmpiricalDataConfig = {
        mode: current.mode,
        values: res.values.slice(0, 2000),
        dataName: finalName,
        sourceUnit: unit || current.sourceUnit,
      };
      onChange(nextCfg);
      if (fileName) {
        registerRecentDataset(finalName || fileName, nextCfg.values, nextCfg.mode);
      }
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const initialParse = parseEmpiricalText(content);
      const nextTs = initialParse.isTimestampLike;
      const nextCol = initialParse.selectedColumn;
      setRawText(content);
      setSelectedCol(nextCol);
      setConvertTs(nextTs);
      applyParsed(content, nextCol, nextTs, file.name);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleSaveAsPreset = () => {
    if (current.values.length === 0) return;
    const defaultLabel = current.dataName || `${label} (${current.values.length}条)`;
    registerRecentDataset(defaultLabel, current.values, current.mode);
    setJustSaved(true);
    window.setTimeout(() => setJustSaved(false), 1500);
  };

  const histogramBars = useMemo(() => {
    const vals = current.values;
    if (vals.length === 0) return [];
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    if (max === min) return [1];
    const bins = 10;
    const counts = new Array(bins).fill(0);
    for (const v of vals) {
      const idx = Math.min(bins - 1, Math.floor(((v - min) / (max - min)) * bins));
      counts[idx]++;
    }
    const peak = Math.max(...counts, 1);
    return counts.map((c) => c / peak);
  }, [current.values]);

  const stats = useMemo(() => {
    const vals = current.values;
    if (vals.length === 0) return null;
    const sum = vals.reduce((s, v) => s + v, 0);
    return {
      count: vals.length,
      min: Math.min(...vals),
      max: Math.max(...vals),
      mean: sum / vals.length,
    };
  }, [current.values]);

  return (
    <div className="p-2.5 rounded-md border border-slate-200 bg-slate-50/70 space-y-2">
      <div className="flex items-center justify-between gap-1.5">
        <span className="text-[11px] font-medium text-slate-700 truncate">
          {label}
          {current.dataName ? (
            <span className="ml-1 text-[10px] font-mono text-blue-600">
              [{current.dataName}]
            </span>
          ) : null}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleSaveAsPreset}
            title="保存到常用实测序列，供其他模块复用"
            className="h-6 px-1.5 text-[10px] font-medium text-slate-600 bg-white hover:bg-slate-100 border border-slate-200 rounded flex items-center gap-1 cursor-pointer"
          >
            <Bookmark className="w-3 h-3 text-amber-500" />
            <span>{justSaved ? '已存' : '复用库'}</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="h-6 px-2 text-[11px] font-medium text-blue-700 bg-white hover:bg-blue-50 border border-blue-200 rounded flex items-center gap-1 cursor-pointer"
          >
            <Upload className="w-3 h-3" />
            <span>导入 CSV</span>
          </button>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,.tsv,.txt,.json"
          onChange={handleFileUpload}
          className="hidden"
          aria-label={`导入 ${label} 数据文件`}
        />
      </div>

      {/* Reusable saved datasets dropdown */}
      {savedDatasets.length > 0 && (
        <div className="flex items-center gap-1.5">
          <label htmlFor={`${idPrefix}-emp-saved`} className="text-[10px] text-slate-500 shrink-0">
            复用已导入
          </label>
          <select
            id={`${idPrefix}-emp-saved`}
            value=""
            onChange={(e) => {
              const found = savedDatasets.find((d) => d.id === e.target.value);
              if (!found) return;
              setRawText(found.values.join(', '));
              onChange({
                mode: found.mode,
                values: [...found.values],
                dataName: found.name,
                sourceUnit: unit || found.unit,
              });
            }}
            className="flex-1 min-w-0 h-6 px-1.5 text-[10px] bg-white border border-slate-200 rounded text-slate-700"
          >
            <option value="">-- 选择历史导入数据集 ({savedDatasets.length}) --</option>
            {savedDatasets.map((ds) => (
              <option key={ds.id} value={ds.id}>
                {ds.name} ({ds.values.length} 条)
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Mode toggle */}
      <div className="flex items-center gap-1.5">
        <label htmlFor={`${idPrefix}-emp-mode`} className="text-[11px] text-slate-500 shrink-0">
          使用方式
        </label>
        <select
          id={`${idPrefix}-emp-mode`}
          value={current.mode}
          onChange={(e) =>
            onChange({
              ...current,
              mode: e.target.value as EmpiricalMode,
            })
          }
          className="flex-1 h-7 px-2 text-[11px] bg-white border border-slate-200 rounded"
        >
          <option value="random-sample">经验随机抽样 (Empirical Sample)</option>
          <option value="sequence-loop">按真实顺序回放 (Trace Loop)</option>
        </select>
      </div>

      {/* Column picker when multi-column CSV/JSON */}
      {parsed.columns.length > 1 && (
        <div className="flex items-center gap-1.5">
          <label htmlFor={`${idPrefix}-emp-col`} className="text-[11px] text-slate-500 shrink-0">
            选择数据列
          </label>
          <select
            id={`${idPrefix}-emp-col`}
            value={parsed.selectedColumn}
            onChange={(e) => {
              const col = Number(e.target.value);
              setSelectedCol(col);
              applyParsed(rawText, col, convertTs);
            }}
            className="flex-1 h-7 px-2 text-[11px] bg-white border border-slate-200 rounded"
          >
            {parsed.columns.map((c) => (
              <option key={c.index} value={c.index}>
                {c.name} ({c.count} 行)
              </option>
            ))}
          </select>
        </div>
      )}

      <textarea
        id={`${idPrefix}-emp-text`}
        aria-label={`${label} 实测数据输入`}
        rows={3}
        value={rawText}
        onFocus={() => {
          isFocusedRef.current = true;
        }}
        onBlur={() => {
          isFocusedRef.current = false;
        }}
        onChange={(e) => {
          const next = e.target.value;
          setRawText(next);
          applyParsed(next, selectedCol, convertTs);
        }}
        placeholder={placeholder}
        className="w-full p-2 text-[11px] font-mono bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-500 resize-y"
      />

      <label className="flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
        <input
          type="checkbox"
          checked={convertTs}
          onChange={(e) => {
            const next = e.target.checked;
            setConvertTs(next);
            applyParsed(rawText, selectedCol, next);
          }}
          className="rounded border-slate-300 text-blue-600"
        />
        <span>将累计时间/时刻序列自动换算为相邻间隔</span>
      </label>

      {parsed.error && (
        <p className="text-[10px] text-rose-600">{parsed.error}</p>
      )}

      {stats && (
        <div className="pt-1.5 border-t border-slate-200/80 space-y-1.5">
          <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-600">
            <span>样本 {stats.count} 条</span>
            <span>
              均值 {stats.mean.toFixed(2)}
              {unit ? ` ${unit}` : ''}
            </span>
            <span>
              {stats.min.toFixed(1)} ~ {stats.max.toFixed(1)}
            </span>
          </div>
          {histogramBars.length > 1 && (
            <div className="h-5 flex items-end gap-0.5 pt-0.5" aria-hidden="true">
              {histogramBars.map((h, idx) => (
                <div
                  key={idx}
                  style={{ height: `${Math.max(12, Math.round(h * 100))}%` }}
                  className="flex-1 bg-blue-500/75 rounded-t-[1px]"
                />
              ))}
            </div>
          )}
        </div>
      )}

      {hint && <p className="text-[10px] text-slate-400">{hint}</p>}
    </div>
  );
}
