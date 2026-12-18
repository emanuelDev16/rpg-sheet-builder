import type { DiceBody, DiceSimulation } from '../../core/diceCanvasPhysics';
import type { DiceVisualSides } from '../../core/diceVisualEvent';
import type { ThemeMode } from '../../utils/theme';

interface Pt { x: number; y: number; }
interface ResinFill {
  gradTop: string; gradMid: string; gradBot: string; glowInner: string;
  wispA: string; wispB: string; fleck: string | null; inkShadow: string; shadow: string;
}
interface DiePalette {
  fill: string; rim: string; explodedRim: string; facetLine: string; ink: string; resin?: ResinFill;
}

const FONT_FAMILY = '"JetBrains Mono", monospace';
const PALETTES: Record<ThemeMode, { normal: DiePalette; hunger: DiePalette }> = {
  light: {
    normal: {
      fill: '#F1E6E3', rim: '#5B0F18', explodedRim: '#9E1B2B', facetLine: 'rgba(91, 15, 24, 0.24)', ink: '#4A0710',
      resin: {
        gradTop: '#FFFDF9', gradMid: '#F1E6E3', gradBot: '#DFC8CC', glowInner: 'rgba(175, 28, 44, 0.16)',
        wispA: 'rgba(148, 20, 36, 0.34)', wispB: 'rgba(110, 12, 24, 0.22)', fleck: null,
        inkShadow: 'rgba(255, 248, 244, 0.85)', shadow: 'rgba(26, 8, 12, 0.32)',
      },
    },
    hunger: {
      fill: '#4E0710', rim: '#C97A42', explodedRim: '#FFD29E', facetLine: 'rgba(253, 230, 196, 0.28)', ink: '#FDE6C4',
      resin: {
        gradTop: '#8F1120', gradMid: '#4E0710', gradBot: '#240408', glowInner: 'rgba(255, 118, 56, 0.32)',
        wispA: 'rgba(232, 62, 46, 0.36)', wispB: 'rgba(255, 174, 92, 0.22)', fleck: '#F5B882',
        inkShadow: 'rgba(26, 2, 5, 0.85)', shadow: 'rgba(20, 2, 6, 0.42)',
      },
    },
  },
  dark: {
    normal: {
      fill: '#140F12', rim: '#D8CEC4', explodedRim: '#FF7A88', facetLine: 'rgba(244, 239, 232, 0.22)', ink: '#F4EFE8',
      resin: {
        gradTop: '#241D20', gradMid: '#140F12', gradBot: '#0A0709', glowInner: 'rgba(205, 32, 48, 0.28)',
        wispA: 'rgba(196, 26, 44, 0.42)', wispB: 'rgba(242, 116, 48, 0.24)', fleck: '#F5A66B',
        inkShadow: 'rgba(9, 6, 8, 0.9)', shadow: 'rgba(0, 0, 0, 0.56)',
      },
    },
    hunger: {
      fill: '#6B0F1B', rim: '#F2A774', explodedRim: '#FFE0B5', facetLine: 'rgba(248, 214, 179, 0.28)', ink: '#F8D6B3',
      resin: {
        gradTop: '#C92232', gradMid: '#6B0F1B', gradBot: '#1E1020', glowInner: 'rgba(255, 128, 64, 0.34)',
        wispA: 'rgba(255, 110, 58, 0.34)', wispB: 'rgba(30, 12, 24, 0.45)', fleck: '#F8C991',
        inkShadow: 'rgba(22, 4, 9, 0.9)', shadow: 'rgba(0, 0, 0, 0.58)',
      },
    },
  },
  eink: {
    normal: { fill: '#F8F8F8', rim: '#1A1A1A', explodedRim: '#1A1A1A', facetLine: '#4D4D4D', ink: '#1A1A1A' },
    hunger: { fill: '#1A1A1A', rim: '#1A1A1A', explodedRim: '#1A1A1A', facetLine: '#FFFFFF', ink: '#FFFFFF' },
  },
};

function makeSeededRand(id: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); }
  let s = (h >>> 0) || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

function regPts(count: number, r: number, offset: number): Pt[] {
  return Array.from({ length: count }, (_, i) => {
    const a = offset + (i * Math.PI * 2) / count;
    return { x: Math.cos(a) * r, y: Math.sin(a) * r };
  });
}

function getOuterPts(sides: DiceVisualSides, r: number): Pt[] {
  if (sides === 4) return regPts(3, r * 1.08, -Math.PI / 2);
  if (sides === 6) return regPts(4, r * 1.06, -Math.PI / 4);
  if (sides === 8) return regPts(4, r * 1.05, -Math.PI / 2);
  if (sides === 10) return [{ x: 0, y: -r * 1.06 }, { x: r * 0.78, y: -r * 0.1 }, { x: 0, y: r * 1.06 }, { x: -r * 0.78, y: -r * 0.1 }];
  return regPts(sides === 12 ? 5 : 6, r * 1.04, -Math.PI / 2);
}

function getInnerPts(sides: DiceVisualSides, outer: Pt[], r: number): Pt[] {
  if (sides === 20) return regPts(3, r * 0.56, -Math.PI / 2);
  const ratio = sides === 4 ? 0.5 : sides === 6 ? 0.68 : sides === 8 ? 0.54 : sides === 10 ? 0.52 : 0.6;
  return outer.map((pt) => ({ x: pt.x * ratio, y: pt.y * ratio }));
}

function tracePts(ctx: CanvasRenderingContext2D, pts: Pt[]): void {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i += 1) { if (i === 0) ctx.moveTo(pts[i].x, pts[i].y); else ctx.lineTo(pts[i].x, pts[i].y); }
  ctx.closePath();
}

function shadeFacet(ctx: CanvasRenderingContext2D, poly: Pt[], angle: number): void {
  const cx = poly.reduce((s, pt) => s + pt.x, 0) / poly.length;
  const cy = poly.reduce((s, pt) => s + pt.y, 0) / poly.length;
  const len = Math.hypot(cx, cy) || 1;
  const cos = Math.cos(angle); const sin = Math.sin(angle);
  const lit = ((cx * cos - cy * sin) / len) * -0.68 + ((cx * sin + cy * cos) / len) * -0.73;
  tracePts(ctx, poly);
  ctx.fillStyle = lit >= 0 ? `rgba(255, 248, 240, ${(0.22 * lit).toFixed(3)})` : `rgba(8, 3, 6, ${(0.34 * -lit).toFixed(3)})`;
  ctx.fill();
}

function drawResinInterior(ctx: CanvasRenderingContext2D, b: DiceBody, outer: Pt[], resin: ResinFill): void {
  const r = b.radius; const rand = makeSeededRand(b.id);
  ctx.save(); tracePts(ctx, outer); ctx.clip();
  const baseGrad = ctx.createLinearGradient(-r, -r, r, r);
  baseGrad.addColorStop(0, resin.gradTop); baseGrad.addColorStop(0.55, resin.gradMid); baseGrad.addColorStop(1, resin.gradBot);
  ctx.fillStyle = baseGrad; ctx.fillRect(-r * 1.2, -r * 1.2, r * 2.4, r * 2.4);
  const gx = (rand() - 0.5) * r * 0.5; const gy = (rand() - 0.5) * r * 0.5;
  const glow = ctx.createRadialGradient(gx, gy, r * 0.08, gx, gy, r * 1.15);
  glow.addColorStop(0, resin.glowInner); glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow; ctx.fillRect(-r * 1.2, -r * 1.2, r * 2.4, r * 2.4);
  for (let i = 0; i < 3; i += 1) {
    ctx.beginPath(); ctx.moveTo((rand() - 0.5) * r * 1.8, (rand() - 0.5) * r * 1.8);
    ctx.quadraticCurveTo((rand() - 0.5) * r * 1.2, (rand() - 0.5) * r * 1.2, (rand() - 0.5) * r * 1.8, (rand() - 0.5) * r * 1.8);
    ctx.strokeStyle = i % 2 === 0 ? resin.wispA : resin.wispB; ctx.lineWidth = r * (i === 0 ? 0.28 : 0.16); ctx.lineCap = 'round'; ctx.stroke();
  }
  if (resin.fleck) {
    ctx.fillStyle = resin.fleck;
    for (let i = 0; i < 7; i += 1) { ctx.beginPath(); ctx.arc((rand() - 0.5) * r * 1.4, (rand() - 0.5) * r * 1.4, 0.7 + rand() * 0.8, 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.restore();
}

function drawFacets(ctx: CanvasRenderingContext2D, b: DiceBody, outer: Pt[], inner: Pt[], p: DiePalette, shaded: boolean): void {
  if (shaded) {
    if (b.sides === 20) {
      for (let i = 0; i < 3; i += 1) {
        const iv = inner[i]; const ivNext = inner[(i + 1) % 3];
        const o0 = outer[i * 2]; const o1 = outer[i * 2 + 1]; const o2 = outer[(i * 2 + 2) % 6];
        shadeFacet(ctx, [iv, o0, o1], b.angle); shadeFacet(ctx, [iv, o1, ivNext], b.angle); shadeFacet(ctx, [ivNext, o1, o2], b.angle);
      }
    } else {
      for (let i = 0; i < outer.length; i += 1) { const n = (i + 1) % outer.length; shadeFacet(ctx, [inner[i], outer[i], outer[n], inner[n]], b.angle); }
    }
  }
  tracePts(ctx, inner); ctx.lineWidth = shaded ? 1 : 0.8; ctx.strokeStyle = p.facetLine; ctx.stroke();
  ctx.beginPath();
  if (b.sides === 20) {
    for (let i = 0; i < 3; i += 1) {
      const iv = inner[i];
      ctx.moveTo(iv.x, iv.y); ctx.lineTo(outer[(i * 2 + 5) % 6].x, outer[(i * 2 + 5) % 6].y);
      ctx.moveTo(iv.x, iv.y); ctx.lineTo(outer[i * 2].x, outer[i * 2].y);
      ctx.moveTo(iv.x, iv.y); ctx.lineTo(outer[i * 2 + 1].x, outer[i * 2 + 1].y);
    }
  } else {
    for (let i = 0; i < outer.length; i += 1) { ctx.moveTo(inner[i].x, inner[i].y); ctx.lineTo(outer[i].x, outer[i].y); }
  }
  ctx.stroke();
}

function drawDieBody(ctx: CanvasRenderingContext2D, b: DiceBody, p: DiePalette, fade: number, dpr: number): void {
  const outer = getOuterPts(b.sides, b.radius);
  const inner = getInnerPts(b.sides, outer, b.radius);
  const isEink = !p.resin;
  const isEinkHunger = isEink && b.isHunger;
  ctx.save(); ctx.translate(b.x, b.y);
  ctx.globalAlpha = (b.isDiscarded ? 0.42 : 1) * (isEink ? 1 : fade);
  ctx.rotate(b.angle); ctx.scale(b.scaleZ, b.scaleZ);
  if (p.resin) {
    const lift = Math.max(0, b.scaleZ - 1);
    ctx.save();
    ctx.shadowColor = p.resin.shadow; ctx.shadowBlur = (8 + lift * 16) * dpr;
    ctx.shadowOffsetX = (2 + lift * 5) * dpr; ctx.shadowOffsetY = (3 + lift * 8) * dpr;
    tracePts(ctx, outer); ctx.fillStyle = p.resin.gradBot; ctx.fill();
    ctx.restore();
    drawResinInterior(ctx, b, outer, p.resin);
    drawFacets(ctx, b, outer, inner, p, true);
  } else {
    tracePts(ctx, outer); ctx.fillStyle = p.fill; ctx.fill();
    if (!b.isHunger) drawFacets(ctx, b, outer, inner, p, false);
  }
  tracePts(ctx, outer); ctx.lineWidth = b.isExploded ? 2.4 : 1.75; ctx.strokeStyle = b.isExploded ? p.explodedRim : p.rim; ctx.stroke();
  if (isEinkHunger) { tracePts(ctx, getOuterPts(b.sides, b.radius * 0.78)); ctx.lineWidth = 1.75; ctx.strokeStyle = '#FFFFFF'; ctx.stroke(); }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (isEinkHunger) { ctx.fillStyle = p.ink; ctx.font = `700 ${Math.max(8, Math.round(b.radius * 0.36))}px ${FONT_FAMILY}`; ctx.fillText('H', 0, -b.radius * 0.48); }
  const textY = b.sides === 4 ? b.radius * 0.16 : isEinkHunger ? b.radius * 0.12 : b.sides === 20 ? b.radius * 0.06 : 0.5;
  ctx.font = `700 ${Math.max(11, Math.round(b.radius * 0.72))}px ${FONT_FAMILY}`;
  if (p.resin) { ctx.fillStyle = p.resin.inkShadow; ctx.fillText(String(b.displayValue), 0.7, textY + 0.8); }
  ctx.fillStyle = p.ink; ctx.fillText(String(b.displayValue), 0, textY);
  if (b.isDiscarded) { ctx.beginPath(); ctx.moveTo(-b.radius * 0.55, b.radius * 0.55); ctx.lineTo(b.radius * 0.55, -b.radius * 0.55); ctx.lineWidth = 2; ctx.strokeStyle = p.rim; ctx.stroke(); }
  ctx.restore();
}

/** Renders all spawned dice in sharp-edge resin (dark/light) or flat high-contrast (eink). */
export function drawDiceSimulation(ctx: CanvasRenderingContext2D, sim: DiceSimulation, theme: ThemeMode, dpr: number): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, sim.viewport.width, sim.viewport.height);
  const themePalettes = PALETTES[theme];
  for (const b of sim.bodies) {
    if (!b.spawned) continue;
    const fade = sim.done ? 1 : Math.min(1, Math.max(0.15, (sim.elapsedMs - b.spawnDelayMs) / 95));
    drawDieBody(ctx, b, b.isHunger ? themePalettes.hunger : themePalettes.normal, fade, dpr);
  }
}
