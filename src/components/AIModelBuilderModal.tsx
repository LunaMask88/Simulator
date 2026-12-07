import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import type { ModelValidationIssue, SimModel } from '../sim/types';

interface AIModelBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoadModel: (model: SimModel) => void;
}

const PROMPT_EXAMPLES: Array<{ title: string; prompt: string }> = [
  {
    title: '精品咖啡店早高峰',
    prompt:
      '设计一个社区精品咖啡店早高峰4小时(240分钟)仿真：顾客按指数分布平均每1.8分钟到达1位，先由1名收银员点单（均匀分布0.6~1.4分钟），随后35%点手冲咖啡进入手冲吧台（1名咖啡师，耗时3~5分钟），65%点意式拿铁进入意式机台（2名咖啡师，三角分布1.8/2.6/4.0分钟）。定义单杯营收32元、原料成本9元全局变量，在出餐前累加总营收与总原料成本。',
  },
  {
    title: '电商仓拣货打包发运',
    prompt:
      '建立跨境电商仓库8小时(480分钟)作业仿真：订单平均每2分钟到达，3名拣货员拣货（三角分布3/4.5/7分钟），随后每4个订单在 Batch 模块打包为1个集货周转箱，由2台安检封装机整箱扫描（常量耗时3分钟），经过 Disbatch 拆箱分拨后，由质检员抽检（1名，1.2分钟）出库，记录每单履约收益18元。',
  },
  {
    title: '新能源快充站高峰调度',
    prompt:
      '仿真一个城市新能源汽车快充站6小时(360分钟)运行：新能源车平均每3.5分钟进站，20%为VIP会员车（高优先级），先在 Hold 排队区按优先级候充，当4个直流快充桩有空闲时自动放行进入充电（正态分布均值18分钟、标准差4分钟），充电完成后按自定义函数记录单车电费收益42元及超时等待统计。',
  },
  {
    title: '体检中心多科室流转',
    prompt:
      '构建医院体检中心半天(240分钟)仿真：体检者每2.5分钟到达1位，先在2个前台登记（1.5分钟），之后进行采血检验（2名护士，2~4分钟），40%购买深度套餐的体检者分流至CT影像室（1台设备，5~8分钟），其余直接进入总检台（2名医生，3分钟）完成体检离开。',
  },
];

interface GeneratedPreview {
  model: SimModel;
  issues: ModelValidationIssue[];
}

export function AIModelBuilderModal({
  isOpen,
  onClose,
  onLoadModel,
}: AIModelBuilderModalProps) {
  const [prompt, setPrompt] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<GeneratedPreview | null>(null);

  if (!isOpen) return null;

  const handleGenerate = async () => {
    const trimmed = prompt.trim();
    if (trimmed.length < 4) {
      setError('请先输入至少 4 个字的业务流程描述，或点击下方示例快速填充。');
      return;
    }

    setIsLoading(true);
    setError(null);
    setPreview(null);

    try {
      const resp = await fetch('/api/generate-model', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: trimmed }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        model?: SimModel;
        issues?: ModelValidationIssue[];
        error?: string;
      };

      if (!resp.ok || !data.model) {
        setError(data.error || `请求失败 (${resp.status})，请稍后重试。`);
        return;
      }

      setPreview({
        model: data.model,
        issues: data.issues ?? [],
      });
    } catch {
      setError('无法连接生成服务，请确认服务正常运行后重试。');
    } finally {
      setIsLoading(false);
    }
  };

  const handleApply = () => {
    if (!preview) return;
    onLoadModel(preview.model);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-builder-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2
                id="ai-builder-title"
                className="text-sm font-semibold text-slate-900"
              >
                AI 自然语言生成仿真画布模板
              </h2>
              <p className="text-xs text-slate-500">
                描述您的业务场景、到达规律、资源工位与成本指标，自动生成可运行、可优化的基础仿真模型。
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭模型生成窗口"
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="ai-prompt-textarea"
              className="block text-xs font-medium text-slate-700"
            >
              描述您想仿真的实体系统需求
            </label>
            <textarea
              id="ai-prompt-textarea"
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="例如：做一个奶茶店高峰期仿真，顾客每1.5分钟来1个，1个收银台点单1分钟，2个制茶师做奶茶3-5分钟，25%的顾客购买大单需要打包，记录单杯收入22元与成本7元，仿真4小时..."
              className="w-full p-3 text-xs leading-relaxed bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-blue-500 resize-none"
            />
          </div>

          {/* Quick Prompt Examples */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-slate-500">
              快速示例（点击填入）：
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {PROMPT_EXAMPLES.map((ex) => (
                <button
                  key={ex.title}
                  type="button"
                  onClick={() => {
                    setPrompt(ex.prompt);
                    setError(null);
                  }}
                  className="px-2.5 py-2 text-left text-[11px] font-medium text-slate-700 bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 rounded-md transition-colors cursor-pointer truncate"
                >
                  {ex.title}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 bg-rose-50 border border-rose-200 rounded-lg flex items-start gap-2 text-xs text-rose-700"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {isLoading && (
            <div className="p-5 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-center gap-3 text-xs text-slate-600">
              <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
              <span>正在根据您的描述构建节点拓扑、资源池、全局变量与自动布局...</span>
            </div>
          )}

          {preview && !isLoading && (
            <div className="p-4 bg-emerald-50/50 border border-emerald-200 rounded-lg space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5 text-emerald-700 text-xs font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>画布模板已生成，可载入后直接仿真或进入「仿真优化」调优</span>
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900 pt-1">
                    {preview.model.name}
                  </h3>
                  <p className="text-xs text-slate-600">
                    {preview.model.description}
                  </p>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
                  {preview.model.settings.horizon} {preview.model.settings.timeUnit}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="p-2.5 bg-white border border-slate-200/80 rounded">
                  <div className="text-[10px] text-slate-400">拓扑规模</div>
                  <div className="font-mono font-semibold text-slate-800 mt-0.5">
                    {preview.model.nodes.length} 模块 · {preview.model.edges.length} 连线
                  </div>
                </div>
                <div className="p-2.5 bg-white border border-slate-200/80 rounded">
                  <div className="text-[10px] text-slate-400">资源配置</div>
                  <div className="font-mono font-semibold text-slate-800 mt-0.5 truncate">
                    {preview.model.resources.length > 0
                      ? preview.model.resources
                          .map((r) => `${r.name}(${r.capacity})`)
                          .join('、')
                      : '无受限资源'}
                  </div>
                </div>
                <div className="p-2.5 bg-white border border-slate-200/80 rounded">
                  <div className="text-[10px] text-slate-400">全局变量</div>
                  <div className="font-mono font-semibold text-slate-800 mt-0.5 truncate">
                    {(preview.model.variables?.length ?? 0) > 0
                      ? preview.model.variables!.map((v) => v.name).join(', ')
                      : '可后续自定义'}
                  </div>
                </div>
              </div>

              {preview.issues.length > 0 && (
                <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                  提示：{preview.issues.map((i) => i.message).join('；')}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-slate-500">
            生成后可任意增删节点、修改公式并在「仿真优化」中寻找最优配置
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleGenerate}
              disabled={isLoading || prompt.trim().length < 4}
              className="h-8 px-3.5 bg-white hover:bg-slate-100 disabled:opacity-50 border border-slate-300 text-slate-800 text-xs font-medium rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>{preview ? '重新生成' : '生成画布模板'}</span>
            </button>
            {preview && (
              <button
                type="button"
                onClick={handleApply}
                className="h-8 px-4 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>载入画布开始仿真</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
