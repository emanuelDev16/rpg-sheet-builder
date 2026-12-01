import type { CharacterSheetState, SheetCard, SheetField, XpLedgerEntry, XpState } from './sheetModel.ts';

export const CYBERPUNK_IP_MAX_LEVEL = 10;
export const CYBERPUNK_IP_LEDGER_MAX = 40;
export const CYBERPUNK_IP_MULTIPLIERS = { skill_x1: 20, skill_x2: 40, role: 60 } as const;
export const CYBERPUNK_DEFAULT_DIFFICULT_SKILLS: ReadonlySet<string> = new Set([
  'autofire', 'heavy_weapons', 'martial_arts', 'pilot_air_vehicle', 'demolitions',
  'electronics_security_tech', 'electronics', 'paramedic', 'cybertech', 'weaponstech',
  'surgery', 'medical_tech', 'fogo_automatico', 'armas_pesadas', 'artes_marciais',
  'demolicao', 'paramedico', 'cirurgia',
]);
const CYBERPUNK_ROLE_KEYS = new Set([
  'interface', 'role', 'role_ability', 'papel', 'habilidade_papel', 'habilidade_de_papel',
  'combat_awareness', 'charismatic_impact', 'credibility', 'teamwork', 'maker', 'medicine', 'backup', 'moto', 'operator',
]);
const CYBERPUNK_STAT_KEYS = new Set([
  'int', 'intelligence', 'intelecto', 'inteligencia', 'ref', 'reflex', 'reflexes', 'reflexos', 'forca',
  'dex', 'dexterity', 'destreza', 'tech', 'technique', 'tecnica', 'cool', 'autocontrole', 'frieza',
  'will', 'willpower', 'vontade', 'determinacao', 'luck', 'sorte', 'move', 'movement', 'movimento',
  'deslocamento', 'body', 'corpo', 'fisico', 'constituicao', 'strength', 'stamina', 'emp', 'empathy', 'empatia',
]);
const IGNORED_NUMERIC_KEYS = new Set([
  'nivel', 'level', 'sp', 'armor_sp', 'hp', 'pv', 'humanity', 'humanidade',
  'eb', 'eurobucks', 'eddies', 'reputation', 'rep', 'luck_current', 'wound_penalty',
]);
const X2_TAG_RE = /(?:^|[\s(\[])[x×]2(?:$|[\s)\]])/i;

export type CyberpunkIpKind = keyof typeof CYBERPUNK_IP_MULTIPLIERS;
export type CyberpunkTraitKind = CyberpunkIpKind | 'stat';
export interface CyberpunkIpOptions { difficultSkills?: readonly string[]; roleFields?: readonly string[]; statFields?: readonly string[]; onlyEligible?: boolean; }
export interface CyberpunkIpBalance { totalEarned: number; spent: number; available: number; }
export interface CyberpunkIpTrait {
  fieldId: string; key: string; label: string; cardId: string; kind: CyberpunkTraitKind;
  currentLevel: number; nextLevel: number; maxLevel: number; cost: number | null;
  eligible: boolean; reason?: string; affordable: boolean;
}
export interface CyberpunkIpUpgradeOptions extends CyberpunkIpOptions { id?: string; timestamp?: string; }
export interface CyberpunkIpUpgradeResult { ok: boolean; sheet: CharacterSheetState; trait?: CyberpunkIpTrait; cost?: number; eligible?: boolean; error?: string; }
export interface CyberpunkIpUndoResult { ok: boolean; sheet: CharacterSheetState; revertedEntry: XpLedgerEntry | null; refundedIp: number; error?: string; }
export interface CyberpunkIpAwardResult { ok: boolean; sheet: CharacterSheetState; balance: CyberpunkIpBalance; error?: string; }

const normToken = (raw: unknown): string => (typeof raw === 'string'
  ? raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/[\s-]+/g, '_') : '');
const toSet = (list?: readonly string[]): Set<string> => new Set((list ?? []).map(normToken).filter(Boolean));
const nonNegInt = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.trunc(v)) : 0);
const safeStr = (v: unknown, fallback: string, maxLen: number): string =>
  (typeof v === 'string' && v.trim().length > 0 ? v.trim().slice(0, maxLen) : fallback);
const makeEntryId = (prefix: string): string => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`.slice(0, 64);
const normalizeXp = (xp?: Partial<XpState> | null): XpState => ({
  totalEarned: nonNegInt(xp?.totalEarned), spent: nonNegInt(xp?.spent), ledger: Array.isArray(xp?.ledger) ? xp.ledger : [],
});

/** Computes RAW Improvement Points (IP) cost for +1 rank (`novoNível * multiplier`) up to cap 10. */
export function getCyberpunkIpCost(currentLevel: number, kind: CyberpunkTraitKind): number | null {
  if (kind === 'stat' || !Number.isFinite(currentLevel)) return null;
  const lvl = Math.trunc(currentLevel);
  return lvl < 0 || lvl >= CYBERPUNK_IP_MAX_LEVEL ? null : (lvl + 1) * CYBERPUNK_IP_MULTIPLIERS[kind];
}

/** Reads current Cyberpunk IP balance (`totalEarned`, `spent`, `available`) from `sheet.xp`. */
export function getCyberpunkIpBalance(sheet: Pick<CharacterSheetState, 'xp'>): CyberpunkIpBalance {
  const { totalEarned, spent } = normalizeXp(sheet.xp);
  return { totalEarned, spent, available: Math.max(0, totalEarned - spent) };
}

interface OptionSets { statSet: Set<string>; roleSet: Set<string>; diffSet: Set<string>; }

function classifyCyberpunkField(card: SheetCard, field: SheetField, sets: OptionSets): CyberpunkTraitKind | null {
  if (field.kind !== 'number') return null;
  const keyNorm = normToken(field.key);
  const labelNorm = normToken(field.label);
  if (!keyNorm || IGNORED_NUMERIC_KEYS.has(keyNorm)) return null;
  const idNorm = normToken(field.id);
  const matches = (set: ReadonlySet<string>) => set.has(idNorm) || set.has(keyNorm) || (labelNorm !== '' && set.has(labelNorm));

  if (matches(sets.statSet)) return 'stat';
  if (matches(sets.roleSet) || field.xpCategory === 'discipline' || matches(CYBERPUNK_ROLE_KEYS) || card.id === 'card_role' || card.id === 'card_papel') {
    return 'role';
  }
  if (field.xpCategory === 'attribute' || field.attributeGroup !== undefined || matches(CYBERPUNK_STAT_KEYS) || (card.id === 'card_atributos' && field.xpCategory !== 'skill')) {
    return 'stat';
  }
  const hasX2Tag = (typeof field.hint === 'string' && X2_TAG_RE.test(field.hint)) || (typeof field.label === 'string' && X2_TAG_RE.test(field.label));
  return matches(sets.diffSet) || matches(CYBERPUNK_DEFAULT_DIFFICULT_SKILLS) || hasX2Tag ? 'skill_x2' : 'skill_x1';
}

/** Lists Cyberpunk numeric traits classified as `skill_x1`, `skill_x2`, `role`, or locked `stat`. */
export function listCyberpunkUpgradableTraits(sheet: CharacterSheetState, options: CyberpunkIpOptions = {}): CyberpunkIpTrait[] {
  const { available } = getCyberpunkIpBalance(sheet);
  const sets: OptionSets = { statSet: toSet(options.statFields), roleSet: toSet(options.roleFields), diffSet: toSet(options.difficultSkills) };
  const traits: CyberpunkIpTrait[] = [];
  for (const card of sheet.cards) {
    for (const field of card.fields) {
      const kind = classifyCyberpunkField(card, field, sets);
      if (!kind) continue;
      const currentLevel = nonNegInt(field.value);
      const label = safeStr(field.label, field.key, 100);
      if (kind === 'stat') {
        traits.push({
          fieldId: field.id, key: field.key, label, cardId: card.id, kind, currentLevel, nextLevel: currentLevel,
          maxLevel: CYBERPUNK_IP_MAX_LEVEL, cost: null, eligible: false,
          reason: 'Base STATS cannot be upgraded with Improvement Points (IP).', affordable: false,
        });
        continue;
      }
      const cost = getCyberpunkIpCost(currentLevel, kind);
      const eligible = cost !== null;
      traits.push({
        fieldId: field.id, key: field.key, label, cardId: card.id, kind, currentLevel,
        nextLevel: eligible ? currentLevel + 1 : CYBERPUNK_IP_MAX_LEVEL, maxLevel: CYBERPUNK_IP_MAX_LEVEL,
        cost, eligible, ...(eligible ? {} : { reason: 'Maximum level (10) reached.' }), affordable: eligible && available >= cost,
      });
    }
  }
  return options.onlyEligible ? traits.filter((t) => t.eligible) : traits;
}

/** Immutably awards positive Improvement Points (IP) and logs an auditable `award` entry. */
export function awardCyberpunkIp(
  sheet: CharacterSheetState, amount: number, options: { label?: string; id?: string; timestamp?: string } = {},
): CyberpunkIpAwardResult {
  const delta = typeof amount === 'number' && Number.isFinite(amount) ? Math.trunc(amount) : 0;
  const cur = normalizeXp(sheet.xp);
  if (!Number.isSafeInteger(delta) || delta <= 0 || cur.totalEarned + delta > Number.MAX_SAFE_INTEGER) {
    return { ok: false, sheet, balance: getCyberpunkIpBalance(sheet), error: 'Award amount must be a positive safe integer.' };
  }
  const entry: XpLedgerEntry = {
    id: safeStr(options.id, makeEntryId('cpip'), 64),
    timestamp: safeStr(options.timestamp, new Date().toISOString(), 40),
    kind: 'award', delta, label: safeStr(options.label, `+${delta} IP`, 120),
  };
  const nextSheet: CharacterSheetState = {
    ...sheet, xp: { totalEarned: cur.totalEarned + delta, spent: cur.spent, ledger: [entry, ...cur.ledger].slice(0, CYBERPUNK_IP_LEDGER_MAX) },
  };
  return { ok: true, sheet: nextSheet, balance: getCyberpunkIpBalance(nextSheet) };
}

/** Immutably spends IP to raise an eligible skill (`×1`/`×2`) or Role Ability by +1 up to cap 10. */
export function applyCyberpunkIpUpgrade(
  sheet: CharacterSheetState, targetId: string, options: CyberpunkIpUpgradeOptions = {},
): CyberpunkIpUpgradeResult {
  if (typeof targetId !== 'string' || !targetId.trim()) return { ok: false, sheet, eligible: false, error: 'Trait not found on Cyberpunk sheet.' };
  const traits = listCyberpunkUpgradableTraits(sheet, { ...options, onlyEligible: false });
  const trait = traits.find((t) => t.fieldId === targetId) ?? traits.find((t) => t.key === targetId);
  if (!trait) return { ok: false, sheet, eligible: false, error: 'Trait not found on Cyberpunk sheet.' };
  if (!trait.eligible || trait.cost === null) return { ok: false, sheet, trait, eligible: false, error: trait.reason ?? 'Trait is not eligible for IP upgrade.' };
  const { available } = getCyberpunkIpBalance(sheet);
  if (available < trait.cost) return { ok: false, sheet, trait, cost: trait.cost, eligible: true, error: `Insufficient IP (needed ${trait.cost}, available ${available}).` };
  const cur = normalizeXp(sheet.xp);
  const entry: XpLedgerEntry = {
    id: safeStr(options.id, makeEntryId('cpip_up'), 64), timestamp: safeStr(options.timestamp, new Date().toISOString(), 40),
    kind: 'upgrade', delta: -trait.cost, xpSpent: trait.cost, label: `${trait.label} ${trait.currentLevel} → ${trait.nextLevel}`.slice(0, 120),
    fieldId: trait.fieldId, category: trait.kind === 'role' ? 'discipline' : 'skill', fromValue: trait.currentLevel, toValue: trait.nextLevel,
  };
  const nextCards = sheet.cards.map((c) => (
    c.id === trait.cardId ? { ...c, fields: c.fields.map((f) => (f.id === trait.fieldId ? { ...f, value: trait.nextLevel } : f)) } : c
  ));
  const nextSheet: CharacterSheetState = {
    ...sheet, cards: nextCards,
    xp: { totalEarned: cur.totalEarned, spent: cur.spent + trait.cost, ledger: [entry, ...cur.ledger].slice(0, CYBERPUNK_IP_LEDGER_MAX) },
  };
  return { ok: true, sheet: nextSheet, trait, cost: trait.cost, eligible: true };
}

/** Atomically reverts the latest IP upgrade entry, restoring exact rank and refunding IP spent. */
export function undoLastCyberpunkIpUpgrade(sheet: CharacterSheetState): CyberpunkIpUndoResult {
  const cur = normalizeXp(sheet.xp);
  const idx = cur.ledger.findIndex((e) => Boolean(e && typeof e === 'object' && e.kind === 'upgrade'));
  if (idx === -1) return { ok: false, sheet, revertedEntry: null, refundedIp: 0, error: 'No IP upgrade to undo.' };
  const entry = cur.ledger[idx];
  const fieldId = typeof entry.fieldId === 'string' ? entry.fieldId : '';
  const fromValue = typeof entry.fromValue === 'number' && Number.isFinite(entry.fromValue) ? Math.max(0, Math.trunc(entry.fromValue)) : null;
  if (!fieldId || fromValue === null || !sheet.cards.some((c) => c.fields.some((f) => f.id === fieldId && f.kind === 'number'))) {
    return { ok: false, sheet, revertedEntry: null, refundedIp: 0, error: 'Upgrade entry cannot be atomically reverted.' };
  }
  const refundedIp = typeof entry.xpSpent === 'number' && Number.isFinite(entry.xpSpent) && entry.xpSpent >= 0
    ? Math.trunc(entry.xpSpent)
    : typeof entry.delta === 'number' && Number.isFinite(entry.delta) ? Math.abs(Math.trunc(entry.delta)) : 0;
  const nextCards = sheet.cards.map((c) => (
    c.fields.some((f) => f.id === fieldId && f.kind === 'number')
      ? { ...c, fields: c.fields.map((f) => (f.id === fieldId && f.kind === 'number' ? { ...f, value: fromValue } : f)) } : c
  ));
  const nextSheet: CharacterSheetState = {
    ...sheet, cards: nextCards,
    xp: { totalEarned: cur.totalEarned, spent: Math.max(0, cur.spent - refundedIp), ledger: cur.ledger.filter((_, i) => i !== idx) },
  };
  return { ok: true, sheet: nextSheet, revertedEntry: entry, refundedIp };
}
