import { useRef, useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { summarizeDataFileForAI } from '../sim/dataImport';
import type {
  ModelValidationIssue,
  SavedModelSource,
  SimModel,
} from '../sim/types';

interface AIModelBuilderViewProps {
  currentModelName: string;
  onLoadModel: (model: SimModel, source?: SavedModelSource) => void;
  onSaveModelToLibrary: (
    model: SimModel,
    source: SavedModelSource
  ) => Promise<void> | void;
  onOpenPresetsTab: () => void;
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

interface ImportedFileState {
  fileName: string;
  kind: 'flowsim-json' | 'tabular-data' | 'text-spec';
  summary: string;
  previewLineCount: number;
  columnNames: string[];
  directModel: SimModel | null;
}

interface GeneratedPreview {
  model: SimModel;
  issues: ModelValidationIssue[];
}

export function AIModelBuilderView({
  currentModelName,
  onLoadModel,
  onSaveModelToLibrary,
  onOpenPresetsTab,
}: AIModelBuilderViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [prompt, setPrompt] = useState('');
  const [importedFile, setImportedFile] = useState<ImportedFileState | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isSavingToLib, setIsSavingToLib] = useState(false);
  const [savedModelId, setSavedModelId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<GeneratedPreview | null>(null);

  const handleReadFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      if (!content.trim()) {
        setError(`文件「${file.name}」内容为空，请选择包含业务说明或数据的文件。`);
        return;
      }
      const res = summarizeDataFileForAI(file.name, content);
      setImportedFile({
        fileName: file.name,
        kind: res.kind,
        summary: res.summary,
        previewLineCount: res.previewLineCount,
        columnNames: res.columnNames,
        directModel: res.directModel,
      });
      setError(null);
    };
    reader.readAsText(file);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleReadFile(file);
    e.target.value = '';
  };

  const canGenerate =
    prompt.trim().length >= 4 || (importedFile !== null && importedFile.summary.length >= 4);

  const handleGenerate = async () => {
    const trimmed = prompt.trim();
    if (!canGenerate) {
      setError('请至少输入 4 个字的流程描述，或导入业务需求/数据文件。');
      return;
    }

    setIsLoading(true);
    setError(null);
    setPreview(null);
    setSavedModelId(null);

    try {
      const resp = await fetch('/api/generate-model', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: trimmed,
          fileContext: importedFile
            ? {
                fileName: importedFile.fileName,
                fileType: importedFile.kind,
                summary: importedFile.summary,
              }
            : undefined,
        }),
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

  const handleSaveGeneratedModel = async () => {
    if (!preview || isSavingToLib) return;
    setIsSavingToLib(true);
    try {
      await onSaveModelToLibrary(structuredClone(preview.model), 'ai');
      setSavedModelId(preview.model.id);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : '保存到主题案例失败，请稍后重试。'
      );
    } finally {
      setIsSavingToLib(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-6">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h1 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-blue-600" />
              <span>AI 生成模型</span>
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              支持通过自然语言描述或导入业务文档 / CSV 实测数据表，一键生成可运行、可调优的基础画布模型（当前模型：{currentModelName}）。
            </p>
          </div>
          <button
            type="button"
            onClick={handleGenerate}
            disabled={isLoading || !canGenerate}
            className="h-9 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            {isLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Wand2 className="w-4 h-4" />
            )}
            <span>{preview ? '重新生成模板' : '生成画布模板'}</span>
          </button>
        </div>

        {/* Workspace 2-Column Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Prompt & File Import */}
          <div className="lg:col-span-7 space-y-4">
            {/* Text Prompt Card */}
            <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="ai-prompt-textarea"
                  className="text-xs font-semibold text-slate-800"
                >
                  1. 文本需求描述
                </label>
                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                  {prompt.length} 字
                </span>
              </div>
              <textarea
                id="ai-prompt-textarea"
                rows={5}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="描述您的实体到达规律、工位与资源数量、分流条件、组批打包或营收成本指标。例如：构建医院急诊科8小时仿真，患者每4分钟到达，分诊台1名护士，30%重急诊走抢救通道，其余走普通诊室，记录总诊费与超时罚金..."
                className="w-full p-3 text-xs leading-relaxed bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:border-blue-500 resize-y"
              />

              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-slate-500">
                  快速场景示例（点击填入）：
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
                      className="px-2.5 py-2 text-left text-[11px] font-medium text-slate-700 bg-slate-50 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 rounded-md transition-colors cursor-pointer truncate"
                    >
                      {ex.title}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* File Import Card */}
            <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-xs font-semibold text-slate-800">
                    2. 导入参考文件（可选）
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    支持流程说明文档 (.txt/.md)、真实运行日志与观测数据 (.csv/.tsv) 或已有 FlowSim 模型 (.json)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-8 px-3 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>选择文件</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.md,.csv,.tsv,.json"
                  onChange={handleFileChange}
                  className="hidden"
                  aria-label="导入业务需求或实测数据文件"
                />
              </div>

              {!importedFile ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) handleReadFile(file);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className={`border border-dashed rounded-md p-5 text-center cursor-pointer transition-colors ${
                    isDragging
                      ? 'border-blue-500 bg-blue-50/70'
                      : 'border-slate-300 bg-slate-50/60 hover:bg-slate-100/70'
                  }`}
                >
                  <p className="text-xs text-slate-600 font-medium">
                    将 .txt / .md / .csv / .tsv / .json 文件拖拽至此处，或点击浏览导入
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    导入 CSV 时将自动统计各列均值、极值、标准差并检测时间戳，供 AI 建模参考
                  </p>
                </div>
              ) : (
                <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/80 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {importedFile.kind === 'tabular-data' ? (
                        <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                      )}
                      <span className="text-xs font-mono font-semibold text-slate-900 truncate">
                        {importedFile.fileName}
                      </span>
                      <span className="text-[11px] text-slate-500 shrink-0">
                        ({importedFile.previewLineCount} 行/项)
                      </span>
                    </div>
                    <button
                      type="button"
                      aria-label="移除导入文件"
                      onClick={() => setImportedFile(null)}
                      className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {importedFile.columnNames.length > 0 && (
                    <div className="text-[11px] text-slate-600">
                      检测数值列：
                      <span className="font-mono text-slate-800">
                        {importedFile.columnNames.join(', ')}
                      </span>
                    </div>
                  )}

                  <pre className="p-2.5 bg-white border border-slate-200 rounded text-[11px] font-mono text-slate-700 whitespace-pre-wrap max-h-40 overflow-y-auto leading-relaxed">
                    {importedFile.summary}
                  </pre>

                  {importedFile.directModel && (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-emerald-700">
                        检测到标准 FlowSim 模型结构，可直接载入画布或结合上方文本让 AI 改写。
                      </span>
                      <button
                        type="button"
                        onClick={() => onLoadModel(importedFile.directModel!)}
                        className="h-7 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-medium rounded cursor-pointer whitespace-nowrap shrink-0"
                      >
                        直接载入此 JSON 模型
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>

          {/* Right: Generation Status & Model Preview */}
          <div className="lg:col-span-5 space-y-4">
            <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <h2 className="text-xs font-semibold text-slate-800">
                生成结果预览
              </h2>

              {error && (
                <div
                  role="alert"
                  className="p-3 bg-rose-50 border border-rose-200 rounded-md flex items-start gap-2 text-xs text-rose-700"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {isLoading && (
                <div className="p-8 bg-slate-50 border border-slate-200 rounded-md flex flex-col items-center justify-center gap-2.5 text-xs text-slate-600 text-center">
                  <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
                  <span>正在解析需求并生成节点拓扑、资源池、变量公式与自动布局...</span>
                </div>
              )}

              {!isLoading && !preview && !error && (
                <div className="p-6 bg-slate-50 border border-slate-200 rounded-md space-y-2 text-xs text-slate-500 leading-relaxed">
                  <p className="font-medium text-slate-700">
                    生成流程说明
                  </p>
                  <ul className="list-disc pl-4 space-y-1 text-[11px]">
                    <li>在左侧输入自然语言流程需求，或上传工艺文档 / CSV 实测耗时数据。</li>
                    <li>点击右上角「生成画布模板」，系统将自动创建可达、可运行且结构合理的基准模型。</li>
                    <li>载入画布后，可在任意模块中进一步替换为自定义公式或导入真实观测分布，并在「仿真优化」中寻优。</li>
                  </ul>
                </div>
              )}

              {preview && !isLoading && (
                <div className="space-y-4">
                  <div className="p-3.5 bg-emerald-50/60 border border-emerald-200 rounded-md space-y-2">
                    <div className="flex items-center gap-1.5 text-emerald-700 text-xs font-semibold">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>画布模板已就绪</span>
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      {preview.model.name}
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {preview.model.description}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded">
                      <div className="text-[10px] text-slate-400">拓扑规模</div>
                      <div className="font-mono font-semibold text-slate-800 mt-0.5 tabular-nums">
                        {preview.model.nodes.length} 模块 · {preview.model.edges.length} 连线
                      </div>
                    </div>
                    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded">
                      <div className="text-[10px] text-slate-400">仿真时长</div>
                      <div className="font-mono font-semibold text-slate-800 mt-0.5 tabular-nums">
                        {preview.model.settings.horizon} {preview.model.settings.timeUnit}
                      </div>
                    </div>
                  </div>

                  <div className="p-3 bg-slate-50 border border-slate-200 rounded space-y-1.5 text-xs">
                    <div className="text-[11px] font-medium text-slate-600">
                      包含模块列表
                    </div>
                    <div className="space-y-1 max-h-40 overflow-y-auto">
                      {preview.model.nodes.map((n) => (
                        <div
                          key={n.id}
                          className="flex items-center justify-between text-[11px] font-mono text-slate-700 py-0.5 border-b border-slate-200/60 last:border-b-0"
                        >
                          <span className="truncate">{n.name}</span>
                          <span className="text-slate-400 uppercase shrink-0 ml-2">
                            {n.type}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded">
                      <div className="text-[10px] text-slate-400">资源配置</div>
                      <div className="font-mono text-[11px] text-slate-800 mt-0.5 break-words">
                        {preview.model.resources.length > 0
                          ? preview.model.resources
                              .map((r) => `${r.name}(${r.capacity})`)
                              .join('、')
                          : '无受限资源'}
                      </div>
                    </div>
                    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded">
                      <div className="text-[10px] text-slate-400">全局变量</div>
                      <div className="font-mono text-[11px] text-slate-800 mt-0.5 break-words">
                        {(preview.model.variables?.length ?? 0) > 0
                          ? preview.model.variables!.map((v) => v.name).join(', ')
                          : '无'}
                      </div>
                    </div>
                  </div>

                  {preview.issues.length > 0 && (
                    <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                      提示：{preview.issues.map((i) => i.message).join('；')}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => void handleSaveGeneratedModel()}
                      disabled={isSavingToLib}
                      className="h-9 px-3 bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 text-xs font-medium rounded-md flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      {isSavingToLib ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <BookmarkPlus className="w-3.5 h-3.5 text-blue-600" />
                      )}
                      <span>
                        {savedModelId === preview.model.id
                          ? '已保存至主题案例'
                          : '保存到主题案例'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onLoadModel(preview.model, 'ai')}
                      className="h-9 px-4 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-md flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>载入画布并开始仿真</span>
                    </button>
                  </div>

                  {savedModelId === preview.model.id && (
                    <div className="flex items-center justify-between gap-2 px-3 py-2 bg-emerald-50 border border-emerald-200 rounded text-[11px] text-emerald-800">
                      <span>已存入「主题案例 → 我保存的模型」，下次可直接打开。</span>
                      <button
                        type="button"
                        onClick={onOpenPresetsTab}
                        className="font-semibold text-emerald-700 hover:underline flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <FolderOpen className="w-3 h-3" />
                        <span>查看模型库</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
