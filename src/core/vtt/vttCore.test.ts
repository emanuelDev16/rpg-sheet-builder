import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import fc from 'fast-check';
import { getFuzzOptions } from '../fuzzConfig.ts';
import { getSupabaseClient, resetSupabaseClient } from '../online/supabaseClient.ts';
import {
  clampGridSize, createDefaultCamera, measureGridDistance, screenToWorld,
  snapWorldToGrid, worldToScreen, zoomCameraAtPoint,
} from './camera.ts';
import type { VttScene, VttToken } from './types.ts';
import {
  addToken, advanceTurn, createVttScene, moveToken, removeInitiativeEntry, removeToken,
  setInitiativeOrder, updateToken, upsertInitiativeEntry, validateVttScene, VTT_MAX_INITIATIVE, VTT_MAX_TOKENS,
} from './vttSceneModel.ts';
import { createVttService } from './vttService.ts';

const FUZZ_OPTS = getFuzzOptions(20261204, 200);
const coordArb = fc.double({ min: -1e5, max: 1e5, noNaN: true, noDefaultInfinity: true });
const zoomArb = fc.double({ min: 0.25, max: 4.0, noNaN: true, noDefaultInfinity: true });
const camArb = fc.record({ x: coordArb, y: coordArb, zoom: zoomArb });

const makeToken = (id = 'tok-1', overrides: Partial<VttToken> = {}): VttToken => ({
  id, name: 'Alden', x: 32, y: 32, sizeCells: 1, color: '#cc3333', label: 'A', isHidden: false, ...overrides,
});

function createMockVttSupabase(opts?: { scenes?: unknown[]; tokens?: unknown[]; upsertRow?: unknown }) {
  const listeners: Array<{ table: string; cb: (p: { eventType?: string; new?: unknown; old?: unknown }) => void }> = [];
  const channelMock = {
    on: vi.fn((_t: string, cfg: { table: string }, cb: (p: { eventType?: string; new?: unknown; old?: unknown }) => void) => {
      listeners.push({ table: cfg.table, cb });
      return channelMock;
    }),
    subscribe: vi.fn(() => channelMock),
  };
  const removeChannel = vi.fn(async () => 'ok');
  const from = vi.fn((table: string) => {
    const b = {
      select: vi.fn(() => b),
      upsert: vi.fn(() => b),
      update: vi.fn(() => b),
      delete: vi.fn(() => b),
      eq: vi.fn(() => b),
      order: vi.fn(async () => ({ data: table === 'vtt_scenes' ? (opts?.scenes ?? []) : (opts?.tokens ?? []), error: null })),
      single: vi.fn(async () => ({ data: opts?.upsertRow ?? null, error: null })),
    };
    return b;
  });
  return {
    client: { from, channel: vi.fn(() => channelMock), removeChannel } as unknown as SupabaseClient,
    spies: { from, channelMock, removeChannel, listeners },
  };
}

describe('Phase 3 VTT Core', () => {
  afterEach(() => { resetSupabaseClient(); vi.unstubAllEnvs(); });

  it('satisfies worldToScreen <-> screenToWorld inverse, zoom anchor, and grid snap properties', () => {
    fc.assert(fc.property(coordArb, coordArb, camArb, (wx, wy, cam) => {
      const scr = worldToScreen(wx, wy, cam);
      const back = screenToWorld(scr.x, scr.y, cam);
      expect(back.x).toBeCloseTo(wx, 5);
      expect(back.y).toBeCloseTo(wy, 5);
    }), FUZZ_OPTS);

    fc.assert(fc.property(camArb, coordArb, coordArb, fc.double({ min: -5, max: 10, noNaN: true, noDefaultInfinity: true }), (cam, sx, sy, nz) => {
      const before = screenToWorld(sx, sy, cam);
      const next = zoomCameraAtPoint(cam, sx, sy, nz);
      const after = screenToWorld(sx, sy, next);
      expect(next.zoom).toBeGreaterThanOrEqual(0.25);
      expect(next.zoom).toBeLessThanOrEqual(4.0);
      expect(after.x).toBeCloseTo(before.x, 4);
      expect(after.y).toBeCloseTo(before.y, 4);
    }), FUZZ_OPTS);

    fc.assert(fc.property(coordArb, coordArb, fc.double({ min: 5, max: 250, noNaN: true, noDefaultInfinity: true }), (wx, wy, gs) => {
      const g = clampGridSize(gs);
      const s1 = snapWorldToGrid(wx, wy, gs);
      const s2 = snapWorldToGrid(s1.x, s1.y, gs);
      expect(s2.x).toBeCloseTo(s1.x, 8);
      expect(s2.y).toBeCloseTo(s1.y, 8);
      expect(Math.abs(s1.x - wx)).toBeLessThanOrEqual(g / 2 + 1e-6);
      expect(Math.abs(s1.y - wy)).toBeLessThanOrEqual(g / 2 + 1e-6);
    }), FUZZ_OPTS);
  });

  it('snaps odd/even tokens and measures Euclidean + Chebyshev grid distance', () => {
    expect(createDefaultCamera()).toEqual({ x: 0, y: 0, zoom: 1 });
    expect(snapWorldToGrid(10, 70, 64)).toEqual({ x: 32, y: 96 });
    expect(snapWorldToGrid(-10, -70, 64)).toEqual({ x: -32, y: -96 });
    expect(Object.is(snapWorldToGrid(-10, -10, 64, 2).x, 0)).toBe(true);
    expect(zoomCameraAtPoint({ x: 12, y: -8, zoom: 1 }, Number.NaN, 10, 2)).toEqual({ x: 12, y: -8, zoom: 2 });
    expect(snapWorldToGrid(60, 120, 10, 2)).toEqual({ x: 60, y: 120 });
    expect(snapWorldToGrid(199, 201, 500, 1)).toEqual({ x: 100, y: 300 });
    expect(measureGridDistance(0, 0, 0, 0, 64, 5)).toEqual({ worldDistance: 0, cells: 0, units: 0, chebyshevCells: 0 });
    expect(measureGridDistance(0, 0, 64, 0, 64, 1.5)).toEqual({ worldDistance: 64, cells: 1, units: 1.5, chebyshevCells: 1 });
    const diag = measureGridDistance(0, 0, 192, 256, 64, 5);
    expect(diag.cells).toBeCloseTo(5, 8);
    expect(diag.units).toBeCloseTo(25, 8);
    expect(diag.chebyshevCells).toBeCloseTo(4, 8);
  });

  it('performs immutable scene/token/initiative mutations and enforces strict validation', () => {
    const base = createVttScene({ id: 's1', name: 'Crypt', backgroundUrl: 'https://cdn.example.com/map.png' });
    const s1 = addToken(base, makeToken('t1', { x: 10, y: 10 }));
    expect(base.tokens).toHaveLength(0);
    const s2 = moveToken(updateToken(s1, 't1', { hpCurrent: 12, hpMax: 20 }), 't1', 70, 130, true);
    expect(s2.tokens[0].x).toBe(96);
    expect(s2.tokens[0].y).toBe(160);

    const s3 = setInitiativeOrder(s2, [
      { id: 'i1', tokenId: 't1', name: 'Alden', initiative: 14 },
      { id: 'i2', name: 'Ghoul', initiative: 19 },
    ]);
    expect(s3.initiative.map((e) => e.id)).toEqual(['i2', 'i1']);
    expect(advanceTurn(advanceTurn(s3)).activeTurnIndex).toBe(0);
    const s4 = removeToken(s3, 't1');
    expect(s4.tokens).toHaveLength(0);
    expect(s4.initiative.map((e) => e.id)).toEqual(['i2']);

    const turnInit = setInitiativeOrder(base, [
      { id: 'a', name: 'A', initiative: 20 },
      { id: 'b', name: 'B', initiative: 10 },
    ]);
    const onB = advanceTurn(turnInit, 1);
    expect(onB.initiative[onB.activeTurnIndex]?.id).toBe('b');
    expect(advanceTurn(onB, 1.5).activeTurnIndex).toBe(onB.activeTurnIndex);
    const afterRemoveA = removeInitiativeEntry(onB, 'a');
    expect(afterRemoveA.initiative[afterRemoveA.activeTurnIndex]?.id).toBe('b');
    const afterInsertHigh = upsertInitiativeEntry(onB, { id: 'c', name: 'C', initiative: 30 });
    expect(afterInsertHigh.initiative[afterInsertHigh.activeTurnIndex]?.id).toBe('b');

    expect(validateVttScene({ ...base, tokens: [makeToken('dup'), makeToken('dup')] }).valid).toBe(false);
    expect(validateVttScene({ ...base, initiative: [{ id: 'd', name: 'A', initiative: 1 }, { id: 'd', name: 'B', initiative: 2 }] }).valid).toBe(false);
    expect(validateVttScene({ ...base, tokens: [makeToken('far', { x: 1e12 })] }).valid).toBe(false);

    expect(validateVttScene(createVttScene({ backgroundUrl: 'data:image/png;base64,iVBORw0KGgo=' })).valid).toBe(true);
    expect(validateVttScene({ ...base, backgroundUrl: 'javascript:alert(1)' }).valid).toBe(false);
    expect(validateVttScene({ ...base, backgroundUrl: 'http://example.com/a.png' }).valid).toBe(false);
    expect(validateVttScene({ ...base, backgroundUrl: 'data:image/svg+xml;base64,PHN2Zz4=' }).valid).toBe(false);
    expect(validateVttScene({ ...base, tokens: Array.from({ length: VTT_MAX_TOKENS + 1 }, (_, i) => makeToken(`t-${i}`)) }).valid).toBe(false);
    expect(validateVttScene({ ...base, initiative: Array.from({ length: VTT_MAX_INITIATIVE + 1 }, (_, i) => ({ id: `i-${i}`, name: 'N', initiative: i })) }).valid).toBe(false);
    expect(validateVttScene({ ...base, tokens: [makeToken('bad', { x: Number.NaN })] }).valid).toBe(false);

    const protoObj = JSON.parse('{"id":"s1","name":"X","gridSize":64,"gridColor":"#888","gridVisible":true,"unitsPerCell":5,"unitLabel":"ft","width":100,"height":100,"tokens":[],"initiative":[],"activeTurnIndex":0,"__proto__":{"polluted":true}}');
    expect(validateVttScene(protoObj).valid).toBe(false);
    expect(validateVttScene({ ...base, constructor: { polluted: true } } as unknown as VttScene).valid).toBe(false);
    expect(validateVttScene({ ...base, backgroundUrl: { toString() { throw new Error('hostile'); } } } as unknown).valid).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('degrades cleanly offline and validates online CRUD & Realtime payloads', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
    expect(getSupabaseClient()).toBeNull();
    const offline = createVttService(null);
    expect(await offline.listScenes('c1')).toEqual({ ok: false, offline: true, error: 'Online VTT sync is not configured.' });
    expect(await offline.updateTokenPosition('t1', 10, 20)).toEqual({ ok: false, offline: true, error: 'Online VTT sync is not configured.' });
    expect(offline.subscribeToCampaignVtt('c1', {})).toEqual({ ok: false, offline: true, error: 'Online VTT sync is not configured.' });

    const validScene = createVttScene({ id: 'sc-1', name: 'Arena' });
    const badRow = JSON.parse('{"id":"sc-bad","campaign_id":"c1","name":"Bad","is_active":false,"updated_at":"2026-12-04T12:00:00Z","config":{"gridSize":64,"gridColor":"#888","gridVisible":true,"unitsPerCell":5,"unitLabel":"ft","width":100,"height":100,"initiative":[],"activeTurnIndex":0},"__proto__":{"polluted":true}}');
    const goodSceneRow = { id: 'sc-1', campaign_id: 'c1', name: 'Arena', is_active: true, updated_at: '2026-12-04T12:00:00Z', config: { gridSize: 64, gridColor: '#888888', gridVisible: true, unitsPerCell: 5, unitLabel: 'ft', width: 2048, height: 2048, initiative: [], activeTurnIndex: 0 } };
    const goodTokenRow = { id: 'tok-1', scene_id: 'sc-1', campaign_id: 'c1', owner_user_id: null, name: 'Alden', x: 96, y: 160, is_hidden: false, updated_at: '2026-12-04T12:01:00Z', payload: { sizeCells: 1, color: '#cc3333', label: 'A' } };

    const badInitRow = { ...goodSceneRow, id: 'sc-bad-init', config: { ...goodSceneRow.config, initiative: 'bad' } };
    const { client, spies } = createMockVttSupabase({ scenes: [goodSceneRow, badRow, badInitRow], tokens: [goodTokenRow], upsertRow: goodTokenRow });
    const svc = createVttService(client);
    expect((await svc.upsertScene('c1', { ...validScene, backgroundUrl: 'javascript:alert(1)' })).ok).toBe(false);
    expect(spies.from).not.toHaveBeenCalled();
    expect((await svc.updateTokenPosition('tok-1', 1e12, 0)).ok).toBe(false);

    const listed = await svc.listScenes('c1');
    expect(listed.ok && listed.data.map((r) => r.id)).toEqual(['sc-1']);
    const moved = await svc.updateTokenPosition('tok-1', 96, 160);
    expect(moved.ok && moved.data.token.x).toBe(96);

    const onSceneChange = vi.fn(), onTokenDelete = vi.fn(), onRejected = vi.fn();
    const sub = svc.subscribeToCampaignVtt('c1', { onSceneChange, onTokenDelete, onRejected });
    expect(sub.ok).toBe(true);
    if (!sub.ok) return;
    spies.listeners.find((l) => l.table === 'vtt_scenes')!.cb({ eventType: 'UPDATE', new: goodSceneRow });
    spies.listeners.find((l) => l.table === 'vtt_scenes')!.cb({ eventType: 'INSERT', new: badRow });
    spies.listeners.find((l) => l.table === 'vtt_scenes')!.cb({ eventType: 'UNKNOWN', new: goodSceneRow });
    spies.listeners.find((l) => l.table === 'vtt_tokens')!.cb({ eventType: 'DELETE', old: { id: 'tok-1' } });
    expect(onSceneChange).toHaveBeenCalledTimes(1);
    expect(onRejected).toHaveBeenCalledWith('scene', 'unknown', ['Invalid or polluted scene row.']);
    expect(onTokenDelete).toHaveBeenCalledWith('tok-1');
    await sub.data.unsubscribe();
    expect(spies.removeChannel).toHaveBeenCalledWith(spies.channelMock);
  });
});
