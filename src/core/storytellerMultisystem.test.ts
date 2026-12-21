import fc from 'fast-check';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { getFuzzOptions } from './fuzzConfig';
import { isValidDamageFormula } from './storytellerNpcRolls';
import {
  applyNpcSimpleHpDelta, createNpcFromTemplate, getNpcArchetypesBySystem, npcToVttToken,
  resolveNpcQuickRoll, STORYTELLER_NPC_TEMPLATES, validateStorytellerNpc, type StorytellerNpc,
} from './storytellerNpcs';
import { createStorytellerNpcStore, STORYTELLER_NPC_LS_KEY } from './storytellerNpcStore';
import { validateVttToken } from './vtt/vttSceneModel';

const FUZZ_OPTS = getFuzzOptions(20261216, 150);
const DANGEROUS_KEYS = ['__proto__', 'constructor', 'prototype'] as const;
const rngSeq = (rolls: number[]) => {
  let i = 0;
  return () => ((rolls[Math.min(i++, rolls.length - 1)] ?? 1) - 0.5) / 10;
};
class MemoryStorage implements Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  private readonly map = new Map<string, string>();
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, v); }
  removeItem(k: string) { this.map.delete(k); }
}

describe('Storyteller Multisystem NPCs', () => {
  it('preserves legacy WoD NPCs without systemStats across validation, IDB/localStorage, and VTT bridge', async () => {
    const legacy: StorytellerNpc = {
      id: 'npc_legacy_wod', name: 'Prince Helena', archetype: 'vampire_neonate', systemId: 'wod',
      physicalPool: 7, socialPool: 8, mentalPool: 6, healthMax: 7, healthSuperficial: 2,
      healthAggravated: 1, willpowerMax: 7, willpowerSuperficial: 1, difficulty: 4,
      powers: ['Presence 3', 'Dominate 2'], notes: 'Legacy Elysium keeper', updatedAt: '2026-12-01T10:00:00.000Z',
    };
    expect('systemStats' in legacy).toBe(false);
    expect(validateStorytellerNpc(legacy)).toEqual({ valid: true, errors: [] });

    const idb = createStorytellerNpcStore({ idbFactory: new IDBFactory(), storage: null });
    expect(await idb.save(legacy)).toBe(true);
    const idbLoaded = (await idb.list())[0];
    expect(idbLoaded).toEqual(legacy);
    expect('systemStats' in (idbLoaded ?? {})).toBe(false);

    const mem = new MemoryStorage();
    mem.setItem(STORYTELLER_NPC_LS_KEY, JSON.stringify([legacy]));
    const lsLoaded = (await createStorytellerNpcStore({ idbFactory: null, storage: mem }).list())[0];
    expect(lsLoaded).toEqual(legacy);
    expect('systemStats' in (lsLoaded ?? {})).toBe(false);

    const tok = npcToVttToken(legacy, { x: 40, y: 80 });
    expect(tok).toMatchObject({ isHidden: true, hpMax: 7, hpCurrent: 4 });
    expect('ac' in tok || 'sp' in tok).toBe(false);
    expect(validateVttToken(tok).valid).toBe(true);
  });

  it('enforces unique archetypes, exact system filtering, and isolated VTT AC/SP bridging', () => {
    expect(new Set(STORYTELLER_NPC_TEMPLATES.map((t) => t.archetype)).size).toBe(12);
    expect(new Set(STORYTELLER_NPC_TEMPLATES.map((t) => t.labelKey)).size).toBe(12);
    expect(getNpcArchetypesBySystem('dnd5e').map((t) => t.archetype)).toEqual(['dnd_guard', 'dnd_skeleton', 'dnd_acolyte']);
    expect(getNpcArchetypesBySystem('  DND5E ').map((t) => t.archetype)).toEqual(['dnd_guard', 'dnd_skeleton', 'dnd_acolyte']);
    expect(getNpcArchetypesBySystem('cyberpunk').map((t) => t.archetype)).toEqual(['cp_boosterganger', 'cp_corp_sec', 'cp_netrunner']);
    expect(getNpcArchetypesBySystem('wod-v20').map((t) => t.archetype)).toEqual(['v20_bruiser', 'v20_neonate']);
    const wodIds = ['mortal_security', 'ghoul_retainer', 'vampire_neonate', 'inquisition_hunter'];
    expect(getNpcArchetypesBySystem('wod-v5').map((t) => t.archetype)).toEqual(wodIds);
    expect(getNpcArchetypesBySystem('wod').map((t) => t.archetype)).toEqual(wodIds);
    expect(getNpcArchetypesBySystem('generic')).toHaveLength(12);
    expect(getNpcArchetypesBySystem()).toHaveLength(12);

    for (const tpl of STORYTELLER_NPC_TEMPLATES) {
      const npc = createNpcFromTemplate(tpl.archetype);
      expect(validateStorytellerNpc(npc)).toEqual({ valid: true, errors: [] });
      const tok = npcToVttToken(npc, { x: 0, y: 0 });
      expect(tok.isHidden).toBe(true);
      expect(validateVttToken(tok).valid).toBe(true);
      if (tpl.systemId === 'dnd5e') { expect(tok.ac).toBe(tpl.systemStats?.dnd5e?.ac); expect('sp' in tok).toBe(false); }
      else if (tpl.systemId === 'cyberpunk') { expect(tok.sp).toBe(tpl.systemStats?.cyberpunk?.sp); expect('ac' in tok).toBe(false); }
      else expect('ac' in tok || 'sp' in tok).toBe(false);
    }

    const dndCross = { ...createNpcFromTemplate('dnd_guard'), systemStats: { dnd5e: { ac: 16 }, cyberpunk: { sp: 11 } } };
    const cpCross = { ...createNpcFromTemplate('cp_corp_sec'), systemStats: { dnd5e: { ac: 16 }, cyberpunk: { sp: 11 } } };
    expect(npcToVttToken(dndCross, { x: 0, y: 0 }).ac).toBe(16);
    expect('sp' in npcToVttToken(dndCross, { x: 0, y: 0 })).toBe(false);
    expect(npcToVttToken(cpCross, { x: 0, y: 0 }).sp).toBe(11);
    expect('ac' in npcToVttToken(cpCross, { x: 0, y: 0 })).toBe(false);
  });

  it('resolves dnd5e, cyberpunk, wod-v20, and wod-v5 quick rolls and clamps HP deltas', () => {
    const guard = createNpcFromTemplate('dnd_guard');
    expect(resolveNpcQuickRoll(guard, 'attack', () => 0.99)).toMatchObject({ ok: true, formula: '1d20 + 3', rolls: [20], total: 23, isCritical: true, isFumble: false, isPoolRoll: false });
    expect(resolveNpcQuickRoll(guard, 'attack', () => 0)).toMatchObject({ ok: true, rolls: [1], total: 4, isCritical: false, isFumble: true, isPoolRoll: false });
    expect(resolveNpcQuickRoll(guard, 'initiative', () => 0.5)).toMatchObject({ ok: true, formula: '1d20 + 1', rolls: [11], total: 12, isPoolRoll: false });
    const negDnd = createNpcFromTemplate('dnd_guard', { systemStats: { dnd5e: { ac: 12, attackBonus: -2, damageFormula: '1d4-5' } } });
    expect(resolveNpcQuickRoll(negDnd, 'attack', () => 0.5)).toMatchObject({ formula: '1d20 - 2', rolls: [11], total: 9 });
    expect(resolveNpcQuickRoll(negDnd, 'damage', () => 0).total).toBe(0);
    expect(resolveNpcQuickRoll({ ...guard, systemStats: { dnd5e: { ac: 16, damageFormula: 'bad' } } }, 'damage', () => 0.5)).toMatchObject({ ok: true, rolls: [3], total: 3 });

    const corp = createNpcFromTemplate('cp_corp_sec');
    expect(resolveNpcQuickRoll(corp, 'attack', () => 0.99)).toMatchObject({ ok: true, formula: '1d10 + 12', rolls: [10, 10], total: 32, isCritical: true, isFumble: false, isPoolRoll: false });
    expect(resolveNpcQuickRoll(corp, 'attack', () => 0)).toMatchObject({ ok: true, rolls: [1, 1], total: 12, isCritical: false, isFumble: true, isPoolRoll: false });
    expect(resolveNpcQuickRoll(corp, 'attack', () => 0.5)).toMatchObject({ ok: true, rolls: [6], total: 18, isCritical: false, isFumble: false, isPoolRoll: false });
    expect(resolveNpcQuickRoll(corp, 'initiative', () => 0.99)).toMatchObject({ rolls: [10], total: 16, isCritical: false });
    expect(resolveNpcQuickRoll(corp, 'initiative', () => 0)).toMatchObject({ rolls: [1], total: 7, isFumble: false });
    expect(resolveNpcQuickRoll(corp, 'damage', () => 0.5)).toMatchObject({ ok: true, rolls: [4, 4, 4], total: 12 });
    expect(resolveNpcQuickRoll(corp, 'attack', rngSeq([10, 4]))).toMatchObject({ ok: true, rolls: [10, 4], total: 26, isCritical: true, isFumble: false });
    expect(resolveNpcQuickRoll(corp, 'attack', rngSeq([1, 5]))).toMatchObject({ ok: true, rolls: [1, 5], total: 8, isCritical: false, isFumble: true });
    const hugeDmg = resolveNpcQuickRoll({ ...guard, systemStats: { dnd5e: { ac: 16, damageFormula: '100d1000' } } }, 'damage', () => 0.99);
    expect(hugeDmg.ok).toBe(true);
    expect(hugeDmg.formula.length).toBeLessThanOrEqual(256);
    expect(hugeDmg.breakdown.length).toBeLessThanOrEqual(512);

    const v20 = createNpcFromTemplate('v20_bruiser');
    expect(resolveNpcQuickRoll(v20, 'physical', () => 0)).toMatchObject({ ok: true, isPoolRoll: true, total: 0, isFumble: true, outcome: 'botch', rulePreset: 'storyteller-v20' });
    const v20Res = resolveNpcQuickRoll(v20, 'physical', rngSeq([8, 7, 1, 2, 2, 2, 2]));
    expect(v20Res).toMatchObject({ ok: true, isPoolRoll: true, total: 1, outcome: 'success', rulePreset: 'storyteller-v20' });
    expect(v20Res.rolls).toHaveLength(7);

    const v5 = createNpcFromTemplate('vampire_neonate', { systemId: 'wod-v5', physicalPool: 4, difficulty: 3 });
    const v5Res = resolveNpcQuickRoll(v5, 'physical', rngSeq([10, 10, 6, 1]));
    expect(v5Res).toMatchObject({ ok: true, isPoolRoll: true, total: 5, isCritical: true, critPairsCount: 1, rulePreset: 'vampire-v5' });
    expect(v5Res.rolls).toHaveLength(4);

    fc.assert(
      fc.property(
        fc.constantFrom<'dnd5e' | 'cyberpunk' | 'generic'>('dnd5e', 'cyberpunk', 'generic'),
        fc.integer({ min: 1, max: 120 }),
        fc.integer({ min: 0, max: 120 }),
        fc.oneof(fc.integer({ min: -2000, max: 2000 }), fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY)),
        (sys, healthMax, rawDmg, delta) => {
          const initDmg = Math.min(rawDmg, healthMax);
          const npc = createNpcFromTemplate('mortal_security', { systemId: sys, healthMax, healthSuperficial: initDmg });
          const next = applyNpcSimpleHpDelta(npc, delta);
          const curHp = healthMax - initDmg;
          const expectedHp = Number.isFinite(delta) ? Math.max(0, Math.min(healthMax, curHp + Math.round(delta))) : curHp;
          expect(next.healthAggravated).toBe(0);
          expect(next.healthMax - next.healthSuperficial).toBe(expectedHp);
          expect(npc.healthSuperficial).toBe(initDmg);
          expect(validateStorytellerNpc(next).valid).toBe(true);
        },
      ),
      FUZZ_OPTS,
    );

    const wodHurt = { ...v20, healthAggravated: 2, healthSuperficial: 2 };
    expect(applyNpcSimpleHpDelta(wodHurt, -10)).toMatchObject({ healthAggravated: 7, healthSuperficial: 0 });
    expect(applyNpcSimpleHpDelta(wodHurt, 10)).toMatchObject({ healthAggravated: 2, healthSuperficial: 0 });
  });

  it('fuzzes validateStorytellerNpc with arbitrary systemStats, NaN, invalid formulas, and dangerous keys', () => {
    const baseDnd = createNpcFromTemplate('dnd_guard');
    const baseCp = createNpcFromTemplate('cp_corp_sec');

    fc.assert(
      fc.property(fc.anything(), fc.anything(), fc.anything(), (stats, dnd, cp) => {
        for (const c of [{ ...baseDnd, systemStats: stats }, { ...baseDnd, systemStats: { dnd5e: dnd } }, { ...baseCp, systemStats: { cyberpunk: cp } }]) {
          const res = validateStorytellerNpc(c);
          expect(res.valid).toBe(res.errors.length === 0);
        }
        expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      }),
      FUZZ_OPTS,
    );

    const validFormulaArb = fc.tuple(fc.integer({ min: 1, max: 12 }), fc.integer({ min: 2, max: 20 }), fc.integer({ min: -10, max: 10 }))
      .map(([n, s, m]) => (m === 0 ? `${n}d${s}` : m > 0 ? `${n}d${s}+${m}` : `${n}d${s}${m}`));
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 30 }), fc.integer({ min: -10, max: 20 }), fc.integer({ min: -5, max: 20 }),
        fc.integer({ min: 1, max: 10 }), fc.integer({ min: 0, max: 30 }), fc.integer({ min: 1, max: 25 }), validFormulaArb,
        (ac, initBonus, attackBonus, ref, sp, combatBase, damageFormula) => {
          const dndNpc: StorytellerNpc = { ...baseDnd, systemStats: { dnd5e: { ac, initBonus, attackBonus, damageFormula } } };
          const cpNpc: StorytellerNpc = { ...baseCp, systemStats: { cyberpunk: { ref, sp, combatBase, damageFormula } } };
          expect(validateStorytellerNpc(dndNpc)).toEqual({ valid: true, errors: [] });
          expect(validateStorytellerNpc(cpNpc)).toEqual({ valid: true, errors: [] });
          expect(validateVttToken(npcToVttToken(dndNpc, { x: 0, y: 0 })).valid).toBe(true);
          expect(validateVttToken(npcToVttToken(cpNpc, { x: 0, y: 0 })).valid).toBe(true);
        },
      ),
      FUZZ_OPTS,
    );

    fc.assert(
      fc.property(fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 1.5), (bad) => {
        for (const c of [
          { ...baseDnd, healthMax: bad },
          { ...baseDnd, systemStats: { dnd5e: { ac: bad } } },
          { ...baseDnd, systemStats: { dnd5e: { ac: 15, initBonus: bad } } },
          { ...baseDnd, systemStats: { dnd5e: { ac: 15, attackBonus: bad } } },
          { ...baseCp, systemStats: { cyberpunk: { sp: bad } } },
          { ...baseCp, systemStats: { cyberpunk: { ref: bad } } },
          { ...baseCp, systemStats: { cyberpunk: { combatBase: bad } } },
        ]) expect(validateStorytellerNpc(c).valid).toBe(false);
      }),
      FUZZ_OPTS,
    );

    const badFormulaArb = fc.oneof(fc.string({ maxLength: 30 }).filter((s) => !isValidDamageFormula(s)), fc.constantFrom('0d6', '1d1', '101d6', '1d1001', '1d6 + 2', 'eval(1)'));
    fc.assert(
      fc.property(badFormulaArb, (badFormula) => {
        expect(validateStorytellerNpc({ ...baseDnd, systemStats: { dnd5e: { ac: 15, damageFormula: badFormula } } }).valid).toBe(false);
        expect(validateStorytellerNpc({ ...baseCp, systemStats: { cyberpunk: { sp: 11, damageFormula: badFormula } } }).valid).toBe(false);
      }),
      FUZZ_OPTS,
    );

    fc.assert(
      fc.property(fc.constantFrom(...DANGEROUS_KEYS), fc.jsonValue(), (key, val) => {
        const kv = `${JSON.stringify(key)}:${JSON.stringify({ polluted: true, val })}`;
        const targets = [
          JSON.parse(JSON.stringify(baseDnd).replace('"ac":16', () => `"ac":16,${kv}`)),
          JSON.parse(JSON.stringify(baseCp).replace('"sp":11', () => `"sp":11,${kv}`)),
          JSON.parse(JSON.stringify(baseDnd).replace('"dnd5e":{', () => `${kv},"dnd5e":{`)),
          JSON.parse(JSON.stringify(baseDnd).replace('"id":', () => `${kv},"id":`)),
        ];
        for (const t of targets) {
          const res = validateStorytellerNpc(t);
          expect(res.valid).toBe(false);
          expect(res.errors[0]).toMatch(/Forbidden key/);
        }
        expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      }),
      FUZZ_OPTS,
    );
  });
});
