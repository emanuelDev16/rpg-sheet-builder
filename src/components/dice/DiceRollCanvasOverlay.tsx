import { useEffect, useRef, useState } from 'react';
import { playDiceImpact } from '../../core/diceAudio';
import {
  createDiceSimulation, settleDiceSimulation, stepDiceSimulation,
  type DiceSimSpeed, type DiceSimulation, type DiceViewport,
} from '../../core/diceCanvasPhysics';
import type { DiceVisualEvent } from '../../core/diceVisualEvent';
import type { TranslateFn } from '../../core/i18n';
import { shouldEnableMotion } from '../../utils/motionPreferences';
import type { ThemeMode } from '../../utils/theme';
import { DiceRollVerdictCard } from './DiceRollVerdictCard';
import {
  createDieSpinProfiles, drawDiceScene3D, type DieSpinProfile,
} from './diceResinRenderer3d';

export interface DiceRollCanvasOverlayProps {
  event: DiceVisualEvent | null; theme: ThemeMode; diceAnimationEnabled: boolean;
  t: TranslateFn; onDismiss: () => void; speed?: DiceSimSpeed;
}

const AUTO_DISMISS_MS = 2400;

function syncCanvasSize(canvas: HTMLCanvasElement): { viewport: DiceViewport; dpr: number } {
  const rect = canvas.getBoundingClientRect();
  const width = rect.width > 0 ? Math.round(rect.width) : 360;
  const height = rect.height > 0 ? Math.round(rect.height) : 220;
  const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
  if (canvas.width !== Math.round(width * dpr)) canvas.width = Math.round(width * dpr);
  if (canvas.height !== Math.round(height * dpr)) canvas.height = Math.round(height * dpr);
  return { viewport: { width, height }, dpr };
}

/** Lazy-loaded 3D sharp-edge resin canvas overlay with physics settle, E-Ink static fallback, and verdict card. */
export default function DiceRollCanvasOverlay({
  event, theme, diceAnimationEnabled, t, onDismiss, speed = 'normal',
}: DiceRollCanvasOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const simRef = useRef<DiceSimulation | null>(null);
  const profilesRef = useRef<Map<string, DieSpinProfile>>(new Map());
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
      drawDiceScene3D(ctx, sim, theme, profilesRef.current, dpr, motionEnabled);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [theme, motionEnabled]);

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
    const { viewport, dpr } = syncCanvasSize(canvas);
    const ctx = canvas.getContext('2d');
    const sim = createDiceSimulation(event, viewport, speed);
    const profiles = createDieSpinProfiles(event, speed);
    simRef.current = sim;
    profilesRef.current = profiles;

    const finish = () => {
      if (cancelled) return;
      rafId = null; setSettledEventId(event.id);
      playDiceImpact({ isCritical: event.isCritical, isFumble: event.isFumble });
      dismissTimer = setTimeout(() => { if (!cancelled) onDismissRef.current(); }, AUTO_DISMISS_MS);
    };
    if (!motionEnabled || sim.done) {
      settleDiceSimulation(sim);
      if (ctx) drawDiceScene3D(ctx, sim, theme, profiles, dpr, motionEnabled);
      finish();
    } else {
      setSettledEventId(null);
      const tick = (ts: number) => {
        if (cancelled) return;
        const dt = lastTs === null ? 16 : Math.min(100, Math.max(0, ts - lastTs));
        lastTs = ts; stepDiceSimulation(sim, dt);
        if (ctx) drawDiceScene3D(ctx, sim, theme, profiles, dpr, motionEnabled);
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
