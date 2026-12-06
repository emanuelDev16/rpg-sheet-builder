import { nowIsoUtc, SYSTEM_OPTIONS, type SystemId } from './sheetTypes.ts';
import { findDangerousKeyPath, isValidIsoDateTime } from './sheetValidation.ts';
import type { VttToken } from './vtt/types.ts';

export type StorytellerNpcArchetype =
  | 'mortal_security' | 'ghoul_retainer' | 'vampire_neonate' | 'inquisition_hunter' | 'custom';
export type StorytellerNpcTemplateKey = Exclude<StorytellerNpcArchetype, 'custom'>;

export interface StorytellerNpc {
  id: string;
  name: string;
  archetype: StorytellerNpcArchetype;
  systemId: SystemId;
  physicalPool: number;
  socialPool: number;
  mentalPool: number;
  healthMax: number;
  healthSuperficial: number;
  healthAggravated: number;
  willpowerMax: number;
  willpowerSuperficial: number;
  difficulty: number;
  powers: string[];
  notes: string;
  updatedAt: string;
}

export type StorytellerNpcTemplate = Pick<
  StorytellerNpc,
  'systemId' | 'physicalPool' | 'socialPool' | 'mentalPool' | 'healthMax' | 'willpowerMax' | 'difficulty' | 'powers'
> & { archetype: StorytellerNpcTemplateKey; labelKey: string };

export interface StorytellerNpcValidationResult { valid: boolean; errors: string[]; }

export const STORYTELLER_NPC_MAX_POWERS = 10;
export const STORYTELLER_NPC_MAX_NOTES = 500;

export const STORYTELLER_NPC_TEMPLATES: readonly StorytellerNpcTemplate[] = [
  {
    archetype: 'mortal_security', labelKey: 'storyteller.npc.archetype.mortal_security', systemId: 'wod',
    physicalPool: 5, socialPool: 3, mentalPool: 4, healthMax: 5, willpowerMax: 4, difficulty: 3, powers: ['Firearms', 'Alertness'],
  },
  {
    archetype: 'ghoul_retainer', labelKey: 'storyteller.npc.archetype.ghoul_retainer', systemId: 'wod',
    physicalPool: 6, socialPool: 4, mentalPool: 4, healthMax: 6, willpowerMax: 5, difficulty: 4, powers: ['Potence 1', 'Blood Bond'],
  },
  {
    archetype: 'vampire_neonate', labelKey: 'storyteller.npc.archetype.vampire_neonate', systemId: 'wod',
    physicalPool: 7, socialPool: 6, mentalPool: 5, healthMax: 7, willpowerMax: 6, difficulty: 4, powers: ['Celerity 2', 'Dominate 1', 'Blood Surge'],
  },
  {
    archetype: 'inquisition_hunter', labelKey: 'storyteller.npc.archetype.inquisition_hunter', systemId: 'wod',
    physicalPool: 6, socialPool: 5, mentalPool: 7, healthMax: 7, willpowerMax: 7, difficulty: 5, powers: ['Tactical Sweep', 'Thermal Optics', 'Incendiary Rounds'],
  },
];

const ALLOWED_ARCHETYPES = new Set<string>(['mortal_security', 'ghoul_retainer', 'vampire_neonate', 'inquisition_hunter', 'custom']);
const ALLOWED_SYSTEM_IDS = new Set<string>(SYSTEM_OPTIONS.map((opt) => opt.id));
const ALLOWED_NPC_KEYS = new Set<string>([
  'id', 'name', 'archetype', 'systemId', 'physicalPool', 'socialPool', 'mentalPool',
  'healthMax', 'healthSuperficial', 'healthAggravated', 'willpowerMax', 'willpowerSuperficial', 'difficulty', 'powers', 'notes', 'updatedAt',
]);

const clampInt = (v: number, min: number, max: number): number =>
  Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : min;

function makeNpcId(): string {
  return typeof globalThis.crypto?.randomUUID === 'function'
    ? `npc_${globalThis.crypto.randomUUID()}`
    : `npc_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
}

export function createNpcFromTemplate(
  archetype: StorytellerNpcTemplateKey,
  overrides: Partial<Omit<StorytellerNpc, 'archetype'>> = {},
): StorytellerNpc {
  const tpl = STORYTELLER_NPC_TEMPLATES.find((t) => t.archetype === archetype) ?? STORYTELLER_NPC_TEMPLATES[0];
  const healthMax = clampInt(overrides.healthMax ?? tpl.healthMax, 1, 20);
  const healthAggravated = clampInt(overrides.healthAggravated ?? 0, 0, healthMax);
  const willpowerMax = clampInt(overrides.willpowerMax ?? tpl.willpowerMax, 1, 15);
  return {
    id: typeof overrides.id === 'string' && overrides.id.trim() ? overrides.id.trim().slice(0, 64) : makeNpcId(),
    name: typeof overrides.name === 'string' && overrides.name.trim() ? overrides.name.trim().slice(0, 80) : tpl.labelKey,
    archetype: tpl.archetype,
    systemId: overrides.systemId && ALLOWED_SYSTEM_IDS.has(overrides.systemId) ? overrides.systemId : tpl.systemId,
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
      .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      .map((p) => p.trim().slice(0, 80))
      .slice(0, STORYTELLER_NPC_MAX_POWERS),
    notes: typeof overrides.notes === 'string' ? overrides.notes.slice(0, STORYTELLER_NPC_MAX_NOTES) : '',
    updatedAt: typeof overrides.updatedAt === 'string' && isValidIsoDateTime(overrides.updatedAt) ? overrides.updatedAt : nowIsoUtc(),
  };
}

export function validateStorytellerNpc(raw: unknown): StorytellerNpcValidationResult {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { valid: false, errors: ['NPC must be a plain object.'] };
  const danger = findDangerousKeyPath(raw);
  if (danger) return { valid: false, errors: [`Forbidden key at ${danger}.`] };
  const r = raw as Record<string, unknown>;
  for (const key of Object.getOwnPropertyNames(r)) {
    if (!ALLOWED_NPC_KEYS.has(key)) errors.push(`Unexpected property "${key}".`);
  }
  const checkTrimStr = (val: unknown, field: string, min: number, max: number) => {
    if (typeof val !== 'string' || val.trim().length < min || val.length > max) errors.push(`${field} invalid.`);
  };
  const checkBoundInt = (val: unknown, field: string, min: number, max: number) => {
    if (typeof val !== 'number' || !Number.isInteger(val) || val < min || val > max) errors.push(`${field} must be ${min}..${max}.`);
  };
  checkTrimStr(r.id, 'id', 1, 64);
  checkTrimStr(r.name, 'name', 1, 80);
  if (typeof r.archetype !== 'string' || !ALLOWED_ARCHETYPES.has(r.archetype)) errors.push('Invalid archetype.');
  if (typeof r.systemId !== 'string' || !ALLOWED_SYSTEM_IDS.has(r.systemId)) errors.push('Invalid systemId.');
  checkBoundInt(r.physicalPool, 'physicalPool', 1, 15);
  checkBoundInt(r.socialPool, 'socialPool', 1, 15);
  checkBoundInt(r.mentalPool, 'mentalPool', 1, 15);
  checkBoundInt(r.healthMax, 'healthMax', 1, 20);
  const hMax = typeof r.healthMax === 'number' && Number.isInteger(r.healthMax) ? clampInt(r.healthMax, 1, 20) : 20;
  checkBoundInt(r.healthAggravated, 'healthAggravated', 0, hMax);
  const hAgg = typeof r.healthAggravated === 'number' && Number.isInteger(r.healthAggravated) ? clampInt(r.healthAggravated, 0, hMax) : 0;
  checkBoundInt(r.healthSuperficial, 'healthSuperficial', 0, Math.max(0, hMax - hAgg));
  checkBoundInt(r.willpowerMax, 'willpowerMax', 1, 15);
  const wMax = typeof r.willpowerMax === 'number' && Number.isInteger(r.willpowerMax) ? clampInt(r.willpowerMax, 1, 15) : 15;
  checkBoundInt(r.willpowerSuperficial, 'willpowerSuperficial', 0, wMax);
  checkBoundInt(r.difficulty, 'difficulty', 1, 10);
  if (!Array.isArray(r.powers) || r.powers.length > STORYTELLER_NPC_MAX_POWERS) errors.push('powers invalid.');
  else r.powers.forEach((p, idx) => checkTrimStr(p, `powers[${idx}]`, 1, 80));
  if (typeof r.notes !== 'string' || r.notes.length > STORYTELLER_NPC_MAX_NOTES) errors.push('notes exceeds max length.');
  if (typeof r.updatedAt !== 'string' || !isValidIsoDateTime(r.updatedAt)) errors.push('Invalid updatedAt.');
  return { valid: errors.length === 0, errors };
}

export function applyNpcHealthDamage(npc: StorytellerNpc, kind: 'superficial' | 'aggravated', delta: number): StorytellerNpc {
  const max = clampInt(npc.healthMax, 1, 20);
  const steps = Number.isFinite(delta) ? Math.max(-max, Math.min(max * 2, Math.round(delta))) : 0;
  if (steps === 0) return npc;
  let nextAgg = clampInt(npc.healthAggravated, 0, max);
  let nextSup = clampInt(npc.healthSuperficial, 0, max - nextAgg);
  if (steps > 0) {
    for (let i = 0; i < steps; i += 1) {
      if (kind === 'superficial') {
        if (nextAgg + nextSup < max) nextSup += 1;
        else if (nextSup > 0) { nextSup -= 1; nextAgg = Math.min(max, nextAgg + 1); }
      } else if (nextAgg < max) {
        nextAgg += 1;
        nextSup = Math.min(nextSup, max - nextAgg);
      }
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

export function npcToVttToken(
  npc: StorytellerNpc,
  coords: { x: number; y: number },
  opts: { tokenId?: string; color?: string; sizeCells?: number; isHidden?: boolean } = {},
): VttToken {
  const clampCoord = (v: number) => (Number.isFinite(v) ? Math.max(-1e9, Math.min(1e9, v)) : 0);
  const label = npc.name.trim().split(/\s+/).map((w) => w[0] ?? '').join('').toUpperCase().slice(0, 4) || 'NPC';
  const hpCurrent = Math.max(0, npc.healthMax - npc.healthAggravated - npc.healthSuperficial);
  return {
    id: typeof opts.tokenId === 'string' && opts.tokenId.trim() ? opts.tokenId.trim().slice(0, 128) : `tok_${npc.id.slice(0, 60)}`,
    name: npc.name.trim().slice(0, 120) || 'NPC',
    x: clampCoord(coords.x),
    y: clampCoord(coords.y),
    sizeCells: clampInt(opts.sizeCells ?? 1, 1, 4),
    color: typeof opts.color === 'string' && opts.color.trim() ? opts.color.trim().slice(0, 32) : '#991b1b',
    label,
    hpCurrent,
    hpMax: npc.healthMax,
    isHidden: opts.isHidden ?? true,
  };
}
