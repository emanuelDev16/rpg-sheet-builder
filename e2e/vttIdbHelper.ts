import type { Page } from '@playwright/test';

export interface E2eVttSceneSnapshot {
  id?: string;
  tokens?: Array<{ name?: string; x?: number; y?: number; isHidden?: boolean }>;
  initiative?: Array<{ name?: string }>;
  fogOfWar?: { enabled?: boolean; defaultCovered?: boolean };
}

export async function readActiveVttSceneFromIdb(page: Page): Promise<E2eVttSceneSnapshot | null> {
  return page.evaluate(
    () =>
      new Promise<E2eVttSceneSnapshot | null>((resolve) => {
        const req = indexedDB.open('gridsheet-vtt-db');
        req.onerror = () => resolve(null);
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('scenes')) {
            db.close();
            resolve(null);
            return;
          }
          const tx = db.transaction('scenes', 'readonly');
          const get = tx.objectStore('scenes').get('solo-active');
          get.onerror = () => {
            db.close();
            resolve(null);
          };
          get.onsuccess = () => {
            const raw = get.result as
              | (E2eVttSceneSnapshot & { activeSceneId?: string; scenes?: E2eVttSceneSnapshot[] })
              | undefined;
            db.close();
            if (!raw || typeof raw !== 'object') {
              resolve(null);
              return;
            }
            if (Array.isArray(raw.scenes)) {
              resolve(raw.scenes.find((s) => s?.id === raw.activeSceneId) ?? raw.scenes[0] ?? null);
              return;
            }
            resolve(raw);
          };
        };
      }),
  );
}
