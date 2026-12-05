import React, { useEffect, useRef, useState } from 'react';
import type { TranslateFn } from '../../core/i18n';
import {
  measureGridDistance, screenToWorld, snapWorldToGrid, worldToScreen, zoomCameraAtPoint,
} from '../../core/vtt/camera';
import type { VttFogOfWarState, VttFogOp } from '../../core/vtt/fogOfWar';
import type { VttCamera, VttPingEvent, VttPoint, VttScene } from '../../core/vtt/types';
import type { ThemeMode } from '../../utils/theme';

export function isPointCoveredByFog(fog: VttFogOfWarState | undefined, x: number, y: number): boolean {
  if (!fog?.enabled) return false;
  let covered = fog.defaultCovered;
  for (const op of fog.ops) {
    if (op.shape === 'rect' && op.width !== undefined && op.height !== undefined) {
      if (x >= op.x && x <= op.x + op.width && y >= op.y && y <= op.y + op.height) covered = op.mode === 'hide';
    } else if (op.shape === 'circle' && op.radius !== undefined) {
      if (Math.hypot(x - op.x, y - op.y) <= op.radius) covered = op.mode === 'hide';
    }
  }
  return covered;
}

export type VttTool = 'select' | 'pan' | 'ruler' | 'ping' | 'fog';

export interface VttCanvasStageProps {
  scene: VttScene;
  backgroundUrl?: string;
  camera: VttCamera;
  tool: VttTool;
  snapToGrid: boolean;
  selectedTokenId: string | null;
  theme: ThemeMode;
  t: TranslateFn;
  isGmView?: boolean;
  fogMode?: 'reveal' | 'hide';
  fogShape?: 'rect' | 'circle';
  pings?: VttPingEvent[];
  onCameraChange: (next: VttCamera) => void;
  onSelectToken: (tokenId: string | null) => void;
  onMoveToken: (tokenId: string, x: number, y: number) => void;
  onCommitFogOp?: (op: VttFogOp) => void;
  onPing?: (x: number, y: number) => void;
}

type DragState =
  | { mode: 'pan'; sx: number; sy: number; cx: number; cy: number }
  | { mode: 'token'; tokenId: string; ox: number; oy: number }
  | { mode: 'ruler'; start: VttPoint }
  | { mode: 'fog'; start: VttPoint; end: VttPoint }
  | null;

const PALETTES: Record<ThemeMode, {
  bg: string; grid: string; border: string; selection: string; tokenFill: string;
  tokenText: string; hpBg: string; hpFill: string; ruler: string;
}> = {
  eink: { bg: '#FFFFFF', grid: '#0B0B0B', border: '#0B0B0B', selection: '#0B0B0B', tokenFill: '#FFFFFF', tokenText: '#0B0B0B', hpBg: '#FFFFFF', hpFill: '#0B0B0B', ruler: '#0B0B0B' },
  dark: { bg: '#12100E', grid: 'rgba(237, 230, 220, 0.18)', border: '#EDE6DC', selection: '#E05263', tokenFill: '', tokenText: '#F4EFE8', hpBg: '#1C1916', hpFill: '#4ADE80', ruler: '#E05263' },
  light: { bg: '#F8F1E7', grid: 'rgba(11, 11, 11, 0.16)', border: '#0B0B0B', selection: '#5B0F18', tokenFill: '', tokenText: '#FFFFFF', hpBg: '#EFE3D2', hpFill: '#16A34A', ruler: '#5B0F18' },
};

export const VttCanvasStage: React.FC<VttCanvasStageProps> = ({
  scene, backgroundUrl, camera, tool, snapToGrid, selectedTokenId, theme, t,
  isGmView = true, fogMode = 'reveal', fogShape = 'rect', pings = [],
  onCameraChange, onSelectToken, onMoveToken, onCommitFogOp, onPing,
}) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fogCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pingSeenAtRef = useRef(new Map<string, number>());
  const dragRef = useRef<DragState>(null);
  const bgImgRef = useRef<HTMLImageElement | null>(null);
  const camRef = useRef(camera); camRef.current = camera;
  const onCamRef = useRef(onCameraChange); onCamRef.current = onCameraChange;
  const [size, setSize] = useState({ width: 800, height: 600 });
  const [ruler, setRuler] = useState<{ start: VttPoint; end: VttPoint } | null>(null);
  const [fogPreview, setFogPreview] = useState<{ start: VttPoint; end: VttPoint } | null>(null);
  const [pingNow, setPingNow] = useState(0);
  const [bgTick, setBgTick] = useState(0);

  useEffect(() => { if (tool !== 'ruler') setRuler(null); }, [tool]);
  useEffect(() => {
    if (tool !== 'fog' || !scene.fogOfWar?.enabled) setFogPreview(null);
  }, [tool, scene.fogOfWar?.enabled]);
  useEffect(() => {
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (pings.length === 0 || theme === 'eink' || reduced) return;
    setPingNow(Date.now());
    const id = window.setInterval(() => setPingNow(Date.now()), 60);
    return () => window.clearInterval(id);
  }, [pings.length, theme]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && r.width > 0 && r.height > 0) setSize({ width: Math.round(r.width), height: Math.round(r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!backgroundUrl) { bgImgRef.current = null; setBgTick((n) => n + 1); return; }
    let cancelled = false;
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.onload = () => { if (!cancelled) { bgImgRef.current = img; setBgTick((n) => n + 1); } };
    img.onerror = () => { if (!cancelled) { bgImgRef.current = null; setBgTick((n) => n + 1); } };
    img.src = backgroundUrl;
    return () => { cancelled = true; };
  }, [backgroundUrl]);

  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      const canvas = canvasRef.current, ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      canvas.width = Math.round(size.width * dpr);
      canvas.height = Math.round(size.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const pal = PALETTES[theme];
      ctx.shadowBlur = 0; ctx.shadowColor = 'transparent';
      ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, size.width, size.height);

      const img = bgImgRef.current;
      if (img && img.naturalWidth > 0) {
        const o = worldToScreen(0, 0, camera);
        ctx.drawImage(img, o.x, o.y, img.naturalWidth * camera.zoom, img.naturalHeight * camera.zoom);
      }

      if (scene.gridVisible) {
        const tl = screenToWorld(0, 0, camera), br = screenToWorld(size.width, size.height, camera), g = scene.gridSize;
        ctx.strokeStyle = pal.grid; ctx.lineWidth = 1; ctx.beginPath();
        for (let wx = Math.floor(tl.x / g) * g; wx <= br.x; wx += g) {
          const sx = worldToScreen(wx, 0, camera).x;
          ctx.moveTo(sx, 0); ctx.lineTo(sx, size.height);
        }
        for (let wy = Math.floor(tl.y / g) * g; wy <= br.y; wy += g) {
          const sy = worldToScreen(0, wy, camera).y;
          ctx.moveTo(0, sy); ctx.lineTo(size.width, sy);
        }
        ctx.stroke();
      }

      for (const tok of scene.tokens) {
        const sc = worldToScreen(tok.x, tok.y, camera), r = Math.max(10, (tok.sizeCells * scene.gridSize * camera.zoom) / 2);
        ctx.save();
        if (tok.isHidden) ctx.globalAlpha = 0.55;
        if (tok.id === selectedTokenId) {
          ctx.strokeStyle = pal.selection; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(sc.x, sc.y, r + 5, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.fillStyle = pal.tokenFill || tok.color; ctx.strokeStyle = pal.border; ctx.lineWidth = 2;
        if (tok.isHidden) ctx.setLineDash([4, 3]);
        ctx.beginPath(); ctx.arc(sc.x, sc.y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = pal.tokenText; ctx.font = 'bold 12px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(tok.label || tok.name.slice(0, 2).toUpperCase(), sc.x, sc.y);
        if (tok.hpMax !== undefined && tok.hpMax > 0) {
          const cur = Math.max(0, Math.min(tok.hpMax, tok.hpCurrent ?? tok.hpMax)), bw = Math.max(28, r * 1.6);
          ctx.fillStyle = pal.hpBg; ctx.fillRect(sc.x - bw / 2, sc.y - r - 11, bw, 5);
          ctx.fillStyle = pal.hpFill; ctx.fillRect(sc.x - bw / 2, sc.y - r - 11, bw * (cur / tok.hpMax), 5);
          ctx.strokeStyle = pal.border; ctx.lineWidth = 1; ctx.strokeRect(sc.x - bw / 2, sc.y - r - 11, bw, 5);
        }
        ctx.fillStyle = pal.border; ctx.font = 'bold 11px sans-serif'; ctx.fillText(tok.name, sc.x, sc.y + r + 11);
        ctx.restore();
      }

      const fog = scene.fogOfWar;
      if (fog?.enabled) {
        const fogCanvas = (fogCanvasRef.current ??= document.createElement('canvas'));
        if (fogCanvas.width !== canvas.width || fogCanvas.height !== canvas.height) {
          fogCanvas.width = canvas.width;
          fogCanvas.height = canvas.height;
        }
        const fctx = fogCanvas.getContext('2d');
        if (fctx) {
          fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          fctx.clearRect(0, 0, size.width, size.height);
          fctx.shadowBlur = 0; fctx.shadowColor = 'transparent';
          if (fog.defaultCovered) {
            fctx.globalCompositeOperation = 'source-over';
            fctx.fillStyle = '#0B0B0B';
            fctx.fillRect(0, 0, size.width, size.height);
          }
          fctx.setTransform(camera.zoom * dpr, 0, 0, camera.zoom * dpr, -camera.x * camera.zoom * dpr, -camera.y * camera.zoom * dpr);
          for (const op of fog.ops) {
            fctx.globalCompositeOperation = op.mode === 'reveal' ? 'destination-out' : 'source-over';
            fctx.fillStyle = '#0B0B0B';
            if (op.shape === 'rect' && op.width !== undefined && op.height !== undefined) {
              fctx.fillRect(op.x, op.y, op.width, op.height);
            } else if (op.shape === 'circle' && op.radius !== undefined) {
              fctx.beginPath(); fctx.arc(op.x, op.y, op.radius, 0, Math.PI * 2); fctx.fill();
            }
          }
          fctx.setTransform(1, 0, 0, 1, 0, 0);
          fctx.globalCompositeOperation = 'source-over';
          ctx.save();
          ctx.globalAlpha = isGmView ? 0.55 : 1.0;
          ctx.drawImage(fogCanvas, 0, 0, size.width, size.height);
          ctx.restore();
        }
      }

      if (fogPreview && isGmView && fog?.enabled) {
        ctx.save();
        ctx.setLineDash([6, 4]);
        ctx.lineWidth = 2;
        ctx.strokeStyle = fogMode === 'reveal' ? pal.selection : pal.border;
        if (fogShape === 'rect') {
          const a = worldToScreen(fogPreview.start.x, fogPreview.start.y, camera);
          const b = worldToScreen(fogPreview.end.x, fogPreview.end.y, camera);
          ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        } else {
          const c = worldToScreen(fogPreview.start.x, fogPreview.start.y, camera);
          const dist = Math.hypot(fogPreview.end.x - fogPreview.start.x, fogPreview.end.y - fogPreview.start.y);
          const r = Math.min(2000, Math.max(5, dist < 5 ? scene.gridSize : dist)) * camera.zoom;
          ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.restore();
      }

      if (ruler) {
        const a = worldToScreen(ruler.start.x, ruler.start.y, camera), b = worldToScreen(ruler.end.x, ruler.end.y, camera);
        ctx.strokeStyle = pal.ruler; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }

      const activeIds = new Set(pings.map((p) => p.id));
      for (const id of pingSeenAtRef.current.keys()) { if (!activeIds.has(id)) pingSeenAtRef.current.delete(id); }
      for (const ping of pings) {
        const sc = worldToScreen(ping.x, ping.y, camera);
        ctx.save();
        if (theme === 'eink') {
          ctx.strokeStyle = '#0B0B0B'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(sc.x, sc.y, 24, 0, Math.PI * 2); ctx.stroke();
          ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sc.x, sc.y, 20, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = '#0B0B0B'; ctx.beginPath(); ctx.arc(sc.x, sc.y, 4, 0, Math.PI * 2); ctx.fill();
        } else {
          let seenAt = pingSeenAtRef.current.get(ping.id);
          if (seenAt === undefined) { seenAt = Date.now(); pingSeenAtRef.current.set(ping.id, seenAt); }
          const elapsed = Math.max(0, (pingNow || Date.now()) - seenAt);
          const phase = (elapsed % 1250) / 1250;
          ctx.strokeStyle = ping.color; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(sc.x, sc.y, 16, 0, Math.PI * 2); ctx.stroke();
          ctx.save();
          ctx.globalAlpha = Math.max(0.15, 0.85 * (1 - phase));
          ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sc.x, sc.y, 12 + phase * 24, 0, Math.PI * 2); ctx.stroke();
          ctx.restore();
          ctx.fillStyle = ping.color; ctx.strokeStyle = pal.border; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(sc.x, sc.y, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const tw = Math.max(36, ping.actorName.length * 7 + 12);
        ctx.fillStyle = pal.bg; ctx.fillRect(sc.x - tw / 2, sc.y - 39, tw, 18);
        ctx.strokeStyle = pal.border; ctx.lineWidth = 1; ctx.strokeRect(sc.x - tw / 2, sc.y - 39, tw, 18);
        ctx.fillStyle = pal.border; ctx.fillText(ping.actorName, sc.x, sc.y - 30);
        ctx.restore();
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [scene, camera, selectedTokenId, theme, ruler, size, bgTick, isGmView, fogMode, fogShape, fogPreview, pings, pingNow]);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      onCamRef.current(zoomCameraAtPoint(camRef.current, e.clientX - r.left, e.clientY - r.top, camRef.current.zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const localPt = (cx: number, cy: number) => { const r = canvasRef.current?.getBoundingClientRect(); return { x: cx - (r?.left ?? 0), y: cy - (r?.top ?? 0) }; };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { x: sx, y: sy } = localPt(e.clientX, e.clientY);
    const capture = () => { try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch {} };
    if (e.button === 0 && (tool === 'ping' || e.shiftKey)) {
      e.preventDefault();
      const w = screenToWorld(sx, sy, camera);
      onPing?.(w.x, w.y);
      return;
    }
    if (e.button === 1 || tool === 'pan') { e.preventDefault(); capture(); dragRef.current = { mode: 'pan', sx, sy, cx: camera.x, cy: camera.y }; return; }
    if (tool === 'fog' && isGmView && scene.fogOfWar?.enabled) {
      const start = screenToWorld(sx, sy, camera);
      capture();
      dragRef.current = { mode: 'fog', start, end: start };
      setFogPreview({ start, end: start });
      return;
    }
    if (tool === 'ruler') {
      const raw = screenToWorld(sx, sy, camera), start = snapToGrid ? snapWorldToGrid(raw.x, raw.y, scene.gridSize, 1) : raw;
      capture(); dragRef.current = { mode: 'ruler', start }; setRuler({ start, end: start }); return;
    }
    const hit = [...scene.tokens].reverse().find((tok) => {
      if (!isGmView && isPointCoveredByFog(scene.fogOfWar, tok.x, tok.y)) return false;
      const sc = worldToScreen(tok.x, tok.y, camera);
      return Math.hypot(sx - sc.x, sy - sc.y) <= Math.max(12, (tok.sizeCells * scene.gridSize * camera.zoom) / 2);
    });
    if (hit) {
      onSelectToken(hit.id); capture();
      const w = screenToWorld(sx, sy, camera);
      dragRef.current = { mode: 'token', tokenId: hit.id, ox: w.x - hit.x, oy: w.y - hit.y };
    } else onSelectToken(null);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => { const d = dragRef.current; if (!d) return;
    const { x: sx, y: sy } = localPt(e.clientX, e.clientY);
    if (d.mode === 'pan') onCameraChange({ ...camera, x: d.cx - (sx - d.sx) / camera.zoom, y: d.cy - (sy - d.sy) / camera.zoom });
    else if (d.mode === 'token') { const w = screenToWorld(sx, sy, camera); onMoveToken(d.tokenId, w.x - d.ox, w.y - d.oy); }
    else if (d.mode === 'fog') { const end = screenToWorld(sx, sy, camera); d.end = end; setFogPreview({ start: d.start, end }); }
    else { const raw = screenToWorld(sx, sy, camera); setRuler({ start: d.start, end: snapToGrid ? snapWorldToGrid(raw.x, raw.y, scene.gridSize, 1) : raw }); }
  };

  const onPointerUp = () => {
    const d = dragRef.current;
    dragRef.current = null;
    if (d?.mode !== 'fog') return;
    setFogPreview(null);
    const id = `fog-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    if (fogShape === 'rect') {
      const width = Math.min(4000, Math.abs(d.end.x - d.start.x)), height = Math.min(4000, Math.abs(d.end.y - d.start.y));
      if (width >= 5 && height >= 5) onCommitFogOp?.({ id, mode: fogMode, shape: 'rect', x: Math.min(d.start.x, d.end.x), y: Math.min(d.start.y, d.end.y), width, height });
      return;
    }
    const dist = Math.hypot(d.end.x - d.start.x, d.end.y - d.start.y);
    const radius = Math.min(2000, Math.max(5, dist < 5 ? scene.gridSize : dist));
    onCommitFogOp?.({ id, mode: fogMode, shape: 'circle', x: d.start.x, y: d.start.y, radius });
  };

  const rulerMetrics = ruler ? measureGridDistance(ruler.start.x, ruler.start.y, ruler.end.x, ruler.end.y, scene.gridSize, scene.unitsPerCell) : null;
  const cursorCls = tool === 'pan' ? 'cursor-grab' : (tool === 'ruler' || tool === 'fog' || tool === 'ping') ? 'cursor-crosshair' : 'cursor-default';

  return (
    <div ref={wrapRef} className="vtt-stage-wrap">
      <canvas ref={canvasRef} data-testid="vtt-canvas" aria-label={t('vtt.canvasAria', { count: scene.tokens.length })} className={`vtt-canvas ${cursorCls}`}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => { dragRef.current = null; setFogPreview(null); }} />
      {rulerMetrics && (
        <div role="status" aria-live="polite" data-testid="vtt-ruler-readout" className="vtt-ruler-badge">
          {t('vtt.rulerLabel', { units: Math.round(rulerMetrics.units), unitLabel: scene.unitLabel, cells: rulerMetrics.cells.toFixed(1) })}
        </div>
      )}
      {pings.length > 0 && (
        <div role="status" aria-live="polite" data-testid="vtt-ping-status" className="sr-only">
          {t('vtt.ping.announced', { actor: pings[pings.length - 1].actorName })}
        </div>
      )}
    </div>
  );
};
