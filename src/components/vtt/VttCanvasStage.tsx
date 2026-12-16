import React, { useEffect, useRef, useState } from 'react';
import type { TranslateFn } from '../../core/i18n';
import {
  measurePolylineDistance, screenToWorld, snapRulerPoint, worldToScreen, zoomCameraAtPoint,
} from '../../core/vtt/camera';
import type { VttFogOfWarState, VttFogOp } from '../../core/vtt/fogOfWar';
import { getTokenConditionDef, isValidTokenConditionId, type VttTokenConditionTone } from '../../core/vtt/tokenConditions';
import type { VttCamera, VttPingEvent, VttPoint, VttRulerSnapMode, VttScene, VttToken, VttTokenConditionId } from '../../core/vtt/types';
import { getCyberpunkRangeBand, getVttSystemProfile, type CyberpunkRangeBand } from '../../core/vtt/vttSystemRules';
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
  rulerSnapMode?: VttRulerSnapMode;
  clearRulerSignal?: number;
  pings?: VttPingEvent[];
  onCameraChange: (next: VttCamera) => void;
  onSelectToken: (tokenId: string | null) => void;
  onMoveToken: (tokenId: string, x: number, y: number) => void;
  onCommitFogOp?: (op: VttFogOp) => void;
  onPing?: (x: number, y: number) => void;
}

type ActiveRuler = { waypoints: VttPoint[]; current: VttPoint; isQuick: boolean };

type DragState =
  | { mode: 'pan'; sx: number; sy: number; cx: number; cy: number }
  | { mode: 'token'; tokenId: string; ox: number; oy: number }
  | { mode: 'ruler'; isQuick: boolean }
  | { mode: 'fog'; start: VttPoint; end: VttPoint }
  | null;

const TONE_FILLS: Record<'light' | 'dark', Record<VttTokenConditionTone, string>> = {
  light: { danger: '#B91C1C', warn: '#B45309', info: '#1D4ED8', neutral: '#374151' },
  dark: { danger: '#DC2626', warn: '#D97706', info: '#2563EB', neutral: '#4B5563' },
};

function drawTokenConditionBadges(
  ctx: CanvasRenderingContext2D,
  sc: VttPoint,
  r: number,
  conditions: readonly VttTokenConditionId[] | undefined,
  theme: ThemeMode,
): void {
  const valid = (conditions ?? []).filter(isValidTokenConditionId);
  if (valid.length === 0) return;
  const items: Array<{ glyph: string; tone: VttTokenConditionTone }> = valid
    .slice(0, 4)
    .map((id) => { const d = getTokenConditionDef(id); return { glyph: d.glyph, tone: d.tone }; });
  if (valid.length > 4) items.push({ glyph: `+${valid.length - 4}`, tone: 'neutral' });
  const spacing = 17, br = 8, by = sc.y + r - 5;
  const startX = sc.x - ((items.length - 1) * spacing) / 2;
  ctx.shadowBlur = 0; ctx.shadowColor = 'transparent';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  items.forEach((item, idx) => {
    const bx = startX + idx * spacing;
    ctx.fillStyle = theme === 'eink' ? '#FFFFFF' : TONE_FILLS[theme][item.tone];
    ctx.strokeStyle = theme === 'eink' ? '#0B0B0B' : (theme === 'dark' ? '#EDE6DC' : '#FFFFFF');
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = theme === 'eink' ? '#0B0B0B' : '#FFFFFF';
    ctx.font = item.glyph.startsWith('+') ? 'bold 9px monospace' : 'bold 10px monospace';
    ctx.fillText(item.glyph, bx, by);
  });
}

const formatRulerUnits = (units: number, unitsPerCell: number): number =>
  (Number.isInteger(unitsPerCell) ? Math.round(units) : Math.round(units * 10) / 10);

const toCyberpunkMeters = (totalUnits: number, totalCells: number, unitLabel: string): number =>
  (unitLabel === 'm' ? totalUnits : unitLabel === 'ft' ? totalUnits * 0.3048 : totalCells * 2);

function resolveTokenDefenseBadge(tok: VttToken, systemId: VttScene['systemId'], t: TranslateFn): string | null {
  if ((systemId === 'dnd5e' || !systemId || systemId === 'generic') && typeof tok.ac === 'number' && Number.isFinite(tok.ac) && tok.ac >= 0) {
    return `${t('vtt.badge.ac')} ${Math.round(tok.ac)}`;
  }
  if ((systemId === 'cyberpunk' || !systemId || systemId === 'generic') && typeof tok.sp === 'number' && Number.isFinite(tok.sp) && tok.sp >= 0) {
    return `${t('vtt.badge.sp')} ${Math.round(tok.sp)}`;
  }
  return null;
}

function drawTokenDefenseBadge(ctx: CanvasRenderingContext2D, sc: VttPoint, r: number, text: string, theme: ThemeMode): void {
  ctx.shadowBlur = 0; ctx.shadowColor = 'transparent';
  ctx.font = 'bold 9px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const pw = Math.max(26, text.length * 6 + 8), px = sc.x + r * 0.72, py = sc.y - r * 0.72;
  ctx.fillStyle = theme === 'eink' ? '#FFFFFF' : (theme === 'dark' ? '#1C1916' : '#F8F1E7');
  ctx.strokeStyle = theme === 'eink' ? '#0B0B0B' : (theme === 'dark' ? '#EDE6DC' : '#0B0B0B');
  ctx.lineWidth = 1.5;
  ctx.fillRect(px - pw / 2, py - 8, pw, 16);
  ctx.strokeRect(px - pw / 2, py - 8, pw, 16);
  ctx.fillStyle = theme === 'eink' ? '#0B0B0B' : (theme === 'dark' ? '#F4EFE8' : '#0B0B0B');
  ctx.fillText(text, px, py);
}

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
  isGmView = true, fogMode = 'reveal', fogShape = 'rect', rulerSnapMode = 'center', clearRulerSignal = 0, pings = [],
  onCameraChange, onSelectToken, onMoveToken, onCommitFogOp, onPing,
}) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fogCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pingSeenAtRef = useRef(new Map<string, number>());
  const dragRef = useRef<DragState>(null);
  const rulerRef = useRef<ActiveRuler | null>(null);
  const bgImgRef = useRef<HTMLImageElement | null>(null);
  const camRef = useRef(camera); camRef.current = camera;
  const onCamRef = useRef(onCameraChange); onCamRef.current = onCameraChange;
  const [size, setSize] = useState({ width: 800, height: 600 });
  const [ruler, setRuler] = useState<ActiveRuler | null>(null);
  const [fogPreview, setFogPreview] = useState<{ start: VttPoint; end: VttPoint } | null>(null);
  const [pingNow, setPingNow] = useState(0);
  const [bgTick, setBgTick] = useState(0);

  const updateRuler = (next: ActiveRuler | null) => { rulerRef.current = next; setRuler(next); };
  const dropWaypoint = () => {
    const cur = rulerRef.current;
    if (!cur || dragRef.current?.mode !== 'ruler') return;
    const last = cur.waypoints[cur.waypoints.length - 1];
    if (last && last.x === cur.current.x && last.y === cur.current.y) return;
    updateRuler({ ...cur, waypoints: [...cur.waypoints, cur.current] });
  };

  useEffect(() => {
    if (tool !== 'ruler' && rulerRef.current && !rulerRef.current.isQuick) updateRuler(null);
  }, [tool]);
  useEffect(() => {
    if (clearRulerSignal <= 0) return;
    if (dragRef.current?.mode === 'ruler') dragRef.current = null;
    updateRuler(null);
  }, [clearRulerSignal]);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.code === 'Space' || e.key === ' ') && dragRef.current?.mode === 'ruler') {
        e.preventDefault();
        dropWaypoint();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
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
        drawTokenConditionBadges(ctx, sc, r, tok.conditions, theme);
        const defBadge = resolveTokenDefenseBadge(tok, scene.systemId, t);
        if (defBadge) drawTokenDefenseBadge(ctx, sc, r, defBadge, theme);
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
        const pts = [...ruler.waypoints, ruler.current];
        const scPts = pts.map((p) => worldToScreen(p.x, p.y, camera));
        ctx.save();
        ctx.strokeStyle = pal.ruler; ctx.lineWidth = 2.5;
        ctx.beginPath();
        scPts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.stroke();
        for (let i = 0; i < scPts.length - 1; i += 1) {
          ctx.fillStyle = pal.ruler; ctx.beginPath(); ctx.arc(scPts[i].x, scPts[i].y, 4, 0, Math.PI * 2); ctx.fill();
        }
        const effectiveMetric = scene.distanceMetric ?? getVttSystemProfile(scene.systemId).defaultMetric;
        const poly = measurePolylineDistance(pts, scene.gridSize, scene.unitsPerCell, effectiveMetric);
        if (poly.segments.length > 1) {
          ctx.font = 'bold 10px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          poly.segments.forEach((seg, i) => {
            const a = scPts[i], b = scPts[i + 1];
            const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
            const label = `${formatRulerUnits(seg.units, scene.unitsPerCell)} ${scene.unitLabel}`;
            const pw = Math.max(30, label.length * 6.5 + 8);
            ctx.fillStyle = pal.bg; ctx.fillRect(mx - pw / 2, my - 9, pw, 18);
            ctx.strokeStyle = pal.border; ctx.lineWidth = 1; ctx.strokeRect(mx - pw / 2, my - 9, pw, 18);
            ctx.fillStyle = pal.border; ctx.fillText(label, mx, my);
          });
        }
        if (scene.systemId === 'cyberpunk' && poly.segments.length > 0) {
          const ep = scPts[scPts.length - 1];
          const band = getCyberpunkRangeBand(toCyberpunkMeters(poly.totalUnits, poly.totalCells, scene.unitLabel));
          const bandLabel = t(`vtt.cyberpunk.band.${band}`);
          const bw = Math.max(38, bandLabel.length * 6.5 + 10);
          ctx.font = 'bold 10px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillStyle = pal.bg; ctx.fillRect(ep.x - bw / 2, ep.y - 26, bw, 18);
          ctx.strokeStyle = pal.border; ctx.lineWidth = 1; ctx.strokeRect(ep.x - bw / 2, ep.y - 26, bw, 18);
          ctx.fillStyle = pal.border; ctx.fillText(bandLabel, ep.x, ep.y - 17);
        }
        ctx.restore();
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
  }, [scene, camera, selectedTokenId, theme, t, ruler, size, bgTick, isGmView, fogMode, fogShape, fogPreview, pings, pingNow]);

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
  const snapRulerPt = (sx: number, sy: number) => {
    const raw = screenToWorld(sx, sy, camera);
    return snapRulerPoint(raw.x, raw.y, scene.gridSize, rulerSnapMode);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { x: sx, y: sy } = localPt(e.clientX, e.clientY);
    const capture = () => { try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch {} };
    if (e.button === 2 && dragRef.current?.mode === 'ruler') {
      e.preventDefault();
      dropWaypoint();
      return;
    }
    if (e.button === 0 && (tool === 'ping' || e.shiftKey)) {
      e.preventDefault();
      const w = screenToWorld(sx, sy, camera);
      onPing?.(w.x, w.y);
      return;
    }
    if (e.button === 0 && e.altKey && (tool === 'select' || tool === 'pan')) {
      e.preventDefault();
      const start = snapRulerPt(sx, sy);
      capture();
      dragRef.current = { mode: 'ruler', isQuick: true };
      updateRuler({ waypoints: [start], current: start, isQuick: true });
      return;
    }
    if (e.button === 1 || (e.button === 0 && tool === 'pan')) { e.preventDefault(); capture(); dragRef.current = { mode: 'pan', sx, sy, cx: camera.x, cy: camera.y }; return; }
    if (e.button !== 0) return;
    if (tool === 'fog' && isGmView && scene.fogOfWar?.enabled) {
      const start = screenToWorld(sx, sy, camera);
      capture();
      dragRef.current = { mode: 'fog', start, end: start };
      setFogPreview({ start, end: start });
      return;
    }
    if (tool === 'ruler') {
      const start = snapRulerPt(sx, sy);
      capture(); dragRef.current = { mode: 'ruler', isQuick: false };
      updateRuler({ waypoints: [start], current: start, isQuick: false });
      return;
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
    else { const cur = rulerRef.current; if (cur) updateRuler({ ...cur, current: snapRulerPt(sx, sy) }); }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2 && dragRef.current?.mode === 'ruler') return;
    const d = dragRef.current;
    dragRef.current = null;
    if (d?.mode === 'ruler') { if (d.isQuick) updateRuler(null); return; }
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

  const effectiveMetric = scene.distanceMetric ?? getVttSystemProfile(scene.systemId).defaultMetric;
  const rulerPoints = ruler ? [...ruler.waypoints, ruler.current] : [];
  const rulerMetrics = rulerPoints.length >= 2
    ? measurePolylineDistance(rulerPoints, scene.gridSize, scene.unitsPerCell, effectiveMetric)
    : null;
  const cyberpunkBand: CyberpunkRangeBand | null = rulerMetrics && scene.systemId === 'cyberpunk'
    ? getCyberpunkRangeBand(toCyberpunkMeters(rulerMetrics.totalUnits, rulerMetrics.totalCells, scene.unitLabel))
    : null;
  const cursorCls = tool === 'pan' ? 'cursor-grab' : (tool === 'ruler' || tool === 'fog' || tool === 'ping') ? 'cursor-crosshair' : 'cursor-default';

  return (
    <div ref={wrapRef} className="vtt-stage-wrap">
      <canvas ref={canvasRef} data-testid="vtt-canvas" aria-label={t('vtt.canvasAria', { count: scene.tokens.length })} className={`vtt-canvas ${cursorCls}`}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
        onContextMenu={(e) => { if (tool === 'ruler' || dragRef.current?.mode === 'ruler') e.preventDefault(); }}
        onPointerCancel={() => { dragRef.current = null; setFogPreview(null); if (rulerRef.current?.isQuick) updateRuler(null); }} />
      {rulerMetrics && (
        <div role="status" aria-live="polite" data-testid="vtt-ruler-readout" className="vtt-ruler-badge">
          {rulerMetrics.segments.length > 1
            ? t('vtt.ruler.polylineLabel', {
              totalUnits: formatRulerUnits(rulerMetrics.totalUnits, scene.unitsPerCell),
              unitLabel: scene.unitLabel,
              totalCells: rulerMetrics.totalCells.toFixed(1),
              segments: rulerMetrics.segments.map((s) => `${formatRulerUnits(s.units, scene.unitsPerCell)}${scene.unitLabel}`).join(' + '),
            })
            : t('vtt.rulerLabel', {
              units: formatRulerUnits(rulerMetrics.totalUnits, scene.unitsPerCell),
              unitLabel: scene.unitLabel,
              cells: rulerMetrics.totalCells.toFixed(1),
            })}
          {cyberpunkBand && (
            <span data-testid="vtt-ruler-range-band">
              {' · '}
              {t('vtt.cyberpunk.rangeLabel', { band: t(`vtt.cyberpunk.band.${cyberpunkBand}`) })}
            </span>
          )}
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
