import { useEffect, useRef, useState } from 'react';
import { Monitor, Pause, Play, Square, Video } from 'lucide-react';
import {
  CanvasSimRecorder,
  pickSupportedVideoMime,
  triggerBlobDownload,
} from '../sim/canvasRecorder';
import type { SimModel, SimSnapshot } from '../sim/types';

interface ScreenRecorderControlProps {
  getModel: () => SimModel;
  getSnapshot: () => SimSnapshot;
}

export function ScreenRecorderControl({
  getModel,
  getSnapshot,
}: ScreenRecorderControlProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [status, setStatus] = useState<'idle' | 'recording' | 'paused'>('idle');
  const [mode, setMode] = useState<'canvas' | 'screen'>('canvas');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');

  const canvasRecRef = useRef<CanvasSimRecorder | null>(null);
  const displayRecRef = useRef<MediaRecorder | null>(null);
  const displayStreamRef = useRef<MediaStream | null>(null);
  const displayChunksRef = useRef<BlobPart[]>([]);

  useEffect(() => {
    if (status !== 'recording') return;
    const timer = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [status]);

  useEffect(() => {
    return () => {
      void canvasRecRef.current?.stop();
      displayStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const formatTimer = (sec: number) => {
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  };

  const handleStartCanvasRecord = () => {
    setErrorMsg('');
    setMenuOpen(false);
    try {
      const rec = new CanvasSimRecorder(getModel, getSnapshot);
      rec.start();
      canvasRecRef.current = rec;
      setMode('canvas');
      setElapsedSec(0);
      setStatus('recording');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : '无法启动画布录屏，请更换现代浏览器重试。'
      );
    }
  };

  const handleStartScreenRecord = async () => {
    setErrorMsg('');
    setMenuOpen(false);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setErrorMsg('当前环境不支持屏幕共享 API，已建议使用“画布高清录制”。');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      const mimeType = pickSupportedVideoMime();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      displayChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          displayChunksRef.current.push(ev.data);
        }
      };

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          if (displayRecRef.current && displayRecRef.current.state !== 'inactive') {
            displayRecRef.current.stop();
          }
        };
      }

      recorder.onstop = () => {
        const blob = new Blob(displayChunksRef.current, {
          type: recorder.mimeType || 'video/webm',
        });
        if (blob.size > 0) {
          const safeName = (getModel().name || 'flowsim').replace(/[^\w\u4e00-\u9fa5-]+/g, '_');
          triggerBlobDownload(blob, `${safeName}_screen_record.webm`);
        }
        displayStreamRef.current?.getTracks().forEach((t) => t.stop());
        displayStreamRef.current = null;
        displayRecRef.current = null;
        setStatus('idle');
      };

      displayStreamRef.current = stream;
      displayRecRef.current = recorder;
      recorder.start(400);
      setMode('screen');
      setElapsedSec(0);
      setStatus('recording');
    } catch {
      setErrorMsg('屏幕共享权限被取消或受当前容器限制，建议使用“画布高清录制”。');
    }
  };

  const handleTogglePause = () => {
    if (status === 'recording') {
      if (mode === 'canvas') {
        canvasRecRef.current?.pause();
      } else if (displayRecRef.current?.state === 'recording') {
        displayRecRef.current.pause();
      }
      setStatus('paused');
    } else if (status === 'paused') {
      if (mode === 'canvas') {
        canvasRecRef.current?.resume();
      } else if (displayRecRef.current?.state === 'paused') {
        displayRecRef.current.resume();
      }
      setStatus('recording');
    }
  };

  const handleStopAndSave = async () => {
    if (mode === 'canvas' && canvasRecRef.current) {
      const blob = await canvasRecRef.current.stop();
      canvasRecRef.current = null;
      const safeName = (getModel().name || 'flowsim').replace(/[^\w\u4e00-\u9fa5-]+/g, '_');
      triggerBlobDownload(blob, `${safeName}_canvas_sim.webm`);
      setStatus('idle');
      return;
    }
    if (mode === 'screen' && displayRecRef.current) {
      if (displayRecRef.current.state !== 'inactive') {
        displayRecRef.current.stop();
      } else {
        setStatus('idle');
      }
    }
  };

  if (status !== 'idle') {
    return (
      <div className="flex items-center gap-1 bg-rose-50 border border-rose-200 rounded px-2 h-7 shrink-0">
        <span
          aria-hidden="true"
          className={`w-2 h-2 rounded-full ${
            status === 'recording' ? 'bg-rose-600' : 'bg-amber-500'
          }`}
        />
        <span className="text-[11px] font-mono tabular-nums text-rose-800 font-semibold">
          {formatTimer(elapsedSec)}
        </span>
        <button
          type="button"
          onClick={handleTogglePause}
          title={status === 'recording' ? '暂停录制' : '继续录制'}
          className="p-0.5 text-slate-700 hover:text-slate-900 cursor-pointer"
        >
          {status === 'recording' ? (
            <Pause className="w-3 h-3" />
          ) : (
            <Play className="w-3 h-3" />
          )}
        </button>
        <button
          type="button"
          onClick={() => void handleStopAndSave()}
          title="停止录制并下载 WebM 视频"
          className="px-1.5 py-0.5 text-[10px] font-medium bg-rose-600 hover:bg-rose-700 text-white rounded flex items-center gap-1 cursor-pointer whitespace-nowrap"
        >
          <Square className="w-2.5 h-2.5 fill-current" />
          <span>保存视频</span>
        </button>
      </div>
    );
  }

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={() => {
          setErrorMsg('');
          setMenuOpen((v) => !v);
        }}
        title="录制仿真运行过程视频 (WebM)"
        className="h-7 px-2.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
      >
        <Video className="w-3.5 h-3.5 text-rose-600" />
        <span>录屏</span>
      </button>

      {menuOpen && (
        <div className="absolute right-0 top-8 z-50 w-64 bg-white border border-slate-200 rounded-lg shadow-xl p-2 space-y-1.5">
          <div className="px-1.5 py-1 text-[11px] font-semibold text-slate-800 border-b border-slate-100">
            选择仿真录屏模式 (.webm)
          </div>
          <button
            type="button"
            onClick={handleStartCanvasRecord}
            className="w-full text-left px-2 py-1.5 rounded hover:bg-blue-50 text-xs text-slate-800 flex items-start gap-2 cursor-pointer"
          >
            <Video className="w-3.5 h-3.5 text-blue-600 mt-0.5 shrink-0" />
            <div>
              <div className="font-medium">画布高清录制 (推荐)</div>
              <div className="text-[10px] text-slate-500">
                1280×720 流畅录制拓扑动画与实时时钟
              </div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => void handleStartScreenRecord()}
            className="w-full text-left px-2 py-1.5 rounded hover:bg-slate-50 text-xs text-slate-800 flex items-start gap-2 cursor-pointer"
          >
            <Monitor className="w-3.5 h-3.5 text-slate-600 mt-0.5 shrink-0" />
            <div>
              <div className="font-medium">浏览器屏幕/窗口录制</div>
              <div className="text-[10px] text-slate-500">
                调用系统窗口录制整个面板界面
              </div>
            </div>
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="absolute right-0 top-8 z-50 w-64 bg-rose-50 border border-rose-200 rounded-md shadow-md p-2 text-[11px] text-rose-700 flex items-start justify-between gap-2">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            className="text-rose-500 hover:text-rose-800 font-bold cursor-pointer"
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
