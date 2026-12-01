import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import fc from 'fast-check';
import {
  applyCyberpunkIpUpgrade,
  awardCyberpunkIp,
  CYBERPUNK_IP_MAX_LEVEL,
  getCyberpunkIpBalance,
  getCyberpunkIpCost,
  listCyberpunkUpgradableTraits,
  undoLastCyberpunkIpUpgrade,
} from './cyberpunkProgression.ts';
import { getFuzzOptions } from './fuzzConfig.ts';
import { type CharacterSheetState, createCyberpunkPreset, validateSheetPayload } from './sheetModel.ts';

function compileSchemaV2() {
  const schemaRaw = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'shared/presets/schema.v2.json'), 'utf8'),
  ) as Record<string, unknown>;
  const AjvCtor = (Ajv2020 as unknown as { default?: typeof Ajv2020 }).default ?? Ajv2020;
  const ajv = new AjvCtor({ allErrors: true, strict: false });
  const applyFmt = (addFormats as unknown as { default?: typeof addFormats }).default ?? addFormats;
  applyFmt(ajv);
  return ajv.compile(schemaRaw);
}

function makeTestCyberpunkSheet(): CharacterSheetState {
  const base = createCyberpunkPreset();
  return {
    ...base,
    xp: undefined,
    cards: [
      {
        id: 'card_atributos',
        tab: 'geral',
        code: '//STATS',
        title: 'STATS BASE',
        colSpan: 1,
        fields: [
          { id: 'f_ref', key: 'ref', label: 'REF', kind: 'number', value: 7 },
          { id: 'f_int', key: 'int', label: 'INT', kind: 'number', value: 8 },
          { id: 'f_emp', key: 'emp', label: 'EMP', kind: 'number', value: 6 },
        ],
      },
      {
        id: 'card_skills',
        tab: 'geral',
        code: '//SKILLS',
        title: 'PERÍCIAS & PAPEL',
        colSpan: 1,
        fields: [
          { id: 'f_handgun', key: 'handgun', label: 'HANDGUN', kind: 'number', value: 0 },
          { id: 'f_stealth', key: 'stealth', label: 'STEALTH', kind: 'number', value: 4 },
          { id: 'f_autofire', key: 'autofire', label: 'AUTOFIRE', kind: 'number', value: 0 },
          { id: 'f_martial_arts', key: 'martial_arts', label: 'MARTIAL ARTS', kind: 'number', value: 4 },
          { id: 'f_custom_hard', key: 'custom_hard', label: 'ICE BREAKER', kind: 'number', value: 2, hint: 'x2' },
          { id: 'f_capped', key: 'evasion', label: 'EVASION', kind: 'number', value: 10 },
          { id: 'f_interface', key: 'interface', label: 'INTERFACE', kind: 'number', value: 4 },
        ],
      },
    ],
  };
}

test('getCyberpunkIpCost enforces RAW multipliers (20/40/60), cap 10, and STAT block', () => {
  // 0 -> 1 and 4 -> 5 and 9 -> 10
  assert.equal(getCyberpunkIpCost(0, 'skill_x1'), 20);
  assert.equal(getCyberpunkIpCost(4, 'skill_x1'), 100);
  assert.equal(getCyberpunkIpCost(9, 'skill_x1'), 200);

  assert.equal(getCyberpunkIpCost(0, 'skill_x2'), 40);
  assert.equal(getCyberpunkIpCost(4, 'skill_x2'), 200);
  assert.equal(getCyberpunkIpCost(9, 'skill_x2'), 400);

  assert.equal(getCyberpunkIpCost(0, 'role'), 60);
  assert.equal(getCyberpunkIpCost(4, 'role'), 300);
  assert.equal(getCyberpunkIpCost(9, 'role'), 600);

  // Cap 10, invalid levels, and base STATS
  assert.equal(getCyberpunkIpCost(10, 'skill_x1'), null);
  assert.equal(getCyberpunkIpCost(10, 'skill_x2'), null);
  assert.equal(getCyberpunkIpCost(10, 'role'), null);
  assert.equal(getCyberpunkIpCost(-1, 'skill_x1'), null);
  assert.equal(getCyberpunkIpCost(Number.NaN, 'role'), null);
  assert.equal(getCyberpunkIpCost(5, 'stat'), null);
});

test('listCyberpunkUpgradableTraits classifies x1, x2 (RAW + flag), Role, cap 10, and excludes STATS', () => {
  const sheet = makeTestCyberpunkSheet();
  const all = listCyberpunkUpgradableTraits(sheet);
  const byId = new Map(all.map((t) => [t.fieldId, t]));

  assert.equal(byId.get('f_ref')?.kind, 'stat');
  assert.equal(byId.get('f_ref')?.eligible, false);
  assert.equal(byId.get('f_ref')?.cost, null);
  assert.match(byId.get('f_ref')?.reason ?? '', /STATS/i);

  assert.equal(byId.get('f_handgun')?.kind, 'skill_x1');
  assert.equal(byId.get('f_handgun')?.cost, 20);
  assert.equal(byId.get('f_stealth')?.kind, 'skill_x1');
  assert.equal(byId.get('f_stealth')?.cost, 100);

  assert.equal(byId.get('f_autofire')?.kind, 'skill_x2');
  assert.equal(byId.get('f_autofire')?.cost, 40);
  assert.equal(byId.get('f_martial_arts')?.kind, 'skill_x2');
  assert.equal(byId.get('f_martial_arts')?.cost, 200);
  assert.equal(byId.get('f_custom_hard')?.kind, 'skill_x2');
  assert.equal(byId.get('f_custom_hard')?.cost, 120);

  assert.equal(byId.get('f_interface')?.kind, 'role');
  assert.equal(byId.get('f_interface')?.cost, 300);

  assert.equal(byId.get('f_capped')?.eligible, false);
  assert.equal(byId.get('f_capped')?.cost, null);

  // Configurable difficultSkills list overrides x1 -> x2
  const withCustomList = listCyberpunkUpgradableTraits(sheet, { difficultSkills: ['stealth'], onlyEligible: true });
  assert.equal(withCustomList.some((t) => t.kind === 'stat'), false);
  assert.equal(withCustomList.some((t) => t.fieldId === 'f_capped'), false);
  assert.equal(withCustomList.find((t) => t.fieldId === 'f_stealth')?.kind, 'skill_x2');
  assert.equal(withCustomList.find((t) => t.fieldId === 'f_stealth')?.cost, 200);

  // Official preset keeps REFLEXOS locked as STAT and INTERFACE upgradable as Role
  const presetTraits = listCyberpunkUpgradableTraits(createCyberpunkPreset());
  assert.equal(presetTraits.find((t) => t.fieldId === 'f_forca')?.eligible, false);
  assert.equal(presetTraits.find((t) => t.fieldId === 'f_forca')?.kind, 'stat');
  assert.equal(presetTraits.find((t) => t.fieldId === 'f_destreza')?.kind, 'role');
  assert.equal(presetTraits.find((t) => t.fieldId === 'f_destreza')?.cost, 600);
});

test('applyCyberpunkIpUpgrade enforces STATS lock, cap 10, insufficient IP, and immutable upgrades', () => {
  const initial = makeTestCyberpunkSheet();
  const funded = awardCyberpunkIp(initial, 50, { id: 'aw_1', timestamp: '2026-11-30T10:00:00Z' }).sheet;

  // STAT blocked even with available IP
  const statRes = applyCyberpunkIpUpgrade(funded, 'f_ref');
  assert.equal(statRes.ok, false);
  assert.equal(statRes.eligible, false);
  assert.match(statRes.error ?? '', /STATS/i);
  assert.equal(statRes.sheet, funded);

  // Cap 10 blocked
  const capRes = applyCyberpunkIpUpgrade(funded, 'f_capped');
  assert.equal(capRes.ok, false);
  assert.equal(capRes.eligible, false);
  assert.equal(capRes.sheet, funded);

  // Insufficient IP (stealth 4->5 costs 100, available 50)
  const lowRes = applyCyberpunkIpUpgrade(funded, 'f_stealth');
  assert.equal(lowRes.ok, false);
  assert.equal(lowRes.eligible, true);
  assert.equal(lowRes.cost, 100);
  assert.equal(getCyberpunkIpBalance(lowRes.sheet).spent, 0);

  // Valid upgrades: x1 0->1 (20), x2 0->1 (40), Role 4->5 (300)
  const rich = awardCyberpunkIp(funded, 650, { id: 'aw_2', timestamp: '2026-11-30T10:01:00Z' }).sheet;
  const up1 = applyCyberpunkIpUpgrade(rich, 'f_handgun', { id: 'up_1', timestamp: '2026-11-30T10:02:00Z' });
  assert.equal(up1.ok, true);
  assert.equal(up1.cost, 20);
  const up2 = applyCyberpunkIpUpgrade(up1.sheet, 'f_autofire', { id: 'up_2', timestamp: '2026-11-30T10:03:00Z' });
  assert.equal(up2.ok, true);
  assert.equal(up2.cost, 40);
  const up3 = applyCyberpunkIpUpgrade(up2.sheet, 'f_interface', { id: 'up_3', timestamp: '2026-11-30T10:04:00Z' });
  assert.equal(up3.ok, true);
  assert.equal(up3.cost, 300);

  assert.deepEqual(getCyberpunkIpBalance(up3.sheet), { totalEarned: 700, spent: 360, available: 340 });
  assert.equal(up3.sheet.cards[1].fields.find((f) => f.id === 'f_handgun')?.value, 1);
  assert.equal(up3.sheet.cards[1].fields.find((f) => f.id === 'f_autofire')?.value, 1);
  assert.equal(up3.sheet.cards[1].fields.find((f) => f.id === 'f_interface')?.value, 5);
  // Original sheet untouched
  assert.equal(initial.cards[1].fields.find((f) => f.id === 'f_handgun')?.value, 0);
  assert.equal(initial.xp, undefined);
});

test('undoLastCyberpunkIpUpgrade atomically reverts rank + refunds IP and passes schema.v2.json AJV', () => {
  const validateAjv = compileSchemaV2();
  const base = makeTestCyberpunkSheet();
  const funded = awardCyberpunkIp(base, 500, { id: 'aw_1', timestamp: '2026-11-30T11:00:00Z' }).sheet;
  assert.equal(validateAjv(funded), true, JSON.stringify(validateAjv.errors));
  assert.equal(validateSheetPayload(funded).valid, true);

  const up1 = applyCyberpunkIpUpgrade(funded, 'f_stealth', { id: 'up_1', timestamp: '2026-11-30T11:01:00Z' }).sheet; // 4->5 (-100)
  const up2 = applyCyberpunkIpUpgrade(up1, 'f_martial_arts', { id: 'up_2', timestamp: '2026-11-30T11:02:00Z' }).sheet; // 4->5 (-200)
  assert.equal(validateAjv(up2), true, JSON.stringify(validateAjv.errors));
  assert.equal(validateSheetPayload(up2).valid, true);

  const undo1 = undoLastCyberpunkIpUpgrade(up2);
  assert.equal(undo1.ok, true);
  assert.equal(undo1.refundedIp, 200);
  assert.equal(undo1.revertedEntry?.fieldId, 'f_martial_arts');
  assert.equal(undo1.sheet.cards[1].fields.find((f) => f.id === 'f_martial_arts')?.value, 4);
  assert.deepEqual(getCyberpunkIpBalance(undo1.sheet), { totalEarned: 500, spent: 100, available: 400 });

  const undo2 = undoLastCyberpunkIpUpgrade(undo1.sheet);
  assert.equal(undo2.ok, true);
  assert.equal(undo2.refundedIp, 100);
  assert.equal(undo2.sheet.cards[1].fields.find((f) => f.id === 'f_stealth')?.value, 4);
  assert.deepEqual(getCyberpunkIpBalance(undo2.sheet), { totalEarned: 500, spent: 0, available: 500 });
  assert.equal(undo2.sheet.xp?.ledger.length, 1); // award entry preserved
  assert.equal(validateAjv(undo2.sheet), true, JSON.stringify(validateAjv.errors));
  assert.equal(validateSheetPayload(undo2.sheet).valid, true);

  // Nothing left to undo
  const emptyUndo = undoLastCyberpunkIpUpgrade(undo2.sheet);
  assert.equal(emptyUndo.ok, false);
  assert.equal(emptyUndo.refundedIp, 0);
  assert.equal(emptyUndo.revertedEntry, null);

  // Missing target field blocks atomic undo without refunding IP
  const orphaned: CharacterSheetState = {
    ...up1,
    cards: up1.cards.map((c) => ({ ...c, fields: c.fields.filter((f) => f.id !== 'f_stealth') })),
  };
  const orphanUndo = undoLastCyberpunkIpUpgrade(orphaned);
  assert.equal(orphanUndo.ok, false);
  assert.equal(getCyberpunkIpBalance(orphanUndo.sheet).spent, 100);
});

test('fuzzing: IP cost bounds, STAT immutability, level <= 10, atomic undo, and payload validity', () => {
  const fuzzOpts = getFuzzOptions(20261130, 150);

  fc.assert(
    fc.property(
      fc.integer({ min: -20, max: 30 }),
      fc.constantFrom<'skill_x1' | 'skill_x2' | 'role' | 'stat'>('skill_x1', 'skill_x2', 'role', 'stat'),
      (level, kind) => {
        const cost = getCyberpunkIpCost(level, kind);
        if (kind === 'stat' || level < 0 || level >= CYBERPUNK_IP_MAX_LEVEL) {
          assert.equal(cost, null);
        } else {
          const mult = kind === 'skill_x1' ? 20 : kind === 'skill_x2' ? 40 : 60;
          assert.equal(cost, (level + 1) * mult);
        }
      },
    ),
    fuzzOpts,
  );

  type Action =
    | { type: 'award'; amount: number }
    | { type: 'upgrade'; targetId: string }
    | { type: 'undo' };

  const actionArb: fc.Arbitrary<Action> = fc.oneof(
    fc.record({ type: fc.constant('award' as const), amount: fc.integer({ min: -50, max: 400 }) }),
    fc.record({
      type: fc.constant('upgrade' as const),
      targetId: fc.constantFrom('f_handgun', 'f_autofire', 'f_interface', 'f_ref', 'f_capped'),
    }),
    fc.record({ type: fc.constant('undo' as const) }),
  );

  fc.assert(
    fc.property(fc.array(actionArb, { minLength: 1, maxLength: 30 }), (actions) => {
      let sheet = makeTestCyberpunkSheet();
      const snapStat = sheet.cards[0].fields[0].value;
      for (const act of actions) {
        const before = sheet;
        if (act.type === 'award') {
          sheet = awardCyberpunkIp(sheet, act.amount).sheet;
        } else if (act.type === 'upgrade') {
          const res = applyCyberpunkIpUpgrade(sheet, act.targetId);
          if (res.ok && res.trait) {
            const undone = undoLastCyberpunkIpUpgrade(res.sheet);
            assert.equal(undone.ok, true);
            assert.equal(undone.refundedIp, res.cost);
            assert.deepEqual(getCyberpunkIpBalance(undone.sheet), getCyberpunkIpBalance(before));
          }
          sheet = res.sheet;
        } else {
          sheet = undoLastCyberpunkIpUpgrade(sheet).sheet;
        }
        const bal = getCyberpunkIpBalance(sheet);
        assert.ok(bal.spent >= 0 && bal.spent <= bal.totalEarned);
        assert.equal(sheet.cards[0].fields[0].value, snapStat);
        for (const f of sheet.cards[1].fields) {
          assert.ok(typeof f.value === 'number' && f.value <= CYBERPUNK_IP_MAX_LEVEL);
        }
      }
      assert.equal(validateSheetPayload(sheet).valid, true);
    }),
    fuzzOpts,
  );
});

test('regression: Unicode ×2 tag, safe-integer award bound, exact fieldId precedence, and corrupted ledger/text field undo guards', () => {
  const base = makeTestCyberpunkSheet();
  const extraCard = {
    ...base,
    cards: [
      ...base.cards,
      {
        id: 'card_extra',
        tab: 'geral' as const,
        code: '//EXTRA',
        title: 'EXTRA SKILLS',
        colSpan: 1 as const,
        fields: [
          { id: 'f_uni_hint', key: 'net_tech', label: 'NET TECH', kind: 'number' as const, value: 1, hint: '×2' },
          { id: 'f_uni_lbl', key: 'pilot_sub', label: 'PILOT ×2', kind: 'number' as const, value: 0 },
          { id: 'f_mk2', key: 'rifle_mk2', label: 'RIFLE MK2', kind: 'number' as const, value: 0 },
          { id: 'f_collision_a', key: 'f_collision_b', label: 'ALIAS A', kind: 'number' as const, value: 0 },
          { id: 'f_collision_b', key: 'other_skill', label: 'TARGET B', kind: 'number' as const, value: 1 },
          { id: 'f_text_field', key: 'notes', label: 'NOTES', kind: 'text' as const, value: 'keep me' },
        ],
      },
    ],
  };

  const traits = new Map(listCyberpunkUpgradableTraits(extraCard).map((t) => [t.fieldId, t]));
  assert.equal(traits.get('f_uni_hint')?.kind, 'skill_x2');
  assert.equal(traits.get('f_uni_hint')?.cost, 80);
  assert.equal(traits.get('f_uni_lbl')?.kind, 'skill_x2');
  assert.equal(traits.get('f_uni_lbl')?.cost, 40);
  assert.equal(traits.get('f_mk2')?.kind, 'skill_x1');

  const overflow = awardCyberpunkIp(extraCard, 1e20);
  assert.equal(overflow.ok, false);
  assert.equal(getCyberpunkIpBalance(overflow.sheet).totalEarned, 0);

  const funded = awardCyberpunkIp(extraCard, 500, { id: 'aw_safe', timestamp: '2026-11-30T12:00:00Z' }).sheet;
  assert.equal(applyCyberpunkIpUpgrade(funded, '   ').ok, false);

  const upgraded = applyCyberpunkIpUpgrade(funded, 'f_collision_b', { id: 'up_prec', timestamp: '2026-11-30T12:01:00Z' });
  assert.equal(upgraded.ok, true);
  assert.equal(upgraded.trait?.fieldId, 'f_collision_b');
  assert.equal(upgraded.sheet.cards[2].fields.find((f) => f.id === 'f_collision_a')?.value, 0);
  assert.equal(upgraded.sheet.cards[2].fields.find((f) => f.id === 'f_collision_b')?.value, 2);

  // Corrupted ledger with null + NaN delta (no xpSpent) must never produce NaN spent
  const corruptedNan: CharacterSheetState = {
    ...funded,
    xp: {
      totalEarned: 500,
      spent: 40,
      ledger: [
        null as unknown as NonNullable<CharacterSheetState['xp']>['ledger'][number],
        {
          id: 'bad_nan', timestamp: '2026-11-30T12:02:00Z', kind: 'upgrade',
          delta: Number.NaN, label: 'CORRUPTED', fieldId: 'f_collision_b', fromValue: 1, toValue: 2,
        },
      ],
    },
  };
  const nanUndo = undoLastCyberpunkIpUpgrade(corruptedNan);
  assert.equal(nanUndo.ok, true);
  assert.equal(nanUndo.refundedIp, 0);
  assert.equal(Number.isNaN(getCyberpunkIpBalance(nanUndo.sheet).spent), false);

  // Undo pointing to a non-number (text) field must be rejected atomically
  const textTarget: CharacterSheetState = {
    ...funded,
    xp: {
      totalEarned: 500,
      spent: 20,
      ledger: [{
        id: 'bad_text', timestamp: '2026-11-30T12:03:00Z', kind: 'upgrade',
        delta: -20, xpSpent: 20, label: 'TEXT', fieldId: 'f_text_field', fromValue: 0, toValue: 1,
      }],
    },
  };
  const textUndo = undoLastCyberpunkIpUpgrade(textTarget);
  assert.equal(textUndo.ok, false);
  assert.equal(textTarget.cards[2].fields.find((f) => f.id === 'f_text_field')?.value, 'keep me');
});
