import type { CyberpunkCyberwareEntry, CyberpunkWeaponEntry } from '../../cyberpunkRules.ts';
import type { AppLanguage } from '../../i18n.ts';
import type { LocalizedText, SystemCatalogItem } from '../../systems/catalogTypes.ts';

export const CYBERPUNK_CYBERWARE_SLOTS = ['optic', 'neural', 'limb', 'internal', 'external'] as const;
export const CYBERPUNK_WEAPON_CATEGORIES = ['pistol', 'smg', 'rifle', 'shotgun', 'melee'] as const;
export const CYBERPUNK_GEAR_CATEGORIES = ['booster', 'defender', 'attacker', 'anti_ice', 'gear'] as const;

export type CyberpunkCyberwareSlot = (typeof CYBERPUNK_CYBERWARE_SLOTS)[number];
export type CyberpunkWeaponCategory = (typeof CYBERPUNK_WEAPON_CATEGORIES)[number];
export type CyberpunkGearCategory = (typeof CYBERPUNK_GEAR_CATEGORIES)[number];

export type CyberpunkCyberwareTuple = readonly [
  id: string,
  slot: CyberpunkCyberwareSlot,
  humanityLoss: number,
  name: LocalizedText,
  summary: LocalizedText,
];

export type CyberpunkWeaponTuple = readonly [
  id: string,
  category: CyberpunkWeaponCategory,
  skillKey: string,
  damageFormula: string,
  rof: number,
  ammoMax: number,
  name: LocalizedText,
  summary: LocalizedText,
];

export type CyberpunkGearTuple = readonly [
  id: string,
  category: CyberpunkGearCategory,
  tag: string,
  name: LocalizedText,
  summary: LocalizedText,
];

export type CyberpunkWeaponPayload = Omit<CyberpunkWeaponEntry, 'id'>;
export type CyberpunkCyberwarePayload = Omit<CyberpunkCyberwareEntry, 'id'>;
export type CyberpunkGearRowPayload = { col1: string; col2: string };

const isPlainObj = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v));

function readOwnStr(obj: unknown, key: string, fallback: string, maxLen: number): string {
  if (!isPlainObj(obj) || !Object.hasOwn(obj, key)) return fallback;
  const raw = obj[key];
  return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim().slice(0, maxLen) : fallback;
}

function readMetaInt(meta: unknown, key: string, min: number, max: number, fallback: number): number {
  if (!isPlainObj(meta) || !Object.hasOwn(meta, key)) return fallback;
  const raw = meta[key];
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(raw)));
}

/** Maps a weapons catalog item to a schema-safe payload for `handleAddWeapon`. */
export function catalogItemToCyberpunkWeapon(item: SystemCatalogItem, lang: AppLanguage): CyberpunkWeaponPayload {
  const ammoMax = readMetaInt(item.meta, 'ammoMax', 0, 999, 0);
  const notes = readOwnStr(item.summary, lang, '', 500);
  return {
    name: readOwnStr(item.name, lang, 'Sidearm', 120),
    skillKey: readOwnStr(item.meta, 'skillKey', 'handgun', 64),
    damageFormula: readOwnStr(item.meta, 'damageFormula', '2d6', 64),
    rof: readMetaInt(item.meta, 'rof', 1, 4, 1),
    ammoCurrent: ammoMax,
    ammoMax,
    ...(notes ? { notes } : {}),
  };
}

/** Maps a cyberware catalog item to a schema-safe payload for `handleAddCyberware`. */
export function catalogItemToCyberpunkCyberware(item: SystemCatalogItem, lang: AppLanguage): CyberpunkCyberwarePayload {
  const notes = readOwnStr(item.summary, lang, '', 500);
  return {
    name: readOwnStr(item.name, lang, 'Cyberware', 120),
    slot: readOwnStr(item.meta, 'slot', 'neural', 64),
    humanityLoss: readMetaInt(item.meta, 'humanityLoss', 0, 30, 0),
    ...(notes ? { notes } : {}),
  };
}

/** Maps a program or tactical gear catalog item to a `RepeatableRow` pair. */
export function catalogItemToCyberpunkGearRow(item: SystemCatalogItem, lang: AppLanguage): CyberpunkGearRowPayload {
  const col1 = readOwnStr(item.name, lang, '', 120);
  const tag = readOwnStr(item.meta, 'tag', '', 120);
  return {
    col1,
    col2: tag || readOwnStr(item.summary, lang, '', 160),
  };
}
