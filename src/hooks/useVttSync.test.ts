// @vitest-environment jsdom
import '../test/setupJsdom';
import { act, renderHook } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTranslator } from '../core/i18n';
import type { VttFogOfWarState } from '../core/vtt/fogOfWar';
import type {
  VttPingEvent, VttRealtimeHandlers, VttScene, VttSceneRecord, VttSceneSummary, VttToken, VttTokenRecord,
} from '../core/vtt/types';
import { clearLocalVttScene, defaultVttLocalStore, loadLocalVttScene, saveLocalVttScene } from '../core/vtt/vttLocalStore';
import { createVttScene } from '../core/vtt/vttSceneModel';
import type { createVttService } from '../core/vtt/vttService';
import { useVttSync, VTT_PING_TTL_MS } from './useVttSync';

type VttService = ReturnType<typeof createVttService>;
const makeTok = (id = 'tok-1', x = 32, y = 32): VttToken => ({
  id, name: 'Alden', x, y, sizeCells: 1, color: '#cc3333', label: 'AL', isHidden: false,
});

function makeServiceHarness(opts: { initialScenes?: VttSceneRecord[]; initialSummaries?: VttSceneSummary[]; initialTokens?: VttTokenRecord[] } = {}) {
  const unsubscribes = [vi.fn(async () => {}), vi.fn(async () => {})];
  const pingUnsubscribes = [vi.fn(async () => {}), vi.fn(async () => {})];
  let subIdx = 0;
  let pingSubIdx = 0;
  let handlers: VttRealtimeHandlers = {};
  let pingHandler: ((ping: VttPingEvent) => void) | null = null;
  const service = {
    listScenes: vi.fn(async () => ({ ok: true as const, data: opts.initialScenes ?? [] })),
    listCampaignScenes: vi.fn(async () => ({
      ok: true as const,
      data: opts.initialSummaries ?? (opts.initialScenes ?? []).map((r) => ({
        id: r.id, campaignId: r.campaignId, name: r.scene.name, isActive: r.isActive, updatedAt: r.updatedAt,
      })),
    })),
    createCampaignScene: vi.fn(async (campaignId: string, sceneOrName: VttScene | string, isActive = false) => {
      const s = typeof sceneOrName === 'string' ? createVttScene({ name: sceneOrName }) : sceneOrName;
      return { ok: true as const, data: { id: s.id, campaignId, scene: s, isActive, updatedAt: '2026-12-06T00:00:00Z' } };
    }),
    renameCampaignScene: vi.fn(async (campaignId: string, sceneId: string, name: string) => ({
      ok: true as const, data: { id: sceneId, campaignId, scene: createVttScene({ id: sceneId, name }), isActive: true, updatedAt: '2026-12-06T00:00:00Z' },
    })),
    deleteCampaignScene: vi.fn(async () => ({ ok: true as const, data: null })),
    activateCampaignScene: vi.fn(async () => ({ ok: true as const, data: null })),
    upsertScene: vi.fn(async (campaignId: string, scene: VttScene, isActive = true) => ({
      ok: true as const, data: { id: scene.id, campaignId, scene, isActive, updatedAt: '2026-12-04T00:00:00Z' },
    })),
    updateSceneFogOfWar: vi.fn(async (sceneId: string, fogOfWar: VttFogOfWarState) => ({
      ok: true as const,
      data: { id: sceneId, campaignId: 'camp-1', scene: createVttScene({ id: sceneId, fogOfWar }), isActive: true, updatedAt: '2026-12-04T00:00:00Z' },
    })),
    sendMapPing: vi.fn(async (_cid: string, ping: VttPingEvent) => ({ ok: true as const, data: ping })),
    subscribeMapPings: vi.fn((_cid: string, onPing: (ping: VttPingEvent) => void) => {
      pingHandler = onPing;
      const fn = pingUnsubscribes[pingSubIdx] ?? vi.fn(async () => {});
      pingSubIdx += 1;
      return { ok: true as const, data: { unsubscribe: fn } };
    }),
    deleteScene: vi.fn(async () => ({ ok: true as const, data: null })),
    listTokens: vi.fn(async () => ({ ok: true as const, data: opts.initialTokens ?? [] })),
    upsertToken: vi.fn(async (campaignId: string, sceneId: string, token: VttToken) => ({
      ok: true as const, data: { id: token.id, campaignId, sceneId, ownerUserId: null, token, updatedAt: '2026-12-04T00:00:00Z' },
    })),
    updateTokenPosition: vi.fn(async (tokenId: string, x: number, y: number) => ({
      ok: true as const,
      data: { id: tokenId, campaignId: 'camp-1', sceneId: 'scene-1', ownerUserId: null, token: makeTok(tokenId, x, y), updatedAt: '2026-12-04T00:00:00Z' },
    })),
    deleteToken: vi.fn(async () => ({ ok: true as const, data: null })),
    subscribeToCampaignVtt: vi.fn((_cid: string, h: VttRealtimeHandlers) => {
      handlers = h;
      const fn = unsubscribes[subIdx] ?? vi.fn(async () => {});
      subIdx += 1;
      return { ok: true as const, data: { unsubscribe: fn } };
    }),
  } as unknown as VttService;
  return { service, unsubscribes, pingUnsubscribes, getHandlers: () => handlers, getPingHandler: () => pingHandler };
}

describe('useVttSync & vttLocalStore', () => {
  const t = createTranslator('en');

  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
  });

  afterEach(async () => {
    vi.useRealTimers();
    await clearLocalVttScene();
    vi.unstubAllGlobals();
  });

  it('updates token optimistically at once and throttles rapid moves to a single remote commit', async () => {
    vi.useFakeTimers();
    const scene = createVttScene({ id: 'scene-1', tokens: [makeTok('tok-1', 32, 32)] });
    const sceneRec: VttSceneRecord = { id: 'scene-1', campaignId: 'camp-1', scene: { ...scene, tokens: [] }, isActive: true, updatedAt: '2026-12-04T00:00:00Z' };
    const tokRec: VttTokenRecord = { id: 'tok-1', campaignId: 'camp-1', sceneId: 'scene-1', ownerUserId: null, token: makeTok('tok-1', 32, 32), updatedAt: '2026-12-04T00:00:00Z' };
    const h = makeServiceHarness({ initialScenes: [sceneRec], initialTokens: [tokRec] });

    const { result } = renderHook(() => useVttSync({
      activeCampaignId: 'camp-1', campaignRole: 'gm', t, serviceOverride: h.service, configuredOverride: true, throttleMs: 150,
    }));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(result.current.isLive).toBe(true);
    expect(result.current.syncState).toBe('synced');

    act(() => {
      result.current.moveToken('tok-1', 96, 32, false);
      result.current.moveToken('tok-1', 160, 96, false);
    });
    expect(result.current.scene.tokens[0]).toMatchObject({ x: 160, y: 96 });
    expect(h.service.updateTokenPosition).not.toHaveBeenCalled();

    await act(async () => { await vi.advanceTimersByTimeAsync(155); await Promise.resolve(); });
    expect(h.service.updateTokenPosition).toHaveBeenCalledTimes(1);
    expect(h.service.updateTokenPosition).toHaveBeenCalledWith('tok-1', 160, 96);
    expect(result.current.syncState).toBe('synced');
  });

  it('rolls back token position and surfaces localized notice on remote RLS error', async () => {
    vi.useFakeTimers();
    const scene = createVttScene({ id: 'scene-1', tokens: [makeTok('tok-1', 32, 32)] });
    const h = makeServiceHarness();
    vi.mocked(h.service.updateTokenPosition).mockResolvedValueOnce({
      ok: false, error: 'new row violates row-level security policy',
    });
    const onFlash = vi.fn();

    const { result } = renderHook(() => useVttSync({
      activeCampaignId: 'camp-1', campaignRole: 'player', t, onFlash,
      serviceOverride: h.service, configuredOverride: true, throttleMs: 50, initialScene: scene,
    }));
    await act(async () => { await Promise.resolve(); });

    act(() => { result.current.moveToken('tok-1', 224, 160, false); });
    expect(result.current.scene.tokens[0]).toMatchObject({ x: 224, y: 160 });

    await act(async () => { await vi.advanceTimersByTimeAsync(60); await Promise.resolve(); });
    expect(result.current.scene.tokens[0]).toMatchObject({ x: 32, y: 32 });
    expect(result.current.syncState).toBe('error');
    expect(result.current.syncNotice).toBe(t('vtt.syncRollbackNotice'));
    expect(onFlash).toHaveBeenCalledWith(t('vtt.syncRollbackNotice'));
  });

  it('rejects malformed or polluted Realtime payloads and unsubscribes on campaign switch/unmount', async () => {
    const h = makeServiceHarness();
    const { result, rerender, unmount } = renderHook(
      ({ cid }: { cid: string }) => useVttSync({
        activeCampaignId: cid, t, serviceOverride: h.service, configuredOverride: true,
      }),
      { initialProps: { cid: 'camp-1' } },
    );
    await act(async () => { await Promise.resolve(); });

    const pollutedScene = JSON.parse('{"id":"scene-1","name":"Bad","gridSize":64,"gridColor":"#888","gridVisible":true,"unitsPerCell":5,"unitLabel":"ft","width":2048,"height":2048,"tokens":[],"initiative":[],"activeTurnIndex":0,"__proto__":{"polluted":true}}') as VttScene;
    const xssScene = { ...createVttScene({ id: 'scene-1' }), backgroundUrl: 'javascript:alert(1)' };
    const badTok = { ...makeTok('tok-bad'), x: Number.NaN };

    act(() => {
      h.getHandlers().onSceneChange?.('UPDATE', { id: 'scene-1', campaignId: 'camp-1', scene: pollutedScene, isActive: true, updatedAt: '2026-12-04T00:00:00Z' });
      h.getHandlers().onSceneChange?.('UPDATE', { id: 'scene-1', campaignId: 'camp-1', scene: xssScene, isActive: true, updatedAt: '2026-12-04T00:00:00Z' });
      h.getHandlers().onTokenChange?.('INSERT', { id: 'tok-bad', campaignId: 'camp-1', sceneId: 'scene-1', ownerUserId: null, token: badTok, updatedAt: '2026-12-04T00:00:00Z' });
    });
    expect(result.current.scene.backgroundUrl).toBeUndefined();
    expect(result.current.scene.tokens).toHaveLength(0);

    const validScene = createVttScene({ id: 'scene-1', name: 'Crypt' });
    const validTok = makeTok('tok-ok', 96, 96);
    act(() => {
      h.getHandlers().onSceneChange?.('UPDATE', { id: 'scene-1', campaignId: 'camp-1', scene: validScene, isActive: true, updatedAt: '2026-12-04T00:00:00Z' });
      h.getHandlers().onTokenChange?.('INSERT', { id: 'tok-ok', campaignId: 'camp-1', sceneId: 'scene-1', ownerUserId: null, token: validTok, updatedAt: '2026-12-04T00:00:00Z' });
    });
    expect(result.current.scene.name).toBe('Crypt');
    expect(result.current.scene.tokens).toHaveLength(1);

    await act(async () => { rerender({ cid: 'camp-2' }); await Promise.resolve(); });
    expect(h.unsubscribes[0]).toHaveBeenCalledTimes(1);
    unmount();
    expect(h.unsubscribes[1]).toHaveBeenCalledTimes(1);
  });

  it('persists valid offline scenes in IndexedDB across hook remount and rejects invalid scenes', async () => {
    const invalidScene = { ...createVttScene(), backgroundUrl: 'javascript:alert(1)' };
    expect(await saveLocalVttScene(invalidScene)).toBe(false);
    expect(await loadLocalVttScene()).toBeNull();

    const first = renderHook(() => useVttSync({
      activeCampaignId: null, configuredOverride: false, localStoreOverride: defaultVttLocalStore, throttleMs: 20,
    }));
    await act(async () => { await new Promise((r) => setTimeout(r, 15)); });
    expect(first.result.current.syncState).toBe('offline');

    act(() => {
      first.result.current.addToken(makeTok('tok-solo', 96, 160));
      first.result.current.upsertInitiative({ id: 'init-1', name: 'Alden', initiative: 18, tokenId: 'tok-solo' });
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    first.unmount();

    const second = renderHook(() => useVttSync({
      activeCampaignId: null, configuredOverride: false, localStoreOverride: defaultVttLocalStore,
    }));
    await act(async () => { await new Promise((r) => setTimeout(r, 25)); });
    expect(second.result.current.scene.tokens).toHaveLength(1);
    expect(second.result.current.scene.tokens[0]).toMatchObject({ id: 'tok-solo', x: 96, y: 160 });
    expect(second.result.current.scene.initiative[0]).toMatchObject({ name: 'Alden', initiative: 18 });
  });

  it('auto-bootstraps UUID scene before upsertToken and preserves local drag coords on Realtime echo', async () => {
    vi.useFakeTimers();
    const h = makeServiceHarness();
    const { result } = renderHook(() => useVttSync({
      activeCampaignId: 'camp-1', campaignRole: 'gm', t, serviceOverride: h.service, configuredOverride: true, throttleMs: 150,
    }));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(result.current.scene.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);

    const tok = makeTok('11111111-1111-4111-8111-111111111111', 32, 32);
    await act(async () => {
      result.current.addToken(tok);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(h.service.upsertScene).toHaveBeenCalledTimes(1);
    expect(h.service.upsertToken).toHaveBeenCalledWith('camp-1', result.current.scene.id, tok);

    act(() => { result.current.moveToken(tok.id, 192, 192, false); });
    act(() => {
      h.getHandlers().onTokenChange?.('UPDATE', {
        id: tok.id, campaignId: 'camp-1', sceneId: result.current.scene.id, ownerUserId: null,
        token: { ...tok, x: 64, y: 64, hpCurrent: 4, hpMax: 10 }, updatedAt: '2026-12-04T00:01:00Z',
      });
    });
    expect(result.current.scene.tokens[0]).toMatchObject({ x: 192, y: 192, hpCurrent: 4, hpMax: 10 });
  });

  it('fetches tokens on Realtime scene switch, isolates campaign/offline transitions, and falls back to localStorage', async () => {
    const s1 = createVttScene({ id: 'scene-a', name: 'Tavern' });
    const s2 = createVttScene({ id: 'scene-b', name: 'Dungeon' });
    const tokB = makeTok('tok-b', 128, 64);
    const h = makeServiceHarness({
      initialScenes: [{ id: 'scene-a', campaignId: 'camp-1', scene: s1, isActive: true, updatedAt: '2026-12-04T00:00:00Z' }],
      initialTokens: [],
    });
    const { result, rerender } = renderHook(
      ({ cid }: { cid: string | null }) => useVttSync({
        activeCampaignId: cid, campaignRole: 'gm', t, serviceOverride: h.service, configuredOverride: true, localStoreOverride: defaultVttLocalStore,
      }),
      { initialProps: { cid: 'camp-1' as string | null } },
    );
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    expect(result.current.scene.id).toBe('scene-a');

    vi.mocked(h.service.listTokens).mockResolvedValueOnce({
      ok: true, data: [{ id: tokB.id, campaignId: 'camp-1', sceneId: 'scene-b', ownerUserId: null, token: tokB, updatedAt: '2026-12-04T00:01:00Z' }],
    });
    await act(async () => {
      h.getHandlers().onSceneChange?.('UPDATE', { id: 'scene-b', campaignId: 'camp-1', scene: s2, isActive: true, updatedAt: '2026-12-04T00:01:00Z' });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.scene.id).toBe('scene-b');
    expect(result.current.scene.tokens).toHaveLength(1);

    await act(async () => { rerender({ cid: null }); await Promise.resolve(); await Promise.resolve(); });
    expect(result.current.syncState).toBe('offline');
    expect(result.current.scene.id).toBe('scene-1');
    expect(result.current.scene.tokens).toHaveLength(0);

    vi.stubGlobal('indexedDB', undefined);
    const solo = createVttScene({ id: 'solo-1', name: 'SoloFallback', tokens: [makeTok('t-ls', 32, 32)] });
    expect(await saveLocalVttScene(solo)).toBe(true);
    expect(await loadLocalVttScene()).toMatchObject({ id: 'solo-1', name: 'SoloFallback' });
    localStorage.setItem('gridsheet_vtt_scene_v1:solo-active', '{"id":"bad","__proto__":{"polluted":true}}');
    expect(await loadLocalVttScene()).toBeNull();
  });

  it('syncs fog of war ops optimistically and rolls back on remote failure', async () => {
    const scene = createVttScene({ id: 'scene-fog' });
    const sceneRec: VttSceneRecord = { id: 'scene-fog', campaignId: 'camp-1', scene, isActive: true, updatedAt: '2026-12-04T00:00:00Z' };
    const h = makeServiceHarness({ initialScenes: [sceneRec] });

    const { result } = renderHook(() => useVttSync({
      activeCampaignId: 'camp-1', campaignRole: 'gm', t, serviceOverride: h.service, configuredOverride: true,
    }));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });

    await act(async () => {
      result.current.updateFogOfWar((prev) => ({ ...prev, enabled: true }));
      await Promise.resolve();
    });
    expect(result.current.scene.fogOfWar?.enabled).toBe(true);
    expect(h.service.updateSceneFogOfWar).toHaveBeenCalledTimes(1);

    await act(async () => {
      result.current.applyFogOp({ id: 'op-1', mode: 'reveal', shape: 'rect', x: 10, y: 10, width: 64, height: 64 });
      await Promise.resolve();
    });
    expect(result.current.scene.fogOfWar?.ops).toHaveLength(1);

    vi.mocked(h.service.updateSceneFogOfWar).mockResolvedValueOnce({ ok: false, error: 'RLS denied' });
    await act(async () => {
      result.current.applyFogOp({ id: 'op-2', mode: 'hide', shape: 'circle', x: 20, y: 20, radius: 32 });
      await Promise.resolve();
    });
    expect(result.current.scene.fogOfWar?.ops).toHaveLength(1);
    expect(result.current.syncState).toBe('error');
    expect(result.current.syncNotice).toBe(t('vtt.syncRollbackNotice'));

    const unsavedHarness = makeServiceHarness();
    vi.mocked(unsavedHarness.service.upsertScene).mockResolvedValueOnce({ ok: false, error: 'RLS denied' });
    const unsavedHook = renderHook(() => useVttSync({
      activeCampaignId: 'camp-1', campaignRole: 'gm', t, serviceOverride: unsavedHarness.service, configuredOverride: true,
    }));
    await act(async () => { await Promise.resolve(); });
    await act(async () => {
      unsavedHook.result.current.updateFogOfWar((prev) => ({ ...prev, enabled: true }));
      await Promise.resolve();
    });
    expect('fogOfWar' in unsavedHook.result.current.scene).toBe(false);
    expect(unsavedHook.result.current.syncState).toBe('error');
  });

  it('broadcasts local pings, receives remote pings, and auto-expires after 2.5s', async () => {
    vi.useFakeTimers();
    const h = makeServiceHarness();
    const { result, unmount } = renderHook(() => useVttSync({
      activeCampaignId: 'camp-1', campaignRole: 'gm', t, serviceOverride: h.service, configuredOverride: true,
    }));
    await act(async () => { await Promise.resolve(); });

    act(() => { result.current.sendPing(128, 256, 'Elena'); });
    expect(result.current.activePings).toHaveLength(1);
    expect(result.current.activePings[0]).toMatchObject({ x: 128, y: 256, actorName: 'Elena' });
    expect(h.service.sendMapPing).toHaveBeenCalledTimes(1);

    act(() => {
      h.getPingHandler()?.({
        id: 'remote-ping-1', x: 300, y: 400, color: '#1D4ED8', actorName: 'GM', createdAt: '2026-12-05T12:00:00.000Z',
      });
    });
    expect(result.current.activePings).toHaveLength(2);

    await act(async () => { await vi.advanceTimersByTimeAsync(VTT_PING_TTL_MS + 5); });
    expect(result.current.activePings).toHaveLength(0);

    unmount();
    expect(h.pingUnsubscribes[0]).toHaveBeenCalledTimes(1);
  });

  it('persists offline multi-scene workspace CRUD (create, rename, duplicate with remapped IDs, select, delete guard) across remount', async () => {
    const first = renderHook(() => useVttSync({
      activeCampaignId: null, configuredOverride: false, localStoreOverride: defaultVttLocalStore, throttleMs: 15, t,
    }));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    const s1Id = first.result.current.scene.id;
    act(() => {
      first.result.current.addToken(makeTok('tok-orig', 64, 64));
      first.result.current.upsertInitiative({ id: 'init-orig', name: 'Alden', initiative: 15, tokenId: 'tok-orig' });
      first.result.current.renameScene(s1Id, 'Tavern');
      first.result.current.duplicateScene(s1Id);
    });
    expect(first.result.current.scenes).toHaveLength(2);
    const dupScene = first.result.current.scene;
    expect(dupScene.id).not.toBe(s1Id);
    expect(dupScene.name).toBe('Tavern (Copy)');
    expect(dupScene.tokens[0].id).not.toBe('tok-orig');
    expect(dupScene.initiative[0].tokenId).toBe(dupScene.tokens[0].id);

    act(() => {
      first.result.current.createScene('Crypt');
      first.result.current.switchScene(s1Id);
    });
    expect(first.result.current.scenes).toHaveLength(3);
    expect(first.result.current.activeSceneId).toBe(s1Id);
    expect(first.result.current.scene.id).toBe(s1Id);
    await act(async () => { await new Promise((r) => setTimeout(r, 40)); });
    first.unmount();

    const second = renderHook(() => useVttSync({
      activeCampaignId: null, configuredOverride: false, localStoreOverride: defaultVttLocalStore, t,
    }));
    await act(async () => { await new Promise((r) => setTimeout(r, 25)); });
    expect(second.result.current.scenes).toHaveLength(3);
    expect(second.result.current.scene.name).toBe('Tavern');

    act(() => {
      second.result.current.deleteScene(dupScene.id);
      second.result.current.deleteScene(s1Id);
    });
    expect(second.result.current.scenes).toHaveLength(1);
    act(() => { second.result.current.deleteScene(second.result.current.scene.id); });
    expect(second.result.current.scenes).toHaveLength(1);
  });

  it('handles online GM multi-scene actions, auto-bootstrapped scene rename, condition rollback, and blocks non-GM scene edits', async () => {
    const h = makeServiceHarness();
    const gmHook = renderHook(() => useVttSync({
      activeCampaignId: 'camp-1', campaignRole: 'gm', t, serviceOverride: h.service, configuredOverride: true,
    }));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const initialId = gmHook.result.current.scene.id;

    await act(async () => {
      gmHook.result.current.renameScene(initialId, 'Harbor');
      await Promise.resolve();
    });
    expect(gmHook.result.current.scene.name).toBe('Harbor');
    expect(h.service.upsertScene).toHaveBeenCalledTimes(1);

    await act(async () => {
      gmHook.result.current.createScene('Sewer');
      await Promise.resolve();
    });
    const sewerId = gmHook.result.current.scene.id;
    expect(gmHook.result.current.scenes).toHaveLength(2);
    expect(h.service.createCampaignScene).toHaveBeenCalledTimes(1);

    vi.mocked(h.service.deleteCampaignScene).mockResolvedValueOnce({ ok: false, error: 'RLS denied' });
    await act(async () => {
      gmHook.result.current.deleteScene(sewerId);
      await Promise.resolve();
    });
    expect(gmHook.result.current.scenes).toHaveLength(2);
    expect(gmHook.result.current.syncState).toBe('error');

    const tok = makeTok('tok-cond', 32, 32);
    await act(async () => {
      gmHook.result.current.addToken(tok);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    vi.mocked(h.service.upsertToken).mockResolvedValueOnce({ ok: false, error: 'RLS denied' });
    await act(async () => {
      gmHook.result.current.toggleCondition(tok.id, 'frenzy');
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(gmHook.result.current.scene.tokens[0].conditions ?? []).toEqual([]);

    const playerHarness = makeServiceHarness({
      initialScenes: [{ id: 's-1', campaignId: 'camp-1', scene: createVttScene({ id: 's-1', name: 'Arena' }), isActive: true, updatedAt: '2026-12-06T00:00:00Z' }],
    });
    const playerHook = renderHook(() => useVttSync({
      activeCampaignId: 'camp-1', campaignRole: 'player', t, serviceOverride: playerHarness.service, configuredOverride: true,
    }));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    act(() => {
      playerHook.result.current.createScene('Hack');
      playerHook.result.current.renameScene('s-1', 'Hack');
      playerHook.result.current.duplicateScene('s-1');
      playerHook.result.current.deleteScene('s-1');
    });
    expect(playerHarness.service.createCampaignScene).not.toHaveBeenCalled();
    expect(playerHarness.service.renameCampaignScene).not.toHaveBeenCalled();
    expect(playerHook.result.current.scene.name).toBe('Arena');
  });

  it('hydrates via listCampaignScenes (active or first fallback), switches scenes with GM RPC + rollback, and auto-follows player Realtime without token leak', async () => {
    const sA = createVttScene({ id: 'scene-a', name: 'Courtyard' });
    const sB = createVttScene({ id: 'scene-b', name: 'Crypt' });
    const tokA = makeTok('tok-a', 32, 32);
    const tokB = makeTok('tok-b', 160, 96);
    const recA: VttSceneRecord = { id: 'scene-a', campaignId: 'camp-1', scene: sA, isActive: false, updatedAt: '2026-12-06T00:00:00Z' };
    const recB: VttSceneRecord = { id: 'scene-b', campaignId: 'camp-1', scene: sB, isActive: true, updatedAt: '2026-12-06T00:01:00Z' };
    const onFlash = vi.fn();

    const gmHarness = makeServiceHarness({ initialScenes: [recA, recB] });
    vi.mocked(gmHarness.service.listTokens).mockImplementation(async (sid: string) => ({
      ok: true,
      data: sid === 'scene-b'
        ? [{ id: tokB.id, campaignId: 'camp-1', sceneId: 'scene-b', ownerUserId: null, token: tokB, updatedAt: '2026-12-06T00:01:00Z' }]
        : [{ id: tokA.id, campaignId: 'camp-1', sceneId: 'scene-a', ownerUserId: null, token: tokA, updatedAt: '2026-12-06T00:00:00Z' }],
    }));

    const gmHook = renderHook(() => useVttSync({
      activeCampaignId: 'camp-1', campaignRole: 'gm', t, onFlash, serviceOverride: gmHarness.service, configuredOverride: true,
    }));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    expect(gmHarness.service.listCampaignScenes).toHaveBeenCalledWith('camp-1');
    expect(gmHook.result.current.activeSceneId).toBe('scene-b');
    expect(gmHook.result.current.scene.tokens.map((x) => x.id)).toEqual(['tok-b']);

    // Fallback to first scene when none is marked isActive
    const fallbackHarness = makeServiceHarness({
      initialSummaries: [
        { id: 'scene-a', campaignId: 'camp-1', name: 'Courtyard', isActive: false, updatedAt: '2026-12-06T00:00:00Z' },
        { id: 'scene-b', campaignId: 'camp-1', name: 'Crypt', isActive: false, updatedAt: '2026-12-06T00:01:00Z' },
      ],
    });
    const fbHook = renderHook(() => useVttSync({
      activeCampaignId: 'camp-1', campaignRole: 'gm', t, serviceOverride: fallbackHarness.service, configuredOverride: true,
    }));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(fbHook.result.current.activeSceneId).toBe('scene-a');

    // GM switchScene success clears stale tokens immediately and hydrates target tokens
    let resolveActivate!: (v: { ok: true; data: null }) => void;
    vi.mocked(gmHarness.service.activateCampaignScene).mockImplementationOnce(() => new Promise((res) => { resolveActivate = res; }));
    act(() => {
      gmHook.result.current.switchScene('scene-a');
    });
    expect(gmHook.result.current.activeSceneId).toBe('scene-a');
    expect(gmHook.result.current.scene.tokens).toEqual([]);
    await act(async () => {
      resolveActivate({ ok: true, data: null });
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(gmHarness.service.activateCampaignScene).toHaveBeenCalledWith('camp-1', 'scene-a');
    expect(gmHook.result.current.scene.tokens.map((x) => x.id)).toEqual(['tok-a']);

    // GM switchScene RPC error rolls back activeSceneId, tokens, scenes badge, and notifies
    vi.mocked(gmHarness.service.activateCampaignScene).mockResolvedValueOnce({ ok: false, error: 'RPC denied' });
    await act(async () => {
      gmHook.result.current.switchScene('scene-b');
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(gmHook.result.current.activeSceneId).toBe('scene-a');
    expect(gmHook.result.current.scene.tokens.map((x) => x.id)).toEqual(['tok-a']);
    expect(gmHook.result.current.scenes.find((s) => s.id === 'scene-a')?.isActive).toBe(true);
    expect(gmHook.result.current.syncState).toBe('error');
    expect(gmHook.result.current.syncNotice).toBe(t('vtt.syncRollbackNotice'));
    expect(onFlash).toHaveBeenCalledWith(t('vtt.syncRollbackNotice'));

    // Player Realtime auto-follow clears Scene A tokens immediately with zero stale token leak
    const playerHarness = makeServiceHarness({
      initialScenes: [{ ...recA, isActive: true }],
      initialTokens: [{ id: tokA.id, campaignId: 'camp-1', sceneId: 'scene-a', ownerUserId: null, token: tokA, updatedAt: '2026-12-06T00:00:00Z' }],
    });
    const playerHook = renderHook(() => useVttSync({
      activeCampaignId: 'camp-1', campaignRole: 'player', t, serviceOverride: playerHarness.service, configuredOverride: true,
    }));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    expect(playerHook.result.current.activeSceneId).toBe('scene-a');
    expect(playerHook.result.current.scene.tokens.map((x) => x.id)).toEqual(['tok-a']);

    let resolveSceneBTokens!: (v: { ok: true; data: VttTokenRecord[] }) => void;
    vi.mocked(playerHarness.service.listTokens).mockImplementationOnce(() => new Promise((res) => { resolveSceneBTokens = res; }));
    act(() => {
      playerHarness.getHandlers().onSceneChange?.('UPDATE', { ...recA, isActive: false });
      playerHarness.getHandlers().onSceneChange?.('UPDATE', { ...recB, isActive: true });
    });
    expect(playerHook.result.current.activeSceneId).toBe('scene-b');
    expect(playerHook.result.current.scene.tokens).toEqual([]);

    // Stray token event from previous scene must be ignored
    act(() => {
      playerHarness.getHandlers().onTokenChange?.('UPDATE', {
        id: tokA.id, campaignId: 'camp-1', sceneId: 'scene-a', ownerUserId: null, token: tokA, updatedAt: '2026-12-06T00:02:00Z',
      });
    });
    expect(playerHook.result.current.scene.tokens).toEqual([]);

    await act(async () => {
      resolveSceneBTokens({
        ok: true,
        data: [{ id: tokB.id, campaignId: 'camp-1', sceneId: 'scene-b', ownerUserId: null, token: tokB, updatedAt: '2026-12-06T00:02:00Z' }],
      });
      await Promise.resolve();
    });
    expect(playerHook.result.current.scene.tokens.map((x) => x.id)).toEqual(['tok-b']);
  });

  it('syncs toggleCondition optimistically and rolls back to confirmed conditions on remote error', async () => {
    const tok = makeTok('tok-cond-sync', 32, 32);
    const scene = createVttScene({ id: 'scene-cond', name: 'Vault' });
    const h = makeServiceHarness({
      initialScenes: [{ id: 'scene-cond', campaignId: 'camp-1', scene, isActive: true, updatedAt: '2026-12-06T00:00:00Z' }],
      initialTokens: [{ id: tok.id, campaignId: 'camp-1', sceneId: 'scene-cond', ownerUserId: null, token: tok, updatedAt: '2026-12-06T00:00:00Z' }],
    });
    const onFlash = vi.fn();
    const { result } = renderHook(() => useVttSync({
      activeCampaignId: 'camp-1', campaignRole: 'gm', t, onFlash, serviceOverride: h.service, configuredOverride: true,
    }));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });

    act(() => {
      result.current.toggleCondition(tok.id, 'impaired');
    });
    expect(result.current.scene.tokens[0].conditions).toEqual(['impaired']);
    await act(async () => { await Promise.resolve(); });
    expect(h.service.upsertToken).toHaveBeenCalledWith('camp-1', 'scene-cond', expect.objectContaining({ id: tok.id, conditions: ['impaired'] }));
    expect(result.current.syncState).toBe('synced');

    let resolveFailUpsert!: (v: { ok: false; error: string }) => void;
    vi.mocked(h.service.upsertToken).mockImplementationOnce(() => new Promise((res) => { resolveFailUpsert = res; }));
    act(() => {
      result.current.toggleCondition(tok.id, 'prone');
    });
    expect(result.current.scene.tokens[0].conditions).toEqual(['impaired', 'prone']);
    await act(async () => {
      resolveFailUpsert({ ok: false, error: 'RLS denied' });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.scene.tokens[0].conditions).toEqual(['impaired']);
    expect(result.current.syncState).toBe('error');
    expect(result.current.syncNotice).toBe(t('vtt.syncRollbackNotice'));
    expect(onFlash).toHaveBeenCalledWith(t('vtt.syncRollbackNotice'));
  });

  it('guards against rejected initial scene load, stale RPC rollback over Realtime switches, and cached token flash on delete', async () => {
    // 1. Rejected listCampaignScenes promise does not crash or leave unhandled rejection
    const rejHarness = makeServiceHarness();
    vi.mocked(rejHarness.service.listCampaignScenes).mockRejectedValueOnce(new Error('network down'));
    const rejHook = renderHook(() => useVttSync({
      activeCampaignId: 'camp-1', campaignRole: 'gm', t, serviceOverride: rejHarness.service, configuredOverride: true,
    }));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(rejHook.result.current.isLive).toBe(true);

    // 2. Slower failed switchScene does not clobber newer Realtime scene activation
    const sA = createVttScene({ id: 'scene-a', name: 'Gate', tokens: [makeTok('cached-stale', 32, 32)] });
    const sB = createVttScene({ id: 'scene-b', name: 'Hall' });
    const sC = createVttScene({ id: 'scene-c', name: 'Vault' });
    const recA: VttSceneRecord = { id: 'scene-a', campaignId: 'camp-1', scene: sA, isActive: true, updatedAt: '2026-12-06T00:00:00Z' };
    const recB: VttSceneRecord = { id: 'scene-b', campaignId: 'camp-1', scene: sB, isActive: false, updatedAt: '2026-12-06T00:01:00Z' };
    const recC: VttSceneRecord = { id: 'scene-c', campaignId: 'camp-1', scene: sC, isActive: true, updatedAt: '2026-12-06T00:02:00Z' };
    const h = makeServiceHarness({ initialScenes: [recA, recB] });
    const { result } = renderHook(() => useVttSync({
      activeCampaignId: 'camp-1', campaignRole: 'gm', t, serviceOverride: h.service, configuredOverride: true,
    }));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });

    let resolveFailSwitch!: (v: { ok: false; error: string }) => void;
    vi.mocked(h.service.activateCampaignScene).mockImplementationOnce(() => new Promise((res) => { resolveFailSwitch = res; }));
    act(() => { result.current.switchScene('scene-b'); });
    expect(result.current.activeSceneId).toBe('scene-b');

    act(() => { h.getHandlers().onSceneChange?.('UPDATE', recC); });
    expect(result.current.activeSceneId).toBe('scene-c');

    await act(async () => {
      resolveFailSwitch({ ok: false, error: 'stale failure' });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.activeSceneId).toBe('scene-c');

    // 3. Online deleteScene of active scene clears cached tokens before listTokens resolves
    let resolveNextTokens!: (v: { ok: true; data: VttTokenRecord[] }) => void;
    vi.mocked(h.service.listTokens).mockImplementationOnce(() => new Promise((res) => { resolveNextTokens = res; }));
    act(() => { result.current.deleteScene('scene-c'); });
    expect(result.current.activeSceneId).toBe('scene-a');
    expect(result.current.scene.tokens).toEqual([]);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    await act(async () => {
      resolveNextTokens({ ok: true, data: [] });
      await Promise.resolve();
    });
  });
});
