import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TranslateFn } from '../core/i18n';
import { isOnlineConfigured } from '../core/online/supabaseClient';
import type { CampaignRole } from '../core/online/types';
import type { VttInitiativeEntry, VttScene, VttToken } from '../core/vtt/types';
import { defaultVttLocalStore, makeVttUuid, type VttLocalStore } from '../core/vtt/vttLocalStore';
import {
  addToken as addTokenModel, advanceTurn as advanceTurnModel, createVttScene, moveToken as moveTokenModel,
  removeInitiativeEntry as removeInitModel, removeToken as removeTokenModel, updateToken as updateTokenModel,
  updateVttScene as updateSceneModel, upsertInitiativeEntry as upsertInitModel, validateVttScene, validateVttToken,
} from '../core/vtt/vttSceneModel';
import { createVttService } from '../core/vtt/vttService';

export { makeVttUuid };
export const VTT_SYNC_THROTTLE_MS = 150;
export type VttSyncState = 'offline' | 'synced' | 'syncing' | 'error';
export interface UseVttSyncParams {
  activeCampaignId?: string | null; campaignRole?: CampaignRole | null; t?: TranslateFn; onFlash?: (msg: string) => void;
  serviceOverride?: ReturnType<typeof createVttService> | null; configuredOverride?: boolean; localStoreOverride?: VttLocalStore; throttleMs?: number; initialScene?: VttScene;
}
export interface UseVttSyncResult {
  scene: VttScene; isLive: boolean; syncState: VttSyncState; syncNotice: string | null; flushLocal: () => void;
  moveToken: (tokenId: string, x: number, y: number, snap?: boolean) => void; addToken: (token: VttToken) => void; updateToken: (tokenId: string, patch: Partial<Omit<VttToken, 'id'>>) => void;
  removeToken: (tokenId: string) => void; updateScene: (patch: Partial<Omit<VttScene, 'id' | 'tokens' | 'initiative'>>) => void; upsertInitiative: (entry: VttInitiativeEntry) => void; removeInitiative: (entryId: string) => void; advanceTurn: (delta?: number) => void;
}
const DEFAULT_ROLLBACK_MSG = 'Change reverted: permission denied or sync failed.';

export function useVttSync(params: UseVttSyncParams = {}): UseVttSyncResult {
  const { activeCampaignId = null, campaignRole = null, t, onFlash, serviceOverride, configuredOverride, localStoreOverride, throttleMs = VTT_SYNC_THROTTLE_MS, initialScene } = params;
  const configured = configuredOverride ?? isOnlineConfigured();
  const service = useMemo(() => (serviceOverride !== undefined ? serviceOverride : configured ? createVttService() : null), [serviceOverride, configured]);
  const localStore = localStoreOverride ?? defaultVttLocalStore;
  const [scene, setScene] = useState<VttScene>(() => initialScene ?? createVttScene(activeCampaignId && configured && service ? { id: makeVttUuid() } : undefined));
  const [isLive, setIsLive] = useState(false); const [syncState, setSyncState] = useState<VttSyncState>('offline'); const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const sceneRef = useRef(scene); sceneRef.current = scene; const isLiveRef = useRef(isLive); isLiveRef.current = isLive;
  const epochRef = useRef(0), initializedRef = useRef(false), remoteSceneSavedRef = useRef(false), localDirtyRef = useRef(false), inFlightRef = useRef(0);
  const localTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const moveTimersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const pendingCoordsRef = useRef(new Map<string, { x: number; y: number }>()), tokenOpSeqRef = useRef(new Map<string, number>());
  const confirmedTokensRef = useRef(new Map<string, VttToken>()), confirmedMetaRef = useRef<VttScene | null>(null);
  const tRef = useRef(t); tRef.current = t; const onFlashRef = useRef(onFlash); onFlashRef.current = onFlash;
  const roleRef = useRef(campaignRole); roleRef.current = campaignRole;

  const clearTimers = useCallback(() => {
    if (localTimerRef.current !== null) { clearTimeout(localTimerRef.current); localTimerRef.current = null; }
    for (const timer of moveTimersRef.current.values()) clearTimeout(timer);
    moveTimersRef.current.clear(); pendingCoordsRef.current.clear();
  }, []);
  const seedConfirmed = useCallback((s: VttScene) => { confirmedMetaRef.current = s; confirmedTokensRef.current.clear(); for (const tok of s.tokens) confirmedTokensRef.current.set(tok.id, tok); }, []);
  const applyScene = useCallback((updater: (prev: VttScene) => VttScene): VttScene => {
    const next = updater(sceneRef.current); if (next === sceneRef.current) return next;
    sceneRef.current = next; setScene(next); return next;
  }, []);
  const reportRollback = useCallback(() => { const msg = tRef.current ? tRef.current('vtt.syncRollbackNotice') : DEFAULT_ROLLBACK_MSG; setSyncState('error'); setSyncNotice(msg); onFlashRef.current?.(msg); }, []);
  const rollbackToken = useCallback((tokenId: string) => {
    const tmr = moveTimersRef.current.get(tokenId); if (tmr) { clearTimeout(tmr); moveTimersRef.current.delete(tokenId); }
    pendingCoordsRef.current.delete(tokenId);
    const confirmed = confirmedTokensRef.current.get(tokenId);
    applyScene((prev) => (confirmed ? (prev.tokens.some((tok) => tok.id === tokenId) ? updateTokenModel(prev, tokenId, confirmed) : addTokenModel(prev, confirmed)) : removeTokenModel(prev, tokenId)));
    reportRollback();
  }, [applyScene, reportRollback]);
  const flushLocal = useCallback(() => { if (localTimerRef.current !== null) { clearTimeout(localTimerRef.current); localTimerRef.current = null; } if (!isLiveRef.current && localDirtyRef.current) { localDirtyRef.current = false; void localStore.saveScene(sceneRef.current); } }, [localStore]);
  const scheduleLocalSave = useCallback(() => { localDirtyRef.current = true; if (localTimerRef.current !== null) clearTimeout(localTimerRef.current); localTimerRef.current = setTimeout(() => { localTimerRef.current = null; localDirtyRef.current = false; void localStore.saveScene(sceneRef.current); }, throttleMs); }, [localStore, throttleMs]);

  useEffect(() => {
    epochRef.current += 1; const epoch = epochRef.current; const isTransition = initializedRef.current; initializedRef.current = true;
    clearTimers(); localDirtyRef.current = false; inFlightRef.current = 0; remoteSceneSavedRef.current = false; tokenOpSeqRef.current.clear(); setSyncNotice(null);
    const isOnline = Boolean(activeCampaignId && configured && service);
    if (isTransition) { const base = createVttScene(isOnline ? { id: makeVttUuid() } : undefined); sceneRef.current = base; setScene(base); }
    seedConfirmed(sceneRef.current);
    if (!isOnline || !activeCampaignId || !service) {
      setIsLive(false); setSyncState('offline'); let cancelled = false;
      void localStore.loadScene().then((loaded) => {
        if (!cancelled && epochRef.current === epoch && !localDirtyRef.current && loaded && validateVttScene(loaded).valid) { sceneRef.current = loaded; setScene(loaded); seedConfirmed(loaded); }
      });
      const onPageHide = () => flushLocal();
      if (typeof window !== 'undefined') window.addEventListener('pagehide', onPageHide);
      return () => { cancelled = true; epochRef.current += 1; clearTimers(); if (typeof window !== 'undefined') window.removeEventListener('pagehide', onPageHide); };
    }
    let cancelled = false;
    const hydrateTokens = async (base: VttScene) => {
      const res = await service.listTokens(base.id);
      if (cancelled || epochRef.current !== epoch || sceneRef.current.id !== base.id) return;
      const composed = createVttScene({ ...base, tokens: res.ok ? res.data.map((r) => r.token).filter((tok) => validateVttToken(tok).valid) : [] });
      seedConfirmed(composed); sceneRef.current = composed; setScene(composed);
    };
    const sub = service.subscribeToCampaignVtt(activeCampaignId, {
      onSceneChange: (_ev, record) => {
        if (cancelled || epochRef.current !== epoch || !validateVttScene(record?.scene).valid) return;
        if (!record.isActive && record.scene.id !== sceneRef.current.id) return;
        const switching = record.scene.id !== sceneRef.current.id;
        remoteSceneSavedRef.current = true; confirmedMetaRef.current = record.scene;
        if (!switching) { applyScene((prev) => ({ ...record.scene, tokens: prev.tokens })); return; }
        confirmedTokensRef.current.clear(); applyScene(() => ({ ...record.scene, tokens: [] })); void hydrateTokens(record.scene);
      },
      onSceneDelete: (sceneId) => {
        if (cancelled || epochRef.current !== epoch || sceneId !== sceneRef.current.id) return;
        remoteSceneSavedRef.current = false; const fresh = createVttScene({ id: makeVttUuid() }); seedConfirmed(fresh); applyScene(() => fresh);
      },
      onTokenChange: (_ev, record) => {
        if (cancelled || epochRef.current !== epoch || !validateVttToken(record?.token).valid || record.sceneId !== sceneRef.current.id) return;
        const tok = record.token; confirmedTokensRef.current.set(tok.id, tok);
        applyScene((prev) => {
          const local = (moveTimersRef.current.has(tok.id) || pendingCoordsRef.current.has(tok.id)) ? prev.tokens.find((item) => item.id === tok.id) : undefined;
          return addTokenModel(prev, local ? { ...tok, x: local.x, y: local.y } : tok);
        });
      },
      onTokenDelete: (tokenId) => {
        if (cancelled || epochRef.current !== epoch || typeof tokenId !== 'string') return;
        confirmedTokensRef.current.delete(tokenId); applyScene((prev) => removeTokenModel(prev, tokenId));
      },
    });
    setIsLive(sub.ok); setSyncState(sub.ok ? 'synced' : 'offline');
    void service.listScenes(activeCampaignId).then((scenesRes) => {
      if (cancelled || epochRef.current !== epoch || !scenesRes.ok) return;
      const picked = scenesRes.data.find((r) => r.isActive && validateVttScene(r.scene).valid) ?? scenesRes.data.find((r) => validateVttScene(r.scene).valid);
      if (picked) { remoteSceneSavedRef.current = true; confirmedMetaRef.current = picked.scene; sceneRef.current = picked.scene; setScene(picked.scene); void hydrateTokens(picked.scene); }
    });
    return () => { cancelled = true; epochRef.current += 1; clearTimers(); inFlightRef.current = 0; setIsLive(false); if (sub.ok) void sub.data.unsubscribe(); };
  }, [activeCampaignId, configured, service, localStore, clearTimers, flushLocal, seedConfirmed, applyScene]);

  const nextTokenSeq = (id: string) => { const n = (tokenOpSeqRef.current.get(id) ?? 0) + 1; tokenOpSeqRef.current.set(id, n); return n; };
  const commitRemote = useCallback((op: Promise<{ ok: boolean; offline?: boolean }>, onOk: () => void, onFail: () => void, isCurrent: () => boolean = () => true) => {
    const epoch = epochRef.current; inFlightRef.current += 1; setSyncState('syncing');
    void op.then((res) => {
      if (epochRef.current !== epoch) return;
      inFlightRef.current = Math.max(0, inFlightRef.current - 1);
      if (res.offline) { if (inFlightRef.current === 0) setSyncState('offline'); return; }
      if (res.ok) { if (isCurrent()) onOk(); if (inFlightRef.current === 0 && moveTimersRef.current.size === 0) { setSyncNotice(null); setSyncState('synced'); } }
      else if (isCurrent()) onFail();
    }).catch(() => { if (epochRef.current !== epoch) return; inFlightRef.current = Math.max(0, inFlightRef.current - 1); if (isCurrent()) onFail(); });
  }, []);
  const moveToken = useCallback((tokenId: string, x: number, y: number, snap = false) => {
    const prev = sceneRef.current, next = applyScene((cur) => moveTokenModel(cur, tokenId, x, y, snap));
    if (next === prev) return;
    if (!isLiveRef.current || !activeCampaignId || !service) { scheduleLocalSave(); return; }
    const moved = next.tokens.find((tok) => tok.id === tokenId);
    if (!moved) return;
    pendingCoordsRef.current.set(tokenId, { x: moved.x, y: moved.y });
    if (moveTimersRef.current.has(tokenId)) return;
    const epoch = epochRef.current;
    moveTimersRef.current.set(tokenId, setTimeout(() => {
      moveTimersRef.current.delete(tokenId);
      const coords = pendingCoordsRef.current.get(tokenId); pendingCoordsRef.current.delete(tokenId);
      if (epochRef.current !== epoch || !coords) return;
      const seq = nextTokenSeq(tokenId);
      commitRemote(service.updateTokenPosition(tokenId, coords.x, coords.y), () => {
        const curTok = sceneRef.current.tokens.find((tok) => tok.id === tokenId);
        if (curTok) confirmedTokensRef.current.set(tokenId, { ...curTok, x: coords.x, y: coords.y });
      }, () => rollbackToken(tokenId), () => tokenOpSeqRef.current.get(tokenId) === seq);
    }, throttleMs));
  }, [activeCampaignId, service, throttleMs, applyScene, scheduleLocalSave, commitRemote, rollbackToken]);
  const mutateToken = useCallback((id: string, updater: (prev: VttScene) => VttScene, mode: 'upsert' | 'delete') => {
    const prev = sceneRef.current, next = applyScene(updater);
    if (next === prev) return;
    if (!isLiveRef.current || !activeCampaignId || !service) { scheduleLocalSave(); return; }
    const seq = nextTokenSeq(id), isCur = () => tokenOpSeqRef.current.get(id) === seq;
    if (mode === 'delete') { commitRemote(service.deleteToken(id), () => { confirmedTokensRef.current.delete(id); }, () => rollbackToken(id), isCur); return; }
    const tok = next.tokens.find((item) => item.id === id);
    if (!tok) return;
    const pushToken = async (): Promise<{ ok: boolean; offline?: boolean }> => {
      if (!remoteSceneSavedRef.current && roleRef.current !== 'player') {
        const sRes = await service.upsertScene(activeCampaignId, next, true);
        if (!sRes.ok) return sRes;
        remoteSceneSavedRef.current = true; confirmedMetaRef.current = next;
      }
      return service.upsertToken(activeCampaignId, next.id, tok);
    };
    commitRemote(pushToken(), () => { confirmedTokensRef.current.set(id, tok); }, () => rollbackToken(id), isCur);
  }, [activeCampaignId, service, applyScene, scheduleLocalSave, commitRemote, rollbackToken]);
  const mutateScene = useCallback((updater: (prev: VttScene) => VttScene) => {
    const prev = sceneRef.current, next = applyScene(updater);
    if (next === prev) return;
    if (!isLiveRef.current || !activeCampaignId || !service) { scheduleLocalSave(); return; }
    commitRemote(service.upsertScene(activeCampaignId, next, true), () => { remoteSceneSavedRef.current = true; confirmedMetaRef.current = next; }, () => {
      const meta = confirmedMetaRef.current; if (meta) applyScene((cur) => ({ ...meta, tokens: cur.tokens }));
      reportRollback();
    });
  }, [activeCampaignId, service, applyScene, scheduleLocalSave, commitRemote, reportRollback]);

  return {
    scene, isLive, syncState, syncNotice, flushLocal, moveToken,
    addToken: useCallback((tok) => mutateToken(tok.id, (p) => addTokenModel(p, tok), 'upsert'), [mutateToken]),
    updateToken: useCallback((id, patch) => mutateToken(id, (p) => updateTokenModel(p, id, patch), 'upsert'), [mutateToken]),
    removeToken: useCallback((id) => mutateToken(id, (p) => removeTokenModel(p, id), 'delete'), [mutateToken]),
    updateScene: useCallback((patch) => mutateScene((p) => updateSceneModel(p, patch)), [mutateScene]),
    upsertInitiative: useCallback((entry) => mutateScene((p) => upsertInitModel(p, entry)), [mutateScene]),
    removeInitiative: useCallback((id) => mutateScene((p) => removeInitModel(p, id)), [mutateScene]),
    advanceTurn: useCallback((delta = 1) => mutateScene((p) => advanceTurnModel(p, delta)), [mutateScene]),
  };
}
