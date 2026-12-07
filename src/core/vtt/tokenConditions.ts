export type VttTokenConditionTone = 'danger' | 'warn' | 'info' | 'neutral';

export const VTT_MAX_TOKEN_CONDITIONS = 8;

const RAW_CONDITIONS = [
  { id: 'impaired', glyph: '!', tone: 'warn', i18nKey: 'vtt.cond.impaired' },
  { id: 'frenzy', glyph: '▲', tone: 'danger', i18nKey: 'vtt.cond.frenzy' },
  { id: 'prone', glyph: '↓', tone: 'neutral', i18nKey: 'vtt.cond.prone' },
  { id: 'concentrating', glyph: '◎', tone: 'info', i18nKey: 'vtt.cond.concentrating' },
  { id: 'stunned', glyph: '★', tone: 'warn', i18nKey: 'vtt.cond.stunned' },
  { id: 'bleeding', glyph: '◆', tone: 'danger', i18nKey: 'vtt.cond.bleeding' },
  { id: 'poisoned', glyph: '☠', tone: 'danger', i18nKey: 'vtt.cond.poisoned' },
  { id: 'invisible', glyph: '◌', tone: 'info', i18nKey: 'vtt.cond.invisible' },
  { id: 'marked', glyph: '⌖', tone: 'warn', i18nKey: 'vtt.cond.marked' },
  { id: 'grappled', glyph: '⚓', tone: 'neutral', i18nKey: 'vtt.cond.grappled' },
] as const satisfies ReadonlyArray<{
  readonly id: string;
  readonly glyph: string;
  readonly tone: VttTokenConditionTone;
  readonly i18nKey: string;
}>;

export type VttTokenConditionDef = (typeof RAW_CONDITIONS)[number];
export type VttTokenConditionId = VttTokenConditionDef['id'];

export const VTT_TOKEN_CONDITIONS: readonly VttTokenConditionDef[] = Object.freeze(
  RAW_CONDITIONS.map((c) => Object.freeze({ ...c })),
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
