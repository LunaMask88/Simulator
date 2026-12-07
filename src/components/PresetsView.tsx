import { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Download,
  FilePlus2,
  FolderOpen,
  Upload,
} from 'lucide-react';
import { DiscreteEventEngine } from '../sim/engine';
import { INDUSTRY_SHOWCASES } from '../sim/presets';
import type { IndustryShowcase, SimModel, SimSnapshot } from '../sim/types';

interface PresetsViewProps {
  currentModel: SimModel;
  onLoadModel: (model: SimModel) => void;
}

interface ComparisonResult {
  showcase: IndustryShowcase;
  base: SimSnapshot;
  opt: SimSnapshot;
}

const CATEGORIES = ['全部行业', '制造', '交通', '零售', '医疗', '金融', '客服'];

function formatDeltaPct(before: number, after: number, lowerIsBetter: boolean): {
  text: string;
  tone: string;
} {
  if (before === 0) {
    return { text: after === 0 ? '0.0%' : '+100%', tone: 'text-slate-500' };
  }
  const pct = ((after - before) / before) * 100;
  const improved = lowerIsBetter ? pct < -0.1 : pct > 0.1;
  const worse = lowerIsBetter ? pct > 0.1 : pct < -0.1;
  const sign = pct > 0 ? '+' : '';
  return {
    text: `${sign}${pct.toFixed(1)}%`,
    tone: improved
      ? 'text-emerald-700 font-semibold'
      : worse
      ? 'text-rose-700 font-semibold'
      : 'text-slate-500',
  };
}

export function PresetsView({ currentModel, onLoadModel }: PresetsViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importError, setImportError] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('全部行业');
  const [comparison, setComparison] = useState<ComparisonResult | null>(null);

  const filteredShowcases = useMemo(() => {
    if (selectedCategory === '全部行业') return INDUSTRY_SHOWCASES;
    return INDUSTRY_SHOWCASES.filter((s) =>
      s.category.startsWith(selectedCategory)
    );
  }, [selectedCategory]);

  const handleRunComparison = (showcase: IndustryShowcase) => {
    const base = new DiscreteEventEngine(showcase.baseline).runToEnd();
    const opt = new DiscreteEventEngine(showcase.optimized).runToEnd();
    setComparison({ showcase, base, opt });
  };

  const handleCreateBlank = () => {
    const blank: SimModel = {
      id: `custom-${Date.now()}`,
      name: '新建自定义仿真模型',
      description: '从零搭建的离散事件系统模型。',
      settings: {
        horizon: 480,
        seed: 1001,
        timeUnit: 'min',
        maxEvents: 50000,
      },
      resources: [
        {
          id: 'res-default',
          name: '通用工作站资源',
          capacity: 1,
          costPerHour: 100,
          color: '#2563EB',
        },
      ],
      nodes: [
        {
          id: 'b-in',
          type: 'input',
          name: '实体到达',
          x: 80,
          y: 160,
          config: {
            entityType: '实体A',
            entityColor: '#2563EB',
            arrivalDist: { type: 'exponential', mean: 5 },
            batchSize: 1,
            maxArrivals: null,
            firstCreation: 0,
            initialAttributes: [
              { id: 'ba1', key: 'priority', valueType: 'number', value: 1 },
            ],
          },
        },
        {
          id: 'b-proc',
          type: 'process',
          name: '工位处理',
          x: 380,
          y: 160,
          config: {
            action: 'seize-delay-release',
            resources: [{ resourceId: 'res-default', quantity: 1 }],
            queueDiscipline: 'fifo',
            priorityAttribute: 'priority',
            delaySource: 'distribution',
            delayDist: { type: 'triangular', min: 2, mode: 4, max: 6 },
            delayAttribute: '',
          },
        },
        {
          id: 'b-out',
          type: 'output',
          name: '系统离开',
          x: 680,
          y: 160,
          config: { recordStats: true },
        },
      ],
      edges: [
        { id: 'be1', sourceId: 'b-in', sourcePort: 'out', targetId: 'b-proc' },
        { id: 'be2', sourceId: 'b-proc', sourcePort: 'out', targetId: 'b-out' },
      ],
    };
    onLoadModel(blank);
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(currentModel, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentModel.id}.flowsim.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as SimModel;
        if (
          !parsed ||
          !Array.isArray(parsed.nodes) ||
          !Array.isArray(parsed.edges) ||
          !Array.isArray(parsed.resources)
        ) {
          setImportError('JSON 文件缺少必要的 nodes、edges 或 resources 字段。');
          return;
        }
        setImportError('');
        onLoadModel(parsed);
      } catch {
        setImportError('无法解析 JSON 文件，请确认文件格式有效。');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">
              行业仿真主题库与优化 Showcase
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              覆盖工厂、公交、便利店、医院、银行与呼叫中心 6 大实体系统案例，支持一键运行「现状 vs 优化方案」同种子仿真对比。
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCreateBlank}
              className="h-9 px-3.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>新建空白模型</span>
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="h-9 px-3.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>导出 JSON</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-9 px-3.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>导入 JSON</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportFile}
              className="hidden"
            />
          </div>
        </div>

        {importError && (
          <div
            role="alert"
            className="p-3 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-700"
          >
            {importError}
          </div>
        )}

        {/* Active A/B Optimization Showcase Comparison Panel */}
        {comparison && (
          <section
            aria-label="仿真优化方案对比报告"
            className="bg-white border border-blue-200 rounded-lg p-5 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-3.5">
              <div className="space-y-1">
                <div className="text-xs font-mono text-blue-700">
                  {comparison.showcase.category} · 同随机数种子对比 (Seed{' '}
                  {comparison.showcase.baseline.settings.seed},{' '}
                  {comparison.showcase.baseline.settings.horizon}{' '}
                  {comparison.showcase.baseline.settings.timeUnit})
                </div>
                <h2 className="text-base font-semibold text-slate-900">
                  优化对比：{comparison.showcase.title}
                </h2>
                <p className="text-xs text-slate-600">
                  <strong>优化措施：</strong>
                  {comparison.showcase.optimizationTitle} —{' '}
                  {comparison.showcase.optimizationSummary}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    onLoadModel(structuredClone(comparison.showcase.baseline))
                  }
                  className="h-8 px-3 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap"
                >
                  打开基准模型
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onLoadModel(structuredClone(comparison.showcase.optimized))
                  }
                  className="h-8 px-3.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>应用优化模型到画布</span>
                </button>
              </div>
            </div>

            {/* 4 Key Optimization Delta Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              {(() => {
                const u = comparison.showcase.baseline.settings.timeUnit;
                const waitDelta = formatDeltaPct(
                  comparison.base.avgWaitTime,
                  comparison.opt.avgWaitTime,
                  true
                );
                const cycleDelta = formatDeltaPct(
                  comparison.base.avgCycleTime,
                  comparison.opt.avgCycleTime,
                  true
                );
                const tpDelta = formatDeltaPct(
                  comparison.base.disposedCount,
                  comparison.opt.disposedCount,
                  false
                );
                const qDelta = formatDeltaPct(
                  comparison.base.maxSystemQueue,
                  comparison.opt.maxSystemQueue,
                  true
                );

                return (
                  <>
                    <div className="p-3.5 rounded-md bg-slate-50 border border-slate-200/80 space-y-1">
                      <div className="text-[11px] text-slate-500">
                        平均排队等待 ({u})
                      </div>
                      <div className="flex items-center gap-2 font-mono tabular-nums text-sm">
                        <span className="text-slate-500">
                          {comparison.base.avgWaitTime.toFixed(2)}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                        <span className="font-semibold text-slate-900 text-base">
                          {comparison.opt.avgWaitTime.toFixed(2)}
                        </span>
                      </div>
                      <div className={`text-xs font-mono tabular-nums ${waitDelta.tone}`}>
                        变化 {waitDelta.text}
                      </div>
                    </div>

                    <div className="p-3.5 rounded-md bg-slate-50 border border-slate-200/80 space-y-1">
                      <div className="text-[11px] text-slate-500">
                        平均驻留周期 ({u})
                      </div>
                      <div className="flex items-center gap-2 font-mono tabular-nums text-sm">
                        <span className="text-slate-500">
                          {comparison.base.avgCycleTime.toFixed(2)}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                        <span className="font-semibold text-slate-900 text-base">
                          {comparison.opt.avgCycleTime.toFixed(2)}
                        </span>
                      </div>
                      <div className={`text-xs font-mono tabular-nums ${cycleDelta.tone}`}>
                        变化 {cycleDelta.text}
                      </div>
                    </div>

                    <div className="p-3.5 rounded-md bg-slate-50 border border-slate-200/80 space-y-1">
                      <div className="text-[11px] text-slate-500">
                        系统完工吞吐 (件/人)
                      </div>
                      <div className="flex items-center gap-2 font-mono tabular-nums text-sm">
                        <span className="text-slate-500">
                          {comparison.base.disposedCount}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                        <span className="font-semibold text-slate-900 text-base">
                          {comparison.opt.disposedCount}
                        </span>
                      </div>
                      <div className={`text-xs font-mono tabular-nums ${tpDelta.tone}`}>
                        变化 {tpDelta.text}
                      </div>
                    </div>

                    <div className="p-3.5 rounded-md bg-slate-50 border border-slate-200/80 space-y-1">
                      <div className="text-[11px] text-slate-500">
                        系统峰值排队长度
                      </div>
                      <div className="flex items-center gap-2 font-mono tabular-nums text-sm">
                        <span className="text-slate-500">
                          {comparison.base.maxSystemQueue}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                        <span className="font-semibold text-slate-900 text-base">
                          {comparison.opt.maxSystemQueue}
                        </span>
                      </div>
                      <div className={`text-xs font-mono tabular-nums ${qDelta.tone}`}>
                        变化 {qDelta.text}
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>
          </section>
        )}

        {/* Industry Filter Bar (Interactive Buttons) */}
        <div className="flex items-center gap-1.5 flex-wrap" role="tablist" aria-label="按行业筛选主题库">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={selectedCategory === cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                selectedCategory === cat
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* 6 Industry Showcase Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredShowcases.map((showcase) => {
            const isActive =
              currentModel.id === showcase.baseline.id ||
              currentModel.id === showcase.optimized.id;
            const isCompared = comparison?.showcase.id === showcase.id;

            return (
              <article
                key={showcase.id}
                data-showcase-id={showcase.id}
                className={`bg-white rounded-lg border p-5 flex flex-col justify-between gap-4 transition-colors ${
                  isCompared
                    ? 'border-blue-600 ring-1 ring-blue-500/20'
                    : isActive
                    ? 'border-slate-400'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="font-medium text-blue-700">
                      {showcase.category}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-400">
                      {showcase.baseline.nodes.length} 模块 ·{' '}
                      {showcase.baseline.resources.length} 资源
                    </span>
                  </div>

                  <h2 className="text-base font-semibold text-slate-900 leading-snug">
                    {showcase.title}
                  </h2>

                  <p className="text-xs text-slate-600 leading-relaxed">
                    {showcase.summary}
                  </p>

                  {/* Clean Unboxed Module Feature Line */}
                  <div className="pt-1 text-[11px] font-mono text-slate-500">
                    {showcase.highlights.join(' · ')}
                  </div>

                  {/* Optimization Proposal Preview */}
                  <div className="pt-2.5 border-t border-slate-100 text-[11px] text-slate-600">
                    <span className="font-semibold text-emerald-700">优化方案：</span>
                    <span>{showcase.optimizationTitle}</span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      onLoadModel(structuredClone(showcase.baseline))
                    }
                    className="h-9 px-3 bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 text-xs font-medium rounded-md flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>加载画布</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRunComparison(showcase)}
                    className="h-9 px-3 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-md flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <BarChart3 className="w-3.5 h-3.5" />
                    <span>优化对比</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
}
