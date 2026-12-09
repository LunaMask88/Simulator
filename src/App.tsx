import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  FastForward,
  FileCode2,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  StepForward,
} from 'lucide-react';
import { AIModelBuilderView } from './components/AIModelBuilderView';
import { AnalyticsView } from './components/AnalyticsView';
import { BottomTelemetryDrawer } from './components/BottomTelemetryDrawer';
import { CanvasAIChatDrawer } from './components/CanvasAIChatDrawer';
import { FlowCanvas } from './components/FlowCanvas';
import { ModulePalette } from './components/ModulePalette';
import { OptimizerView } from './components/OptimizerView';
import { ParameterReviewModal } from './components/ParameterReviewModal';
import { PresetsView } from './components/PresetsView';
import { PropertyInspector } from './components/PropertyInspector';
import { ResourceManagerView } from './components/ResourceManagerView';
import { SaveModelModal } from './components/SaveModelModal';
import { ScreenRecorderControl } from './components/ScreenRecorderControl';
import {
  auth,
  googleProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from './firebase';
import {
  deleteCloudSavedModel,
  renameCloudSavedModel,
  saveModelToCloud,
  subscribeUserSavedModels,
} from './services/savedModelsCloud';
import { DiscreteEventEngine, validateModel } from './sim/engine';
import { downloadModelHtml } from './sim/exportHtml';
import {
  buildDefaultOptimizationConfig,
  listAvailableVariables,
  type OptimizationConfig,
  type OptimizationResult,
} from './sim/optimizer';
import { clonePreset } from './sim/presets';
import {
  buildSavedModelRecord,
  loadLocalSavedModels,
  mergeSavedModels,
  removeSavedModelFromList,
  saveLocalSavedModels,
  upsertSavedModelInList,
} from './sim/savedModels';
import type {
  CustomModuleTemplate,
  EdgePort,
  GlobalVariableDef,
  LiveMetricSeries,
  NodeType,
  PinnedCanvasChart,
  ResourceDef,
  SavedModelRecord,
  SavedModelSource,
  SimModel,
  SimNode,
  SimSettings,
  SimSnapshot,
} from './sim/types';

type ActiveView =
  | 'canvas'
  | 'resources'
  | 'optimizer'
  | 'analytics'
  | 'presets'
  | 'ai-builder';

const STORAGE_KEY = 'flowsim_des_model_v2';
const CUSTOM_TEMPLATES_KEY = 'flowsim_custom_templates_v1';

function loadCustomTemplates(): CustomModuleTemplate[] {
  try {
    const raw = localStorage.getItem(CUSTOM_TEMPLATES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

function loadInitialModel(): SimModel {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SimModel;
      if (
        parsed &&
        Array.isArray(parsed.nodes) &&
        Array.isArray(parsed.edges) &&
        Array.isArray(parsed.resources) &&
        parsed.settings
      ) {
        return parsed;
      }
    }
  } catch {
    // Fallback to default preset
  }
  return clonePreset('smart-factory');
}

function createNodeFactory(
  type: NodeType,
  count: number,
  x: number,
  y: number,
  resources: ResourceDef[],
  existingNodes: SimNode[],
  variables: GlobalVariableDef[]
): SimNode {
  const id = `n-${type}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  switch (type) {
    case 'input':
      return {
        id,
        type: 'input',
        name: `实体输入 ${count}`,
        x,
        y,
        config: {
          entityType: `实体-${count}`,
          entityColor: '#059669',
          arrivalDist: { type: 'exponential', mean: 5 },
          batchSize: 1,
          maxArrivals: null,
          firstCreation: 0,
          initialAttributes: [
            { id: `ia-${Date.now()}`, key: 'priority', valueType: 'number', value: 1 },
          ],
        },
      };
    case 'process':
      return {
        id,
        type: 'process',
        name: `处理工位 ${count}`,
        x,
        y,
        config: {
          action: resources.length > 0 ? 'seize-delay-release' : 'delay',
          resources:
            resources.length > 0
              ? [{ resourceId: resources[0].id, quantity: 1 }]
              : [],
          queueDiscipline: 'fifo',
          priorityAttribute: 'priority',
          delaySource: 'distribution',
          delayDist: { type: 'triangular', min: 2, mode: 4, max: 6 },
          delayAttribute: '',
        },
      };
    case 'assign':
      return {
        id,
        type: 'assign',
        name: `属性赋值 ${count}`,
        x,
        y,
        config: {
          assignments: [
            {
              id: `ar-${Date.now()}`,
              target: 'attribute',
              key: 'priority',
              operator: 'set',
              valueType: 'number',
              value: 5,
            },
          ],
        },
      };
    case 'decide':
      return {
        id,
        type: 'decide',
        name: `分流决策 ${count}`,
        x,
        y,
        config: {
          mode: 'probability',
          probability: 50,
          attributeKey: 'priority',
          comparator: '>=',
          compareValue: 5,
        },
      };
    case 'batch':
      return {
        id,
        type: 'batch',
        name: `打包组批 ${count}`,
        x,
        y,
        config: {
          batchSize: 4,
          batchType: 'temporary',
          rule: 'any',
          matchAttribute: '',
          attributeRule: 'first',
          representativeType: '打包批次',
          representativeColor: '#0D9488',
        },
      };
    case 'disbatch':
      return {
        id,
        type: 'disbatch',
        name: `拆包分离 ${count}`,
        x,
        y,
        config: {
          mode: 'split-batch',
          duplicateCount: 1,
          inheritBatchAttributes: false,
        },
      };
    case 'hold':
      return {
        id,
        type: 'hold',
        name: `暂存队列 ${count}`,
        x,
        y,
        config: {
          mode: 'wait-for-pickup',
          queueDiscipline: 'fifo',
          priorityAttribute: 'priority',
          resourceId: resources[0]?.id ?? '',
          threshold: 1,
          interval: 10,
          releaseLimit: 0,
        },
      };
    case 'pickup': {
      const firstHold = existingNodes.find((n) => n.type === 'hold');
      return {
        id,
        type: 'pickup',
        name: `拾取装载 ${count}`,
        x,
        y,
        config: {
          targetHoldNodeId: firstHold?.id ?? '',
          maxQuantity: 10,
          pickupMode: 'batch-into-carrier',
          loadCountAttribute: 'loadCount',
          dwellTime: 1,
        },
      };
    }
    case 'variable': {
      const defaultVar =
        variables.find((v) => v.kind === 'accumulator')?.name ??
        variables[0]?.name ??
        'totalRevenue';
      return {
        id,
        type: 'variable',
        name: `变量指标 ${count}`,
        x,
        y,
        config: {
          rules: [
            {
              id: `vr-${Date.now()}`,
              variableName: defaultVar,
              operator: 'add',
              value: 50,
            },
          ],
        },
      };
    }
    case 'custom':
      return {
        id,
        type: 'custom',
        name: `自定义函数 ${count}`,
        x,
        y,
        config: {
          functionName: `customRule${count}`,
          description: '按实体周期与优先级计算自定义业务指标',
          statements: [
            {
              id: `cs-${Date.now()}`,
              targetType: 'attribute',
              targetKey: 'priority',
              expression: 'if(cycleTime > 15, attr.priority + 2, attr.priority)',
            },
          ],
          delayExpression: '',
        },
      };
    case 'output':
      return {
        id,
        type: 'output',
        name: `系统输出 ${count}`,
        x,
        y,
        config: { recordStats: true },
      };
  }
}

export default function App() {
  const [model, setModel] = useState<SimModel>(() => loadInitialModel());
  const [activeView, setActiveView] = useState<ActiveView>('canvas');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [aiChatOpen, setAiChatOpen] = useState(false);
  const [paramReviewOpen, setParamReviewOpen] = useState(false);
  const [focusEntityRecordsTrigger, setFocusEntityRecordsTrigger] = useState(0);

  const engineRef = useRef<DiscreteEventEngine>(new DiscreteEventEngine(model));
  const [snapshot, setSnapshot] = useState<SimSnapshot>(() =>
    engineRef.current.getSnapshot()
  );
  const modelRef = useRef<SimModel>(model);
  modelRef.current = model;
  const snapshotRef = useRef<SimSnapshot>(snapshot);
  snapshotRef.current = snapshot;
  const [isRunning, setIsRunning] = useState(false);
  const [speed, setSpeed] = useState(8); // simulation time-units per real second
  const speedRef = useRef(speed);
  speedRef.current = speed;

  const [optConfig, setOptConfig] = useState<OptimizationConfig>(() =>
    buildDefaultOptimizationConfig(model)
  );
  const [optResult, setOptResult] = useState<OptimizationResult | null>(null);
  const [customTemplates, setCustomTemplates] = useState<CustomModuleTemplate[]>(
    () => loadCustomTemplates()
  );

  // Saved models library (local + optional Firebase Firestore cloud sync)
  const [savedModels, setSavedModels] = useState<SavedModelRecord[]>(() =>
    loadLocalSavedModels()
  );
  const [activeSavedId, setActiveSavedId] = useState<string | null>(null);
  const [currentModelSource, setCurrentModelSource] =
    useState<SavedModelSource>('manual');
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveNotice, setSaveNotice] = useState('');

  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState('');
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const cloudIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthReady(true);
      if (!user) {
        cloudIdsRef.current = new Set();
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    saveLocalSavedModels(savedModels);
  }, [savedModels]);

  const authUid = authUser?.uid ?? null;
  const authVerified = Boolean(authUser?.emailVerified);

  useEffect(() => {
    if (!authReady || !authUid || !authVerified) return;
    const unsub = subscribeUserSavedModels(
      authUid,
      (cloudItems) => {
        cloudIdsRef.current = new Set(cloudItems.map((c) => c.id));
        setSavedModels((prevLocal) => {
          const localOnly = prevLocal.filter(
            (item) => !cloudIdsRef.current.has(item.id) && !item.syncedToCloud
          );
          return mergeSavedModels(localOnly, cloudItems);
        });
      },
      (err) => {
        setAuthError(
          err.message.includes('permission')
            ? '云端权限验证未通过，请确认使用已验证的 Google 账号登录。'
            : '无法同步云端模型库，已自动保留本地保存版本。'
        );
      }
    );
    return unsub;
  }, [authReady, authUid, authVerified]);

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_TEMPLATES_KEY, JSON.stringify(customTemplates));
    } catch {
      // ignore quota errors
    }
  }, [customTemplates]);

  // Keep optimizer variable currentValues and target existence in sync with model edits
  useEffect(() => {
    const available = listAvailableVariables(model);
    const availMap = new Map(
      available.map((o) => [`${o.kind}:${o.targetId}`, o])
    );
    setOptConfig((prev) => {
      let changed = false;
      const nextVars = prev.variables
        .filter((v) => {
          const exists = availMap.has(`${v.kind}:${v.targetId}`);
          if (!exists) changed = true;
          return exists;
        })
        .map((v) => {
          const opt = availMap.get(`${v.kind}:${v.targetId}`)!;
          const nextNumType =
            v.kind === 'global_variable' || opt.integerLocked || !v.numberType
              ? opt.numberType
              : v.numberType;
          const nextLocked = Boolean(opt.integerLocked);
          if (
            opt.currentValue !== v.currentValue ||
            opt.label !== v.label ||
            nextNumType !== v.numberType ||
            nextLocked !== Boolean(v.integerLocked)
          ) {
            changed = true;
            return {
              ...v,
              currentValue: opt.currentValue,
              label: opt.label,
              numberType: nextNumType,
              ...(nextLocked ? { integerLocked: true } : { integerLocked: undefined }),
            };
          }
          return v;
        });
      return changed ? { ...prev, variables: nextVars } : prev;
    });
  }, [model.nodes, model.resources, model.variables, model.settings.timeUnit]);

  // Persist model edits to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(model));
    } catch {
      // ignore quota errors
    }
  }, [model]);

  const rebuildEngine = useCallback((nextModel: SimModel) => {
    setIsRunning(false);
    engineRef.current = new DiscreteEventEngine(nextModel);
    setSnapshot(engineRef.current.getSnapshot());
  }, []);

  const commitLogicChange = useCallback(
    (updater: (prev: SimModel) => SimModel) => {
      setModel((prev) => {
        const next = updater(prev);
        engineRef.current = new DiscreteEventEngine(next);
        setSnapshot(engineRef.current.getSnapshot());
        return next;
      });
      setIsRunning(false);
    },
    []
  );

  // Real-time animated simulation loop
  useEffect(() => {
    if (!isRunning) return;
    let rafId = 0;
    let lastFrameMs = performance.now();
    let lastUiSyncMs = 0;

    const tick = (nowMs: number) => {
      const dtSec = Math.min(0.1, Math.max(0, (nowMs - lastFrameMs) / 1000));
      lastFrameMs = nowMs;

      const engine = engineRef.current;
      const targetClock = engine.getClock() + dtSec * speedRef.current;
      engine.advanceTo(targetClock);

      if (engine.isDone()) {
        setSnapshot(engine.getSnapshot());
        setIsRunning(false);
        return;
      }

      if (nowMs - lastUiSyncMs >= 42) {
        setSnapshot(engine.getSnapshot());
        lastUiSyncMs = nowMs;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isRunning]);

  // Keyboard delete shortcut for selected node or edge
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedNodeId) {
          commitLogicChange((prev) => ({
            ...prev,
            nodes: prev.nodes.filter((n) => n.id !== selectedNodeId),
            edges: prev.edges.filter(
              (ed) => ed.sourceId !== selectedNodeId && ed.targetId !== selectedNodeId
            ),
          }));
          setSelectedNodeId(null);
        } else if (selectedEdgeId) {
          commitLogicChange((prev) => ({
            ...prev,
            edges: prev.edges.filter((ed) => ed.id !== selectedEdgeId),
          }));
          setSelectedEdgeId(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedNodeId, selectedEdgeId, commitLogicChange]);

  const handleToggleRun = () => {
    if (isRunning) {
      setIsRunning(false);
      return;
    }
    if (engineRef.current.isDone()) {
      engineRef.current = new DiscreteEventEngine(model);
      setSnapshot(engineRef.current.getSnapshot());
    }
    setIsRunning(true);
  };

  const handleStep = () => {
    setIsRunning(false);
    if (engineRef.current.isDone()) {
      engineRef.current = new DiscreteEventEngine(model);
    }
    engineRef.current.stepEvent();
    setSnapshot(engineRef.current.getSnapshot());
  };

  const handleRunToEnd = () => {
    setIsRunning(false);
    if (engineRef.current.isDone()) {
      engineRef.current = new DiscreteEventEngine(model);
    }
    const finalSnap = engineRef.current.runToEnd();
    setSnapshot(finalSnap);
  };

  const handleReset = () => {
    rebuildEngine(model);
  };

  const handleAddNode = (type: NodeType, x?: number, y?: number) => {
    const sameTypeCount = model.nodes.filter((n) => n.type === type).length + 1;
    const defaultX = x ?? 140 + (model.nodes.length % 5) * 210;
    const defaultY = y ?? 280 + Math.floor(model.nodes.length / 5) * 130;
    const created = createNodeFactory(
      type,
      sameTypeCount,
      defaultX,
      defaultY,
      model.resources,
      model.nodes,
      model.variables ?? []
    );
    commitLogicChange((prev) => ({
      ...prev,
      nodes: [...prev.nodes, created],
    }));
    setSelectedEdgeId(null);
    setSelectedNodeId(created.id);
    setActiveView('canvas');
  };

  const handleSaveCustomTemplate = (tpl: CustomModuleTemplate) => {
    setCustomTemplates((prev) => [tpl, ...prev.filter((t) => t.id !== tpl.id)].slice(0, 20));
  };

  const handleDeleteCustomTemplate = (tplId: string) => {
    setCustomTemplates((prev) => prev.filter((t) => t.id !== tplId));
  };

  const handleAddCustomTemplateNode = (tpl: CustomModuleTemplate) => {
    const defaultX = 140 + (model.nodes.length % 5) * 210;
    const defaultY = 280 + Math.floor(model.nodes.length / 5) * 130;
    const created: SimNode = {
      id: `n-custom-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      type: 'custom',
      name: tpl.name,
      x: defaultX,
      y: defaultY,
      config: JSON.parse(JSON.stringify(tpl.config)),
    };
    commitLogicChange((prev) => ({
      ...prev,
      nodes: [...prev.nodes, created],
    }));
    setSelectedEdgeId(null);
    setSelectedNodeId(created.id);
    setActiveView('canvas');
  };

  const handleUpdateVariables = (nextVars: GlobalVariableDef[]) => {
    commitLogicChange((prev) => ({
      ...prev,
      variables: nextVars,
    }));
  };

  const handleMoveNode = (nodeId: string, x: number, y: number) => {
    // Visual position changes do not invalidate DES logic state
    setModel((prev) => {
      const target = prev.nodes.find((n) => n.id === nodeId);
      const dx = target ? x - target.x : 0;
      const dy = target ? y - target.y : 0;
      return {
        ...prev,
        nodes: prev.nodes.map((n) => (n.id === nodeId ? { ...n, x, y } : n)),
        ...(prev.pinnedCharts && (dx !== 0 || dy !== 0)
          ? {
              pinnedCharts: prev.pinnedCharts.map((c) =>
                c.attachedNodeId === nodeId
                  ? { ...c, x: c.x + dx, y: c.y + dy }
                  : c
              ),
            }
          : {}),
      };
    });
  };

  const handleUpdateNode = (updated: SimNode) => {
    commitLogicChange((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === updated.id ? updated : n)),
    }));
  };

  const handleDeleteNode = (nodeId: string) => {
    commitLogicChange((prev) => ({
      ...prev,
      nodes: prev.nodes.filter((n) => n.id !== nodeId),
      edges: prev.edges.filter(
        (e) => e.sourceId !== nodeId && e.targetId !== nodeId
      ),
      ...(prev.pinnedCharts
        ? {
            pinnedCharts: prev.pinnedCharts.filter(
              (c) => c.attachedNodeId !== nodeId
            ),
          }
        : {}),
    }));
    if (selectedNodeId === nodeId) setSelectedNodeId(null);
  };

  const handleDropLiveChart = (payload: {
    metric: LiveMetricSeries;
    x: number;
    y: number;
    attachedNodeId?: string;
  }) => {
    setModel((prev) => {
      const existing = prev.pinnedCharts ?? [];
      const newChart: PinnedCanvasChart = {
        id: `pc-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        title: payload.metric.label,
        metric: payload.metric,
        x: payload.x,
        y: payload.y,
        ...(payload.attachedNodeId
          ? { attachedNodeId: payload.attachedNodeId }
          : {}),
      };
      return {
        ...prev,
        pinnedCharts: [...existing.slice(-24), newChart],
      };
    });
  };

  const handlePinChartFromDrawer = (metric: LiveMetricSeries) => {
    const count = model.pinnedCharts?.length ?? 0;
    const anchor = model.nodes[0];
    handleDropLiveChart({
      metric,
      x: (anchor?.x ?? 120) + (count % 3) * 240,
      y: Math.max(40, (anchor?.y ?? 200) - 130),
    });
  };

  const handleMovePinnedChart = (chartId: string, x: number, y: number) => {
    setModel((prev) => ({
      ...prev,
      pinnedCharts: (prev.pinnedCharts ?? []).map((c) =>
        c.id === chartId ? { ...c, x, y } : c
      ),
    }));
  };

  const handleUpdatePinnedChart = (updated: PinnedCanvasChart) => {
    setModel((prev) => ({
      ...prev,
      pinnedCharts: (prev.pinnedCharts ?? []).map((c) =>
        c.id === updated.id ? updated : c
      ),
    }));
  };

  const handleDeletePinnedChart = (chartId: string) => {
    setModel((prev) => ({
      ...prev,
      pinnedCharts: (prev.pinnedCharts ?? []).filter((c) => c.id !== chartId),
    }));
  };

  const handleApplyAIChatModel = (nextModel: SimModel) => {
    setModel(nextModel);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    rebuildEngine(nextModel);
    setOptConfig(buildDefaultOptimizationConfig(nextModel));
    setOptResult(null);
    setActiveView('canvas');
  };

  const handleConnect = (
    sourceId: string,
    sourcePort: EdgePort,
    targetId: string
  ) => {
    commitLogicChange((prev) => {
      // Replace existing outgoing edge on the same port to keep deterministic routing
      const filtered = prev.edges.filter(
        (e) => !(e.sourceId === sourceId && e.sourcePort === sourcePort)
      );
      return {
        ...prev,
        edges: [
          ...filtered,
          {
            id: `e-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            sourceId,
            sourcePort,
            targetId,
          },
        ],
      };
    });
  };

  const handleDeleteEdge = (edgeId: string) => {
    commitLogicChange((prev) => ({
      ...prev,
      edges: prev.edges.filter((e) => e.id !== edgeId),
    }));
    if (selectedEdgeId === edgeId) setSelectedEdgeId(null);
  };

  const handleUpdateSettings = (settings: SimSettings) => {
    commitLogicChange((prev) => ({ ...prev, settings }));
  };

  const handleAddResource = (res: ResourceDef) => {
    commitLogicChange((prev) => ({
      ...prev,
      resources: [...prev.resources, res],
    }));
  };

  const handleUpdateResource = (res: ResourceDef) => {
    commitLogicChange((prev) => ({
      ...prev,
      resources: prev.resources.map((r) => (r.id === res.id ? res : r)),
    }));
  };

  const handleDeleteResource = (resourceId: string) => {
    commitLogicChange((prev) => ({
      ...prev,
      resources: prev.resources.filter((r) => r.id !== resourceId),
      nodes: prev.nodes.map((n) =>
        n.type === 'process'
          ? {
              ...n,
              config: {
                ...n.config,
                resources: n.config.resources.filter(
                  (req) => req.resourceId !== resourceId
                ),
              },
            }
          : n
      ),
    }));
  };

  const handleLoadModel = (
    nextModel: SimModel,
    source: SavedModelSource = 'manual'
  ) => {
    setModel(nextModel);
    setActiveSavedId(null);
    setCurrentModelSource(source);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    rebuildEngine(nextModel);
    setOptConfig(buildDefaultOptimizationConfig(nextModel));
    setOptResult(null);
    setActiveView('canvas');
  };

  const handleLoadSavedModel = (record: SavedModelRecord) => {
    const cloned = structuredClone(record.model);
    setModel(cloned);
    setActiveSavedId(record.id);
    setCurrentModelSource(record.source);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    rebuildEngine(cloned);
    setOptConfig(buildDefaultOptimizationConfig(cloned));
    setOptResult(null);
    setActiveView('canvas');
  };

  const triggerSaveNotice = (text: string) => {
    setSaveNotice(text);
    window.setTimeout(() => {
      setSaveNotice((cur) => (cur === text ? '' : cur));
    }, 2600);
  };

  const persistSavedRecord = async (params: {
    name: string;
    description: string;
    source: SavedModelSource;
    overwriteId?: string;
    modelToSave: SimModel;
    updateActiveCanvasModel: boolean;
  }) => {
    const existing = params.overwriteId
      ? savedModels.find((item) => item.id === params.overwriteId)
      : undefined;

    const record = buildSavedModelRecord({
      model: params.modelToSave,
      source: params.source,
      name: params.name,
      description: params.description,
      existingId: existing?.id,
      existingCreatedAt: existing?.createdAt,
      ownerId: authUser?.uid,
      syncedToCloud: false,
    });

    setSavedModels((prev) => upsertSavedModelInList(prev, record));
    if (params.updateActiveCanvasModel) {
      setModel((prev) => ({
        ...prev,
        name: record.name,
        description: record.description,
      }));
      setActiveSavedId(record.id);
      setCurrentModelSource(record.source);
    }

    if (authUser && authUser.emailVerified) {
      const existsInCloud = cloudIdsRef.current.has(record.id);
      await saveModelToCloud(authUser.uid, record, existsInCloud);
      cloudIdsRef.current.add(record.id);
      setSavedModels((prev) =>
        upsertSavedModelInList(prev, { ...record, syncedToCloud: true })
      );
    }

    triggerSaveNotice(existing ? '已更新模型' : '已保存到主题案例');
  };

  const handleConfirmSaveModal = async (opts: {
    name: string;
    description: string;
    source: SavedModelSource;
    overwriteId?: string;
  }) => {
    await persistSavedRecord({
      ...opts,
      modelToSave: model,
      updateActiveCanvasModel: true,
    });
  };

  const handleSaveFromAIBuilder = async (
    aiModel: SimModel,
    source: SavedModelSource
  ) => {
    await persistSavedRecord({
      name: aiModel.name,
      description: aiModel.description,
      source,
      modelToSave: aiModel,
      updateActiveCanvasModel: false,
    });
  };

  const handleRenameSavedModel = async (
    id: string,
    name: string,
    description: string
  ) => {
    const nowIso = new Date().toISOString();
    setSavedModels((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              name,
              description,
              updatedAt: nowIso,
              model: { ...item.model, name, description },
            }
          : item
      )
    );
    if (activeSavedId === id) {
      setModel((prev) => ({ ...prev, name, description }));
    }
    if (authUser && authUser.emailVerified && cloudIdsRef.current.has(id)) {
      await renameCloudSavedModel(id, name, description);
    }
  };

  const handleDeleteSavedModel = async (id: string) => {
    setSavedModels((prev) => removeSavedModelFromList(prev, id));
    if (activeSavedId === id) {
      setActiveSavedId(null);
    }
    if (authUser && authUser.emailVerified && cloudIdsRef.current.has(id)) {
      cloudIdsRef.current.delete(id);
      await deleteCloudSavedModel(id);
    }
  };

  const handleSignInGoogle = async () => {
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError('Google 登录未完成，请检查弹窗权限后重试。');
      }
    }
  };

  const handleSignOut = async () => {
    setAuthError('');
    await signOut(auth);
  };

  const handleSyncLocalToCloud = async () => {
    if (!authUser || !authUser.emailVerified) return;
    setIsSyncingCloud(true);
    setAuthError('');
    try {
      const pending = savedModels.filter(
        (item) => !cloudIdsRef.current.has(item.id)
      );
      for (const item of pending) {
        await saveModelToCloud(authUser.uid, item, false);
        cloudIdsRef.current.add(item.id);
      }
      setSavedModels((prev) =>
        prev.map((item) =>
          cloudIdsRef.current.has(item.id)
            ? { ...item, syncedToCloud: true, ownerId: authUser.uid }
            : item
        )
      );
    } catch {
      setAuthError('部分模型同步云端失败，本地副本已完整保留。');
    } finally {
      setIsSyncingCloud(false);
    }
  };

  const handleApplyOptimizedModel = (nextModel: SimModel) => {
    setModel(nextModel);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    rebuildEngine(nextModel);
    setActiveView('canvas');
  };

  const selectedNode = useMemo(
    () => model.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [model.nodes, selectedNodeId]
  );

  const selectedEdge = useMemo(
    () => model.edges.find((e) => e.id === selectedEdgeId) ?? null,
    [model.edges, selectedEdgeId]
  );

  const validationIssues = useMemo(() => validateModel(model), [model]);

  const activeSavedRecord = useMemo(
    () => savedModels.find((item) => item.id === activeSavedId) ?? null,
    [savedModels, activeSavedId]
  );

  const progressPct =
    snapshot.horizon > 0
      ? Math.min(100, (snapshot.clock / snapshot.horizon) * 100)
      : 0;

  return (
    <div
      className="h-screen w-screen overflow-hidden flex flex-col bg-slate-50 text-slate-900"
      data-sim-state={isRunning ? 'running' : snapshot.isComplete ? 'complete' : 'idle'}
    >
      {/* Top Bar — Strict 3-Zone Contract */}
      <header className="h-12 px-5 bg-white border-b border-slate-200 flex items-center justify-between gap-8 shrink-0">
        {/* Zone 1: Single-element Brand Wordmark */}
        <a
          href="#canvas"
          onClick={(e) => {
            e.preventDefault();
            setActiveView('canvas');
          }}
          className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          FlowSim 仿真器
        </a>

        {/* Zone 2: Clean Single-Line Nav Tabs */}
        <nav aria-label="主工作区导航" className="flex items-center gap-6 h-full">
          {(
            [
              ['canvas', '画布建模'],
              ['resources', '资源池'],
              ['optimizer', '仿真优化'],
              ['analytics', '统计分析'],
              ['presets', '主题案例'],
              ['ai-builder', 'AI 生成模型'],
            ] as [ActiveView, string][]
          ).map(([viewKey, label]) => {
            const active = activeView === viewKey;
            return (
              <button
                key={viewKey}
                type="button"
                onClick={() => setActiveView(viewKey)}
                aria-current={active ? 'page' : undefined}
                className={`h-full px-1 text-sm font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-blue-600 text-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={handleToggleRun}
            className={`h-8 px-4 text-xs font-medium rounded-md flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              isRunning
                ? 'bg-amber-600 hover:bg-amber-700 text-white'
                : 'bg-blue-600 hover:bg-blue-700 text-white'
            }`}
          >
            {isRunning ? (
              <>
                <Pause className="w-3.5 h-3.5" />
                <span>暂停仿真</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                <span>运行仿真</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Dedicated Simulation Transport & Clock Toolbar */}
      <div className="h-11 px-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
        {/* Left: Model Title + Transport Controls */}
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold text-slate-800 truncate max-w-[150px] xl:max-w-[200px]">
            {model.name}
          </span>
          <div className="w-px h-4 bg-slate-200 shrink-0" />
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleStep}
              title="按离散事件列表 (FEL) 单步推进"
              className="h-7 px-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <StepForward className="w-3.5 h-3.5" />
              <span>单步</span>
            </button>
            <button
              type="button"
              onClick={handleRunToEnd}
              title="瞬时计算并直达仿真终点"
              className="h-7 px-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <FastForward className="w-3.5 h-3.5" />
              <span>快进</span>
            </button>
            <button
              type="button"
              onClick={handleReset}
              title="重置仿真时钟与统计数据"
              className="h-7 px-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>重置</span>
            </button>
            <div className="w-px h-4 bg-slate-200 shrink-0 mx-0.5" />
            <button
              type="button"
              onClick={() => setParamReviewOpen(true)}
              title="集中预览与调参：核心参数、属性、全局变量与自定义函数"
              className="h-7 px-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-600" />
              <span>调参总览</span>
            </button>
            <ScreenRecorderControl
              getModel={() => modelRef.current}
              getSnapshot={() => snapshotRef.current}
            />
            <button
              type="button"
              onClick={() => downloadModelHtml(model, snapshot)}
              title="导出自包含可交互 HTML 模型与仿真报告"
              className="h-7 px-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileCode2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>导出HTML</span>
            </button>
            <button
              type="button"
              onClick={() => setSaveModalOpen(true)}
              title="保存当前模型到「主题案例 → 我保存的模型」"
              className="h-7 px-2 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
              <span>保存</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveView('canvas');
                setAiChatOpen((v) => !v);
              }}
              title="在画布内与 AI 对话并直接修改模型"
              className={`h-7 px-2 text-xs font-medium rounded flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
                aiChatOpen && activeView === 'canvas'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'text-slate-700 bg-white hover:bg-slate-100 border-slate-200'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-blue-600" />
              <span>AI改模</span>
            </button>
            {saveNotice && (
              <span className="text-[11px] font-medium text-emerald-700 flex items-center gap-1 whitespace-nowrap">
                <Check className="w-3 h-3" />
                <span>{saveNotice}</span>
              </span>
            )}
          </div>
        </div>

        {/* Center/Right: Speed Scrubber + Live Simulation Clock */}
        <div className="flex items-center gap-5 shrink-0">
          <div className="flex items-center gap-2">
            <label
              htmlFor="sim-speed-slider"
              className="text-[11px] text-slate-500 whitespace-nowrap"
            >
              倍速
            </label>
            <input
              id="sim-speed-slider"
              type="range"
              min={1}
              max={60}
              step={1}
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
              className="w-24 accent-blue-600 cursor-pointer"
            />
            <span className="text-[11px] font-mono tabular-nums text-slate-700 w-9 text-right">
              {speed}x
            </span>
          </div>

          <div className="w-px h-4 bg-slate-200" />

          <div className="flex items-center gap-3">
            <div className="text-xs font-mono tabular-nums text-slate-700 whitespace-nowrap">
              <span className="text-slate-400 mr-1.5">T =</span>
              <strong className="text-slate-900" data-testid="sim-clock">
                {snapshot.clock.toFixed(2)}
              </strong>
              <span className="text-slate-400">
                {' '}
                / {snapshot.horizon} {model.settings.timeUnit}
              </span>
            </div>
            <div
              className="w-24 h-1.5 bg-slate-200 rounded-xs overflow-hidden hidden sm:block"
              aria-hidden="true"
            >
              <div
                style={{ width: `${progressPct}%` }}
                className="h-full bg-blue-600 transition-all duration-150"
              />
            </div>
            <span className="text-[11px] font-mono text-slate-500 whitespace-nowrap">
              {isRunning ? '运行中' : snapshot.isComplete ? '已完成' : '就绪'}
            </span>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <main className="flex-1 flex min-h-0 overflow-hidden">
        {activeView === 'canvas' && (
          <>
            <ModulePalette
              resources={model.resources}
              snapshot={snapshot}
              customTemplates={customTemplates}
              onAddNode={(type) => handleAddNode(type)}
              onAddCustomTemplate={handleAddCustomTemplateNode}
              onDeleteCustomTemplate={handleDeleteCustomTemplate}
              onOpenResourcesTab={() => setActiveView('resources')}
            />

            <div className="flex-1 flex flex-col min-w-0 min-h-0">
              <FlowCanvas
                modelId={model.id}
                nodes={model.nodes}
                edges={model.edges}
                resources={model.resources}
                variables={model.variables ?? []}
                pinnedCharts={model.pinnedCharts ?? []}
                timeUnit={model.settings.timeUnit}
                snapshot={snapshot}
                selectedNodeId={selectedNodeId}
                selectedEdgeId={selectedEdgeId}
                onSelectNode={setSelectedNodeId}
                onSelectEdge={setSelectedEdgeId}
                onMoveNode={handleMoveNode}
                onConnect={handleConnect}
                onDropNewNode={(type, x, y) => handleAddNode(type, x, y)}
                onDropLiveChart={handleDropLiveChart}
                onMovePinnedChart={handleMovePinnedChart}
                onUpdatePinnedChart={handleUpdatePinnedChart}
                onDeletePinnedChart={handleDeletePinnedChart}
              />

              <BottomTelemetryDrawer
                snapshot={snapshot}
                timeUnit={model.settings.timeUnit}
                variables={model.variables ?? []}
                resources={model.resources}
                isOpen={drawerOpen}
                onToggle={() => setDrawerOpen((v) => !v)}
                onPinChartToCanvas={handlePinChartFromDrawer}
              />
            </div>

            {aiChatOpen ? (
              <CanvasAIChatDrawer
                isOpen={aiChatOpen}
                currentModel={model}
                onClose={() => setAiChatOpen(false)}
                onApplyModifiedModel={handleApplyAIChatModel}
              />
            ) : (
              <PropertyInspector
                selectedNode={selectedNode}
                selectedEdge={selectedEdge}
                allNodes={model.nodes}
                resources={model.resources}
                variables={model.variables ?? []}
                settings={model.settings}
                snapshot={snapshot}
                validationIssues={validationIssues}
                onUpdateNode={handleUpdateNode}
                onDeleteNode={handleDeleteNode}
                onDeleteEdge={handleDeleteEdge}
                onUpdateSettings={handleUpdateSettings}
                onUpdateVariables={handleUpdateVariables}
                onSaveCustomTemplate={handleSaveCustomTemplate}
                onOpenEntityRecords={() => {
                  setActiveView('analytics');
                  setFocusEntityRecordsTrigger((c) => c + 1);
                }}
              />
            )}
          </>
        )}

        {activeView === 'resources' && (
          <ResourceManagerView
            resources={model.resources}
            nodes={model.nodes}
            snapshot={snapshot}
            onAddResource={handleAddResource}
            onUpdateResource={handleUpdateResource}
            onDeleteResource={handleDeleteResource}
          />
        )}

        {activeView === 'optimizer' && (
          <OptimizerView
            model={model}
            config={optConfig}
            result={optResult}
            onChangeConfig={setOptConfig}
            onChangeResult={setOptResult}
            onApplyOptimizedModel={handleApplyOptimizedModel}
          />
        )}

        {activeView === 'analytics' && (
          <AnalyticsView
            model={model}
            snapshot={snapshot}
            onRunToEnd={handleRunToEnd}
            focusEntityRecordsTrigger={focusEntityRecordsTrigger}
          />
        )}

        {activeView === 'presets' && (
          <PresetsView
            currentModel={model}
            savedModels={savedModels}
            activeSavedId={activeSavedId}
            authUser={authUser}
            authError={authError}
            isSyncingCloud={isSyncingCloud}
            onSignInGoogle={() => void handleSignInGoogle()}
            onSignOut={() => void handleSignOut()}
            onSyncLocalToCloud={() => void handleSyncLocalToCloud()}
            onOpenSaveModal={() => setSaveModalOpen(true)}
            onLoadModel={handleLoadModel}
            onLoadSavedModel={handleLoadSavedModel}
            onRenameSavedModel={handleRenameSavedModel}
            onDeleteSavedModel={handleDeleteSavedModel}
          />
        )}

        {activeView === 'ai-builder' && (
          <AIModelBuilderView
            currentModelName={model.name}
            onLoadModel={handleLoadModel}
            onSaveModelToLibrary={handleSaveFromAIBuilder}
            onOpenPresetsTab={() => setActiveView('presets')}
          />
        )}
      </main>

      <SaveModelModal
        isOpen={saveModalOpen}
        model={model}
        defaultSource={currentModelSource}
        activeSavedRecord={activeSavedRecord}
        isCloudSignedIn={Boolean(authUser?.emailVerified)}
        onClose={() => setSaveModalOpen(false)}
        onConfirmSave={handleConfirmSaveModal}
      />

      <ParameterReviewModal
        isOpen={paramReviewOpen}
        model={model}
        validationIssues={validationIssues}
        onClose={() => setParamReviewOpen(false)}
        onCommitModel={(updater) => commitLogicChange(updater)}
        onRunToEnd={handleRunToEnd}
      />
    </div>
  );
}
