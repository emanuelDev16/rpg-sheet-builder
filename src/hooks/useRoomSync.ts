import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { type SystemId, toCanonicalSheet, type WorkspaceState } from '../core/sheetModel';
import {
  computeWorkspaceDigest, fetchRoomMirrorSnapshot, mirrorWorkspaceToRoom, type MirrorSyncOutcome,
  reconcileWorkspaceWithMirror, ROOM_EDIT_DEBOUNCE_MS, ROOM_PERIODIC_SYNC_INTERVAL_MS,
  ROOM_RETRY_INTERVAL_MS, type RoomSyncIndicatorState, type RoomSyncLocalMeta,
} from '../core/roomSync';
import { type InitialWorkspaceBootstrap, writeRoomSyncLocalMeta } from '../core/workspaceHydration';
import type { AppTranslations } from '../core/i18n';

export const KEEPALIVE_PAYLOAD_LIMIT_BYTES = 64 * 1024;
const ROOM_AUTH_STORAGE_KEY = 'grid_sheet_room_auth_token';

export function applyConfirmedRevision(ws: WorkspaceState, sysId: SystemId, confirmedRevision: number): WorkspaceState {
  const current = ws.sheetsBySystem[sysId];
  if (!current || current.revision === confirmedRevision) return ws;
  return { ...ws, sheetsBySystem: { ...ws.sheetsBySystem, [sysId]: { ...current, revision: confirmedRevision } } };
}

export function isWithinKeepaliveLimit(ws: WorkspaceState, baseRevision: number, updatedAtMillis: number, digest: string): boolean {
  const active = ws.sheetsBySystem[ws.activeSystemId];
  const payload = JSON.stringify({
    workspace: ws,
    sheet: active ? toCanonicalSheet({ ...active, revision: baseRevision }) : undefined,
    updatedAtMillis,
    digest,
    source: 'web',
  });
  return new TextEncoder().encode(payload).byteLength <= KEEPALIVE_PAYLOAD_LIMIT_BYTES;
}

export function resolveKeepImportSheetId(baseId: string, existingIds: ReadonlySet<string>, nowMs = Date.now(), randomFn = Math.random): string {
  if (!existingIds.has(baseId)) return baseId;
  const prefix = baseId.slice(0, 48);
  const ts = Math.max(0, Math.floor(nowMs)).toString(36).slice(-9);
  for (let i = 0; i < 16; i += 1) {
    const rand = Math.floor(randomFn() * 46656).toString(36).padStart(3, '0').slice(0, 3);
    const candidate = `${prefix}_${ts}_${rand}${i === 0 ? '' : i.toString(36)}`.slice(0, 64);
    if (!existingIds.has(candidate)) return candidate;
  }
  return `${prefix.slice(0, 44)}_${ts}_${Math.random().toString(36).slice(2, 7)}`.slice(0, 64);
}

function readStoredSyncAuthToken(): string | null {
  try {
    const fromLs = typeof localStorage !== 'undefined' ? localStorage.getItem(ROOM_AUTH_STORAGE_KEY) : null;
    if (fromLs?.trim()) return fromLs.trim();
    const fromSs = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(ROOM_AUTH_STORAGE_KEY) : null;
    if (fromSs?.trim()) return fromSs.trim();
  } catch { /* ignore storage restrictions */ }
  return (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_ROOM_AUTH_TOKEN?.trim() || null;
}

export interface RoomSyncControllerOptions {
  initialBootstrap: Pick<InitialWorkspaceBootstrap, 'updatedAtMillis' | 'lastMirroredDigest' | 'baseRevisions' | 'dirtySystems'>;
  hadPersistedLocal: boolean;
  getWorkspace: () => WorkspaceState;
  normalizeAdoptedWorkspace?: (ws: WorkspaceState) => WorkspaceState;
  onAdoptRemoteWorkspace: (ws: WorkspaceState) => void;
  onConfirmRevision: (sysId: SystemId, confirmedRevision: number) => void;
  onStateChange: (state: RoomSyncIndicatorState) => void;
  onFlash: (message: string) => void;
  messages: { conflictFlash: (local: number, server: number) => string; syncedFlash: string; syncFailed: string; periodicFailed: string };
  fetchImpl?: typeof fetch;
  authToken?: string | null;
  getAuthToken?: () => string | null | undefined;
  endpoint?: string;
  writeMeta?: (meta: RoomSyncLocalMeta) => void;
  now?: () => number;
}

/** Coordinates optimistic Room sync, keepalive flush, and 401/404/409 handling. */
export function createRoomSyncController(options: RoomSyncControllerOptions) {
  const now = options.now ?? (() => Date.now());
  const writeMeta = options.writeMeta ?? writeRoomSyncLocalMeta;
  const endpoint = options.endpoint ?? '/api/workspace-sync';
  let updatedAtMillis = options.initialBootstrap.updatedAtMillis;
  let lastMirroredDigest = options.initialBootstrap.lastMirroredDigest;
  const baseRevisions: Partial<Record<SystemId, number>> = { ...options.initialBootstrap.baseRevisions };
  const dirtySystems: Partial<Record<SystemId, boolean>> = { ...options.initialBootstrap.dirtySystems };
  const sheetIdsBySystem: Partial<Record<SystemId, string>> = {};
  for (const [sys, s] of Object.entries(options.getWorkspace().sheetsBySystem) as Array<[SystemId, WorkspaceState['sheetsBySystem'][SystemId]]>) {
    if (s?.id) sheetIdsBySystem[sys] = s.id;
  }
  let backgroundDisabled = false, disposed = false, syncRunId = 0;
  let inFlightFlushDigest: string | null = null;
  let editTimer: ReturnType<typeof setTimeout> | null = null, scheduleTimer: ReturnType<typeof setTimeout> | null = null;
  let state: RoomSyncIndicatorState = {
    phase: 'synced',
    nextSyncAtMillis: now() + ROOM_PERIODIC_SYNC_INTERVAL_MS,
    lastSyncedAtMillis: lastMirroredDigest ? updatedAtMillis : null,
  };
  const clearTimers = () => {
    if (editTimer !== null) { clearTimeout(editTimer); editTimer = null; }
    if (scheduleTimer !== null) { clearTimeout(scheduleTimer); scheduleTimer = null; }
  };
  const persistMeta = (ts: number, mirroredDigest: string) =>
    writeMeta({ updatedAtMillis: ts, lastMirroredDigest: mirroredDigest, baseRevisions: { ...baseRevisions }, dirtySystems: { ...dirtySystems } });
  const syncSheetIdentity = (ws: WorkspaceState, sysId: SystemId) => {
    const active = ws.sheetsBySystem[sysId];
    if (!active?.id) return;
    const prevId = sheetIdsBySystem[sysId];
    if (prevId !== undefined && prevId !== active.id) {
      baseRevisions[sysId] = active.revision ?? 1;
    }
    sheetIdsBySystem[sysId] = active.id;
  };
  const setState = (next: RoomSyncIndicatorState) => {
    state = next;
    options.onStateChange(next);
    if (scheduleTimer !== null) { clearTimeout(scheduleTimer); scheduleTimer = null; }
    if (!disposed && !backgroundDisabled && (next.phase === 'synced' || next.phase === 'error') && next.nextSyncAtMillis !== null) {
      scheduleTimer = setTimeout(() => { scheduleTimer = null; void runScheduledSync(); }, Math.max(100, next.nextSyncAtMillis - now()));
    }
  };
  const haltBackground = (status: number, errorMsg?: string) => {
    backgroundDisabled = true;
    clearTimers();
    const isStatic = status === 404 || status === 405;
    setState({ phase: isStatic ? 'synced' : 'error', nextSyncAtMillis: null, lastSyncedAtMillis: state.lastSyncedAtMillis, ...(isStatic ? {} : { lastError: errorMsg ?? options.messages.syncFailed }), conflict: null });
  };
  const makeTrackedFetch = (onStatus?: (status: number) => void): typeof fetch | undefined => {
    const baseFetch = options.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);
    if (!baseFetch) return undefined;
    const rawToken = (options.getAuthToken?.() ?? options.authToken ?? readStoredSyncAuthToken())?.trim() || null;
    const token = rawToken && /^[\x21-\x7e]+$/.test(rawToken) ? rawToken : null;
    return async (input, init) => {
      const headers = token ? new Headers(init?.headers) : undefined;
      if (headers && token) headers.set('Authorization', `Bearer ${token}`);
      const res = await baseFetch(input, headers ? { ...init, headers } : init);
      onStatus?.(res.status);
      return res;
    };
  };
  const adoptRemote = (reconciledWs: WorkspaceState, reconciledTs: number) => {
    if (editTimer !== null) { clearTimeout(editTimer); editTimer = null; }
    const localWs = options.getWorkspace();
    const migrated = options.normalizeAdoptedWorkspace ? options.normalizeAdoptedWorkspace(reconciledWs) : reconciledWs;
    const mergedSheets = { ...migrated.sheetsBySystem };
    let preservedDirty = false;
    for (const [sys, isDirty] of Object.entries(dirtySystems) as Array<[SystemId, boolean | undefined]>) {
      if (isDirty && localWs.sheetsBySystem[sys]) {
        mergedSheets[sys] = localWs.sheetsBySystem[sys];
        preservedDirty = true;
      }
    }
    const finalWs = preservedDirty ? { ...migrated, sheetsBySystem: mergedSheets } : migrated;
    for (const [sys, s] of Object.entries(finalWs.sheetsBySystem) as Array<[SystemId, WorkspaceState['sheetsBySystem'][SystemId]]>) {
      if (!s) continue;
      if (s.id) sheetIdsBySystem[sys] = s.id;
      if (!dirtySystems[sys]) {
        baseRevisions[sys] = s.revision ?? 1;
        dirtySystems[sys] = false;
      }
    }
    const adoptedDigest = computeWorkspaceDigest(finalWs);
    updatedAtMillis = reconciledTs;
    lastMirroredDigest = adoptedDigest;
    persistMeta(reconciledTs, adoptedDigest);
    options.onAdoptRemoteWorkspace(finalWs);
    const syncedAt = now();
    setState({ phase: 'synced', nextSyncAtMillis: syncedAt + ROOM_PERIODIC_SYNC_INTERVAL_MS, lastSyncedAtMillis: syncedAt, conflict: null });
  };
  const enterConflict = (sysId: SystemId, conflict: NonNullable<MirrorSyncOutcome['conflict']>) => {
    if (editTimer !== null) { clearTimeout(editTimer); editTimer = null; }
    dirtySystems[sysId] = true;
    persistMeta(updatedAtMillis, lastMirroredDigest);
    setState({
      phase: 'conflict',
      nextSyncAtMillis: null,
      lastSyncedAtMillis: state.lastSyncedAtMillis,
      lastError: 'REVISION_CONFLICT',
      conflict,
    });
    options.onFlash(options.messages.conflictFlash(conflict.baseRevision, conflict.serverSheet.revision));
  };
  const pushWorkspace = async (
    targetWs: WorkspaceState,
    ts: number,
    baseRevision: number,
    runId: number,
    keepalive = false,
  ): Promise<MirrorSyncOutcome> => {
    const outcome = await mirrorWorkspaceToRoom(targetWs, {
      updatedAtMillis: ts,
      baseRevision,
      keepalive,
      fetchImpl: makeTrackedFetch(),
      endpoint,
    });
    if (!disposed && runId === syncRunId && outcome.status === 404 && outcome.error === 'SHEET_NOT_FOUND') {
      return mirrorWorkspaceToRoom(targetWs, {
        updatedAtMillis: ts,
        baseRevision,
        createIfAbsent: true,
        keepalive,
        fetchImpl: makeTrackedFetch(),
        endpoint,
      });
    }
    return outcome;
  };
  const handleMirrorOutcome = (targetWs: WorkspaceState, baseRevision: number, outcome: MirrorSyncOutcome, flashOnSuccess: boolean, fallbackError: string) => {
    if (outcome.status === 404 || outcome.status === 405 || outcome.status === 401) { haltBackground(outcome.status, outcome.error); return; }
    const sysId = targetWs.activeSystemId;
    if (outcome.status === 409 && outcome.conflict) {
      enterConflict(sysId, outcome.conflict);
      return;
    }
    if (outcome.ok) {
      const confirmedRevision = outcome.confirmedRevision ?? baseRevision + 1;
      baseRevisions[sysId] = confirmedRevision;
      const confirmedDigest = computeWorkspaceDigest(applyConfirmedRevision(targetWs, sysId, confirmedRevision));
      const hadConcurrentEdit = computeWorkspaceDigest(options.getWorkspace()) !== outcome.digest;
      lastMirroredDigest = confirmedDigest;
      dirtySystems[sysId] = hadConcurrentEdit;
      options.onConfirmRevision(sysId, confirmedRevision);
      persistMeta(outcome.updatedAtMillis, confirmedDigest);
      if (!hadConcurrentEdit) {
        const completedAt = now();
        setState({ phase: 'synced', nextSyncAtMillis: completedAt + ROOM_PERIODIC_SYNC_INTERVAL_MS, lastSyncedAtMillis: completedAt, conflict: null });
      } else if (editTimer === null) {
        const ts = Math.max(now(), updatedAtMillis + 1);
        updatedAtMillis = ts;
        setState({ phase: 'scheduled', nextSyncAtMillis: now() + ROOM_EDIT_DEBOUNCE_MS, lastSyncedAtMillis: state.lastSyncedAtMillis, conflict: null });
        editTimer = setTimeout(() => { editTimer = null; void executeSync(options.getWorkspace(), ts); }, ROOM_EDIT_DEBOUNCE_MS);
      }
      if (flashOnSuccess) options.onFlash(options.messages.syncedFlash);
    } else if (computeWorkspaceDigest(options.getWorkspace()) === outcome.digest || state.phase === 'syncing') {
      setState({ phase: 'error', nextSyncAtMillis: now() + ROOM_RETRY_INTERVAL_MS, lastSyncedAtMillis: state.lastSyncedAtMillis, lastError: outcome.error ?? fallbackError, conflict: null });
    }
  };
  const executeSync = async (targetWs: WorkspaceState, ts: number, flashOnSuccess = false) => {
    const runId = ++syncRunId, sysId = targetWs.activeSystemId;
    syncSheetIdentity(targetWs, sysId);
    const baseRevision = baseRevisions[sysId] ?? targetWs.sheetsBySystem[sysId]?.revision ?? 1;
    setState({ phase: 'syncing', nextSyncAtMillis: null, lastSyncedAtMillis: state.lastSyncedAtMillis, conflict: state.conflict });
    const outcome = await pushWorkspace(targetWs, ts, baseRevision, runId);
    if (!disposed && runId === syncRunId) handleMirrorOutcome(targetWs, baseRevision, outcome, flashOnSuccess, options.messages.syncFailed);
  };
  const fetchCheckedAndReconcile = async (hadLocalWorkspace: boolean, checkRunId?: number) => {
    let observedStatus: number | undefined;
    const remoteMirror = await fetchRoomMirrorSnapshot(makeTrackedFetch((s) => { observedStatus = s; }), endpoint);
    if (disposed || (checkRunId !== undefined && checkRunId !== syncRunId)) return 'stale' as const;
    if (observedStatus === 404 || observedStatus === 405 || observedStatus === 401) { haltBackground(observedStatus); return 'halted' as const; }
    const localWs = options.getWorkspace();
    const activeSys = localWs.activeSystemId;
    syncSheetIdentity(localWs, activeSys);
    const reconciled = reconcileWorkspaceWithMirror(localWs, updatedAtMillis, remoteMirror, {
      hadLocalWorkspace,
      isDirty: Boolean(dirtySystems[activeSys]),
      baseRevision: baseRevisions[activeSys] ?? localWs.sheetsBySystem[activeSys]?.revision,
    });
    if (reconciled.conflict) {
      enterConflict(activeSys, reconciled.conflict);
      return 'conflict' as const;
    }
    if (reconciled.adoptedRemote) { adoptRemote(reconciled.workspace, reconciled.updatedAtMillis); return 'adopted' as const; }
    return 'keep_local' as const;
  };
  const runScheduledSync = async () => {
    if (disposed || backgroundDisabled) return;
    const ws = options.getWorkspace();
    if (computeWorkspaceDigest(ws) !== lastMirroredDigest || state.phase === 'error') {
      updatedAtMillis = Math.max(now(), updatedAtMillis + 1);
      await executeSync(ws, updatedAtMillis);
      return;
    }
    const runId = ++syncRunId;
    setState({ phase: 'syncing', nextSyncAtMillis: null, lastSyncedAtMillis: state.lastSyncedAtMillis });
    if ((await fetchCheckedAndReconcile(true, runId)) !== 'keep_local') return;
    const currentWs = options.getWorkspace();
    syncSheetIdentity(currentWs, currentWs.activeSystemId);
    const baseRevision = baseRevisions[currentWs.activeSystemId] ?? currentWs.sheetsBySystem[currentWs.activeSystemId]?.revision ?? 1;
    const outcome = await pushWorkspace(currentWs, updatedAtMillis, baseRevision, runId);
    if (!disposed && runId === syncRunId) handleMirrorOutcome(currentWs, baseRevision, outcome, false, options.messages.periodicFailed);
  };
  return {
    start() { setState(state); const runId = syncRunId; void fetchCheckedAndReconcile(options.hadPersistedLocal, runId); },
    dispose() { disposed = true; syncRunId += 1; clearTimers(); },
    onWorkspaceChange(ws: WorkspaceState) {
      if (disposed || backgroundDisabled || computeWorkspaceDigest(ws) === lastMirroredDigest) return;
      syncSheetIdentity(ws, ws.activeSystemId);
      updatedAtMillis = Math.max(now(), updatedAtMillis + 1);
      if (state.phase === 'conflict') {
        dirtySystems[ws.activeSystemId] = true;
        persistMeta(updatedAtMillis, lastMirroredDigest);
        return;
      }
      persistMeta(updatedAtMillis, lastMirroredDigest);
      if (editTimer !== null) clearTimeout(editTimer);
      setState({ phase: 'scheduled', nextSyncAtMillis: now() + ROOM_EDIT_DEBOUNCE_MS, lastSyncedAtMillis: state.lastSyncedAtMillis });
      const ts = updatedAtMillis;
      editTimer = setTimeout(() => {
        editTimer = null;
        const latestWs = options.getWorkspace();
        if (computeWorkspaceDigest(latestWs) !== lastMirroredDigest) {
          void executeSync(latestWs, ts);
        }
      }, ROOM_EDIT_DEBOUNCE_MS);
    },
    async flushOnPageHide() {
      if (disposed || backgroundDisabled) return;
      const ws = options.getWorkspace(), digest = computeWorkspaceDigest(ws);
      if (digest === lastMirroredDigest || digest === inFlightFlushDigest) return;
      if (editTimer !== null) { clearTimeout(editTimer); editTimer = null; }
      if (state.phase === 'conflict') {
        persistMeta(updatedAtMillis, lastMirroredDigest);
        return;
      }
      updatedAtMillis = Math.max(now(), updatedAtMillis + 1);
      persistMeta(updatedAtMillis, lastMirroredDigest);
      syncSheetIdentity(ws, ws.activeSystemId);
      const baseRevision = baseRevisions[ws.activeSystemId] ?? ws.sheetsBySystem[ws.activeSystemId]?.revision ?? 1;
      const keepalive = isWithinKeepaliveLimit(ws, baseRevision, updatedAtMillis, digest);
      const runId = ++syncRunId;
      inFlightFlushDigest = digest;
      try {
        const outcome = await pushWorkspace(ws, updatedAtMillis, baseRevision, runId, keepalive);
        if (!disposed && runId === syncRunId) handleMirrorOutcome(ws, baseRevision, outcome, false, options.messages.syncFailed);
      } finally {
        if (inFlightFlushDigest === digest) inFlightFlushDigest = null;
      }
    },
    markSystemDirty(sysId: SystemId, fallbackRevision?: number, sheetId?: string): number {
      const baseRev =
        sheetId && sheetIdsBySystem[sysId] !== undefined && sheetIdsBySystem[sysId] !== sheetId
          ? fallbackRevision ?? 1
          : baseRevisions[sysId] ?? fallbackRevision ?? 1;
      if (sheetId) sheetIdsBySystem[sysId] = sheetId;
      baseRevisions[sysId] = baseRev;
      dirtySystems[sysId] = true;
      return baseRev;
    },
    forceSync() {
      backgroundDisabled = false; clearTimers();
      updatedAtMillis = Math.max(now(), updatedAtMillis + 1);
      void executeSync(options.getWorkspace(), updatedAtMillis, true);
    },
    getState: () => state,
    getMetaSnapshot: () => ({ updatedAtMillis, lastMirroredDigest, baseRevisions: { ...baseRevisions }, dirtySystems: { ...dirtySystems }, backgroundDisabled }),
  };
}

export interface UseRoomSyncParams {
  workspace: WorkspaceState; workspaceRef: MutableRefObject<WorkspaceState>; initialBootstrap: InitialWorkspaceBootstrap;
  hadPersistedLocal: boolean; t: AppTranslations; triggerFlash: (msg: string) => void;
  normalizeAdoptedWorkspace: (ws: WorkspaceState) => WorkspaceState;
  onAdoptRemoteWorkspace: (ws: WorkspaceState) => void; onConfirmRevision: (sysId: SystemId, confirmedRevision: number) => void;
}

export function useRoomSync(params: UseRoomSyncParams) {
  const [roomSyncState, setRoomSyncState] = useState<RoomSyncIndicatorState>(() => ({
    phase: 'synced', nextSyncAtMillis: Date.now() + ROOM_PERIODIC_SYNC_INTERVAL_MS,
    lastSyncedAtMillis: params.initialBootstrap.lastMirroredDigest ? params.initialBootstrap.updatedAtMillis : null,
  }));
  const latestRef = useRef(params); latestRef.current = params;
  const lastHandledWorkspaceRef = useRef(params.workspace);
  const controllerRef = useRef<ReturnType<typeof createRoomSyncController> | null>(null);
  const ensureController = () => (controllerRef.current ??= createRoomSyncController({
    initialBootstrap: latestRef.current.initialBootstrap, hadPersistedLocal: latestRef.current.hadPersistedLocal,
    getWorkspace: () => latestRef.current.workspaceRef.current, normalizeAdoptedWorkspace: (ws) => latestRef.current.normalizeAdoptedWorkspace(ws),
    onAdoptRemoteWorkspace: (ws) => latestRef.current.onAdoptRemoteWorkspace(ws), onConfirmRevision: (sysId, rev) => latestRef.current.onConfirmRevision(sysId, rev),
    onStateChange: setRoomSyncState, onFlash: (msg) => latestRef.current.triggerFlash(msg),
    messages: {
      conflictFlash: (local, server) => latestRef.current.t.t('app.roomConflictFlash', { local, server }),
      get syncedFlash() { return latestRef.current.t.statusBar.roomSyncedFlash; },
      get syncFailed() { return latestRef.current.t.t('app.roomSyncFailed'); },
      get periodicFailed() { return latestRef.current.t.t('app.roomPeriodicFailed'); },
    },
  }));
  useEffect(() => {
    const ctrl = ensureController(); ctrl.start();
    const onPageHide = () => { void ctrl.flushOnPageHide(); };
    const onVisibility = () => { if (document.visibilityState === 'hidden') void ctrl.flushOnPageHide(); };
    window.addEventListener('pagehide', onPageHide); document.addEventListener('visibilitychange', onVisibility);
    return () => { window.removeEventListener('pagehide', onPageHide); document.removeEventListener('visibilitychange', onVisibility); ctrl.dispose(); controllerRef.current = null; };
  }, []);
  useEffect(() => {
    if (lastHandledWorkspaceRef.current === params.workspace) return;
    lastHandledWorkspaceRef.current = params.workspace;
    ensureController().onWorkspaceChange(params.workspace);
  }, [params.workspace]);
  return {
    roomSyncState,
    markSystemDirty: (sysId: SystemId, fallbackRevision?: number, sheetId?: string) =>
      ensureController().markSystemDirty(sysId, fallbackRevision, sheetId),
    forceRoomSync: () => ensureController().forceSync(),
  };
}
