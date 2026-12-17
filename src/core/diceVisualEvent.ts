import type { RollLogEntry } from './sheetTypes';

export type DiceVisualSides = 4 | 6 | 8 | 10 | 12 | 20;
export type DiceVisualBadge =
  'MESSY_CRITICAL' | 'BESTIAL_FAILURE' | 'BOTCH' | 'CRIT_EXPLOSION' | 'FUMBLE_EXPLOSION' | 'NAT_20' | 'NAT_1';

export const MAX_VISUAL_DICE = 20;
export const EXPLOSION_SPAWN_DELAY_MS = 260;

export interface DiceVisualDie {
  id: string;
  sides: DiceVisualSides;
  finalValue: number;
  isHunger?: boolean;
  isDiscarded?: boolean;
  isExploded?: boolean;
  spawnDelayMs?: number;
}

export interface DiceVisualEvent {
  id: string;
  label: string;
  systemId: string;
  dice: DiceVisualDie[];
  summaryText: string;
  badge?: DiceVisualBadge;
  isCritical: boolean;
  isFumble: boolean;
}

function normalizeSides(n: number): DiceVisualSides {
  if (n === 4 || n === 6 || n === 8 || n === 10 || n === 12 || n === 20) return n;
  return n <= 4 ? 4 : n <= 6 ? 6 : n <= 8 ? 8 : n <= 10 ? 10 : n <= 12 ? 12 : 20;
}

function parseFormulaSides(formula: string): DiceVisualSides[] {
  const out: DiceVisualSides[] = [];
  const re = /(?<![a-zA-Z0-9_])(\d*)d(\d+)\b/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(formula)) !== null && out.length < MAX_VISUAL_DICE) {
    const rawCount = match[1] ? Number(match[1]) : 1;
    const count = Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : 1;
    const sides = normalizeSides(Number(match[2]));
    const limit = Math.min(count, MAX_VISUAL_DICE - out.length);
    for (let i = 0; i < limit; i += 1) out.push(sides);
  }
  return out;
}

const finiteNumbers = (arr: unknown): number[] =>
  Array.isArray(arr) ? arr.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)) : [];

const buildEvent = (
  id: string, label: string, systemId: string, dice: DiceVisualDie[],
  summaryText: string, isCritical: boolean, isFumble: boolean, badge?: DiceVisualBadge,
): DiceVisualEvent => ({ id, label, systemId, dice, summaryText, ...(badge ? { badge } : {}), isCritical, isFumble });

/** Converts an already-resolved RollLogEntry into a deterministic visual dice event. */
export function buildDiceVisualEvent(entry: RollLogEntry, systemId: string): DiceVisualEvent | null {
  const id = typeof entry.id === 'string' && entry.id ? entry.id : 'roll';
  const label = typeof entry.label === 'string' ? entry.label : '';
  const formula = typeof entry.formula === 'string' ? entry.formula : '';
  const summaryText = typeof entry.breakdown === 'string' && entry.breakdown.trim()
    ? entry.breakdown.trim()
    : typeof entry.total === 'number' && Number.isFinite(entry.total) ? `${entry.total}` : '';

  if (!entry.isPoolRoll && entry.d20Dice && entry.d20Dice.length > 0) {
    const d20 = finiteNumbers(entry.d20Dice);
    if (d20.length === 0) return null;
    const rawIdx = typeof entry.d20Kept === 'number' ? d20.indexOf(entry.d20Kept) : 0;
    const keptIdx = rawIdx >= 0 ? rawIdx : 0;
    const kept = d20[keptIdx];
    const dice: DiceVisualDie[] = d20.slice(0, MAX_VISUAL_DICE).map((val, i) => ({
      id: `${id}-d${i}`, sides: 20, finalValue: val, ...(d20.length > 1 && i !== keptIdx ? { isDiscarded: true } : {}),
    }));
    const isCritical = entry.isCritical === true || (entry.isCritical === undefined && kept === 20);
    const isFumble = !isCritical && (entry.isFumble === true || (entry.isFumble === undefined && kept === 1));
    return buildEvent(id, label, systemId, dice, summaryText, isCritical, isFumble, isCritical ? 'NAT_20' : isFumble ? 'NAT_1' : undefined);
  }

  const finiteHunger = typeof entry.hungerDice === 'number' && Number.isFinite(entry.hungerDice) ? entry.hungerDice : null;
  const isWodPool = Boolean(entry.isPoolRoll)
    || entry.rulePreset === 'vampire-v5' || entry.rulePreset === 'storyteller-v20'
    || Boolean(entry.hungerRolls?.length) || (finiteHunger ?? 0) > 0
    || Boolean(entry.normalDice?.length) || Boolean(entry.normalRolls?.length);
  const rolls = finiteNumbers(entry.rolls);

  if (isWodPool) {
    const allowHunger = !entry.isRouseCheck && !entry.isRemorseCheck && (
      entry.rulePreset === 'vampire-v5'
      || (entry.rulePreset !== 'storyteller-v20' && ((finiteHunger ?? 0) > 0 || (entry.hungerRolls?.length ?? 0) > 0))
    );
    const rawHunger = finiteHunger ?? (entry.hungerRolls?.length ?? 0);
    const hungerCount = rolls.length > 0 && allowHunger ? Math.min(rolls.length, Math.max(0, Math.round(rawHunger))) : 0;
    const normalVals = rolls.length > 0 ? rolls.slice(0, rolls.length - hungerCount) : finiteNumbers(entry.normalDice ?? entry.normalRolls);
    const hungerVals = rolls.length > 0 ? rolls.slice(rolls.length - hungerCount) : (allowHunger ? finiteNumbers(entry.hungerRolls) : []);
    if (normalVals.length + hungerVals.length === 0) return null;

    const keepHunger = Math.min(hungerVals.length, MAX_VISUAL_DICE);
    const keepNormal = Math.min(normalVals.length, MAX_VISUAL_DICE - keepHunger);
    const dice: DiceVisualDie[] = [
      ...normalVals.slice(0, keepNormal).map((val, i) => ({ id: `${id}-d${i}`, sides: 10 as const, finalValue: val })),
      ...hungerVals.slice(0, keepHunger).map((val, i) => ({ id: `${id}-h${i}`, sides: 10 as const, finalValue: val, isHunger: true })),
    ];
    const isMessy = Boolean(entry.messyCritical || entry.isMessyCritical || entry.status === 'messy_critical');
    const isBestial = Boolean(entry.bestialFailure || entry.isBestialFailure || entry.status === 'bestial_failure');
    const isBotch = !isBestial && (entry.outcome === 'botch' || Boolean(entry.isFumble));
    const badge: DiceVisualBadge | undefined = isMessy ? 'MESSY_CRITICAL' : isBestial ? 'BESTIAL_FAILURE' : isBotch ? 'BOTCH' : undefined;
    const isCritical = isMessy || Boolean(entry.isCritical) || entry.status === 'critical';
    return buildEvent(id, label, systemId, dice, summaryText, isCritical, !isCritical && (isBestial || isBotch), badge);
  }

  if (rolls.length === 0) return null;
  if (rolls.length >= 2) {
    const isCp1d10 = /^\s*1d10(?:\s*[+-]\s*\d+)*\s*$/i.test(formula) || id.startsWith('log_cp_') || (systemId === 'cyberpunk' && formula === '');
    const [baseDie, explosionDie] = rolls;
    const isCritExp = isCp1d10 && baseDie === 10 && (entry.isCritical === true || (systemId === 'cyberpunk' && entry.isCritical !== false));
    const isFumbleExp = !isCritExp && isCp1d10 && baseDie === 1 && (entry.isFumble === true || (systemId === 'cyberpunk' && entry.isFumble !== false));
    if (isCritExp || isFumbleExp) {
      const dice: DiceVisualDie[] = [
        { id: `${id}-d0`, sides: 10, finalValue: baseDie },
        { id: `${id}-d1`, sides: 10, finalValue: explosionDie, isExploded: true, spawnDelayMs: EXPLOSION_SPAWN_DELAY_MS },
      ];
      return buildEvent(id, label, systemId, dice, summaryText, isCritExp, isFumbleExp, isCritExp ? 'CRIT_EXPLOSION' : 'FUMBLE_EXPLOSION');
    }
  }

  const sidesList = parseFormulaSides(formula);
  const fallbackSides: DiceVisualSides = systemId === 'wod' || systemId === 'cyberpunk' ? 10 : systemId === 'dnd5e' ? 20 : 6;
  const dice: DiceVisualDie[] = rolls.slice(0, MAX_VISUAL_DICE).map((val, i) => ({
    id: `${id}-d${i}`, sides: sidesList[i] ?? sidesList[sidesList.length - 1] ?? fallbackSides, finalValue: val,
  }));
  const singleD20 = rolls.length === 1 && dice[0].sides === 20;
  const badge: DiceVisualBadge | undefined = singleD20
    ? (entry.isCritical === true || (entry.isCritical === undefined && rolls[0] === 20) ? 'NAT_20'
      : entry.isFumble === true || (entry.isFumble === undefined && rolls[0] === 1) ? 'NAT_1' : undefined) : undefined;
  const isCritical = Boolean(entry.isCritical) || badge === 'NAT_20';
  return buildEvent(id, label, systemId, dice, summaryText, isCritical, !isCritical && (Boolean(entry.isFumble) || badge === 'NAT_1'), badge);
}
