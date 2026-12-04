import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPaperSheetModel,
  detectPaperSheetLayout,
  resolvePaperCharacterName,
  resolvePrintTitleCharacterName,
} from './paperSheetModel.ts';
import {
  adjustSheetHumanityStains,
  adjustV20HealthDamage,
  adjustV5WillpowerDamage,
  createBlankSheet,
  createCyberpunkPreset,
  createDnd5ePreset,
  createGenericD20Preset,
  createWorldOfDarknessSheet,
  createWorldOfDarknessV5Sheet,
} from './sheetModel.ts';

test('detectPaperSheetLayout classifies wod-v5, wod-v20, dnd5e, cyberpunk, and generic correctly', () => {
  assert.equal(detectPaperSheetLayout(createWorldOfDarknessV5Sheet()), 'wod-v5');
  assert.equal(detectPaperSheetLayout(createWorldOfDarknessSheet()), 'wod-v20');
  assert.equal(detectPaperSheetLayout(createDnd5ePreset()), 'dnd5e');
  assert.equal(detectPaperSheetLayout(createCyberpunkPreset()), 'cyberpunk');
  assert.equal(detectPaperSheetLayout(createGenericD20Preset()), 'generic');
  assert.equal(detectPaperSheetLayout(createBlankSheet()), 'generic');
});

test('buildPaperSheetModel builds complete 2-page WoD V5 layout across all tabs and preserves custom labels & cards', () => {
  let v5 = createWorldOfDarknessV5Sheet();
  v5 = adjustSheetHumanityStains(v5, 2).sheet;
  v5 = adjustV5WillpowerDamage(v5, 'aggravated', 1);
  v5 = adjustV5WillpowerDamage(v5, 'superficial', 4);
  v5 = {
    ...v5,
    cards: [
      ...v5.cards.map((card) => {
        if (card.id === 'card_identidade') {
          return {
            ...card,
            fields: [
              ...card.fields.map((f) =>
                f.id === 'f_blood_potency'
                  ? { id: 'f_blood_potency', key: 'blood_potency', label: 'BLOOD_POTENCY', kind: 'number' as const, value: 3, max: 10 }
                  : f,
              ),
              { id: 'f_custom_alias', key: 'custom_alias', label: 'Codinome Secreto', kind: 'text' as const, value: 'Sombra do Cais' },
            ],
          };
        }
        if (card.id === 'card_skills') {
          return {
            ...card,
            fields: card.fields.map((f) =>
              f.key === 'subterfuge' ? { ...f, label: 'Lábia Customizada', hint: 'Seduction' } : f,
            ),
          };
        }
        return card;
      }),
      {
        id: 'card_custom_p2',
        tab: 'magias',
        code: '//REDE_CONTATOS',
        title: 'Rede de Informantes',
        colSpan: 1,
        fields: [
          { id: 'f_custom_contato', key: 'informante', label: 'Contato Principal', kind: 'text', value: 'Corvo' },
        ],
      },
    ],
    xp: {
      totalEarned: 25,
      spent: 10,
      ledger: [
        { id: 'xp_1', timestamp: '2026-11-24T12:00:00Z', kind: 'award', delta: 25, label: 'Sessão 1' },
        { id: 'xp_2', timestamp: '2026-11-24T13:00:00Z', kind: 'upgrade', delta: -10, xpSpent: 10, label: 'Dominação 3' },
      ],
    },
  };

  const model = buildPaperSheetModel(v5, 'pt-BR');
  assert.equal(model.layout, 'wod-v5');
  assert.equal(model.pageCount, 2);
  assert.ok(model.wodV5);

  const { page1, page2 } = model.wodV5;
  assert.equal(page1.header3x3.length, 9);
  assert.equal(page1.attributes3x3.length, 3);
  assert.equal(page1.skills3Col.length, 3);
  assert.equal(page1.skills3Col.reduce((acc, g) => acc + g.items.length, 0), 27);

  const subterfuge = page1.skills3Col.flatMap((g) => g.items).find((s) => s.key === 'subterfuge');
  assert.equal(subterfuge?.label, 'Lábia Customizada');
  assert.equal(subterfuge?.specialty, 'Seduction');

  assert.match(page1.middleStrip3Col.bane.severityBadge, /SEVERIDADE 3/);
  assert.equal(page1.disciplines.length, 6);
  assert.equal(page1.disciplines.filter((d) => d.label.length > 0).length, 2);
  assert.equal(page1.disciplines[0].slots.length, 5);
  assert.equal(page1.vitalColumn.willpower.badge, 'IMPAIRED (-2)');
  assert.equal(page1.vitalColumn.bloodPotency.level, 3);
  assert.equal(page1.vitalColumn.bloodPotency.stats.length, 6);

  // Page 2 extracts Tab 2/3 & preserves custom fields/cards
  assert.equal(page2.touchstones.items.length, 1);
  assert.equal(page2.meritsFlaws.items.length, 2);
  assert.equal(page2.havens.items.length, 1);
  assert.equal(page2.xpSummary.available, 15);
  assert.equal(page2.xpSummary.recentEntries.length, 2);
  assert.ok(page2.notes.some((n) => n.value.includes('Elysium')));
  assert.ok(page2.extraCards.some((c) => c.id === 'card_custom_p2' && c.title === 'Rede de Informantes'));
  assert.ok(
    page2.extraCards.some((c) => c.fields.some((f) => f.id === 'f_custom_alias' && f.value === 'Sombra do Cais')),
  );
});

test('buildPaperSheetModel builds 2-page WoD V20 layout without touchstones and with 7 health levels', () => {
  let v20 = createWorldOfDarknessSheet();
  v20 = adjustV20HealthDamage(v20, 'f_health', 'aggravated', 1);
  v20 = adjustV20HealthDamage(v20, 'f_health', 'lethal', 1);
  v20 = adjustV20HealthDamage(v20, 'f_health', 'bashing', 1);

  const model = buildPaperSheetModel(v20, 'en');
  assert.equal(model.layout, 'wod-v20');
  assert.equal(model.pageCount, 2);
  assert.ok(model.wodV20);

  const { page1, page2 } = model.wodV20;
  assert.equal(page1.header3x3.length, 9);
  assert.equal(page1.abilities3Col.map((c) => c.id).join(','), 'talents,skills,knowledges');
  assert.equal(page1.abilities3Col.reduce((acc, g) => acc + g.items.length, 0), 30);
  assert.equal(page1.advantages3Col.virtues.items.length, 3);
  assert.equal(page1.bottom3Col.health.levels.length, 7);
  assert.equal(page1.bottom3Col.health.levels[0].box.symbol, '*');
  assert.equal(page1.bottom3Col.health.levels[1].box.symbol, 'X');
  assert.equal(page1.bottom3Col.health.levels[2].box.symbol, '/');
  assert.equal(page1.bottom3Col.bloodPool.maxPerTurn, 1);
  assert.ok(page2.powersRituals.length > 0);
  assert.ok(page2.combatEquipment.some((f) => f.table && f.table.rows.length > 0));
});

test('buildPaperSheetModel builds 3-page D&D 5e with spellcasting and 2-page without spellcasting', () => {
  const dnd = createDnd5ePreset();
  const fullModel = buildPaperSheetModel(dnd, 'es');
  assert.equal(fullModel.layout, 'dnd5e');
  assert.equal(fullModel.pageCount, 3);
  assert.ok(fullModel.dnd5e?.page3);
  assert.equal(fullModel.dnd5e?.page1.col1.abilities.length, 6);
  assert.equal(fullModel.dnd5e?.page1.col1.skills18.length, 18);
  assert.equal(fullModel.dnd5e?.page1.col2.deathSaves.successes, 0);
  assert.equal(fullModel.dnd5e?.page3?.slots.length, 2);

  const customDnd = {
    ...dnd,
    dnd5eState: {
      ...dnd.dnd5eState!,
      level: 9,
      inspiration: false,
      tempHp: 12,
      hitDice: { die: 'd12' as const, current: 7, max: 9 },
      deathSaves: { successes: 2, failures: 1 },
      saveProficiencies: { str: false, dex: true, con: true, int: false, wis: true, cha: false },
      skillProficiencies: {
        ...dnd.dnd5eState!.skillProficiencies,
        perception: 'expertise' as const,
        stealth: 'proficient' as const,
      },
      spellcasting: {
        ability: 'wis' as const,
        slots: dnd.dnd5eState!.spellcasting.slots.map((s) =>
          s.level === 1 ? { level: 1, max: 4, used: 2 } : s.level === 3 ? { level: 3, max: 2, used: 1 } : s,
        ),
      },
    },
  };
  const customModel = buildPaperSheetModel(customDnd, 'pt-BR');
  assert.equal(customModel.dnd5e?.page1.identityBanner.proficiencyBonus, '+4');
  assert.equal(customModel.dnd5e?.page1.col1.passivePerception, 19); // 10 + 1(wis) + 2*4(PB)
  assert.equal(customModel.dnd5e?.page1.col1.skills18.find((s) => s.key === 'perception')?.proficiency, 'expertise');
  assert.equal(customModel.dnd5e?.page1.col1.savingThrows.find((s) => s.key === 'wisdom')?.proficient, true);
  assert.equal(customModel.dnd5e?.page1.col2.hitPoints.temp, '12');
  assert.equal(customModel.dnd5e?.page1.col2.hitDice.current, 7);
  assert.deepEqual(customModel.dnd5e?.page1.col2.deathSaves, { successes: 2, failures: 1 });
  assert.equal(customModel.dnd5e?.page1.col3.inspiration, false);
  assert.equal(customModel.dnd5e?.page3?.spellDc, '13'); // 8 + 4 + 1
  assert.equal(customModel.dnd5e?.page3?.spellAtk, '+5'); // 4 + 1
  assert.equal(customModel.dnd5e?.page3?.slots.length, 3);

  // Strip spellcasting cards -> conditional Page 3 disappears
  const martialOnly = {
    ...dnd,
    cards: dnd.cards.filter((c) => c.id !== 'card_arcano' && c.id !== 'card_grimorio'),
  };
  const twoPageModel = buildPaperSheetModel(martialOnly, 'en');
  assert.equal(twoPageModel.pageCount, 2);
  assert.equal(twoPageModel.dnd5e?.page3, null);
});

test('buildPaperSheetModel builds 2-page Cyberpunk NET//RUNNER dossier across pt-BR, en, and es with zero data loss', () => {
  const baseCyber = createCyberpunkPreset();
  const customCyber = {
    ...baseCyber,
    characterName: 'ZERO_K · NETRUNNER',
    cards: [
      ...baseCyber.cards.map((card) => {
        if (card.id === 'card_identidade') {
          return {
            ...card,
            fields: [
              ...card.fields,
              { id: 'f_handle', key: 'handle', label: 'Handle', kind: 'text' as const, value: 'ZERO_K' },
              { id: 'f_fixer', key: 'fixer', label: 'Fixer', kind: 'text' as const, value: 'Dakota Smith' },
            ],
          };
        }
        if (card.id === 'card_combate') {
          return {
            ...card,
            fields: card.fields.map((f) => (f.key === 'pv' ? { ...f, value: 5, max: 12 } : f)),
          };
        }
        return card;
      }),
      {
        id: 'card_skills',
        tab: 'geral' as const,
        code: '//PERÍCIAS',
        title: 'PERÍCIAS NET//RUNNER',
        colSpan: 1 as const,
        fields: [
          { id: 'f_sk_handgun', key: 'handgun', label: 'Armas Curtas', kind: 'number' as const, value: 6 },
          { id: 'f_sk_stealth', key: 'stealth', label: 'Furtividade', kind: 'number' as const, value: 4 },
          { id: 'f_sk_tech', key: 'cybertech', label: 'Cibertecnologia', kind: 'number' as const, value: 5 },
        ],
      },
      {
        id: 'card_xp_custom',
        tab: 'xp' as const,
        code: '//DECK',
        title: 'Hardware Extra',
        colSpan: 2 as const,
        fields: [{ id: 'f_deck', key: 'deck', label: 'Cyberdeck', kind: 'text' as const, value: 'Raven Microcyb' }],
      },
    ],
    cyberpunkState: {
      armor: { head: { sp: 7, maxSp: 11 }, body: { sp: 9, maxSp: 11 } },
      humanity: { current: 24, max: 60, baseEmp: 6 },
      cyberware: [
        { id: 'cw_1', name: 'Interface Neural', slot: 'neural', humanityLoss: 14, notes: 'Link direto' },
        { id: 'cw_2', name: 'Kiroshi Ótico', slot: 'optic', humanityLoss: 22 },
      ],
      weapons: [
        {
          id: 'wpn_1',
          name: 'Pistola Pesada Tática',
          skillKey: 'handgun',
          damageFormula: '3d6',
          rof: 2,
          ammoCurrent: 5,
          ammoMax: 8,
          notes: 'Smartlink',
        },
        {
          id: 'wpn_2',
          name: 'Submetralhadora Militech',
          skillKey: 'shoulder_arms',
          damageFormula: '2d6',
          rof: 1,
          ammoCurrent: 12,
          ammoMax: 30,
        },
      ],
      criticalInjuries: [
        { id: 'inj_1', name: 'Braço Quebrado', effect: '-2 em ações', treated: false },
        { id: 'inj_2', name: 'Costela Trincada', effect: '-1 em movimento', treated: true },
      ],
    },
  };

  const ptModel = buildPaperSheetModel(customCyber, 'pt-BR');
  assert.equal(ptModel.layout, 'cyberpunk');
  assert.equal(ptModel.pageCount, 2);
  assert.equal(ptModel.sheetSubtitle, '// NET//RUNNER_DOSSIER');
  assert.equal(ptModel.wodV5, undefined);
  assert.equal(ptModel.wodV20, undefined);
  assert.equal(ptModel.dnd5e, undefined);
  assert.ok(ptModel.cyberpunk);

  const { page1, page2 } = ptModel.cyberpunk;
  assert.equal(page1.headerTag, '// NET//RUNNER_DOSSIER');
  assert.equal(page1.identityBanner.characterName, 'Kaelen Vance');
  assert.equal(page1.identityBanner.role, 'Vanguarda Tática');
  assert.equal(page1.identityBanner.handle, 'ZERO_K');
  assert.equal(page1.identityBanner.hp.summary, '5/12');
  assert.equal(page1.identityBanner.woundState.status, 'serious');
  assert.equal(page1.identityBanner.woundState.penalty, 2);
  assert.equal(page1.identityBanner.woundState.label, 'GRAVEMENTE FERIDO (-2)');
  assert.equal(page1.identityBanner.humanity.effectiveEmp, 2);
  assert.equal(page1.identityBanner.humanity.cyberpsychosisRisk, true);
  assert.equal(page1.identityBanner.humanity.totalLoss, 36);
  assert.ok(page1.stats.some((s) => s.key === 'forca' && s.value === '8'));
  assert.equal(page1.armor.head.label, 'SP CABEÇA');
  assert.equal(page1.armor.head.summary, '7/11');
  assert.equal(page1.armor.body.label, 'SP CORPO');
  assert.equal(page1.armor.body.summary, '9/11');
  assert.equal(page1.weapons.length, 2);
  assert.equal(page1.weapons[0].rof, 2);
  assert.equal(page1.weapons[0].ammoSummary, '5/8');
  assert.equal(page1.skillColumns.length, 2);
  assert.ok(page1.skillColumns.flatMap((c) => c.items).some((i) => i.key === 'handgun' && i.value === '6'));

  assert.equal(page2.cyberware.length, 2);
  assert.equal(page2.cyberware[0].slot, 'neural');
  assert.equal(page2.cyberware[0].humanityLoss, 14);
  assert.equal(page2.cyberware[0].notes, 'Link direto');
  assert.equal(page2.criticalInjuries.length, 2);
  assert.equal(page2.criticalInjuries[0].statusLabel, 'ATIVO');
  assert.equal(page2.criticalInjuries[1].statusLabel, 'TRATADO');
  assert.ok(page2.equipment.some((f) => f.key === 'mochila'));
  assert.ok(page2.notes.some((n) => n.value.includes('Setor 04')));
  assert.ok(page2.extraCards.some((c) => c.id === 'card_xp_custom'));
  assert.ok(page2.extraCards.some((c) => c.fields.some((f) => f.id === 'f_fixer' && f.value === 'Dakota Smith')));

  const mortalCyber = {
    ...customCyber,
    cards: customCyber.cards.map((card) =>
      card.id === 'card_combate'
        ? { ...card, fields: card.fields.map((f) => (f.key === 'pv' ? { ...f, value: 0, max: 12 } : f)) }
        : card,
    ),
  };
  const enModel = buildPaperSheetModel(mortalCyber, 'en');
  assert.equal(enModel.cyberpunk?.page1.identityBanner.woundState.status, 'mortal');
  assert.equal(enModel.cyberpunk?.page1.identityBanner.woundState.penalty, 4);
  assert.equal(enModel.cyberpunk?.page1.identityBanner.woundState.label, 'MORTALLY WOUNDED (-4)');
  assert.equal(enModel.cyberpunk?.page1.armor.head.label, 'HEAD SP');
  assert.equal(enModel.cyberpunk?.page2.criticalInjuries[0].statusLabel, 'ACTIVE');
  assert.equal(enModel.cyberpunk?.page2.criticalInjuries[1].statusLabel, 'TREATED');

  const esModel = buildPaperSheetModel(customCyber, 'es');
  assert.equal(esModel.cyberpunk?.page1.identityBanner.woundState.label, 'GRAVEMENTE HERIDO (-2)');
  assert.equal(esModel.cyberpunk?.page1.armor.body.label, 'SP CUERPO');
  assert.equal(esModel.cyberpunk?.page2.criticalInjuries[0].statusLabel, 'ACTIVA');
  assert.equal(esModel.cyberpunk?.page2.criticalInjuries[1].statusLabel, 'TRATADA');

  // Regression: placeholder root name must not leak into handle, and hostile objects must not throw
  const hostileFieldVal = { toString: 1 } as unknown as string;
  const hardenedCyber = {
    ...baseCyber,
    characterName: 'NOVO PERSONAGEM',
    cards: baseCyber.cards.map((card) => {
      if (card.id === 'card_identidade') {
        return {
          ...card,
          fields: card.fields.map((f) => (f.key === 'arquetipo' ? { ...f, value: hostileFieldVal } : f)),
        };
      }
      if (card.id === 'card_notas') {
        return {
          ...card,
          fields: card.fields.map((f) => ({ ...f, value: hostileFieldVal })),
        };
      }
      return card;
    }),
  };
  const hardenedModel = buildPaperSheetModel(hardenedCyber, 'pt-BR');
  assert.equal(hardenedModel.cyberpunk?.page1.identityBanner.handle, 'Kaelen Vance');
  assert.equal(hardenedModel.cyberpunk?.page1.identityBanner.role, '');
  assert.equal(hardenedModel.cyberpunk?.page2.notes[0]?.value, '');
});

test('buildPaperSheetModel builds generic multi-page layout for Default and Blank across locales', () => {
  const enDefault = buildPaperSheetModel(createGenericD20Preset(), 'en');
  assert.equal(enDefault.layout, 'generic');
  assert.equal(enDefault.pageCount, 2);
  assert.equal(enDefault.labels.xpSection, 'EXPERIENCE');

  const blank = buildPaperSheetModel(createBlankSheet(), 'es');
  assert.equal(blank.layout, 'generic');
  assert.equal(blank.pageCount, 1);
  assert.equal(blank.labels.notes, 'BIOGRAFÍA Y NOTAS');
});

test('buildPaperSheetModel enforces V5 27 skills, 6 discipline slots, real character name priority, and strict system separation', () => {
  const baseV5 = createWorldOfDarknessV5Sheet();
  const renamedV5 = {
    ...baseV5,
    characterName: 'NOVO PERSONAGEM',
    cards: baseV5.cards.map((c) => {
      if (c.id === 'card_identidade') {
        return {
          ...c,
          fields: c.fields.map((f) => (f.key === 'character_name' ? { ...f, value: 'Elena Moretti' } : f)),
        };
      }
      if (c.id === 'card_skills') {
        return {
          ...c,
          fields: c.fields.filter((f) => f.key === 'brawl'),
        };
      }
      return c;
    }),
  };

  assert.equal(resolvePaperCharacterName(renamedV5), 'Elena Moretti');
  assert.equal(resolvePrintTitleCharacterName(renamedV5), 'Elena Moretti');

  const v5Model = buildPaperSheetModel(renamedV5, 'pt-BR');
  assert.equal(v5Model.characterName, 'Elena Moretti');
  assert.equal(v5Model.sheetTitle, 'VAMPIRO · A MÁSCARA');
  assert.deepEqual(
    v5Model.wodV5?.page1.header3x3.map((c) => c.key),
    ['character_name', 'ambition', 'clan', 'concept', 'desire', 'generation', 'chronicle', 'predator_type', 'sire'],
  );
  assert.deepEqual(
    v5Model.wodV5?.page1.skills3Col.map((g) => g.items.length),
    [9, 9, 9],
  );
  assert.equal(v5Model.wodV5?.page1.disciplines.length, 6);
  for (const disc of v5Model.wodV5?.page1.disciplines ?? []) {
    assert.equal(disc.slots.length, 5);
  }
  assert.equal(v5Model.wodV5?.page1.middleStrip3Col.chronicleTenets.length, 3);
  assert.equal(v5Model.wodV5?.page1.middleStrip3Col.convictionsSummary.length, 3);
  assert.ok(v5Model.wodV5?.page1.vitalColumn.resonance.label);
  assert.ok(v5Model.wodV5?.page1.vitalColumn.hunting.label);
  assert.equal(v5Model.wodV20, undefined);
  assert.equal(v5Model.dnd5e, undefined);

  const dndPt = buildPaperSheetModel(createDnd5ePreset(), 'pt-BR');
  assert.deepEqual(
    dndPt.dnd5e?.page1.col3.currency.map((c) => c.code),
    ['PC', 'PP', 'PE', 'PO', 'PL'],
  );
  assert.equal(dndPt.wodV5, undefined);
  assert.equal(dndPt.wodV20, undefined);
});

test('buildPaperSheetModel extracts relationshipMap on WoD V5/V20, prunes orphan edges, and omits when empty or non-WoD', () => {
  const sampleMap = {
    nodes: [
      { id: 'n_pc', label: 'Elena Moretti', kind: 'pc' as const, role: 'Progenie', notes: 'PC central', x: 500, y: 350 },
      { id: 'n_sire', label: 'Darius Thorne', kind: 'sire' as const, role: 'Senhor Ventrue', notes: 'Exige tributo mensal', x: 1400, y: -50 },
    ],
    edges: [
      { id: 'e_1', sourceId: 'n_sire', targetId: 'n_pc', label: 'Dívida de Sangue', tone: 'strain' as const, directional: true },
      { id: 'e_orphan', sourceId: 'n_pc', targetId: 'missing_node', label: 'Órfão', tone: 'hostile' as const },
    ],
  };

  // V5 empty & undefined preserve 2-page layout
  const v5Empty = buildPaperSheetModel({ ...createWorldOfDarknessV5Sheet(), relationshipMap: { nodes: [], edges: [] } }, 'pt-BR');
  assert.equal(v5Empty.pageCount, 2);
  assert.equal(v5Empty.wodV5?.relationshipMap, undefined);

  const v5Undef = buildPaperSheetModel(createWorldOfDarknessV5Sheet(), 'en');
  assert.equal(v5Undef.pageCount, 2);
  assert.equal(v5Undef.wodV5?.relationshipMap, undefined);

  // V5 populated -> 3 pages, clamped coords, orphan edge pruned
  const v5Pop = buildPaperSheetModel({ ...createWorldOfDarknessV5Sheet(), relationshipMap: sampleMap }, 'pt-BR');
  assert.equal(v5Pop.pageCount, 3);
  assert.equal(v5Pop.wodV5?.relationshipMap?.nodes.length, 2);
  assert.equal(v5Pop.wodV5?.relationshipMap?.edges.length, 1);
  assert.equal(v5Pop.wodV5?.relationshipMap?.nodes[1].x, 1000);
  assert.equal(v5Pop.wodV5?.relationshipMap?.nodes[1].y, 0);
  assert.equal(v5Pop.wodV5?.relationshipMap?.nodes[1].role, 'Senhor Ventrue');
  assert.equal(v5Pop.wodV5?.relationshipMap?.nodes[1].notes, 'Exige tributo mensal');

  // V20 empty vs populated
  const v20Empty = buildPaperSheetModel({ ...createWorldOfDarknessSheet(), relationshipMap: { nodes: [], edges: [] } }, 'en');
  assert.equal(v20Empty.pageCount, 2);
  assert.equal(v20Empty.wodV20?.relationshipMap, undefined);

  const v20Pop = buildPaperSheetModel({ ...createWorldOfDarknessSheet(), relationshipMap: sampleMap }, 'en');
  assert.equal(v20Pop.pageCount, 3);
  assert.equal(v20Pop.wodV20?.relationshipMap?.nodes.length, 2);
  assert.equal(v20Pop.wodV20?.relationshipMap?.edges[0].label, 'Dívida de Sangue');

  // Non-WoD presets ignore relationshipMap
  const dnd = buildPaperSheetModel({ ...createDnd5ePreset(), relationshipMap: sampleMap }, 'en');
  assert.equal(dnd.wodV5, undefined);
  assert.equal(dnd.wodV20, undefined);
  assert.equal(dnd.pageCount, 3);

  const cyber = buildPaperSheetModel({ ...createCyberpunkPreset(), relationshipMap: sampleMap }, 'en');
  assert.equal(cyber.pageCount, 2);

  const generic = buildPaperSheetModel({ ...createGenericD20Preset(), relationshipMap: sampleMap }, 'en');
  assert.equal(generic.wodV5, undefined);
  assert.equal(generic.wodV20, undefined);

  // Null/malformed edges do not crash, and >40 nodes / >80 edges are capped cleanly
  const oversizedNodes = Array.from({ length: 45 }, (_, idx) => ({
    id: `n_${idx}`,
    label: `NPC ${idx}`,
    kind: 'ally' as const,
    x: 500,
    y: 350,
  }));
  const cappedModel = buildPaperSheetModel(
    {
      ...createWorldOfDarknessV5Sheet(),
      relationshipMap: {
        nodes: oversizedNodes,
        edges: [null as unknown as typeof sampleMap.edges[number], ...sampleMap.edges],
      },
    },
    'en',
  );
  assert.equal(cappedModel.wodV5?.relationshipMap?.nodes.length, 40);
  assert.equal(cappedModel.wodV5?.relationshipMap?.edges.length, 0);
});
