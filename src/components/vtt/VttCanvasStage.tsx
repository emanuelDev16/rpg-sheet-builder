import React, { useEffect, useRef, useState } from 'react';
import type { TranslateFn } from '../../core/i18n';
import {
  measureGridDistance, screenToWorld, snapWorldToGrid, worldToScreen, zoomCameraAtPoint,
} from '../../core/vtt/camera';
import type { VttCamera, VttPoint, VttScene } from '../../core/vtt/types';
import type { ThemeMode } from '../../utils/theme';

export type VttTool = 'select' | 'pan' | 'ruler';

export interface VttCanvasStageProps {
  scene: VttScene;
  backgroundUrl?: string;
  camera: VttCamera;
  tool: VttTool;
  snapToGrid: boolean;
  selectedTokenId: string | null;
  theme: ThemeMode;
  t: TranslateFn;
  onCameraChange: (next: VttCamera) => void;
  onSelectToken: (tokenId: string | null) => void;
  onMoveToken: (tokenId: string, x: number, y: number) => void;
}

type DragState =
  | { mode: 'pan'; sx: number; sy: number; cx: number; cy: number }
  | { mode: 'token'; tokenId: string; ox: number; oy: number }
  | { mode: 'ruler'; start: VttPoint }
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
  onCameraChange, onSelectToken, onMoveToken,
}) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<DragState>(null);
  const bgImgRef = useRef<HTMLImageElement | null>(null);
  const camRef = useRef(camera); camRef.current = camera;
  const onCamRef = useRef(onCameraChange); onCamRef.current = onCameraChange;
  const [size, setSize] = useState({ width: 800, height: 600 });
  const [ruler, setRuler] = useState<{ start: VttPoint; end: VttPoint } | null>(null);
  const [bgTick, setBgTick] = useState(0);

  useEffect(() => { if (tool !== 'ruler') setRuler(null); }, [tool]);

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

      if (ruler) {
        const a = worldToScreen(ruler.start.x, ruler.start.y, camera), b = worldToScreen(ruler.end.x, ruler.end.y, camera);
        ctx.strokeStyle = pal.ruler; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [scene, camera, selectedTokenId, theme, ruler, size, bgTick]);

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
    if (e.button === 1 || tool === 'pan') { e.preventDefault(); capture(); dragRef.current = { mode: 'pan', sx, sy, cx: camera.x, cy: camera.y }; return; }
    if (tool === 'ruler') {
      const raw = screenToWorld(sx, sy, camera), start = snapToGrid ? snapWorldToGrid(raw.x, raw.y, scene.gridSize, 1) : raw;
      capture(); dragRef.current = { mode: 'ruler', start }; setRuler({ start, end: start }); return;
    }
    const hit = [...scene.tokens].reverse().find((tok) => { const sc = worldToScreen(tok.x, tok.y, camera); return Math.hypot(sx - sc.x, sy - sc.y) <= Math.max(12, (tok.sizeCells * scene.gridSize * camera.zoom) / 2); });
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
    else { const raw = screenToWorld(sx, sy, camera); setRuler({ start: d.start, end: snapToGrid ? snapWorldToGrid(raw.x, raw.y, scene.gridSize, 1) : raw }); }
  };

  const rulerMetrics = ruler ? measureGridDistance(ruler.start.x, ruler.start.y, ruler.end.x, ruler.end.y, scene.gridSize, scene.unitsPerCell) : null;
  const cursorCls = tool === 'pan' ? 'cursor-grab' : tool === 'ruler' ? 'cursor-crosshair' : 'cursor-default';

  return (
    <div ref={wrapRef} className="vtt-stage-wrap">
      <canvas ref={canvasRef} data-testid="vtt-canvas" aria-label={t('vtt.canvasAria', { count: scene.tokens.length })} className={`vtt-canvas ${cursorCls}`}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={() => { dragRef.current = null; }} onPointerCancel={() => { dragRef.current = null; }} />
      {rulerMetrics && (
        <div role="status" aria-live="polite" data-testid="vtt-ruler-readout" className="vtt-ruler-badge">
          {t('vtt.rulerLabel', { units: Math.round(rulerMetrics.units), unitLabel: scene.unitLabel, cells: rulerMetrics.cells.toFixed(1) })}
        </div>
      )}
    </div>
  );
};
