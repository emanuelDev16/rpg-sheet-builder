// @vitest-environment jsdom
import '../test/setupJsdom';
import { act, renderHook } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTranslator } from '../core/i18n';
import type { VttRealtimeHandlers, VttScene, VttSceneRecord, VttToken, VttTokenRecord } from '../core/vtt/types';
import { clearLocalVttScene, defaultVttLocalStore, loadLocalVttScene, saveLocalVttScene } from '../core/vtt/vttLocalStore';
import { createVttScene } from '../core/vtt/vttSceneModel';
import type { createVttService } from '../core/vtt/vttService';
import { useVttSync } from './useVttSync';

type VttService = ReturnType<typeof createVttService>;
const makeTok = (id = 'tok-1', x = 32, y = 32): VttToken => ({
  id, name: 'Alden', x, y, sizeCells: 1, color: '#cc3333', label: 'AL', isHidden: false,
});

function makeServiceHarness(opts: { initialScenes?: VttSceneRecord[]; initialTokens?: VttTokenRecord[] } = {}) {
  const unsubscribes = [vi.fn(async () => {}), vi.fn(async () => {})];
  let subIdx = 0;
  let handlers: VttRealtimeHandlers = {};
  const service = {
    listScenes: vi.fn(async () => ({ ok: true as const, data: opts.initialScenes ?? [] })),
    upsertScene: vi.fn(async (campaignId: string, scene: VttScene, isActive = true) => ({
      ok: true as const, data: { id: scene.id, campaignId, scene, isActive, updatedAt: '2026-12-04T00:00:00Z' },
    })),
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
  return { service, unsubscribes, getHandlers: () => handlers };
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
});
