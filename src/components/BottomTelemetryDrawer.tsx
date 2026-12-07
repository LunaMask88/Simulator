import { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type {
  SimSnapshot,
  TimeUnit,
  TraceEntry,
} from '../sim/types';

interface BottomTelemetryDrawerProps {
  snapshot: SimSnapshot;
  timeUnit: TimeUnit;
  isOpen: boolean;
  onToggle: () => void;
}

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

const CATEGORY_LABELS: Record<TraceEntry['category'], { label: string; color: string }> = {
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
  isOpen,
  onToggle,
}: BottomTelemetryDrawerProps) {
  const [activeTab, setActiveTab] = useState<'charts' | 'trace'>('charts');
  const [traceFilter, setTraceFilter] = useState<TraceFilter>('all');

  const resources = Object.values(snapshot.resourceStats);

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

  // Build SVG polyline points for WIP and Queue over time
  const points = snapshot.timeSeries;
  const maxVal = Math.max(
    4,
    ...points.map((p) => Math.max(p.wip, p.totalQueue))
  );
  const maxTime =
    snapshot.isComplete || snapshot.clock >= snapshot.horizon * 0.85
      ? Math.max(1, snapshot.horizon)
      : Math.max(20, Math.ceil((snapshot.clock * 1.15) / 5) * 5);

  const chartW = 540;
  const chartH = 112;
  const padL = 32;
  const padR = 10;
  const padT = 10;
  const padB = 20;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;

  const toX = (t: number) => padL + (t / maxTime) * innerW;
  const toY = (v: number) => padT + innerH - (v / maxVal) * innerH;

  const wipPath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.time).toFixed(1)} ${toY(p.wip).toFixed(1)}`)
    .join(' ');
  const queuePath = points
    .map(
      (p, i) =>
        `${i === 0 ? 'M' : 'L'} ${toX(p.time).toFixed(1)} ${toY(p.totalQueue).toFixed(1)}`
    )
    .join(' ');

  return (
    <section
      aria-label="实时仿真监控台"
      className="bg-white border-t border-slate-200 shrink-0 flex flex-col"
    >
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
              实时曲线与资源负载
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

      {/* Drawer Content */}
      {isOpen && (
        <div className="h-[172px] overflow-hidden">
          {activeTab === 'charts' ? (
            <div className="h-full grid grid-cols-12 divide-x divide-slate-200">
              {/* WIP & Queue Time-Series */}
              <div className="col-span-7 px-4 py-2.5 flex flex-col justify-between">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800">
                    在制实体 (WIP) 与排队总量曲线
                  </span>
                  <div className="flex items-center gap-4 text-[11px] text-slate-600">
                    <span className="flex items-center gap-1.5">
                      <span className="w-3 h-0.5 bg-blue-600 inline-block" />
                      系统 WIP
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-3 h-0.5 bg-amber-500 inline-block" />
                      排队总数
                    </span>
                  </div>
                </div>

                <svg
                  viewBox={`0 0 ${chartW} ${chartH}`}
                  className="w-full h-[126px] overflow-visible"
                  role="img"
                  aria-label="在制实体与排队数量时间序列曲线"
                >
                  {/* Grid lines */}
                  {[0, 0.5, 1].map((frac) => {
                    const y = padT + innerH * (1 - frac);
                    const val = Math.round(maxVal * frac);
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
                          {val}
                        </text>
                      </g>
                    );
                  })}

                  {/* X-axis labels */}
                  {[0, 0.5, 1].map((frac) => {
                    const x = padL + innerW * frac;
                    const tVal = Math.round(maxTime * frac);
                    return (
                      <text
                        key={frac}
                        x={x}
                        y={chartH - 4}
                        textAnchor={frac === 0 ? 'start' : frac === 1 ? 'end' : 'middle'}
                        fontSize={9}
                        fill="#94A3B8"
                        className="font-mono"
                      >
                        {tVal} {timeUnit}
                      </text>
                    );
                  })}

                  {points.length > 1 && (
                    <>
                      <path
                        d={wipPath}
                        fill="none"
                        stroke="#2563EB"
                        strokeWidth={1.75}
                      />
                      <path
                        d={queuePath}
                        fill="none"
                        stroke="#D97706"
                        strokeWidth={1.5}
                        strokeDasharray="4 2"
                      />
                    </>
                  )}
                </svg>
              </div>

              {/* Resource Utilization Bars */}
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
                      return (
                        <div key={res.resourceId} className="space-y-1">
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
