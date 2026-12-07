import { findDangerousKeyPath } from '../sheetValidation.ts';
import type { VttLocalWorkspace, VttScene } from './types.ts';
import { validateVttScene } from './vttSceneModel.ts';

export { makeVttUuid } from './vttSceneModel.ts';

export const VTT_LOCAL_DB_NAME = 'gridsheet-vtt-db';
export const VTT_LOCAL_DB_VERSION = 1;
export const VTT_LOCAL_STORE_NAME = 'scenes';
export const VTT_LOCAL_DEFAULT_KEY = 'solo-active';
export const VTT_LOCAL_STORAGE_PREFIX = 'gridsheet_vtt_scene_v1:';
export const VTT_MAX_LOCAL_SCENES = 20;

export interface VttLocalStore {
  loadScene(key?: string): Promise<VttScene | null>;
  saveScene(scene: VttScene, key?: string): Promise<boolean>;
  clearScene(key?: string): Promise<void>;
  loadWorkspace?(key?: string): Promise<VttLocalWorkspace | null>;
  saveWorkspace?(ws: VttLocalWorkspace, key?: string): Promise<boolean>;
}

function getIdbFactory(): IDBFactory | null {
  try {
    return typeof indexedDB !== 'undefined' ? indexedDB : null;
  } catch {
    return null;
  }
}

function getLocalStorageSafe(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function openVttDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const idb = getIdbFactory();
    if (!idb) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = idb.open(VTT_LOCAL_DB_NAME, VTT_LOCAL_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(VTT_LOCAL_STORE_NAME)) {
        db.createObjectStore(VTT_LOCAL_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open VTT IndexedDB'));
    req.onblocked = () => reject(new Error('VTT IndexedDB open blocked'));
  });
}

async function withVttStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openVttDb();
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let result!: T;
    const finish = (err?: unknown) => {
      if (settled) return;
      settled = true;
      try { db.close(); } catch { /* noop */ }
      if (err !== undefined) reject(err);
      else resolve(result);
    };
    try {
      const tx = db.transaction(VTT_LOCAL_STORE_NAME, mode);
      const req = run(tx.objectStore(VTT_LOCAL_STORE_NAME));
      req.onsuccess = () => { result = req.result; };
      req.onerror = () => finish(req.error ?? new Error('IDB request failed'));
      tx.oncomplete = () => finish();
      tx.onerror = () => finish(tx.error ?? new Error('IDB transaction failed'));
      tx.onabort = () => finish(tx.error ?? new Error('IDB transaction aborted'));
    } catch (err) {
      finish(err);
    }
  });
}

function extractWorkspace(raw: unknown, rejectDuplicatesAndOverflow: boolean): VttLocalWorkspace | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || findDangerousKeyPath(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.activeSceneId !== 'string' || r.activeSceneId.trim().length === 0 || r.activeSceneId.length > 128) return null;
  if (!Array.isArray(r.scenes) || r.scenes.length === 0) return null;
  if (rejectDuplicatesAndOverflow && r.scenes.length > VTT_MAX_LOCAL_SCENES) return null;
  const seen = new Set<string>();
  const scenes: VttScene[] = [];
  for (const s of r.scenes) {
    if (!validateVttScene(s).valid) return null;
    const scene = s as VttScene;
    if (seen.has(scene.id)) {
      if (rejectDuplicatesAndOverflow) return null;
      continue;
    }
    seen.add(scene.id);
    scenes.push(scene);
  }
  const capped = scenes.slice(0, VTT_MAX_LOCAL_SCENES);
  const activeSceneId = capped.some((s) => s.id === r.activeSceneId) ? r.activeSceneId : capped[0].id;
  return { activeSceneId, scenes: capped };
}

function parseValidatedWorkspace(raw: unknown): VttLocalWorkspace | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || findDangerousKeyPath(raw)) return null;
  if (Array.isArray((raw as Record<string, unknown>).scenes)) return extractWorkspace(raw, true);
  if (validateVttScene(raw).valid) {
    const scene = raw as VttScene;
    return { activeSceneId: scene.id, scenes: [scene] };
  }
  return null;
}

const prepareWorkspaceForSave = (ws: unknown): VttLocalWorkspace | null => extractWorkspace(ws, false);

export async function loadLocalVttWorkspace(key = VTT_LOCAL_DEFAULT_KEY): Promise<VttLocalWorkspace | null> {
  if (getIdbFactory()) {
    try {
      const raw = await withVttStore('readonly', (s) => s.get(key));
      return parseValidatedWorkspace(raw);
    } catch {
      // Fallback to localStorage only if IDB fails/unavailable
    }
  }
  const ls = getLocalStorageSafe();
  if (!ls) return null;
  try {
    const rawJson = ls.getItem(VTT_LOCAL_STORAGE_PREFIX + key);
    return rawJson ? parseValidatedWorkspace(JSON.parse(rawJson)) : null;
  } catch {
    return null;
  }
}

export async function saveLocalVttWorkspace(ws: VttLocalWorkspace, key = VTT_LOCAL_DEFAULT_KEY): Promise<boolean> {
  const prepared = prepareWorkspaceForSave(ws);
  if (!prepared) return false;
  if (getIdbFactory()) {
    try {
      await withVttStore('readwrite', (s) => s.put(prepared, key));
      return true;
    } catch {
      // Fallback to localStorage only if IDB fails/unavailable
    }
  }
  const ls = getLocalStorageSafe();
  if (!ls) return false;
  try {
    ls.setItem(VTT_LOCAL_STORAGE_PREFIX + key, JSON.stringify(prepared));
    return true;
  } catch {
    return false;
  }
}

export async function loadLocalVttScene(key = VTT_LOCAL_DEFAULT_KEY): Promise<VttScene | null> {
  const ws = await loadLocalVttWorkspace(key);
  if (!ws) return null;
  return ws.scenes.find((s) => s.id === ws.activeSceneId) ?? ws.scenes[0] ?? null;
}

export async function saveLocalVttScene(scene: VttScene, key = VTT_LOCAL_DEFAULT_KEY): Promise<boolean> {
  if (!validateVttScene(scene).valid) return false;
  const existing = await loadLocalVttWorkspace(key);
  const hasExisting = existing?.scenes.some((s) => s.id === scene.id) ?? false;
  const scenes = hasExisting
    ? existing!.scenes.map((s) => (s.id === scene.id ? scene : s))
    : [scene, ...(existing?.scenes ?? [])];
  return saveLocalVttWorkspace({ activeSceneId: scene.id, scenes }, key);
}

export async function clearLocalVttScene(key = VTT_LOCAL_DEFAULT_KEY): Promise<void> {
  if (getIdbFactory()) {
    try {
      await withVttStore('readwrite', (s) => s.delete(key));
    } catch { /* noop */ }
  }
  const ls = getLocalStorageSafe();
  if (ls) {
    try { ls.removeItem(VTT_LOCAL_STORAGE_PREFIX + key); } catch { /* noop */ }
  }
}

export const defaultVttLocalStore: VttLocalStore = {
  loadScene: loadLocalVttScene,
  saveScene: saveLocalVttScene,
  clearScene: clearLocalVttScene,
  loadWorkspace: loadLocalVttWorkspace,
  saveWorkspace: saveLocalVttWorkspace,
};
