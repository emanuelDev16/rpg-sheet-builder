import { rollExplodingD10Check } from './cyberpunkRules.ts';
import { formatSignedMod, rollD20Check } from './dnd5eRules.ts';
import { MAX_DICE_COUNT, MAX_DICE_SIDES, rollDiceExpression, type DiceRollResult } from './formula.ts';
import { nowIsoUtc } from './sheetTypes.ts';
import type { StorytellerNpc, StorytellerNpcSystemId } from './storytellerNpcs.ts';

export type NpcQuickRollKind = 'physical' | 'social' | 'mental' | 'attack' | 'initiative' | 'damage';

export interface NpcQuickRollResult {
  ok: boolean;
  systemId: StorytellerNpcSystemId;
  kind: NpcQuickRollKind;
  labelKey: string;
  formula: string;
  rolls: number[];
  total: number;
  breakdown: string;
  isCritical: boolean;
  isFumble: boolean;
  isPoolRoll: boolean;
  difficulty?: number;
  outcome?: DiceRollResult['outcome'];
  status?: DiceRollResult['status'];
  margin?: number;
  rulePreset?: DiceRollResult['rulePreset'];
  critPairsCount?: number;
}

const DAMAGE_FORMULA_RE = /^(\d+)d(\d+)(?:[+-]\d+)?$/;
const isWodSystem = (sys?: string): boolean => sys === 'wod' || sys === 'wod-v5' || sys === 'wod-v20';
export const maxHealthForSystem = (sys?: string): number => (isWodSystem(sys) ? 20 : 999);
const clampInt = (v: number, min: number, max: number): number => (Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : min);
const safeInt = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : fallback);
const normalizeRng = (rng: () => number = Math.random): (() => number) => () => {
  const v = rng();
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(0.999999999, Math.max(0, v)) : 0.5;
};
export const isValidDamageFormula = (val: unknown): val is string => {
  if (typeof val !== 'string' || val.length > 24) return false;
  const m = DAMAGE_FORMULA_RE.exec(val);
  return Boolean(m && Number(m[1]) >= 1 && Number(m[1]) <= MAX_DICE_COUNT && Number(m[2]) >= 2 && Number(m[2]) <= MAX_DICE_SIDES);
};
const formatDieFormula = (die: '1d20' | '1d10', bonus: number): string =>
  bonus === 0 ? die : bonus > 0 ? `${die} + ${bonus}` : `${die} - ${Math.abs(bonus)}`;
const mapCombatKind = (kind: NpcQuickRollKind): 'attack' | 'initiative' | 'damage' => {
  if (kind === 'physical' || kind === 'attack') return 'attack';
  if (kind === 'social' || kind === 'initiative') return 'initiative';
  return 'damage';
};
const rollDamageFormula = (
  systemId: StorytellerNpcSystemId,
  formula: string,
  rng: () => number,
): NpcQuickRollResult => {
  const res = rollDiceExpression(formula, {}, rng);
  return {
    ok: res.ok,
    systemId,
    kind: 'damage',
    labelKey: 'storyteller.npc.rollDamage',
    formula: (res.resolvedExpression || formula).slice(0, 256),
    rolls: res.rolls,
    total: Math.max(0, res.total),
    breakdown: res.breakdown.slice(0, 512),
    isCritical: false,
    isFumble: false,
    isPoolRoll: false,
  };
};

export function resolveNpcQuickRoll(
  npc: StorytellerNpc,
  kind: NpcQuickRollKind,
  rng: () => number = Math.random,
): NpcQuickRollResult {
  const safeRng = normalizeRng(rng);
  if (npc.systemId === 'dnd5e') {
    const resolvedKind = mapCombatKind(kind);
    if (resolvedKind === 'damage') {
      const formula = isValidDamageFormula(npc.systemStats?.dnd5e?.damageFormula) ? npc.systemStats.dnd5e.damageFormula : '1d4';
      return rollDamageFormula(npc.systemId, formula, safeRng);
    }
    const bonus = resolvedKind === 'attack'
      ? clampInt(safeInt(npc.systemStats?.dnd5e?.attackBonus, 0), -5, 20)
      : clampInt(safeInt(npc.systemStats?.dnd5e?.initBonus, 0), -10, 20);
    const res = rollD20Check({ mode: 'normal', bonus, rng: safeRng });
    return {
      ok: true,
      systemId: npc.systemId,
      kind: resolvedKind,
      labelKey: resolvedKind === 'attack' ? 'storyteller.npc.rollAttack' : 'storyteller.npc.rollInitiative',
      formula: formatDieFormula('1d20', bonus),
      rolls: res.dice,
      total: res.total,
      breakdown: bonus === 0 ? `1d20[${res.kept}] → ${res.total}` : `1d20[${res.kept}] ${formatSignedMod(bonus)} → ${res.total}`,
      isCritical: res.isNat20,
      isFumble: res.isNat1,
      isPoolRoll: false,
    };
  }

  if (npc.systemId === 'cyberpunk') {
    const resolvedKind = mapCombatKind(kind);
    if (resolvedKind === 'damage') {
      const formula = isValidDamageFormula(npc.systemStats?.cyberpunk?.damageFormula) ? npc.systemStats.cyberpunk.damageFormula : '2d6';
      return rollDamageFormula(npc.systemId, formula, safeRng);
    }
    const bonus = resolvedKind === 'attack'
      ? clampInt(safeInt(npc.systemStats?.cyberpunk?.combatBase, 0), 0, 25)
      : clampInt(safeInt(npc.systemStats?.cyberpunk?.ref, 0), 0, 10);
    const labelKey = resolvedKind === 'attack' ? 'storyteller.npc.rollAttack' : 'storyteller.npc.rollInitiative';
    if (resolvedKind === 'attack') {
      const res = rollExplodingD10Check({ stat: bonus, rng: safeRng });
      const rolls = res.explosionDie !== null ? [res.baseDie, res.explosionDie] : [res.baseDie];
      const dieText = res.explosionKind === 'crit'
        ? `1d10[${res.baseDie}]+1d10[${res.explosionDie}]`
        : res.explosionKind === 'fumble'
          ? `1d10[${res.baseDie}]-1d10[${res.explosionDie}]`
          : `1d10[${res.baseDie}]`;
      return {
        ok: true,
        systemId: npc.systemId,
        kind: resolvedKind,
        labelKey,
        formula: formatDieFormula('1d10', bonus),
        rolls,
        total: res.total,
        breakdown: bonus === 0 ? `${dieText} → ${res.total}` : `${dieText} ${formatSignedMod(bonus)} → ${res.total}`,
        isCritical: res.explosionKind === 'crit',
        isFumble: res.explosionKind === 'fumble',
        isPoolRoll: false,
      };
    }
    const die = Math.floor(safeRng() * 10) + 1;
    const total = die + bonus;
    return {
      ok: true,
      systemId: npc.systemId,
      kind: resolvedKind,
      labelKey,
      formula: formatDieFormula('1d10', bonus),
      rolls: [die],
      total,
      breakdown: bonus === 0 ? `1d10[${die}] → ${total}` : `1d10[${die}] ${formatSignedMod(bonus)} → ${total}`,
      isCritical: false,
      isFumble: false,
      isPoolRoll: false,
    };
  }

  if (!isWodSystem(npc.systemId) && (kind === 'attack' || kind === 'initiative' || kind === 'damage')) {
    if (kind === 'damage') return rollDamageFormula(npc.systemId, '1d6', safeRng);
    const res = rollD20Check({ mode: 'normal', bonus: 0, rng: safeRng });
    return {
      ok: true,
      systemId: npc.systemId,
      kind,
      labelKey: kind === 'attack' ? 'storyteller.npc.rollAttack' : 'storyteller.npc.rollInitiative',
      formula: '1d20',
      rolls: res.dice,
      total: res.total,
      breakdown: `1d20[${res.kept}] → ${res.total}`,
      isCritical: res.isNat20,
      isFumble: res.isNat1,
      isPoolRoll: false,
    };
  }

  const poolKind = kind === 'social' || kind === 'mental' ? kind : 'physical';
  const pool = clampInt(poolKind === 'physical' ? npc.physicalPool : poolKind === 'social' ? npc.socialPool : npc.mentalPool, 1, 15);
  const isV20 = npc.systemId === 'wod-v20';
  const diff = clampInt(npc.difficulty, isV20 ? 2 : 1, 10);
  const res = rollDiceExpression(
    `pool(${pool}, ${diff})`,
    {},
    safeRng,
    isV20 ? { difficulty: diff, rulePreset: 'storyteller-v20' } : { difficulty: diff, rulePreset: 'vampire-v5', hungerDice: 0 },
  );
  const labelKey =
    poolKind === 'physical' ? 'storyteller.npc.rollPhysical' : poolKind === 'social' ? 'storyteller.npc.rollSocial' : 'storyteller.npc.rollMental';
  return {
    ok: res.ok,
    systemId: npc.systemId,
    kind: poolKind,
    labelKey,
    formula: res.resolvedExpression,
    rolls: res.rolls,
    total: res.total,
    breakdown: res.breakdown,
    isCritical: Boolean(res.isCritical),
    isFumble: Boolean(res.isFumble),
    isPoolRoll: true,
    difficulty: res.difficulty,
    outcome: res.outcome,
    status: res.status,
    margin: res.margin,
    rulePreset: res.rulePreset,
    critPairsCount: res.critPairsCount,
  };
}

export function applyNpcHealthDamage(npc: StorytellerNpc, kind: 'superficial' | 'aggravated', delta: number): StorytellerNpc {
  const max = clampInt(npc.healthMax, 1, maxHealthForSystem(npc.systemId));
  const steps = Number.isFinite(delta) ? Math.max(-max, Math.min(max * 2, Math.round(delta))) : 0;
  if (steps === 0) return npc;
  let nextAgg = clampInt(npc.healthAggravated, 0, max);
  let nextSup = clampInt(npc.healthSuperficial, 0, max - nextAgg);
  if (steps > 0) {
    for (let i = 0; i < steps; i += 1) {
      if (kind === 'superficial') {
        if (nextAgg + nextSup < max) nextSup += 1;
        else if (nextSup > 0) { nextSup -= 1; nextAgg = Math.min(max, nextAgg + 1); }
      } else if (nextAgg < max) { nextAgg += 1; nextSup = Math.min(nextSup, max - nextAgg); }
    }
  } else {
    const heal = Math.abs(steps);
    if (kind === 'superficial') nextSup = Math.max(0, nextSup - heal);
    else nextAgg = Math.max(0, nextAgg - heal);
  }
  if (nextSup === npc.healthSuperficial && nextAgg === npc.healthAggravated) return npc;
  return { ...npc, healthSuperficial: nextSup, healthAggravated: nextAgg, updatedAt: nowIsoUtc() };
}

export function applyNpcSimpleHpDelta(npc: StorytellerNpc, delta: number): StorytellerNpc {
  const steps = Number.isFinite(delta) ? Math.round(delta) : 0;
  if (steps === 0) return npc;
  if (isWodSystem(npc.systemId)) return applyNpcHealthDamage(npc, 'superficial', -steps);
  const max = clampInt(npc.healthMax, 1, maxHealthForSystem(npc.systemId));
  const curAgg = clampInt(npc.healthAggravated, 0, max);
  const curSup = clampInt(npc.healthSuperficial, 0, max - curAgg);
  const curHp = Math.max(0, max - curAgg - curSup);
  const nextHp = clampInt(curHp + steps, 0, max);
  const nextSup = max - nextHp;
  if (nextSup === npc.healthSuperficial && npc.healthAggravated === 0) return npc;
  return { ...npc, healthSuperficial: nextSup, healthAggravated: 0, updatedAt: nowIsoUtc() };
}
