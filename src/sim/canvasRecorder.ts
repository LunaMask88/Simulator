import type { SimModel, SimNode, SimSnapshot } from './types.ts';

const NODE_W = 196;
const NODE_H = 104;

const TYPE_ACCENT: Record<SimNode['type'], { bg: string; border: string; text: string }> = {
  input: { bg: '#ECFDF5', border: '#10B981', text: '#047857' },
  process: { bg: '#EFF6FF', border: '#2563EB', text: '#1D4ED8' },
  assign: { bg: '#FFFBEB', border: '#D97706', text: '#B45309' },
  decide: { bg: '#F5F3FF', border: '#7C3AED', text: '#6D28D9' },
  batch: { bg: '#F0FDFA', border: '#0D9488', text: '#0F766E' },
  disbatch: { bg: '#ECFEFF', border: '#0891B2', text: '#0E7490' },
  hold: { bg: '#FFF7ED', border: '#EA580C', text: '#C2410C' },
  pickup: { bg: '#EEF2FF', border: '#4F46E5', text: '#4338CA' },
  variable: { bg: '#F0F9FF', border: '#0284C7', text: '#0369A1' },
  custom: { bg: '#FDF4FF', border: '#C026D3', text: '#A21CAF' },
  output: { bg: '#FFF1F2', border: '#E11D48', text: '#BE123C' },
};

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function drawSimulationFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  model: SimModel,
  snapshot: SimSnapshot
) {
  // Background
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, width, height);

  // Subtle grid
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1;
  const gridStep = 28;
  for (let gx = 0; gx < width; gx += gridStep) {
    ctx.beginPath();
    ctx.moveTo(gx, 52);
    ctx.lineTo(gx, height);
    ctx.stroke();
  }
  for (let gy = 56; gy < height; gy += gridStep) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(width, gy);
    ctx.stroke();
  }

  // Top HUD Bar
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, width, 52);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 16px system-ui, sans-serif';
  ctx.fillText(`FlowSim · ${model.name}`, 20, 32);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '13px monospace';
  const hudText = `T = ${snapshot.clock.toFixed(2)} / ${snapshot.horizon} ${model.settings.timeUnit}   |   WIP: ${snapshot.wip}   |   完工: ${snapshot.disposedCount}   |   均周期: ${snapshot.avgCycleTime.toFixed(2)}`;
  const hudWidth = ctx.measureText(hudText).width;
  ctx.fillText(hudText, width - hudWidth - 20, 32);

  if (model.nodes.length === 0) return;

  // Compute bounding box & auto-fit scale
  const minX = Math.min(...model.nodes.map((n) => n.x));
  const minY = Math.min(...model.nodes.map((n) => n.y));
  const maxX = Math.max(...model.nodes.map((n) => n.x + NODE_W));
  const maxY = Math.max(...model.nodes.map((n) => n.y + NODE_H));

  const worldW = Math.max(240, maxX - minX + 80);
  const worldH = Math.max(180, maxY - minY + 80);
  const availW = width - 48;
  const availH = height - 80;
  const scale = Math.min(1.15, availW / worldW, availH / worldH);
  const offsetX = (width - (maxX - minX) * scale) / 2 - minX * scale;
  const offsetY = 58 + (availH - (maxY - minY) * scale) / 2 - minY * scale;

  ctx.save();
  ctx.translate(offsetX, offsetY);
  ctx.scale(scale, scale);

  const nodeMap = new Map(model.nodes.map((n) => [n.id, n]));

  // Draw edges
  for (const edge of model.edges) {
    const src = nodeMap.get(edge.sourceId);
    const dst = nodeMap.get(edge.targetId);
    if (!src || !dst) continue;
    const x1 = src.x + NODE_W;
    const y1 =
      edge.sourcePort === 'true'
        ? src.y + 36
        : edge.sourcePort === 'false'
        ? src.y + 76
        : src.y + NODE_H / 2;
    const x2 = dst.x;
    const y2 = dst.y + NODE_H / 2;
    const dx = Math.max(48, Math.abs(x2 - x1) * 0.45);

    ctx.strokeStyle =
      edge.sourcePort === 'true'
        ? '#059669'
        : edge.sourcePort === 'false'
        ? '#D97706'
        : '#64748B';
    ctx.lineWidth = 2.2;
    ctx.setLineDash(edge.sourcePort === 'false' ? [6, 4] : []);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.bezierCurveTo(x1 + dx, y1, x2 - dx, y2, x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Draw active transits along edges
  const activeEntMap = new Map(snapshot.activeEntities.map((e) => [e.id, e]));
  for (const tr of snapshot.recentTransits) {
    const edge = model.edges.find((e) => e.id === tr.edgeId);
    if (!edge) continue;
    const src = nodeMap.get(edge.sourceId);
    const dst = nodeMap.get(edge.targetId);
    if (!src || !dst) continue;
    const t = tr.duration > 0 ? (snapshot.clock - tr.startTime) / tr.duration : 1;
    if (t < 0 || t > 1) continue;

    const x1 = src.x + NODE_W;
    const y1 =
      edge.sourcePort === 'true'
        ? src.y + 36
        : edge.sourcePort === 'false'
        ? src.y + 76
        : src.y + NODE_H / 2;
    const x2 = dst.x;
    const y2 = dst.y + NODE_H / 2;
    const dx = Math.max(48, Math.abs(x2 - x1) * 0.45);
    const mt = 1 - t;
    const px =
      mt * mt * mt * x1 +
      3 * mt * mt * t * (x1 + dx) +
      3 * mt * t * t * (x2 - dx) +
      t * t * t * x2;
    const py =
      mt * mt * mt * y1 +
      3 * mt * mt * t * y1 +
      3 * mt * t * t * y2 +
      t * t * t * y2;

    ctx.fillStyle = tr.color || '#2563EB';
    ctx.beginPath();
    ctx.arc(px, py, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Draw nodes
  for (const node of model.nodes) {
    const theme = TYPE_ACCENT[node.type];
    const stats = snapshot.nodeStats[node.id];

    ctx.fillStyle = '#FFFFFF';
    drawRoundedRect(ctx, node.x, node.y, NODE_W, NODE_H, 8);
    ctx.fill();
    ctx.strokeStyle = theme.border;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Header strip
    ctx.fillStyle = theme.bg;
    drawRoundedRect(ctx, node.x + 1, node.y + 1, NODE_W - 2, 26, 6);
    ctx.fill();

    ctx.fillStyle = theme.text;
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.fillText(node.type.toUpperCase(), node.x + 10, node.y + 18);

    ctx.fillStyle = '#64748B';
    ctx.font = '11px monospace';
    const exitStr = `${stats?.exits ?? 0}`;
    ctx.fillText(exitStr, node.x + NODE_W - 10 - ctx.measureText(exitStr).width, node.y + 18);

    // Title
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 13px system-ui, sans-serif';
    const title = node.name.length > 16 ? `${node.name.slice(0, 15)}…` : node.name;
    ctx.fillText(title, node.x + 10, node.y + 48);

    // Queue / In-service summary
    ctx.fillStyle = '#475569';
    ctx.font = '11px monospace';
    const sub =
      node.type === 'process'
        ? `队列:${stats?.currentQueue ?? 0}  忙:${stats?.currentInService ?? 0}`
        : node.type === 'decide'
        ? `T:${stats?.trueCount ?? 0}  F:${stats?.falseCount ?? 0}`
        : `通过:${stats?.exits ?? 0}`;
    ctx.fillText(sub, node.x + 10, node.y + 76);

    // Queued entity dots
    const qIds = stats?.queuedEntityIds ?? [];
    for (let i = 0; i < Math.min(7, qIds.length); i++) {
      const ent = activeEntMap.get(qIds[i]);
      ctx.fillStyle = ent?.color ?? '#2563EB';
      ctx.fillRect(node.x + 8 + i * 16, node.y - 18, 12, 12);
    }
  }

  ctx.restore();
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function pickSupportedVideoMime(): string {
  if (typeof MediaRecorder === 'undefined') return 'video/webm';
  const candidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
}

export class CanvasSimRecorder {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private recorder: MediaRecorder | null = null;
  private chunks: BlobPart[] = [];
  private rafId = 0;
  private running = false;
  private paused = false;
  private getModel: () => SimModel;
  private getSnapshot: () => SimSnapshot;

  constructor(getModel: () => SimModel, getSnapshot: () => SimSnapshot) {
    this.getModel = getModel;
    this.getSnapshot = getSnapshot;
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1280;
    this.canvas.height = 720;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('当前浏览器不支持 Canvas 2D 录制上下文');
    }
    this.ctx = ctx;
  }

  start() {
    if (typeof MediaRecorder === 'undefined') {
      throw new Error('当前浏览器不支持 MediaRecorder 录屏接口');
    }
    if (typeof this.canvas.captureStream !== 'function') {
      throw new Error('当前浏览器不支持 canvas.captureStream 视频录制');
    }

    drawSimulationFrame(
      this.ctx,
      this.canvas.width,
      this.canvas.height,
      this.getModel(),
      this.getSnapshot()
    );

    const stream = this.canvas.captureStream(30);
    const mimeType = pickSupportedVideoMime();
    this.chunks = [];
    this.recorder = mimeType
      ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_500_000 })
      : new MediaRecorder(stream);

    this.recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };

    this.recorder.start(400);
    this.running = true;
    this.paused = false;

    const loop = () => {
      if (!this.running) return;
      if (!this.paused) {
        drawSimulationFrame(
          this.ctx,
          this.canvas.width,
          this.canvas.height,
          this.getModel(),
          this.getSnapshot()
        );
      }
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  pause() {
    this.paused = true;
    if (this.recorder && this.recorder.state === 'recording') {
      this.recorder.pause();
    }
  }

  resume() {
    this.paused = false;
    if (this.recorder && this.recorder.state === 'paused') {
      this.recorder.resume();
    }
  }

  stop(): Promise<Blob> {
    this.running = false;
    cancelAnimationFrame(this.rafId);
    const rec = this.recorder;
    if (!rec) {
      return Promise.resolve(new Blob(this.chunks, { type: 'video/webm' }));
    }
    return new Promise((resolve) => {
      rec.onstop = () => {
        const blob = new Blob(this.chunks, {
          type: rec.mimeType || 'video/webm',
        });
        this.chunks = [];
        this.recorder = null;
        resolve(blob);
      };
      if (rec.state !== 'inactive') {
        rec.stop();
      } else {
        const blob = new Blob(this.chunks, { type: 'video/webm' });
        resolve(blob);
      }
    });
  }
}
