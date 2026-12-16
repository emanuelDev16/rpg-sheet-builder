import { sanitizeUrl } from '../pureHtmlExporter.ts';
import { findDangerousKeyPath } from '../sheetValidation.ts';
import { clampGridSize, snapWorldToGrid, VTT_DEFAULT_GRID_SIZE, VTT_MAX_GRID_SIZE, VTT_MIN_GRID_SIZE } from './camera.ts';
import { cloneFogOfWar, validateFogOfWar } from './fogOfWar.ts';
import { isValidTokenConditionId, VTT_MAX_TOKEN_CONDITIONS } from './tokenConditions.ts';
import type { VttInitiativeEntry, VttScene, VttToken, VttTokenConditionId, VttValidationResult } from './types.ts';
import { isValidVttDistanceMetric, isValidVttSceneSystemId } from './vttSystemRules.ts';

export const VTT_MAX_TOKENS = 100, VTT_MAX_INITIATIVE = 50, VTT_MAX_COORD = 1e9;
export const VTT_MAX_HTTPS_URL_LENGTH = 2048, VTT_MAX_DATA_URL_LENGTH = 512_000, VTT_MAX_SCENE_DIMENSION = 100_000;

const DATA_IMAGE_STRICT_RE = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const isPlainRecord = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v));
const isNonEmptyStr = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isCoord = (v: unknown): v is number => isFiniteNum(v) && Math.abs(v) <= VTT_MAX_COORD;
const isPosBound = (v: unknown, max: number): v is number => isFiniteNum(v) && v > 0 && v <= max;
const dedupeById = <T extends { id: string }>(items: T[]): T[] => {
  const seen = new Set<string>();
  return items.filter((item) => (seen.has(item.id) ? false : (seen.add(item.id), true)));
};
const cloneToken = (t: VttToken): VttToken => ({
  ...t,
  ...(Array.isArray(t.conditions) ? { conditions: [...t.conditions] } : {}),
});
export function makeVttUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  const b = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') globalThis.crypto.getRandomValues(b);
  else for (let i = 0; i < 16; i += 1) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
function resolveActiveTurnIndex(prev: VttInitiativeEntry[], prevIdx: number, next: VttInitiativeEntry[]): number {
  if (next.length === 0) return 0;
  const activeId = prev[prevIdx]?.id;
  const found = activeId !== undefined ? next.findIndex((e) => e.id === activeId) : -1;
  return found >= 0 ? found : (prevIdx >= next.length ? 0 : Math.max(0, prevIdx));
}
function validateUniqueList(raw: unknown, label: string, max: number, checkItem: (item: unknown) => VttValidationResult, errors: string[]): void {
  if (!Array.isArray(raw)) { errors.push(`Scene ${label} must be an array.`); return; }
  if (raw.length > max) { errors.push(`Scene exceeds max ${max} ${label}.`); return; }
  const seen = new Set<string>();
  raw.forEach((item, i) => {
    const r = checkItem(item);
    if (!r.valid) errors.push(`${label}[${i}]: ${r.errors[0]}`);
    else if (seen.has((item as { id: string }).id)) errors.push(`Duplicate ${label} id.`);
    else seen.add((item as { id: string }).id);
  });
}
function guardPlainRecord(raw: unknown, label: string): VttValidationResult | null {
  if (!isPlainRecord(raw)) return { valid: false, errors: [`${label} must be a plain object.`] };
  const danger = findDangerousKeyPath(raw);
  return danger ? { valid: false, errors: [`Forbidden key at ${danger}`] } : null;
}

export function sanitizeVttBackgroundUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > VTT_MAX_DATA_URL_LENGTH) return null;
  const cleaned = sanitizeUrl(raw);
  if (!cleaned) return null;
  if (cleaned.startsWith('https://')) return cleaned.length <= VTT_MAX_HTTPS_URL_LENGTH ? cleaned : null;
  return DATA_IMAGE_STRICT_RE.test(cleaned) && cleaned.length <= VTT_MAX_DATA_URL_LENGTH ? cleaned : null;
}

export function validateVttToken(raw: unknown): VttValidationResult {
  const pre = guardPlainRecord(raw, 'Token');
  if (pre) return pre;
  const r = raw as Record<string, unknown>, errors: string[] = [];
  if (!isNonEmptyStr(r.id, 128)) errors.push('Token id is invalid.');
  if (!isNonEmptyStr(r.name, 120)) errors.push('Token name is invalid.');
  if (!isCoord(r.x) || !isCoord(r.y)) errors.push('Token coordinates out of range.');
  if (!Number.isInteger(r.sizeCells) || (r.sizeCells as number) < 1 || (r.sizeCells as number) > 4) errors.push('Token sizeCells must be 1..4.');
  if (!isNonEmptyStr(r.color, 32)) errors.push('Token color is invalid.');
  if (typeof r.label !== 'string' || r.label.length > 16) errors.push('Token label is invalid.');
  if (typeof r.isHidden !== 'boolean') errors.push('Token isHidden must be boolean.');
  if (r.sheetId !== undefined && !isNonEmptyStr(r.sheetId, 128)) errors.push('Token sheetId is invalid.');
  if (r.ownerUserId !== undefined && !isNonEmptyStr(r.ownerUserId, 128)) errors.push('Token ownerUserId is invalid.');
  if (r.hpCurrent !== undefined && !isFiniteNum(r.hpCurrent)) errors.push('Token hpCurrent must be finite.');
  if (r.hpMax !== undefined && (!isFiniteNum(r.hpMax) || r.hpMax < 0)) errors.push('Token hpMax is invalid.');
  if (r.ac !== undefined && (!isFiniteNum(r.ac) || r.ac < 0 || r.ac > 999)) errors.push('Token ac is invalid.');
  if (r.sp !== undefined && (!isFiniteNum(r.sp) || r.sp < 0 || r.sp > 999)) errors.push('Token sp is invalid.');
  if (r.conditions !== undefined) {
    if (!Array.isArray(r.conditions)) errors.push('Token conditions must be an array.');
    else if (r.conditions.length > VTT_MAX_TOKEN_CONDITIONS) errors.push(`Token exceeds max ${VTT_MAX_TOKEN_CONDITIONS} conditions.`);
    else {
      const seen = new Set<string>();
      for (const c of r.conditions) {
        if (!isValidTokenConditionId(c)) { errors.push('Token contains invalid condition.'); break; }
        if (seen.has(c)) { errors.push('Token contains duplicate condition.'); break; }
        seen.add(c);
      }
    }
  }
  return { valid: errors.length === 0, errors };
}

export function validateVttInitiativeEntry(raw: unknown): VttValidationResult {
  const pre = guardPlainRecord(raw, 'Initiative entry');
  if (pre) return pre;
  const r = raw as Record<string, unknown>, errors: string[] = [];
  if (!isNonEmptyStr(r.id, 128)) errors.push('Initiative id is invalid.');
  if (!isNonEmptyStr(r.name, 120)) errors.push('Initiative name is invalid.');
  if (!isFiniteNum(r.initiative)) errors.push('Initiative score must be finite.');
  if (r.tokenId !== undefined && !isNonEmptyStr(r.tokenId, 128)) errors.push('Initiative tokenId is invalid.');
  if (r.isHidden !== undefined && typeof r.isHidden !== 'boolean') errors.push('Initiative isHidden must be boolean.');
  return { valid: errors.length === 0, errors };
}

export function validateVttScene(raw: unknown): VttValidationResult {
  const pre = guardPlainRecord(raw, 'Scene');
  if (pre) return pre;
  const r = raw as Record<string, unknown>, errors: string[] = [];
  if (!isNonEmptyStr(r.id, 128)) errors.push('Scene id is invalid.');
  if (!isNonEmptyStr(r.name, 120)) errors.push('Scene name is invalid.');
  if (!isFiniteNum(r.gridSize) || r.gridSize < VTT_MIN_GRID_SIZE || r.gridSize > VTT_MAX_GRID_SIZE) errors.push('Scene gridSize out of range.');
  if (!isNonEmptyStr(r.gridColor, 32)) errors.push('Scene gridColor is invalid.');
  if (typeof r.gridVisible !== 'boolean') errors.push('Scene gridVisible must be boolean.');
  if (!isPosBound(r.unitsPerCell, 10_000)) errors.push('Scene unitsPerCell is invalid.');
  if (!isNonEmptyStr(r.unitLabel, 16)) errors.push('Scene unitLabel is invalid.');
  if (r.systemId !== undefined && !isValidVttSceneSystemId(r.systemId)) errors.push('Scene systemId is invalid.');
  if (r.distanceMetric !== undefined && !isValidVttDistanceMetric(r.distanceMetric)) errors.push('Scene distanceMetric is invalid.');
  if (!isPosBound(r.width, VTT_MAX_SCENE_DIMENSION)) errors.push('Scene width is invalid.');
  if (!isPosBound(r.height, VTT_MAX_SCENE_DIMENSION)) errors.push('Scene height is invalid.');
  if (r.backgroundUrl !== undefined && sanitizeVttBackgroundUrl(r.backgroundUrl) === null) errors.push('Scene backgroundUrl is unsafe or invalid.');
  validateUniqueList(r.tokens, 'tokens', VTT_MAX_TOKENS, validateVttToken, errors);
  validateUniqueList(r.initiative, 'initiative', VTT_MAX_INITIATIVE, validateVttInitiativeEntry, errors);
  const initLen = Array.isArray(r.initiative) ? r.initiative.length : 0;
  if (!Number.isInteger(r.activeTurnIndex)) errors.push('Scene activeTurnIndex must be an integer.');
  else if (initLen === 0 && r.activeTurnIndex !== 0) errors.push('Scene activeTurnIndex must be 0 when initiative is empty.');
  else if (initLen > 0 && ((r.activeTurnIndex as number) < 0 || (r.activeTurnIndex as number) >= initLen)) errors.push('Scene activeTurnIndex out of bounds.');
  if (r.fogOfWar !== undefined) { const fog = validateFogOfWar(r.fogOfWar); if (!fog.valid) errors.push(`Scene fogOfWar: ${fog.errors[0]}`); }
  return { valid: errors.length === 0, errors };
}

const DEFAULT_SCENE: VttScene = {
  id: 'scene-1', name: 'Battlemap', gridSize: VTT_DEFAULT_GRID_SIZE, gridColor: '#888888',
  gridVisible: true, unitsPerCell: 5, unitLabel: 'ft', width: 2048, height: 2048,
  tokens: [], initiative: [], activeTurnIndex: 0,
};

function mergeSceneFields(base: VttScene, src?: Partial<VttScene>): VttScene {
  const systemId = isValidVttSceneSystemId(src?.systemId) ? src.systemId : base.systemId;
  const distanceMetric = isValidVttDistanceMetric(src?.distanceMetric) ? src.distanceMetric : base.distanceMetric;
  return {
    ...base,
    name: isNonEmptyStr(src?.name, 120) ? src.name : base.name,
    gridSize: src?.gridSize !== undefined ? clampGridSize(src.gridSize) : base.gridSize,
    gridColor: isNonEmptyStr(src?.gridColor, 32) ? src.gridColor : base.gridColor,
    gridVisible: typeof src?.gridVisible === 'boolean' ? src.gridVisible : base.gridVisible,
    unitsPerCell: isPosBound(src?.unitsPerCell, 10_000) ? src.unitsPerCell : base.unitsPerCell,
    unitLabel: isNonEmptyStr(src?.unitLabel, 16) ? src.unitLabel : base.unitLabel,
    ...(systemId !== undefined ? { systemId } : {}),
    ...(distanceMetric !== undefined ? { distanceMetric } : {}),
    width: isPosBound(src?.width, VTT_MAX_SCENE_DIMENSION) ? src.width : base.width,
    height: isPosBound(src?.height, VTT_MAX_SCENE_DIMENSION) ? src.height : base.height,
  };
}

export function createVttScene(partial?: Partial<VttScene>): VttScene {
  const tokens = Array.isArray(partial?.tokens) ? dedupeById(partial.tokens.filter((t) => validateVttToken(t).valid)).slice(0, VTT_MAX_TOKENS).map(cloneToken) : [];
  const initiative = Array.isArray(partial?.initiative) ? dedupeById(partial.initiative.filter((e) => validateVttInitiativeEntry(e).valid)).slice(0, VTT_MAX_INITIATIVE).map((e) => ({ ...e })) : [];
  const bg = sanitizeVttBackgroundUrl(partial?.backgroundUrl);
  const activeTurnIndex = initiative.length > 0 && Number.isInteger(partial?.activeTurnIndex)
    ? Math.max(0, Math.min(initiative.length - 1, partial!.activeTurnIndex as number)) : 0;
  return {
    ...mergeSceneFields(DEFAULT_SCENE, partial),
    id: isNonEmptyStr(partial?.id, 128) ? partial.id : DEFAULT_SCENE.id,
    ...(bg ? { backgroundUrl: bg } : {}),
    ...(partial?.fogOfWar && validateFogOfWar(partial.fogOfWar).valid ? { fogOfWar: cloneFogOfWar(partial.fogOfWar) } : {}),
    tokens, initiative, activeTurnIndex,
  };
}

export function updateVttScene(scene: VttScene, patch: Partial<Omit<VttScene, 'id' | 'tokens' | 'initiative' | 'fogOfWar'>>): VttScene {
  const next = mergeSceneFields(scene, patch);
  if ('backgroundUrl' in patch) {
    if (patch.backgroundUrl === '' || patch.backgroundUrl === undefined) delete next.backgroundUrl;
    else { const cleaned = sanitizeVttBackgroundUrl(patch.backgroundUrl); if (cleaned) next.backgroundUrl = cleaned; }
  }
  return next;
}

export function addToken(scene: VttScene, token: VttToken): VttScene {
  if (!validateVttToken(token).valid) return scene;
  const idx = scene.tokens.findIndex((t) => t.id === token.id);
  if (idx >= 0) return { ...scene, tokens: scene.tokens.map((t, i) => (i === idx ? cloneToken(token) : t)) };
  return scene.tokens.length >= VTT_MAX_TOKENS ? scene : { ...scene, tokens: [...scene.tokens, cloneToken(token)] };
}
export function updateToken(scene: VttScene, tokenId: string, patch: Partial<Omit<VttToken, 'id'>>): VttScene {
  const idx = scene.tokens.findIndex((t) => t.id === tokenId);
  if (idx < 0) return scene;
  const candidate = cloneToken({ ...scene.tokens[idx], ...patch, id: tokenId });
  return validateVttToken(candidate).valid ? { ...scene, tokens: scene.tokens.map((t, i) => (i === idx ? candidate : t)) } : scene;
}
export function toggleTokenCondition(scene: VttScene, tokenId: string, conditionId: VttTokenConditionId): VttScene {
  if (!isValidTokenConditionId(conditionId)) return scene;
  const target = scene.tokens.find((t) => t.id === tokenId);
  if (!target) return scene;
  const current = Array.from(new Set((Array.isArray(target.conditions) ? target.conditions : []).filter(isValidTokenConditionId))).slice(0, VTT_MAX_TOKEN_CONDITIONS);
  const has = current.includes(conditionId);
  if (!has && current.length >= VTT_MAX_TOKEN_CONDITIONS) return scene;
  const nextConditions = has ? current.filter((c) => c !== conditionId) : [...current, conditionId];
  return updateToken(scene, tokenId, { conditions: nextConditions });
}
export function createBlankVttScene(name = 'Battlemap'): VttScene {
  const cleanName = typeof name === 'string' && name.trim().length > 0 ? name.trim().slice(0, 120) : 'Battlemap';
  return createVttScene({ id: makeVttUuid(), name: cleanName });
}
export function moveToken(scene: VttScene, tokenId: string, x: number, y: number, snap = false): VttScene {
  if (!isCoord(x) || !isCoord(y)) return scene;
  const target = scene.tokens.find((t) => t.id === tokenId);
  if (!target) return scene;
  const pos = snap ? snapWorldToGrid(x, y, scene.gridSize, target.sizeCells) : { x, y };
  return updateToken(scene, tokenId, { x: pos.x, y: pos.y });
}
export function removeToken(scene: VttScene, tokenId: string): VttScene {
  const tokens = scene.tokens.filter((t) => t.id !== tokenId), initiative = scene.initiative.filter((e) => e.tokenId !== tokenId);
  if (tokens.length === scene.tokens.length && initiative.length === scene.initiative.length) return scene;
  return { ...scene, tokens, initiative, activeTurnIndex: resolveActiveTurnIndex(scene.initiative, scene.activeTurnIndex, initiative) };
}
const sortInitiative = (entries: VttInitiativeEntry[]): VttInitiativeEntry[] =>
  [...entries].sort((a, b) => (b.initiative !== a.initiative ? b.initiative - a.initiative : a.name.localeCompare(b.name)));
export function setInitiativeOrder(scene: VttScene, entries: VttInitiativeEntry[]): VttScene {
  const valid = dedupeById(entries.filter((e) => validateVttInitiativeEntry(e).valid)).slice(0, VTT_MAX_INITIATIVE).map((e) => ({ ...e }));
  return { ...scene, initiative: sortInitiative(valid), activeTurnIndex: 0 };
}
export function upsertInitiativeEntry(scene: VttScene, entry: VttInitiativeEntry): VttScene {
  if (!validateVttInitiativeEntry(entry).valid) return scene;
  const exists = scene.initiative.some((e) => e.id === entry.id);
  if (!exists && scene.initiative.length >= VTT_MAX_INITIATIVE) return scene;
  const sorted = sortInitiative(exists ? scene.initiative.map((e) => (e.id === entry.id ? { ...entry } : e)) : [...scene.initiative, { ...entry }]);
  return { ...scene, initiative: sorted, activeTurnIndex: resolveActiveTurnIndex(scene.initiative, scene.activeTurnIndex, sorted) };
}
export function removeInitiativeEntry(scene: VttScene, entryId: string): VttScene {
  const initiative = scene.initiative.filter((e) => e.id !== entryId);
  return initiative.length === scene.initiative.length ? scene : { ...scene, initiative, activeTurnIndex: resolveActiveTurnIndex(scene.initiative, scene.activeTurnIndex, initiative) };
}
export function advanceTurn(scene: VttScene, delta = 1): VttScene {
  const len = scene.initiative.length;
  if (len === 0) return scene.activeTurnIndex === 0 ? scene : { ...scene, activeTurnIndex: 0 };
  return Number.isInteger(delta) ? { ...scene, activeTurnIndex: ((scene.activeTurnIndex + delta) % len + len) % len } : scene;
}
