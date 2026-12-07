import type { TranslationKey } from '../i18n.ts';
import type { VttSystemScope } from './vttSystemRules.ts';

export type VttTokenConditionTone = 'danger' | 'warn' | 'info' | 'neutral';

export const VTT_MAX_TOKEN_CONDITIONS = 8;

const RAW_CONDITIONS = [
  { id: 'impaired', glyph: '!', tone: 'warn', i18nKey: 'vtt.cond.impaired', systems: ['wod'] },
  { id: 'frenzy', glyph: '▲', tone: 'danger', i18nKey: 'vtt.cond.frenzy', systems: ['wod'] },
  { id: 'prone', glyph: '↓', tone: 'neutral', i18nKey: 'vtt.cond.prone', systems: ['all'] },
  { id: 'concentrating', glyph: '◎', tone: 'info', i18nKey: 'vtt.cond.concentrating', systems: ['dnd5e'] },
  { id: 'stunned', glyph: '★', tone: 'warn', i18nKey: 'vtt.cond.stunned', systems: ['all'] },
  { id: 'bleeding', glyph: '◆', tone: 'danger', i18nKey: 'vtt.cond.bleeding', systems: ['wod', 'cyberpunk'] },
  { id: 'poisoned', glyph: '☠', tone: 'danger', i18nKey: 'vtt.cond.poisoned', systems: ['all'] },
  { id: 'invisible', glyph: '◌', tone: 'info', i18nKey: 'vtt.cond.invisible', systems: ['dnd5e', 'wod'] },
  { id: 'marked', glyph: '⌖', tone: 'warn', i18nKey: 'vtt.cond.marked', systems: ['all'] },
  { id: 'grappled', glyph: '⚓', tone: 'neutral', i18nKey: 'vtt.cond.grappled', systems: ['all'] },
  { id: 'blinded', glyph: '⊘', tone: 'warn', i18nKey: 'vtt.cond.blinded', systems: ['dnd5e'] },
  { id: 'charmed', glyph: '♡', tone: 'info', i18nKey: 'vtt.cond.charmed', systems: ['dnd5e'] },
  { id: 'deafened', glyph: '✕', tone: 'neutral', i18nKey: 'vtt.cond.deafened', systems: ['dnd5e'] },
  { id: 'frightened', glyph: '△', tone: 'warn', i18nKey: 'vtt.cond.frightened', systems: ['dnd5e'] },
  { id: 'incapacitated', glyph: '⊖', tone: 'warn', i18nKey: 'vtt.cond.incapacitated', systems: ['dnd5e'] },
  { id: 'paralyzed', glyph: '‖', tone: 'danger', i18nKey: 'vtt.cond.paralyzed', systems: ['dnd5e'] },
  { id: 'petrified', glyph: '■', tone: 'neutral', i18nKey: 'vtt.cond.petrified', systems: ['dnd5e'] },
  { id: 'restrained', glyph: '⊞', tone: 'warn', i18nKey: 'vtt.cond.restrained', systems: ['dnd5e'] },
  { id: 'unconscious', glyph: '☽', tone: 'danger', i18nKey: 'vtt.cond.unconscious', systems: ['all'] },
  { id: 'seriously_wounded', glyph: '✚', tone: 'warn', i18nKey: 'vtt.cond.seriously_wounded', systems: ['cyberpunk'] },
  { id: 'mortally_wounded', glyph: '†', tone: 'danger', i18nKey: 'vtt.cond.mortally_wounded', systems: ['cyberpunk'] },
  { id: 'in_cover', glyph: '▣', tone: 'info', i18nKey: 'vtt.cond.in_cover', systems: ['cyberpunk'] },
  { id: 'suppressed', glyph: '⇊', tone: 'warn', i18nKey: 'vtt.cond.suppressed', systems: ['cyberpunk'] },
  { id: 'torpor', glyph: '⊗', tone: 'danger', i18nKey: 'vtt.cond.torpor', systems: ['wod'] },
] as const satisfies ReadonlyArray<{
  readonly id: string;
  readonly glyph: string;
  readonly tone: VttTokenConditionTone;
  readonly i18nKey: TranslationKey;
  readonly systems: readonly VttSystemScope[];
}>;

export type VttTokenConditionId = (typeof RAW_CONDITIONS)[number]['id'];

export interface VttTokenConditionDef {
  readonly id: VttTokenConditionId;
  readonly glyph: string;
  readonly tone: VttTokenConditionTone;
  readonly i18nKey: TranslationKey;
  readonly systems: readonly VttSystemScope[];
}

export const VTT_TOKEN_CONDITIONS: readonly VttTokenConditionDef[] = Object.freeze(
  RAW_CONDITIONS.map((c) =>
    Object.freeze({
      ...c,
      systems: Object.freeze([...c.systems]),
    }),
  ),
);

const CONDITION_BY_ID = new Map<string, VttTokenConditionDef>(
  VTT_TOKEN_CONDITIONS.map((c) => [c.id, c]),
);

export function isValidTokenConditionId(value: unknown): value is VttTokenConditionId {
  return typeof value === 'string' && CONDITION_BY_ID.has(value);
}

export function getTokenConditionDef(id: VttTokenConditionId): VttTokenConditionDef {
  const def = CONDITION_BY_ID.get(id);
  if (!def) throw new RangeError('Unknown token condition.');
  return def;
}

export function getTokenConditionsForSystem(scope: VttSystemScope = 'all'): readonly VttTokenConditionDef[] {
  if (scope === 'all') return VTT_TOKEN_CONDITIONS;
  return VTT_TOKEN_CONDITIONS.filter((c) => c.systems.includes('all') || c.systems.includes(scope));
}
