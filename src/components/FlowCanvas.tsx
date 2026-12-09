import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowRightFromLine,
  Code2,
  Cog,
  GitBranch,
  Hand,
  LogOut,
  Maximize2,
  PackageCheck,
  PackageOpen,
  PauseOctagon,
  Sigma,
  SlidersHorizontal,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  evaluateMetricAtPoint,
  formatChartAxisValue,
} from '../sim/liveMetrics';
import { formatDistributionShort } from '../sim/prng';
import type {
  ChartAxisFormat,
  ChartDisplayOptions,
  EdgePort,
  GlobalVariableDef,
  LiveMetricSeries,
  NodeType,
  PinnedCanvasChart,
  ResourceDef,
  SimEdge,
  SimNode,
  SimSnapshot,
  TimeUnit,
} from '../sim/types';

export const NODE_WIDTH = 196;
export const NODE_HEIGHT = 104;

const PINNED_AXIS_FORMAT_OPTIONS: { value: ChartAxisFormat; label: string }[] = [
  { value: 'auto', label: '自动' },
  { value: 'integer', label: '整数' },
  { value: 'decimal1', label: '1位小数' },
  { value: 'decimal2', label: '2位小数' },
  { value: 'percent', label: '百分比 %' },
  { value: 'currency', label: '金额 ¥' },
  { value: 'clock', label: '时钟' },
];

interface FlowCanvasProps {
  modelId: string;
  nodes: SimNode[];
  edges: SimEdge[];
  resources: ResourceDef[];
  variables?: GlobalVariableDef[];
  pinnedCharts?: PinnedCanvasChart[];
  timeUnit: TimeUnit;
  snapshot: SimSnapshot;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  onSelectNode: (nodeId: string | null) => void;
  onSelectEdge: (edgeId: string | null) => void;
  onMoveNode: (nodeId: string, x: number, y: number) => void;
  onConnect: (sourceId: string, sourcePort: EdgePort, targetId: string) => void;
  onDropNewNode?: (type: NodeType, x: number, y: number) => void;
  onDropLiveChart?: (payload: {
    metric: LiveMetricSeries;
    x: number;
    y: number;
    attachedNodeId?: string;
  }) => void;
  onMovePinnedChart?: (chartId: string, x: number, y: number) => void;
  onUpdatePinnedChart?: (chart: PinnedCanvasChart) => void;
  onDeletePinnedChart?: (chartId: string) => void;
}

const NODE_META: Record<
  NodeType,
  {
    label: string;
    shortType: string;
    accentText: string;
    headerBg: string;
    portBg: string;
  }
> = {
  input: {
    label: 'Input · 创建',
    shortType: 'CREATE',
    accentText: 'text-emerald-700',
    headerBg: 'bg-emerald-50/90 border-b border-emerald-100',
    portBg: 'bg-emerald-600',
  },
  process: {
    label: 'Process · 处理',
    shortType: 'PROCESS',
    accentText: 'text-blue-700',
    headerBg: 'bg-blue-50/90 border-b border-blue-100',
    portBg: 'bg-blue-600',
  },
  assign: {
    label: 'Assign · 赋值',
    shortType: 'ASSIGN',
    accentText: 'text-amber-700',
    headerBg: 'bg-amber-50/90 border-b border-amber-100',
    portBg: 'bg-amber-600',
  },
  decide: {
    label: 'Decide · 分流',
    shortType: 'DECIDE',
    accentText: 'text-violet-700',
    headerBg: 'bg-violet-50/90 border-b border-violet-100',
    portBg: 'bg-violet-600',
  },
  batch: {
    label: 'Batch · 打包',
    shortType: 'BATCH',
    accentText: 'text-teal-700',
    headerBg: 'bg-teal-50/90 border-b border-teal-100',
    portBg: 'bg-teal-600',
  },
  disbatch: {
    label: 'Disbatch · 拆包',
    shortType: 'DISBATCH',
    accentText: 'text-cyan-700',
    headerBg: 'bg-cyan-50/90 border-b border-cyan-100',
    portBg: 'bg-cyan-600',
  },
  hold: {
    label: 'Hold · 暂存队列',
    shortType: 'HOLD',
    accentText: 'text-orange-700',
    headerBg: 'bg-orange-50/90 border-b border-orange-100',
    portBg: 'bg-orange-600',
  },
  pickup: {
    label: 'Pick-Up · 拾取',
    shortType: 'PICKUP',
    accentText: 'text-indigo-700',
    headerBg: 'bg-indigo-50/90 border-b border-indigo-100',
    portBg: 'bg-indigo-600',
  },
  variable: {
    label: 'Variable · 变量',
    shortType: 'VARIABLE',
    accentText: 'text-sky-700',
    headerBg: 'bg-sky-50/90 border-b border-sky-100',
    portBg: 'bg-sky-600',
  },
  custom: {
    label: 'Custom · 自定义函数',
    shortType: 'CUSTOM',
    accentText: 'text-fuchsia-700',
    headerBg: 'bg-fuchsia-50/90 border-b border-fuchsia-100',
    portBg: 'bg-fuchsia-600',
  },
  output: {
    label: 'Output · 离开',
    shortType: 'DISPOSE',
    accentText: 'text-rose-700',
    headerBg: 'bg-rose-50/90 border-b border-rose-100',
    portBg: 'bg-rose-600',
  },
};

function NodeIcon({ type }: { type: NodeType }) {
  const cls = 'w-3.5 h-3.5 shrink-0';
  switch (type) {
    case 'input':
      return <ArrowRightFromLine className={cls} />;
    case 'process':
      return <Cog className={cls} />;
    case 'assign':
      return <SlidersHorizontal className={cls} />;
    case 'decide':
      return <GitBranch className={cls} />;
    case 'batch':
      return <PackageCheck className={cls} />;
    case 'disbatch':
      return <PackageOpen className={cls} />;
    case 'hold':
      return <PauseOctagon className={cls} />;
    case 'pickup':
      return <Hand className={cls} />;
    case 'variable':
      return <Sigma className={cls} />;
    case 'custom':
      return <Code2 className={cls} />;
    case 'output':
      return <LogOut className={cls} />;
  }
}

function getSourcePortPos(node: SimNode, port: EdgePort): { x: number; y: number } {
  const x = node.x + NODE_WIDTH;
  if (node.type === 'decide') {
    return {
      x,
      y: port === 'true' ? node.y + 36 : node.y + 76,
    };
  }
  return { x, y: node.y + NODE_HEIGHT / 2 };
}

function getTargetPortPos(node: SimNode): { x: number; y: number } {
  return { x: node.x, y: node.y + NODE_HEIGHT / 2 };
}

function evalPolyline(
  pts: Array<[number, number]>,
  t: number
): { x: number; y: number } {
  const clamped = Math.max(0, Math.min(1, t));
  let total = 0;
  const segLens: number[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const len = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    segLens.push(len);
    total += len;
  }
  if (total <= 0) return { x: pts[0][0], y: pts[0][1] };
  let target = clamped * total;
  for (let i = 0; i < segLens.length; i++) {
    if (target <= segLens[i] || i === segLens.length - 1) {
      const ratio = segLens[i] > 0 ? target / segLens[i] : 0;
      return {
        x: pts[i][0] + (pts[i + 1][0] - pts[i][0]) * ratio,
        y: pts[i][1] + (pts[i + 1][1] - pts[i][1]) * ratio,
      };
    }
    target -= segLens[i];
  }
  return { x: pts[pts.length - 1][0], y: pts[pts.length - 1][1] };
}

function buildEdgePath(
  x1: number,
  y1: number,
  x2: number,
  y2: number
): {
  d: string;
  midX: number;
  midY: number;
  evalAt: (t: number) => { x: number; y: number };
} {
  const dx = x2 - x1;
  // Two-row serpentine drop (right port of upper row -> left port of lower row):
  // route cleanly through the horizontal corridor between the two rows.
  if (dx < 8 && y2 - y1 > 110) {
    const pad = 26;
    const r = 14;
    const rightX = x1 + pad;
    const leftX = x2 - pad;
    const midY = (y1 + y2) / 2;
    const d = [
      `M ${x1} ${y1}`,
      `L ${rightX - r} ${y1}`,
      `Q ${rightX} ${y1}, ${rightX} ${y1 + r}`,
      `L ${rightX} ${midY - r}`,
      `Q ${rightX} ${midY}, ${rightX - r} ${midY}`,
      `L ${leftX + r} ${midY}`,
      `Q ${leftX} ${midY}, ${leftX} ${midY + r}`,
      `L ${leftX} ${y2 - r}`,
      `Q ${leftX} ${y2}, ${leftX + r} ${y2}`,
      `L ${x2} ${y2}`,
    ].join(' ');
    const pts: Array<[number, number]> = [
      [x1, y1],
      [rightX, y1],
      [rightX, midY],
      [leftX, midY],
      [leftX, y2],
      [x2, y2],
    ];
    return {
      d,
      midX: (rightX + leftX) / 2,
      midY,
      evalAt: (t) => evalPolyline(pts, t),
    };
  }

  // Backward / rework loop routes cleanly underneath both node cards
  if (dx < 8) {
    const bottomClearY = Math.max(y1, y2) + 92;
    const c1x = x1 + 65;
    const c1y = bottomClearY;
    const c2x = x2 - 65;
    const c2y = bottomClearY;
    const d = `M ${x1} ${y1} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x2} ${y2}`;
    const mid = evalCubicBezier(0.5, x1, y1, c1x, c1y, c2x, c2y, x2, y2);
    return {
      d,
      midX: mid.x,
      midY: mid.y,
      evalAt: (t) => evalCubicBezier(t, x1, y1, c1x, c1y, c2x, c2y, x2, y2),
    };
  }

  const offset = Math.max(18, Math.min(110, dx * 0.42));
  const c1x = x1 + offset;
  const c1y = y1;
  const c2x = x2 - offset;
  const c2y = y2;
  const d = `M ${x1} ${y1} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x2} ${y2}`;
  const mid = evalCubicBezier(0.5, x1, y1, c1x, c1y, c2x, c2y, x2, y2);
  return {
    d,
    midX: mid.x,
    midY: mid.y,
    evalAt: (t) => evalCubicBezier(t, x1, y1, c1x, c1y, c2x, c2y, x2, y2),
  };
}

function evalCubicBezier(
  t: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number
): { x: number; y: number } {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return {
    x: mt2 * mt * x0 + 3 * mt2 * t * x1 + 3 * mt * t2 * x2 + t2 * t * x3,
    y: mt2 * mt * y0 + 3 * mt2 * t * y1 + 3 * mt * t2 * y2 + t2 * t * y3,
  };
}

export function FlowCanvas({
  modelId,
  nodes,
  edges,
  resources,
  variables = [],
  pinnedCharts = [],
  timeUnit,
  snapshot,
  selectedNodeId,
  selectedEdgeId,
  onSelectNode,
  onSelectEdge,
  onMoveNode,
  onConnect,
  onDropNewNode,
  onDropLiveChart,
  onMovePinnedChart,
  onUpdatePinnedChart,
  onDeletePinnedChart,
}: FlowCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [zoom, setZoom] = useState(0.84);
  const [pan, setPan] = useState({ x: 24, y: 36 });

  const [draggingNode, setDraggingNode] = useState<{
    nodeId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const [draggingChart, setDraggingChart] = useState<{
    chartId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const [resizingChart, setResizingChart] = useState<{
    chartId: string;
    startClientX: number;
    startClientY: number;
    origW: number;
    origH: number;
  } | null>(null);

  const [editingChartId, setEditingChartId] = useState<string | null>(null);
  const [dragOverNodeId, setDragOverNodeId] = useState<string | null>(null);

  const [panning, setPanning] = useState<{
    startClientX: number;
    startClientY: number;
    origPanX: number;
    origPanY: number;
  } | null>(null);

  const [connecting, setConnecting] = useState<{
    sourceId: string;
    sourcePort: EdgePort;
    mouseX: number;
    mouseY: number;
  } | null>(null);

  const nodeMap = useMemo(
    () => new Map(nodes.map((n) => [n.id, n])),
    [nodes]
  );

  const resourceMap = useMemo(
    () => new Map(resources.map((r) => [r.id, r])),
    [resources]
  );

  const activeEntityMap = useMemo(
    () => new Map(snapshot.activeEntities.map((e) => [e.id, e])),
    [snapshot.activeEntities]
  );

  const clientToWorld = (clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - pan.x) / zoom,
      y: (clientY - rect.top - pan.y) / zoom,
    };
  };

  const handleFitView = useCallback(() => {
    if (nodes.length === 0 || !containerRef.current) {
      setZoom(0.9);
      setPan({ x: 30, y: 30 });
      return;
    }
    const rect = containerRef.current.getBoundingClientRect();
    if (rect.width < 100 || rect.height < 100) return;
    const minX = Math.min(...nodes.map((n) => n.x));
    const minY = Math.min(...nodes.map((n) => n.y));
    const maxX = Math.max(...nodes.map((n) => n.x + NODE_WIDTH));
    const maxY = Math.max(...nodes.map((n) => n.y + NODE_HEIGHT));
    const contentW = Math.max(200, maxX - minX + 76);
    const contentH = Math.max(160, maxY - minY + 110);
    const nextZoom = Math.min(
      1.05,
      Math.max(0.45, Math.min(rect.width / contentW, rect.height / contentH))
    );
    const offsetX =
      (rect.width - (maxX - minX) * nextZoom) / 2 - minX * nextZoom;
    const offsetY =
      (rect.height - (maxY - minY) * nextZoom) / 2 - minY * nextZoom - 10;
    setZoom(Number(nextZoom.toFixed(2)));
    setPan({ x: Math.round(offsetX), y: Math.round(offsetY) });
  }, [nodes]);

  const fittedModelRef = useRef<string | null>(null);
  useEffect(() => {
    if (fittedModelRef.current !== modelId) {
      fittedModelRef.current = modelId;
      const raf = requestAnimationFrame(() => handleFitView());
      return () => cancelAnimationFrame(raf);
    }
  }, [modelId, handleFitView]);

  const handlePointerDownCanvas = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.canvasBg === 'true') {
      if (connecting) {
        setConnecting(null);
        return;
      }
      onSelectNode(null);
      onSelectEdge(null);
      setEditingChartId(null);
      setPanning({
        startClientX: e.clientX,
        startClientY: e.clientY,
        origPanX: pan.x,
        origPanY: pan.y,
      });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingNode) {
      const dx = (e.clientX - draggingNode.startClientX) / zoom;
      const dy = (e.clientY - draggingNode.startClientY) / zoom;
      const snappedX = Math.round((draggingNode.origX + dx) / 10) * 10;
      const snappedY = Math.round((draggingNode.origY + dy) / 10) * 10;
      onMoveNode(draggingNode.nodeId, snappedX, snappedY);
      return;
    }

    if (resizingChart && onUpdatePinnedChart) {
      const dx = (e.clientX - resizingChart.startClientX) / zoom;
      const dy = (e.clientY - resizingChart.startClientY) / zoom;
      const nextW = Math.min(560, Math.max(196, Math.round((resizingChart.origW + dx) / 4) * 4));
      const nextH = Math.min(380, Math.max(118, Math.round((resizingChart.origH + dy) / 4) * 4));
      const target = pinnedCharts.find((c) => c.id === resizingChart.chartId);
      if (target) {
        onUpdatePinnedChart({
          ...target,
          display: {
            ...(target.display ?? {}),
            width: nextW,
            height: nextH,
          },
        });
      }
      return;
    }

    if (draggingChart && onMovePinnedChart) {
      const dx = (e.clientX - draggingChart.startClientX) / zoom;
      const dy = (e.clientY - draggingChart.startClientY) / zoom;
      const snappedX = Math.round((draggingChart.origX + dx) / 10) * 10;
      const snappedY = Math.round((draggingChart.origY + dy) / 10) * 10;
      onMovePinnedChart(draggingChart.chartId, snappedX, snappedY);
      return;
    }

    if (panning) {
      setPan({
        x: panning.origPanX + (e.clientX - panning.startClientX),
        y: panning.origPanY + (e.clientY - panning.startClientY),
      });
      return;
    }

    if (connecting) {
      const pt = clientToWorld(e.clientX, e.clientY);
      setConnecting((prev) =>
        prev ? { ...prev, mouseX: pt.x, mouseY: pt.y } : null
      );
    }
  };

  const handlePointerUp = () => {
    setDraggingNode(null);
    setDraggingChart(null);
    setResizingChart(null);
    setPanning(null);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY > 0 ? -0.08 : 0.08;
      setZoom((z) => Number(Math.min(1.6, Math.max(0.45, z + delta)).toFixed(2)));
    }
  };

  const findHitNodeAtWorld = (wx: number, wy: number): SimNode | undefined => {
    return nodes.find(
      (n) =>
        wx >= n.x - 14 &&
        wx <= n.x + NODE_WIDTH + 14 &&
        wy >= n.y - 14 &&
        wy <= n.y + NODE_HEIGHT + 14
    );
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.dataTransfer.types.includes('application/flowsim-chart')) {
      const world = clientToWorld(e.clientX, e.clientY);
      const hit = findHitNodeAtWorld(world.x, world.y);
      setDragOverNodeId(hit?.id ?? null);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOverNodeId(null);

    const chartRaw = e.dataTransfer.getData('application/flowsim-chart');
    if (chartRaw && onDropLiveChart) {
      try {
        const parsed = JSON.parse(chartRaw) as {
          kind?: 'chart' | 'metric';
          metric?: LiveMetricSeries;
        };
        if (parsed?.metric) {
          const world = clientToWorld(e.clientX, e.clientY);
          const hit = findHitNodeAtWorld(world.x, world.y);
          let resolvedMetric = parsed.metric;

          if (hit) {
            if (
              parsed.kind === 'chart' &&
              hit.type === 'variable' &&
              hit.config.rules[0]?.variableName
            ) {
              const varName = hit.config.rules[0].variableName;
              const vDef = variables.find((v) => v.name === varName);
              resolvedMetric = {
                id: `var:${varName}`,
                label: vDef?.label ? `${vDef.label} (${varName})` : varName,
                source: 'variable',
                key: varName,
                color: '#0284C7',
                unit: vDef?.unit || undefined,
              };
            }
            const existingAttached = pinnedCharts.filter(
              (c) => c.attachedNodeId === hit.id
            ).length;
            onDropLiveChart({
              metric: resolvedMetric,
              x: hit.x,
              y: hit.y + NODE_HEIGHT + 18 + existingAttached * 124,
              attachedNodeId: hit.id,
            });
            return;
          }

          onDropLiveChart({
            metric: resolvedMetric,
            x: Math.round((world.x - 110) / 10) * 10,
            y: Math.round((world.y - 56) / 10) * 10,
          });
          return;
        }
      } catch {
        // ignore invalid chart drag payload
      }
    }

    const nodeType = e.dataTransfer.getData('application/flowsim-node') as NodeType;
    if (nodeType && onDropNewNode) {
      const world = clientToWorld(e.clientX, e.clientY);
      const snappedX = Math.round((world.x - NODE_WIDTH / 2) / 10) * 10;
      const snappedY = Math.round((world.y - NODE_HEIGHT / 2) / 10) * 10;
      onDropNewNode(nodeType, snappedX, snappedY);
    }
  };

  const startConnecting = (
    e: React.MouseEvent,
    sourceId: string,
    sourcePort: EdgePort
  ) => {
    e.stopPropagation();
    const srcNode = nodeMap.get(sourceId);
    if (!srcNode) return;
    const pos = getSourcePortPos(srcNode, sourcePort);
    setConnecting({
      sourceId,
      sourcePort,
      mouseX: pos.x + 20,
      mouseY: pos.y,
    });
  };

  const finishConnecting = (e: React.MouseEvent, targetId: string) => {
    e.stopPropagation();
    if (!connecting) return;
    if (connecting.sourceId !== targetId) {
      onConnect(connecting.sourceId, connecting.sourcePort, targetId);
    }
    setConnecting(null);
  };

  const getNodeSubtitle = (node: SimNode): string => {
    switch (node.type) {
      case 'input':
        return `${formatDistributionShort(node.config.arrivalDist)} ${timeUnit} · 批=${node.config.batchSize}`;
      case 'process': {
        const actionMap = {
          delay: 'Delay',
          'seize-delay': 'Seize-Delay',
          'seize-delay-release': 'S-D-R',
          'delay-release': 'Delay-Rel',
        };
        const resLabel =
          node.config.resources.length > 0
            ? node.config.resources
                .map((r) => resourceMap.get(r.resourceId)?.name ?? '资源')
                .join('+')
            : '无资源';
        const delayLabel =
          node.config.delaySource === 'attribute'
            ? `attr:${node.config.delayAttribute || '?'}`
            : formatDistributionShort(node.config.delayDist);
        return `${actionMap[node.config.action]} · ${resLabel} · ${delayLabel}`;
      }
      case 'assign': {
        const n = node.config.assignments.length;
        if (n === 0) return '未配置赋值规则';
        const first = node.config.assignments[0];
        const preview =
          first.target === 'attribute'
            ? `${first.key}`
            : first.target === 'entityType'
            ? `类型=${first.value}`
            : '颜色';
        return `${n} 项规则 (${preview}${n > 1 ? '…' : ''})`;
      }
      case 'decide':
        if (node.config.mode === 'probability') {
          return `概率 True=${node.config.probability}%`;
        }
        if (node.config.mode === 'formula') {
          return `Fn: ${node.config.formulaExpression || '?'}`;
        }
        if (node.config.mode === 'empirical') {
          const cnt = node.config.empiricalData?.values?.length ?? 0;
          return `实测分流 (${cnt}点)`;
        }
        return `${node.config.attributeKey} ${node.config.comparator} ${node.config.compareValue}`;
      case 'batch':
        return `${node.config.batchSize}件成批 · ${
          node.config.batchType === 'temporary' ? '临时可拆' : '永久合并'
        }${
          node.config.rule === 'by-attribute'
            ? ` · 按${node.config.matchAttribute}`
            : node.config.rule === 'formula'
            ? ' · 按公式分组'
            : ''
        }`;
      case 'disbatch':
        return node.config.mode === 'split-batch'
          ? '拆包还原所有子实体'
          : node.config.duplicateFormula?.trim()
          ? `复制分离 Fn(${node.config.duplicateFormula})`
          : `复制分离 +${node.config.duplicateCount} 份`;
      case 'hold': {
        const modeText = {
          'wait-for-pickup': '等待 Pick-Up',
          'resource-available': `待资源空闲≥${node.config.threshold}`,
          'queue-threshold': `满${node.config.threshold}放行`,
          'wip-below': `WIP<${node.config.threshold}`,
          'clock-interval': `每${node.config.interval}${timeUnit}放行`,
          formula: `Fn: ${node.config.releaseFormula || '条件'}`,
        }[node.config.mode];
        return `${modeText} · ${node.config.queueDiscipline.toUpperCase()}`;
      }
      case 'pickup': {
        const holdName =
          nodeMap.get(node.config.targetHoldNodeId)?.name ?? '未绑定Hold';
        return `← ${holdName} · 限${node.config.maxQuantity}件`;
      }
      case 'variable': {
        const n = node.config.rules.length;
        if (n === 0) return '未配置变量更新';
        const first = node.config.rules[0];
        return `${n} 项变量 (${first.variableName}${n > 1 ? '…' : ''})`;
      }
      case 'custom': {
        const fn = node.config.functionName || '自定义函数';
        const n = node.config.statements.length;
        return `fn ${fn} · ${n} 条逻辑`;
      }
      case 'output':
        return node.config.recordStats ? '记录实体周期统计' : '仅销毁实体';
    }
  };

  const pickupLinks = useMemo(() => {
    return nodes
      .filter((n) => n.type === 'pickup' && n.config.targetHoldNodeId)
      .map((n) => {
        if (n.type !== 'pickup') return null;
        const holdNode = nodeMap.get(n.config.targetHoldNodeId);
        if (!holdNode) return null;
        return {
          id: `link-${holdNode.id}-${n.id}`,
          x1: holdNode.x + NODE_WIDTH / 2,
          y1: holdNode.y + NODE_HEIGHT,
          x2: n.x + NODE_WIDTH / 2,
          y2: n.y,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [nodes, nodeMap]);

  const renderedEdges = useMemo(() => {
    return edges
      .map((edge) => {
        const src = nodeMap.get(edge.sourceId);
        const dst = nodeMap.get(edge.targetId);
        if (!src || !dst) return null;
        const pStart = getSourcePortPos(src, edge.sourcePort);
        const pEnd = getTargetPortPos(dst);
        const geom = buildEdgePath(pStart.x, pStart.y, pEnd.x, pEnd.y);
        return { edge, pStart, pEnd, geom };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [edges, nodeMap]);

  const edgeGeometryMap = useMemo(
    () => new Map(renderedEdges.map((r) => [r.edge.id, r])),
    [renderedEdges]
  );

  return (
    <div
      ref={containerRef}
      data-testid="flow-canvas"
      data-canvas-bg="true"
      onPointerDown={handlePointerDownCanvas}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onWheel={handleWheel}
      onDragOver={handleDragOver}
      onDragLeave={() => setDragOverNodeId(null)}
      onDrop={handleDrop}
      className="relative flex-1 overflow-hidden canvas-grid select-none cursor-grab active:cursor-grabbing"
    >
      {/* Connecting banner hint */}
      {connecting && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 bg-slate-900 text-white text-xs px-3.5 py-1.5 rounded-md shadow-sm flex items-center gap-3">
          <span>请点击目标模块左侧的输入端口以完成连线</span>
          <button
            type="button"
            onClick={() => setConnecting(null)}
            className="text-slate-300 hover:text-white underline cursor-pointer"
          >
            取消
          </button>
        </div>
      )}

      {/* World transform layer */}
      <div
        data-canvas-bg="true"
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transformOrigin: '0 0',
        }}
        className="absolute inset-0 w-full h-full pointer-events-none"
      >
        {/* Edges SVG layer */}
        <svg
          className="overflow-visible absolute top-0 left-0 w-1 h-1 pointer-events-none"
          aria-hidden="true"
        >
          <defs>
            <marker
              id="arrow-default"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748B" />
            </marker>
            <marker
              id="arrow-selected"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#2563EB" />
            </marker>
            <marker
              id="arrow-true"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#059669" />
            </marker>
            <marker
              id="arrow-false"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#D97706" />
            </marker>
            <marker
              id="arrow-pickup"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#4F46E5" />
            </marker>
          </defs>

          {/* Dashed reference lines connecting Hold queues to Pick-Up nodes */}
          {pickupLinks.map((lnk) => {
            const midX = (lnk.x1 + lnk.x2) / 2;
            const midY = (lnk.y1 + lnk.y2) / 2;
            return (
              <g key={lnk.id}>
                <line
                  x1={lnk.x1}
                  y1={lnk.y1}
                  x2={lnk.x2}
                  y2={lnk.y2}
                  stroke="#6366F1"
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                  markerEnd="url(#arrow-pickup)"
                />
                <g transform={`translate(${midX}, ${midY})`}>
                  <rect
                    x={-22}
                    y={-8}
                    width={44}
                    height={16}
                    rx={3}
                    fill="#EEF2FF"
                    stroke="#A5B4FC"
                    strokeWidth={1}
                  />
                  <text
                    x={0}
                    y={3}
                    textAnchor="middle"
                    fontSize={9}
                    fontWeight={600}
                    fill="#4338CA"
                  >
                    拾取源
                  </text>
                </g>
              </g>
            );
          })}

          {renderedEdges.map(({ edge, geom }) => {
            const isSelected = selectedEdgeId === edge.id;
            const strokeColor = isSelected
              ? '#2563EB'
              : edge.sourcePort === 'true'
              ? '#059669'
              : edge.sourcePort === 'false'
              ? '#D97706'
              : '#64748B';
            const markerEnd = isSelected
              ? 'url(#arrow-selected)'
              : edge.sourcePort === 'true'
              ? 'url(#arrow-true)'
              : edge.sourcePort === 'false'
              ? 'url(#arrow-false)'
              : 'url(#arrow-default)';

            return (
              <g key={edge.id} className="pointer-events-auto cursor-pointer">
                {/* Wide invisible hit target */}
                <path
                  d={geom.d}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={16}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectNode(null);
                    onSelectEdge(edge.id);
                  }}
                />
                <path
                  d={geom.d}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={isSelected ? 2.5 : 1.75}
                  strokeDasharray={edge.sourcePort === 'false' ? '5 4' : undefined}
                  markerEnd={markerEnd}
                />
                {(edge.sourcePort === 'true' || edge.sourcePort === 'false') && (
                  <g transform={`translate(${geom.midX}, ${geom.midY - 8})`}>
                    <rect
                      x={-20}
                      y={-9}
                      width={40}
                      height={16}
                      rx={3}
                      fill="#FFFFFF"
                      stroke={strokeColor}
                      strokeWidth={1}
                    />
                    <text
                      x={0}
                      y={2}
                      textAnchor="middle"
                      fontSize={10}
                      fontWeight={600}
                      fill={strokeColor}
                      className="font-mono"
                    >
                      {edge.sourcePort === 'true' ? 'True' : 'False'}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Live edge preview while wiring */}
          {connecting && (() => {
            const src = nodeMap.get(connecting.sourceId);
            if (!src) return null;
            const p0 = getSourcePortPos(src, connecting.sourcePort);
            const preview = buildEdgePath(
              p0.x,
              p0.y,
              connecting.mouseX,
              connecting.mouseY
            );
            return (
              <path
                d={preview.d}
                fill="none"
                stroke="#2563EB"
                strokeWidth={2}
                strokeDasharray="6 4"
                markerEnd="url(#arrow-selected)"
              />
            );
          })()}

          {/* Animated entities gliding along edges */}
          {snapshot.recentTransits.map((tr) => {
            const edgeInfo = edgeGeometryMap.get(tr.edgeId);
            if (!edgeInfo) return null;
            const rawT =
              tr.duration > 0
                ? (snapshot.clock - tr.startTime) / tr.duration
                : 1;
            if (rawT < 0 || rawT > 1) return null;
            const pos = edgeInfo.geom.evalAt(rawT);
            return (
              <g key={tr.id} transform={`translate(${pos.x}, ${pos.y})`}>
                <circle
                  r={6.5}
                  fill={tr.color}
                  stroke="#FFFFFF"
                  strokeWidth={2}
                />
                <text
                  y={-10}
                  textAnchor="middle"
                  fontSize={9}
                  fontWeight={600}
                  fill="#0F172A"
                  className="font-mono"
                >
                  #{tr.entityId}
                </text>
              </g>
            );
          })}
          {pinnedCharts.map((chart) => {
            if (!chart.attachedNodeId) return null;
            const host = nodeMap.get(chart.attachedNodeId);
            if (!host) return null;
            const cardW = chart.display?.width ?? 256;
            return (
              <line
                key={`chart-link-${chart.id}`}
                x1={host.x + NODE_WIDTH / 2}
                y1={host.y + NODE_HEIGHT}
                x2={chart.x + cardW / 2}
                y2={chart.y}
                stroke={chart.metric.color || '#0284C7'}
                strokeWidth={1.5}
                strokeDasharray="3 3"
              />
            );
          })}
        </svg>

        {/* Nodes HTML layer */}
        {nodes.map((node) => {
          const meta = NODE_META[node.type];
          const isSelected = selectedNodeId === node.id;
          const isChartDropTarget = dragOverNodeId === node.id;
          const stats = snapshot.nodeStats[node.id];
          const queuedIds = stats?.queuedEntityIds ?? [];
          const inServiceIds = stats?.inServiceEntityIds ?? [];

          return (
            <div
              key={node.id}
              data-testid={`sim-node-${node.id}`}
              style={{
                left: node.x,
                top: node.y,
                width: NODE_WIDTH,
                minHeight: NODE_HEIGHT,
              }}
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).closest('button')) return;
                e.stopPropagation();
                onSelectEdge(null);
                onSelectNode(node.id);
                setDraggingNode({
                  nodeId: node.id,
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                  origX: node.x,
                  origY: node.y,
                });
              }}
              className={`pointer-events-auto absolute rounded-lg bg-white transition-shadow ${
                isChartDropTarget
                  ? 'border-2 border-sky-500 ring-4 ring-sky-400/25 shadow-md z-20'
                  : isSelected
                  ? 'border border-blue-600 ring-2 ring-blue-500/20 shadow-md z-20'
                  : 'border border-slate-200 hover:border-slate-300 shadow-xs z-10'
              }`}
            >
              {/* Node Header */}
              <div
                className={`px-2.5 py-1.5 rounded-t-[7px] flex items-center justify-between gap-2 ${meta.headerBg}`}
              >
                <div className={`flex items-center gap-1.5 min-w-0 ${meta.accentText}`}>
                  <NodeIcon type={node.type} />
                  <span className="text-[11px] font-semibold tracking-tight truncate">
                    {meta.label}
                  </span>
                </div>
                <span className="text-[10px] font-mono tabular-nums text-slate-500 shrink-0">
                  {node.type === 'output'
                    ? `出 ${stats?.exits ?? 0}`
                    : node.type === 'input'
                    ? `生 ${stats?.exits ?? 0}`
                    : `过 ${stats?.exits ?? 0}`}
                </span>
              </div>

              {/* Node Body */}
              <div className="px-2.5 py-2 space-y-1.5">
                <div className="text-[13px] font-semibold text-slate-900 truncate">
                  {node.name}
                </div>
                <div className="text-[11px] font-mono text-slate-500 truncate">
                  {getNodeSubtitle(node)}
                </div>

                {/* Live Runtime Readout for Process / Decide / Output */}
                {node.type === 'process' && (
                  <div className="pt-1 border-t border-slate-100 flex items-center justify-between text-[11px] font-mono tabular-nums">
                    <span
                      className={
                        (stats?.currentQueue ?? 0) > 0
                          ? 'text-amber-700 font-semibold'
                          : 'text-slate-500'
                      }
                    >
                      队列 {stats?.currentQueue ?? 0}
                    </span>
                    <span
                      className={
                        (stats?.currentInService ?? 0) > 0
                          ? 'text-blue-700 font-semibold'
                          : 'text-slate-500'
                      }
                    >
                      处理中 {stats?.currentInService ?? 0}
                    </span>
                  </div>
                )}

                {node.type === 'decide' && (
                  <div className="pt-1 border-t border-slate-100 flex items-center justify-between text-[11px] font-mono tabular-nums">
                    <span className="text-emerald-700">
                      T:{stats?.trueCount ?? 0}
                    </span>
                    <span className="text-amber-700">
                      F:{stats?.falseCount ?? 0}
                    </span>
                  </div>
                )}

                {node.type === 'batch' && (
                  <div className="pt-1 border-t border-slate-100 flex items-center justify-between text-[11px] font-mono tabular-nums">
                    <span
                      className={
                        (stats?.currentQueue ?? 0) > 0
                          ? 'text-teal-700 font-semibold'
                          : 'text-slate-500'
                      }
                    >
                      缓存 {stats?.currentQueue ?? 0}/{node.config.batchSize}
                    </span>
                    <span className="text-slate-700">
                      成批 {stats?.batchesFormed ?? 0}
                    </span>
                  </div>
                )}

                {node.type === 'disbatch' && (
                  <div className="pt-1 border-t border-slate-100 flex items-center justify-between text-[11px] font-mono tabular-nums">
                    <span className="text-slate-500">已拆包释放</span>
                    <span className="text-cyan-700 font-semibold">
                      {stats?.unpackedCount ?? 0} 件
                    </span>
                  </div>
                )}

                {node.type === 'hold' && (
                  <div className="pt-1 border-t border-slate-100 flex items-center justify-between text-[11px] font-mono tabular-nums">
                    <span
                      className={
                        (stats?.currentQueue ?? 0) > 0
                          ? 'text-orange-700 font-semibold'
                          : 'text-slate-500'
                      }
                    >
                      候队 {stats?.currentQueue ?? 0}
                    </span>
                    <span className="text-slate-500">
                      峰值 {stats?.maxQueue ?? 0}
                    </span>
                  </div>
                )}

                {node.type === 'pickup' && (
                  <div className="pt-1 border-t border-slate-100 flex items-center justify-between text-[11px] font-mono tabular-nums">
                    <span className="text-slate-500">累计拾取</span>
                    <span className="text-indigo-700 font-semibold">
                      {stats?.pickedUpCount ?? 0} 件
                    </span>
                  </div>
                )}

                {node.type === 'variable' && node.config.rules[0] && (
                  <div className="pt-1 border-t border-slate-100 flex items-center justify-between text-[11px] font-mono tabular-nums">
                    <span className="text-slate-500 truncate max-w-[92px]">
                      {node.config.rules[0].variableName}
                    </span>
                    <span className="text-sky-700 font-semibold">
                      {(snapshot.variables?.[node.config.rules[0].variableName] ?? 0).toFixed(1)}
                    </span>
                  </div>
                )}

                {node.type === 'custom' && (
                  <div className="pt-1 border-t border-slate-100 flex items-center justify-between text-[11px] font-mono tabular-nums">
                    <span className="text-slate-500">已执行</span>
                    <span className="text-fuchsia-700 font-semibold">
                      {stats?.exits ?? 0} 次
                    </span>
                  </div>
                )}

                {node.type === 'output' && (
                  <div className="pt-1 border-t border-slate-100 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500">
                    <span>均周期</span>
                    <span className="text-slate-800 font-medium">
                      {snapshot.avgCycleTime.toFixed(1)} {timeUnit}
                    </span>
                  </div>
                )}
              </div>

              {/* Visual Queue Dots stacked above Process / Hold / Batch node */}
              {(node.type === 'process' ||
                node.type === 'hold' ||
                node.type === 'batch') &&
                queuedIds.length > 0 && (
                <div
                  className="absolute -top-6 left-1 flex items-center gap-1 pointer-events-none"
                  title={`排队实体: ${queuedIds.length}`}
                >
                  {queuedIds.slice(0, 7).map((eid) => {
                    const ent = activeEntityMap.get(eid);
                    return (
                      <span
                        key={eid}
                        style={{ backgroundColor: ent?.color ?? '#2563EB' }}
                        className="w-3.5 h-3.5 rounded-sm border border-white shadow-xs inline-block"
                      />
                    );
                  })}
                  {queuedIds.length > 7 && (
                    <span className="text-[10px] font-mono font-semibold text-amber-700 bg-white/95 px-1 rounded border border-amber-200">
                      +{queuedIds.length - 7}
                    </span>
                  )}
                </div>
              )}

              {/* Visual In-Service Dots inside bottom edge of Process node */}
              {node.type === 'process' && inServiceIds.length > 0 && (
                <div className="absolute -bottom-2.5 right-3 flex items-center gap-1 pointer-events-none">
                  {inServiceIds.slice(0, 4).map((eid) => {
                    const ent = activeEntityMap.get(eid);
                    return (
                      <span
                        key={eid}
                        style={{ backgroundColor: ent?.color ?? '#2563EB' }}
                        className="w-4 h-4 rounded-full border-2 border-white shadow-sm inline-flex items-center justify-center text-[8px] font-mono text-white font-bold"
                      >
                        {eid % 100}
                      </span>
                    );
                  })}
                </div>
              )}

              {/* Input Port (Left) */}
              {node.type !== 'input' && (
                <button
                  type="button"
                  aria-label={`连接到 ${node.name} 输入端口`}
                  onClick={(e) => finishConnecting(e, node.id)}
                  style={{ top: NODE_HEIGHT / 2 - 7 }}
                  className={`absolute -left-[7px] w-3.5 h-3.5 rounded-full border-2 border-white transition-transform cursor-crosshair ${
                    connecting && connecting.sourceId !== node.id
                      ? 'bg-blue-600 scale-125 ring-2 ring-blue-300'
                      : 'bg-slate-400 hover:bg-blue-600 hover:scale-125'
                  }`}
                />
              )}

              {/* Output Port(s) (Right) */}
              {node.type !== 'output' && node.type !== 'decide' && (
                <button
                  type="button"
                  aria-label={`从 ${node.name} 引出连线`}
                  onClick={(e) => startConnecting(e, node.id, 'out')}
                  style={{ top: NODE_HEIGHT / 2 - 7 }}
                  className={`absolute -right-[7px] w-3.5 h-3.5 rounded-full border-2 border-white transition-transform cursor-crosshair hover:scale-125 ${meta.portBg}`}
                />
              )}

              {node.type === 'decide' && (
                <>
                  <button
                    type="button"
                    aria-label={`从 ${node.name} True 分支引出连线`}
                    title="True (是) 分支"
                    onClick={(e) => startConnecting(e, node.id, 'true')}
                    style={{ top: 29 }}
                    className="absolute -right-[7px] w-3.5 h-3.5 rounded-full border-2 border-white bg-emerald-600 hover:scale-125 transition-transform cursor-crosshair"
                  />
                  <button
                    type="button"
                    aria-label={`从 ${node.name} False 分支引出连线`}
                    title="False (否) 分支"
                    onClick={(e) => startConnecting(e, node.id, 'false')}
                    style={{ top: 69 }}
                    className="absolute -right-[7px] w-3.5 h-3.5 rounded-full border-2 border-white bg-amber-600 hover:scale-125 transition-transform cursor-crosshair"
                  />
                </>
              )}
            </div>
          );
        })}

        {/* Pinned Live Monitor Charts on Canvas */}
        {pinnedCharts.map((chart) => {
          const disp: ChartDisplayOptions = chart.display ?? {};
          const cardW = Math.min(560, Math.max(196, disp.width ?? 256));
          const cardH = Math.min(380, Math.max(118, disp.height ?? 144));
          const xFmt = disp.xAxisFormat ?? 'auto';
          const yFmt = disp.yAxisFormat ?? 'auto';
          const yUnitLabel = disp.yUnit?.trim() ?? chart.metric.unit ?? '';
          const xUnitLabel = disp.xUnit?.trim() || timeUnit;

          const ts = snapshot.timeSeries;
          const vals = ts.map((pt) => evaluateMetricAtPoint(chart.metric, pt));
          const autoMin = vals.length > 0 ? Math.min(0, ...vals) : 0;
          const autoMax = vals.length > 0 ? Math.max(1, ...vals) : 1;
          const minV =
            disp.yMin !== null && disp.yMin !== undefined && Number.isFinite(disp.yMin)
              ? Number(disp.yMin)
              : autoMin;
          const maxV =
            disp.yMax !== null &&
            disp.yMax !== undefined &&
            Number.isFinite(disp.yMax) &&
            Number(disp.yMax) > minV
              ? Number(disp.yMax)
              : Math.max(minV + 1, autoMax);
          const span = Math.max(1e-6, maxV - minV);
          const latestVal = vals.length > 0 ? vals[vals.length - 1] : 0;
          const hostNode = chart.attachedNodeId
            ? nodeMap.get(chart.attachedNodeId)
            : undefined;
          const maxT =
            snapshot.isComplete || snapshot.clock >= snapshot.horizon * 0.85
              ? Math.max(1, snapshot.horizon)
              : Math.max(1, snapshot.clock, ts[ts.length - 1]?.time ?? 1);

          const svgW = Math.max(168, cardW - 20);
          const headerAndFootH = hostNode ? 62 : 46;
          const svgH = Math.max(58, cardH - headerAndFootH);
          const padL = 38;
          const padR = 6;
          const padT = 6;
          const padB = 15;
          const innerW = Math.max(40, svgW - padL - padR);
          const innerH = Math.max(24, svgH - padT - padB);

          const pathD =
            ts.length > 1
              ? ts
                  .map((pt, idx) => {
                    const px = padL + (pt.time / maxT) * innerW;
                    const clamped = Math.min(maxV, Math.max(minV, vals[idx]));
                    const py = padT + innerH - ((clamped - minV) / span) * innerH;
                    return `${idx === 0 ? 'M' : 'L'} ${px.toFixed(1)} ${py.toFixed(1)}`;
                  })
                  .join(' ')
              : '';

          const isEditing = editingChartId === chart.id;

          const patchDisplay = (patch: Partial<ChartDisplayOptions>) => {
            if (!onUpdatePinnedChart) return;
            onUpdatePinnedChart({
              ...chart,
              display: {
                ...(chart.display ?? {}),
                ...patch,
              },
            });
          };

          return (
            <div
              key={chart.id}
              data-testid={`pinned-chart-${chart.id}`}
              style={{ left: chart.x, top: chart.y, width: cardW, height: cardH }}
              onPointerDown={(e) => {
                if (
                  (e.target as HTMLElement).closest(
                    'button, input, select, [data-chart-popover="true"], [data-chart-resize="true"]'
                  )
                ) {
                  return;
                }
                e.stopPropagation();
                setDraggingChart({
                  chartId: chart.id,
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                  origX: chart.x,
                  origY: chart.y,
                });
              }}
              className="pointer-events-auto absolute rounded-lg bg-white/95 backdrop-blur-xs border border-slate-200 shadow-md z-20 cursor-grab active:cursor-grabbing flex flex-col"
            >
              <div className="px-2.5 py-1.5 border-b border-slate-100 bg-slate-50/90 rounded-t-[7px] flex items-center justify-between gap-1.5 shrink-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Activity
                    className="w-3.5 h-3.5 shrink-0"
                    style={{ color: chart.metric.color }}
                  />
                  <span className="text-[11px] font-semibold text-slate-800 truncate">
                    {chart.title}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <span className="text-[11px] font-mono font-bold text-slate-900">
                    {formatChartAxisValue(latestVal, yFmt, {
                      unit: yUnitLabel,
                      timeUnit,
                      maxAxisVal: maxV,
                    })}
                  </span>
                  {onUpdatePinnedChart && (
                    <button
                      type="button"
                      aria-label={`设置 ${chart.title} 坐标轴与大小`}
                      title="设置坐标轴格式与图表大小"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingChartId((cur) => (cur === chart.id ? null : chart.id));
                      }}
                      className={`p-0.5 rounded cursor-pointer ${
                        isEditing
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-400 hover:text-slate-700'
                      }`}
                    >
                      <SlidersHorizontal className="w-3 h-3" />
                    </button>
                  )}
                  {onDeletePinnedChart && (
                    <button
                      type="button"
                      aria-label={`移除画布监控图 ${chart.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeletePinnedChart(chart.id);
                      }}
                      className="p-0.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              <div className="px-2.5 py-1.5 flex-1 flex flex-col justify-between min-h-0">
                {hostNode && (
                  <div className="text-[10px] font-mono text-sky-700 truncate shrink-0">
                    关联模块: {hostNode.name}
                  </div>
                )}
                <svg
                  viewBox={`0 0 ${svgW} ${svgH}`}
                  style={{ height: svgH }}
                  className="w-full bg-slate-50/60 rounded border border-slate-100"
                >
                  {[0, 0.5, 1].map((frac) => {
                    const y = padT + innerH * (1 - frac);
                    const tickVal = minV + span * frac;
                    return (
                      <g key={frac}>
                        <line
                          x1={padL}
                          y1={y}
                          x2={svgW - padR}
                          y2={y}
                          stroke="#E2E8F0"
                          strokeDasharray={frac === 0.5 ? '3 3' : undefined}
                          strokeWidth={1}
                        />
                        <text
                          x={padL - 4}
                          y={y + 3}
                          textAnchor="end"
                          fontSize={8}
                          fill="#64748B"
                          className="font-mono"
                        >
                          {formatChartAxisValue(tickVal, yFmt, {
                            unit: yUnitLabel,
                            timeUnit,
                            maxAxisVal: maxV,
                          })}
                        </text>
                      </g>
                    );
                  })}

                  {[0, 0.5, 1].map((frac) => {
                    const x = padL + innerW * frac;
                    return (
                      <text
                        key={frac}
                        x={x}
                        y={svgH - 3}
                        textAnchor={
                          frac === 0 ? 'start' : frac === 1 ? 'end' : 'middle'
                        }
                        fontSize={8}
                        fill="#94A3B8"
                        className="font-mono"
                      >
                        {formatChartAxisValue(maxT * frac, xFmt, {
                          unit: xFmt === 'clock' ? undefined : xUnitLabel,
                          timeUnit,
                          maxAxisVal: maxT,
                        })}
                      </text>
                    );
                  })}

                  {pathD && (
                    <path
                      d={pathD}
                      fill="none"
                      stroke={chart.metric.color || '#2563EB'}
                      strokeWidth={1.75}
                    />
                  )}
                </svg>
              </div>

              {/* Corner Drag-Resize Grip */}
              {onUpdatePinnedChart && (
                <div
                  data-chart-resize="true"
                  title="拖拽调整此图表大小"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setResizingChart({
                      chartId: chart.id,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      origW: cardW,
                      origH: cardH,
                    });
                  }}
                  className="absolute bottom-0.5 right-0.5 w-3.5 h-3.5 cursor-nwse-resize flex items-end justify-end p-0.5 text-slate-400 hover:text-blue-600"
                >
                  <svg viewBox="0 0 10 10" className="w-2.5 h-2.5">
                    <path
                      d="M 2 9 L 9 2 M 6 9 L 9 6"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>
              )}

              {/* Inline Chart Axis & Size Popover */}
              {isEditing && (
                <div
                  data-chart-popover="true"
                  onPointerDown={(e) => e.stopPropagation()}
                  className="absolute top-8 right-0 z-40 w-[256px] bg-white border border-slate-200 rounded-lg shadow-xl p-2.5 space-y-2 cursor-default"
                >
                  <div className="flex items-center justify-between border-b border-slate-100 pb-1">
                    <span className="text-[11px] font-semibold text-slate-900">
                      图表格式与尺寸
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditingChartId(null)}
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    {(
                      [
                        ['小', 224, 128],
                        ['中', 280, 160],
                        ['大', 360, 212],
                      ] as [string, number, number][]
                    ).map(([lbl, pw, ph]) => (
                      <button
                        key={lbl}
                        type="button"
                        onClick={() => patchDisplay({ width: pw, height: ph })}
                        className="flex-1 py-0.5 text-[10px] border border-slate-200 rounded bg-slate-50 hover:bg-blue-50 hover:border-blue-300 text-slate-700 cursor-pointer"
                      >
                        {lbl} ({pw}×{ph})
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                    <div>
                      <label className="block text-[10px] text-slate-500">宽 (px)</label>
                      <input
                        type="number"
                        min={196}
                        max={560}
                        value={cardW}
                        onChange={(e) =>
                          patchDisplay({
                            width: Math.min(560, Math.max(196, Number(e.target.value) || 256)),
                          })
                        }
                        className="w-full h-6 px-1.5 text-xs font-mono border border-slate-200 rounded"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-500">高 (px)</label>
                      <input
                        type="number"
                        min={118}
                        max={380}
                        value={cardH}
                        onChange={(e) =>
                          patchDisplay({
                            height: Math.min(380, Math.max(118, Number(e.target.value) || 144)),
                          })
                        }
                        className="w-full h-6 px-1.5 text-xs font-mono border border-slate-200 rounded"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-500">X 轴格式</label>
                      <select
                        value={xFmt}
                        onChange={(e) =>
                          patchDisplay({ xAxisFormat: e.target.value as ChartAxisFormat })
                        }
                        className="w-full h-6 px-1 text-[11px] border border-slate-200 rounded bg-white"
                      >
                        {PINNED_AXIS_FORMAT_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-500">Y 轴格式</label>
                      <select
                        value={yFmt}
                        onChange={(e) =>
                          patchDisplay({ yAxisFormat: e.target.value as ChartAxisFormat })
                        }
                        className="w-full h-6 px-1 text-[11px] border border-slate-200 rounded bg-white"
                      >
                        {PINNED_AXIS_FORMAT_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-500">Y 轴单位</label>
                      <input
                        type="text"
                        value={disp.yUnit ?? ''}
                        onChange={(e) => patchDisplay({ yUnit: e.target.value })}
                        placeholder={chart.metric.unit || '件'}
                        className="w-full h-6 px-1.5 text-xs font-mono border border-slate-200 rounded"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-500">Y 上限</label>
                      <input
                        type="number"
                        value={disp.yMax ?? ''}
                        onChange={(e) =>
                          patchDisplay({
                            yMax: e.target.value === '' ? null : Number(e.target.value),
                          })
                        }
                        placeholder="自动"
                        className="w-full h-6 px-1.5 text-xs font-mono border border-slate-200 rounded"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Canvas HUD Controls (Bottom-Left) */}
      <div className="absolute bottom-3 left-3 z-20 flex items-center gap-1 bg-white/95 backdrop-blur-xs border border-slate-200 rounded-md px-1.5 py-1 shadow-xs">
        <button
          type="button"
          aria-label="缩小画布"
          onClick={() => setZoom((z) => Number(Math.max(0.45, z - 0.1).toFixed(2)))}
          className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <span className="text-[11px] font-mono tabular-nums text-slate-600 w-10 text-center">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          aria-label="放大画布"
          onClick={() => setZoom((z) => Number(Math.min(1.6, z + 0.1).toFixed(2)))}
          className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <div className="w-px h-3.5 bg-slate-200 mx-0.5" />
        <button
          type="button"
          aria-label="适配画布视野"
          onClick={handleFitView}
          className="px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded flex items-center gap-1 cursor-pointer whitespace-nowrap"
        >
          <Maximize2 className="w-3 h-3" />
          <span>适配</span>
        </button>
      </div>

      {/* Canvas Quick Legend (Bottom-Right) */}
      <div className="absolute bottom-3 right-3 z-20 bg-white/95 backdrop-blur-xs border border-slate-200 rounded-md px-3 py-1.5 text-[11px] text-slate-500 flex items-center gap-3 shadow-xs">
        <span>拖拽节点移动</span>
        <span aria-hidden="true">·</span>
        <span>点击右端口再点左端口连线</span>
        <span aria-hidden="true">·</span>
        <span className="font-mono tabular-nums text-slate-700">
          {nodes.length} 模块 / {edges.length} 连线
        </span>
      </div>
    </div>
  );
}
