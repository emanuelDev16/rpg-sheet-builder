import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import fc from 'fast-check';
import { getFuzzOptions } from './fuzzConfig.ts';
import {
  addTouchstone, clampNodeCoords, computeRadialNodePosition, createCyberpunkPreset,
  createDnd5ePreset, createGenericD20Preset, createWorldOfDarknessSheet, createWorldOfDarknessV5Sheet,
  mergeSeededRelationshipMap, migrateLegacyWodSheet, moveRelationshipNode, parseAndValidateImportPayload,
  pruneOrphanEdges, RELATIONSHIP_MAP_HEIGHT, RELATIONSHIP_MAP_WIDTH, RELATIONSHIP_MAX_NODES,
  RELATIONSHIP_PC_CENTER, removeRelationshipEdge, removeRelationshipNode, seedRelationshipMapFromSheet,
  updateFieldValue, upsertRelationshipEdge, upsertRelationshipNode, validateSheetPayload,
  type RelationshipEdgeTone, type RelationshipNodeKind,
} from './sheetModel.ts';
import { getSystemAdapter } from './systems/registry.ts';

const schemaRaw = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'shared/presets/schema.v2.json'), 'utf8')) as Record<string, unknown>;
const AjvCtor = (Ajv2020 as unknown as { default?: typeof Ajv2020 }).default ?? Ajv2020;
const ajv = new AjvCtor({ allErrors: true, strict: false });
((addFormats as unknown as { default?: typeof addFormats }).default ?? addFormats)(ajv);
const validateAjv = ajv.compile(schemaRaw);

const NODE_KINDS: RelationshipNodeKind[] = ['pc', 'sire', 'touchstone', 'coterie', 'ally', 'contact', 'mawla', 'rival', 'other'];
const EDGE_TONES: RelationshipEdgeTone[] = ['bond', 'neutral', 'strain', 'hostile'];

test('schema.v2.json AJV and validateSheetPayload validate relationshipMap and reject invalid/hostile payloads', () => {
  const v5 = createWorldOfDarknessV5Sheet();
  const v20 = createWorldOfDarknessSheet();
  for (const legacy of [v5, v20]) {
    assert.equal(validateAjv(legacy), true, JSON.stringify(validateAjv.errors));
    assert.equal(validateSheetPayload(legacy).valid, true);
  }
  const validWithMap = {
    ...v5,
    relationshipMap: {
      nodes: [
        { id: 'n_pc', label: 'Helena', kind: 'pc', x: 500, y: 350 },
        { id: 'n_sire', label: 'Marius', kind: 'sire', role: 'Elder', notes: 'Prince ally', x: 200, y: 150 },
      ],
      edges: [{ id: 'e_1', sourceId: 'n_sire', targetId: 'n_pc', label: 'Sire', tone: 'neutral', directional: true }],
    },
  };
  assert.equal(validateAjv(validWithMap), true, JSON.stringify(validateAjv.errors));
  assert.equal(validateSheetPayload(validWithMap).valid, true);

  const tooMany = Array.from({ length: 41 }, (_, i) => ({ id: `n_${i}`, label: `N${i}`, kind: 'other', x: 10, y: 10 }));
  for (const bad of [
    { ...validWithMap, relationshipMap: { ...validWithMap.relationshipMap, extra: 1 } },
    { ...v5, relationshipMap: { nodes: tooMany, edges: [] } },
    { ...v5, relationshipMap: { nodes: [{ id: 'n_1', label: 'X', kind: 'pc', x: 1001, y: -1 }], edges: [] } },
  ]) {
    assert.equal(validateAjv(bad), false);
    assert.equal(validateSheetPayload(bad).valid, false);
  }
  assert.equal(validateSheetPayload({ ...v5, relationshipMap: { nodes: [{ id: 'n_1', label: 'X', kind: 'pc', x: Number.NaN, y: 10 }], edges: [] } }).valid, false);

  const hostile = { toString() { throw new Error('boom'); } };
  const hostilePayload = { ...v5, relationshipMap: { nodes: [{ id: 'n_1', label: hostile, kind: hostile, x: hostile, y: 10 }], edges: [] } };
  assert.doesNotThrow(() => validateSheetPayload(hostilePayload));
  assert.equal(validateSheetPayload(hostilePayload).valid, false);

  const protoJson = JSON.stringify(validWithMap).replace('"nodes":[', '"__proto__":{"polluted":true},"nodes":[');
  assert.equal(parseAndValidateImportPayload(protoJson).valid, false);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

test('seedRelationshipMapFromSheet idempotently seeds V5 & V20 sheets without overlapping or duplicating labels', () => {
  let v5 = addTouchstone(
    updateFieldValue(updateFieldValue(createWorldOfDarknessV5Sheet(), 'f_nome', 'Elena Vance'), 'f_sire', 'Marcus Vitel'),
    { id: 'ts_1', conviction: 'Protect the innocent', touchstone: 'Clara', notes: 'Sister' },
  );
  v5 = {
    ...v5,
    cards: [...v5.cards, {
      id: 'card_backgrounds', tab: 'geral', code: '//ANTECEDENTES', title: 'ANTECEDENTES', colSpan: 1,
      fields: [
        { id: 'f_allies', key: 'allies', label: 'Aliados (Polícia)', kind: 'number', value: 2 },
        { id: 'f_contacts', key: 'contacts', label: 'Contatos', kind: 'number', value: 1 },
        { id: 'f_mawla', key: 'mawla', label: 'Mawla', kind: 'number', value: 3 },
        { id: 'f_zero_allies', key: 'allies_zero', label: 'Aliados Zero', kind: 'number', value: 0 },
      ],
    }],
  };

  const seeded = seedRelationshipMapFromSheet(v5);
  const pc = seeded.nodes.find((n) => n.kind === 'pc');
  assert.equal(pc?.label, 'Elena Vance');
  assert.deepEqual({ x: pc?.x, y: pc?.y }, RELATIONSHIP_PC_CENTER);
  assert.equal(seeded.nodes.length, 7);
  assert.ok(seeded.nodes.some((n) => n.kind === 'sire' && n.label === 'Marcus Vitel'));
  assert.ok(seeded.nodes.some((n) => n.kind === 'touchstone' && n.label === 'Clara'));
  assert.ok(seeded.edges.some((e) => e.tone === 'bond' && e.label === 'Touchstone'));
  assert.ok(seeded.nodes.some((n) => n.kind === 'ally' && n.role === 'Rating 2'));
  assert.ok(seeded.nodes.some((n) => n.kind === 'contact') && seeded.nodes.some((n) => n.kind === 'mawla'));
  assert.equal(seeded.nodes.some((n) => n.label === 'Aliados Zero'), false);
  assert.equal(validateAjv({ ...v5, relationshipMap: seeded }), true);
  assert.deepEqual(seedRelationshipMapFromSheet({ ...v5, relationshipMap: seeded }), seeded);

  const v20Base = createWorldOfDarknessSheet();
  const v20Seeded = seedRelationshipMapFromSheet({
    ...v20Base,
    cards: [...v20Base.cards, { id: 'card_backgrounds', tab: 'geral', code: '//BG', title: 'BACKGROUNDS', colSpan: 1, fields: [
      { id: 'f_mentor', key: 'mentor', label: 'Mentor', kind: 'number', value: 2 },
      { id: 'f_adv_allies_2', key: 'allies_2', label: 'Polícia Local', kind: 'number', value: 2 },
    ] }],
  });
  assert.ok(v20Seeded.nodes.some((n) => n.kind === 'mawla' && n.label === 'Mentor'));
  assert.ok(v20Seeded.nodes.some((n) => n.kind === 'ally' && n.label === 'Polícia Local'));

  // Incremental re-seed with additional entries must never collide coordinates with existing satellites
  const sInc1 = mergeSeededRelationshipMap(createWorldOfDarknessV5Sheet());
  const sInc2 = seedRelationshipMapFromSheet(addTouchstone(addTouchstone(sInc1, { id: 't_a', conviction: 'C1', touchstone: 'T_A' }), { id: 't_b', conviction: 'C2', touchstone: 'T_B' }));
  const coordsSet = new Set(sInc2.nodes.map((n) => `${n.x},${n.y}`));
  assert.equal(coordsSet.size, sInc2.nodes.length);
});

test('immutable mutations, edge pruning on node delete, migrateLegacyWodSheet preservation, and capabilities flag', () => {
  const base = createWorldOfDarknessV5Sheet();
  const s1 = mergeSeededRelationshipMap(base);
  const baseNodes = s1.relationshipMap!.nodes.length;
  const baseEdges = s1.relationshipMap!.edges.length;
  assert.equal(base.relationshipMap, undefined);
  assert.ok(baseNodes >= 1);

  const s2 = upsertRelationshipNode(s1, { id: 'n_rival', label: 'Theo', kind: 'rival', x: 1500, y: -20 });
  const rival = s2.relationshipMap?.nodes.find((n) => n.id === 'n_rival');
  assert.deepEqual({ x: rival?.x, y: rival?.y }, { x: 1000, y: 0 });
  const s3 = upsertRelationshipEdge(s2, { id: 'e_r', sourceId: s2.relationshipMap!.nodes[0].id, targetId: 'n_rival', label: 'Feud', tone: 'hostile' });
  const s4 = moveRelationshipNode(s3, 'n_rival', 220, 180);
  assert.equal(s4.relationshipMap?.nodes.find((n) => n.id === 'n_rival')?.x, 220);

  const s5 = removeRelationshipNode(s4, 'n_rival');
  assert.equal(s5.relationshipMap?.nodes.length, baseNodes);
  assert.equal(s5.relationshipMap?.edges.length, baseEdges);
  assert.equal(removeRelationshipEdge(s4, 'e_r').relationshipMap?.edges.length, baseEdges);

  assert.equal(migrateLegacyWodSheet(base, { storage: null }).relationshipMap, undefined);
  assert.equal(migrateLegacyWodSheet({ ...base, relationshipMap: null as unknown as undefined }, { storage: null }).relationshipMap, undefined);
  assert.equal(migrateLegacyWodSheet(s4, { storage: null }).relationshipMap?.nodes.length, baseNodes + 1);
  assert.equal(pruneOrphanEdges({ nodes: [], edges: s4.relationshipMap!.edges }).edges.length, 0);

  // Blank id/label are ignored; overlong node/edge strings are truncated to pass schema validation
  assert.equal(upsertRelationshipNode(s1, { id: '  ', label: 'X', kind: 'ally', x: 10, y: 10 }).relationshipMap?.nodes.length, baseNodes);
  assert.equal(upsertRelationshipEdge(s4, { id: 'e_b', sourceId: s4.relationshipMap!.nodes[0].id, targetId: 'n_rival', label: '  ', tone: 'neutral' }).relationshipMap?.edges.length, baseEdges + 1);
  const longUpsert = upsertRelationshipEdge(
    upsertRelationshipNode(s1, { id: 'n_long', label: 'L'.repeat(120), kind: 'ally', role: 'R'.repeat(120), notes: 'N'.repeat(400), x: 50, y: 50 }),
    { id: 'e_long', sourceId: s1.relationshipMap!.nodes[0].id, targetId: 'n_long', label: 'E'.repeat(100), tone: 'bond' },
  );
  assert.equal(validateSheetPayload(longUpsert).valid, true);

  assert.equal(getSystemAdapter(createWorldOfDarknessV5Sheet()).capabilities.supportsRelationshipMap, true);
  assert.equal(getSystemAdapter(createWorldOfDarknessSheet()).capabilities.supportsRelationshipMap, true);
  assert.equal(getSystemAdapter(createDnd5ePreset()).capabilities.supportsRelationshipMap, false);
  assert.equal(getSystemAdapter(createCyberpunkPreset()).capabilities.supportsRelationshipMap, false);
  assert.equal(getSystemAdapter(createGenericD20Preset()).capabilities.supportsRelationshipMap, false);
});

test('fast-check properties for clampNodeCoords, computeRadialNodePosition, and validateSheetPayload', () => {
  const fuzzOpts = getFuzzOptions(20261203, 100);
  fc.assert(fc.property(fc.double(), fc.double(), (x, y) => {
    const c = clampNodeCoords(x, y);
    assert.ok(Number.isFinite(c.x) && c.x >= 0 && c.x <= RELATIONSHIP_MAP_WIDTH);
    assert.ok(Number.isFinite(c.y) && c.y >= 0 && c.y <= RELATIONSHIP_MAP_HEIGHT);
  }), fuzzOpts);
  fc.assert(fc.property(fc.integer({ min: 1, max: RELATIONSHIP_MAX_NODES - 1 }), (total) => {
    const coords = new Set<string>();
    for (let i = 0; i < total; i += 1) {
      const pos = computeRadialNodePosition(i, total);
      assert.ok(pos.x >= 100 && pos.x <= 900 && pos.y >= 100 && pos.y <= 600);
      coords.add(`${pos.x},${pos.y}`);
    }
    assert.equal(coords.size, total);
  }), fuzzOpts);
  const v5 = createWorldOfDarknessV5Sheet();
  fc.assert(fc.property(
    fc.array(fc.record({ id: fc.string({ minLength: 1, maxLength: 12 }), label: fc.string({ minLength: 1, maxLength: 20 }), kind: fc.constantFrom(...NODE_KINDS), x: fc.integer({ min: 0, max: RELATIONSHIP_MAP_WIDTH }), y: fc.integer({ min: 0, max: RELATIONSHIP_MAP_HEIGHT }) }), { maxLength: 10 }),
    fc.constantFrom(...EDGE_TONES),
    (nodes, tone) => {
      const edges = nodes.length >= 2 ? [{ id: 'e1', sourceId: nodes[0].id, targetId: nodes[1].id, label: 'Link', tone }] : [];
      const res = validateSheetPayload({ ...v5, relationshipMap: { nodes, edges } });
      assert.equal(res.valid, true, res.errors.join('; '));
    },
  ), fuzzOpts);
  fc.assert(fc.property(fc.anything(), (payload) => {
    assert.doesNotThrow(() => validateSheetPayload({ ...v5, relationshipMap: payload }));
  }), fuzzOpts);
});
