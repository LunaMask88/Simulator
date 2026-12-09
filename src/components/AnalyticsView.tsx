import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, FastForward, FileCode2, Search } from 'lucide-react';
import { downloadModelHtml } from '../sim/exportHtml';
import type { EntityRecord, ResourceDef, SimModel, SimSnapshot } from '../sim/types';

interface AnalyticsViewProps {
  model: SimModel;
  snapshot: SimSnapshot;
  onRunToEnd: () => void;
  focusEntityRecordsTrigger?: number;
}

export function AnalyticsView({
  model,
  snapshot,
  onRunToEnd,
  focusEntityRecordsTrigger = 0,
}: AnalyticsViewProps) {
  const unit = model.settings.timeUnit;
  const entitySectionRef = useRef<HTMLDivElement | null>(null);
  const [entityStatusFilter, setEntityStatusFilter] = useState<'all' | 'disposed' | 'active'>('all');
  const [entityTypeFilter, setEntityTypeFilter] = useState<string>('all');
  const [outputNodeFilter, setOutputNodeFilter] = useState<string>('all');
  const [entitySearch, setEntitySearch] = useState('');
  const [showAllEntities, setShowAllEntities] = useState(false);

  useEffect(() => {
    if (focusEntityRecordsTrigger > 0 && entitySectionRef.current) {
      entitySectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [focusEntityRecordsTrigger]);
  const resourceDefs = new Map<string, ResourceDef>(
    model.resources.map((r) => [r.id, r])
  );
  const resourceStats = Object.values(snapshot.resourceStats);
  const entityTypes = Object.values(snapshot.entityTypeStats);
  const queueNodes = model.nodes.filter(
    (n) => n.type === 'process' || n.type === 'hold' || n.type === 'batch'
  );

  const hoursElapsed =
    unit === 'day'
      ? snapshot.clock * 24
      : unit === 'hr'
      ? snapshot.clock
      : unit === 'min'
      ? snapshot.clock / 60
      : snapshot.clock / 3600;

  const handleExportCsv = () => {
    const lines: string[] = [
      'Section,Name,Metric1,Metric2,Metric3,Metric4',
      `Summary,System,Clock=${snapshot.clock.toFixed(2)},Created=${snapshot.createdCount},Disposed=${snapshot.disposedCount},AvgCycleTime=${snapshot.avgCycleTime.toFixed(3)}`,
    ];
    for (const r of resourceStats) {
      lines.push(
        `Resource,${r.name},Capacity=${r.capacity},Utilization=${(r.utilization * 100).toFixed(2)}%,Seizes=${r.totalSeizes},Releases=${r.totalReleases}`
      );
    }
    for (const node of queueNodes) {
      const st = snapshot.nodeStats[node.id];
      if (!st) continue;
      lines.push(
        `${node.type},${node.name},Entries=${st.entries},Exits=${st.exits},AvgWait=${st.avgWaitTime.toFixed(3)},AvgQueue=${st.avgQueueLength.toFixed(3)}`
      );
    }
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `flowsim-report-${model.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const allRecords: EntityRecord[] = snapshot.entityRecords ?? [];
  const outputNodes = useMemo(
    () => model.nodes.filter((n) => n.type === 'output'),
    [model.nodes]
  );
  const distinctTypes = useMemo(
    () => Array.from(new Set(allRecords.map((r) => r.entityType))),
    [allRecords]
  );

  const filteredEntityRecords = useMemo(() => {
    const q = entitySearch.trim().toLowerCase();
    return allRecords.filter((rec) => {
      if (entityStatusFilter !== 'all' && rec.status !== entityStatusFilter) return false;
      if (entityTypeFilter !== 'all' && rec.entityType !== entityTypeFilter) return false;
      if (outputNodeFilter !== 'all' && rec.outputNodeId !== outputNodeFilter) return false;
      if (!q) return true;
      const hay = `#${rec.id} ${rec.entityType} ${rec.outputNodeName ?? ''} ${
        rec.currentNodeName ?? ''
      } ${Object.entries(rec.attributes)
        .map(([k, v]) => `${k}=${v}`)
        .join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [allRecords, entityStatusFilter, entityTypeFilter, outputNodeFilter, entitySearch]);

  const displayedRecords = showAllEntities
    ? filteredEntityRecords
    : filteredEntityRecords.slice(0, 100);

  const handleExportEntityCsv = () => {
    const attrKeySet = new Set<string>();
    for (const r of filteredEntityRecords) {
      for (const k of Object.keys(r.attributes)) {
        attrKeySet.add(k);
      }
    }
    const attrKeys = Array.from(attrKeySet);
    const header = [
      'EntityID',
      'EntityType',
      'Status',
      'CreatedAt',
      'DisposedAt',
      'CycleTime',
      'WaitTime',
      'ServiceTime',
      'OutputOrNode',
      'VisitedCount',
      ...attrKeys.map((k) => `attr.${k}`),
    ];
    const csvRows = [header.join(',')];
    for (const r of filteredEntityRecords) {
      const base = [
        r.id,
        r.entityType,
        r.status === 'disposed' ? '已完工' : '在制',
        r.createdAt.toFixed(3),
        r.disposedAt !== null ? r.disposedAt.toFixed(3) : '',
        r.cycleTime.toFixed(3),
        r.waitTime.toFixed(3),
        r.serviceTime.toFixed(3),
        r.outputNodeName || r.currentNodeName || '',
        r.visitedCount,
        ...attrKeys.map((k) => r.attributes[k] ?? ''),
      ];
      csvRows.push(
        base.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')
      );
    }
    const blob = new Blob(['\uFEFF' + csvRows.join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `flowsim-entities-${model.id}.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Large Time-Series SVG
  const points = snapshot.timeSeries;
  const maxWip = Math.max(5, ...points.map((p) => Math.max(p.wip, p.totalQueue)));
  const maxTime = Math.max(1, snapshot.horizon, ...points.map((p) => p.time));
  const W = 880;
  const H = 190;
  const pL = 40;
  const pR = 40;
  const pT = 16;
  const pB = 26;
  const iW = W - pL - pR;
  const iH = H - pT - pB;

  const xOf = (t: number) => pL + (t / maxTime) * iW;
  const yOfWip = (v: number) => pT + iH - (v / maxWip) * iH;
  const yOfUtil = (u: number) => pT + iH - Math.min(1, u) * iH;

  const wipD = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${xOf(p.time).toFixed(1)} ${yOfWip(p.wip).toFixed(1)}`)
    .join(' ');
  const qD = points
    .map(
      (p, idx) =>
        `${idx === 0 ? 'M' : 'L'} ${xOf(p.time).toFixed(1)} ${yOfWip(p.totalQueue).toFixed(1)}`
    )
    .join(' ');
  const uD = points
    .map(
      (p, idx) =>
        `${idx === 0 ? 'M' : 'L'} ${xOf(p.time).toFixed(1)} ${yOfUtil(p.avgUtilization).toFixed(1)}`
    )
    .join(' ');

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">
              仿真统计分析报表 · {model.name}
            </h1>
            <p className="text-sm text-slate-500 mt-1 font-mono tabular-nums">
              仿真时钟 {snapshot.clock.toFixed(2)} / {snapshot.horizon} {unit} · 已调度{' '}
              {snapshot.eventsProcessed} 个离散事件
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            {!snapshot.isComplete && (
              <button
                type="button"
                onClick={onRunToEnd}
                className="h-9 px-3.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-md flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <FastForward className="w-3.5 h-3.5" />
                <span>快速跑完至终点</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleExportCsv}
              className="h-9 px-3.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-medium rounded-md flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>导出 CSV 报表</span>
            </button>
            <button
              type="button"
              onClick={() => downloadModelHtml(model, snapshot)}
              className="h-9 px-3.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-medium rounded-md flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <FileCode2 className="w-3.5 h-3.5 text-indigo-600" />
              <span>导出 HTML 报告</span>
            </button>
          </div>
        </div>

        {/* 4 KPI Summary Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">系统总完工产出 (Throughput)</div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-2xl font-mono font-semibold tabular-nums text-slate-900">
                {snapshot.disposedCount}
              </span>
              <span className="text-xs font-mono text-slate-400">
                件 ({(snapshot.throughputPerUnit * 60).toFixed(1)}/60{unit})
              </span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">平均驻留周期 (Avg Cycle Time)</div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-2xl font-mono font-semibold tabular-nums text-slate-900">
                {snapshot.avgCycleTime.toFixed(2)}
              </span>
              <span className="text-xs font-mono text-slate-400">{unit}</span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">平均排队等待 (Avg Wait Time)</div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-2xl font-mono font-semibold tabular-nums text-amber-700">
                {snapshot.avgWaitTime.toFixed(2)}
              </span>
              <span className="text-xs font-mono text-slate-400">
                {unit} (增值 {snapshot.avgServiceTime.toFixed(2)})
              </span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">当前在制实体 (Current WIP)</div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-2xl font-mono font-semibold tabular-nums text-blue-700">
                {snapshot.wip}
              </span>
              <span className="text-xs font-mono text-slate-400">
                / 累计创建 {snapshot.createdCount}
              </span>
            </div>
          </div>
        </div>

        {/* Dual-Axis Time Series Chart */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              系统动态演化趋势 (WIP · 排队总数 · 平均资源利用率)
            </h2>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-blue-600 inline-block" />
                在制 WIP (左轴)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-amber-500 inline-block" />
                队列总数 (左轴)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-emerald-600 inline-block" />
                平均利用率 % (右轴)
              </span>
            </div>
          </div>

          {points.length <= 1 ? (
            <div className="h-[190px] flex items-center justify-center text-sm text-slate-400 border border-dashed border-slate-200 rounded">
              点击“运行仿真”或“快速跑完至终点”以生成时间序列曲线。
            </div>
          ) : (
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="w-full h-[196px]"
              role="img"
              aria-label="系统 WIP 队列与平均利用率双轴时间序列图"
            >
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const y = pT + iH * (1 - frac);
                return (
                  <g key={frac}>
                    <line
                      x1={pL}
                      y1={y}
                      x2={W - pR}
                      y2={y}
                      stroke="#E2E8F0"
                      strokeWidth={1}
                    />
                    <text
                      x={pL - 8}
                      y={y + 3}
                      textAnchor="end"
                      fontSize={10}
                      fill="#64748B"
                      className="font-mono"
                    >
                      {Math.round(maxWip * frac)}
                    </text>
                    <text
                      x={W - pR + 8}
                      y={y + 3}
                      textAnchor="start"
                      fontSize={10}
                      fill="#059669"
                      className="font-mono"
                    >
                      {Math.round(frac * 100)}%
                    </text>
                  </g>
                );
              })}

              {[0, 0.25, 0.5, 0.75, 1].map((frac) => (
                <text
                  key={frac}
                  x={pL + iW * frac}
                  y={H - 6}
                  textAnchor="middle"
                  fontSize={10}
                  fill="#64748B"
                  className="font-mono"
                >
                  {Math.round(maxTime * frac)} {unit}
                </text>
              ))}

              <path d={wipD} fill="none" stroke="#2563EB" strokeWidth={2} />
              <path
                d={qD}
                fill="none"
                stroke="#D97706"
                strokeWidth={1.75}
                strokeDasharray="5 3"
              />
              <path d={uD} fill="none" stroke="#059669" strokeWidth={1.75} />
            </svg>
          )}
        </div>

        {/* Resource Performance Table */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">
              资源利用率与成本统计 (Resources)
            </h2>
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2.5 px-4 font-medium">资源名称</th>
                <th className="py-2.5 px-4 font-medium text-right">容量</th>
                <th className="py-2.5 px-4 font-medium text-right">占用次数</th>
                <th className="py-2.5 px-4 font-medium text-right">释放次数</th>
                <th className="py-2.5 px-4 font-medium w-56">时间加权利用率</th>
                <th className="py-2.5 px-4 font-medium text-right">估算运行成本</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {resourceStats.map((r) => {
                const def = resourceDefs.get(r.resourceId);
                const estCost = (def?.costPerHour ?? 0) * r.capacity * hoursElapsed;
                const pct = Math.min(100, r.utilization * 100);
                return (
                  <tr key={r.resourceId} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-medium text-slate-900">
                      {r.name}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {r.capacity}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {r.totalSeizes}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {r.totalReleases}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="flex items-center gap-2.5">
                        <div className="flex-1 h-2 bg-slate-100 rounded-xs overflow-hidden">
                          <div
                            style={{ width: `${pct}%`, backgroundColor: r.color }}
                            className="h-full"
                          />
                        </div>
                        <span className="font-mono tabular-nums font-semibold w-12 text-right">
                          {pct.toFixed(1)}%
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                      ¥{estCost.toFixed(0)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Process / Hold / Batch Queue & Delay Table */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">
              工位处理与队列节点指标 (Process · Hold · Batch)
            </h2>
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2.5 px-4 font-medium">节点名称</th>
                <th className="py-2.5 px-4 font-medium">类型 / 规则</th>
                <th className="py-2.5 px-4 font-medium text-right">进入 / 离开</th>
                <th className="py-2.5 px-4 font-medium text-right">平均队长</th>
                <th className="py-2.5 px-4 font-medium text-right">最大队长</th>
                <th className="py-2.5 px-4 font-medium text-right">平均等待 ({unit})</th>
                <th className="py-2.5 px-4 font-medium text-right">平均处理 ({unit})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {queueNodes.map((node) => {
                const st = snapshot.nodeStats[node.id];
                if (!st) return null;
                const modeLabel =
                  node.type === 'process'
                    ? node.config.action
                    : node.type === 'hold'
                    ? `hold · ${node.config.mode}`
                    : `batch (${node.config.batchSize})`;
                return (
                  <tr key={node.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-medium text-slate-900">
                      {node.name}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-600">
                      {modeLabel}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {st.entries} / {st.exits}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {st.avgQueueLength.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {st.maxQueue}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-700">
                      {st.avgWaitTime.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-blue-700">
                      {st.avgServiceTime.toFixed(2)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Entity Type Summary */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">
              实体类型周期分类统计 (By Entity Type)
            </h2>
          </div>
          {entityTypes.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">
              运行仿真后显示各实体类型的平均周期与等待时间。
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2.5 px-4 font-medium">实体类型</th>
                  <th className="py-2.5 px-4 font-medium text-right">完工数</th>
                  <th className="py-2.5 px-4 font-medium text-right">
                    平均周期 ({unit})
                  </th>
                  <th className="py-2.5 px-4 font-medium text-right">
                    最短 / 最长 ({unit})
                  </th>
                  <th className="py-2.5 px-4 font-medium text-right">
                    平均等待 ({unit})
                  </th>
                  <th className="py-2.5 px-4 font-medium text-right">
                    平均增值处理 ({unit})
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {entityTypes.map((et) => (
                  <tr key={et.entityType} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-medium text-slate-900">
                      {et.entityType}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {et.disposed}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                      {et.avgCycleTime.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500">
                      {et.minCycleTime.toFixed(1)} / {et.maxCycleTime.toFixed(1)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {et.avgWaitTime.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {et.avgServiceTime.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* By-Entity Detailed Output Records */}
        <div
          ref={entitySectionRef}
          className="bg-white border border-slate-200 rounded-lg overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                实体明细输出记录 (By Entity Output Record)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                共捕获 {allRecords.length} 条实体轨迹（当前筛选 {filteredEntityRecords.length} 条）
              </p>
            </div>
            <button
              type="button"
              disabled={filteredEntityRecords.length === 0}
              onClick={handleExportEntityCsv}
              className="h-8 px-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-medium rounded-md flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>导出明细 CSV (By Entity)</span>
            </button>
          </div>

          <div className="px-4 py-2.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="搜索实体记录"
                value={entitySearch}
                onChange={(e) => setEntitySearch(e.target.value)}
                placeholder="搜索 #ID、实体类型或属性值..."
                className="w-full h-7 pl-7 pr-2 text-xs bg-white border border-slate-200 rounded"
              />
            </div>

            <select
              aria-label="按完工状态筛选"
              value={entityStatusFilter}
              onChange={(e) =>
                setEntityStatusFilter(e.target.value as 'all' | 'disposed' | 'active')
              }
              className="h-7 px-2 text-xs bg-white border border-slate-200 rounded"
            >
              <option value="all">全部状态</option>
              <option value="disposed">已完工离开 (Disposed)</option>
              <option value="active">在制中 (WIP)</option>
            </select>

            {distinctTypes.length > 1 && (
              <select
                aria-label="按实体类型筛选"
                value={entityTypeFilter}
                onChange={(e) => setEntityTypeFilter(e.target.value)}
                className="h-7 px-2 text-xs bg-white border border-slate-200 rounded"
              >
                <option value="all">全部实体类型</option>
                {distinctTypes.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            )}

            {outputNodes.length > 1 && (
              <select
                aria-label="按出口节点筛选"
                value={outputNodeFilter}
                onChange={(e) => setOutputNodeFilter(e.target.value)}
                className="h-7 px-2 text-xs bg-white border border-slate-200 rounded"
              >
                <option value="all">全部 Output 出口</option>
                {outputNodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
            )}

            {filteredEntityRecords.length > 100 && (
              <button
                type="button"
                onClick={() => setShowAllEntities((v) => !v)}
                className="ml-auto text-xs text-blue-600 hover:text-blue-800 font-medium cursor-pointer"
              >
                {showAllEntities
                  ? '仅显示前 100 条'
                  : `展开全部 (${filteredEntityRecords.length} 条)`}
              </button>
            )}
          </div>

          {displayedRecords.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">
              暂无符合条件的实体记录；运行仿真后即可查看每个实体的完整进出时间与属性明细。
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 sticky top-0 z-10">
                  <tr>
                    <th className="py-2 px-3 font-medium">#ID</th>
                    <th className="py-2 px-3 font-medium">实体类型</th>
                    <th className="py-2 px-3 font-medium">状态</th>
                    <th className="py-2 px-3 font-medium text-right">到达 ({unit})</th>
                    <th className="py-2 px-3 font-medium text-right">离开 ({unit})</th>
                    <th className="py-2 px-3 font-medium text-right">总周期</th>
                    <th className="py-2 px-3 font-medium text-right">排队等待</th>
                    <th className="py-2 px-3 font-medium text-right">服务耗时</th>
                    <th className="py-2 px-3 font-medium">出口 / 当前节点</th>
                    <th className="py-2 px-3 font-medium text-right">经停</th>
                    <th className="py-2 px-3 font-medium">属性明细 (Attributes)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {displayedRecords.map((rec) => {
                    const attrEntries = Object.entries(rec.attributes);
                    return (
                      <tr key={rec.id} className="hover:bg-slate-50">
                        <td className="py-2 px-3 font-mono font-semibold text-slate-800">
                          #{rec.id}
                        </td>
                        <td className="py-2 px-3 text-slate-800 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="w-2 h-2 rounded-full inline-block shrink-0"
                              style={{ backgroundColor: rec.color }}
                            />
                            {rec.entityType}
                          </span>
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <span
                            className={`text-[11px] font-medium ${
                              rec.status === 'disposed'
                                ? 'text-emerald-700'
                                : 'text-blue-700'
                            }`}
                          >
                            {rec.status === 'disposed' ? '已完工' : '在制'}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                          {rec.createdAt.toFixed(2)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                          {rec.disposedAt !== null ? rec.disposedAt.toFixed(2) : '-'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {rec.cycleTime.toFixed(2)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-amber-700">
                          {rec.waitTime.toFixed(2)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-blue-700">
                          {rec.serviceTime.toFixed(2)}
                        </td>
                        <td className="py-2 px-3 text-slate-700 whitespace-nowrap">
                          {rec.outputNodeName || rec.currentNodeName || '-'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-500">
                          {rec.visitedCount}
                        </td>
                        <td className="py-2 px-3 font-mono text-[11px] text-slate-600 max-w-xs truncate">
                          {attrEntries.length === 0
                            ? '-'
                            : attrEntries.map(([k, v]) => `${k}=${v}`).join(', ')}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
