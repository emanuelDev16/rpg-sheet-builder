import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TranslateFn } from '../core/i18n';
import { isOnlineConfigured } from '../core/online/supabaseClient';
import type { CampaignRole } from '../core/online/types';
import {
  appendFogOp, createDefaultFogOfWar, validateFogOfWar, type VttFogOfWarState, type VttFogOp,
} from '../core/vtt/fogOfWar';
import type { VttInitiativeEntry, VttPingEvent, VttScene, VttSceneRecord, VttToken, VttTokenConditionId } from '../core/vtt/types';
import { defaultVttLocalStore, makeVttUuid, VTT_MAX_LOCAL_SCENES, type VttLocalStore } from '../core/vtt/vttLocalStore';
import {
  addToken as addTokenModel, advanceTurn as advanceTurnModel, createBlankVttScene, createVttScene, moveToken as moveTokenModel,
  removeInitiativeEntry as removeInitModel, removeToken as removeTokenModel, toggleTokenCondition as toggleConditionModel,
  updateToken as updateTokenModel, updateVttScene as updateSceneModel, upsertInitiativeEntry as upsertInitModel,
  validateVttScene, validateVttToken,
} from '../core/vtt/vttSceneModel';
import { createVttService, parsePingEvent } from '../core/vtt/vttService';

export { makeVttUuid };
export const VTT_SYNC_THROTTLE_MS = 150;
export const VTT_PING_TTL_MS = 2500;
export type VttSyncState = 'offline' | 'synced' | 'syncing' | 'error';
export interface UseVttSyncParams {
  activeCampaignId?: string | null; campaignRole?: CampaignRole | null; t?: TranslateFn; onFlash?: (msg: string) => void;
  serviceOverride?: ReturnType<typeof createVttService> | null; configuredOverride?: boolean; localStoreOverride?: VttLocalStore; throttleMs?: number; initialScene?: VttScene;
}
export interface VttSceneListItem { id: string; name: string; isActive: boolean; }
export interface UseVttSyncResult {
  scene: VttScene; scenes: VttSceneListItem[]; activeSceneId: string; isLive: boolean; syncState: VttSyncState; syncNotice: string | null; activePings: VttPingEvent[]; flushLocal: () => void;
  moveToken: (tokenId: string, x: number, y: number, snap?: boolean) => void; addToken: (token: VttToken) => void; updateToken: (tokenId: string, patch: Partial<Omit<VttToken, 'id'>>) => void;
  removeToken: (tokenId: string) => void; toggleCondition: (tokenId: string, conditionId: VttTokenConditionId) => void;
  updateScene: (patch: Partial<Omit<VttScene, 'id' | 'tokens' | 'initiative'>>) => void; upsertInitiative: (entry: VttInitiativeEntry) => void; removeInitiative: (entryId: string) => void; advanceTurn: (delta?: number) => void;
  switchScene: (sceneId: string) => void; createScene: (name?: string) => void; renameScene: (sceneId: string, name: string) => void; duplicateScene: (sceneId: string) => void; deleteScene: (sceneId: string) => void;
  sendPing: (x: number, y: number, actorName: string, color?: string) => void;
  updateFogOfWar: (updater: (prev: VttFogOfWarState) => VttFogOfWarState) => void;
  applyFogOp: (op: VttFogOp) => void;
}
const DEFAULT_ROLLBACK_MSG = 'Change reverted: permission denied or sync failed.';
const toSceneList = (list: ReadonlyArray<{ id: string; name: string }>, activeId: string): VttSceneListItem[] =>
  list.map((s) => ({ id: s.id, name: s.name, isActive: s.id === activeId }));
function cloneSceneForDuplicate(source: VttScene, name: string): VttScene {
  const idMap = new Map<string, string>();
  const tokens = source.tokens.map((tok) => {
    const nid = makeVttUuid(); idMap.set(tok.id, nid);
    return { ...tok, id: nid, ...(Array.isArray(tok.conditions) ? { conditions: [...tok.conditions] } : {}) };
  });
  const initiative = source.initiative.map((e) => ({
    ...e, id: makeVttUuid(), ...(e.tokenId && idMap.has(e.tokenId) ? { tokenId: idMap.get(e.tokenId) } : {}),
  }));
  return createVttScene({ ...source, id: makeVttUuid(), name, tokens, initiative });
}

export function useVttSync(params: UseVttSyncParams = {}): UseVttSyncResult {
  const { activeCampaignId = null, campaignRole = null, t, onFlash, serviceOverride, configuredOverride, localStoreOverride, throttleMs = VTT_SYNC_THROTTLE_MS, initialScene } = params;
  const configured = configuredOverride ?? isOnlineConfigured();
  const service = useMemo(() => (serviceOverride !== undefined ? serviceOverride : configured ? createVttService() : null), [serviceOverride, configured]);
  const localStore = localStoreOverride ?? defaultVttLocalStore;
  const [scene, setScene] = useState<VttScene>(() => initialScene ?? createVttScene(activeCampaignId && configured && service ? { id: makeVttUuid() } : undefined));
  const [scenes, setScenes] = useState<VttSceneListItem[]>(() => [{ id: scene.id, name: scene.name, isActive: true }]);
  const [isLive, setIsLive] = useState(false); const [syncState, setSyncState] = useState<VttSyncState>('offline'); const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [activePings, setActivePings] = useState<VttPingEvent[]>([]);
  const sceneRef = useRef(scene); sceneRef.current = scene; const isLiveRef = useRef(isLive); isLiveRef.current = isLive;
  const localScenesRef = useRef<VttScene[]>([scene]);
  const remoteScenesRef = useRef(new Map<string, VttSceneRecord>());
  const epochRef = useRef(0), initializedRef = useRef(false), remoteSceneSavedRef = useRef(false), localDirtyRef = useRef(false), inFlightRef = useRef(0);
  const localTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const moveTimersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const pingTimersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const fogOpSeqRef = useRef(0);
  const sceneSwitchSeqRef = useRef(0);
  const pendingCoordsRef = useRef(new Map<string, { x: number; y: number }>()), tokenOpSeqRef = useRef(new Map<string, number>());
  const confirmedTokensRef = useRef(new Map<string, VttToken>()), confirmedMetaRef = useRef<VttScene | null>(null);
  const tRef = useRef(t); tRef.current = t; const onFlashRef = useRef(onFlash); onFlashRef.current = onFlash;
  const roleRef = useRef(campaignRole); roleRef.current = campaignRole;

  const clearMoveTimers = useCallback(() => {
    for (const timer of moveTimersRef.current.values()) clearTimeout(timer);
    moveTimersRef.current.clear(); pendingCoordsRef.current.clear();
  }, []);
  const clearTimers = useCallback(() => {
    if (localTimerRef.current !== null) { clearTimeout(localTimerRef.current); localTimerRef.current = null; }
    clearMoveTimers();
    for (const timer of pingTimersRef.current.values()) clearTimeout(timer);
    pingTimersRef.current.clear();
    setActivePings([]);
  }, [clearMoveTimers]);
  const pushActivePing = useCallback((raw: VttPingEvent) => {
    const ping = parsePingEvent(raw);
    if (!ping) return;
    const prevTimer = pingTimersRef.current.get(ping.id);
    if (prevTimer) clearTimeout(prevTimer);
    setActivePings((prev) => {
      const next = [...prev.filter((p) => p.id !== ping.id), ping];
      if (next.length > 20) {
        for (const dropped of next.slice(0, next.length - 20)) {
          const tmr = pingTimersRef.current.get(dropped.id);
          if (tmr) { clearTimeout(tmr); pingTimersRef.current.delete(dropped.id); }
        }
        return next.slice(-20);
      }
      return next;
    });
    pingTimersRef.current.set(ping.id, setTimeout(() => {
      pingTimersRef.current.delete(ping.id);
      setActivePings((prev) => prev.filter((p) => p.id !== ping.id));
    }, VTT_PING_TTL_MS));
  }, []);
  const seedConfirmed = useCallback((s: VttScene) => { confirmedMetaRef.current = s; confirmedTokensRef.current.clear(); for (const tok of s.tokens) confirmedTokensRef.current.set(tok.id, tok); }, []);
  const syncScenesList = useCallback((activeId: string) => {
    if (!isLiveRef.current) { setScenes(toSceneList(localScenesRef.current, activeId)); return; }
    const recs = Array.from(remoteScenesRef.current.values()).map((r) => r.scene);
    if (!recs.some((r) => r.id === sceneRef.current.id)) recs.unshift(sceneRef.current);
    setScenes(toSceneList(recs, activeId));
  }, []);
  const rememberRemoteScene = useCallback((s: VttScene, isActive = true) => {
    if (!activeCampaignId) return;
    remoteScenesRef.current.set(s.id, { id: s.id, campaignId: activeCampaignId, scene: s, isActive, updatedAt: new Date().toISOString() });
    syncScenesList(sceneRef.current.id);
  }, [activeCampaignId, syncScenesList]);
  const applyScene = useCallback((updater: (prev: VttScene) => VttScene): VttScene => {
    const next = updater(sceneRef.current); if (next === sceneRef.current) return next;
    sceneRef.current = next; setScene(next);
    if (!isLiveRef.current) {
      const idx = localScenesRef.current.findIndex((s) => s.id === next.id);
      localScenesRef.current = idx >= 0 ? localScenesRef.current.map((s, i) => (i === idx ? next : s)) : [next, ...localScenesRef.current];
      setScenes(toSceneList(localScenesRef.current, next.id));
    } else if (remoteScenesRef.current.has(next.id)) {
      const prevRec = remoteScenesRef.current.get(next.id)!;
      remoteScenesRef.current.set(next.id, { ...prevRec, scene: next });
      syncScenesList(next.id);
    }
    return next;
  }, [syncScenesList]);
  const reportRollback = useCallback(() => { const msg = tRef.current ? tRef.current('vtt.syncRollbackNotice') : DEFAULT_ROLLBACK_MSG; setSyncState('error'); setSyncNotice(msg); onFlashRef.current?.(msg); }, []);
  const rollbackToken = useCallback((tokenId: string) => {
    const tmr = moveTimersRef.current.get(tokenId); if (tmr) { clearTimeout(tmr); moveTimersRef.current.delete(tokenId); }
    pendingCoordsRef.current.delete(tokenId);
    const confirmed = confirmedTokensRef.current.get(tokenId);
    applyScene((prev) => (confirmed ? addTokenModel(prev, confirmed) : removeTokenModel(prev, tokenId)));
    reportRollback();
  }, [applyScene, reportRollback]);
  const persistLocal = useCallback(() => {
    if (localStore.saveWorkspace) {
      void localStore.saveWorkspace({ activeSceneId: sceneRef.current.id, scenes: localScenesRef.current });
    } else {
      void localStore.saveScene(sceneRef.current);
    }
  }, [localStore]);
  const flushLocal = useCallback(() => { if (localTimerRef.current !== null) { clearTimeout(localTimerRef.current); localTimerRef.current = null; } if (!isLiveRef.current && localDirtyRef.current) { localDirtyRef.current = false; persistLocal(); } }, [persistLocal]);
  const scheduleLocalSave = useCallback(() => { localDirtyRef.current = true; if (localTimerRef.current !== null) clearTimeout(localTimerRef.current); localTimerRef.current = setTimeout(() => { localTimerRef.current = null; localDirtyRef.current = false; persistLocal(); }, throttleMs); }, [persistLocal, throttleMs]);

  useEffect(() => {
    epochRef.current += 1; const epoch = epochRef.current; const isTransition = initializedRef.current; initializedRef.current = true;
    clearTimers(); localDirtyRef.current = false; inFlightRef.current = 0; remoteSceneSavedRef.current = false; tokenOpSeqRef.current.clear(); sceneSwitchSeqRef.current += 1; setSyncNotice(null);
    const isOnline = Boolean(activeCampaignId && configured && service);
    if (isTransition) { const base = createVttScene(isOnline ? { id: makeVttUuid() } : undefined); sceneRef.current = base; setScene(base); }
    localScenesRef.current = [sceneRef.current]; remoteScenesRef.current.clear();
    setScenes([{ id: sceneRef.current.id, name: sceneRef.current.name, isActive: true }]);
    seedConfirmed(sceneRef.current);
    if (!isOnline || !activeCampaignId || !service) {
      setIsLive(false); setSyncState('offline'); let cancelled = false;
      const loadOffline = localStore.loadWorkspace
        ? localStore.loadWorkspace().then((ws) => ws)
        : localStore.loadScene().then((s) => (s ? { activeSceneId: s.id, scenes: [s] } : null));
      void loadOffline.then((ws) => {
        if (cancelled || epochRef.current !== epoch || localDirtyRef.current || !ws) return;
        const validScenes = ws.scenes.filter((s) => validateVttScene(s).valid);
        if (validScenes.length === 0) return;
        const picked = validScenes.find((s) => s.id === ws.activeSceneId) ?? validScenes[0];
        localScenesRef.current = validScenes;
        sceneRef.current = picked; setScene(picked); seedConfirmed(picked);
        setScenes(toSceneList(validScenes, picked.id));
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
        if (record.isActive) {
          for (const [id, prev] of remoteScenesRef.current) {
            if (id !== record.scene.id && prev.isActive) remoteScenesRef.current.set(id, { ...prev, isActive: false });
          }
        }
        remoteScenesRef.current.set(record.scene.id, record);
        if (!record.isActive && record.scene.id !== sceneRef.current.id) { syncScenesList(sceneRef.current.id); return; }
        const switching = record.scene.id !== sceneRef.current.id;
        remoteSceneSavedRef.current = true; confirmedMetaRef.current = record.scene;
        if (!switching) { applyScene((prev) => ({ ...record.scene, tokens: prev.tokens })); syncScenesList(record.scene.id); return; }
        sceneSwitchSeqRef.current += 1;
        clearMoveTimers(); tokenOpSeqRef.current.clear(); confirmedTokensRef.current.clear(); applyScene(() => ({ ...record.scene, tokens: [] })); syncScenesList(record.scene.id); void hydrateTokens(record.scene);
      },
      onSceneDelete: (sceneId) => {
        if (cancelled || epochRef.current !== epoch) return;
        remoteScenesRef.current.delete(sceneId);
        if (sceneId !== sceneRef.current.id) { syncScenesList(sceneRef.current.id); return; }
        const nextRec = Array.from(remoteScenesRef.current.values())[0];
        sceneSwitchSeqRef.current += 1;
        clearMoveTimers(); tokenOpSeqRef.current.clear();
        if (nextRec) {
          remoteSceneSavedRef.current = true; confirmedMetaRef.current = nextRec.scene;
          confirmedTokensRef.current.clear(); applyScene(() => ({ ...nextRec.scene, tokens: [] })); syncScenesList(nextRec.scene.id); void hydrateTokens(nextRec.scene);
          return;
        }
        remoteSceneSavedRef.current = false; const fresh = createVttScene({ id: makeVttUuid() }); seedConfirmed(fresh); applyScene(() => fresh); syncScenesList(fresh.id);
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
    const pingSub = service.subscribeMapPings(activeCampaignId, (incoming) => {
      if (!cancelled && epochRef.current === epoch) pushActivePing(incoming);
    });
    setIsLive(sub.ok); setSyncState(sub.ok ? 'synced' : 'offline');
    const activateLoaded = (picked: VttSceneRecord | undefined) => {
      if (!picked) return;
      const base: VttScene = { ...picked.scene, tokens: [] };
      remoteSceneSavedRef.current = true; seedConfirmed(base);
      sceneRef.current = base; setScene(base);
      syncScenesList(base.id); void hydrateTokens(base);
    };
    const loadOnlineScenes = async () => {
      try {
        const [summariesRes, fullRes] = await Promise.all([
          service.listCampaignScenes(activeCampaignId),
          service.listScenes(activeCampaignId),
        ]);
        if (cancelled || epochRef.current !== epoch) return;
        const fullById = new Map<string, VttSceneRecord>();
        if (fullRes.ok) {
          for (const r of fullRes.data) {
            if (validateVttScene(r.scene).valid) fullById.set(r.scene.id, r);
          }
        }
        remoteScenesRef.current.clear();
        if (summariesRes.ok && summariesRes.data.length > 0) {
          for (const sum of summariesRes.data) {
            const full = fullById.get(sum.id);
            const sceneObj = full ? { ...full.scene, name: sum.name } : createVttScene({ id: sum.id, name: sum.name });
            if (!validateVttScene(sceneObj).valid) continue;
            remoteScenesRef.current.set(sum.id, {
              id: sum.id, campaignId: sum.campaignId, scene: sceneObj, isActive: sum.isActive, updatedAt: sum.updatedAt,
            });
          }
          const loaded = Array.from(remoteScenesRef.current.values());
          activateLoaded(loaded.find((r) => r.isActive) ?? loaded[0]);
          return;
        }
        if (!fullRes.ok || fullById.size === 0) return;
        for (const [id, r] of fullById) remoteScenesRef.current.set(id, r);
        const recs = Array.from(fullById.values());
        activateLoaded(recs.find((r) => r.isActive) ?? recs[0]);
      } catch {
        // Network/client throw during initial load leaves hook safely on bootstrapped scene.
      }
    };
    void loadOnlineScenes();
    return () => { cancelled = true; epochRef.current += 1; sceneSwitchSeqRef.current += 1; clearTimers(); inFlightRef.current = 0; setIsLive(false); if (sub.ok) void sub.data.unsubscribe(); if (pingSub.ok) void pingSub.data.unsubscribe(); };
  }, [activeCampaignId, configured, service, localStore, clearTimers, flushLocal, seedConfirmed, applyScene, syncScenesList, pushActivePing]);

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
        remoteSceneSavedRef.current = true; confirmedMetaRef.current = next; rememberRemoteScene(next, true);
      }
      return service.upsertToken(activeCampaignId, next.id, tok);
    };
    commitRemote(pushToken(), () => { confirmedTokensRef.current.set(id, tok); }, () => rollbackToken(id), isCur);
  }, [activeCampaignId, service, applyScene, scheduleLocalSave, rememberRemoteScene, commitRemote, rollbackToken]);
  const mutateScene = useCallback((updater: (prev: VttScene) => VttScene) => {
    const prev = sceneRef.current, next = applyScene(updater);
    if (next === prev) return;
    if (!isLiveRef.current || !activeCampaignId || !service) { scheduleLocalSave(); return; }
    commitRemote(service.upsertScene(activeCampaignId, next, true), () => { remoteSceneSavedRef.current = true; confirmedMetaRef.current = next; rememberRemoteScene(next, true); }, () => {
      const meta = confirmedMetaRef.current; if (meta) applyScene((cur) => ({ ...meta, tokens: cur.tokens }));
      reportRollback();
    });
  }, [activeCampaignId, service, applyScene, scheduleLocalSave, rememberRemoteScene, commitRemote, reportRollback]);
  const sendPing = useCallback((x: number, y: number, actorName: string, color = '#E05263') => {
    const ping = parsePingEvent({
      id: makeVttUuid(), x, y, color,
      actorName: actorName.trim().slice(0, 120) || 'Player',
      createdAt: new Date().toISOString(),
    });
    if (!ping) return;
    pushActivePing(ping);
    if (isLiveRef.current && activeCampaignId && service) void service.sendMapPing(activeCampaignId, ping);
  }, [activeCampaignId, service, pushActivePing]);
  const updateFogOfWar = useCallback((updater: (prev: VttFogOfWarState) => VttFogOfWarState) => {
    const curFog = sceneRef.current.fogOfWar ?? createDefaultFogOfWar();
    const nextFog = updater(curFog);
    if (nextFog === curFog || !validateFogOfWar(nextFog).valid) return;
    const next = applyScene((cur) => ({ ...cur, fogOfWar: nextFog }));
    if (!isLiveRef.current || !activeCampaignId || !service) { scheduleLocalSave(); return; }
    const seq = ++fogOpSeqRef.current;
    const isCur = () => fogOpSeqRef.current === seq;
    const pushFog = !remoteSceneSavedRef.current && roleRef.current !== 'player'
      ? service.upsertScene(activeCampaignId, next, true)
      : service.updateSceneFogOfWar(next.id, nextFog);
    commitRemote(pushFog, () => { remoteSceneSavedRef.current = true; confirmedMetaRef.current = next; rememberRemoteScene(next, true); }, () => {
      const meta = confirmedMetaRef.current;
      applyScene((cur) => {
        if (meta?.fogOfWar) return { ...cur, fogOfWar: meta.fogOfWar };
        const { fogOfWar: _drop, ...rest } = cur;
        return rest;
      });
      reportRollback();
    }, isCur);
  }, [activeCampaignId, service, applyScene, scheduleLocalSave, rememberRemoteScene, commitRemote, reportRollback]);

  const defaultSceneName = useCallback((count: number) =>
    (tRef.current ? tRef.current('vtt.scenes.defaultName', { n: count + 1 }) : `Scene ${count + 1}`), []);
  const switchScene = useCallback((sceneId: string) => {
    if (sceneId === sceneRef.current.id) return;
    if (!isLiveRef.current || !activeCampaignId || !service) {
      const target = localScenesRef.current.find((s) => s.id === sceneId);
      if (!target) return;
      sceneRef.current = target; setScene(target); seedConfirmed(target);
      setScenes(toSceneList(localScenesRef.current, target.id)); scheduleLocalSave();
      return;
    }
    if (roleRef.current === 'player') return;
    const rec = remoteScenesRef.current.get(sceneId);
    if (!rec) return;
    const prevScene = sceneRef.current;
    const switchSeq = ++sceneSwitchSeqRef.current;
    clearMoveTimers(); tokenOpSeqRef.current.clear();
    const targetBase: VttScene = { ...rec.scene, tokens: [] };
    remoteSceneSavedRef.current = true; confirmedMetaRef.current = targetBase; confirmedTokensRef.current.clear();
    sceneRef.current = targetBase; setScene(targetBase); syncScenesList(targetBase.id);
    const epoch = epochRef.current;
    commitRemote(service.activateCampaignScene(activeCampaignId, sceneId), () => {
      if (epochRef.current !== epoch) return;
      for (const [id, r] of remoteScenesRef.current) {
        remoteScenesRef.current.set(id, { ...r, isActive: id === sceneId });
      }
      syncScenesList(targetBase.id);
      void service.listTokens(targetBase.id).then((res) => {
        if (epochRef.current !== epoch || sceneRef.current.id !== targetBase.id || !res.ok) return;
        const composed = createVttScene({ ...targetBase, tokens: res.data.map((r) => r.token).filter((tok) => validateVttToken(tok).valid) });
        seedConfirmed(composed); sceneRef.current = composed; setScene(composed);
      });
    }, () => { sceneRef.current = prevScene; setScene(prevScene); seedConfirmed(prevScene); syncScenesList(prevScene.id); reportRollback(); }, () => sceneSwitchSeqRef.current === switchSeq);
  }, [activeCampaignId, service, clearMoveTimers, seedConfirmed, scheduleLocalSave, syncScenesList, commitRemote, reportRollback]);
  const createScene = useCallback((name?: string) => {
    if (isLiveRef.current && roleRef.current === 'player') return;
    const count = isLiveRef.current ? remoteScenesRef.current.size : localScenesRef.current.length;
    if (count >= VTT_MAX_LOCAL_SCENES) return;
    const clean = (typeof name === 'string' && name.trim().length > 0 ? name.trim() : defaultSceneName(count)).slice(0, 120);
    const created = createBlankVttScene(clean);
    if (!isLiveRef.current || !activeCampaignId || !service) {
      localScenesRef.current = [...localScenesRef.current, created];
      sceneRef.current = created; setScene(created); seedConfirmed(created);
      setScenes(toSceneList(localScenesRef.current, created.id)); scheduleLocalSave();
      return;
    }
    const prevScene = sceneRef.current;
    const switchSeq = ++sceneSwitchSeqRef.current;
    clearMoveTimers(); tokenOpSeqRef.current.clear();
    remoteScenesRef.current.set(created.id, { id: created.id, campaignId: activeCampaignId, scene: created, isActive: true, updatedAt: new Date().toISOString() });
    remoteSceneSavedRef.current = true; confirmedMetaRef.current = created; confirmedTokensRef.current.clear();
    sceneRef.current = created; setScene(created); syncScenesList(created.id);
    commitRemote(service.createCampaignScene(activeCampaignId, created, true), () => {}, () => {
      remoteScenesRef.current.delete(created.id);
      if (sceneSwitchSeqRef.current === switchSeq) { sceneRef.current = prevScene; setScene(prevScene); seedConfirmed(prevScene); }
      syncScenesList(sceneRef.current.id); reportRollback();
    });
  }, [activeCampaignId, service, clearMoveTimers, defaultSceneName, seedConfirmed, scheduleLocalSave, syncScenesList, commitRemote, reportRollback]);
  const renameScene = useCallback((sceneId: string, name: string) => {
    const clean = name.trim().slice(0, 120);
    if (!clean || (isLiveRef.current && roleRef.current === 'player')) return;
    if (!isLiveRef.current || !activeCampaignId || !service) {
      localScenesRef.current = localScenesRef.current.map((s) => (s.id === sceneId ? updateSceneModel(s, { name: clean }) : s));
      if (sceneRef.current.id === sceneId) {
        const next = updateSceneModel(sceneRef.current, { name: clean });
        sceneRef.current = next; setScene(next); confirmedMetaRef.current = next;
      }
      setScenes(toSceneList(localScenesRef.current, sceneRef.current.id)); scheduleLocalSave();
      return;
    }
    const rec = remoteScenesRef.current.get(sceneId);
    if (!rec) {
      if (sceneRef.current.id !== sceneId) return;
      const prevName = sceneRef.current.name;
      const next = updateSceneModel(sceneRef.current, { name: clean });
      sceneRef.current = next; setScene(next); syncScenesList(next.id);
      commitRemote(service.upsertScene(activeCampaignId, next, true), () => {
        remoteSceneSavedRef.current = true; confirmedMetaRef.current = next; rememberRemoteScene(next, true);
      }, () => {
        const restored = updateSceneModel(sceneRef.current, { name: prevName });
        sceneRef.current = restored; setScene(restored); syncScenesList(restored.id); reportRollback();
      });
      return;
    }
    const prevName = rec.scene.name;
    const renamed = updateSceneModel(rec.scene, { name: clean });
    remoteScenesRef.current.set(sceneId, { ...rec, scene: renamed });
    if (sceneRef.current.id === sceneId) { const next = updateSceneModel(sceneRef.current, { name: clean }); sceneRef.current = next; setScene(next); }
    syncScenesList(sceneRef.current.id);
    commitRemote(service.renameCampaignScene(activeCampaignId, sceneId, clean), () => { if (sceneRef.current.id === sceneId) confirmedMetaRef.current = sceneRef.current; }, () => {
      remoteScenesRef.current.set(sceneId, rec);
      if (sceneRef.current.id === sceneId) { const restored = updateSceneModel(sceneRef.current, { name: prevName }); sceneRef.current = restored; setScene(restored); }
      syncScenesList(sceneRef.current.id); reportRollback();
    });
  }, [activeCampaignId, service, scheduleLocalSave, syncScenesList, rememberRemoteScene, commitRemote, reportRollback]);
  const duplicateScene = useCallback((sceneId: string) => {
    if (isLiveRef.current && roleRef.current === 'player') return;
    const count = isLiveRef.current ? remoteScenesRef.current.size : localScenesRef.current.length;
    if (count >= VTT_MAX_LOCAL_SCENES) return;
    const suffix = tRef.current ? tRef.current('vtt.scenes.copySuffix') : 'Copy';
    const src = !isLiveRef.current
      ? localScenesRef.current.find((s) => s.id === sceneId)
      : (sceneRef.current.id === sceneId ? sceneRef.current : remoteScenesRef.current.get(sceneId)?.scene);
    if (!src) return;
    const dup = cloneSceneForDuplicate(src, `${src.name} (${suffix})`.slice(0, 120));
    if (!isLiveRef.current || !activeCampaignId || !service) {
      localScenesRef.current = [...localScenesRef.current, dup];
      sceneRef.current = dup; setScene(dup); seedConfirmed(dup);
      setScenes(toSceneList(localScenesRef.current, dup.id)); scheduleLocalSave();
      return;
    }
    const prevScene = sceneRef.current;
    const switchSeq = ++sceneSwitchSeqRef.current;
    clearMoveTimers(); tokenOpSeqRef.current.clear();
    remoteScenesRef.current.set(dup.id, { id: dup.id, campaignId: activeCampaignId, scene: dup, isActive: true, updatedAt: new Date().toISOString() });
    remoteSceneSavedRef.current = true; confirmedMetaRef.current = dup; confirmedTokensRef.current.clear();
    for (const tok of dup.tokens) confirmedTokensRef.current.set(tok.id, tok);
    sceneRef.current = dup; setScene(dup); syncScenesList(dup.id);
    const pushDup = async () => {
      const res = await service.createCampaignScene(activeCampaignId, dup, true);
      if (!res.ok) return res;
      for (const tok of dup.tokens) {
        const tr = await service.upsertToken(activeCampaignId, dup.id, tok);
        if (!tr.ok) {
          void service.deleteCampaignScene(activeCampaignId, dup.id);
          void service.activateCampaignScene(activeCampaignId, prevScene.id);
          return tr;
        }
      }
      return res;
    };
    commitRemote(pushDup(), () => {}, () => {
      remoteScenesRef.current.delete(dup.id);
      if (sceneSwitchSeqRef.current === switchSeq) { sceneRef.current = prevScene; setScene(prevScene); seedConfirmed(prevScene); }
      syncScenesList(sceneRef.current.id); reportRollback();
    });
  }, [activeCampaignId, service, clearMoveTimers, seedConfirmed, scheduleLocalSave, syncScenesList, commitRemote, reportRollback]);
  const deleteScene = useCallback((sceneId: string) => {
    if (isLiveRef.current && roleRef.current === 'player') return;
    if (!isLiveRef.current || !activeCampaignId || !service) {
      if (localScenesRef.current.length <= 1) return;
      const remaining = localScenesRef.current.filter((s) => s.id !== sceneId);
      if (remaining.length === localScenesRef.current.length) return;
      localScenesRef.current = remaining;
      if (sceneRef.current.id === sceneId) { sceneRef.current = remaining[0]; setScene(remaining[0]); seedConfirmed(remaining[0]); }
      setScenes(toSceneList(remaining, sceneRef.current.id)); scheduleLocalSave();
      return;
    }
    if (remoteScenesRef.current.size <= 1 || !remoteScenesRef.current.has(sceneId)) return;
    const prevRec = remoteScenesRef.current.get(sceneId)!;
    const prevScene = sceneRef.current;
    const switchSeq = ++sceneSwitchSeqRef.current;
    clearMoveTimers(); tokenOpSeqRef.current.clear();
    remoteScenesRef.current.delete(sceneId);
    const nextActive = sceneRef.current.id === sceneId ? Array.from(remoteScenesRef.current.values())[0].scene : null;
    const nextBase: VttScene | null = nextActive ? { ...nextActive, tokens: [] } : null;
    if (nextBase) { remoteSceneSavedRef.current = true; confirmedMetaRef.current = nextBase; confirmedTokensRef.current.clear(); sceneRef.current = nextBase; setScene(nextBase); }
    syncScenesList(sceneRef.current.id);
    const epoch = epochRef.current;
    const runDelete = async () => {
      const del = await service.deleteCampaignScene(activeCampaignId, sceneId);
      if (!del.ok || !nextBase) return del;
      return service.activateCampaignScene(activeCampaignId, nextBase.id);
    };
    commitRemote(runDelete(), () => {
      if (nextBase && epochRef.current === epoch) {
        void service.listTokens(nextBase.id).then((res) => {
          if (epochRef.current === epoch && sceneRef.current.id === nextBase.id && res.ok) {
            const composed = createVttScene({ ...nextBase, tokens: res.data.map((r) => r.token).filter((tok) => validateVttToken(tok).valid) });
            seedConfirmed(composed); sceneRef.current = composed; setScene(composed);
          }
        });
      }
    }, () => {
      remoteScenesRef.current.set(sceneId, prevRec);
      if (sceneSwitchSeqRef.current === switchSeq) { sceneRef.current = prevScene; setScene(prevScene); seedConfirmed(prevScene); }
      syncScenesList(sceneRef.current.id); reportRollback();
    });
  }, [activeCampaignId, service, clearMoveTimers, seedConfirmed, scheduleLocalSave, syncScenesList, commitRemote, reportRollback]);

  return {
    scene, scenes, activeSceneId: scene.id, isLive, syncState, syncNotice, activePings, flushLocal, moveToken,
    addToken: useCallback((tok) => mutateToken(tok.id, (p) => addTokenModel(p, tok), 'upsert'), [mutateToken]),
    updateToken: useCallback((id, patch) => mutateToken(id, (p) => updateTokenModel(p, id, patch), 'upsert'), [mutateToken]),
    removeToken: useCallback((id) => mutateToken(id, (p) => removeTokenModel(p, id), 'delete'), [mutateToken]),
    toggleCondition: useCallback((id, cid) => mutateToken(id, (p) => toggleConditionModel(p, id, cid), 'upsert'), [mutateToken]),
    updateScene: useCallback((patch) => mutateScene((p) => updateSceneModel(p, patch)), [mutateScene]),
    upsertInitiative: useCallback((entry) => mutateScene((p) => upsertInitModel(p, entry)), [mutateScene]),
    removeInitiative: useCallback((id) => mutateScene((p) => removeInitModel(p, id)), [mutateScene]),
    advanceTurn: useCallback((delta = 1) => mutateScene((p) => advanceTurnModel(p, delta)), [mutateScene]),
    switchScene, createScene, renameScene, duplicateScene, deleteScene,
    sendPing,
    updateFogOfWar,
    applyFogOp: useCallback((op) => updateFogOfWar((prev) => appendFogOp(prev, op)), [updateFogOfWar]),
  };
}
