import { useEffect, useRef, useState } from 'react';
import { playDiceImpact } from '../../core/diceAudio';
import {
  createDiceSimulation, settleDiceSimulation, stepDiceSimulation,
  type DiceBody, type DiceSimSpeed, type DiceSimulation, type DiceViewport,
} from '../../core/diceCanvasPhysics';
import type { DiceVisualEvent, DiceVisualSides } from '../../core/diceVisualEvent';
import type { TranslateFn } from '../../core/i18n';
import { shouldEnableMotion } from '../../utils/motionPreferences';
import type { ThemeMode } from '../../utils/theme';
import { DiceRollVerdictCard } from './DiceRollVerdictCard';

export interface DiceRollCanvasOverlayProps {
  event: DiceVisualEvent | null; theme: ThemeMode; diceAnimationEnabled: boolean;
  t: TranslateFn; onDismiss: () => void; speed?: DiceSimSpeed;
}

const AUTO_DISMISS_MS = 2400;
interface DicePalette {
  isEink: boolean; fill: string; stroke: string; text: string;
  hungerFill: string; hungerStroke: string; hungerText: string; explodedStroke: string; shadow: string | null;
}
const PALETTES: Record<ThemeMode, DicePalette> = {
  eink: { isEink: true, fill: '#F8F8F8', stroke: '#1A1A1A', text: '#1A1A1A', hungerFill: '#1A1A1A', hungerStroke: '#FFFFFF', hungerText: '#FFFFFF', explodedStroke: '#1A1A1A', shadow: null },
  dark: { isEink: false, fill: '#1C1916', stroke: '#EDE6DC', text: '#F4EFE8', hungerFill: '#B81D2D', hungerStroke: '#FF7A88', hungerText: '#FFFDF9', explodedStroke: '#D94858', shadow: 'rgba(0, 0, 0, 0.45)' },
  light: { isEink: false, fill: '#FFFDF9', stroke: '#0B0B0B', text: '#0B0B0B', hungerFill: '#7A0C18', hungerStroke: '#3A040A', hungerText: '#FFFDF9', explodedStroke: '#5B0F18', shadow: 'rgba(11, 11, 11, 0.28)' },
};

function tracePoly(ctx: CanvasRenderingContext2D, sides: number, r: number, offset: number): void {
  ctx.beginPath();
  for (let i = 0; i < sides; i += 1) {
    const a = offset + (i * Math.PI * 2) / sides;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
}

function traceDieShape(ctx: CanvasRenderingContext2D, sides: DiceVisualSides, r: number): void {
  if (sides === 4) return tracePoly(ctx, 3, r * 1.08, -Math.PI / 2);
  if (sides === 6) return tracePoly(ctx, 4, r * 1.06, -Math.PI / 4);
  if (sides === 8) return tracePoly(ctx, 4, r * 1.05, -Math.PI / 2);
  if (sides === 10) {
    ctx.beginPath(); ctx.moveTo(0, -r * 1.06); ctx.lineTo(r * 0.78, -r * 0.1);
    ctx.lineTo(0, r * 1.06); ctx.lineTo(-r * 0.78, -r * 0.1); ctx.closePath(); return;
  }
  tracePoly(ctx, sides === 12 ? 5 : 6, r * 1.04, -Math.PI / 2);
}

function drawDieBody(ctx: CanvasRenderingContext2D, b: DiceBody, p: DicePalette): void {
  ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.angle); ctx.scale(b.scaleZ, b.scaleZ);
  if (b.isDiscarded) ctx.globalAlpha = 0.42;
  if (p.shadow) {
    ctx.shadowColor = p.shadow; ctx.shadowBlur = Math.max(4, (b.scaleZ - 0.85) * 14);
    ctx.shadowOffsetX = 2; ctx.shadowOffsetY = Math.max(2, (b.scaleZ - 0.9) * 10);
  }
  traceDieShape(ctx, b.sides, b.radius);
  ctx.fillStyle = b.isHunger ? p.hungerFill : p.fill; ctx.fill();
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
  ctx.lineWidth = b.isExploded ? 2.6 : 2;
  ctx.strokeStyle = b.isHunger ? (p.isEink ? '#1A1A1A' : p.hungerStroke) : b.isExploded ? p.explodedStroke : p.stroke;
  ctx.stroke();
  if (p.isEink && b.isHunger) { traceDieShape(ctx, b.sides, b.radius * 0.78); ctx.lineWidth = 1.75; ctx.strokeStyle = '#FFFFFF'; ctx.stroke(); }
  ctx.fillStyle = b.isHunger ? p.hungerText : p.text; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (p.isEink && b.isHunger) { ctx.font = `700 ${Math.max(8, Math.round(b.radius * 0.36))}px monospace`; ctx.fillText('H', 0, -b.radius * 0.48); }
  ctx.font = `700 ${Math.max(11, Math.round(b.radius * 0.72))}px monospace`;
  ctx.fillText(String(b.displayValue), 0, b.sides === 4 ? b.radius * 0.16 : p.isEink && b.isHunger ? b.radius * 0.12 : 0.5);
  if (b.isDiscarded) { ctx.beginPath(); ctx.moveTo(-b.radius * 0.55, b.radius * 0.55); ctx.lineTo(b.radius * 0.55, -b.radius * 0.55); ctx.lineWidth = 2; ctx.strokeStyle = p.stroke; ctx.stroke(); }
  ctx.restore();
}

function drawSim(ctx: CanvasRenderingContext2D, sim: DiceSimulation, palette: DicePalette, dpr: number): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, sim.viewport.width, sim.viewport.height);
  for (const body of sim.bodies) if (body.spawned) drawDieBody(ctx, body, palette);
}

function syncCanvasSize(canvas: HTMLCanvasElement): { viewport: DiceViewport; dpr: number } {
  const rect = canvas.getBoundingClientRect();
  const width = rect.width > 0 ? Math.round(rect.width) : 360;
  const height = rect.height > 0 ? Math.round(rect.height) : 220;
  const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
  if (canvas.width !== Math.round(width * dpr)) canvas.width = Math.round(width * dpr);
  if (canvas.height !== Math.round(height * dpr)) canvas.height = Math.round(height * dpr);
  return { viewport: { width, height }, dpr };
}

/** Lazy-loaded 2D canvas overlay with physics settle, E-Ink static fallback, and verdict card. */
export default function DiceRollCanvasOverlay({
  event, theme, diceAnimationEnabled, t, onDismiss, speed = 'normal',
}: DiceRollCanvasOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const simRef = useRef<DiceSimulation | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const [settledEventId, setSettledEventId] = useState<string | null>(null);
  const motionEnabled = shouldEnableMotion(theme, diceAnimationEnabled);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      const sim = simRef.current; const ctx = canvas.getContext('2d');
      if (!sim || !ctx) return;
      const { viewport, dpr } = syncCanvasSize(canvas);
      sim.viewport = viewport;
      if (sim.done) settleDiceSimulation(sim);
      drawSim(ctx, sim, PALETTES[theme], dpr);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [theme]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!event || !canvas) return;
    let cancelled = false; let rafId: number | null = null;
    let dismissTimer: ReturnType<typeof setTimeout> | null = null; let lastTs: number | null = null;
    const stop = () => {
      cancelled = true;
      if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
      if (dismissTimer !== null) { clearTimeout(dismissTimer); dismissTimer = null; }
    };
    stopRef.current = stop;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229 || e.key !== 'Escape') return;
      e.preventDefault(); stop(); onDismissRef.current();
    };
    window.addEventListener('keydown', handleKeyDown);
    const palette = PALETTES[theme];
    const { viewport, dpr } = syncCanvasSize(canvas);
    const ctx = canvas.getContext('2d');
    const sim = createDiceSimulation(event, viewport, speed);
    simRef.current = sim;
    const finish = () => {
      if (cancelled) return;
      rafId = null; setSettledEventId(event.id);
      playDiceImpact({ isCritical: event.isCritical, isFumble: event.isFumble });
      dismissTimer = setTimeout(() => { if (!cancelled) onDismissRef.current(); }, AUTO_DISMISS_MS);
    };
    if (!motionEnabled || sim.done) {
      settleDiceSimulation(sim); if (ctx) drawSim(ctx, sim, palette, dpr); finish();
    } else {
      setSettledEventId(null);
      const tick = (ts: number) => {
        if (cancelled) return;
        const dt = lastTs === null ? 16 : Math.min(100, Math.max(0, ts - lastTs));
        lastTs = ts; stepDiceSimulation(sim, dt);
        if (ctx) drawSim(ctx, sim, palette, dpr);
        if (sim.done) finish(); else rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    }
    return () => {
      stop(); if (stopRef.current === stop) stopRef.current = null;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [event, motionEnabled, theme, speed]);

  if (!event) return null;
  const dismissNow = () => { stopRef.current?.(); onDismissRef.current(); };
  return (
    <div
      className="dice-overlay-root z-[var(--z-popover)] no-print print:hidden"
      data-testid="dice-roll-overlay" data-motion={motionEnabled ? 'on' : 'off'}
      onClick={dismissNow} role="presentation"
    >
      <canvas ref={canvasRef} className="dice-overlay-canvas" aria-hidden="true" />
      <div role="status" aria-live="polite" aria-atomic="true" className="dice-overlay-live">
        {settledEventId === event.id && (
          <DiceRollVerdictCard event={event} motionEnabled={motionEnabled} t={t} onDismiss={dismissNow} />
        )}
      </div>
    </div>
  );
}
