import type { DiceBody, DiceSimulation } from '../../core/diceCanvasPhysics';
import type { DiceVisualEvent, DiceVisualSides } from '../../core/diceVisualEvent';
import type { ThemeMode } from '../../utils/theme';
import {
  add3, dot3, getPolyMesh, hashSeed, mulMat3Vec, norm3, quatFromAxisAngle,
  quatMultiply, quatToMat3, scale3, seededRng, type PolyMesh3D, type Vec3,
} from './dicePolyhedra3d';

export interface DieSpinProfile {
  tumbleAxis: Vec3; wobbleAxis: Vec3; totalAngle: number; restTiltX: number; restTiltY: number;
  flakes: readonly { pos: Vec3; size: number; warm: boolean }[];
  wisps: readonly { ox: number; oy: number; rx: number; ry: number; rot: number }[];
  faceValues: readonly number[];
}

interface ResinTheme {
  faceHi: [number, number, number]; faceLo: [number, number, number];
  coreA: string; coreB: string; wisp: string; edgeRgb: string;
  ink: string; inkRecess: string; inkGlint: string; alpha: number;
}

const RESIN_THEMES: Record<'light' | 'dark' | 'hunger', ResinTheme> = {
  light: {
    faceHi: [250, 245, 240], faceLo: [222, 206, 198], coreA: 'rgba(155, 22, 36, 0.28)',
    coreB: 'rgba(246, 236, 232, 0.14)', wisp: 'rgba(148, 18, 34, 0.34)', edgeRgb: '255, 252, 249',
    ink: '#7A0E1C', inkRecess: 'rgba(42, 4, 10, 0.48)', inkGlint: 'rgba(255, 230, 234, 0.65)', alpha: 0.88,
  },
  dark: {
    faceHi: [36, 28, 34], faceLo: [13, 10, 14], coreA: 'rgba(196, 36, 32, 0.42)',
    coreB: 'rgba(235, 118, 34, 0.22)', wisp: 'rgba(205, 42, 30, 0.32)', edgeRgb: '236, 229, 220',
    ink: '#ECE7E0', inkRecess: 'rgba(0, 0, 0, 0.72)', inkGlint: 'rgba(255, 255, 255, 0.5)', alpha: 0.89,
  },
  hunger: {
    faceHi: [176, 24, 38], faceLo: [46, 8, 22], coreA: 'rgba(235, 96, 36, 0.46)',
    coreB: 'rgba(72, 10, 34, 0.34)', wisp: 'rgba(245, 132, 54, 0.26)', edgeRgb: '255, 202, 158',
    ink: '#F7C199', inkRecess: 'rgba(32, 3, 8, 0.78)', inkGlint: 'rgba(255, 238, 214, 0.6)', alpha: 0.83,
  },
};

const KEY_LIGHT = norm3([-0.48, 0.62, 0.62]); const RIM_LIGHT = norm3([0.55, -0.45, 0.7]);
const HALF_VEC = norm3([KEY_LIGHT[0], KEY_LIGHT[1], KEY_LIGHT[2] + 1]);
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number): number => Math.round(a + (b - a) * t);

export function createDieSpinProfiles(event: DiceVisualEvent, speed: 'normal' | 'fast'): Map<string, DieSpinProfile> {
  const out = new Map<string, DieSpinProfile>();
  for (const die of event.dice) {
    const rng = seededRng(hashSeed(`${event.id}:${die.id}`));
    const ax = (rng() - 0.5) * 2; const ay = (rng() - 0.5) * 2; const az = (rng() - 0.5) * 0.45;
    const tumbleAxis = norm3(Math.hypot(ax, ay) < 0.4 ? [0.78, 0.62, az] : [ax, ay, az]);
    const wobbleAxis = norm3([tumbleAxis[1], -tumbleAxis[0], 0.35]);
    const totalAngle = (speed === 'fast' ? 0.95 + rng() * 0.4 : 1.3 + rng() * 0.6) * Math.PI * 2;
    const restMax = die.sides <= 6 ? 0.14 : 0.08;
    const others = Array.from({ length: die.sides }, (_, i) => i + 1).filter((v) => v !== die.finalValue);
    for (let i = others.length - 1; i > 0; i -= 1) { const j = Math.floor(rng() * (i + 1)); [others[i], others[j]] = [others[j], others[i]]; }
    const flakes = Array.from({ length: 10 }, () => ({
      pos: scale3(norm3([rng() - 0.5, rng() - 0.5, rng() - 0.5]), 0.16 + rng() * 0.46),
      size: 0.7 + rng() * 1.4, warm: rng() > 0.38,
    }));
    const wisps = Array.from({ length: 3 }, () => ({
      ox: (rng() - 0.5) * 0.48, oy: (rng() - 0.5) * 0.48, rx: 0.32 + rng() * 0.32, ry: 0.12 + rng() * 0.14, rot: rng() * Math.PI,
    }));
    out.set(die.id, {
      tumbleAxis, wobbleAxis, totalAngle, restTiltX: (rng() - 0.5) * 2 * restMax, restTiltY: (rng() - 0.5) * 2 * restMax,
      flakes, wisps, faceValues: [die.finalValue, ...others],
    });
  }
  return out;
}

function tracePoly2D(ctx: CanvasRenderingContext2D, sides: number, r: number, off: number): void {
  ctx.beginPath();
  for (let i = 0; i < sides; i += 1) { const a = off + (i * Math.PI * 2) / sides; if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r); else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
  ctx.closePath();
}

function traceEinkShape(ctx: CanvasRenderingContext2D, sides: DiceVisualSides, r: number): void {
  if (sides === 4) return tracePoly2D(ctx, 3, r * 1.08, -Math.PI / 2);
  if (sides === 6) return tracePoly2D(ctx, 4, r * 1.06, -Math.PI / 4);
  if (sides === 8) return tracePoly2D(ctx, 4, r * 1.05, -Math.PI / 2);
  if (sides === 10) { ctx.beginPath(); ctx.moveTo(0, -r * 1.06); ctx.lineTo(r * 0.78, -r * 0.1); ctx.lineTo(0, r * 1.06); ctx.lineTo(-r * 0.78, -r * 0.1); ctx.closePath(); return; }
  tracePoly2D(ctx, sides === 12 ? 5 : 6, r * 1.04, -Math.PI / 2);
}

function drawEinkDie(ctx: CanvasRenderingContext2D, b: DiceBody): void {
  ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.angle); ctx.scale(b.scaleZ, b.scaleZ);
  if (b.isDiscarded) ctx.globalAlpha = 0.42;
  ctx.shadowBlur = 0; ctx.shadowColor = 'transparent';
  traceEinkShape(ctx, b.sides, b.radius);
  ctx.fillStyle = b.isHunger ? '#1A1A1A' : '#F8F8F8'; ctx.fill();
  ctx.lineWidth = b.isExploded ? 2.6 : 2; ctx.strokeStyle = '#1A1A1A'; ctx.stroke();
  if (b.isHunger) { traceEinkShape(ctx, b.sides, b.radius * 0.78); ctx.lineWidth = 1.75; ctx.strokeStyle = '#FFFFFF'; ctx.stroke(); }
  ctx.fillStyle = b.isHunger ? '#FFFFFF' : '#1A1A1A'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (b.isHunger) { ctx.font = `700 ${Math.max(8, Math.round(b.radius * 0.36))}px monospace`; ctx.fillText('H', 0, -b.radius * 0.48); }
  ctx.font = `700 ${Math.max(11, Math.round(b.radius * 0.72))}px monospace`;
  ctx.fillText(String(b.displayValue), 0, b.sides === 4 ? b.radius * 0.16 : b.isHunger ? b.radius * 0.12 : 0.5);
  if (b.isDiscarded) { ctx.beginPath(); ctx.moveTo(-b.radius * 0.55, b.radius * 0.55); ctx.lineTo(b.radius * 0.55, -b.radius * 0.55); ctx.lineWidth = 2; ctx.strokeStyle = '#1A1A1A'; ctx.stroke(); }
  ctx.restore();
}

const proj = (v: Vec3, cx: number, cy: number, r: number): readonly [number, number] => { const s = (r * 4.2) / (4.2 - v[2]); return [cx + v[0] * s, cy - v[1] * s]; };
function addFacePath(ctx: CanvasRenderingContext2D, pts: readonly (readonly [number, number])[], idx: readonly number[]): void {
  for (let i = 0; i < idx.length; i += 1) { const p = pts[idx[i]]; if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]); }
  ctx.closePath();
}
function traceFace(ctx: CanvasRenderingContext2D, pts: readonly (readonly [number, number])[], idx: readonly number[]): void { ctx.beginPath(); addFacePath(ctx, pts, idx); }
function drawResinDie3D(
  ctx: CanvasRenderingContext2D, b: DiceBody, sim: DiceSimulation, theme: Exclude<ThemeMode, 'eink'>,
  profile: DieSpinProfile, mesh: PolyMesh3D, motionEnabled: boolean, detailed: boolean,
): void {
  const t = (!motionEnabled || b.settled || sim.done) ? 1 : clamp((sim.elapsedMs - b.spawnDelayMs) / Math.max(1, sim.durationMs - b.spawnDelayMs), 0, 1);
  const ease = 1 - Math.pow(1 - t, 2.8); const rem = (1 - ease) * profile.totalAngle;
  const qRest = quatMultiply(quatFromAxisAngle([1, 0, 0], profile.restTiltX), quatFromAxisAngle([0, 1, 0], profile.restTiltY));
  const qSpin = quatMultiply(quatFromAxisAngle(profile.tumbleAxis, rem), quatFromAxisAngle(profile.wobbleAxis, Math.sin(rem * 0.5) * 0.42 * (1 - ease)));
  const mat = quatToMat3(quatMultiply(qRest, qSpin));
  const height = t >= 1 ? 0 : (t < 0.72 ? Math.sin((t / 0.72) * Math.PI) : 0) * 0.9 + (t >= 0.72 ? Math.sin(((t - 0.72) / 0.28) * Math.PI) * 0.22 : 0);
  const r = b.radius * mesh.scale * (1 + height * 0.22);
  const cx = b.x; const cy = b.y - height * b.radius * 0.42;
  const res = b.isHunger ? RESIN_THEMES.hunger : RESIN_THEMES[theme];
  const pts = mesh.vertices.map((vt) => proj(mulMat3Vec(mat, vt), cx, cy, r));
  ctx.save();
  if (b.isDiscarded) ctx.globalAlpha = 0.42;
  ctx.beginPath(); ctx.ellipse(b.x + r * (0.12 + height * 0.26), b.y + r * (0.28 + height * 0.48), r * (0.94 + height * 0.2), r * (0.5 + height * 0.12), 0, 0, Math.PI * 2);
  ctx.fillStyle = theme === 'dark' ? `rgba(0,0,0,${(0.38 - height * 0.14).toFixed(2)})` : `rgba(18,10,12,${(0.24 - height * 0.08).toFixed(2)})`;
  ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 4 + height * 8; ctx.fill();
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0;
  const faces = mesh.faces.map((f, idx) => ({ idx, f, n: mulMat3Vec(mat, f.normal), c: mulMat3Vec(mat, f.center) }));
  const back = faces.filter((f) => f.n[2] < 0).sort((a, z) => a.c[2] - z.c[2]);
  const front = faces.filter((f) => f.n[2] >= 0).sort((a, z) => a.c[2] - z.c[2]);
  if (back.length > 0) {
    const cg = ctx.createRadialGradient(cx - r * 0.15, cy - r * 0.15, r * 0.05, cx, cy, r * 1.15);
    cg.addColorStop(0, res.coreA); cg.addColorStop(1, res.coreB); ctx.fillStyle = cg;
    for (const x of back) { traceFace(ctx, pts, x.f.indices); ctx.fill(); }
  }
  if (detailed && front.length > 0) {
    ctx.save(); ctx.beginPath(); for (const x of front) addFacePath(ctx, pts, x.f.indices); ctx.clip();
    for (const w of profile.wisps) {
      const wp = proj(mulMat3Vec(mat, [w.ox, w.oy, 0]), cx, cy, r);
      ctx.beginPath(); ctx.ellipse(wp[0], wp[1], r * w.rx, r * w.ry, w.rot + rem * 0.18, 0, Math.PI * 2); ctx.fillStyle = res.wisp; ctx.fill();
    }
    if (b.isHunger || theme === 'dark') for (const fl of profile.flakes) {
      const fp = proj(mulMat3Vec(mat, fl.pos), cx, cy, r);
      ctx.beginPath(); ctx.arc(fp[0], fp[1], fl.size * (b.isHunger ? 1.15 : 0.7), 0, Math.PI * 2);
      ctx.fillStyle = fl.warm ? 'rgba(255, 198, 122, 0.75)' : 'rgba(218, 92, 54, 0.65)'; ctx.fill();
    }
    ctx.restore();
  }
  const glint = t >= 0.86 && t < 1 ? Math.sin(((t - 0.86) / 0.14) * Math.PI) * 0.22 : 0;
  const rgb = (s: number) => `${lerp(res.faceLo[0], res.faceHi[0], s)},${lerp(res.faceLo[1], res.faceHi[1], s)},${lerp(res.faceLo[2], res.faceHi[2], s)}`;
  for (const x of front) {
    const diff = Math.max(0, dot3(x.n, KEY_LIGHT)); const rim = Math.max(0, dot3(x.n, RIM_LIGHT));
    const spec = Math.pow(Math.max(0, dot3(x.n, HALF_VEC)), 18); const fres = Math.pow(1 - Math.max(0, x.n[2]), 2.1);
    const shade = clamp(0.28 + diff * 0.68 + rim * 0.18, 0, 1);
    const pc = proj(x.c, cx, cy, r);
    const fg = ctx.createLinearGradient(pc[0] - r * 0.45, pc[1] - r * 0.45, pc[0] + r * 0.45, pc[1] + r * 0.45);
    fg.addColorStop(0, `rgba(${rgb(clamp(shade + 0.14, 0, 1))},${res.alpha})`);
    fg.addColorStop(1, `rgba(${rgb(shade * 0.72)},${clamp(res.alpha + 0.06, 0, 0.96)})`);
    traceFace(ctx, pts, x.f.indices); ctx.fillStyle = fg; ctx.fill();
    if (spec > 0.08 || (x.idx === 0 && glint > 0)) { ctx.fillStyle = `rgba(${res.edgeRgb},${clamp(spec * 0.28 + (x.idx === 0 ? glint : 0), 0, 0.42).toFixed(2)})`; ctx.fill(); }
    if (x.n[2] > 0.16) {
      const tc = mulMat3Vec(mat, x.f.textCenter); const u = mulMat3Vec(mat, x.f.u); const v = mulMat3Vec(mat, x.f.v);
      const p0 = proj(tc, cx, cy, r); const eps = 0.02;
      const pu = proj(add3(tc, scale3(u, eps)), cx, cy, r); const pv = proj(add3(tc, scale3(v, -eps)), cx, cy, r);
      const ux = (pu[0] - p0[0]) / eps; const uy = (pu[1] - p0[1]) / eps; const vx = (pv[0] - p0[0]) / eps; const vy = (pv[1] - p0[1]) / eps;
      if (Number.isFinite(ux * vy - uy * vx) && Math.abs(ux * vy - uy * vx) > 1e-4) {
        const val = profile.faceValues[x.idx] ?? b.finalValue; const txt = String(val);
        const fPx = Math.max(9, Math.round(r * x.f.fontScale * (txt.length > 1 ? 0.84 : 1)));
        ctx.save(); ctx.transform(ux / r, uy / r, vx / r, vy / r, p0[0], p0[1]);
        ctx.globalAlpha *= x.idx === 0 && t > 0.72 ? 1 : clamp(x.n[2] * 1.15, 0.35, 0.92);
        ctx.font = `700 ${fPx}px "JetBrains Mono", monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = res.inkRecess; ctx.fillText(txt, 0, 1.1);
        ctx.fillStyle = res.ink; ctx.fillText(txt, 0, 0);
        ctx.fillStyle = res.inkGlint; ctx.fillText(txt, 0, -0.5);
        if (val === 6 || val === 9) { ctx.fillStyle = res.ink; ctx.fillRect(-fPx * 0.24, fPx * 0.42, fPx * 0.48, Math.max(1, fPx * 0.1)); }
        ctx.restore();
      }
    }
    traceFace(ctx, pts, x.f.indices);
    ctx.strokeStyle = `rgba(${res.edgeRgb},${clamp(0.28 + fres * 0.5 + spec * 0.22, 0.25, 0.88).toFixed(2)})`;
    ctx.lineWidth = b.isExploded ? 1.5 : 0.95; ctx.stroke();
  }
  if (b.isDiscarded) { ctx.beginPath(); ctx.moveTo(cx - r * 0.55, cy + r * 0.55); ctx.lineTo(cx + r * 0.55, cy - r * 0.55); ctx.lineWidth = 2.2; ctx.strokeStyle = res.ink; ctx.stroke(); }
  ctx.restore();
}

export function drawDiceScene3D(
  ctx: CanvasRenderingContext2D, sim: DiceSimulation, theme: ThemeMode,
  profiles: ReadonlyMap<string, DieSpinProfile>, dpr: number, motionEnabled: boolean,
): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, sim.viewport.width, sim.viewport.height);
  const detailed = sim.bodies.length <= 12;
  for (const b of sim.bodies) {
    if (!b.spawned) continue;
    if (theme === 'eink') { drawEinkDie(ctx, b); continue; }
    const profile = profiles.get(b.id); if (profile) drawResinDie3D(ctx, b, sim, theme, profile, getPolyMesh(b.sides), motionEnabled, detailed);
  }
}
