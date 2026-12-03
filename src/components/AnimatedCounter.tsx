import React, { useEffect, useRef, useState } from 'react';

interface AnimatedCounterProps {
  value: number;
  duration?: number;
  className?: string;
  pulseOnChange?: boolean;
}

function shouldSkipMotion(): boolean {
  if (typeof document !== 'undefined' && document.documentElement?.dataset?.theme === 'eink') {
    return true;
  }
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

function animateValue(
  from: number,
  to: number,
  durationMs: number,
  onFrame: (val: number) => void,
): () => void {
  let rafId = 0;
  let last = from;
  let start: number | null = null;
  const step = (now: number) => {
    start ??= now;
    const t = durationMs > 0 ? Math.min(1, Math.max(0, (now - start) / durationMs)) : 1;
    const next = Math.round(from + (to - from) * (1 - (1 - t) ** 3));
    if (next !== last) {
      last = next;
      onFrame(next);
    }
    if (t < 1) rafId = requestAnimationFrame(step);
  };
  rafId = requestAnimationFrame(step);
  return () => cancelAnimationFrame(rafId);
}

export const AnimatedCounter: React.FC<AnimatedCounterProps> = ({
  value,
  duration = 0.4,
  className = '',
  pulseOnChange = true,
}) => {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  const [display, setDisplay] = useState(safe);
  const [pulsing, setPulsing] = useState(false);
  const shownRef = useRef(safe);

  useEffect(() => {
    if (shownRef.current === safe) return;
    const from = shownRef.current;
    if (shouldSkipMotion() || !Number.isFinite(duration) || duration <= 0 || typeof requestAnimationFrame !== 'function') {
      shownRef.current = safe;
      setDisplay(safe);
      setPulsing(false);
      return;
    }
    setPulsing(pulseOnChange);
    return animateValue(from, safe, duration * 1000, (next) => {
      shownRef.current = next;
      setDisplay(next);
    });
  }, [safe, duration, pulseOnChange]);

  return (
    <span
      onAnimationEnd={() => setPulsing(false)}
      className={`inline-block tabular-nums origin-center ${pulsing ? 'counter-pulse' : ''} ${className}`.trim()}
    >
      {display}
    </span>
  );
};
