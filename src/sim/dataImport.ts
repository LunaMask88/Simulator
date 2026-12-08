import type { SimModel } from './types.ts';

export interface ParsedColumnInfo {
  index: number;
  name: string;
  count: number;
}

export interface EmpiricalStats {
  count: number;
  min: number;
  max: number;
  mean: number;
  stdDev: number;
}

export interface ParsedEmpiricalResult {
  columns: ParsedColumnInfo[];
  selectedColumn: number;
  values: number[];
  isTimestampLike: boolean;
  summary: EmpiricalStats | null;
  error?: string;
}

function parseClockOrTimestampSeconds(cell: string): number | null {
  const s = cell.trim();
  // Match HH:MM or HH:MM:SS(.sss)
  const hms = /^(\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?$/.exec(s);
  if (hms) {
    const h = Number(hms[1]);
    const m = Number(hms[2]);
    const sec = hms[3] ? Number(hms[3]) : 0;
    if (h >= 0 && h < 48 && m >= 0 && m < 60 && sec >= 0 && sec < 60) {
      return h * 60 + m + sec / 60; // minutes
    }
  }
  // Match ISO timestamp e.g. 2026-05-01T08:15:30 or 2026-05-01 08:15:30
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(s)) {
    const ms = Date.parse(s);
    if (Number.isFinite(ms)) {
      return ms / 60000; // minutes
    }
  }
  return null;
}

function computeStats(values: number[]): EmpiricalStats | null {
  if (values.length === 0) return null;
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
  }
  const mean = sum / values.length;
  let sq = 0;
  for (const v of values) {
    const d = v - mean;
    sq += d * d;
  }
  const stdDev = Math.sqrt(sq / values.length);
  return {
    count: values.length,
    min,
    max,
    mean,
    stdDev,
  };
}

function toInterArrivals(series: number[]): number[] {
  if (series.length < 2) return series.map((v) => Math.max(0.01, v));
  const sorted = [...series].sort((a, b) => a - b);
  const diffs: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const delta = sorted[i] - sorted[i - 1];
    if (delta > 1e-6) {
      diffs.push(Number(delta.toFixed(4)));
    }
  }
  return diffs.length > 0 ? diffs : [0.5];
}

export function parseEmpiricalText(
  rawText: string,
  options: { columnIndex?: number; convertTimestampsToIntervals?: boolean } = {}
): ParsedEmpiricalResult {
  const text = rawText.trim();
  if (!text) {
    return {
      columns: [],
      selectedColumn: 0,
      values: [],
      isTimestampLike: false,
      summary: null,
    };
  }

  // 1. Try JSON array of numbers or objects
  if (text.startsWith('[') || text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text);
      const arr = Array.isArray(parsed)
        ? parsed
        : Array.isArray((parsed as { values?: unknown })?.values)
        ? ((parsed as { values: unknown[] }).values)
        : null;

      if (arr && arr.length > 0) {
        if (typeof arr[0] === 'number' || typeof arr[0] === 'string') {
          const nums: number[] = [];
          let tsCount = 0;
          for (const item of arr) {
            if (typeof item === 'number' && Number.isFinite(item)) {
              nums.push(item);
            } else if (typeof item === 'string') {
              const n = Number(item.trim());
              if (Number.isFinite(n)) {
                nums.push(n);
              } else {
                const ts = parseClockOrTimestampSeconds(item);
                if (ts !== null) {
                  nums.push(ts);
                  tsCount++;
                }
              }
            }
          }
          const isTs = tsCount > arr.length * 0.5;
          const finalVals =
            options.convertTimestampsToIntervals || isTs ? toInterArrivals(nums) : nums;
          return {
            columns: [{ index: 0, name: '数值序列', count: finalVals.length }],
            selectedColumn: 0,
            values: finalVals,
            isTimestampLike: isTs,
            summary: computeStats(finalVals),
            error: finalVals.length === 0 ? 'JSON 数组中未找到有效数值。' : undefined,
          };
        }

        if (typeof arr[0] === 'object' && arr[0] !== null) {
          const keys = Object.keys(arr[0] as Record<string, unknown>);
          const cols: ParsedColumnInfo[] = [];
          const colSeries = new Map<number, number[]>();
          const colTs = new Map<number, boolean>();

          keys.forEach((k, idx) => {
            const vals: number[] = [];
            let tsCnt = 0;
            for (const row of arr) {
              const rawCell = (row as Record<string, unknown>)[k];
              if (typeof rawCell === 'number' && Number.isFinite(rawCell)) {
                vals.push(rawCell);
              } else if (typeof rawCell === 'string' && rawCell.trim()) {
                const n = Number(rawCell.trim());
                if (Number.isFinite(n)) {
                  vals.push(n);
                } else {
                  const ts = parseClockOrTimestampSeconds(rawCell);
                  if (ts !== null) {
                    vals.push(ts);
                    tsCnt++;
                  }
                }
              }
            }
            if (vals.length > 0) {
              cols.push({ index: idx, name: k, count: vals.length });
              colSeries.set(idx, vals);
              colTs.set(idx, tsCnt > vals.length * 0.5);
            }
          });

          if (cols.length > 0) {
            const pickedCol =
              cols.find((c) => c.index === options.columnIndex)?.index ?? cols[0].index;
            const rawVals = colSeries.get(pickedCol) ?? [];
            const isTs = colTs.get(pickedCol) ?? false;
            const finalVals =
              options.convertTimestampsToIntervals || isTs ? toInterArrivals(rawVals) : rawVals;
            return {
              columns: cols,
              selectedColumn: pickedCol,
              values: finalVals,
              isTimestampLike: isTs,
              summary: computeStats(finalVals),
            };
          }
        }
      }
    } catch {
      // Fall through to CSV/text parser
    }
  }

  // 2. CSV / TSV / whitespace-delimited lines
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const hasDelim = lines.some((l) => /[,;\t]/.test(l));
  if (!hasDelim || lines.length === 1) {
    // Plain number/timestamp stream separated by spaces/newlines/single-line commas
    const tokens = text.split(/[\s,;]+/).filter(Boolean);
    const nums: number[] = [];
    let tsCnt = 0;
    for (const tok of tokens) {
      const cleaned = tok.replace(/^["']|["']$/g, '');
      const n = Number(cleaned);
      if (Number.isFinite(n)) {
        nums.push(n);
      } else {
        const ts = parseClockOrTimestampSeconds(cleaned);
        if (ts !== null) {
          nums.push(ts);
          tsCnt++;
        }
      }
    }
    if (nums.length === 0) {
      return {
        columns: [],
        selectedColumn: 0,
        values: [],
        isTimestampLike: false,
        summary: null,
        error: '未解析到有效数值，请输入逗号/换行分隔的数字或导入 CSV 文件。',
      };
    }
    const isTs = tsCnt > tokens.length * 0.4;
    const finalVals =
      options.convertTimestampsToIntervals || isTs ? toInterArrivals(nums) : nums;
    return {
      columns: [{ index: 0, name: '实测序列', count: finalVals.length }],
      selectedColumn: 0,
      values: finalVals,
      isTimestampLike: isTs,
      summary: computeStats(finalVals),
    };
  }

  const delim = lines[0].includes('\t') ? '\t' : lines[0].includes(';') ? ';' : ',';
  const rows = lines.map((l) =>
    l.split(delim).map((cell) => cell.trim().replace(/^["']|["']$/g, ''))
  );
  const maxCols = Math.max(...rows.map((r) => r.length));

  // Detect header row (first row has no numbers/timestamps)
  const firstRowHasNumeric = rows[0].some((c) => {
    if (!c) return false;
    return Number.isFinite(Number(c)) || parseClockOrTimestampSeconds(c) !== null;
  });
  const headerRow = !firstRowHasNumeric && rows.length > 1 ? rows[0] : null;
  const dataRows = headerRow ? rows.slice(1) : rows;

  const cols: ParsedColumnInfo[] = [];
  const colSeries = new Map<number, number[]>();
  const colTs = new Map<number, boolean>();

  for (let c = 0; c < maxCols; c++) {
    const vals: number[] = [];
    let tsCnt = 0;
    for (const row of dataRows) {
      const cell = row[c] ?? '';
      if (!cell) continue;
      const num = Number(cell);
      if (Number.isFinite(num)) {
        vals.push(num);
      } else {
        const ts = parseClockOrTimestampSeconds(cell);
        if (ts !== null) {
          vals.push(ts);
          tsCnt++;
        }
      }
    }
    if (vals.length > 0) {
      const name = headerRow?.[c]?.trim() || `第 ${c + 1} 列`;
      cols.push({ index: c, name, count: vals.length });
      colSeries.set(c, vals);
      colTs.set(c, tsCnt > vals.length * 0.4);
    }
  }

  if (cols.length === 0) {
    return {
      columns: [],
      selectedColumn: 0,
      values: [],
      isTimestampLike: false,
      summary: null,
      error: 'CSV 中未检测到包含数值或时间戳的列。',
    };
  }

  const pickedCol =
    cols.find((c) => c.index === options.columnIndex)?.index ?? cols[0].index;
  const rawVals = colSeries.get(pickedCol) ?? [];
  const isTs = colTs.get(pickedCol) ?? false;
  const finalVals =
    options.convertTimestampsToIntervals || isTs ? toInterArrivals(rawVals) : rawVals;

  return {
    columns: cols,
    selectedColumn: pickedCol,
    values: finalVals,
    isTimestampLike: isTs,
    summary: computeStats(finalVals),
  };
}

export function tryParseFlowSimModelJson(rawText: string): SimModel | null {
  try {
    const parsed = JSON.parse(rawText.trim()) as Partial<SimModel>;
    if (
      parsed &&
      typeof parsed === 'object' &&
      Array.isArray(parsed.nodes) &&
      Array.isArray(parsed.edges) &&
      Array.isArray(parsed.resources) &&
      parsed.settings
    ) {
      return parsed as SimModel;
    }
  } catch {
    // not a valid FlowSim JSON
  }
  return null;
}

export function summarizeDataFileForAI(fileName: string, rawText: string): {
  kind: 'flowsim-json' | 'tabular-data' | 'text-spec';
  summary: string;
  previewLineCount: number;
  columnNames: string[];
  directModel: SimModel | null;
} {
  const trimmed = rawText.trim();
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';

  if (ext === 'json' || trimmed.startsWith('{')) {
    const directModel = tryParseFlowSimModelJson(trimmed);
    if (directModel) {
      return {
        kind: 'flowsim-json',
        summary: `FlowSim 模型文件「${directModel.name || fileName}」，包含 ${directModel.nodes.length} 个模块、${directModel.resources.length} 类资源、${directModel.edges.length} 条连线。`,
        previewLineCount: directModel.nodes.length,
        columnNames: [],
        directModel,
      };
    }
  }

  if (ext === 'csv' || ext === 'tsv') {
    const parsedAll = parseEmpiricalText(trimmed);
    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
    const headerNames = parsedAll.columns.map((c) => c.name);
    const colSummaries = parsedAll.columns.slice(0, 8).map((c) => {
      const colData = parseEmpiricalText(trimmed, { columnIndex: c.index });
      const s = colData.summary;
      if (!s) return `- ${c.name}: ${c.count} 行`;
      return `- ${c.name}: 样本数=${s.count}, 均值=${s.mean.toFixed(2)}, 最小=${s.min.toFixed(2)}, 最大=${s.max.toFixed(2)}, 标准差=${s.stdDev.toFixed(2)}${colData.isTimestampLike ? ' (已按时间戳换算间隔)' : ''}`;
    });

    const sampleRows = lines.slice(0, 8).join('\n');
    const summary = [
      `数据表文件: ${fileName} (共 ${lines.length} 行)`,
      colSummaries.length > 0 ? `数值列统计摘要：\n${colSummaries.join('\n')}` : '',
      `前几行样例数据：\n${sampleRows}`,
    ]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 7500);

    return {
      kind: 'tabular-data',
      summary,
      previewLineCount: lines.length,
      columnNames: headerNames,
      directModel: null,
    };
  }

  const lines = trimmed.split(/\r?\n/);
  return {
    kind: 'text-spec',
    summary: trimmed.slice(0, 7500),
    previewLineCount: lines.length,
    columnNames: [],
    directModel: null,
  };
}
