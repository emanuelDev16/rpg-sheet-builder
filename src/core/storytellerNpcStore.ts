import { type StorytellerNpc, validateStorytellerNpc } from './storytellerNpcs.ts';

export const STORYTELLER_NPC_DB_NAME = 'gridsheet-storyteller-npcs-db';
export const STORYTELLER_NPC_DB_VERSION = 1;
export const STORYTELLER_NPC_STORE_NAME = 'npcs';
export const STORYTELLER_NPC_LS_KEY = 'gridsheet_storyteller_npcs_v1';
export const STORYTELLER_MAX_NPCS = 100;

export interface StorytellerNpcStore {
  list(): Promise<StorytellerNpc[]>;
  save(npc: StorytellerNpc): Promise<boolean>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
}

export interface StorytellerNpcStoreDeps {
  idbFactory?: IDBFactory | null;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
}

const defaultIdb = (): IDBFactory | null => {
  try { return typeof indexedDB !== 'undefined' ? indexedDB : null; } catch { return null; }
};
const defaultStorage = (): Storage | null => {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
};

function openNpcDb(idb: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = idb.open(STORYTELLER_NPC_DB_NAME, STORYTELLER_NPC_DB_VERSION);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORYTELLER_NPC_STORE_NAME)) {
        req.result.createObjectStore(STORYTELLER_NPC_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open Storyteller NPC DB'));
    req.onblocked = () => reject(new Error('Storyteller NPC DB blocked'));
  });
}

async function runNpcTx<T>(
  idb: IDBFactory,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore, setResult: (val: T) => void, fail: (err: unknown) => void) => void,
  initialResult: T,
): Promise<T> {
  const db = await openNpcDb(idb);
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let result = initialResult;
    const finish = (err?: unknown) => {
      if (settled) return;
      settled = true;
      try { db.close(); } catch { /* noop */ }
      if (err !== undefined) reject(err);
      else resolve(result);
    };
    try {
      const tx = db.transaction(STORYTELLER_NPC_STORE_NAME, mode);
      run(tx.objectStore(STORYTELLER_NPC_STORE_NAME), (v) => { result = v; }, finish);
      tx.oncomplete = () => finish();
      tx.onerror = () => finish(tx.error ?? new Error('IDB transaction failed'));
      tx.onabort = () => finish(tx.error ?? new Error('IDB transaction aborted'));
    } catch (err) {
      finish(err);
    }
  });
}

function filterAndSortNpcs(raw: unknown): StorytellerNpc[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is StorytellerNpc => validateStorytellerNpc(item).valid)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, STORYTELLER_MAX_NPCS);
}

export function createStorytellerNpcStore(deps?: StorytellerNpcStoreDeps): StorytellerNpcStore {
  const resolveIdb = () => (deps && 'idbFactory' in deps ? (deps.idbFactory ?? null) : defaultIdb());
  const resolveStorage = () => (deps && 'storage' in deps ? (deps.storage ?? null) : defaultStorage());

  const readFromStorage = (): StorytellerNpc[] => {
    const ls = resolveStorage();
    if (!ls) return [];
    try {
      const rawJson = ls.getItem(STORYTELLER_NPC_LS_KEY);
      return rawJson ? filterAndSortNpcs(JSON.parse(rawJson)) : [];
    } catch {
      return [];
    }
  };

  const writeToStorage = (npcs: StorytellerNpc[]): boolean => {
    const ls = resolveStorage();
    if (!ls) return false;
    try {
      ls.setItem(STORYTELLER_NPC_LS_KEY, JSON.stringify(npcs));
      return true;
    } catch {
      return false;
    }
  };

  async function list(): Promise<StorytellerNpc[]> {
    const idb = resolveIdb();
    if (idb) {
      try {
        return await runNpcTx<StorytellerNpc[]>(idb, 'readonly', (store, setResult, fail) => {
          const req = store.getAll();
          req.onsuccess = () => setResult(filterAndSortNpcs(req.result));
          req.onerror = () => fail(req.error ?? new Error('IDB getAll failed'));
        }, []);
      } catch {
        // Fallback to localStorage if IDB fails
      }
    }
    return readFromStorage();
  }

  async function save(npc: StorytellerNpc): Promise<boolean> {
    if (!validateStorytellerNpc(npc).valid) return false;
    const idb = resolveIdb();
    if (idb) {
      try {
        return await runNpcTx<boolean>(idb, 'readwrite', (store, setResult, fail) => {
          const keysReq = store.getAllKeys();
          keysReq.onsuccess = () => {
            const keys = keysReq.result;
            if (!keys.includes(npc.id) && keys.length >= STORYTELLER_MAX_NPCS) return;
            const putReq = store.put(npc, npc.id);
            putReq.onsuccess = () => setResult(true);
            putReq.onerror = () => fail(putReq.error ?? new Error('IDB put failed'));
          };
          keysReq.onerror = () => fail(keysReq.error ?? new Error('IDB getAllKeys failed'));
        }, false);
      } catch {
        // Fallback to localStorage if IDB fails
      }
    }
    const current = readFromStorage();
    if (!current.some((item) => item.id === npc.id) && current.length >= STORYTELLER_MAX_NPCS) return false;
    return writeToStorage(filterAndSortNpcs([npc, ...current.filter((item) => item.id !== npc.id)]));
  }

  async function remove(id: string): Promise<void> {
    if (typeof id !== 'string' || !id.trim()) return;
    const idb = resolveIdb();
    if (idb) {
      try {
        await runNpcTx<void>(idb, 'readwrite', (store, _set, fail) => {
          const req = store.delete(id);
          req.onerror = () => fail(req.error ?? new Error('IDB delete failed'));
        }, undefined);
      } catch { /* noop */ }
    }
    const current = readFromStorage();
    const filtered = current.filter((item) => item.id !== id);
    if (filtered.length !== current.length) writeToStorage(filtered);
  }

  async function clear(): Promise<void> {
    const idb = resolveIdb();
    if (idb) {
      try {
        await runNpcTx<void>(idb, 'readwrite', (store, _set, fail) => {
          const req = store.clear();
          req.onerror = () => fail(req.error ?? new Error('IDB clear failed'));
        }, undefined);
      } catch { /* noop */ }
    }
    const ls = resolveStorage();
    if (ls) {
      try { ls.removeItem(STORYTELLER_NPC_LS_KEY); } catch { /* noop */ }
    }
  }

  return { list, save, remove, clear };
}

export const defaultStorytellerNpcStore = createStorytellerNpcStore();
export const listStorytellerNpcs = () => defaultStorytellerNpcStore.list();
export const saveStorytellerNpc = (npc: StorytellerNpc) => defaultStorytellerNpcStore.save(npc);
export const deleteStorytellerNpc = (id: string) => defaultStorytellerNpcStore.remove(id);
export const clearStorytellerNpcs = () => defaultStorytellerNpcStore.clear();
