import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { ResourceDef, SimNode, SimSnapshot } from '../sim/types';

interface ResourceManagerViewProps {
  resources: ResourceDef[];
  nodes: SimNode[];
  snapshot: SimSnapshot;
  onAddResource: (res: ResourceDef) => void;
  onUpdateResource: (res: ResourceDef) => void;
  onDeleteResource: (resourceId: string) => void;
}

const RESOURCE_COLORS = [
  '#2563EB',
  '#0891B2',
  '#0D9488',
  '#D97706',
  '#E11D48',
  '#7C3AED',
];

export function ResourceManagerView({
  resources,
  nodes,
  snapshot,
  onAddResource,
  onUpdateResource,
  onDeleteResource,
}: ResourceManagerViewProps) {
  const [newName, setNewName] = useState('');
  const [newCap, setNewCap] = useState(1);
  const [newCost, setNewCost] = useState(100);
  const [formError, setFormError] = useState('');

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setFormError('请输入资源名称。');
      return;
    }
    setFormError('');
    const color = RESOURCE_COLORS[resources.length % RESOURCE_COLORS.length];
    onAddResource({
      id: `res-${Date.now()}`,
      name: trimmed,
      capacity: Math.max(1, Math.floor(newCap)),
      costPerHour: Math.max(0, Number(newCost) || 0),
      color,
    });
    setNewName('');
    setNewCap(1);
    setNewCost(100);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Page Heading */}
        <div className="flex items-end justify-between border-b border-slate-200 pb-4">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">
              共享资源池管理 (Resource Pool)
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              定义可供多个 Process 模块竞争占用 (Seize / Release) 的设备、人员或搬运工具容量。
            </p>
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            共 {resources.length} 类资源 · 总容量{' '}
            {resources.reduce((acc, r) => acc + r.capacity, 0)} 单元
          </div>
        </div>

        {/* Add Resource Form */}
        <form
          onSubmit={handleCreate}
          className="bg-white border border-slate-200 rounded-lg p-4 space-y-3"
        >
          <h2 className="text-sm font-semibold text-slate-900">新增资源</h2>
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-5">
              <label
                htmlFor="new-res-name"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                新资源名称
              </label>
              <input
                id="new-res-name"
                type="text"
                placeholder="例如: 工业机械臂 Robot-1 / 装配工人"
                value={newName}
                onChange={(e) => {
                  setNewName(e.target.value);
                  if (formError) setFormError('');
                }}
                className="w-full h-9 px-3 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
              />
            </div>
            <div className="md:col-span-2">
              <label
                htmlFor="new-res-cap"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                可用容量 (台/人)
              </label>
              <input
                id="new-res-cap"
                type="number"
                min={1}
                max={999}
                value={newCap}
                onChange={(e) => setNewCap(Math.max(1, Number(e.target.value) || 1))}
                className="w-full h-9 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
              />
            </div>
            <div className="md:col-span-3">
              <label
                htmlFor="new-res-cost"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                单位成本 (元/小时)
              </label>
              <input
                id="new-res-cost"
                type="number"
                min={0}
                step={10}
                value={newCost}
                onChange={(e) => setNewCost(Math.max(0, Number(e.target.value) || 0))}
                className="w-full h-9 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
              />
            </div>
            <div className="md:col-span-2">
              <button
                type="submit"
                className="w-full h-9 px-4 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-md flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>添加资源</span>
              </button>
            </div>
          </div>
          {formError && (
            <p className="text-xs text-rose-600" role="alert">
              {formError}
            </p>
          )}
        </form>

        {/* Resources Table */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          {resources.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              当前资源池为空，请在上方表单添加共享资源。
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-3 px-4 font-medium">资源名称</th>
                  <th className="py-3 px-4 font-medium w-28">容量</th>
                  <th className="py-3 px-4 font-medium w-32">成本 (元/时)</th>
                  <th className="py-3 px-4 font-medium">绑定工位</th>
                  <th className="py-3 px-4 font-medium w-48">实时利用率</th>
                  <th className="py-3 px-4 font-medium w-20 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {resources.map((res) => {
                  const stat = snapshot.resourceStats[res.id];
                  const pct = stat ? Math.min(100, stat.utilization * 100) : 0;
                  const usedBy = nodes.filter(
                    (n) =>
                      n.type === 'process' &&
                      n.config.resources.some((r) => r.resourceId === res.id)
                  );
                  return (
                    <tr key={res.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <span
                            className="w-2.5 h-2.5 rounded-xs shrink-0"
                            style={{ backgroundColor: res.color }}
                          />
                          <input
                            type="text"
                            aria-label={`修改名称 ${res.name}`}
                            value={res.name}
                            onChange={(e) =>
                              onUpdateResource({ ...res, name: e.target.value })
                            }
                            className="h-8 px-2 text-sm font-medium text-slate-900 bg-transparent hover:bg-white focus:bg-white border border-transparent focus:border-blue-500 rounded w-full focus:outline-none"
                          />
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <input
                          type="number"
                          aria-label={`${res.name} 容量`}
                          min={1}
                          max={999}
                          value={res.capacity}
                          onChange={(e) =>
                            onUpdateResource({
                              ...res,
                              capacity: Math.max(1, Number(e.target.value) || 1),
                            })
                          }
                          className="w-20 h-8 px-2 text-sm font-mono tabular-nums border border-slate-200 rounded bg-white"
                        />
                      </td>
                      <td className="py-3 px-4">
                        <input
                          type="number"
                          aria-label={`${res.name} 小时成本`}
                          min={0}
                          step={10}
                          value={res.costPerHour}
                          onChange={(e) =>
                            onUpdateResource({
                              ...res,
                              costPerHour: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-24 h-8 px-2 text-sm font-mono tabular-nums border border-slate-200 rounded bg-white"
                        />
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        {usedBy.length === 0
                          ? '未被工位引用'
                          : usedBy.map((n) => n.name).join(' · ')}
                      </td>
                      <td className="py-3 px-4">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                            <span className="text-slate-500">
                              忙 {stat?.busy ?? 0}/{res.capacity}
                            </span>
                            <span className="font-semibold text-slate-900">
                              {pct.toFixed(1)}%
                            </span>
                          </div>
                          <div className="w-full h-1.5 bg-slate-100 rounded-xs overflow-hidden">
                            <div
                              style={{
                                width: `${pct}%`,
                                backgroundColor: res.color,
                              }}
                              className="h-full"
                            />
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          aria-label={`删除资源 ${res.name}`}
                          onClick={() => onDeleteResource(res.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
