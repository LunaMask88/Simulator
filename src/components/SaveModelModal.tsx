import { useEffect, useState } from 'react';
import { BookmarkPlus, Check, Loader2, Sparkles, Wrench, X } from 'lucide-react';
import type { SavedModelRecord, SavedModelSource, SimModel } from '../sim/types';

interface SaveModelModalProps {
  isOpen: boolean;
  model: SimModel;
  defaultSource: SavedModelSource;
  activeSavedRecord: SavedModelRecord | null;
  isCloudSignedIn: boolean;
  onClose: () => void;
  onConfirmSave: (opts: {
    name: string;
    description: string;
    source: SavedModelSource;
    overwriteId?: string;
  }) => Promise<void>;
}

export function SaveModelModal({
  isOpen,
  model,
  defaultSource,
  activeSavedRecord,
  isCloudSignedIn,
  onClose,
  onConfirmSave,
}: SaveModelModalProps) {
  const [name, setName] = useState(model.name);
  const [description, setDescription] = useState(model.description);
  const [source, setSource] = useState<SavedModelSource>(defaultSource);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setName(model.name || '未命名仿真模型');
    setDescription(model.description || '');
    setSource(activeSavedRecord?.source ?? defaultSource);
    setError('');
    setIsSaving(false);
  }, [isOpen, model.name, model.description, defaultSource, activeSavedRecord]);

  if (!isOpen) return null;

  const trimmedName = name.trim();
  const canSubmit = trimmedName.length >= 1 && !isSaving;

  const handleSave = async (overwriteId?: string) => {
    if (!trimmedName) {
      setError('请输入模型名称。');
      return;
    }
    setIsSaving(true);
    setError('');
    try {
      await onConfirmSave({
        name: trimmedName.slice(0, 120),
        description: description.trim().slice(0, 600),
        source,
        overwriteId,
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : '保存失败，请稍后重试。'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="save-model-dialog-title"
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2
            id="save-model-dialog-title"
            className="text-sm font-semibold text-slate-900 flex items-center gap-2"
          >
            <BookmarkPlus className="w-4 h-4 text-blue-600" />
            <span>保存模型到「主题案例」</span>
          </h2>
          <button
            type="button"
            aria-label="关闭保存弹窗"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="save-model-name-input"
              className="block text-xs font-medium text-slate-700"
            >
              模型名称
            </label>
            <input
              id="save-model-name-input"
              type="text"
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：产线节拍优化方案 v2"
              className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="save-model-desc-input"
              className="block text-xs font-medium text-slate-700"
            >
              模型备注 / 说明（可选）
            </label>
            <textarea
              id="save-model-desc-input"
              rows={3}
              maxLength={600}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="记录建模假设、瓶颈改进要点或适用业务场景..."
              className="w-full p-2.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-500 resize-none"
            />
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-700">
              创建来源标记
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSource('manual')}
                className={`h-8 px-3 text-xs font-medium rounded-md border flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  source === 'manual'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Wrench className="w-3.5 h-3.5" />
                <span>手动建模</span>
              </button>
              <button
                type="button"
                onClick={() => setSource('ai')}
                className={`h-8 px-3 text-xs font-medium rounded-md border flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  source === 'ai'
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>AI 生成</span>
              </button>
            </div>
          </div>

          <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded text-[11px] text-slate-600 flex items-center justify-between">
            <span className="font-mono tabular-nums">
              {model.nodes.length} 模块 · {model.edges.length} 连线 ·{' '}
              {model.resources.length} 资源
            </span>
            <span>{isCloudSignedIn ? '本地 + 云端同步' : '保存至本地模型库'}</span>
          </div>

          {error && (
            <div
              role="alert"
              className="p-2.5 bg-rose-50 border border-rose-200 rounded text-xs text-rose-700"
            >
              {error}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-medium rounded-md cursor-pointer"
          >
            取消
          </button>
          {activeSavedRecord ? (
            <>
              <button
                type="button"
                disabled={!canSubmit}
                onClick={() => void handleSave(undefined)}
                className="h-8 px-3 bg-white hover:bg-slate-100 disabled:opacity-50 border border-slate-300 text-slate-800 text-xs font-medium rounded-md cursor-pointer"
              >
                另存为新模型
              </button>
              <button
                type="button"
                disabled={!canSubmit}
                onClick={() => void handleSave(activeSavedRecord.id)}
                className="h-8 px-3.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium rounded-md flex items-center gap-1.5 cursor-pointer"
              >
                {isSaving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                <span>覆盖更新原模型</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={!canSubmit}
              onClick={() => void handleSave(undefined)}
              className="h-8 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium rounded-md flex items-center gap-1.5 cursor-pointer"
            >
              {isSaving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <BookmarkPlus className="w-3.5 h-3.5" />
              )}
              <span>保存到主题案例</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
