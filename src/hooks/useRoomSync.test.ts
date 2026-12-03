import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  computeWorkspaceDigest,
  createWorkspaceMirrorPayload,
  reconcileWorkspaceWithMirror,
  ROOM_EDIT_DEBOUNCE_MS,
  ROOM_PERIODIC_SYNC_INTERVAL_MS,
  ROOM_RETRY_INTERVAL_MS,
  type RoomSyncIndicatorState,
  type RoomSyncLocalMeta,
} from '../core/roomSync';
import { createDefaultSheet, createPresetBySystemId, type WorkspaceState } from '../core/sheetModel';
import { resolveSheetRecordId } from '../core/sheetsStore';
import {
  applyConfirmedRevision,
  createRoomSyncController,
  resolveKeepImportSheetId,
} from './useRoomSync';

function makeWorkspace(name = 'TEST KINDRED', revision = 1): WorkspaceState {
  const base = createDefaultSheet();
  return {
    activeSystemId: 'wod',
    sheetsBySystem: {
      wod: {
        ...base,
        characterName: name,
        revision,
      },
    },
  };
}

function makeJsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

describe('useRoomSync controller and helpers', () => {
  const disposers: Array<() => void> = [];

  afterEach(() => {
    while (disposers.length > 0) {
      disposers.pop()?.();
    }
    vi.useRealTimers();
  });

  function setupController(opts: {
    initialWs?: WorkspaceState;
    fetchImpl: typeof fetch;
    authToken?: string | null;
    hadPersistedLocal?: boolean;
  }) {
    let workspace = opts.initialWs ?? makeWorkspace();
    const initialDigest = computeWorkspaceDigest(workspace);
    const metaWrites: RoomSyncLocalMeta[] = [];
    const states: RoomSyncIndicatorState[] = [];
    const flashes: string[] = [];

    const controller = createRoomSyncController({
      initialBootstrap: {
        updatedAtMillis: 1_000,
        lastMirroredDigest: initialDigest,
        baseRevisions: { wod: workspace.sheetsBySystem.wod?.revision ?? 1 },
        dirtySystems: { wod: false },
      },
      hadPersistedLocal: opts.hadPersistedLocal ?? true,
      getWorkspace: () => workspace,
      onAdoptRemoteWorkspace: (nextWs) => {
        workspace = nextWs;
      },
      onConfirmRevision: (sysId, rev) => {
        workspace = applyConfirmedRevision(workspace, sysId, rev);
      },
      onStateChange: (s) => states.push(s),
      onFlash: (m) => flashes.push(m),
      messages: {
        conflictFlash: (local, server) => `CONFLICT ${local} vs ${server}`,
        syncedFlash: 'SYNCED',
        syncFailed: 'SYNC_FAILED',
        periodicFailed: 'PERIODIC_FAILED',
      },
      fetchImpl: opts.fetchImpl,
      authToken: opts.authToken,
      writeMeta: (m) => metaWrites.push(m),
    });
    disposers.push(() => controller.dispose());

    return {
      controller,
      getWorkspace: () => workspace,
      editWorkspace: (name: string) => {
        const rev = controller.markSystemDirty('wod', workspace.sheetsBySystem.wod?.revision);
        workspace = {
          ...workspace,
          sheetsBySystem: {
            ...workspace.sheetsBySystem,
            wod: {
              ...workspace.sheetsBySystem.wod!,
              characterName: name,
              revision: rev,
            },
          },
        };
        controller.onWorkspaceChange(workspace);
      },
      metaWrites,
      states,
      flashes,
    };
  }

  it('passes updated baseRevision across sequential edits, periodic sync, and pagehide (with keepalive size guard)', async () => {
    vi.useFakeTimers();
    const requests: Array<{ method: string; ifMatch: string | null; keepalive: boolean }> = [];
    let serverRev = 1;

    const fetchMock: typeof fetch = async (_input, init) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      const headers = new Headers(init?.headers);
      if (method === 'GET') {
        return makeJsonResponse(200, { ok: true, mirror: null });
      }
      requests.push({
        method,
        ifMatch: headers.get('If-Match'),
        keepalive: Boolean(init?.keepalive),
      });
      serverRev += 1;
      return makeJsonResponse(
        200,
        { ok: true, sheet: { revision: serverRev } },
        { ETag: `"${serverRev}"` },
      );
    };

    const ctx = setupController({ fetchImpl: fetchMock });
    ctx.controller.start();
    await vi.advanceTimersByTimeAsync(0);

    // Edit 1 -> debounce sync sends If-Match: "1" -> confirmed rev 2
    ctx.editWorkspace('EDIT ONE');
    await vi.advanceTimersByTimeAsync(ROOM_EDIT_DEBOUNCE_MS);

    expect(requests).toHaveLength(1);
    expect(requests[0]).toEqual({ method: 'PUT', ifMatch: '"1"', keepalive: false });
    expect(ctx.getWorkspace().sheetsBySystem.wod?.revision).toBe(2);
    expect(ctx.controller.getMetaSnapshot().baseRevisions.wod).toBe(2);
    const lastMetaAfterEdit1 = ctx.metaWrites[ctx.metaWrites.length - 1];
    expect(lastMetaAfterEdit1.baseRevisions).toEqual({ wod: 2 });
    expect(lastMetaAfterEdit1.dirtySystems).toEqual({ wod: false });
    expect(lastMetaAfterEdit1.lastMirroredDigest).toBe(computeWorkspaceDigest(ctx.getWorkspace()));

    // Periodic 30s sync sends updated If-Match: "2" (never stale "1") -> confirmed rev 3
    await vi.advanceTimersByTimeAsync(ROOM_PERIODIC_SYNC_INTERVAL_MS);
    expect(requests).toHaveLength(2);
    expect(requests[1]).toEqual({ method: 'PUT', ifMatch: '"2"', keepalive: false });
    expect(ctx.getWorkspace().sheetsBySystem.wod?.revision).toBe(3);

    // Edit 2 -> pagehide flush sends If-Match: "3" with keepalive: true -> confirmed rev 4
    ctx.editWorkspace('EDIT TWO');
    await ctx.controller.flushOnPageHide();
    expect(requests).toHaveLength(3);
    expect(requests[2]).toEqual({ method: 'PUT', ifMatch: '"3"', keepalive: true });
    expect(ctx.getWorkspace().sheetsBySystem.wod?.revision).toBe(4);
    expect(ctx.controller.getMetaSnapshot().baseRevisions.wod).toBe(4);

    // Oversized (>64 KB) payload disables keepalive on pagehide flush
    ctx.editWorkspace('X'.repeat(70 * 1024));
    await ctx.controller.flushOnPageHide();
    expect(requests).toHaveLength(4);
    expect(requests[3]).toEqual({ method: 'PUT', ifMatch: '"4"', keepalive: false });
  });

  it('does not advance lastMirroredDigest when fetch returns 500 or rejects on pagehide', async () => {
    vi.useFakeTimers();
    let mode: '500' | 'reject' = '500';
    const fetchMock: typeof fetch = async (_input, init) => {
      if ((init?.method ?? 'GET').toUpperCase() === 'GET') {
        return makeJsonResponse(200, { ok: true, mirror: null });
      }
      if (mode === '500') {
        return makeJsonResponse(500, { error: 'INTERNAL_ERROR' });
      }
      throw new Error('network down');
    };

    const ctx = setupController({ fetchImpl: fetchMock });
    const initialDigest = ctx.controller.getMetaSnapshot().lastMirroredDigest;
    ctx.controller.start();
    await vi.advanceTimersByTimeAsync(0);

    ctx.editWorkspace('UNSYNCED EDIT');
    await vi.advanceTimersByTimeAsync(ROOM_EDIT_DEBOUNCE_MS);
    expect(ctx.controller.getState().phase).toBe('error');
    expect(ctx.controller.getMetaSnapshot().lastMirroredDigest).toBe(initialDigest);

    mode = 'reject';
    await ctx.controller.flushOnPageHide();
    expect(ctx.controller.getMetaSnapshot().lastMirroredDigest).toBe(initialDigest);
    const latestMeta = ctx.metaWrites[ctx.metaWrites.length - 1];
    expect(latestMeta.baseRevisions).toEqual({ wod: 1 });
    expect(latestMeta.dirtySystems).toEqual({ wod: true });
  });

  it('halts background timers on 404/405/401 and attaches Bearer token when provided', async () => {
    vi.useFakeTimers();

    // 1. 404 on initial GET -> treated as static/offline hosting (phase 'synced', no polling)
    let getCount404 = 0;
    const ctx404 = setupController({
      fetchImpl: async () => {
        getCount404 += 1;
        return makeJsonResponse(404, { error: 'Not Found' });
      },
    });
    ctx404.controller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(ctx404.controller.getState().phase).toBe('synced');
    expect(ctx404.controller.getState().nextSyncAtMillis).toBeNull();
    expect(ctx404.controller.getMetaSnapshot().backgroundDisabled).toBe(true);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(getCount404).toBe(1);

    // Manual forceSync re-enables sync attempt
    ctx404.controller.forceSync();
    await vi.advanceTimersByTimeAsync(0);
    expect(getCount404).toBe(2);

    // 2. 405 on PUT -> halts background timers cleanly
    let putCount405 = 0;
    const ctx405 = setupController({
      fetchImpl: async (_input, init) => {
        if ((init?.method ?? 'GET').toUpperCase() === 'GET') {
          return makeJsonResponse(200, { ok: true, mirror: null });
        }
        putCount405 += 1;
        return makeJsonResponse(405, { error: 'Method Not Allowed' });
      },
    });
    ctx405.controller.start();
    await vi.advanceTimersByTimeAsync(0);
    ctx405.editWorkspace('STATIC CHECK');
    await vi.advanceTimersByTimeAsync(ROOM_EDIT_DEBOUNCE_MS + 60_000);
    expect(putCount405).toBe(1);
    expect(ctx405.controller.getMetaSnapshot().backgroundDisabled).toBe(true);

    // 3. 401 -> stops 5s retry loop; Bearer token is attached when configured
    const authHeadersSeen: Array<string | null> = [];
    let putCount401 = 0;
    const ctx401 = setupController({
      authToken: 'local-dev-token',
      fetchImpl: async (_input, init) => {
        const headers = new Headers(init?.headers);
        authHeadersSeen.push(headers.get('Authorization'));
        if ((init?.method ?? 'GET').toUpperCase() === 'GET') {
          return makeJsonResponse(200, { ok: true, mirror: null });
        }
        putCount401 += 1;
        return makeJsonResponse(401, { error: 'UNAUTHORIZED' });
      },
    });
    ctx401.controller.start();
    await vi.advanceTimersByTimeAsync(0);
    ctx401.editWorkspace('AUTH CHECK');
    await vi.advanceTimersByTimeAsync(ROOM_EDIT_DEBOUNCE_MS + ROOM_RETRY_INTERVAL_MS * 4);
    expect(putCount401).toBe(1);
    expect(ctx401.controller.getState().phase).toBe('error');
    expect(ctx401.controller.getState().nextSyncAtMillis).toBeNull();
    expect(authHeadersSeen.every((h) => h === 'Bearer local-dev-token')).toBe(true);
  });

  it('resolves keep-mode import IDs against all persisted IDs within the 64-char limit', () => {
    const baseSheet = createDefaultSheet();
    const maxLenId = 'a'.repeat(64);
    const existingIds = new Set<string>([maxLenId, 'non_active_persisted_id']);

    const resolvedMax = resolveKeepImportSheetId(maxLenId, existingIds, 1_733_000_000_000, () => 0.5);
    expect(resolvedMax).not.toBe(maxLenId);
    expect(resolvedMax.length).toBeLessThanOrEqual(64);
    expect(/^[a-zA-Z0-9_-]{1,64}$/.test(resolvedMax)).toBe(true);
    expect(resolveSheetRecordId({ ...baseSheet, id: resolvedMax })).toBe(resolvedMax);

    const resolvedNonActive = resolveKeepImportSheetId(
      'non_active_persisted_id',
      existingIds,
      1_733_000_000_000,
      () => 0.25,
    );
    expect(resolvedNonActive).not.toBe('non_active_persisted_id');
    expect(existingIds.has(resolvedNonActive)).toBe(false);
    expect(resolvedNonActive.length).toBeLessThanOrEqual(64);

    expect(resolveKeepImportSheetId('brand_new_id', existingIds)).toBe('brand_new_id');
  });

  it('deduplicates concurrent pagehide/visibilitychange flushes for the same digest and retries after failure', async () => {
    let resolvePut!: (res: Response) => void;
    let putCount = 0;
    let shouldFail = true;

    const ctx = setupController({
      fetchImpl: async (_input, init) => {
        if ((init?.method ?? 'GET').toUpperCase() === 'GET') {
          return makeJsonResponse(200, { ok: true, mirror: null });
        }
        putCount += 1;
        return new Promise<Response>((resolve) => {
          resolvePut = resolve;
        });
      },
    });

    ctx.editWorkspace('PAGEHIDE EDIT');
    const firstFlush = ctx.controller.flushOnPageHide();
    const duplicateFlush = ctx.controller.flushOnPageHide();
    expect(putCount).toBe(1);

    if (shouldFail) {
      shouldFail = false;
      resolvePut(makeJsonResponse(500, { error: 'TEMP_ERROR' }));
    }
    await Promise.all([firstFlush, duplicateFlush]);

    // After failure, inFlightFlushDigest is cleared so a retry flushes again
    const retryFlush = ctx.controller.flushOnPageHide();
    expect(putCount).toBe(2);
    resolvePut(makeJsonResponse(200, { ok: true, sheet: { revision: 2 } }, { ETag: '"2"' }));
    await retryFlush;
    expect(ctx.getWorkspace().sheetsBySystem.wod?.revision).toBe(2);
  });

  it('ignores stale initial GET 401 after a newer forceSync succeeds', async () => {
    let resolveInitialGet!: (res: Response) => void;
    const ctx = setupController({
      fetchImpl: async (_input, init) => {
        if ((init?.method ?? 'GET').toUpperCase() === 'GET') {
          return new Promise<Response>((resolve) => {
            resolveInitialGet = resolve;
          });
        }
        return makeJsonResponse(200, { ok: true, sheet: { revision: 2 } }, { ETag: '"2"' });
      },
    });

    ctx.controller.start();
    ctx.controller.forceSync();
    await new Promise((r) => setTimeout(r, 0));
    expect(ctx.controller.getState().phase).toBe('synced');

    resolveInitialGet(makeJsonResponse(401, { error: 'UNAUTHORIZED' }));
    await new Promise((r) => setTimeout(r, 0));
    expect(ctx.controller.getMetaSnapshot().backgroundDisabled).toBe(false);
    expect(ctx.controller.getState().phase).toBe('synced');
  });

  it('schedules follow-up sync instead of staying stuck in syncing on concurrent edit without editTimer', async () => {
    vi.useFakeTimers();
    let resolveFirstPut!: (res: Response) => void;
    const ifMatches: Array<string | null> = [];
    let workspace = makeWorkspace('BASE', 1);
    const initialDigest = computeWorkspaceDigest(workspace);

    const controller = createRoomSyncController({
      initialBootstrap: {
        updatedAtMillis: 1_000,
        lastMirroredDigest: initialDigest,
        baseRevisions: { wod: 1 },
        dirtySystems: { wod: false },
      },
      hadPersistedLocal: true,
      getWorkspace: () => workspace,
      onAdoptRemoteWorkspace: (ws) => { workspace = ws; },
      onConfirmRevision: (sysId, rev) => { workspace = applyConfirmedRevision(workspace, sysId, rev); },
      onStateChange: () => {},
      onFlash: () => {},
      messages: { conflictFlash: () => '', syncedFlash: '', syncFailed: 'ERR', periodicFailed: 'ERR' },
      fetchImpl: async (_input, init) => {
        const headers = new Headers(init?.headers);
        if ((init?.method ?? 'GET').toUpperCase() === 'GET') {
          return makeJsonResponse(200, { ok: true, mirror: null });
        }
        ifMatches.push(headers.get('If-Match'));
        if (ifMatches.length === 1) {
          return new Promise<Response>((resolve) => { resolveFirstPut = resolve; });
        }
        return makeJsonResponse(200, { ok: true, sheet: { revision: 3 } }, { ETag: '"3"' });
      },
      writeMeta: () => {},
    });
    disposers.push(() => controller.dispose());

    workspace = { ...workspace, sheetsBySystem: { wod: { ...workspace.sheetsBySystem.wod!, characterName: 'FIRST' } } };
    controller.forceSync();

    // Mutate workspace concurrently without triggering onWorkspaceChange (editTimer remains null)
    workspace = { ...workspace, sheetsBySystem: { wod: { ...workspace.sheetsBySystem.wod!, characterName: 'CONCURRENT' } } };
    resolveFirstPut(makeJsonResponse(200, { ok: true, sheet: { revision: 2 } }, { ETag: '"2"' }));
    await vi.advanceTimersByTimeAsync(0);

    expect(controller.getState().phase).toBe('scheduled');
    await vi.advanceTimersByTimeAsync(ROOM_EDIT_DEBOUNCE_MS);
    expect(ifMatches).toEqual(['"1"', '"2"']);
    expect(controller.getState().phase).toBe('synced');
    expect(workspace.sheetsBySystem.wod?.revision).toBe(3);
  });

  it('omits malformed authToken containing newlines or non-ASCII without throwing Headers TypeError', async () => {
    vi.useFakeTimers();
    const seenAuth: Array<string | null> = [];
    const ctx = setupController({
      authToken: 'bad\ntoken-não-ascii',
      fetchImpl: async (_input, init) => {
        seenAuth.push(new Headers(init?.headers).get('Authorization'));
        if ((init?.method ?? 'GET').toUpperCase() === 'GET') {
          return makeJsonResponse(200, { ok: true, mirror: null });
        }
        return makeJsonResponse(200, { ok: true, sheet: { revision: 2 } }, { ETag: '"2"' });
      },
    });

    ctx.controller.start();
    await vi.advanceTimersByTimeAsync(0);
    ctx.editWorkspace('VALID REQUEST');
    await vi.advanceTimersByTimeAsync(ROOM_EDIT_DEBOUNCE_MS);

    expect(ctx.controller.getState().phase).toBe('synced');
    expect(seenAuth).toEqual([null, null]);
  });

  it('cancels pending mount editTimer when adoptRemote applies an Android mirror', async () => {
    vi.useFakeTimers();
    let workspace = makeWorkspace('LOCAL DEFAULT', 1);
    let resolveInitialGet!: (res: Response) => void;
    let putCount = 0;

    const controller = createRoomSyncController({
      initialBootstrap: {
        updatedAtMillis: 1_000,
        lastMirroredDigest: '',
        baseRevisions: {},
        dirtySystems: {},
      },
      hadPersistedLocal: false,
      getWorkspace: () => workspace,
      onAdoptRemoteWorkspace: (ws) => { workspace = ws; },
      onConfirmRevision: (sysId, rev) => { workspace = applyConfirmedRevision(workspace, sysId, rev); },
      onStateChange: () => {},
      onFlash: () => {},
      messages: { conflictFlash: () => '', syncedFlash: '', syncFailed: 'ERR', periodicFailed: 'ERR' },
      fetchImpl: async (_input, init) => {
        if ((init?.method ?? 'GET').toUpperCase() === 'GET') {
          return new Promise<Response>((resolve) => { resolveInitialGet = resolve; });
        }
        putCount += 1;
        return makeJsonResponse(200, { ok: true, sheet: { revision: 99 } }, { ETag: '"99"' });
      },
      writeMeta: () => {},
    });
    disposers.push(() => controller.dispose());

    controller.start();
    controller.onWorkspaceChange(workspace);

    const androidMirror = createWorkspaceMirrorPayload(makeWorkspace('ANDROID SHEET', 5), 5_000, 'android');
    resolveInitialGet(makeJsonResponse(200, { ok: true, mirror: androidMirror }));
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(ROOM_EDIT_DEBOUNCE_MS + 100);

    expect(putCount).toBe(0);
    expect(workspace.sheetsBySystem.wod?.characterName).toBe('ANDROID SHEET');
    expect(workspace.sheetsBySystem.wod?.revision).toBe(5);
    expect(controller.getState().phase).toBe('synced');
  });

  it('auto-creates missing server sheet via POST If-None-Match: * when PUT returns 404 SHEET_NOT_FOUND', async () => {
    vi.useFakeTimers();
    const writes: Array<{ method: string; ifMatch: string | null; ifNoneMatch: string | null }> = [];

    const ctx = setupController({
      fetchImpl: async (_input, init) => {
        const method = (init?.method ?? 'GET').toUpperCase();
        const headers = new Headers(init?.headers);
        if (method === 'GET') {
          return makeJsonResponse(200, { ok: true, mirror: null });
        }
        writes.push({
          method,
          ifMatch: headers.get('If-Match'),
          ifNoneMatch: headers.get('If-None-Match'),
        });
        if (method === 'PUT') {
          return makeJsonResponse(404, { ok: false, error: 'SHEET_NOT_FOUND' });
        }
        return makeJsonResponse(201, { ok: true, sheet: { revision: 1 } }, { ETag: '"1"' });
      },
    });

    ctx.controller.start();
    await vi.advanceTimersByTimeAsync(0);
    ctx.editWorkspace('NEW SHEET');
    await vi.advanceTimersByTimeAsync(ROOM_EDIT_DEBOUNCE_MS);

    expect(writes).toEqual([
      { method: 'PUT', ifMatch: '"1"', ifNoneMatch: null },
      { method: 'POST', ifMatch: null, ifNoneMatch: '*' },
    ]);
    expect(ctx.controller.getState().phase).toBe('synced');
    expect(ctx.controller.getMetaSnapshot().backgroundDisabled).toBe(false);
    expect(ctx.controller.getMetaSnapshot().baseRevisions.wod).toBe(1);
  });

  it('enters conflict phase instead of silently overwriting dirty local edits on Android mirror pull', async () => {
    let workspace = makeWorkspace('LOCAL UNSYNCED', 2);
    const flashes: string[] = [];

    const controller = createRoomSyncController({
      initialBootstrap: {
        updatedAtMillis: 1_000,
        lastMirroredDigest: '',
        baseRevisions: { wod: 2 },
        dirtySystems: { wod: true },
      },
      hadPersistedLocal: true,
      getWorkspace: () => workspace,
      onAdoptRemoteWorkspace: (ws) => { workspace = ws; },
      onConfirmRevision: (sysId, rev) => { workspace = applyConfirmedRevision(workspace, sysId, rev); },
      onStateChange: () => {},
      onFlash: (m) => flashes.push(m),
      messages: {
        conflictFlash: (local, server) => `CONFLICT ${local} vs ${server}`,
        syncedFlash: 'SYNCED',
        syncFailed: 'ERR',
        periodicFailed: 'ERR',
      },
      fetchImpl: async () => {
        const androidMirror = createWorkspaceMirrorPayload(makeWorkspace('ANDROID REMOTE', 3), 5_000, 'android');
        return makeJsonResponse(200, { ok: true, mirror: androidMirror });
      },
      writeMeta: () => {},
    });
    disposers.push(() => controller.dispose());

    controller.start();
    await new Promise((r) => setTimeout(r, 0));

    expect(controller.getState().phase).toBe('conflict');
    expect(controller.getState().conflict?.serverSheet.revision).toBe(3);
    expect(workspace.sheetsBySystem.wod?.characterName).toBe('LOCAL UNSYNCED');
    expect(flashes).toContain('CONFLICT 2 vs 3');
  });

  it('preserves conflict phase across edits and pagehide until explicit forceSync', async () => {
    vi.useFakeTimers();
    let putCalls = 0;
    const ctx = setupController({
      fetchImpl: async (_input, init) => {
        if ((init?.method ?? 'GET').toUpperCase() === 'GET') {
          return makeJsonResponse(200, { ok: true, mirror: null });
        }
        putCalls += 1;
        if (putCalls === 1) {
          return makeJsonResponse(409, {
            ok: false,
            error: 'REVISION_CONFLICT',
            serverSheet: {
              ...createWorkspaceMirrorPayload(makeWorkspace('SERVER', 3), 2_000, 'android').sheet!,
              revision: 3,
            },
          });
        }
        return makeJsonResponse(200, { ok: true, sheet: { revision: 4 } }, { ETag: '"4"' });
      },
    });

    ctx.controller.start();
    await vi.advanceTimersByTimeAsync(0);
    ctx.editWorkspace('LOCAL EDIT 1');
    await vi.advanceTimersByTimeAsync(ROOM_EDIT_DEBOUNCE_MS);
    expect(ctx.controller.getState().phase).toBe('conflict');
    expect(putCalls).toBe(1);

    ctx.editWorkspace('LOCAL EDIT 2');
    await ctx.controller.flushOnPageHide();
    await vi.advanceTimersByTimeAsync(ROOM_EDIT_DEBOUNCE_MS + 100);

    expect(putCalls).toBe(1);
    expect(ctx.controller.getState().phase).toBe('conflict');
    expect(ctx.controller.getState().conflict?.serverSheet.revision).toBe(3);
    expect(ctx.metaWrites[ctx.metaWrites.length - 1].dirtySystems).toEqual({ wod: true });

    ctx.controller.forceSync();
    await vi.advanceTimersByTimeAsync(0);
    expect(putCalls).toBe(2);
    expect(ctx.controller.getState().phase).toBe('synced');
  });

  it('updates baseRevision when switching to another sheet id under the same system', async () => {
    vi.useFakeTimers();
    const ifMatches: Array<string | null> = [];
    const sheetA = { ...createDefaultSheet(), id: 'wod_sheet_a', characterName: 'SHEET A', revision: 5 };
    const sheetB = { ...createDefaultSheet(), id: 'wod_sheet_b', characterName: 'SHEET B', revision: 2 };
    let workspace: WorkspaceState = { activeSystemId: 'wod', sheetsBySystem: { wod: sheetA } };

    const controller = createRoomSyncController({
      initialBootstrap: {
        updatedAtMillis: 1_000,
        lastMirroredDigest: computeWorkspaceDigest(workspace),
        baseRevisions: { wod: 5 },
        dirtySystems: { wod: false },
      },
      hadPersistedLocal: true,
      getWorkspace: () => workspace,
      onAdoptRemoteWorkspace: (ws) => { workspace = ws; },
      onConfirmRevision: (sysId, rev) => { workspace = applyConfirmedRevision(workspace, sysId, rev); },
      onStateChange: () => {},
      onFlash: () => {},
      messages: { conflictFlash: () => '', syncedFlash: '', syncFailed: 'ERR', periodicFailed: 'ERR' },
      fetchImpl: async (_input, init) => {
        if ((init?.method ?? 'GET').toUpperCase() === 'GET') {
          return makeJsonResponse(200, { ok: true, mirror: null });
        }
        ifMatches.push(new Headers(init?.headers).get('If-Match'));
        const nextRev = ifMatches.length === 1 ? 6 : 3;
        return makeJsonResponse(200, { ok: true, sheet: { revision: nextRev } }, { ETag: `"${nextRev}"` });
      },
      writeMeta: () => {},
    });
    disposers.push(() => controller.dispose());

    controller.start();
    await vi.advanceTimersByTimeAsync(0);
    workspace = { ...workspace, sheetsBySystem: { wod: { ...sheetA, characterName: 'SHEET A EDITED' } } };
    controller.onWorkspaceChange(workspace);
    await vi.advanceTimersByTimeAsync(ROOM_EDIT_DEBOUNCE_MS);

    workspace = { ...workspace, sheetsBySystem: { wod: sheetB } };
    controller.onWorkspaceChange(workspace);
    await vi.advanceTimersByTimeAsync(ROOM_EDIT_DEBOUNCE_MS);

    expect(ifMatches).toEqual(['"5"', '"2"']);
  });

  it('preserves dirty inactive system on adoptRemote and picks matching system sheet in conflict', async () => {
    const localWod = { ...createDefaultSheet(), id: 'wod_clean', characterName: 'WOD CLEAN', revision: 1 };
    const localDnd = { ...createPresetBySystemId('dnd5e'), id: 'dnd_dirty', characterName: 'DND DIRTY', revision: 4 };
    let workspace: WorkspaceState = {
      activeSystemId: 'wod',
      sheetsBySystem: { wod: localWod, dnd5e: localDnd },
    };

    const remoteWod = { ...createDefaultSheet(), id: 'wod_clean', characterName: 'WOD REMOTE', revision: 2 };
    const remoteDnd = { ...createPresetBySystemId('dnd5e'), id: 'dnd_dirty', characterName: 'DND OLD REMOTE', revision: 1 };
    const androidMirror = createWorkspaceMirrorPayload(
      { activeSystemId: 'wod', sheetsBySystem: { wod: remoteWod, dnd5e: remoteDnd } },
      5_000,
      'android',
    );

    const controller = createRoomSyncController({
      initialBootstrap: {
        updatedAtMillis: 1_000,
        lastMirroredDigest: '',
        baseRevisions: { wod: 1, dnd5e: 4 },
        dirtySystems: { wod: false, dnd5e: true },
      },
      hadPersistedLocal: true,
      getWorkspace: () => workspace,
      onAdoptRemoteWorkspace: (ws) => { workspace = ws; },
      onConfirmRevision: (sysId, rev) => { workspace = applyConfirmedRevision(workspace, sysId, rev); },
      onStateChange: () => {},
      onFlash: () => {},
      messages: { conflictFlash: () => '', syncedFlash: '', syncFailed: 'ERR', periodicFailed: 'ERR' },
      fetchImpl: async () => makeJsonResponse(200, { ok: true, mirror: androidMirror }),
      writeMeta: () => {},
    });
    disposers.push(() => controller.dispose());

    controller.start();
    await new Promise((r) => setTimeout(r, 0));

    expect(workspace.sheetsBySystem.wod?.characterName).toBe('WOD REMOTE');
    expect(workspace.sheetsBySystem.dnd5e?.characterName).toBe('DND DIRTY');
    expect(controller.getMetaSnapshot().dirtySystems.dnd5e).toBe(true);

    const mismatchedMirror = createWorkspaceMirrorPayload(
      { activeSystemId: 'dnd5e', sheetsBySystem: { wod: remoteWod, dnd5e: remoteDnd } },
      6_000,
      'android',
    );
    const conflictCheck = reconcileWorkspaceWithMirror(
      { activeSystemId: 'wod', sheetsBySystem: { wod: localWod, dnd5e: localDnd } },
      1_000,
      mismatchedMirror,
      { hadLocalWorkspace: true, isDirty: true, baseRevision: 1 },
    );
    expect(conflictCheck.conflict?.serverSheet.systemId).toBe('wod');
  });
});
