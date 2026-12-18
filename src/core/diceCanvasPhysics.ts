import type { DiceVisualDie, DiceVisualEvent } from './diceVisualEvent';

export type DiceSimSpeed = 'normal' | 'fast';
export interface DiceViewport { width: number; height: number; }

export interface DiceBody {
  id: string; sides: DiceVisualDie['sides']; finalValue: number; displayValue: number;
  x: number; y: number; vx: number; vy: number;
  angle: number; angularVelocity: number; scaleZ: number; radius: number;
  spawnDelayMs: number; spawned: boolean; settled: boolean;
  isHunger: boolean; isDiscarded: boolean; isExploded: boolean; scrambleAccumMs: number;
}

export interface DiceSimulation {
  event: DiceVisualEvent; viewport: DiceViewport; speed: DiceSimSpeed;
  durationMs: number; elapsedMs: number; done: boolean; bodies: DiceBody[];
}

const DURATION_MS: Record<DiceSimSpeed, number> = { normal: 550, fast: 320 };
const RESTITUTION = 0.36;
const SETTLE_RATIO = 0.72;
const SCRAMBLE_INTERVAL_MS = 68;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

const sanitizeViewport = (vp: DiceViewport): DiceViewport => ({
  width: Number.isFinite(vp.width) && vp.width > 0 ? vp.width : 320,
  height: Number.isFinite(vp.height) && vp.height > 0 ? vp.height : 240,
});

function computeRadius(count: number, vp: DiceViewport): number {
  const minDim = Math.min(vp.width, vp.height);
  const density = count > 10 ? 0.76 : count > 5 ? 0.88 : 1;
  return Math.min(clamp(minDim * 0.085 * density, 10, 30), minDim * 0.45);
}

function computeGridTargets(count: number, vp: DiceViewport, radius: number): Array<{ x: number; y: number }> {
  if (count === 0) return [];
  const usableW = Math.max(0, vp.width - radius * 2);
  const usableH = Math.max(0, vp.height - radius * 2);
  const cols = Math.min(count, Math.max(1, Math.min(5, Math.ceil(Math.sqrt(count)))));
  const rows = Math.ceil(count / cols);
  const stepY = rows > 1 ? Math.min(radius * 2.55, usableH / (rows - 1)) : 0;
  const startY = vp.height * 0.5 - ((rows - 1) * stepY) * 0.5;
  return Array.from({ length: count }, (_, i) => {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const rowCols = r === rows - 1 ? count - r * cols : cols;
    const stepX = rowCols > 1 ? Math.min(radius * 2.55, usableW / (rowCols - 1)) : 0;
    const startX = vp.width * 0.5 - ((rowCols - 1) * stepX) * 0.5;
    return { x: clamp(startX + c * stepX, radius, vp.width - radius), y: clamp(startY + r * stepY, radius, vp.height - radius) };
  });
}

function finalizeBody(b: DiceBody, vp: DiceViewport): void {
  b.spawned = true; b.settled = true; b.displayValue = b.finalValue;
  b.angle = 0; b.vx = 0; b.vy = 0; b.angularVelocity = 0; b.scaleZ = 1;
  b.x = clamp(b.x, b.radius, vp.width - b.radius);
  b.y = clamp(b.y, b.radius, vp.height - b.radius);
}

/** Initializes a deterministic 2D dice throw simulation inside the given viewport. */
export function createDiceSimulation(
  event: DiceVisualEvent, viewport: DiceViewport, speed: DiceSimSpeed = 'normal', rng: () => number = Math.random,
): DiceSimulation {
  const vp = sanitizeViewport(viewport);
  const baseDuration = DURATION_MS[speed];
  const delayScale = speed === 'fast' ? 0.6 : 1;
  const radius = computeRadius(event.dice.length, vp);
  const edgeX = Math.min(48, vp.width * 0.1);
  const edgeY = Math.min(48, vp.height * 0.1);
  const bodies: DiceBody[] = event.dice.map((die) => {
    const spawnDelayMs = typeof die.spawnDelayMs === 'number' && Number.isFinite(die.spawnDelayMs) && die.spawnDelayMs > 0
      ? Math.round(die.spawnDelayMs * delayScale) : 0;
    const x = clamp(vp.width - radius - rng() * edgeX, radius, vp.width - radius);
    const y = clamp(vp.height - radius - rng() * edgeY, radius, vp.height - radius);
    const targetX = clamp(vp.width * (0.5 + (rng() - 0.5) * 0.28), radius, vp.width - radius);
    const targetY = clamp(vp.height * (0.5 + (rng() - 0.5) * 0.24), radius, vp.height - radius);
    const throwScale = (1000 / baseDuration) * (1.05 + rng() * 0.28);
    return {
      id: die.id, sides: die.sides, finalValue: die.finalValue,
      displayValue: 1 + (Math.floor(Math.abs(rng()) * die.sides) % die.sides),
      x, y, vx: (targetX - x) * throwScale, vy: (targetY - y) * throwScale,
      angle: (rng() - 0.5) * Math.PI * 2, angularVelocity: (rng() < 0.5 ? -1 : 1) * (5.2 + rng() * 4.5),
      scaleZ: spawnDelayMs > 0 ? 0 : 1.18 + rng() * 0.14, radius, spawnDelayMs,
      spawned: spawnDelayMs === 0, settled: false,
      isHunger: Boolean(die.isHunger), isDiscarded: Boolean(die.isDiscarded), isExploded: Boolean(die.isExploded),
      scrambleAccumMs: 0,
    };
  });
  const maxDelay = bodies.reduce((m, b) => Math.max(m, b.spawnDelayMs), 0);
  const durationMs = maxDelay > 0 ? Math.max(baseDuration, maxDelay + Math.round(baseDuration * 0.55)) : baseDuration;
  return { event, viewport: vp, speed, durationMs, elapsedMs: 0, done: bodies.length === 0, bodies };
}

/** Advances simulation by `dtMs` in substeps <= 32ms until all dice settle on `finalValue`. */
export function stepDiceSimulation(sim: DiceSimulation, dtMs: number): DiceSimulation {
  if (sim.done || !Number.isFinite(dtMs) || dtMs <= 0) return sim;
  const vp = sim.viewport;
  if (dtMs > 4096) return settleDiceSimulation(sim);
  const steps = Math.max(1, Math.ceil(dtMs / 32));
  const subDtMs = dtMs / steps;
  const dt = subDtMs / 1000;

  for (let s = 0; s < steps && !sim.done; s += 1) {
    sim.elapsedMs = Math.min(sim.durationMs, sim.elapsedMs + subDtMs);
    for (const b of sim.bodies) {
      if (!b.spawned && sim.elapsedMs >= b.spawnDelayMs) {
        const base = sim.bodies.find((o) => o.spawned && !o.isExploded) ?? sim.bodies[0];
        const dirX = base.x > vp.width * 0.5 ? -1 : 1;
        b.spawned = true; b.x = base.x; b.y = base.y; b.scaleZ = 1.26;
        b.vx = dirX * Math.max(180, vp.width * 0.38); b.vy = -Math.max(150, vp.height * 0.34);
        b.angularVelocity = dirX * 8.5;
      }
      if (!b.spawned) continue;

      const p = clamp((sim.elapsedMs - b.spawnDelayMs) / Math.max(1, sim.durationMs - b.spawnDelayMs), 0, 1);
      const damping = Math.pow(0.08, dt * (0.55 + p * 1.25));
      b.vx *= damping; b.vy *= damping; b.x += b.vx * dt; b.y += b.vy * dt;

      if (b.x < b.radius || b.x > vp.width - b.radius) {
        const hitMin = b.x < b.radius;
        b.x = clamp(b.x, b.radius, vp.width - b.radius);
        b.vx = (hitMin ? 1 : -1) * Math.abs(b.vx) * RESTITUTION; b.angularVelocity *= 0.85;
      }
      if (b.y < b.radius || b.y > vp.height - b.radius) {
        const hitMin = b.y < b.radius;
        b.y = clamp(b.y, b.radius, vp.height - b.radius);
        b.vy = (hitMin ? 1 : -1) * Math.abs(b.vy) * RESTITUTION; b.angularVelocity *= 0.85;
      }

      if (p < SETTLE_RATIO) {
        const arcRatio = p / SETTLE_RATIO;
        b.scaleZ = 1 + 0.20 * Math.pow(Math.cos(arcRatio * Math.PI * 1.5), 2) * (1 - arcRatio);
        b.angle += b.angularVelocity * dt; b.angularVelocity *= damping;
        if (Math.hypot(b.vx, b.vy) + Math.abs(b.angularVelocity) * b.radius > 60) {
          b.scrambleAccumMs += subDtMs;
          const stepMs = SCRAMBLE_INTERVAL_MS * (1 + arcRatio * 1.4);
          while (b.scrambleAccumMs >= stepMs) {
            b.scrambleAccumMs -= stepMs;
            b.displayValue = (b.displayValue % b.sides) + 1;
          }
        }
      } else {
        b.scaleZ = 1; b.displayValue = b.finalValue;
        const settleDamp = Math.pow(0.015, dt * 4.8);
        b.angle = Math.atan2(Math.sin(b.angle), Math.cos(b.angle)) * settleDamp;
        b.vx *= settleDamp; b.vy *= settleDamp; b.angularVelocity = 0;
      }
    }

    for (let i = 0; i < sim.bodies.length; i += 1) {
      const a = sim.bodies[i];
      if (!a.spawned) continue;
      for (let j = i + 1; j < sim.bodies.length; j += 1) {
        const b = sim.bodies[j];
        if (!b.spawned) continue;
        const minDist = a.radius + b.radius + 4;
        const dx = b.x - a.x; const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist < minDist) {
          const nx = dist > 0.001 ? dx / dist : 1; const ny = dist > 0.001 ? dy / dist : 0;
          const push = (minDist - dist) * 0.5;
          a.x = clamp(a.x - nx * push, a.radius, vp.width - a.radius);
          a.y = clamp(a.y - ny * push, a.radius, vp.height - a.radius);
          b.x = clamp(b.x + nx * push, b.radius, vp.width - b.radius);
          b.y = clamp(b.y + ny * push, b.radius, vp.height - b.radius);
        }
      }
    }
    if (sim.elapsedMs >= sim.durationMs) { for (const b of sim.bodies) finalizeBody(b, vp); sim.done = true; }
  }
  return sim;
}

/** Immediately snaps all dice to a clean centered grid displaying final values at angle 0. */
export function settleDiceSimulation(sim: DiceSimulation): DiceSimulation {
  const radius = sim.bodies[0]?.radius ?? computeRadius(sim.bodies.length, sim.viewport);
  const targets = computeGridTargets(sim.bodies.length, sim.viewport, radius);
  for (let i = 0; i < sim.bodies.length; i += 1) {
    sim.bodies[i].x = targets[i].x; sim.bodies[i].y = targets[i].y;
    finalizeBody(sim.bodies[i], sim.viewport);
  }
  sim.elapsedMs = sim.durationMs; sim.done = true;
  return sim;
}
