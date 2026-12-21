import fs from 'node:fs';
import path from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import fc from 'fast-check';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { getFuzzOptions } from './fuzzConfig';
import {
  addPoolMacro,
  adjustSheetHumanityStains,
  adjustV5WillpowerDamage,
  createWorldOfDarknessSheet,
  createWorldOfDarknessV5Sheet,
  getSheetHumanityStains,
  getV5WillpowerState,
  MAX_POOL_MACROS,
  parseAndValidateImportPayload,
  removePoolMacro,
  updatePoolMacro,
  validateSheetPayload,
  type WodPoolMacro,
} from './sheetModel';
import { applyEndOfSession, buildEndOfSessionPlan } from './wodSessionEnd';
import {
  adjustNpcWillpower,
  applyNpcHealthDamage,
  applyNpcSimpleHpDelta,
  createNpcFromTemplate,
  getNpcArchetypesBySystem,
  npcToVttToken,
  resolveNpcQuickRoll,
  STORYTELLER_NPC_TEMPLATES,
  validateStorytellerNpc,
  type StorytellerNpc,
} from './storytellerNpcs';
import { createStorytellerNpcStore } from './storytellerNpcStore';
import { validateVttToken } from './vtt/vttSceneModel';
import { getAvailableXp } from './xpSystem';

const schemaRaw = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'shared/presets/schema.v2.json'), 'utf8'),
) as Record<string, unknown>;
const AjvCtor = (Ajv2020 as unknown as { default?: typeof Ajv2020 }).default ?? Ajv2020;
const ajv = new AjvCtor({ allErrors: true, strict: false });
((addFormats as unknown as { default?: typeof addFormats }).default ?? addFormats)(ajv);
const validateAjv = ajv.compile(schemaRaw);

const FUZZ_OPTS = getFuzzOptions(20261206, 150);
const DANGEROUS_KEYS = ['__proto__', 'constructor', 'prototype'] as const;

class MemoryStorage implements Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  private readonly map = new Map<string, string>();
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, v); }
  removeItem(k: string) { this.map.delete(k); }
}

const rngSeq = (rolls: number[]) => {
  let idx = 0;
  return () => {
    const val = rolls[Math.min(idx, rolls.length - 1)] ?? 1;
    idx += 1;
    return (val - 0.5) / 10;
  };
};

describe('Track 2 Storyteller Kit Core', () => {
  it('validates poolMacros in schema.v2.json and validateSheetPayload while preserving legacy compatibility', () => {
    const legacyV5 = createWorldOfDarknessV5Sheet();
    const legacyV20 = createWorldOfDarknessSheet();
    expect(validateAjv(legacyV5)).toBe(true);
    expect(validateAjv(legacyV20)).toBe(true);
    expect(validateSheetPayload(legacyV5).valid).toBe(true);

    const macro: WodPoolMacro = {
      id: 'm_hunt',
      label: 'Predatory Hunt',
      primaryTraitId: 'f_strength',
      secondaryTraitId: 'f_brawl',
      modifier: 2,
      difficulty: 4,
      specialty: true,
    };
    const withMacro = addPoolMacro(legacyV5, macro);
    expect(legacyV5.poolMacros).toBeUndefined();
    expect(withMacro.poolMacros).toEqual([macro]);
    expect(validateAjv(withMacro)).toBe(true);
    expect(validateSheetPayload(withMacro).valid).toBe(true);

    const overCap = {
      ...legacyV5,
      poolMacros: Array.from({ length: MAX_POOL_MACROS + 1 }, (_, i) => ({
        id: `m_${i}`,
        label: `Macro ${i}`,
        primaryTraitId: 'f_strength',
      })),
    };
    expect(validateAjv(overCap)).toBe(false);
    expect(validateSheetPayload(overCap).valid).toBe(false);

    const extraProp = {
      ...legacyV5,
      poolMacros: [{ id: 'm_1', label: 'A', primaryTraitId: 'f_str', rogue: true }],
    };
    expect(validateAjv(extraProp)).toBe(false);
    expect(validateSheetPayload(extraProp).valid).toBe(false);

    const pollutedJson = JSON.stringify(withMacro).replace(
      '"m_hunt"',
      '"m_hunt","__proto__":{"polluted":true}',
    );
    expect(parseAndValidateImportPayload(pollutedJson).valid).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('supports immutable addPoolMacro, updatePoolMacro, and removePoolMacro with cap and duplicate guards', () => {
    let sheet = createWorldOfDarknessV5Sheet();
    for (let i = 0; i < MAX_POOL_MACROS; i += 1) {
      sheet = addPoolMacro(sheet, { id: `m_${i}`, label: `M${i}`, primaryTraitId: 'f_wits' });
    }
    expect(sheet.poolMacros).toHaveLength(MAX_POOL_MACROS);

    const atCap = addPoolMacro(sheet, { id: 'm_extra', label: 'Extra', primaryTraitId: 'f_wits' });
    expect(atCap).toBe(sheet);

    const dup = addPoolMacro(removePoolMacro(sheet, 'm_0'), {
      id: 'm_1',
      label: 'Dup',
      primaryTraitId: 'f_wits',
    });
    expect(dup.poolMacros).toHaveLength(MAX_POOL_MACROS - 1);

    const updated = updatePoolMacro(sheet, 'm_1', {
      label: 'Updated Bite',
      modifier: 99,
      difficulty: 0,
      specialty: false,
    });
    const found = updated.poolMacros?.find((m) => m.id === 'm_1');
    expect(found).toMatchObject({ label: 'Updated Bite', modifier: 20, difficulty: 1, specialty: false });
    expect(sheet.poolMacros?.find((m) => m.id === 'm_1')?.label).toBe('M1');

    const removed = removePoolMacro(updated, 'm_1');
    expect(removed.poolMacros?.some((m) => m.id === 'm_1')).toBe(false);
    expect(removed.poolMacros).toHaveLength(MAX_POOL_MACROS - 1);
  });

  it('plans and atomically applies End of Session for V5 (remorse pass/fail, superficial WP heal, XP ledger) and V20', () => {
    let v5 = createWorldOfDarknessV5Sheet();
    v5 = adjustSheetHumanityStains(v5, 2).sheet;
    v5 = adjustV5WillpowerDamage(v5, 'aggravated', 1);
    v5 = adjustV5WillpowerDamage(v5, 'superficial', 2);

    const plan = buildEndOfSessionPlan(v5);
    expect(plan).toEqual({
      rulePreset: 'vampire-v5',
      hasPendingRemorse: true,
      remorseDicePool: 1,
      superficialWillpowerToHeal: 2,
      suggestedXp: 1,
    });

    const initialV5Xp = getAvailableXp(v5.xp);
    const passRes = applyEndOfSession(
      v5,
      {
        runRemorse: true,
        clearSuperficialWillpower: true,
        xpAward: 2,
        xpReason: 'Session 4',
        timestamp: '2026-12-06T12:00:00.000Z',
        entryId: 'eos_pass_1',
      },
      rngSeq([8]),
    );
    expect(passRes.remorseResult?.passed).toBe(true);
    expect(getSheetHumanityStains(passRes.sheet)).toMatchObject({ humanity: 7, stains: 0 });
    expect(passRes.willpowerHealed).toBe(2);
    expect(getV5WillpowerState(passRes.sheet)).toMatchObject({ superficial: 0, aggravated: 1 });
    expect(passRes.xpAwarded).toBe(2);
    expect(getAvailableXp(passRes.sheet.xp)).toBe(initialV5Xp + 2);
    expect(passRes.xpEntry?.id).toBe('eos_pass_1');
    expect(validateAjv(passRes.sheet)).toBe(true);
    expect(validateSheetPayload(passRes.sheet).valid).toBe(true);
    // Input sheet remains unmutated
    expect(getSheetHumanityStains(v5).stains).toBe(2);
    expect(getV5WillpowerState(v5).superficial).toBe(2);

    const failRes = applyEndOfSession(
      v5,
      { runRemorse: true, clearSuperficialWillpower: false, xpAward: 99 },
      rngSeq([2]),
    );
    expect(failRes.remorseResult?.passed).toBe(false);
    expect(getSheetHumanityStains(failRes.sheet)).toMatchObject({ humanity: 6, stains: 0 });
    expect(failRes.xpAwarded).toBe(10); // Clamped 0..10
    expect(getV5WillpowerState(failRes.sheet)).toMatchObject({ superficial: 2, aggravated: 1 });

    const v20 = createWorldOfDarknessSheet();
    const initialV20Xp = getAvailableXp(v20.xp);
    const v20Plan = buildEndOfSessionPlan(v20);
    expect(v20Plan).toMatchObject({
      rulePreset: 'storyteller-v20',
      hasPendingRemorse: false,
      remorseDicePool: 0,
      suggestedXp: 2,
    });
    const v20Res = applyEndOfSession(
      v20,
      { runRemorse: true, clearSuperficialWillpower: true, xpAward: 3, entryId: 'eos_v20' },
      rngSeq([1]),
    );
    expect(v20Res.remorseResult).toBeNull();
    expect(v20Res.willpowerHealed).toBe(0);
    expect(v20Res.xpAwarded).toBe(3);
    expect(getAvailableXp(v20Res.sheet.xp)).toBe(initialV20Xp + 3);
    expect(validateAjv(v20Res.sheet)).toBe(true);

    const unicodeRes = applyEndOfSession(
      v20,
      { xpAward: 1, xpReason: 'ß'.repeat(120), entryId: 'eos_unicode' },
    );
    expect(unicodeRes.xpEntry?.label.length).toBeLessThanOrEqual(120);
    expect(validateAjv(unicodeRes.sheet)).toBe(true);
    expect(validateSheetPayload(unicodeRes.sheet).valid).toBe(true);
  });

  it('validates starter Quick NPC templates, immutable damage/WP helpers, VTT token conversion, and IDB/localStorage store', async () => {
    for (const tpl of STORYTELLER_NPC_TEMPLATES) {
      const npc = createNpcFromTemplate(tpl.archetype, { name: `Test ${tpl.archetype}` });
      expect(validateStorytellerNpc(npc).valid).toBe(true);
      const token = npcToVttToken(npc, { x: 120, y: 240 });
      expect(token.isHidden).toBe(true);
      expect(validateVttToken(token).valid).toBe(true);
    }

    const baseNpc = createNpcFromTemplate('vampire_neonate', { id: 'npc_test_1', name: 'Marcus Vale', healthMax: 4 });
    const afterSup = applyNpcHealthDamage(baseNpc, 'superficial', 5); // 4 sup + 1 overflow -> 3 sup, 1 agg
    expect(afterSup.healthSuperficial).toBe(3);
    expect(afterSup.healthAggravated).toBe(1);
    expect(baseNpc.healthSuperficial).toBe(0);
    expect(validateStorytellerNpc(afterSup).valid).toBe(true);

    const afterWp = adjustNpcWillpower(afterSup, 2);
    expect(afterWp.willpowerSuperficial).toBe(2);
    expect(validateStorytellerNpc(afterWp).valid).toBe(true);

    const hugeDmg = applyNpcHealthDamage(baseNpc, 'superficial', 1e9);
    expect(hugeDmg.healthAggravated).toBe(baseNpc.healthMax);
    expect(hugeDmg.healthSuperficial).toBe(0);
    expect(validateStorytellerNpc(hugeDmg).valid).toBe(true);

    // IndexedDB store round-trip
    const idbStore = createStorytellerNpcStore({ idbFactory: new IDBFactory(), storage: null });
    expect(await idbStore.save(afterWp)).toBe(true);
    expect(await idbStore.save({ ...afterWp, physicalPool: 99 } as StorytellerNpc)).toBe(false);
    expect(await idbStore.list()).toHaveLength(1);
    await idbStore.remove(afterWp.id);
    expect(await idbStore.list()).toHaveLength(0);
    expect(await idbStore.save(afterWp)).toBe(true);
    await idbStore.clear();
    expect(await idbStore.list()).toHaveLength(0);

    // Concurrent cap enforcement (99 existing + 2 parallel saves -> only 1 succeeds, total 100)
    for (let i = 0; i < 99; i += 1) {
      expect(await idbStore.save(createNpcFromTemplate('mortal_security', { id: `npc_cap_${i}`, name: `Guard ${i}` }))).toBe(true);
    }
    const [r99, r100] = await Promise.all([
      idbStore.save(createNpcFromTemplate('mortal_security', { id: 'npc_cap_99', name: 'Guard 99' })),
      idbStore.save(createNpcFromTemplate('mortal_security', { id: 'npc_cap_100', name: 'Guard 100' })),
    ]);
    expect([r99, r100].filter(Boolean)).toHaveLength(1);
    expect(await idbStore.list()).toHaveLength(100);
    await idbStore.clear();

    // localStorage fallback when IDB is unavailable
    const lsStore = createStorytellerNpcStore({ idbFactory: null, storage: new MemoryStorage() });
    expect(await lsStore.save(afterWp)).toBe(true);
    expect((await lsStore.list())[0]?.name).toBe('Marcus Vale');
    await lsStore.remove(afterWp.id);
    expect(await lsStore.list()).toHaveLength(0);
  });

  it('validates multi-system NPC stats, sanitizes template overrides, bridges VTT ac/sp, and persists systemStats', async () => {
    for (const sys of ['wod-v5', 'wod-v20', 'generic'] as const) {
      const npc = createNpcFromTemplate('vampire_neonate', {
        systemId: sys,
        healthMax: sys === 'generic' ? 40 : 8,
      });
      expect(validateStorytellerNpc(npc)).toEqual({ valid: true, errors: [] });
    }

    const dnd = createNpcFromTemplate('mortal_security', {
      id: 'npc_dnd_1',
      name: 'Hobgoblin Captain',
      systemId: 'dnd5e',
      healthMax: 52,
      systemStats: { dnd5e: { ac: 18, cr: '3', initBonus: 2, attackBonus: 5, damageFormula: '1d8+3' } },
    });
    expect(validateStorytellerNpc(dnd)).toEqual({ valid: true, errors: [] });
    const dndDmg = applyNpcHealthDamage(dnd, 'superficial', 12);
    const dndToken = npcToVttToken(dndDmg, { x: 10, y: 20 });
    expect(dndToken).toMatchObject({ hpMax: 52, hpCurrent: 40, ac: 18, isHidden: true });
    expect('sp' in dndToken).toBe(false);
    expect(validateVttToken(dndToken).valid).toBe(true);

    const cp = createNpcFromTemplate('mortal_security', {
      id: 'npc_cp_1',
      name: 'Maelstrom Solo',
      systemId: 'cyberpunk',
      healthMax: 35,
      systemStats: { cyberpunk: { ref: 7, sp: 11, combatBase: 14, damageFormula: '3d6' } },
    });
    expect(validateStorytellerNpc(cp)).toEqual({ valid: true, errors: [] });
    const cpToken = npcToVttToken(cp, { x: 0, y: 0 });
    expect(cpToken).toMatchObject({ hpMax: 35, hpCurrent: 35, sp: 11, isHidden: true });
    expect('ac' in cpToken).toBe(false);
    expect(validateVttToken(cpToken).valid).toBe(true);

    const genToken = npcToVttToken(
      createNpcFromTemplate('mortal_security', { systemId: 'generic', healthMax: 40 }),
      { x: 0, y: 0 },
    );
    expect(genToken.hpMax).toBe(40);
    expect('ac' in genToken).toBe(false);
    expect('sp' in genToken).toBe(false);
    expect(validateVttToken(genToken).valid).toBe(true);

    // createNpcFromTemplate sanitizes out-of-range systemStats and strips unknown keys
    const sanitized = createNpcFromTemplate('mortal_security', {
      systemId: 'dnd5e',
      healthMax: 500,
      systemStats: {
        dnd5e: { ac: 99, cr: '  1/2  ', initBonus: -50, attackBonus: 99, damageFormula: '0d6', extra: 1 } as never,
      },
    });
    expect(sanitized.systemStats?.dnd5e).toEqual({ ac: 30, cr: '1/2', initBonus: -10, attackBonus: 20 });
    expect(validateStorytellerNpc(sanitized)).toEqual({ valid: true, errors: [] });

    const invalidCases: unknown[] = [
      { ...dnd, systemStats: { dnd5e: { cr: '1' } } },
      { ...dnd, systemStats: { dnd5e: { ac: 31 } } },
      { ...dnd, systemStats: { dnd5e: { ac: 15, cr: '   ' } } },
      { ...dnd, systemStats: { dnd5e: { ac: 15, cr: '123456789' } } },
      { ...dnd, systemStats: { dnd5e: { ac: 15, damageFormula: '1d6 + 2' } } },
      { ...dnd, systemStats: { dnd5e: { ac: 15, damageFormula: '0d6' } } },
      { ...dnd, systemStats: { dnd5e: { ac: 15, damageFormula: '1d0' } } },
      { ...dnd, systemStats: { dnd5e: { ac: 15, damageFormula: '1d1' } } },
      { ...dnd, systemStats: { dnd5e: { ac: 15, damageFormula: '101d6' } } },
      { ...dnd, systemStats: { dnd5e: { ac: 15, damageFormula: '1d1001' } } },
      { ...cp, systemStats: { cyberpunk: { sp: 31 } } },
      { ...cp, systemStats: { cyberpunk: { ref: 11 } } },
      { ...cp, systemStats: { cyberpunk: { combatBase: 26 } } },
      { ...cp, systemStats: { extra: 1 } },
      JSON.parse(JSON.stringify(dnd).replace('"ac":18', '"ac":18,"__proto__":{"polluted":true}')),
      JSON.parse(JSON.stringify(dnd).replace('"ac":18', '"ac":18,"constructor":{"polluted":true}')),
      JSON.parse(JSON.stringify(cp).replace('"sp":11', '"sp":11,"prototype":{"polluted":true}')),
    ];
    for (const bad of invalidCases) {
      expect(validateStorytellerNpc(bad).valid).toBe(false);
    }

    const idbStore = createStorytellerNpcStore({ idbFactory: new IDBFactory(), storage: null });
    expect(await idbStore.save(dnd)).toBe(true);
    expect(await idbStore.save(cp)).toBe(true);
    const idbList = await idbStore.list();
    expect(idbList.find((x) => x.id === 'npc_dnd_1')?.systemStats).toEqual(dnd.systemStats);
    expect(idbList.find((x) => x.id === 'npc_cp_1')?.systemStats).toEqual(cp.systemStats);

    const lsStore = createStorytellerNpcStore({ idbFactory: null, storage: new MemoryStorage() });
    expect(await lsStore.save(dnd)).toBe(true);
    expect((await lsStore.list())[0]?.systemStats).toEqual(dnd.systemStats);
  });

  it('fuzzes validateStorytellerNpc and validateSheetPayload with poolMacros via fast-check', () => {
    const nonBlankStr = (min: number, max: number) =>
      fc.string({ minLength: min, maxLength: max }).filter((s) => s.trim().length >= min);

    const validMacroArb: fc.Arbitrary<WodPoolMacro> = fc.record({
      id: nonBlankStr(1, 64),
      label: nonBlankStr(1, 60),
      primaryTraitId: nonBlankStr(1, 64),
      secondaryTraitId: fc.option(fc.string({ minLength: 0, maxLength: 64 }), { nil: undefined }),
      modifier: fc.option(fc.integer({ min: -20, max: 20 }), { nil: undefined }),
      difficulty: fc.option(fc.integer({ min: 1, max: 10 }), { nil: undefined }),
      specialty: fc.option(fc.boolean(), { nil: undefined }),
    }, { requiredKeys: ['id', 'label', 'primaryTraitId'] });

    const baseV5 = createWorldOfDarknessV5Sheet();
    fc.assert(
      fc.property(fc.array(validMacroArb, { maxLength: 20 }), (macros) => {
        const candidate = { ...baseV5, poolMacros: macros };
        expect(validateAjv(candidate)).toBe(true);
        expect(validateSheetPayload(candidate).valid).toBe(true);
      }),
      FUZZ_OPTS,
    );

    const validNpcArb = fc.record({
      id: nonBlankStr(1, 64),
      name: nonBlankStr(1, 80),
      archetype: fc.constantFrom<'mortal_security' | 'ghoul_retainer' | 'vampire_neonate' | 'inquisition_hunter' | 'custom'>(
        'mortal_security', 'ghoul_retainer', 'vampire_neonate', 'inquisition_hunter', 'custom',
      ),
      systemId: fc.constantFrom<'wod' | 'dnd5e' | 'cyberpunk' | 'default' | 'blank'>('wod', 'dnd5e', 'cyberpunk', 'default', 'blank'),
      physicalPool: fc.integer({ min: 1, max: 15 }),
      socialPool: fc.integer({ min: 1, max: 15 }),
      mentalPool: fc.integer({ min: 1, max: 15 }),
      healthMax: fc.integer({ min: 1, max: 20 }),
      willpowerMax: fc.integer({ min: 1, max: 15 }),
      difficulty: fc.integer({ min: 1, max: 10 }),
      powers: fc.array(nonBlankStr(1, 80), { maxLength: 10 }),
      notes: fc.string({ maxLength: 500 }),
    }).chain((base) =>
      fc.record({
        agg: fc.integer({ min: 0, max: base.healthMax }),
        wpSup: fc.integer({ min: 0, max: base.willpowerMax }),
      }).chain(({ agg, wpSup }) =>
        fc.integer({ min: 0, max: base.healthMax - agg }).map((sup): StorytellerNpc => ({
          ...base,
          healthAggravated: agg,
          healthSuperficial: sup,
          willpowerSuperficial: wpSup,
          updatedAt: '2026-12-06T12:00:00.000Z',
        })),
      ),
    );

    fc.assert(
      fc.property(validNpcArb, fc.integer({ min: -5000, max: 5000 }), fc.integer({ min: -5000, max: 5000 }), (npc, x, y) => {
        expect(validateStorytellerNpc(npc)).toEqual({ valid: true, errors: [] });
        const token = npcToVttToken(npc, { x, y });
        expect(validateVttToken(token).valid).toBe(true);
      }),
      FUZZ_OPTS,
    );

    fc.assert(
      fc.property(fc.constantFrom(...DANGEROUS_KEYS), fc.jsonValue(), (dangerKey, noise) => {
        const hostile = JSON.parse(
          `{${JSON.stringify(dangerKey)}:${JSON.stringify({ polluted: true, noise })},"id":"npc_x","name":"X"}`,
        );
        expect(validateStorytellerNpc(hostile).valid).toBe(false);
        expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      }),
      FUZZ_OPTS,
    );
  });

  it('filters multisystem archetypes, resolves quick rolls RAW per system, and applies simple vs WoD HP deltas', () => {
    expect(getNpcArchetypesBySystem('dnd5e').map((t) => t.archetype)).toEqual(['dnd_guard', 'dnd_skeleton', 'dnd_acolyte']);
    expect(getNpcArchetypesBySystem('cyberpunk').map((t) => t.archetype)).toEqual([
      'cp_boosterganger', 'cp_corp_sec', 'cp_netrunner',
    ]);
    expect(getNpcArchetypesBySystem('wod-v20').map((t) => t.archetype)).toEqual(['v20_bruiser', 'v20_neonate']);
    expect(getNpcArchetypesBySystem('wod-v5')).toHaveLength(4);
    expect(getNpcArchetypesBySystem('wod')).toHaveLength(4);
    expect(getNpcArchetypesBySystem('generic')).toHaveLength(12);

    const guard = createNpcFromTemplate('dnd_guard');
    expect(resolveNpcQuickRoll(guard, 'attack', () => 0.99)).toMatchObject({
      ok: true, rolls: [20], total: 23, isCritical: true, isFumble: false, formula: '1d20 + 3', isPoolRoll: false,
    });
    expect(resolveNpcQuickRoll(guard, 'initiative', () => 0)).toMatchObject({
      ok: true, rolls: [1], total: 2, isCritical: false, isFumble: true, formula: '1d20 + 1',
    });
    expect(resolveNpcQuickRoll(guard, 'damage', () => 0.5)).toMatchObject({
      ok: true, total: 5, isCritical: false, isFumble: false,
    });
    expect(resolveNpcQuickRoll(
      { ...guard, systemStats: { dnd5e: { ac: 16, damageFormula: '1d4-5' } } },
      'damage',
      () => 0,
    ).total).toBe(0);
    expect(resolveNpcQuickRoll(
      { ...guard, systemStats: { dnd5e: { ac: 16, damageFormula: 'evil()' } } },
      'damage',
      () => 0.5,
    )).toMatchObject({ ok: true, rolls: [3], total: 3 });

    const corpSec = createNpcFromTemplate('cp_corp_sec');
    expect(resolveNpcQuickRoll(corpSec, 'attack', () => 0.99)).toMatchObject({
      ok: true, rolls: [10, 10], total: 32, isCritical: true, isFumble: false, isPoolRoll: false,
    });
    expect(resolveNpcQuickRoll(corpSec, 'attack', () => 0)).toMatchObject({
      ok: true, rolls: [1, 1], total: 12, isCritical: false, isFumble: true, isPoolRoll: false,
    });
    expect(resolveNpcQuickRoll(corpSec, 'initiative', () => 0.99)).toMatchObject({
      ok: true, rolls: [10], total: 16, isCritical: false, isFumble: false,
    });
    expect(resolveNpcQuickRoll(corpSec, 'damage', () => 0.5)).toMatchObject({
      ok: true, rolls: [4, 4, 4], total: 12,
    });
    const extremeCp = resolveNpcQuickRoll(
      { ...corpSec, systemStats: { cyberpunk: { combatBase: 1e21, ref: -5 } } },
      'attack',
      () => 0.5,
    );
    expect(extremeCp.ok).toBe(true);
    expect(extremeCp.total).toBeLessThanOrEqual(35);

    const v20Bruiser = createNpcFromTemplate('v20_bruiser');
    expect(resolveNpcQuickRoll(v20Bruiser, 'physical', () => 0)).toMatchObject({
      ok: true, isPoolRoll: true, total: 0, isFumble: true, outcome: 'botch', rulePreset: 'storyteller-v20',
    });
    expect(resolveNpcQuickRoll(v20Bruiser, 'physical', rngSeq([8, 7, 1, 2, 2, 2, 2]))).toMatchObject({
      ok: true, total: 1, isFumble: false, outcome: 'success', rulePreset: 'storyteller-v20',
    });

    const v5Npc = createNpcFromTemplate('vampire_neonate', { systemId: 'wod-v5', physicalPool: 4, difficulty: 3 });
    expect(resolveNpcQuickRoll(v5Npc, 'physical', rngSeq([10, 10, 6, 1]))).toMatchObject({
      ok: true, total: 5, isCritical: true, isFumble: false, rulePreset: 'vampire-v5',
    });

    const genericNpc = createNpcFromTemplate('mortal_security', { systemId: 'generic', healthMax: 30 });
    expect(resolveNpcQuickRoll(genericNpc, 'attack', () => 0.5)).toMatchObject({ ok: true, formula: '1d20', rolls: [11], total: 11 });
    expect(resolveNpcQuickRoll(genericNpc, 'damage', () => 0.5)).toMatchObject({ ok: true, rolls: [4], total: 4 });
    expect(resolveNpcQuickRoll(genericNpc, 'physical', () => 0.99).isPoolRoll).toBe(true);

    const dndHurt = applyNpcSimpleHpDelta(guard, -5);
    expect(dndHurt).toMatchObject({ healthSuperficial: 5, healthAggravated: 0 });
    expect(validateStorytellerNpc(dndHurt).valid).toBe(true);
    expect(applyNpcSimpleHpDelta(guard, -100)).toMatchObject({ healthSuperficial: 11, healthAggravated: 0 });
    expect(applyNpcSimpleHpDelta(dndHurt, 4)).toMatchObject({ healthSuperficial: 1, healthAggravated: 0 });
    expect(applyNpcSimpleHpDelta(dndHurt, 100)).toMatchObject({ healthSuperficial: 0, healthAggravated: 0 });
    expect(applyNpcSimpleHpDelta(guard, Number.NaN)).toBe(guard);
    expect(applyNpcSimpleHpDelta(guard, 0)).toBe(guard);
    expect(applyNpcSimpleHpDelta(corpSec, -12)).toMatchObject({ healthSuperficial: 12, healthAggravated: 0 });
    expect(applyNpcSimpleHpDelta(genericNpc, -8)).toMatchObject({ healthSuperficial: 8, healthAggravated: 0 });

    const wodDamaged = { ...v20Bruiser, healthAggravated: 2, healthSuperficial: 1 };
    expect(applyNpcSimpleHpDelta(wodDamaged, -2)).toMatchObject({ healthAggravated: 2, healthSuperficial: 3 });
    const wodHealed = applyNpcSimpleHpDelta(wodDamaged, 2);
    expect(wodHealed).toMatchObject({ healthAggravated: 2, healthSuperficial: 0 });
    expect(applyNpcSimpleHpDelta(wodHealed, 5)).toBe(wodHealed);
  });
});
