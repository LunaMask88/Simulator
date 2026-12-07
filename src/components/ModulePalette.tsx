import {
  ArrowRightFromLine,
  Code2,
  Cog,
  GitBranch,
  Hand,
  LogOut,
  PackageCheck,
  PackageOpen,
  PauseOctagon,
  Plus,
  Sigma,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type {
  CustomModuleTemplate,
  NodeType,
  ResourceDef,
  SimSnapshot,
} from '../sim/types';

interface ModulePaletteProps {
  resources: ResourceDef[];
  snapshot: SimSnapshot;
  customTemplates?: CustomModuleTemplate[];
  onAddNode: (type: NodeType) => void;
  onAddCustomTemplate?: (tpl: CustomModuleTemplate) => void;
  onDeleteCustomTemplate?: (tplId: string) => void;
  onOpenResourcesTab: () => void;
}

interface PaletteItem {
  type: NodeType;
  title: string;
  subtitle: string;
  accent: string;
  icon: React.ReactNode;
}

const CORE_ITEMS: PaletteItem[] = [
  {
    type: 'input',
    title: 'Input (创建)',
    subtitle: '生成实体 · 到达分布 · 属性',
    accent: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    icon: <ArrowRightFromLine className="w-3.5 h-3.5" />,
  },
  {
    type: 'process',
    title: 'Process (处理)',
    subtitle: 'Seize / Delay / Release',
    accent: 'text-blue-700 bg-blue-50 border-blue-200',
    icon: <Cog className="w-3.5 h-3.5" />,
  },
  {
    type: 'assign',
    title: 'Assign (赋值)',
    subtitle: '修改实体属性 · 类型 · 标识',
    accent: 'text-amber-700 bg-amber-50 border-amber-200',
    icon: <SlidersHorizontal className="w-3.5 h-3.5" />,
  },
  {
    type: 'decide',
    title: 'Decide (分流)',
    subtitle: '按概率或实体属性条件路由',
    accent: 'text-violet-700 bg-violet-50 border-violet-200',
    icon: <GitBranch className="w-3.5 h-3.5" />,
  },
  {
    type: 'output',
    title: 'Output (离开)',
    subtitle: '退出系统 · 统计周期吞吐',
    accent: 'text-rose-700 bg-rose-50 border-rose-200',
    icon: <LogOut className="w-3.5 h-3.5" />,
  },
];

const QUEUE_BATCH_ITEMS: PaletteItem[] = [
  {
    type: 'batch',
    title: 'Batch (打包)',
    subtitle: '多实体组批 · 临时/永久合并',
    accent: 'text-teal-700 bg-teal-50 border-teal-200',
    icon: <PackageCheck className="w-3.5 h-3.5" />,
  },
  {
    type: 'disbatch',
    title: 'Disbatch (拆包)',
    subtitle: '拆分批次 · 下客或复制分离',
    accent: 'text-cyan-700 bg-cyan-50 border-cyan-200',
    icon: <PackageOpen className="w-3.5 h-3.5" />,
  },
  {
    type: 'hold',
    title: 'Hold (暂存排队)',
    subtitle: '条件门控 · 优先级候车/叫号',
    accent: 'text-orange-700 bg-orange-50 border-orange-200',
    icon: <PauseOctagon className="w-3.5 h-3.5" />,
  },
  {
    type: 'pickup',
    title: 'Pick-Up (拾取)',
    subtitle: '载体从 Hold 队列批量装载',
    accent: 'text-indigo-700 bg-indigo-50 border-indigo-200',
    icon: <Hand className="w-3.5 h-3.5" />,
  },
];

const LOGIC_ITEMS: PaletteItem[] = [
  {
    type: 'variable',
    title: 'Variable (变量/指标)',
    subtitle: '全局成本/收益参数与动态累加',
    accent: 'text-sky-700 bg-sky-50 border-sky-200',
    icon: <Sigma className="w-3.5 h-3.5" />,
  },
  {
    type: 'custom',
    title: 'Custom (自定义函数)',
    subtitle: '编写安全业务公式 · 延时/逻辑',
    accent: 'text-fuchsia-700 bg-fuchsia-50 border-fuchsia-200',
    icon: <Code2 className="w-3.5 h-3.5" />,
  },
];

export function ModulePalette({
  resources,
  snapshot,
  customTemplates = [],
  onAddNode,
  onAddCustomTemplate,
  onDeleteCustomTemplate,
  onOpenResourcesTab,
}: ModulePaletteProps) {
  const renderItem = (item: PaletteItem) => (
    <button
      key={item.type}
      type="button"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('application/flowsim-node', item.type);
        e.dataTransfer.effectAllowed = 'copy';
      }}
      onClick={() => onAddNode(item.type)}
      className="w-full text-left px-2 py-1.5 rounded-md border border-slate-200 hover:border-blue-400 hover:bg-slate-50 transition-colors flex items-center gap-2 cursor-pointer group"
    >
      <span
        className={`w-7 h-7 rounded border flex items-center justify-center shrink-0 ${item.accent}`}
      >
        {item.icon}
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-xs font-semibold text-slate-900 group-hover:text-blue-700 truncate">
          {item.title}
        </div>
        <div className="text-[10px] text-slate-500 truncate">
          {item.subtitle}
        </div>
      </div>
    </button>
  );

  return (
    <aside className="w-[244px] shrink-0 bg-white border-r border-slate-200 flex flex-col overflow-hidden">
      {/* Scrollable Module Library */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 border-b border-slate-200">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-slate-900">基础流转模块</h2>
            <span className="text-[10px] text-slate-400">点击或拖拽</span>
          </div>
          <div className="space-y-1.5">{CORE_ITEMS.map(renderItem)}</div>
        </div>

        <div className="space-y-1.5 pt-2 border-t border-slate-100">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-slate-900">打包与队列控制</h2>
            <span className="text-[10px] text-slate-400">扩展模块</span>
          </div>
          <div className="space-y-1.5">{QUEUE_BATCH_ITEMS.map(renderItem)}</div>
        </div>

        <div className="space-y-1.5 pt-2 border-t border-slate-100">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-slate-900">变量与自定义函数</h2>
            <span className="text-[10px] text-slate-400">指标/逻辑</span>
          </div>
          <div className="space-y-1.5">{LOGIC_ITEMS.map(renderItem)}</div>
        </div>

        {customTemplates.length > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-slate-900">我的自定义模块</h2>
              <span className="text-[10px] font-mono text-slate-400">
                {customTemplates.length}
              </span>
            </div>
            <div className="space-y-1.5">
              {customTemplates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="flex items-center gap-1 rounded-md border border-fuchsia-200/80 bg-fuchsia-50/30 hover:border-fuchsia-400 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onAddCustomTemplate?.(tpl)}
                    className="flex-1 min-w-0 text-left px-2 py-1.5 cursor-pointer"
                  >
                    <div className="text-[11px] font-semibold text-slate-900 truncate">
                      {tpl.name}
                    </div>
                    <div className="text-[10px] text-slate-500 truncate">
                      {tpl.config.statements.length} 条公式 · {tpl.config.description || '点击添加到画布'}
                    </div>
                  </button>
                  {onDeleteCustomTemplate && (
                    <button
                      type="button"
                      aria-label={`删除自定义模板 ${tpl.name}`}
                      onClick={() => onDeleteCustomTemplate(tpl.id)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Resource Pool Quick Monitor */}
      <div className="h-[170px] shrink-0 p-3 overflow-y-auto space-y-2.5 bg-slate-50/40">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold text-slate-900">资源池状态</h2>
          <button
            type="button"
            onClick={onOpenResourcesTab}
            className="text-[11px] font-medium text-blue-600 hover:text-blue-800 flex items-center gap-0.5 cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            <span>管理</span>
          </button>
        </div>

        {resources.length === 0 ? (
          <p className="text-xs text-slate-400">尚未配置共享资源。</p>
        ) : (
          <div className="space-y-2.5">
            {resources.map((res) => {
              const st = snapshot.resourceStats[res.id];
              const busy = st?.busy ?? 0;
              const util = st ? Math.min(100, st.utilization * 100) : 0;
              return (
                <div key={res.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-1">
                    <span className="font-medium text-slate-800 truncate">
                      {res.name}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-500 shrink-0">
                      {busy}/{res.capacity}
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-200/80 rounded-xs overflow-hidden">
                    <div
                      style={{
                        width: `${util}%`,
                        backgroundColor: res.color,
                      }}
                      className="h-full transition-all duration-150"
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-400">
                    <span>利用率 {util.toFixed(0)}%</span>
                    <span>占用 {st?.totalSeizes ?? 0} 次</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
