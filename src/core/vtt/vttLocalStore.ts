import type { VttScene } from './types.ts';
import { validateVttScene } from './vttSceneModel.ts';

export const VTT_LOCAL_DB_NAME = 'gridsheet-vtt-db';
export const VTT_LOCAL_DB_VERSION = 1;
export const VTT_LOCAL_STORE_NAME = 'scenes';
export const VTT_LOCAL_DEFAULT_KEY = 'solo-active';
export const VTT_LOCAL_STORAGE_PREFIX = 'gridsheet_vtt_scene_v1:';

export interface VttLocalStore {
  loadScene(key?: string): Promise<VttScene | null>;
  saveScene(scene: VttScene, key?: string): Promise<boolean>;
  clearScene(key?: string): Promise<void>;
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

function parseValidatedScene(raw: unknown): VttScene | null {
  return validateVttScene(raw).valid ? (raw as VttScene) : null;
}

export async function loadLocalVttScene(key = VTT_LOCAL_DEFAULT_KEY): Promise<VttScene | null> {
  if (getIdbFactory()) {
    try {
      const raw = await withVttStore('readonly', (s) => s.get(key));
      return parseValidatedScene(raw);
    } catch {
      // Fallback to localStorage only if IDB fails/unavailable
    }
  }
  const ls = getLocalStorageSafe();
  if (!ls) return null;
  try {
    const rawJson = ls.getItem(VTT_LOCAL_STORAGE_PREFIX + key);
    return rawJson ? parseValidatedScene(JSON.parse(rawJson)) : null;
  } catch {
    return null;
  }
}

export async function saveLocalVttScene(scene: VttScene, key = VTT_LOCAL_DEFAULT_KEY): Promise<boolean> {
  if (!validateVttScene(scene).valid) return false;
  if (getIdbFactory()) {
    try {
      await withVttStore('readwrite', (s) => s.put(scene, key));
      return true;
    } catch {
      // Fallback to localStorage only if IDB fails/unavailable
    }
  }
  const ls = getLocalStorageSafe();
  if (!ls) return false;
  try {
    ls.setItem(VTT_LOCAL_STORAGE_PREFIX + key, JSON.stringify(scene));
    return true;
  } catch {
    return false;
  }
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
};

export function makeVttUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  const b = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') globalThis.crypto.getRandomValues(b);
  else for (let i = 0; i < 16; i += 1) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
