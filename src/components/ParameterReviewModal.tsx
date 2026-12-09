import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Play,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { DiscreteEventEngine, validateModel } from '../sim/engine';
import { extractReferencedIdentifiers, validateSafeFormula } from '../sim/expr';
import type {
  GlobalVariableDef,
  NumberType,
  ResourceDef,
  SimModel,
  SimNode,
  SimSettings,
  SimSnapshot,
} from '../sim/types';

interface ParameterReviewModalProps {
  isOpen: boolean;
  model: SimModel;
  snapshot: SimSnapshot;
  onClose: () => void;
  onUpdateSettings: (next: SimSettings) => void;
  onUpdateResources: (next: ResourceDef[]) => void;
  onUpdateVariables: (next: GlobalVariableDef[]) => void;
  onUpdateNode: (next: SimNode) => void;
  onSelectNodeAndClose: (nodeId: string) => void;
  onRunToEnd: () => void;
}

type ReviewTab = 'all' | 'variables' | 'nodes' | 'attributes' | 'functions';

export function ParameterReviewModal({
  isOpen,
  model,
  snapshot,
  onClose,
  onUpdateSettings,
  onUpdateResources,
  onUpdateVariables,
  onUpdateNode,
  onSelectNodeAndClose,
  onRunToEnd,
}: ParameterReviewModalProps) {
  const [tab, setTab] = useState<ReviewTab>('all');
  const [query, setQuery] = useState('');
  const [quickPreviewSnap, setQuickPreviewSnap] = useState<SimSnapshot | null>(null);

  const variables = model.variables ?? [];
  const validationIssues = useMemo(() => validateModel(model), [model]);
  const errorCount = validationIssues.filter((i) => i.severity === 'error').length;
  const warnCount = validationIssues.filter((i) => i.severity === 'warning').length;

  const knownFormulaVars = useMemo(() => {
    const vars = new Set<string>([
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
      'queueLen',
      'attr.priority',
      'attr_priority',
      'priority',
      ...variables.map((v) => v.name).filter(Boolean),
    ]);
    for (const mn of model.nodes) {
      if (mn.type === 'input') {
        for (const ia of mn.config.initialAttributes) {
          if (ia.key.trim()) {
            const k = ia.key.trim();
            vars.add(`attr.${k}`);
            vars.add(`attr_${k}`);
            vars.add(k);
          }
        }
      } else if (mn.type === 'assign') {
        for (const r of mn.config.assignments) {
          if (r.target === 'attribute' && r.key.trim()) {
            const k = r.key.trim();
            vars.add(`attr.${k}`);
            vars.add(`attr_${k}`);
            vars.add(k);
          }
        }
      } else if (mn.type === 'custom') {
        for (const st of mn.config.statements) {
          if (st.targetType === 'attribute' && st.targetKey.trim()) {
            const k = st.targetKey.trim();
            vars.add(`attr.${k}`);
            vars.add(`attr_${k}`);
            vars.add(k);
          }
        }
      }
    }
    return Array.from(vars);
  }, [model.nodes, variables]);

  if (!isOpen) return null;

  const activeSnap = quickPreviewSnap ?? snapshot;
  const unit = model.settings.timeUnit;
  const q = query.trim().toLowerCase();

  const avgUtil = (() => {
    const list = Object.values(activeSnap.resourceStats);
    if (list.length === 0) return 0;
    return (list.reduce((s, r) => s + r.utilization, 0) / list.length) * 100;
  })();

  const handleInstantPreview = () => {
    const eng = new DiscreteEventEngine(model, { skipEntityRecords: true });
    setQuickPreviewSnap(eng.runToEnd());
    onRunToEnd();
  };

  const quickRegisterVar = (varName: string) => {
    const clean = varName.trim();
    if (!clean || variables.some((v) => v.name === clean)) return;
    const isParam = /price|cost|fee|rate|unit|budget|limit/i.test(clean);
    onUpdateVariables([
      ...variables,
      {
        id: `gv-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        name: clean,
        label: clean,
        initialValue: isParam ? 30 : 0,
        unit: '',
        kind: isParam ? 'parameter' : 'accumulator',
      },
    ]);
  };

  const showSection = (section: Exclude<ReviewTab, 'all'>) =>
    tab === 'all' || tab === section;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="模型核心参数总览与调参面板"
    >
      <div className="w-full max-w-6xl h-[88vh] bg-white rounded-xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Top Modal Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0 bg-slate-50/60">
          <div className="flex items-center gap-2.5 min-w-0">
            <SlidersHorizontal className="w-4 h-4 text-blue-600 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 truncate">
                核心参数、属性与函数总览 (Panel Review) · {model.name}
              </h2>
              <p className="text-xs text-slate-500">
                集中检视与直接微调全局变量、节点核心参数、实体属性及函数公式，改完可立即仿真验证。
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleInstantPreview}
              className="h-8 px-3 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-md flex items-center gap-1.5 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>立即仿真验证</span>
            </button>
            <button
              type="button"
              aria-label="关闭参数总览面板"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-md cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Live KPI + Validation Status Bar */}
        <div className="px-5 py-2.5 border-b border-slate-200 bg-white grid grid-cols-2 sm:grid-cols-5 gap-3 shrink-0 text-xs">
          <div>
            <span className="text-slate-500">完工吞吐</span>
            <div className="font-mono tabular-nums font-semibold text-slate-900">
              {activeSnap.disposedCount} 件
            </div>
          </div>
          <div>
            <span className="text-slate-500">平均周期</span>
            <div className="font-mono tabular-nums font-semibold text-slate-900">
              {activeSnap.avgCycleTime.toFixed(2)} {unit}
            </div>
          </div>
          <div>
            <span className="text-slate-500">平均等待</span>
            <div className="font-mono tabular-nums font-semibold text-amber-700">
              {activeSnap.avgWaitTime.toFixed(2)} {unit}
            </div>
          </div>
          <div>
            <span className="text-slate-500">平均资源利用率</span>
            <div className="font-mono tabular-nums font-semibold text-blue-700">
              {avgUtil.toFixed(1)}%
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {errorCount === 0 && warnCount === 0 ? (
              <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                模型校验通过
              </span>
            ) : (
              <span
                className={`inline-flex items-center gap-1 font-medium ${
                  errorCount > 0 ? 'text-rose-600' : 'text-amber-700'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                {errorCount} 错误 · {warnCount} 警告
              </span>
            )}
          </div>
        </div>

        {/* Filter Tabs & Search */}
        <div className="px-5 py-2.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="inline-flex bg-slate-200/70 p-0.5 rounded-md">
            {(
              [
                ['all', '全部总览'],
                ['variables', `全局变量 & 资源 (${variables.length + model.resources.length})`],
                ['nodes', `节点参数 (${model.nodes.length})`],
                ['attributes', '实体属性 (Attributes)'],
                ['functions', '函数与公式 (Functions)'],
              ] as Array<[ReviewTab, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`px-2.5 py-1 text-xs rounded cursor-pointer transition-colors ${
                  tab === id
                    ? 'bg-white text-slate-900 font-medium shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="筛选参数与函数"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索变量、属性、节点或公式..."
              className="w-full h-7 pl-7 pr-2.5 text-xs bg-white border border-slate-200 rounded-md"
            />
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6 bg-slate-50/50">
          {/* 1. Global Settings + Resources + Global Variables */}
          {showSection('variables') && (
            <section className="space-y-4">
              {/* Settings + Resources Row */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2.5">
                  <h3 className="text-xs font-semibold text-slate-800">仿真全局运行参数</h3>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">
                        仿真时长
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={model.settings.horizon}
                        onChange={(e) =>
                          onUpdateSettings({
                            ...model.settings,
                            horizon: Math.max(1, Number(e.target.value) || 480),
                          })
                        }
                        className="w-full h-7 px-2 text-xs font-mono border border-slate-200 rounded"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">
                        时间单位
                      </label>
                      <select
                        value={model.settings.timeUnit}
                        onChange={(e) =>
                          onUpdateSettings({
                            ...model.settings,
                            timeUnit: e.target.value as SimSettings['timeUnit'],
                          })
                        }
                        className="w-full h-7 px-2 text-xs font-mono bg-white border border-slate-200 rounded"
                      >
                        <option value="sec">sec</option>
                        <option value="min">min</option>
                        <option value="hr">hr</option>
                        <option value="day">day</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      随机数种子 (Seed)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={model.settings.seed}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...model.settings,
                          seed: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                        })
                      }
                      className="w-full h-7 px-2 text-xs font-mono border border-slate-200 rounded"
                    />
                  </div>
                </div>

                <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-slate-800">
                      资源池容量与费率 ({model.resources.length})
                    </h3>
                  </div>
                  {model.resources.length === 0 ? (
                    <div className="p-4 text-xs text-slate-400">暂无资源定义。</div>
                  ) : (
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-1.5 px-3 font-medium">资源名称</th>
                          <th className="py-1.5 px-3 font-medium w-28">并发容量</th>
                          <th className="py-1.5 px-3 font-medium w-32">小时费率 (¥/hr)</th>
                          <th className="py-1.5 px-3 font-medium text-right">当前利用率</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {model.resources.map((res, rIdx) => {
                          const rStat = activeSnap.resourceStats[res.id];
                          return (
                            <tr key={res.id}>
                              <td className="py-1.5 px-3 font-medium text-slate-800">
                                {res.name}
                              </td>
                              <td className="py-1.5 px-3">
                                <input
                                  type="number"
                                  min={1}
                                  aria-label={`调参资源容量 ${res.name}`}
                                  value={res.capacity}
                                  onChange={(e) => {
                                    const next = [...model.resources];
                                    next[rIdx] = {
                                      ...res,
                                      capacity: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                                    };
                                    onUpdateResources(next);
                                  }}
                                  className="w-20 h-7 px-2 text-xs font-mono border border-slate-200 rounded"
                                />
                              </td>
                              <td className="py-1.5 px-3">
                                <input
                                  type="number"
                                  min={0}
                                  aria-label={`调参资源费率 ${res.name}`}
                                  value={res.costPerHour}
                                  onChange={(e) => {
                                    const next = [...model.resources];
                                    next[rIdx] = {
                                      ...res,
                                      costPerHour: Math.max(0, Number(e.target.value) || 0),
                                    };
                                    onUpdateResources(next);
                                  }}
                                  className="w-24 h-7 px-2 text-xs font-mono border border-slate-200 rounded"
                                />
                              </td>
                              <td className="py-1.5 px-3 text-right font-mono tabular-nums text-slate-600">
                                {rStat ? `${(rStat.utilization * 100).toFixed(1)}%` : '-'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>

              {/* Global Variables Table */}
              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-800">
                    全局变量表 (Global Variables · {variables.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      const idx = variables.length + 1;
                      onUpdateVariables([
                        ...variables,
                        {
                          id: `gv-${Date.now()}-${idx}`,
                          name: `param${idx}`,
                          label: `参数 ${idx}`,
                          initialValue: 10,
                          unit: '',
                          kind: 'parameter',
                          numberType: 'decimal',
                        },
                      ]);
                    }}
                    className="text-xs font-medium text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>新增变量</span>
                  </button>
                </div>
                {variables.length === 0 ? (
                  <div className="p-4 text-xs text-slate-400">暂无全局变量。</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2 px-3 font-medium">变量标识</th>
                          <th className="py-2 px-3 font-medium">中文说明</th>
                          <th className="py-2 px-3 font-medium">分类</th>
                          <th className="py-2 px-3 font-medium">数值属性</th>
                          <th className="py-2 px-3 font-medium">初始值</th>
                          <th className="py-2 px-3 font-medium">单位</th>
                          <th className="py-2 px-3 font-medium text-right">运行终值</th>
                          <th className="py-2 px-3 font-medium text-right">操作</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {variables
                          .filter(
                            (v) =>
                              !q ||
                              `${v.name} ${v.label} ${v.unit}`.toLowerCase().includes(q)
                          )
                          .map((v) => {
                            const idx = variables.findIndex((item) => item.id === v.id);
                            const patch = (p: Partial<GlobalVariableDef>) => {
                              const next = [...variables];
                              next[idx] = { ...v, ...p };
                              onUpdateVariables(next);
                            };
                            const numType: NumberType =
                              v.numberType === 'integer' ? 'integer' : 'decimal';
                            const liveVal = activeSnap.variables?.[v.name] ?? v.initialValue;
                            return (
                              <tr key={v.id} className="hover:bg-slate-50">
                                <td className="py-1.5 px-3">
                                  <input
                                    type="text"
                                    value={v.name}
                                    onChange={(e) =>
                                      patch({
                                        name: e.target.value.replace(/[^A-Za-z0-9_]/g, ''),
                                      })
                                    }
                                    className="w-32 h-7 px-2 text-xs font-mono border border-slate-200 rounded bg-white"
                                  />
                                </td>
                                <td className="py-1.5 px-3">
                                  <input
                                    type="text"
                                    value={v.label}
                                    onChange={(e) => patch({ label: e.target.value })}
                                    className="w-32 h-7 px-2 text-xs border border-slate-200 rounded bg-white"
                                  />
                                </td>
                                <td className="py-1.5 px-3">
                                  <select
                                    value={v.kind}
                                    onChange={(e) =>
                                      patch({
                                        kind: e.target.value as GlobalVariableDef['kind'],
                                      })
                                    }
                                    className="h-7 px-1.5 text-xs bg-white border border-slate-200 rounded"
                                  >
                                    <option value="parameter">参数 (Parameter)</option>
                                    <option value="accumulator">累计指标</option>
                                  </select>
                                </td>
                                <td className="py-1.5 px-3">
                                  <select
                                    value={numType}
                                    onChange={(e) => {
                                      const nt = e.target.value as NumberType;
                                      patch({
                                        numberType: nt,
                                        initialValue:
                                          nt === 'integer'
                                            ? Math.round(v.initialValue)
                                            : v.initialValue,
                                      });
                                    }}
                                    className="h-7 px-1.5 text-xs bg-white border border-slate-200 rounded"
                                  >
                                    <option value="decimal">小数</option>
                                    <option value="integer">整数</option>
                                  </select>
                                </td>
                                <td className="py-1.5 px-3">
                                  <input
                                    type="number"
                                    step={numType === 'integer' ? 1 : 'any'}
                                    value={v.initialValue}
                                    onChange={(e) => {
                                      const raw = Number(e.target.value) || 0;
                                      patch({
                                        initialValue:
                                          numType === 'integer' ? Math.round(raw) : raw,
                                      });
                                    }}
                                    className="w-24 h-7 px-2 text-xs font-mono border border-slate-200 rounded bg-white"
                                  />
                                </td>
                                <td className="py-1.5 px-3">
                                  <input
                                    type="text"
                                    value={v.unit}
                                    onChange={(e) => patch({ unit: e.target.value })}
                                    className="w-16 h-7 px-2 text-xs font-mono border border-slate-200 rounded bg-white"
                                  />
                                </td>
                                <td className="py-1.5 px-3 text-right font-mono tabular-nums font-semibold text-sky-700">
                                  {numType === 'integer'
                                    ? Math.round(liveVal)
                                    : Number(liveVal).toFixed(2)}{' '}
                                  {v.unit}
                                </td>
                                <td className="py-1.5 px-3 text-right">
                                  <button
                                    type="button"
                                    aria-label={`删除变量 ${v.name}`}
                                    onClick={() =>
                                      onUpdateVariables(
                                        variables.filter((item) => item.id !== v.id)
                                      )
                                    }
                                    className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* 2. Node Core Parameters Table */}
          {showSection('nodes') && (
            <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-200">
                <h3 className="text-xs font-semibold text-slate-800">
                  节点核心调参表 (Input · Process · Decide · Batch · Hold · Pickup)
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 px-3 font-medium">模块名称</th>
                      <th className="py-2 px-3 font-medium">类型</th>
                      <th className="py-2 px-3 font-medium">核心可调参数 (实时编辑)</th>
                      <th className="py-2 px-3 font-medium text-right">定位</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {model.nodes
                      .filter(
                        (n) =>
                          !q ||
                          `${n.name} ${n.type}`.toLowerCase().includes(q)
                      )
                      .map((node) => (
                        <tr key={node.id} className="hover:bg-slate-50">
                          <td className="py-2 px-3 font-medium text-slate-900 whitespace-nowrap">
                            {node.name}
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px] text-slate-500 uppercase">
                            {node.type}
                          </td>
                          <td className="py-2 px-3">
                            {node.type === 'input' && (
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[11px] text-slate-500">
                                  到达 ({node.config.arrivalDist.type}):
                                </span>
                                {(node.config.arrivalDist.type === 'exponential' ||
                                  node.config.arrivalDist.type === 'normal') && (
                                  <label className="inline-flex items-center gap-1 text-[11px]">
                                    <span>均值</span>
                                    <input
                                      type="number"
                                      step="any"
                                      min={0.01}
                                      value={node.config.arrivalDist.mean ?? 5}
                                      onChange={(e) =>
                                        onUpdateNode({
                                          ...node,
                                          config: {
                                            ...node.config,
                                            arrivalDist: {
                                              ...node.config.arrivalDist,
                                              mean: Math.max(0.01, Number(e.target.value) || 0.1),
                                            },
                                          },
                                        })
                                      }
                                      className="w-20 h-7 px-1.5 font-mono border border-slate-200 rounded bg-white"
                                    />
                                  </label>
                                )}
                                {node.config.arrivalDist.type === 'constant' && (
                                  <label className="inline-flex items-center gap-1 text-[11px]">
                                    <span>间隔</span>
                                    <input
                                      type="number"
                                      step="any"
                                      min={0.01}
                                      value={node.config.arrivalDist.value ?? 5}
                                      onChange={(e) =>
                                        onUpdateNode({
                                          ...node,
                                          config: {
                                            ...node.config,
                                            arrivalDist: {
                                              ...node.config.arrivalDist,
                                              value: Math.max(0.01, Number(e.target.value) || 0.1),
                                            },
                                          },
                                        })
                                      }
                                      className="w-20 h-7 px-1.5 font-mono border border-slate-200 rounded bg-white"
                                    />
                                  </label>
                                )}
                                {node.config.arrivalDist.type === 'empirical' && (
                                  <span className="text-[11px] font-mono text-blue-700">
                                    实测数据 ({node.config.arrivalDist.empirical?.values.length ?? 0} 条)
                                  </span>
                                )}
                                <label className="inline-flex items-center gap-1 text-[11px]">
                                  <span>单次批量</span>
                                  <input
                                    type="number"
                                    min={1}
                                    value={node.config.batchSize}
                                    onChange={(e) =>
                                      onUpdateNode({
                                        ...node,
                                        config: {
                                          ...node.config,
                                          batchSize: Math.max(1, Number(e.target.value) || 1),
                                        },
                                      })
                                    }
                                    className="w-16 h-7 px-1.5 font-mono border border-slate-200 rounded bg-white"
                                  />
                                </label>
                              </div>
                            )}

                            {node.type === 'process' && (
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[11px] font-mono text-slate-500">
                                  {node.config.delayDist.type}
                                </span>
                                {node.config.delaySource === 'distribution' &&
                                  (node.config.delayDist.type === 'exponential' ||
                                    node.config.delayDist.type === 'normal') && (
                                    <label className="inline-flex items-center gap-1 text-[11px]">
                                      <span>均值</span>
                                      <input
                                        type="number"
                                        step="any"
                                        min={0}
                                        value={node.config.delayDist.mean ?? 3}
                                        onChange={(e) =>
                                          onUpdateNode({
                                            ...node,
                                            config: {
                                              ...node.config,
                                              delayDist: {
                                                ...node.config.delayDist,
                                                mean: Math.max(0, Number(e.target.value) || 0),
                                              },
                                            },
                                          })
                                        }
                                        className="w-20 h-7 px-1.5 font-mono border border-slate-200 rounded bg-white"
                                      />
                                    </label>
                                  )}
                                {node.config.delaySource === 'distribution' &&
                                  node.config.delayDist.type === 'triangular' && (
                                    <>
                                      {(['min', 'mode', 'max'] as const).map((fld) => (
                                        <label key={fld} className="inline-flex items-center gap-1 text-[11px]">
                                          <span>{fld}</span>
                                          <input
                                            type="number"
                                            step="any"
                                            min={0}
                                            value={node.config.delayDist[fld] ?? 1}
                                            onChange={(e) =>
                                              onUpdateNode({
                                                ...node,
                                                config: {
                                                  ...node.config,
                                                  delayDist: {
                                                    ...node.config.delayDist,
                                                    [fld]: Math.max(0, Number(e.target.value) || 0),
                                                  },
                                                },
                                              })
                                            }
                                            className="w-16 h-7 px-1.5 font-mono border border-slate-200 rounded bg-white"
                                          />
                                        </label>
                                      ))}
                                    </>
                                  )}
                                {node.config.delaySource === 'distribution' &&
                                  node.config.delayDist.type === 'uniform' && (
                                    <>
                                      {(['min', 'max'] as const).map((fld) => (
                                        <label key={fld} className="inline-flex items-center gap-1 text-[11px]">
                                          <span>{fld}</span>
                                          <input
                                            type="number"
                                            step="any"
                                            min={0}
                                            value={node.config.delayDist[fld] ?? 1}
                                            onChange={(e) =>
                                              onUpdateNode({
                                                ...node,
                                                config: {
                                                  ...node.config,
                                                  delayDist: {
                                                    ...node.config.delayDist,
                                                    [fld]: Math.max(0, Number(e.target.value) || 0),
                                                  },
                                                },
                                              })
                                            }
                                            className="w-16 h-7 px-1.5 font-mono border border-slate-200 rounded bg-white"
                                          />
                                        </label>
                                      ))}
                                    </>
                                  )}
                                {node.config.delaySource === 'distribution' &&
                                  node.config.delayDist.type === 'constant' && (
                                    <label className="inline-flex items-center gap-1 text-[11px]">
                                      <span>耗时</span>
                                      <input
                                        type="number"
                                        step="any"
                                        min={0}
                                        value={node.config.delayDist.value ?? 1}
                                        onChange={(e) =>
                                          onUpdateNode({
                                            ...node,
                                            config: {
                                              ...node.config,
                                              delayDist: {
                                                ...node.config.delayDist,
                                                value: Math.max(0, Number(e.target.value) || 0),
                                              },
                                            },
                                          })
                                        }
                                        className="w-20 h-7 px-1.5 font-mono border border-slate-200 rounded bg-white"
                                      />
                                    </label>
                                  )}
                                {node.config.resources.map((req, ri) => (
                                  <label key={ri} className="inline-flex items-center gap-1 text-[11px]">
                                    <span>
                                      {model.resources.find((r) => r.id === req.resourceId)?.name ?? '资源'}×
                                    </span>
                                    <input
                                      type="number"
                                      min={1}
                                      value={req.quantity}
                                      onChange={(e) => {
                                        const nextReqs = [...node.config.resources];
                                        nextReqs[ri] = {
                                          ...req,
                                          quantity: Math.max(1, Number(e.target.value) || 1),
                                        };
                                        onUpdateNode({
                                          ...node,
                                          config: { ...node.config, resources: nextReqs },
                                        });
                                      }}
                                      className="w-14 h-7 px-1.5 font-mono border border-slate-200 rounded bg-white"
                                    />
                                  </label>
                                ))}
                              </div>
                            )}

                            {node.type === 'decide' && (
                              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                <span className="font-mono text-slate-500">{node.config.mode}</span>
                                {node.config.mode === 'probability' && (
                                  <label className="inline-flex items-center gap-1">
                                    <span>True 概率 %</span>
                                    <input
                                      type="number"
                                      min={0}
                                      max={100}
                                      value={node.config.probability}
                                      onChange={(e) =>
                                        onUpdateNode({
                                          ...node,
                                          config: {
                                            ...node.config,
                                            probability: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                                          },
                                        })
                                      }
                                      className="w-20 h-7 px-1.5 font-mono border border-slate-200 rounded bg-white"
                                    />
                                  </label>
                                )}
                              </div>
                            )}

                            {node.type === 'batch' && (
                              <div className="flex items-center gap-2 text-[11px]">
                                <label className="inline-flex items-center gap-1">
                                  <span>打包批量</span>
                                  <input
                                    type="number"
                                    min={2}
                                    value={node.config.batchSize}
                                    onChange={(e) =>
                                      onUpdateNode({
                                        ...node,
                                        config: {
                                          ...node.config,
                                          batchSize: Math.max(2, Number(e.target.value) || 2),
                                        },
                                      })
                                    }
                                    className="w-20 h-7 px-1.5 font-mono border border-slate-200 rounded bg-white"
                                  />
                                </label>
                                <span className="font-mono text-slate-500">
                                  ({node.config.batchType} · {node.config.rule})
                                </span>
                              </div>
                            )}

                            {node.type === 'hold' && (
                              <div className="flex items-center gap-2 text-[11px]">
                                <span className="font-mono text-slate-500">{node.config.mode}</span>
                                <label className="inline-flex items-center gap-1">
                                  <span>阈值/Cap</span>
                                  <input
                                    type="number"
                                    min={1}
                                    value={node.config.threshold}
                                    onChange={(e) =>
                                      onUpdateNode({
                                        ...node,
                                        config: {
                                          ...node.config,
                                          threshold: Math.max(1, Number(e.target.value) || 1),
                                        },
                                      })
                                    }
                                    className="w-20 h-7 px-1.5 font-mono border border-slate-200 rounded bg-white"
                                  />
                                </label>
                              </div>
                            )}

                            {node.type === 'pickup' && (
                              <div className="flex items-center gap-2 text-[11px]">
                                <label className="inline-flex items-center gap-1">
                                  <span>最大拾取</span>
                                  <input
                                    type="number"
                                    min={1}
                                    value={node.config.maxQuantity}
                                    onChange={(e) =>
                                      onUpdateNode({
                                        ...node,
                                        config: {
                                          ...node.config,
                                          maxQuantity: Math.max(1, Number(e.target.value) || 1),
                                        },
                                      })
                                    }
                                    className="w-16 h-7 px-1.5 font-mono border border-slate-200 rounded bg-white"
                                  />
                                </label>
                                <label className="inline-flex items-center gap-1">
                                  <span>停靠耗时</span>
                                  <input
                                    type="number"
                                    min={0}
                                    step="any"
                                    value={node.config.dwellTime}
                                    onChange={(e) =>
                                      onUpdateNode({
                                        ...node,
                                        config: {
                                          ...node.config,
                                          dwellTime: Math.max(0, Number(e.target.value) || 0),
                                        },
                                      })
                                    }
                                    className="w-16 h-7 px-1.5 font-mono border border-slate-200 rounded bg-white"
                                  />
                                </label>
                              </div>
                            )}

                            {node.type !== 'input' &&
                              node.type !== 'process' &&
                              node.type !== 'decide' &&
                              node.type !== 'batch' &&
                              node.type !== 'hold' &&
                              node.type !== 'pickup' && (
                                <span className="text-[11px] text-slate-400">
                                  详见下方属性与函数区域或右侧面板
                                </span>
                              )}
                          </td>
                          <td className="py-2 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => onSelectNodeAndClose(node.id)}
                              className="inline-flex items-center gap-0.5 text-[11px] font-medium text-blue-600 hover:text-blue-800 cursor-pointer whitespace-nowrap"
                            >
                              <span>定位</span>
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* 3. Entity Attributes Overview */}
          {showSection('attributes') && (
            <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-200">
                <h3 className="text-xs font-semibold text-slate-800">
                  实体属性集中编辑 (Input 初始属性 &amp; Assign 赋值规则)
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 px-3 font-medium">所属模块</th>
                      <th className="py-2 px-3 font-medium">属性名</th>
                      <th className="py-2 px-3 font-medium">来源模式</th>
                      <th className="py-2 px-3 font-medium">数值属性</th>
                      <th className="py-2 px-3 font-medium">值 / 表达式 / 实测序列</th>
                      <th className="py-2 px-3 font-medium text-right">定位</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {model.nodes.flatMap((node) => {
                      if (node.type === 'input') {
                        return node.config.initialAttributes
                          .filter(
                            (ia) =>
                              !q ||
                              `${node.name} ${ia.key} ${ia.expression ?? ''} ${ia.value ?? ''}`
                                .toLowerCase()
                                .includes(q)
                          )
                          .map((ia, idx) => (
                            <tr key={`${node.id}-ia-${ia.id}`} className="hover:bg-slate-50">
                              <td className="py-1.5 px-3 text-slate-700 whitespace-nowrap">
                                {node.name} (Input)
                              </td>
                              <td className="py-1.5 px-3 font-mono font-semibold text-slate-900">
                                {ia.key}
                              </td>
                              <td className="py-1.5 px-3 font-mono text-[11px] text-slate-500">
                                {ia.valueType}
                              </td>
                              <td className="py-1.5 px-3">
                                <select
                                  value={ia.numberType === 'integer' ? 'integer' : 'decimal'}
                                  onChange={(e) => {
                                    const nextAttrs = [...node.config.initialAttributes];
                                    nextAttrs[idx] = {
                                      ...ia,
                                      numberType: e.target.value as NumberType,
                                    };
                                    onUpdateNode({
                                      ...node,
                                      config: { ...node.config, initialAttributes: nextAttrs },
                                    });
                                  }}
                                  className="h-7 px-1.5 text-xs bg-white border border-slate-200 rounded"
                                >
                                  <option value="decimal">小数</option>
                                  <option value="integer">整数</option>
                                </select>
                              </td>
                              <td className="py-1.5 px-3">
                                {ia.valueType === 'number' ? (
                                  <input
                                    type="number"
                                    step={ia.numberType === 'integer' ? 1 : 'any'}
                                    value={ia.value ?? 0}
                                    onChange={(e) => {
                                      const nextAttrs = [...node.config.initialAttributes];
                                      const raw = Number(e.target.value) || 0;
                                      nextAttrs[idx] = {
                                        ...ia,
                                        value:
                                          ia.numberType === 'integer' ? Math.round(raw) : raw,
                                      };
                                      onUpdateNode({
                                        ...node,
                                        config: { ...node.config, initialAttributes: nextAttrs },
                                      });
                                    }}
                                    className="w-36 h-7 px-2 text-xs font-mono border border-slate-200 rounded bg-white"
                                  />
                                ) : ia.valueType === 'formula' ? (
                                  <input
                                    type="text"
                                    value={ia.expression ?? ''}
                                    onChange={(e) => {
                                      const nextAttrs = [...node.config.initialAttributes];
                                      nextAttrs[idx] = { ...ia, expression: e.target.value };
                                      onUpdateNode({
                                        ...node,
                                        config: { ...node.config, initialAttributes: nextAttrs },
                                      });
                                    }}
                                    className="w-full min-w-[200px] h-7 px-2 text-xs font-mono border border-slate-200 rounded bg-white"
                                  />
                                ) : ia.valueType === 'empirical' ? (
                                  <span className="font-mono text-[11px] text-blue-700">
                                    [实测序列 · {ia.empirical?.values.length ?? 0} 条]
                                  </span>
                                ) : (
                                  <span className="font-mono text-[11px] text-slate-600">
                                    {ia.valueType === 'distribution'
                                      ? `${ia.dist?.type}`
                                      : String(ia.value ?? '')}
                                  </span>
                                )}
                              </td>
                              <td className="py-1.5 px-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => onSelectNodeAndClose(node.id)}
                                  className="text-[11px] font-medium text-blue-600 hover:text-blue-800 cursor-pointer"
                                >
                                  详情 →
                                </button>
                              </td>
                            </tr>
                          ));
                      }
                      if (node.type === 'assign') {
                        return node.config.assignments
                          .filter(
                            (r) =>
                              !q ||
                              `${node.name} ${r.key} ${r.expression ?? ''} ${r.value}`
                                .toLowerCase()
                                .includes(q)
                          )
                          .map((r, idx) => (
                            <tr key={`${node.id}-asg-${r.id}`} className="hover:bg-slate-50">
                              <td className="py-1.5 px-3 text-slate-700 whitespace-nowrap">
                                {node.name} (Assign)
                              </td>
                              <td className="py-1.5 px-3 font-mono font-semibold text-slate-900">
                                {r.target === 'attribute' ? r.key : r.target}
                              </td>
                              <td className="py-1.5 px-3 font-mono text-[11px] text-slate-500">
                                {r.operator}
                              </td>
                              <td className="py-1.5 px-3">
                                <select
                                  value={r.numberType === 'integer' ? 'integer' : 'decimal'}
                                  onChange={(e) => {
                                    const nextRules = [...node.config.assignments];
                                    nextRules[idx] = {
                                      ...r,
                                      numberType: e.target.value as NumberType,
                                    };
                                    onUpdateNode({
                                      ...node,
                                      config: { assignments: nextRules },
                                    });
                                  }}
                                  className="h-7 px-1.5 text-xs bg-white border border-slate-200 rounded"
                                >
                                  <option value="decimal">小数</option>
                                  <option value="integer">整数</option>
                                </select>
                              </td>
                              <td className="py-1.5 px-3">
                                {r.operator === 'formula' ? (
                                  <input
                                    type="text"
                                    value={r.expression ?? ''}
                                    onChange={(e) => {
                                      const nextRules = [...node.config.assignments];
                                      nextRules[idx] = { ...r, expression: e.target.value };
                                      onUpdateNode({
                                        ...node,
                                        config: { assignments: nextRules },
                                      });
                                    }}
                                    className="w-full min-w-[200px] h-7 px-2 text-xs font-mono border border-slate-200 rounded bg-white"
                                  />
                                ) : r.operator === 'empirical' ? (
                                  <span className="font-mono text-[11px] text-blue-700">
                                    [实测序列 · {r.empirical?.values.length ?? 0} 条]
                                  </span>
                                ) : r.operator === 'sample' ? (
                                  <span className="font-mono text-[11px] text-slate-600">
                                    {r.dist?.type}
                                  </span>
                                ) : (
                                  <input
                                    type={r.valueType === 'number' || r.operator !== 'set' ? 'number' : 'text'}
                                    step="any"
                                    value={r.value}
                                    onChange={(e) => {
                                      const nextRules = [...node.config.assignments];
                                      nextRules[idx] = {
                                        ...r,
                                        value:
                                          r.valueType === 'number' || r.operator !== 'set'
                                            ? Number(e.target.value) || 0
                                            : e.target.value,
                                      };
                                      onUpdateNode({
                                        ...node,
                                        config: { assignments: nextRules },
                                      });
                                    }}
                                    className="w-36 h-7 px-2 text-xs font-mono border border-slate-200 rounded bg-white"
                                  />
                                )}
                              </td>
                              <td className="py-1.5 px-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => onSelectNodeAndClose(node.id)}
                                  className="text-[11px] font-medium text-blue-600 hover:text-blue-800 cursor-pointer"
                                >
                                  详情 →
                                </button>
                              </td>
                            </tr>
                          ));
                      }
                      return [];
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* 4. Functions & Formulas Review */}
          {showSection('functions') && (
            <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-200">
                <h3 className="text-xs font-semibold text-slate-800">
                  函数与表达式集中调试 (Custom Functions · Variable Formulas · 校验状态)
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 px-3 font-medium">所属模块</th>
                      <th className="py-2 px-3 font-medium">目标 / 类型</th>
                      <th className="py-2 px-3 font-medium">公式表达式 / 实测来源</th>
                      <th className="py-2 px-3 font-medium">实时校验</th>
                      <th className="py-2 px-3 font-medium text-right">定位</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {model.nodes.flatMap((node) => {
                      const rows: React.ReactNode[] = [];
                      if (node.type === 'custom') {
                        node.config.statements.forEach((st, idx) => {
                          if (
                            q &&
                            !`${node.name} ${st.targetKey} ${st.expression}`
                              .toLowerCase()
                              .includes(q)
                          ) {
                            return;
                          }
                          const isEmp = st.mode === 'empirical';
                          const err = isEmp
                            ? null
                            : validateSafeFormula(st.expression, knownFormulaVars, {
                                allowUnknownAttr: true,
                              });
                          const missing = !isEmp
                            ? extractReferencedIdentifiers(st.expression).filter(
                                (id) =>
                                  !id.startsWith('attr.') &&
                                  !id.startsWith('attr_') &&
                                  !knownFormulaVars.includes(id)
                              )
                            : [];
                          rows.push(
                            <tr key={`${node.id}-cs-${st.id}`} className="hover:bg-slate-50">
                              <td className="py-1.5 px-3 text-slate-700 whitespace-nowrap">
                                {node.name} ({node.config.functionName || 'Custom'})
                              </td>
                              <td className="py-1.5 px-3 font-mono text-fuchsia-700 whitespace-nowrap">
                                {st.targetType === 'attribute' ? 'attr.' : 'var.'}
                                {st.targetKey}
                              </td>
                              <td className="py-1.5 px-3">
                                {isEmp ? (
                                  <span className="font-mono text-[11px] text-blue-700">
                                    [导入实测数据 · {st.empirical?.values.length ?? 0} 条]
                                  </span>
                                ) : (
                                  <input
                                    type="text"
                                    value={st.expression}
                                    onChange={(e) => {
                                      const nextStmts = [...node.config.statements];
                                      nextStmts[idx] = { ...st, expression: e.target.value };
                                      onUpdateNode({
                                        ...node,
                                        config: { ...node.config, statements: nextStmts },
                                      });
                                    }}
                                    className={`w-full min-w-[260px] h-7 px-2 text-xs font-mono border rounded bg-white ${
                                      err ? 'border-rose-400' : 'border-slate-200'
                                    }`}
                                  />
                                )}
                              </td>
                              <td className="py-1.5 px-3 text-[11px]">
                                {err ? (
                                  <div className="space-y-1">
                                    <span className="text-rose-600">{err}</span>
                                    {missing.map((mv) => (
                                      <button
                                        key={mv}
                                        type="button"
                                        onClick={() => quickRegisterVar(mv)}
                                        className="block text-blue-600 hover:text-blue-800 cursor-pointer"
                                      >
                                        + 注册 “{mv}”
                                      </button>
                                    ))}
                                  </div>
                                ) : (
                                  <span className="text-emerald-700">通过</span>
                                )}
                              </td>
                              <td className="py-1.5 px-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => onSelectNodeAndClose(node.id)}
                                  className="text-[11px] font-medium text-blue-600 hover:text-blue-800 cursor-pointer"
                                >
                                  编辑 →
                                </button>
                              </td>
                            </tr>
                          );
                        });
                        if (
                          node.config.delayExpression.trim() ||
                          node.config.delayMode === 'empirical'
                        ) {
                          const isEmpDelay = node.config.delayMode === 'empirical';
                          const delayErr = isEmpDelay
                            ? null
                            : validateSafeFormula(
                                node.config.delayExpression,
                                knownFormulaVars,
                                { allowUnknownAttr: true }
                              );
                          rows.push(
                            <tr key={`${node.id}-cdelay`} className="hover:bg-slate-50">
                              <td className="py-1.5 px-3 text-slate-700 whitespace-nowrap">
                                {node.name} (动态延时)
                              </td>
                              <td className="py-1.5 px-3 font-mono text-slate-500">delay</td>
                              <td className="py-1.5 px-3">
                                {isEmpDelay ? (
                                  <span className="font-mono text-[11px] text-blue-700">
                                    [导入实测延时 · {node.config.delayEmpirical?.values.length ?? 0} 条]
                                  </span>
                                ) : (
                                  <input
                                    type="text"
                                    value={node.config.delayExpression}
                                    onChange={(e) =>
                                      onUpdateNode({
                                        ...node,
                                        config: { ...node.config, delayExpression: e.target.value },
                                      })
                                    }
                                    className="w-full min-w-[260px] h-7 px-2 text-xs font-mono border border-slate-200 rounded bg-white"
                                  />
                                )}
                              </td>
                              <td className="py-1.5 px-3 text-[11px]">
                                {delayErr ? (
                                  <span className="text-rose-600">{delayErr}</span>
                                ) : (
                                  <span className="text-emerald-700">通过</span>
                                )}
                              </td>
                              <td className="py-1.5 px-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => onSelectNodeAndClose(node.id)}
                                  className="text-[11px] font-medium text-blue-600 hover:text-blue-800 cursor-pointer"
                                >
                                  编辑 →
                                </button>
                              </td>
                            </tr>
                          );
                        }
                      } else if (node.type === 'variable') {
                        node.config.rules.forEach((rule, idx) => {
                          if (
                            q &&
                            !`${node.name} ${rule.variableName} ${rule.expression ?? ''}`
                              .toLowerCase()
                              .includes(q)
                          ) {
                            return;
                          }
                          const isFormula = rule.operator === 'formula';
                          const err = isFormula
                            ? validateSafeFormula(rule.expression || '', knownFormulaVars, {
                                allowUnknownAttr: true,
                              })
                            : null;
                          rows.push(
                            <tr key={`${node.id}-vr-${rule.id}`} className="hover:bg-slate-50">
                              <td className="py-1.5 px-3 text-slate-700 whitespace-nowrap">
                                {node.name} (Variable)
                              </td>
                              <td className="py-1.5 px-3 font-mono text-sky-700">
                                {rule.variableName} ({rule.operator})
                              </td>
                              <td className="py-1.5 px-3">
                                {isFormula ? (
                                  <input
                                    type="text"
                                    value={rule.expression ?? ''}
                                    onChange={(e) => {
                                      const nextRules = [...node.config.rules];
                                      nextRules[idx] = { ...rule, expression: e.target.value };
                                      onUpdateNode({ ...node, config: { rules: nextRules } });
                                    }}
                                    className="w-full min-w-[260px] h-7 px-2 text-xs font-mono border border-slate-200 rounded bg-white"
                                  />
                                ) : rule.operator === 'empirical' ? (
                                  <span className="font-mono text-[11px] text-blue-700">
                                    [导入实测数据 · {rule.empirical?.values.length ?? 0} 条]
                                  </span>
                                ) : (
                                  <span className="font-mono text-slate-600">{rule.value}</span>
                                )}
                              </td>
                              <td className="py-1.5 px-3 text-[11px]">
                                {err ? (
                                  <span className="text-rose-600">{err}</span>
                                ) : (
                                  <span className="text-emerald-700">通过</span>
                                )}
                              </td>
                              <td className="py-1.5 px-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => onSelectNodeAndClose(node.id)}
                                  className="text-[11px] font-medium text-blue-600 hover:text-blue-800 cursor-pointer"
                                >
                                  编辑 →
                                </button>
                              </td>
                            </tr>
                          );
                        });
                      } else if (
                        node.type === 'decide' &&
                        (node.config.mode === 'formula' || node.config.mode === 'empirical')
                      ) {
                        const err =
                          node.config.mode === 'formula'
                            ? validateSafeFormula(
                                node.config.formulaExpression || '',
                                knownFormulaVars,
                                { allowUnknownAttr: true }
                              )
                            : null;
                        rows.push(
                          <tr key={`${node.id}-decide`} className="hover:bg-slate-50">
                            <td className="py-1.5 px-3 text-slate-700">{node.name} (Decide)</td>
                            <td className="py-1.5 px-3 font-mono text-amber-700">
                              {node.config.mode}
                            </td>
                            <td className="py-1.5 px-3">
                              {node.config.mode === 'formula' ? (
                                <input
                                  type="text"
                                  value={node.config.formulaExpression ?? ''}
                                  onChange={(e) =>
                                    onUpdateNode({
                                      ...node,
                                      config: {
                                        ...node.config,
                                        formulaExpression: e.target.value,
                                      },
                                    })
                                  }
                                  className="w-full min-w-[260px] h-7 px-2 text-xs font-mono border border-slate-200 rounded bg-white"
                                />
                              ) : (
                                <span className="font-mono text-[11px] text-blue-700">
                                  [实测分流 · {node.config.empiricalData?.values.length ?? 0} 条]
                                </span>
                              )}
                            </td>
                            <td className="py-1.5 px-3 text-[11px]">
                              {err ? (
                                <span className="text-rose-600">{err}</span>
                              ) : (
                                <span className="text-emerald-700">通过</span>
                              )}
                            </td>
                            <td className="py-1.5 px-3 text-right">
                              <button
                                type="button"
                                onClick={() => onSelectNodeAndClose(node.id)}
                                className="text-[11px] font-medium text-blue-600 hover:text-blue-800 cursor-pointer"
                              >
                                编辑 →
                              </button>
                            </td>
                          </tr>
                        );
                      }
                      return rows;
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
