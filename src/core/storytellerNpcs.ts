import { MAX_DICE_COUNT, MAX_DICE_SIDES } from './formula.ts';
import { nowIsoUtc, SYSTEM_OPTIONS, type SystemId } from './sheetTypes.ts';
import { findDangerousKeyPath, isValidIsoDateTime } from './sheetValidation.ts';
import type { VttToken } from './vtt/types.ts';
import { VTT_SCENE_SYSTEM_IDS, type VttSceneSystemId } from './vtt/vttSystemRules.ts';

export type StorytellerNpcArchetype =
  | 'mortal_security' | 'ghoul_retainer' | 'vampire_neonate' | 'inquisition_hunter' | 'custom';
export type StorytellerNpcTemplateKey = Exclude<StorytellerNpcArchetype, 'custom'>;
export type StorytellerNpcSystemId = VttSceneSystemId | SystemId;

export interface StorytellerNpcDnd5eStats {
  ac: number; cr?: string; initBonus?: number; attackBonus?: number; damageFormula?: string;
}
export interface StorytellerNpcCyberpunkStats {
  ref?: number; sp?: number; combatBase?: number; damageFormula?: string;
}
export interface StorytellerNpcSystemStats {
  dnd5e?: StorytellerNpcDnd5eStats; cyberpunk?: StorytellerNpcCyberpunkStats;
}

export interface StorytellerNpc {
  id: string; name: string; archetype: StorytellerNpcArchetype; systemId: StorytellerNpcSystemId;
  physicalPool: number; socialPool: number; mentalPool: number;
  healthMax: number; healthSuperficial: number; healthAggravated: number;
  willpowerMax: number; willpowerSuperficial: number; difficulty: number;
  powers: string[]; notes: string; systemStats?: StorytellerNpcSystemStats; updatedAt: string;
}

export type StorytellerNpcTemplate = Pick<
  StorytellerNpc,
  'systemId' | 'physicalPool' | 'socialPool' | 'mentalPool' | 'healthMax' | 'willpowerMax' | 'difficulty' | 'powers' | 'systemStats'
> & { archetype: StorytellerNpcTemplateKey; labelKey: string };

export interface StorytellerNpcValidationResult { valid: boolean; errors: string[]; }
export const STORYTELLER_NPC_MAX_POWERS = 10;
export const STORYTELLER_NPC_MAX_NOTES = 500;

export const STORYTELLER_NPC_TEMPLATES: readonly StorytellerNpcTemplate[] = [
  { archetype: 'mortal_security', labelKey: 'storyteller.npc.archetype.mortal_security', systemId: 'wod', physicalPool: 5, socialPool: 3, mentalPool: 4, healthMax: 5, willpowerMax: 4, difficulty: 3, powers: ['Firearms', 'Alertness'] },
  { archetype: 'ghoul_retainer', labelKey: 'storyteller.npc.archetype.ghoul_retainer', systemId: 'wod', physicalPool: 6, socialPool: 4, mentalPool: 4, healthMax: 6, willpowerMax: 5, difficulty: 4, powers: ['Potence 1', 'Blood Bond'] },
  { archetype: 'vampire_neonate', labelKey: 'storyteller.npc.archetype.vampire_neonate', systemId: 'wod', physicalPool: 7, socialPool: 6, mentalPool: 5, healthMax: 7, willpowerMax: 6, difficulty: 4, powers: ['Celerity 2', 'Dominate 1', 'Blood Surge'] },
  { archetype: 'inquisition_hunter', labelKey: 'storyteller.npc.archetype.inquisition_hunter', systemId: 'wod', physicalPool: 6, socialPool: 5, mentalPool: 7, healthMax: 7, willpowerMax: 7, difficulty: 5, powers: ['Tactical Sweep', 'Thermal Optics', 'Incendiary Rounds'] },
];

const ALLOWED_ARCHETYPES = new Set<string>(['mortal_security', 'ghoul_retainer', 'vampire_neonate', 'inquisition_hunter', 'custom']);
const ALLOWED_SYSTEM_IDS = new Set<string>([...VTT_SCENE_SYSTEM_IDS, ...SYSTEM_OPTIONS.map((opt) => opt.id)]);
const ALLOWED_NPC_KEYS = new Set<string>([
  'id', 'name', 'archetype', 'systemId', 'physicalPool', 'socialPool', 'mentalPool',
  'healthMax', 'healthSuperficial', 'healthAggravated', 'willpowerMax', 'willpowerSuperficial',
  'difficulty', 'powers', 'notes', 'systemStats', 'updatedAt',
]);
const ALLOWED_STATS_KEYS = new Set(['dnd5e', 'cyberpunk']);
const ALLOWED_DND5E_KEYS = new Set(['ac', 'cr', 'initBonus', 'attackBonus', 'damageFormula']);
const ALLOWED_CP_KEYS = new Set(['ref', 'sp', 'combatBase', 'damageFormula']);
const DAMAGE_FORMULA_RE = /^(\d+)d(\d+)(?:[+-]\d+)?$/;
const DND5E_INT_BOUNDS = [['ac', 1, 30, true], ['initBonus', -10, 20, false], ['attackBonus', -5, 20, false]] as const;
const CP_INT_BOUNDS = [['ref', 1, 10, false], ['sp', 0, 30, false], ['combatBase', 1, 25, false]] as const;

const isPlainObject = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v));
export const maxHealthForSystem = (sys?: string): number => (sys === 'wod' || sys === 'wod-v5' || sys === 'wod-v20' ? 20 : 999);
const clampInt = (v: number, min: number, max: number): number => (Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : min);
const makeNpcId = (): string => (typeof globalThis.crypto?.randomUUID === 'function' ? `npc_${globalThis.crypto.randomUUID()}` : `npc_${Date.now()}_${Math.floor(Math.random() * 1e6)}`);
const isValidDamageFormula = (val: unknown): val is string => {
  if (typeof val !== 'string' || val.length > 24) return false;
  const m = DAMAGE_FORMULA_RE.exec(val);
  return Boolean(m && Number(m[1]) >= 1 && Number(m[1]) <= MAX_DICE_COUNT && Number(m[2]) >= 2 && Number(m[2]) <= MAX_DICE_SIDES);
};
function sanitizeSub<T>(raw: unknown, bounds: readonly (readonly [string, number, number, boolean])[], defaultAc?: number): T | undefined {
  if (!isPlainObject(raw)) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, min, max] of bounds) if (typeof raw[k] === 'number' && Number.isFinite(raw[k])) out[k] = clampInt(raw[k], min, max);
  if (defaultAc !== undefined && out.ac === undefined) out.ac = defaultAc;
  if (defaultAc !== undefined && typeof raw.cr === 'string' && raw.cr.trim()) out.cr = raw.cr.trim().slice(0, 8);
  if (isValidDamageFormula(raw.damageFormula)) out.damageFormula = raw.damageFormula;
  return out as T;
}
function sanitizeSystemStats(stats?: StorytellerNpcSystemStats): StorytellerNpcSystemStats | undefined {
  if (!isPlainObject(stats)) return undefined;
  const dnd5e = sanitizeSub<StorytellerNpcDnd5eStats>(stats.dnd5e, DND5E_INT_BOUNDS, 10);
  const cyberpunk = sanitizeSub<StorytellerNpcCyberpunkStats>(stats.cyberpunk, CP_INT_BOUNDS);
  return dnd5e || cyberpunk ? { ...(dnd5e ? { dnd5e } : {}), ...(cyberpunk ? { cyberpunk } : {}) } : undefined;
}

export function createNpcFromTemplate(archetype: StorytellerNpcTemplateKey, overrides: Partial<Omit<StorytellerNpc, 'archetype'>> = {}): StorytellerNpc {
  const tpl = STORYTELLER_NPC_TEMPLATES.find((t) => t.archetype === archetype) ?? STORYTELLER_NPC_TEMPLATES[0];
  const systemId: StorytellerNpcSystemId = overrides.systemId && ALLOWED_SYSTEM_IDS.has(overrides.systemId) ? overrides.systemId : tpl.systemId;
  const healthMax = clampInt(overrides.healthMax ?? tpl.healthMax, 1, maxHealthForSystem(systemId));
  const healthAggravated = clampInt(overrides.healthAggravated ?? 0, 0, healthMax);
  const willpowerMax = clampInt(overrides.willpowerMax ?? tpl.willpowerMax, 1, 15);
  const systemStats = sanitizeSystemStats(overrides.systemStats ?? tpl.systemStats);
  return {
    id: typeof overrides.id === 'string' && overrides.id.trim() ? overrides.id.trim().slice(0, 64) : makeNpcId(),
    name: typeof overrides.name === 'string' && overrides.name.trim() ? overrides.name.trim().slice(0, 80) : tpl.labelKey,
    archetype: tpl.archetype,
    systemId,
    physicalPool: clampInt(overrides.physicalPool ?? tpl.physicalPool, 1, 15),
    socialPool: clampInt(overrides.socialPool ?? tpl.socialPool, 1, 15),
    mentalPool: clampInt(overrides.mentalPool ?? tpl.mentalPool, 1, 15),
    healthMax,
    healthSuperficial: clampInt(overrides.healthSuperficial ?? 0, 0, healthMax - healthAggravated),
    healthAggravated,
    willpowerMax,
    willpowerSuperficial: clampInt(overrides.willpowerSuperficial ?? 0, 0, willpowerMax),
    difficulty: clampInt(overrides.difficulty ?? tpl.difficulty, 1, 10),
    powers: (Array.isArray(overrides.powers) ? overrides.powers : tpl.powers)
      .filter((p): p is string => typeof p === 'string' && p.trim().length > 0).map((p) => p.trim().slice(0, 80)).slice(0, STORYTELLER_NPC_MAX_POWERS),
    notes: typeof overrides.notes === 'string' ? overrides.notes.slice(0, STORYTELLER_NPC_MAX_NOTES) : '',
    ...(systemStats ? { systemStats } : {}),
    updatedAt: typeof overrides.updatedAt === 'string' && isValidIsoDateTime(overrides.updatedAt) ? overrides.updatedAt : nowIsoUtc(),
  };
}

function checkKeys(r: Record<string, unknown>, allowed: Set<string>, prefix: string, errors: string[]): void {
  for (const key of Object.getOwnPropertyNames(r)) if (!allowed.has(key)) errors.push(`Unexpected property "${prefix}${key}".`);
}
const checkTrimStr = (val: unknown, field: string, min: number, max: number, errors: string[]): void => {
  if (typeof val !== 'string' || val.trim().length < min || val.length > max) errors.push(`${field} invalid.`);
};
const checkBoundInt = (val: unknown, field: string, min: number, max: number, errors: string[]): void => {
  if (typeof val !== 'number' || !Number.isInteger(val) || val < min || val > max) errors.push(`${field} must be ${min}..${max}.`);
};
function validateSubStats(
  raw: unknown, prefix: string, allowedKeys: Set<string>,
  bounds: readonly (readonly [string, number, number, boolean])[], errors: string[], hasCr = false,
): void {
  if (!isPlainObject(raw)) { errors.push(`${prefix} must be a plain object.`); return; }
  checkKeys(raw, allowedKeys, `${prefix}.`, errors);
  for (const [field, min, max, required] of bounds) {
    if (raw[field] !== undefined) checkBoundInt(raw[field], `${prefix}.${field}`, min, max, errors);
    else if (required) errors.push(`${prefix}.${field} is required.`);
  }
  if (hasCr && raw.cr !== undefined) checkTrimStr(raw.cr, `${prefix}.cr`, 1, 8, errors);
  if (raw.damageFormula !== undefined && !isValidDamageFormula(raw.damageFormula)) errors.push(`${prefix}.damageFormula invalid.`);
}

export function validateStorytellerNpc(raw: unknown): StorytellerNpcValidationResult {
  const errors: string[] = [];
  if (!isPlainObject(raw)) return { valid: false, errors: ['NPC must be a plain object.'] };
  const danger = findDangerousKeyPath(raw);
  if (danger) return { valid: false, errors: [`Forbidden key at ${danger}.`] };
  checkKeys(raw, ALLOWED_NPC_KEYS, '', errors);
  checkTrimStr(raw.id, 'id', 1, 64, errors);
  checkTrimStr(raw.name, 'name', 1, 80, errors);
  if (typeof raw.archetype !== 'string' || !ALLOWED_ARCHETYPES.has(raw.archetype)) errors.push('Invalid archetype.');
  if (typeof raw.systemId !== 'string' || !ALLOWED_SYSTEM_IDS.has(raw.systemId)) errors.push('Invalid systemId.');
  for (const [k, min, max] of [['physicalPool', 1, 15], ['socialPool', 1, 15], ['mentalPool', 1, 15], ['difficulty', 1, 10]] as const) {
    checkBoundInt(raw[k], k, min, max, errors);
  }
  const hLim = maxHealthForSystem(typeof raw.systemId === 'string' ? raw.systemId : 'wod');
  checkBoundInt(raw.healthMax, 'healthMax', 1, hLim, errors);
  const hMax = typeof raw.healthMax === 'number' && Number.isInteger(raw.healthMax) ? clampInt(raw.healthMax, 1, hLim) : hLim;
  checkBoundInt(raw.healthAggravated, 'healthAggravated', 0, hMax, errors);
  const hAgg = typeof raw.healthAggravated === 'number' && Number.isInteger(raw.healthAggravated) ? clampInt(raw.healthAggravated, 0, hMax) : 0;
  checkBoundInt(raw.healthSuperficial, 'healthSuperficial', 0, Math.max(0, hMax - hAgg), errors);
  checkBoundInt(raw.willpowerMax, 'willpowerMax', 1, 15, errors);
  const wMax = typeof raw.willpowerMax === 'number' && Number.isInteger(raw.willpowerMax) ? clampInt(raw.willpowerMax, 1, 15) : 15;
  checkBoundInt(raw.willpowerSuperficial, 'willpowerSuperficial', 0, wMax, errors);
  if (!Array.isArray(raw.powers) || raw.powers.length > STORYTELLER_NPC_MAX_POWERS) errors.push('powers invalid.');
  else raw.powers.forEach((p, idx) => checkTrimStr(p, `powers[${idx}]`, 1, 80, errors));
  if (typeof raw.notes !== 'string' || raw.notes.length > STORYTELLER_NPC_MAX_NOTES) errors.push('notes exceeds max length.');
  if (raw.systemStats !== undefined) {
    if (!isPlainObject(raw.systemStats)) errors.push('systemStats must be a plain object.');
    else {
      checkKeys(raw.systemStats, ALLOWED_STATS_KEYS, 'systemStats.', errors);
      if (raw.systemStats.dnd5e !== undefined) validateSubStats(raw.systemStats.dnd5e, 'systemStats.dnd5e', ALLOWED_DND5E_KEYS, DND5E_INT_BOUNDS, errors, true);
      if (raw.systemStats.cyberpunk !== undefined) validateSubStats(raw.systemStats.cyberpunk, 'systemStats.cyberpunk', ALLOWED_CP_KEYS, CP_INT_BOUNDS, errors);
    }
  }
  if (typeof raw.updatedAt !== 'string' || !isValidIsoDateTime(raw.updatedAt)) errors.push('Invalid updatedAt.');
  return { valid: errors.length === 0, errors };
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
  return { ...npc, healthSuperficial: nextSup, healthAggravated: nextAgg, updatedAt: nowIsoUtc() };
}

export function adjustNpcWillpower(npc: StorytellerNpc, delta: number): StorytellerNpc {
  const max = clampInt(npc.willpowerMax, 1, 15);
  const steps = Number.isFinite(delta) ? Math.round(delta) : 0;
  if (steps === 0) return npc;
  return { ...npc, willpowerSuperficial: clampInt(npc.willpowerSuperficial + steps, 0, max), updatedAt: nowIsoUtc() };
}

export function npcToVttToken(npc: StorytellerNpc, coords: { x: number; y: number }, opts: { tokenId?: string; color?: string; sizeCells?: number; isHidden?: boolean } = {}): VttToken {
  const clampCoord = (v: number) => (Number.isFinite(v) ? Math.max(-1e9, Math.min(1e9, v)) : 0);
  const label = npc.name.trim().split(/\s+/).map((w) => w[0] ?? '').join('').toUpperCase().slice(0, 4) || 'NPC';
  const hpMax = clampInt(npc.healthMax, 1, maxHealthForSystem(npc.systemId));
  const agg = clampInt(npc.healthAggravated, 0, hpMax), sup = clampInt(npc.healthSuperficial, 0, hpMax - agg);
  const ac = npc.systemId === 'dnd5e' && typeof npc.systemStats?.dnd5e?.ac === 'number' && Number.isFinite(npc.systemStats.dnd5e.ac) ? clampInt(npc.systemStats.dnd5e.ac, 1, 30) : undefined;
  const sp = npc.systemId === 'cyberpunk' && typeof npc.systemStats?.cyberpunk?.sp === 'number' && Number.isFinite(npc.systemStats.cyberpunk.sp) ? clampInt(npc.systemStats.cyberpunk.sp, 0, 30) : undefined;
  return {
    id: typeof opts.tokenId === 'string' && opts.tokenId.trim() ? opts.tokenId.trim().slice(0, 128) : `tok_${npc.id.slice(0, 60)}`,
    name: npc.name.trim().slice(0, 120) || 'NPC',
    x: clampCoord(coords.x), y: clampCoord(coords.y), sizeCells: clampInt(opts.sizeCells ?? 1, 1, 4),
    color: typeof opts.color === 'string' && opts.color.trim() ? opts.color.trim().slice(0, 32) : '#991b1b',
    label, hpCurrent: Math.max(0, hpMax - agg - sup), hpMax,
    ...(ac !== undefined ? { ac } : {}), ...(sp !== undefined ? { sp } : {}), isHidden: opts.isHidden ?? true,
  };
}
