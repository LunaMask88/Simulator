import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Send,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import type { ModelValidationIssue, SimModel } from '../sim/types';

export interface CanvasChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  changeSummary?: string[];
  appliedModel?: boolean;
  issueCount?: number;
}

interface CanvasAIChatDrawerProps {
  isOpen: boolean;
  currentModel: SimModel;
  onClose: () => void;
  onApplyModifiedModel: (nextModel: SimModel, prevSnapshot: SimModel) => void;
}

const QUICK_PROMPTS = [
  '把仿真时长改成 7 day，并按天调优到达节奏',
  '在出口前添加自定义函数核算单件利润 totalRevenue',
  '增加一个质检分流节点，10% 返工回到上一处理工位',
  '诊断当前模型瓶颈和公式报错原因',
];

export function CanvasAIChatDrawer({
  isOpen,
  currentModel,
  onClose,
  onApplyModifiedModel,
}: CanvasAIChatDrawerProps) {
  const [messages, setMessages] = useState<CanvasChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: '我是画布建模 AI 助手。你可以让我直接修改当前流程图（例如增删节点、调整分布与资源、切换仿真时长为 day、补充全局变量或排查报错）。',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [undoModel, setUndoModel] = useState<SimModel | null>(null);

  const listRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, loading]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  if (!isOpen) return null;

  const sendMessage = async (textOverride?: string) => {
    const prompt = (textOverride ?? input).trim();
    if (!prompt || loading) return;

    const userMsg: CanvasChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: prompt,
    };
    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    if (!textOverride) setInput('');
    setError('');
    setLoading(true);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const prevModelSnapshot = structuredClone(currentModel);
      const res = await fetch('/api/chat-modify-model', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          history: nextMessages.slice(-6).map((m) => ({
            role: m.role,
            text: m.text,
          })),
          currentModel,
        }),
        signal: controller.signal,
      });

      const data = (await res.json()) as {
        reply?: string;
        shouldModify?: boolean;
        changeSummary?: string[];
        model?: SimModel;
        issues?: ModelValidationIssue[];
        error?: string;
      };

      if (!res.ok) {
        setError(data.error || 'AI 请求失败，请稍后重试。');
        return;
      }

      if (data.shouldModify && data.model) {
        setUndoModel(prevModelSnapshot);
        onApplyModifiedModel(data.model, prevModelSnapshot);
      }

      const errorIssues = (data.issues ?? []).filter((i) => i.severity === 'error');
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: data.reply || '已完成处理。',
          changeSummary: data.changeSummary,
          appliedModel: Boolean(data.shouldModify && data.model),
          issueCount: errorIssues.length,
        },
      ]);
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      setError('无法连接 AI 对话服务，请检查网络或服务状态。');
    } finally {
      setLoading(false);
    }
  };

  const handleUndo = () => {
    if (!undoModel) return;
    const restored = structuredClone(undoModel);
    onApplyModifiedModel(restored, currentModel);
    setUndoModel(null);
    setMessages((prev) => [
      ...prev,
      {
        id: `undo-${Date.now()}`,
        role: 'assistant',
        text: '已撤销上一次 AI 修改，画布恢复到修改前版本。',
      },
    ]);
  };

  return (
    <aside
      aria-label="画布 AI 对话修改助手"
      className="w-[348px] shrink-0 bg-white border-l border-slate-200 flex flex-col overflow-hidden z-30 shadow-lg"
    >
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-slate-200 bg-slate-50/80 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded-md bg-blue-600 text-white flex items-center justify-center shrink-0">
            <Sparkles className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs font-semibold text-slate-900 truncate">
              AI 对话改模助手
            </h2>
            <p className="text-[10px] text-slate-500 truncate">
              当前：{currentModel.name}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {undoModel && (
            <button
              type="button"
              onClick={handleUndo}
              title="撤销上一次 AI 修改"
              className="h-7 px-2 text-[11px] font-medium text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>撤销</span>
            </button>
          )}
          <button
            type="button"
            aria-label="关闭 AI 对话助手"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Messages */}
      <div ref={listRef} className="flex-1 overflow-y-auto p-3 space-y-3 bg-slate-50/40">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex gap-2 ${msg.role === 'user' ? 'flex-row-reverse' : 'flex-row'}`}
          >
            <div
              className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 mt-0.5 ${
                msg.role === 'user'
                  ? 'bg-slate-800 text-white'
                  : 'bg-blue-50 text-blue-700 border border-blue-200'
              }`}
            >
              {msg.role === 'user' ? (
                <User className="w-3.5 h-3.5" />
              ) : (
                <Bot className="w-3.5 h-3.5" />
              )}
            </div>
            <div
              className={`max-w-[262px] rounded-lg px-3 py-2 text-xs leading-relaxed space-y-1.5 ${
                msg.role === 'user'
                  ? 'bg-blue-600 text-white'
                  : 'bg-white border border-slate-200 text-slate-800 shadow-2xs'
              }`}
            >
              <p className="whitespace-pre-wrap">{msg.text}</p>
              {msg.changeSummary && msg.changeSummary.length > 0 && (
                <ul className="pt-1 border-t border-slate-100 space-y-0.5 text-[11px] text-slate-600">
                  {msg.changeSummary.map((item, idx) => (
                    <li key={idx}>• {item}</li>
                  ))}
                </ul>
              )}
              {msg.appliedModel && (
                <div className="pt-1 flex items-center gap-1.5 text-[11px]">
                  {msg.issueCount && msg.issueCount > 0 ? (
                    <span className="text-amber-700 flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" />
                      已应用到画布（{msg.issueCount} 项待校验）
                    </span>
                  ) : (
                    <span className="text-emerald-700 flex items-center gap-1 font-medium">
                      <CheckCircle2 className="w-3 h-3" />
                      已直接更新到画布
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        ))}

        {loading && (
          <div className="flex items-center gap-2 text-xs text-slate-500 px-1">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
            <span>AI 正在分析模型并生成修改...</span>
          </div>
        )}
      </div>

      {/* Quick Prompts */}
      <div className="px-3 py-2 border-t border-slate-100 bg-white flex flex-wrap gap-1.5">
        {QUICK_PROMPTS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading}
            onClick={() => sendMessage(q)}
            className="text-[11px] px-2 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 text-slate-700 transition-colors cursor-pointer disabled:opacity-50 text-left"
          >
            {q}
          </button>
        ))}
      </div>

      {error && (
        <div className="px-3 py-1.5 bg-rose-50 border-t border-rose-200 text-[11px] text-rose-700">
          {error}
        </div>
      )}

      {/* Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage();
        }}
        className="p-2.5 border-t border-slate-200 bg-white flex items-end gap-2"
      >
        <textarea
          rows={2}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void sendMessage();
            }
          }}
          placeholder="输入修改指令，如：把工位处理改为 2 人、增加返工分支..."
          className="flex-1 resize-none rounded-md border border-slate-200 px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          aria-label="发送 AI 修改指令"
          className="h-8 px-3 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium flex items-center gap-1 cursor-pointer shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
          <span>发送</span>
        </button>
      </form>
    </aside>
  );
}
