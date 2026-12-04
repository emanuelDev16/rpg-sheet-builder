import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createOnlineCampaignService } from '../core/online/onlineCampaignService';
import { isOnlineConfigured } from '../core/online/supabaseClient';
import type { CampaignRole, CampaignRollRecord, CampaignSheetRecord } from '../core/online/types';
import type { CharacterSheetState, RollLogEntry } from '../core/sheetTypes';
import { resolveSheetRecordId } from '../core/sheetsStore';
import { validateSheetPayload } from '../core/sheetValidation';

export const CAMPAIGN_PUSH_DEBOUNCE_MS = 1200;

export interface CampaignRollMeta { actorName: string; isGmSecret: boolean; isRemote?: boolean; }
export interface CampaignConflictState { sheetId: string; localRevision: number; remoteRevision: number; remoteRecord: CampaignSheetRecord | null; }
export interface UseCampaignSyncParams {
  activeCampaignId: string | null; activeSheet: CharacterSheetState; onApplyRemoteSheet: (record: CampaignSheetRecord) => CharacterSheetState | void;
  onFlash?: (msg: string) => void; serviceOverride?: ReturnType<typeof createOnlineCampaignService>; configuredOverride?: boolean; debounceMs?: number;
}
export interface UseCampaignSyncResult {
  isLive: boolean; campaignRole: CampaignRole | null; gmSecretRoll: boolean; toggleGmSecretRoll: () => void;
  mergedLogs: RollLogEntry[]; rollMetaById: Record<string, CampaignRollMeta>; conflict: CampaignConflictState | null;
  publishRoll: (entry: RollLogEntry) => void; reloadLatest: () => Promise<void>; keepLocal: () => Promise<void>;
  trackSheetRecord: (record: CampaignSheetRecord) => void; clearLiveRolls: () => void;
}

export function computeSheetSyncDigest(sheet: CharacterSheetState): string {
  return JSON.stringify({ ...sheet, rollLogs: [], updatedAt: '', revision: 0 });
}

export function useCampaignSync(params: UseCampaignSyncParams): UseCampaignSyncResult {
  const { activeCampaignId, activeSheet, onApplyRemoteSheet, onFlash, serviceOverride, configuredOverride, debounceMs = CAMPAIGN_PUSH_DEBOUNCE_MS } = params;
  const configured = configuredOverride ?? isOnlineConfigured();
  const service = useMemo(() => serviceOverride ?? (configured ? createOnlineCampaignService() : null), [serviceOverride, configured]);

  const [isLive, setIsLive] = useState(false); const [campaignRole, setCampaignRole] = useState<CampaignRole | null>(null);
  const [gmSecretRoll, setGmSecretRoll] = useState(false); const [liveRolls, setLiveRolls] = useState<RollLogEntry[]>([]);
  const [rollMetaById, setRollMetaById] = useState<Record<string, CampaignRollMeta>>({});
  const [conflictState, setConflictState] = useState<CampaignConflictState | null>(null);
  const sheetRef = useRef(activeSheet); sheetRef.current = activeSheet;
  const onApplyRef = useRef(onApplyRemoteSheet); onApplyRef.current = onApplyRemoteSheet;
  const onFlashRef = useRef(onFlash); onFlashRef.current = onFlash;
  const roleRef = useRef<CampaignRole | null>(null); roleRef.current = campaignRole;
  const gmSecretRef = useRef(false); gmSecretRef.current = gmSecretRoll;
  const epochRef = useRef(0); const userIdRef = useRef<string | null>(null); const emailRef = useRef<string | null>(null);
  const seenRollIdsRef = useRef(new Set<string>()); const recordsRef = useRef(new Map<string, CampaignSheetRecord>());
  const lastDigestRef = useRef(new Map<string, string>()); const dirtyRef = useRef(new Set<string>());
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearPushTimer = useCallback(() => { if (timerRef.current !== null) { clearTimeout(timerRef.current); timerRef.current = null; } }, []);

  useEffect(() => {
    epochRef.current += 1; const epoch = epochRef.current; clearPushTimer();
    seenRollIdsRef.current.clear(); recordsRef.current.clear(); lastDigestRef.current.clear(); dirtyRef.current.clear();
    userIdRef.current = null; emailRef.current = null;
    setGmSecretRoll(false); setLiveRolls([]); setRollMetaById({}); setConflictState(null); setCampaignRole(null);
    if (!activeCampaignId || !configured || !service) { setIsLive(false); return; }

    let cancelled = false;
    const sub = service.subscribeToCampaign(activeCampaignId, {
      onSheetChange: (_eventType, record) => {
        if (cancelled || epochRef.current !== epoch || !validateSheetPayload(record.payload).valid) return;
        const prev = recordsRef.current.get(record.sheetId);
        if (record.sheetId !== resolveSheetRecordId(sheetRef.current)) { recordsRef.current.set(record.sheetId, record); return; }
        if (prev && record.revision <= prev.revision) return;
        if (dirtyRef.current.has(record.sheetId)) {
          clearPushTimer();
          setConflictState({ sheetId: record.sheetId, localRevision: prev?.revision ?? sheetRef.current.revision ?? 1, remoteRevision: record.revision, remoteRecord: record });
          return;
        }
        recordsRef.current.set(record.sheetId, record);
        const applied = onApplyRef.current(record) ?? { ...record.payload, id: record.sheetId };
        lastDigestRef.current.set(record.sheetId, computeSheetSyncDigest(applied));
        setConflictState((c) => (c?.sheetId === record.sheetId ? null : c));
      },
      onSheetDelete: (_rowId, sheetId) => {
        if (cancelled || epochRef.current !== epoch || !sheetId) return;
        recordsRef.current.delete(sheetId); lastDigestRef.current.delete(sheetId); dirtyRef.current.delete(sheetId);
        setConflictState((c) => (c?.sheetId === sheetId ? null : c));
      },
      onRollInsert: (record: CampaignRollRecord) => {
        if (cancelled || epochRef.current !== epoch || typeof record?.entry?.id !== 'string' || !record.entry.id) return;
        const entryId = record.entry.id;
        const alreadySeen = seenRollIdsRef.current.has(entryId) || seenRollIdsRef.current.has(record.id);
        seenRollIdsRef.current.add(entryId); seenRollIdsRef.current.add(record.id);
        const meta: CampaignRollMeta = { actorName: record.actorName, isGmSecret: record.isGmSecret, isRemote: true };
        if (alreadySeen) { setRollMetaById((m) => (m[entryId] ? m : { ...m, [entryId]: meta })); return; }
        setRollMetaById((m) => ({ ...m, [entryId]: meta }));
        setLiveRolls((prev) => [record.entry, ...prev.filter((l) => l.id !== entryId)].slice(0, 30));
      },
    });
    setIsLive(sub.ok);

    void (async () => {
      const sess = await service.getSession();
      if (cancelled || epochRef.current !== epoch || !sess.ok || !sess.data) return;
      userIdRef.current = sess.data.userId; emailRef.current = sess.data.email;
      const camps = await service.listMyCampaigns();
      if (cancelled || epochRef.current !== epoch) return;
      if (camps.ok) {
        const current = camps.data.find((c) => c.id === activeCampaignId);
        if (current) setCampaignRole(current.gmUserId === sess.data.userId ? 'gm' : 'player');
      }
      const pulled = await service.pullCampaignSheets(activeCampaignId);
      if (cancelled || epochRef.current !== epoch || !pulled.ok) return;
      const activeId = resolveSheetRecordId(sheetRef.current);
      for (const r of pulled.sheets) {
        if (!validateSheetPayload(r.payload).valid) continue;
        if (!recordsRef.current.has(r.sheetId)) recordsRef.current.set(r.sheetId, r);
        if (r.sheetId === activeId && !dirtyRef.current.has(r.sheetId) && !lastDigestRef.current.has(r.sheetId)) {
          lastDigestRef.current.set(r.sheetId, computeSheetSyncDigest(sheetRef.current));
        }
      }
    })();
    return () => { epochRef.current += 1; cancelled = true; clearPushTimer(); setIsLive(false); if (sub.ok) void sub.data.unsubscribe(); };
  }, [activeCampaignId, configured, service, clearPushTimer]);

  useEffect(() => {
    if (!isLive || !activeCampaignId || !service) return;
    const sheetId = resolveSheetRecordId(activeSheet);
    const tracked = recordsRef.current.get(sheetId);
    if (!tracked || !userIdRef.current || (campaignRole !== 'gm' && tracked.ownerUserId !== userIdRef.current)) return;
    const digest = computeSheetSyncDigest(activeSheet);
    if (lastDigestRef.current.get(sheetId) === digest) return;
    dirtyRef.current.add(sheetId);
    if (conflictState && conflictState.sheetId === sheetId) return;
    clearPushTimer();
    const epoch = epochRef.current;
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      if (epochRef.current !== epoch) return;
      const latest = sheetRef.current; const cur = recordsRef.current.get(sheetId);
      if (!cur || resolveSheetRecordId(latest) !== sheetId || !validateSheetPayload(latest).valid) return;
      void service.pushCampaignSheet({ campaignId: activeCampaignId, sheetId, payload: latest, expectedRevision: cur.revision, isSecret: cur.isSecret }).then((res) => {
        if (epochRef.current !== epoch) return;
        if (res.ok) {
          recordsRef.current.set(sheetId, res.record);
          const pushedDigest = computeSheetSyncDigest(latest);
          lastDigestRef.current.set(sheetId, pushedDigest);
          if (computeSheetSyncDigest(sheetRef.current) === pushedDigest) dirtyRef.current.delete(sheetId);
          setConflictState((c) => (c?.sheetId === sheetId ? null : c));
        } else if ('conflict' in res && res.conflict) {
          setConflictState({ sheetId, localRevision: cur.revision, remoteRevision: res.latestRevision, remoteRecord: null });
        } else if (!('offline' in res && res.offline)) onFlashRef.current?.(res.error);
      });
    }, debounceMs);
    return clearPushTimer;
  }, [activeSheet, activeCampaignId, isLive, campaignRole, conflictState, debounceMs, service, clearPushTimer]);

  const conflict = conflictState && conflictState.sheetId === resolveSheetRecordId(activeSheet) ? conflictState : null;
  const publishRoll = useCallback((entry: RollLogEntry) => {
    if (!isLive || !activeCampaignId || !service) return;
    const epoch = epochRef.current; const actorName = sheetRef.current.characterName.trim() || emailRef.current || 'Player';
    const isGmSecret = roleRef.current === 'gm' && gmSecretRef.current;
    seenRollIdsRef.current.add(entry.id);
    setRollMetaById((m) => ({ ...m, [entry.id]: { actorName, isGmSecret, isRemote: false } }));
    setLiveRolls((prev) => (prev.some((l) => l.id === entry.id) ? prev.map((l) => (l.id === entry.id ? entry : l)) : [entry, ...prev].slice(0, 30)));
    void service.publishCampaignRoll({ campaignId: activeCampaignId, actorName, entry, isGmSecret }).then((r) => {
      if (epochRef.current === epoch && !r.ok && !r.offline) onFlashRef.current?.(r.error);
    });
  }, [isLive, activeCampaignId, service]);
  const reloadLatest = useCallback(async () => {
    if (!conflict || !activeCampaignId || !service) return;
    const epoch = epochRef.current; const pulled = await service.pullCampaignSheets(activeCampaignId);
    if (epochRef.current !== epoch) return;
    if (!pulled.ok && !pulled.offline) onFlashRef.current?.(pulled.error);
    const candidate = (pulled.ok ? pulled.sheets.find((s) => s.sheetId === conflict.sheetId) : null) ?? conflict.remoteRecord;
    if (!candidate || !validateSheetPayload(candidate.payload).valid) return;
    recordsRef.current.set(candidate.sheetId, candidate);
    const applied = onApplyRef.current(candidate) ?? { ...candidate.payload, id: candidate.sheetId };
    lastDigestRef.current.set(candidate.sheetId, computeSheetSyncDigest(applied));
    dirtyRef.current.delete(candidate.sheetId); setConflictState((c) => (c?.sheetId === candidate.sheetId ? null : c));
  }, [conflict, activeCampaignId, service]);

  const keepLocal = useCallback(async () => {
    if (!conflict || !activeCampaignId || !service) return;
    const latest = sheetRef.current;
    if (resolveSheetRecordId(latest) !== conflict.sheetId || !validateSheetPayload(latest).valid) return;
    const epoch = epochRef.current; const tracked = recordsRef.current.get(conflict.sheetId);
    const res = await service.pushCampaignSheet({ campaignId: activeCampaignId, sheetId: conflict.sheetId, payload: latest, expectedRevision: conflict.remoteRevision >= 1 ? conflict.remoteRevision : undefined, isSecret: tracked?.isSecret ?? false });
    if (epochRef.current !== epoch) return;
    if (res.ok) {
      recordsRef.current.set(conflict.sheetId, res.record); lastDigestRef.current.set(conflict.sheetId, computeSheetSyncDigest(latest));
      dirtyRef.current.delete(conflict.sheetId); setConflictState((c) => (c?.sheetId === conflict.sheetId ? null : c));
    } else if ('conflict' in res && res.conflict) setConflictState((c) => (c?.sheetId === conflict.sheetId ? { ...c, remoteRevision: res.latestRevision } : c));
    else if (!('offline' in res && res.offline)) onFlashRef.current?.(res.error);
  }, [conflict, activeCampaignId, service]);

  const trackSheetRecord = useCallback((record: CampaignSheetRecord) => {
    if (!validateSheetPayload(record.payload).valid) return;
    recordsRef.current.set(record.sheetId, record); lastDigestRef.current.set(record.sheetId, computeSheetSyncDigest(record.payload));
    dirtyRef.current.delete(record.sheetId); setConflictState((c) => (c?.sheetId === record.sheetId ? null : c));
  }, []);

  const mergedLogs = useMemo(() => {
    if (!isLive) return activeSheet.rollLogs;
    const liveIds = new Set(liveRolls.map((l) => l.id));
    return [...liveRolls, ...activeSheet.rollLogs.filter((l) => !liveIds.has(l.id))].slice(0, 30);
  }, [isLive, liveRolls, activeSheet.rollLogs]);

  return { isLive, campaignRole, gmSecretRoll, toggleGmSecretRoll: () => setGmSecretRoll((v) => !v), mergedLogs, rollMetaById, conflict, publishRoll, reloadLatest, keepLocal, trackSheetRecord, clearLiveRolls: () => setLiveRolls([]) };
}
