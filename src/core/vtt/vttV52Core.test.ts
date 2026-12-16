import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { IDBFactory } from 'fake-indexeddb';
import fc from 'fast-check';
import { getFuzzOptions } from '../fuzzConfig.ts';
import { createTranslator } from '../i18n.ts';
import { measureGridDistance, measurePolylineDistance, snapRulerPoint } from './camera.ts';
import {
  getTokenConditionDef, getTokenConditionsForSystem, isValidTokenConditionId,
  VTT_MAX_TOKEN_CONDITIONS, VTT_TOKEN_CONDITIONS,
} from './tokenConditions.ts';
import type { VttDistanceMetric, VttPoint, VttSceneSystemId, VttToken, VttTokenConditionId } from './types.ts';
import {
  clearLocalVttScene, loadLocalVttScene, loadLocalVttWorkspace, makeVttUuid,
  saveLocalVttScene, saveLocalVttWorkspace, VTT_LOCAL_DB_NAME, VTT_LOCAL_DB_VERSION,
  VTT_LOCAL_DEFAULT_KEY, VTT_LOCAL_STORAGE_PREFIX, VTT_LOCAL_STORE_NAME, VTT_MAX_LOCAL_SCENES,
} from './vttLocalStore.ts';
import {
  addToken, createBlankVttScene, createVttScene, toggleTokenCondition, updateToken,
  updateVttScene, validateVttScene, validateVttToken,
} from './vttSceneModel.ts';
import { createVttService } from './vttService.ts';
import {
  getCyberpunkRangeBand, getVttSystemProfile, isValidVttDistanceMetric, isValidVttSceneSystemId,
  VTT_DISTANCE_METRICS, VTT_SCENE_SYSTEM_IDS,
} from './vttSystemRules.ts';

const FUZZ_OPTS = getFuzzOptions(20261206, 200);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VALID_IDS = VTT_TOKEN_CONDITIONS.map((c) => c.id);
const makeTok = (id = 't1', extra: Partial<VttToken> = {}): VttToken => ({
  id, name: 'Rook', x: 32, y: 32, sizeCells: 1, color: '#aa2222', label: 'R', isHidden: false, ...extra,
});
function makeStorageStub() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); }, clear: () => { store.clear(); },
  };
}

describe('VTT v5.2 Pure Core', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('exposes immutable 24-condition catalog (preserving legacy 10) and validates/toggles token conditions', () => {
    expect(VTT_TOKEN_CONDITIONS).toHaveLength(24);
    expect(Object.isFrozen(VTT_TOKEN_CONDITIONS)).toBe(true);
    expect(Object.isFrozen(VTT_TOKEN_CONDITIONS[0])).toBe(true);
    expect(Object.isFrozen(VTT_TOKEN_CONDITIONS[0].systems)).toBe(true);
    expect(new Set(VTT_TOKEN_CONDITIONS.map((c) => c.id)).size).toBe(24);
    expect(new Set(VTT_TOKEN_CONDITIONS.map((c) => c.glyph)).size).toBe(24);
    for (const lang of ['pt-BR', 'en', 'es'] as const) {
      const tr = createTranslator(lang);
      for (const c of VTT_TOKEN_CONDITIONS) {
        expect(tr(c.i18nKey).trim().length).toBeGreaterThan(0);
      }
    }
    expect(VTT_TOKEN_CONDITIONS.slice(0, 10).map((c) => [c.id, c.glyph])).toEqual([
      ['impaired', '!'], ['frenzy', '▲'], ['prone', '↓'], ['concentrating', '◎'], ['stunned', '★'],
      ['bleeding', '◆'], ['poisoned', '☠'], ['invisible', '◌'], ['marked', '⌖'], ['grappled', '⚓'],
    ]);
    expect(getTokenConditionDef('frenzy')).toMatchObject({ id: 'frenzy', tone: 'danger', i18nKey: 'vtt.cond.frenzy' });
    expect(getTokenConditionDef('torpor')).toMatchObject({ id: 'torpor', tone: 'danger', systems: ['wod'] });
    expect(() => getTokenConditionDef('bogus' as VttTokenConditionId)).toThrow();
    expect(isValidTokenConditionId('impaired')).toBe(true);
    expect(isValidTokenConditionId('mortally_wounded')).toBe(true);
    expect(isValidTokenConditionId('__proto__')).toBe(false);
    expect(validateVttToken(makeTok('legacy')).valid).toBe(true);
    expect(validateVttToken(makeTok('new-conds', { conditions: ['torpor', 'paralyzed', 'mortally_wounded', 'in_cover'] })).valid).toBe(true);

    let scene = addToken(createBlankVttScene('  Dockside  '), makeTok('t1'));
    expect(scene.id).toMatch(UUID_RE);
    expect(scene.name).toBe('Dockside');
    for (const id of VALID_IDS.slice(0, 8)) scene = toggleTokenCondition(scene, 't1', id);
    expect(scene.tokens[0].conditions).toHaveLength(VTT_MAX_TOKEN_CONDITIONS);
    const capped = toggleTokenCondition(scene, 't1', VALID_IDS[8]);
    expect(capped.tokens[0].conditions).toEqual(scene.tokens[0].conditions);
    const removed = toggleTokenCondition(scene, 't1', VALID_IDS[0]);
    expect(removed.tokens[0].conditions).toHaveLength(7);
    expect(toggleTokenCondition(scene, 'missing', 'prone')).toBe(scene);
    expect(toggleTokenCondition(scene, 't1', 'bad' as VttTokenConditionId)).toBe(scene);
    expect(updateToken(scene, 't1', { conditions: null as unknown as VttTokenConditionId[] })).toBe(scene);
    expect(updateToken(scene, 't1', { conditions: 'prone' as unknown as VttTokenConditionId[] })).toBe(scene);
  });

  it('fuzz: validateVttToken handles arbitrary/hostile conditions cleanly', () => {
    fc.assert(fc.property(fc.array(fc.jsonValue(), { maxLength: 14 }), (conds) => {
      const res = validateVttToken(makeTok('t1', { conditions: conds as VttTokenConditionId[] }));
      const allValid = conds.every((c) => isValidTokenConditionId(c));
      const unique = new Set(conds.filter((c): c is VttTokenConditionId => typeof c === 'string')).size === conds.length;
      expect(res.valid).toBe(conds.length <= VTT_MAX_TOKEN_CONDITIONS && allValid && unique);
    }), FUZZ_OPTS);
    expect(validateVttToken(JSON.parse('{"id":"t","name":"A","x":0,"y":0,"sizeCells":1,"color":"#fff","label":"A","isHidden":false,"conditions":["prone"],"__proto__":{"x":1}}')).valid).toBe(false);
    expect(validateVttToken(makeTok('t', { conditions: 'prone' as unknown as VttTokenConditionId[] })).valid).toBe(false);
  });

  it('snaps ruler points across modes and fuzzes polyline distance invariants', () => {
    expect(snapRulerPoint(-0, 17, 64, 'free')).toEqual({ x: 0, y: 17 });
    expect(Object.is(snapRulerPoint(-0, 0, 64, 'free').x, 0)).toBe(true);
    expect(snapRulerPoint(10, 70, 64, 'center')).toEqual({ x: 32, y: 96 });
    expect(snapRulerPoint(-10, -70, 64, 'center')).toEqual({ x: -32, y: -96 });
    expect(snapRulerPoint(50, 70, 64, 'corner')).toEqual({ x: 64, y: 64 });
    expect(snapRulerPoint(Number.NaN, Number.POSITIVE_INFINITY, 64, 'free')).toEqual({ x: 0, y: 0 });
    expect(measurePolylineDistance([], 64, 5)).toEqual({ totalCells: 0, totalUnits: 0, segments: [] });
    expect(measurePolylineDistance([{ x: 0, y: 0 }], 64, 5)).toEqual({ totalCells: 0, totalUnits: 0, segments: [] });

    const exact = measurePolylineDistance([{ x: 0, y: 0 }, { x: 192, y: 256 }, { x: 192, y: 320 }], 64, 5);
    expect(exact.segments).toHaveLength(2);
    expect(exact.totalCells).toBeCloseTo(6, 8);
    expect(exact.totalUnits).toBeCloseTo(30, 8);

    const ptArb = fc.record({
      x: fc.double({ min: -1e6, max: 1e6, noNaN: true, noDefaultInfinity: true }),
      y: fc.double({ min: -1e6, max: 1e6, noNaN: true, noDefaultInfinity: true }),
    });
    fc.assert(fc.property(ptArb, ptArb, ptArb, fc.double({ min: 10, max: 250, noNaN: true }), fc.double({ min: 0.5, max: 50, noNaN: true }), (a, b, c, gs, upc) => {
      const mABC = measurePolylineDistance([a, b, c], gs, upc);
      const mAC = measurePolylineDistance([a, c], gs, upc);
      expect(Number.isFinite(mABC.totalUnits) && mABC.totalUnits >= 0).toBe(true);
      expect(mABC.segments).toHaveLength(2);
      expect(mABC.totalCells).toBeGreaterThanOrEqual(mAC.totalCells - 1e-6);
      expect(mABC.totalUnits).toBeGreaterThanOrEqual(mAC.totalUnits - 1e-6);
    }), FUZZ_OPTS);
    const hostile: VttPoint[] = [{ x: Number.NaN, y: Number.POSITIVE_INFINITY }, { x: Number.NEGATIVE_INFINITY, y: 0 }];
    expect(Number.isFinite(measurePolylineDistance(hostile, 64, 5).totalUnits)).toBe(true);
  });

  it('migrates legacy single-scene local storage to workspace and enforces <= 20 scenes', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const ls = makeStorageStub();
    vi.stubGlobal('localStorage', ls);
    await clearLocalVttScene();

    // Legacy single-scene migration via raw IDB record
    const legacy = createVttScene({ id: makeVttUuid(), name: 'Legacy IDB' });
    expect(legacy.id).toMatch(UUID_RE);
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open(VTT_LOCAL_DB_NAME, VTT_LOCAL_DB_VERSION);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(VTT_LOCAL_STORE_NAME)) req.result.createObjectStore(VTT_LOCAL_STORE_NAME); };
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const tx = req.result.transaction(VTT_LOCAL_STORE_NAME, 'readwrite');
        tx.objectStore(VTT_LOCAL_STORE_NAME).put(legacy, VTT_LOCAL_DEFAULT_KEY);
        tx.oncomplete = () => { req.result.close(); resolve(); };
      };
    });
    const migrated = await loadLocalVttWorkspace();
    expect(migrated?.activeSceneId).toBe(legacy.id);
    expect(migrated?.scenes.map((s) => s.name)).toEqual(['Legacy IDB']);

    // Enforce <= 20 scenes cap & reject invalid scenes
    const many = Array.from({ length: 24 }, (_, i) => createBlankVttScene(`Scene ${i}`));
    expect(await saveLocalVttWorkspace({ activeSceneId: many[22].id, scenes: many })).toBe(true);
    const capped = await loadLocalVttWorkspace();
    expect(capped?.scenes).toHaveLength(VTT_MAX_LOCAL_SCENES);
    expect(capped?.activeSceneId).toBe(many[0].id);
    expect(await saveLocalVttWorkspace({ activeSceneId: 'x', scenes: [{ ...many[0], width: -5 }] })).toBe(false);
    expect(await saveLocalVttWorkspace(JSON.parse('{"activeSceneId":"a","scenes":[],"__proto__":{"p":1}}'))).toBe(false);

    // Legacy single-scene migration via localStorage fallback
    vi.stubGlobal('indexedDB', undefined);
    const lsScene = createBlankVttScene('Legacy LS');
    ls.setItem(`${VTT_LOCAL_STORAGE_PREFIX}solo-active`, JSON.stringify(lsScene));
    expect(await loadLocalVttScene()).toMatchObject({ id: lsScene.id, name: 'Legacy LS' });
    const wsFromLs = await loadLocalVttWorkspace();
    expect(wsFromLs?.scenes).toHaveLength(1);
    const second = createBlankVttScene('Second LS');
    expect(await saveLocalVttScene(second)).toBe(true);
    expect((await loadLocalVttWorkspace())?.scenes).toHaveLength(2);
  });

  it('handles offline degradation, multi-scene CRUD, RPC activation, and token conditions in vttService', async () => {
    const offline = createVttService(null);
    expect(await offline.listCampaignScenes('c1')).toMatchObject({ ok: false, offline: true });
    expect(await offline.createCampaignScene('c1', 'Crypt')).toMatchObject({ ok: false, offline: true });
    expect(await offline.renameCampaignScene('c1', 's1', 'Vault')).toMatchObject({ ok: false, offline: true });
    expect(await offline.deleteCampaignScene('c1', 's1')).toMatchObject({ ok: false, offline: true });
    expect(await offline.activateCampaignScene('c1', 's1')).toMatchObject({ ok: false, offline: true });

    const s1 = createBlankVttScene('Haven');
    const row = {
      id: s1.id, campaign_id: 'c1', name: 'Haven', is_active: false, updated_at: '2026-12-06T12:00:00Z',
      config: { gridSize: 64, gridColor: '#888888', gridVisible: true, unitsPerCell: 5, unitLabel: 'ft', width: 2048, height: 2048, initiative: [], activeTurnIndex: 0 },
    };
    const tokRow = {
      id: 't1', scene_id: s1.id, campaign_id: 'c1', owner_user_id: null, name: 'Rook', x: 32, y: 32, is_hidden: false, updated_at: '2026-12-06T12:00:00Z',
      payload: { sizeCells: 1, color: '#aa2222', label: 'R', conditions: ['frenzy', 'bleeding'] },
    };
    const rpc = vi.fn(async () => ({ data: null, error: null }));
    const makeBuilder = (singleData: unknown) => {
      const b = {
        select: vi.fn(() => b), insert: vi.fn(() => b), update: vi.fn(() => b),
        upsert: vi.fn(() => b), delete: vi.fn(() => b), eq: vi.fn(() => b),
        order: vi.fn(async () => ({ data: [row, { ...row, id: 'bad', name: '   ' }], error: null })),
        single: vi.fn(async () => ({ data: singleData, error: null })),
      };
      return b;
    };
    const sceneBuilder = makeBuilder(row);
    const tokenBuilder = makeBuilder(tokRow);
    const from = vi.fn((table: string) => (table === 'vtt_tokens' ? tokenBuilder : sceneBuilder));
    const svc = createVttService({ from, rpc } as unknown as SupabaseClient);

    const listed = await svc.listCampaignScenes('c1');
    expect(listed.ok && listed.data).toEqual([{ id: s1.id, campaignId: 'c1', name: 'Haven', isActive: false, updatedAt: '2026-12-06T12:00:00Z' }]);
    const created = await svc.createCampaignScene('c1', 'Haven', true);
    expect(created.ok && created.data.isActive).toBe(true);
    expect(rpc).toHaveBeenCalledWith('activate_vtt_scene', { p_campaign_id: 'c1', p_scene_id: expect.stringMatching(UUID_RE) });
    expect((await svc.renameCampaignScene('c1', s1.id, 'New Haven')).ok).toBe(true);
    expect((await svc.deleteCampaignScene('c1', s1.id)).ok).toBe(true);
    expect((await svc.activateCampaignScene('c1', s1.id)).ok).toBe(true);
    const upsertedTok = await svc.upsertToken('c1', s1.id, makeTok('t1', { conditions: ['frenzy', 'bleeding'] }));
    expect(upsertedTok.ok && upsertedTok.data.token.conditions).toEqual(['frenzy', 'bleeding']);

    rpc.mockResolvedValueOnce({ data: null, error: { message: 'Only the campaign GM can activate scenes' } as never });
    expect(await svc.activateCampaignScene('c1', s1.id)).toEqual({ ok: false, error: 'Only the campaign GM can activate scenes' });
  });

  it('resolves VTT system profiles and Cyberpunk RED DV range bands', () => {
    expect(getVttSystemProfile('dnd5e')).toEqual({
      defaultUnitsPerCell: 5, defaultUnitLabel: 'ft', defaultMetric: 'chebyshev',
      conditionScope: 'dnd5e', initiativeMode: 'numeric',
    });
    expect(getVttSystemProfile('cyberpunk')).toEqual({
      defaultUnitsPerCell: 2, defaultUnitLabel: 'm', defaultMetric: 'euclidean',
      conditionScope: 'cyberpunk', initiativeMode: 'numeric',
    });
    expect(getVttSystemProfile('wod', 'storyteller-v20').initiativeMode).toBe('numeric');
    expect(getVttSystemProfile('wod-v20')).toMatchObject({ defaultUnitsPerCell: 2, defaultUnitLabel: 'm', defaultMetric: 'euclidean', conditionScope: 'wod', initiativeMode: 'numeric' });
    expect(getVttSystemProfile('wod', 'vampire-v5')).toMatchObject({ conditionScope: 'wod', initiativeMode: 'narrative' });
    expect(getVttSystemProfile('wod', 'vampire_v5').initiativeMode).toBe('narrative');
    expect(getVttSystemProfile('wod-v5').initiativeMode).toBe('narrative');
    expect(getVttSystemProfile(undefined, 'vampire-v5').initiativeMode).toBe('narrative');
    expect(getVttSystemProfile(undefined, 'storyteller-v20')).toMatchObject({ conditionScope: 'wod', initiativeMode: 'numeric' });
    expect(getVttSystemProfile('unknown')).toEqual({
      defaultUnitsPerCell: 5, defaultUnitLabel: 'ft', defaultMetric: 'euclidean',
      conditionScope: 'all', initiativeMode: 'numeric',
    });

    const bandCases: Array<[number, string]> = [
      [-1, '0-6m'], [0, '0-6m'], [6, '0-6m'], [6.1, '7-12m'], [7, '7-12m'], [12, '7-12m'],
      [12.1, '13-25m'], [13, '13-25m'], [25, '13-25m'], [25.1, '26-50m'], [26, '26-50m'], [50, '26-50m'],
      [50.1, '51-100m'], [51, '51-100m'], [100, '51-100m'], [100.1, '101m+'], [101, '101m+'],
      [Number.POSITIVE_INFINITY, '101m+'], [Number.NaN, '0-6m'],
    ];
    for (const [meters, band] of bandCases) expect(getCyberpunkRangeBand(meters)).toBe(band);
  });

  it('measures chebyshev and alternating-5-10-5 distances with diagonal parity across polylines', () => {
    expect(measureGridDistance(0, 0, 128, 128, 64, 5, 'chebyshev')).toMatchObject({ cells: 2, units: 10, chebyshevCells: 2 });
    expect(measureGridDistance(0, 0, 64, 64, 64, 5, 'alternating-5-10-5')).toMatchObject({ cells: 1, units: 5 });
    expect(measureGridDistance(0, 0, 128, 128, 64, 5, 'alternating-5-10-5')).toMatchObject({ cells: 3, units: 15 });
    expect(measureGridDistance(0, 0, 192, 192, 64, 5, 'alternating-5-10-5')).toMatchObject({ cells: 4, units: 20 });

    const twoDiags = measurePolylineDistance(
      [{ x: 0, y: 0 }, { x: 64, y: 64 }, { x: 128, y: 128 }],
      64, 5, 'alternating-5-10-5',
    );
    expect(twoDiags.segments).toEqual([{ cells: 1, units: 5 }, { cells: 2, units: 10 }]);
    expect(twoDiags.totalCells).toBe(3);
    expect(twoDiags.totalUnits).toBe(15);

    const mixedPath = measurePolylineDistance(
      [{ x: 0, y: 0 }, { x: 64, y: 64 }, { x: 128, y: 64 }, { x: 192, y: 128 }, { x: 256, y: 192 }],
      64, 5, 'alternating-5-10-5',
    );
    expect(mixedPath.segments).toEqual([
      { cells: 1, units: 5 }, { cells: 1, units: 5 }, { cells: 2, units: 10 }, { cells: 1, units: 5 },
    ]);
    expect(mixedPath.totalCells).toBe(5);
    expect(mixedPath.totalUnits).toBe(25);

    const ptArb = fc.record({
      x: fc.double({ min: -1e5, max: 1e5, noNaN: true, noDefaultInfinity: true }),
      y: fc.double({ min: -1e5, max: 1e5, noNaN: true, noDefaultInfinity: true }),
    });
    fc.assert(fc.property(
      ptArb, ptArb, ptArb,
      fc.double({ min: 20, max: 200, noNaN: true, noDefaultInfinity: true }),
      fc.double({ min: 1, max: 50, noNaN: true, noDefaultInfinity: true }),
      fc.constantFrom<VttDistanceMetric>(...VTT_DISTANCE_METRICS),
      (a, b, c, gs, upc, metric) => {
        const res = measurePolylineDistance([a, b, c], gs, upc, metric);
        expect(Number.isFinite(res.totalCells) && res.totalCells >= 0).toBe(true);
        expect(Number.isFinite(res.totalUnits) && res.totalUnits >= 0).toBe(true);
        if (metric === 'alternating-5-10-5') {
          const cheb = measurePolylineDistance([a, b, c], gs, upc, 'chebyshev');
          expect(res.totalCells).toBeGreaterThanOrEqual(cheb.totalCells - 1e-9);
        }
      },
    ), FUZZ_OPTS);
  });

  it('preserves distanceMetric backwards-compatibly in scene validation, updates, and vttService persistence', async () => {
    const legacy = createVttScene({ id: 'legacy-sc', name: 'Legacy' });
    expect(legacy.distanceMetric).toBeUndefined();
    expect(validateVttScene(legacy).valid).toBe(true);

    const dndScene = createVttScene({ id: 'dnd-sc', name: 'Dungeon', distanceMetric: 'alternating-5-10-5' });
    expect(dndScene.distanceMetric).toBe('alternating-5-10-5');
    expect(validateVttScene(dndScene).valid).toBe(true);
    expect(updateVttScene(dndScene, { distanceMetric: 'chebyshev' }).distanceMetric).toBe('chebyshev');
    expect(updateVttScene(dndScene, { name: 'Vault' }).distanceMetric).toBe('alternating-5-10-5');
    expect(updateVttScene(dndScene, { distanceMetric: 'bogus' as unknown as VttDistanceMetric }).distanceMetric).toBe('alternating-5-10-5');

    expect(isValidVttDistanceMetric('chebyshev')).toBe(true);
    expect(isValidVttDistanceMetric('manhattan')).toBe(false);
    expect(isValidVttDistanceMetric(123)).toBe(false);
    expect(validateVttScene({ ...legacy, distanceMetric: 'manhattan' as unknown as VttDistanceMetric }).valid).toBe(false);
    expect(validateVttScene({ ...legacy, distanceMetric: 123 as unknown as VttDistanceMetric }).valid).toBe(false);
    expect(validateVttScene({ ...legacy, distanceMetric: null as unknown as VttDistanceMetric }).valid).toBe(false);
    expect(validateVttScene({ ...legacy, distanceMetric: {} as unknown as VttDistanceMetric }).valid).toBe(false);

    const storedRow = {
      id: 'dnd-sc', campaign_id: 'c1', name: 'Dungeon', is_active: true, updated_at: '2026-12-07T10:00:00Z',
      config: {
        gridSize: 64, gridColor: '#888888', gridVisible: true, unitsPerCell: 5, unitLabel: 'ft',
        distanceMetric: 'alternating-5-10-5', width: 2048, height: 2048, initiative: [], activeTurnIndex: 0,
      },
    };
    const upsertCalls: Array<Record<string, unknown>> = [];
    const builder = {
      select: vi.fn(() => builder),
      upsert: vi.fn((payload: Record<string, unknown>) => { upsertCalls.push(payload); return builder; }),
      eq: vi.fn(() => builder),
      order: vi.fn(async () => ({ data: [{ ...storedRow, config: { ...storedRow.config, distanceMetric: 'bogus' } }, storedRow], error: null })),
      single: vi.fn(async () => ({ data: storedRow, error: null })),
    };
    const svc = createVttService({ from: vi.fn(() => builder) } as unknown as SupabaseClient);

    const upserted = await svc.upsertScene('c1', dndScene, true);
    expect(upserted.ok && upserted.data.scene.distanceMetric).toBe('alternating-5-10-5');
    expect((upsertCalls[0]?.config as Record<string, unknown>)?.distanceMetric).toBe('alternating-5-10-5');

    const listed = await svc.listScenes('c1');
    expect(listed.ok && listed.data).toHaveLength(1);
    expect(listed.ok && listed.data[0].scene.distanceMetric).toBe('alternating-5-10-5');

    const tokScene = toggleTokenCondition(addToken(dndScene, makeTok('t1')), 't1', 'torpor');
    expect(tokScene.tokens[0].conditions).toEqual(['torpor']);
  });

  it('filters token conditions by system scope cleanly', () => {
    const dndIds = getTokenConditionsForSystem('dnd5e').map((c) => c.id);
    for (const srd of [
      'blinded', 'charmed', 'deafened', 'frightened', 'grappled', 'incapacitated', 'invisible',
      'paralyzed', 'petrified', 'poisoned', 'prone', 'restrained', 'stunned', 'unconscious',
    ] as const) expect(dndIds).toContain(srd);
    expect(dndIds).not.toContain('frenzy');
    expect(dndIds).not.toContain('torpor');
    expect(dndIds).not.toContain('seriously_wounded');
    expect(dndIds).not.toContain('in_cover');

    const redIds = getTokenConditionsForSystem('cyberpunk').map((c) => c.id);
    for (const red of ['bleeding', 'seriously_wounded', 'mortally_wounded', 'in_cover', 'suppressed'] as const) {
      expect(redIds).toContain(red);
    }
    expect(redIds).not.toContain('frenzy');
    expect(redIds).not.toContain('torpor');
    expect(redIds).not.toContain('paralyzed');
    expect(redIds).not.toContain('concentrating');

    const wodIds = getTokenConditionsForSystem('wod').map((c) => c.id);
    for (const wod of ['impaired', 'frenzy', 'torpor', 'bleeding', 'invisible'] as const) expect(wodIds).toContain(wod);
    expect(wodIds).not.toContain('paralyzed');
    expect(wodIds).not.toContain('concentrating');
    expect(wodIds).not.toContain('seriously_wounded');
    expect(wodIds).not.toContain('in_cover');

    expect(getTokenConditionsForSystem('all')).toHaveLength(24);
  });

  it('validates and persists optional scene.systemId and token ac/sp defensively', async () => {
    expect(VTT_SCENE_SYSTEM_IDS).toEqual(['wod-v20', 'wod-v5', 'dnd5e', 'cyberpunk', 'generic']);
    expect(isValidVttSceneSystemId('cyberpunk')).toBe(true);
    expect(isValidVttSceneSystemId('shadowrun')).toBe(false);
    expect(isValidVttSceneSystemId(42)).toBe(false);

    const sc = createVttScene({ id: 'sys-1', name: 'Night City', systemId: 'cyberpunk', unitLabel: 'm', unitsPerCell: 2 });
    expect(sc.systemId).toBe('cyberpunk');
    expect(validateVttScene(sc).valid).toBe(true);
    expect(updateVttScene(sc, { systemId: 'dnd5e' }).systemId).toBe('dnd5e');
    expect(updateVttScene(sc, { systemId: 'bogus' as unknown as VttSceneSystemId }).systemId).toBe('cyberpunk');
    expect(validateVttScene({ ...sc, systemId: 'bogus' as unknown as VttSceneSystemId }).valid).toBe(false);

    expect(validateVttToken(makeTok('t-ac', { ac: 18 })).valid).toBe(true);
    expect(validateVttToken(makeTok('t-sp', { sp: 11 })).valid).toBe(true);
    expect(validateVttToken(makeTok('t-bad-ac', { ac: -1 })).valid).toBe(false);
    expect(validateVttToken(makeTok('t-bad-sp', { sp: Number.NaN })).valid).toBe(false);

    const row = {
      id: 'sys-1', campaign_id: 'c1', name: 'Night City', is_active: true, updated_at: '2026-12-07T10:00:00Z',
      config: {
        gridSize: 64, gridColor: '#888888', gridVisible: true, unitsPerCell: 2, unitLabel: 'm',
        systemId: 'cyberpunk', distanceMetric: 'euclidean', width: 2048, height: 2048, initiative: [], activeTurnIndex: 0,
      },
    };
    const tokRow = {
      id: 't-sp', scene_id: 'sys-1', campaign_id: 'c1', owner_user_id: null, name: 'V',
      x: 32, y: 32, is_hidden: false, updated_at: '2026-12-07T10:00:00Z',
      payload: { sizeCells: 1, color: '#111111', label: 'V', sp: 11 },
    };
    const from = vi.fn((table: string) => {
      const b = {
        select: vi.fn(() => b), upsert: vi.fn(() => b), eq: vi.fn(() => b),
        order: vi.fn(async () => ({ data: table === 'vtt_scenes' ? [row] : [tokRow], error: null })),
        single: vi.fn(async () => ({ data: table === 'vtt_scenes' ? row : tokRow, error: null })),
      };
      return b;
    });
    const svc = createVttService({ from } as unknown as SupabaseClient);
    const upScene = await svc.upsertScene('c1', sc, true);
    expect(upScene.ok && upScene.data.scene.systemId).toBe('cyberpunk');
    const upTok = await svc.upsertToken('c1', 'sys-1', makeTok('t-sp', { sp: 11 }));
    expect(upTok.ok && upTok.data.token.sp).toBe(11);
  });
});
