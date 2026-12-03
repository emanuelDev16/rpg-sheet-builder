import { normalizeRulePreset } from './formula.ts';
import type { AppLanguage } from './i18n.ts';
import { findClanByIdOrName, getClansForEdition } from './wodClansDisciplinesCatalog.ts';
import { createDefaultDnd5eSlots, createDefaultDnd5eState } from './dnd5eRules.ts';
import { createDefaultDnd5eProgression } from './dnd5eProgression.ts';
import { createDefaultCyberpunkState } from './cyberpunkRules.ts';
import {
  getOrCreateDeviceId,
  nowIsoUtc,
  WOD_V5_ATTRIBUTE_SPECS,
  WOD_V5_IDENTITY_SPECS,
  type CharacterSheetState,
  type NewSheetIdentityInput,
  type SheetCard,
  type SheetField,
  type SystemId,
  type WodClanPreset,
  type WodEdition,
  type XpRulePreset,
} from './sheetTypes.ts';
import { getBloodPoolMaxByGeneration } from './wodSheetMutations.ts';

export function createWorldOfDarknessSheet(): CharacterSheetState {
  return {
    id: 'sheet_wod',
    systemId: 'wod',
    systemName: 'WORLD OF DARKNESS // STORYTELLER',
    systemCode: '/SYS: WORLD OF DARKNESS · d10 STORYTELLER',
    characterName: 'JULIAN CROSS · NEONATE (VENTRUE)',
    revision: 1,
    updatedAt: nowIsoUtc(),
    deviceId: getOrCreateDeviceId(),
    rulePreset: 'storyteller-v20',
    xpRulePreset: 'storyteller-v20',
    bloodPool: 10,
    virtues: { conscience: 3, selfControl: 3, courage: 4 },
    cards: [
      {
        id: 'card_identidade',
        tab: 'geral',
        code: '//CHRONICLE_ID',
        title: 'IDENTITY & LINEAGE',
        colSpan: 2,
        fields: [
          {
            id: 'f_nome',
            key: 'character_name',
            label: 'NAME',
            kind: 'text',
            value: 'Julian Cross',
          },
          {
            id: 'f_clan',
            key: 'clan',
            label: 'CLAN / FACTION',
            kind: 'text',
            value: 'Ventrue',
          },
          {
            id: 'f_generation',
            key: 'generation',
            label: 'GENERATION',
            kind: 'number',
            value: 10,
          },
          {
            id: 'f_blood_potency',
            key: 'blood_potency',
            label: 'BLOOD_POTENCY',
            kind: 'calculated',
            formula: 'max(1, 13 - generation)',
            showPlus: false,
          },
          { id: 'f_concept', key: 'concept', label: 'CONCEPT', kind: 'text', value: 'Corporate Fixer' },
          { id: 'f_sire', key: 'sire', label: 'SIRE', kind: 'text', value: 'Helena Vance' },
          { id: 'f_chronicle', key: 'chronicle', label: 'CHRONICLE', kind: 'text', value: 'Nocturne Harbor' },
          { id: 'f_nature', key: 'nature', label: 'NATURE', kind: 'text', value: 'Director' },
          { id: 'f_demeanor', key: 'demeanor', label: 'DEMEANOR', kind: 'text', value: 'Architect' },
          {
            id: 'f_clan_weakness',
            key: 'clan_weakness',
            label: 'CLAN WEAKNESS',
            kind: 'text',
            value: 'Refined Palate (Specific Vessel Type)',
          },
        ],
      },
      {
        id: 'card_atributos',
        tab: 'geral',
        code: '//ATTRIBUTES',
        title: 'PHYSICAL · SOCIAL · MENTAL',
        colSpan: 1,
        fields: [
          { id: 'f_strength', key: 'strength', label: 'STRENGTH', kind: 'number', attributeGroup: 'physical', value: 3 },
          { id: 'f_dexterity', key: 'dexterity', label: 'DEXTERITY', kind: 'number', attributeGroup: 'physical', value: 4 },
          { id: 'f_stamina', key: 'stamina', label: 'STAMINA', kind: 'number', attributeGroup: 'physical', value: 3 },
          { id: 'f_charisma', key: 'charisma', label: 'CHARISMA', kind: 'number', attributeGroup: 'social', value: 3 },
          { id: 'f_manipulation', key: 'manipulation', label: 'MANIPULATION', kind: 'number', attributeGroup: 'social', value: 4 },
          { id: 'f_appearance', key: 'appearance', label: 'APPEARANCE', kind: 'number', attributeGroup: 'social', value: 3 },
          { id: 'f_perception', key: 'perception', label: 'PERCEPTION', kind: 'number', attributeGroup: 'mental', value: 3 },
          { id: 'f_intelligence', key: 'intelligence', label: 'INTELLIGENCE', kind: 'number', attributeGroup: 'mental', value: 3 },
          { id: 'f_wits', key: 'wits', label: 'WITS', kind: 'number', attributeGroup: 'mental', value: 3 },
          {
            id: 'f_initiative',
            key: 'initiative',
            label: 'INITIATIVE_MOD',
            kind: 'calculated',
            formula: 'dexterity + wits',
            showPlus: true,
          },
          {
            id: 'f_defense',
            key: 'defense',
            label: 'DEFENSE',
            kind: 'calculated',
            formula: 'min(dexterity, wits)',
            showPlus: false,
          },
        ],
      },
      {
        id: 'card_combate',
        tab: 'geral',
        code: '//VITAL_STATUS',
        title: 'HEALTH · WILLPOWER · HUNGER',
        colSpan: 1,
        fields: [
          {
            id: 'f_health',
            key: 'health',
            label: 'HEALTH',
            kind: 'resource',
            value: 7,
            max: 7,
            damageTrack: true,
            superficialDamage: 0,
            aggravatedDamage: 0,
          },
          {
            id: 'f_willpower',
            key: 'willpower',
            label: 'WILLPOWER',
            kind: 'resource',
            value: 6,
            max: 8,
          },
          {
            id: 'f_hunger',
            key: 'hunger',
            label: 'HUNGER',
            kind: 'resource',
            value: 1,
            max: 5,
          },
          {
            id: 'f_humanity',
            key: 'humanity',
            label: 'HUMANITY',
            kind: 'resource',
            value: 7,
            max: 10,
          },
          {
            id: 'f_fortitude_armor',
            key: 'fortitude_armor',
            label: 'FORTITUDE / ARMOR',
            kind: 'number',
            value: 0,
          },
          {
            id: 'f_wp_boost',
            key: 'wp_boost',
            label: 'WILLPOWER (+1 AUTO SUCCESS)',
            kind: 'boolean',
            value: false,
            hint: 'SPENT ON NEXT ROLL',
          },
          {
            id: 'f_soak',
            key: 'soak_roll',
            label: 'SOAK DAMAGE',
            kind: 'roll',
            rollLabel: 'ROLL SOAK',
            rollExpr: 'pool(stamina + fortitude_armor, 6)',
            rollDifficulty: 6,
            rollSpecialty: false,
            rollMod: 0,
            isSoak: true,
          },
        ],
      },
      {
        id: 'card_skills',
        tab: 'geral',
        code: '//SKILLS_&_POOLS',
        title: 'ABILITIES & DICE POOLS',
        colSpan: 1,
        fields: [
          { id: 'f_brawl', key: 'brawl', label: 'BRAWL', kind: 'number', value: 2 },
          { id: 'f_firearms', key: 'firearms', label: 'FIREARMS', kind: 'number', value: 3 },
          { id: 'f_stealth', key: 'stealth', label: 'STEALTH', kind: 'number', value: 3 },
          { id: 'f_subterfuge', key: 'subterfuge', label: 'SUBTERFUGE', kind: 'number', value: 4 },
          {
            id: 'f_roll_brawl',
            key: 'roll_brawl',
            label: 'MELEE / BRAWL',
            kind: 'roll',
            rollLabel: 'ROLL BRAWL',
            rollExpr: 'pool(strength + brawl, 6)',
            rollDifficulty: 6,
            rollSpecialty: false,
            rollMod: 0,
          },
          {
            id: 'f_roll_firearms',
            key: 'roll_firearms',
            label: 'RANGED ATTACK',
            kind: 'roll',
            rollLabel: 'ROLL FIREARMS',
            rollExpr: 'pool(dexterity + firearms, 6)',
            rollDifficulty: 6,
            rollSpecialty: false,
            rollMod: 0,
          },
          {
            id: 'f_roll_stealth',
            key: 'roll_stealth',
            label: 'STEALTH / SNEAK',
            kind: 'roll',
            rollLabel: 'ROLL STEALTH',
            rollExpr: 'pool(dexterity + stealth, 6)',
            rollDifficulty: 6,
            rollSpecialty: false,
            rollMod: 0,
          },
          {
            id: 'f_roll_subterfuge',
            key: 'roll_subterfuge',
            label: 'SOCIAL MANIPULATION',
            kind: 'roll',
            rollLabel: 'ROLL SUBTERFUGE',
            rollExpr: 'pool(manipulation + subterfuge, 6)',
            rollDifficulty: 6,
            rollSpecialty: false,
            rollMod: 0,
          },
        ],
      },
      {
        id: 'card_inventario',
        tab: 'geral',
        code: '//INVENTORY',
        title: 'GEAR & CONCEALMENT',
        colSpan: 1,
        fields: [
          {
            id: 'f_mochila',
            key: 'gear',
            label: 'EQUIPMENT',
            kind: 'repeatable',
            columns: ['ITEM', 'WEIGHT (KG)'],
            col2Type: 'number',
            rows: [
              { id: 'r_1', col1: 'Heavy Pistol (9mm)', col2: 1.2 },
              { id: 'r_2', col1: 'Kevlar Trench Coat', col2: 2.5 },
              { id: 'r_3', col1: 'Silver Dagger', col2: 0.5 },
              { id: 'r_4', col1: 'Encrypted Burner Phone', col2: 0.3 },
            ],
          },
          {
            id: 'f_carga_max',
            key: 'carry_limit',
            label: 'CARRY_CAPACITY',
            kind: 'calculated',
            formula: 'strength * 15',
            showPlus: false,
          },
        ],
      },
      {
        id: 'card_arcano',
        tab: 'magias',
        code: '//DISCIPLINES',
        title: 'DISCIPLINES & OCCULT',
        colSpan: 1,
        fields: [
          { id: 'f_dominate', key: 'dominate', label: 'DOMINATE', kind: 'number', value: 3 },
          { id: 'f_presence', key: 'presence', label: 'PRESENCE', kind: 'number', value: 2 },
          { id: 'f_occult', key: 'occult', label: 'OCCULT', kind: 'number', value: 3 },
          {
            id: 'f_dominate_pool',
            key: 'dominate_pool',
            label: 'DOMINATE_POOL',
            kind: 'calculated',
            formula: 'manipulation + dominate',
            showPlus: false,
          },
          {
            id: 'f_roll_dominate',
            key: 'roll_dominate',
            label: 'MESMERIZE / COMMAND',
            kind: 'roll',
            rollLabel: 'ROLL DOMINATE',
            rollExpr: 'pool(manipulation + dominate, 6)',
            rollDifficulty: 6,
            rollSpecialty: false,
            rollMod: 0,
          },
          {
            id: 'f_roll_occult',
            key: 'roll_occult',
            label: 'ARCANE LORE CHECK',
            kind: 'roll',
            rollLabel: 'ROLL OCCULT',
            rollExpr: 'pool(wits + occult, 7)',
            rollDifficulty: 7,
            rollSpecialty: false,
            rollMod: 0,
          },
        ],
      },
      {
        id: 'card_grimorio',
        tab: 'magias',
        code: '//MERITS_&_POWERS',
        title: 'DISCIPLINE POWERS & MERITS',
        colSpan: 1,
        fields: [
          {
            id: 'f_lista_magias',
            key: 'powers',
            label: 'ACTIVE POWERS & BACKGROUNDS',
            kind: 'repeatable',
            columns: ['POWER / MERIT', 'COST / DOTS'],
            col2Type: 'text',
            rows: [
              { id: 'm_1', col1: 'Command (Dominate 1)', col2: 'FREE' },
              { id: 'm_2', col1: 'Mesmerize (Dominate 3)', col2: '1 WP' },
              { id: 'm_3', col1: 'Awe (Presence 1)', col2: '1 BLOOD' },
              { id: 'm_4', col1: 'Haven: Old Observatory', col2: '•••' },
            ],
          },
          {
            id: 'f_frenzy_check',
            key: 'frenzy_resisted',
            label: 'FRENZY RESISTED',
            kind: 'boolean',
            value: true,
            hint: 'BEAST CALMED THIS SCENE',
          },
        ],
      },
      {
        id: 'card_wod_dossier',
        tab: 'magias',
        code: '//TRAITS_&_HAVENS',
        title: 'QUALITIES, FLAWS & HAVENS',
        colSpan: 2,
        fields: [],
      },
      {
        id: 'card_notas',
        tab: 'magias',
        code: '//CHRONICLE_LOG',
        title: 'COTERIE & SESSION NOTES',
        colSpan: 2,
        fields: [
          {
            id: 'f_notas',
            key: 'notas_campanha',
            label: 'CHRONICLE RECORDS',
            kind: 'text',
            value:
              'Elysium meeting confirmed at 02:00. Sheriff suspects Masquerade breach in the Harbor District; secure the obsidian ledger before sunrise.',
          },
        ],
      },
    ],
    meritsFlaws: [
      {
        id: 'mf_v20_1',
        kind: 'merit',
        name: 'Status (Camarilla)',
        rating: 2,
        catalogId: 'status',
        notes: 'Recognized Neonate in the Harbor Court.',
      },
      {
        id: 'mf_v20_2',
        kind: 'flaw',
        name: 'Enemy',
        rating: 2,
        catalogId: 'enemy',
        notes: 'Rival Anarchs tracking Harbor investments.',
      },
    ],
    havens: [
      {
        id: 'hv_v20_1',
        name: 'Old Observatory',
        location: 'Nocturne Heights',
        rating: 3,
        traits: ['library', 'security_system'],
        notes: 'Reinforced shutters and private occult archive.',
      },
    ],
    rollLogs: [
      {
        id: 'log_wod_1',
        timestamp: '23:14',
        label: 'ROLL SUBTERFUGE',
        total: 4,
        formula: '8d10 (DIFF 6)',
        breakdown: '8d10[9, 6, 3, 10, 7, 2, 8, 5] ≥6 → 4 SUCESSOS',
        rolls: [9, 6, 3, 10, 7, 2, 8, 5],
        difficulty: 6,
        outcome: 'success',
        isPoolRoll: true,
      },
      {
        id: 'log_wod_2',
        timestamp: '22:58',
        label: 'ROLL DOMINATE',
        total: 3,
        formula: '7d10 (DIFF 6)',
        breakdown: '7d10[8, 6, 4, 9, 2, 7, 1] ≥6 (-1 CANC BY 1s) → 3 SUCESSOS',
        rolls: [8, 6, 4, 9, 2, 7, 1],
        difficulty: 6,
        onesCount: 1,
        canceledOnes: 1,
        outcome: 'success',
        isPoolRoll: true,
      },
    ],
    xp: {
      totalEarned: 14,
      spent: 0,
      ledger: [
        {
          id: 'xp_seed_1',
          timestamp: '22:00',
          kind: 'award',
          delta: 14,
          label: 'CHRONICLE SESSION AWARD',
        },
      ],
    },
  };
}

export function createDefaultSheet(): CharacterSheetState {
  return createWorldOfDarknessSheet();
}

export function createWorldOfDarknessV5Sheet(): CharacterSheetState {
  const base = createWorldOfDarknessSheet();
  const v5Samples: Record<string, number> = {
    strength: 2,
    dexterity: 3,
    stamina: 3,
    charisma: 3,
    manipulation: 4,
    composure: 3,
    intelligence: 3,
    wits: 3,
    resolve: 2,
  };
  const v5IdentityValues: Record<string, string> = {
    character_name: 'Nadia Voss',
    clan: 'Lasombra',
    concept: 'Harbor Broker',
    sire: 'Marcus Vane',
    chronicle: 'Nocturne Harbor',
    predator_type: 'Siren',
    ambition: 'Control the Harbor Elysium',
    desire: 'Expose the rival Primogen',
    clan_bane: 'Distorted Reflection',
    clan_compulsion: 'Ruthlessness',
  };

  const transformedCards = buildWodV5EditionCards(base.cards).map((card) => {
    if (card.id === 'card_identidade') {
      return {
        ...card,
        fields: card.fields.map((f) => {
          const k = (f.key ?? '').trim().toLowerCase();
          if (k === 'generation') return { ...f, value: 12 };
          if (Object.prototype.hasOwnProperty.call(v5IdentityValues, k)) {
            return { ...f, value: v5IdentityValues[k], placeholder: undefined };
          }
          return f;
        }),
      };
    }
    if (card.id === 'card_atributos') {
      return {
        ...card,
        fields: card.fields.map((f) => {
          const k = (f.key ?? '').trim().toLowerCase();
          return f.kind === 'number' && Object.prototype.hasOwnProperty.call(v5Samples, k)
            ? { ...f, value: v5Samples[k] }
            : f;
        }),
      };
    }
    if (card.id === 'card_combate') {
      const healthMax = Math.max(4, v5Samples.stamina + 3);
      const wpMax = Math.max(2, v5Samples.composure + v5Samples.resolve);
      return {
        ...card,
        fields: card.fields.map((f) => {
          if (f.id === 'f_health' || f.key === 'health') {
            return { ...f, max: healthMax, value: healthMax };
          }
          if (f.id === 'f_willpower' || f.key === 'willpower') {
            return { ...f, max: wpMax, value: wpMax };
          }
          return f;
        }),
      };
    }
    if (card.id === 'card_grimorio') {
      return {
        ...card,
        fields: card.fields.map((f) => {
          if (f.id === 'f_lista_magias' && Array.isArray(f.rows)) {
            return {
              ...f,
              rows: f.rows.map((r) =>
                r.id === 'm_2' || r.id === 'm_3' ? { ...r, col2: '1 ROUSE' } : r,
              ),
            };
          }
          if (f.id === 'f_frenzy_check') {
            return { ...f, value: false };
          }
          return f;
        }),
      };
    }
    return card;
  });

  const {
    bloodPool: _droppedBloodPool,
    virtues: _droppedVirtues,
    meritsFlaws: _droppedMeritsFlaws,
    havens: _droppedHavens,
    ...baseClean
  } = base;

  return {
    ...baseClean,
    id: 'sheet_wod_v5',
    systemId: 'wod',
    systemName: 'VAMPIRE: THE MASQUERADE // V5',
    systemCode: '/SYS: WORLD OF DARKNESS · VAMPIRE V5',
    characterName: 'NADIA VOSS · NEONATE (LASOMBRA)',
    rulePreset: 'vampire-v5',
    xpRulePreset: 'vampire-v5',
    cards: transformedCards,
    touchstones: [
      {
        id: 'ts_v5_1',
        conviction: 'Never break an oath sealed in blood',
        touchstone: 'Mateo Voss (Archivist Cousin)',
        notes: 'Keeps the old harbor ledgers safe during daylight.',
      },
    ],
    meritsFlaws: [
      {
        id: 'mf_v5_1',
        kind: 'merit',
        name: 'Linguistics',
        rating: 2,
        catalogId: 'linguistics',
        notes: 'Latin and Old Venetian.',
      },
      {
        id: 'mf_v5_2',
        kind: 'flaw',
        name: 'Dark Secret',
        rating: 1,
        catalogId: 'dark_secret',
        notes: 'Smuggled an unauthorized fledgling into the city.',
      },
    ],
    havens: [
      {
        id: 'hv_v5_1',
        name: 'Harbor Sub-Vault',
        location: 'Pier 14 Warehouse District',
        rating: 2,
        traits: ['postern', 'security_system'],
        notes: 'Floodgate escape tunnel to the canal.',
      },
    ],
    rollLogs: [],
    xp: {
      totalEarned: 15,
      spent: 0,
      ledger: [],
    },
  };
}

export function createDnd5ePreset(): CharacterSheetState {
  return {
    id: 'sheet_dnd5e',
    systemId: 'dnd5e',
    systemName: 'D&D 5E // D20 SYSTEM',
    systemCode: '/SYS: D&D 5E · D20 HEROIC EDITION',
    characterName: 'LYRA VANCE · ELDRITCH KNIGHT (LV 5)',
    revision: 1,
    updatedAt: nowIsoUtc(),
    deviceId: getOrCreateDeviceId(),
    cards: [
      {
        id: 'card_identidade',
        tab: 'geral',
        code: '//CHARACTER_ID',
        title: 'IDENTITY & CLASS',
        colSpan: 2,
        fields: [
          {
            id: 'f_nome',
            key: 'character_name',
            label: 'CHARACTER NAME',
            kind: 'text',
            value: 'Lyra Vance',
          },
          {
            id: 'f_classe',
            key: 'class_race',
            label: 'CLASS & ANCESTRY',
            kind: 'text',
            value: 'Fighter (Eldritch Knight) · Half-Elf',
          },
          {
            id: 'f_nivel',
            key: 'level',
            label: 'LEVEL',
            kind: 'number',
            value: 5,
          },
          {
            id: 'f_prof',
            key: 'prof',
            label: 'PROFICIENCY_BONUS',
            kind: 'calculated',
            formula: 'floor((level - 1) / 4) + 2',
            showPlus: true,
          },
        ],
      },
      {
        id: 'card_atributos',
        tab: 'geral',
        code: '//ABILITY_SCORES',
        title: 'ATTRIBUTES & MODIFIERS',
        colSpan: 1,
        fields: [
          { id: 'f_strength', key: 'strength', label: 'STRENGTH', kind: 'number', value: 16 },
          {
            id: 'f_mod_str',
            key: 'mod_str',
            label: 'MOD_STR',
            kind: 'calculated',
            formula: 'floor((strength - 10) / 2)',
            showPlus: true,
          },
          { id: 'f_dexterity', key: 'dexterity', label: 'DEXTERITY', kind: 'number', value: 14 },
          {
            id: 'f_mod_dex',
            key: 'mod_dex',
            label: 'MOD_DEX',
            kind: 'calculated',
            formula: 'floor((dexterity - 10) / 2)',
            showPlus: true,
          },
          { id: 'f_constitution', key: 'constitution', label: 'CONSTITUTION', kind: 'number', value: 15 },
          {
            id: 'f_mod_con',
            key: 'mod_con',
            label: 'MOD_CON',
            kind: 'calculated',
            formula: 'floor((constitution - 10) / 2)',
            showPlus: true,
          },
          { id: 'f_intelligence', key: 'intelligence', label: 'INTELLIGENCE', kind: 'number', value: 14 },
          {
            id: 'f_mod_int',
            key: 'mod_int',
            label: 'MOD_INT',
            kind: 'calculated',
            formula: 'floor((intelligence - 10) / 2)',
            showPlus: true,
          },
          { id: 'f_wisdom', key: 'wisdom', label: 'WISDOM', kind: 'number', value: 12 },
          {
            id: 'f_mod_wis',
            key: 'mod_wis',
            label: 'MOD_WIS',
            kind: 'calculated',
            formula: 'floor((wisdom - 10) / 2)',
            showPlus: true,
          },
          { id: 'f_charisma', key: 'charisma', label: 'CHARISMA', kind: 'number', value: 10 },
          {
            id: 'f_mod_cha',
            key: 'mod_cha',
            label: 'MOD_CHA',
            kind: 'calculated',
            formula: 'floor((charisma - 10) / 2)',
            showPlus: true,
          },
        ],
      },
      {
        id: 'card_combate',
        tab: 'geral',
        code: '//COMBAT_STATUS',
        title: 'HP · DEFENSE · ACTIONS',
        colSpan: 1,
        fields: [
          {
            id: 'f_hp',
            key: 'hp',
            label: 'HIT POINTS',
            kind: 'resource',
            value: 44,
            max: 44,
          },
          {
            id: 'f_hit_dice',
            key: 'hit_dice',
            label: 'HIT DICE (d10)',
            kind: 'resource',
            value: 5,
            max: 5,
          },
          {
            id: 'f_action_surge',
            key: 'action_surge',
            label: 'ACTION SURGE',
            kind: 'resource',
            value: 1,
            max: 1,
          },
          {
            id: 'f_ac',
            key: 'armor_class',
            label: 'ARMOR_CLASS',
            kind: 'calculated',
            formula: '16 + min(2, mod_dex)',
            showPlus: false,
          },
          {
            id: 'f_initiative',
            key: 'initiative',
            label: 'INITIATIVE',
            kind: 'calculated',
            formula: 'mod_dex',
            showPlus: true,
          },
          {
            id: 'f_inspiration',
            key: 'inspiration',
            label: 'HEROIC INSPIRATION',
            kind: 'boolean',
            value: true,
            hint: 'REROLL / ADVANTAGE',
          },
          {
            id: 'f_roll_sword',
            key: 'roll_sword',
            label: 'LONGSWORD ATTACK',
            kind: 'roll',
            rollLabel: 'ATTACK LONGSWORD',
            rollExpr: '1d20 + mod_str + prof',
          },
          {
            id: 'f_roll_dmg',
            key: 'roll_dmg',
            label: 'LONGSWORD DAMAGE',
            kind: 'roll',
            rollLabel: 'ROLL DAMAGE',
            rollExpr: '1d8 + mod_str',
          },
        ],
      },
      {
        id: 'card_skills',
        tab: 'geral',
        code: '//SKILLS_&_SAVES',
        title: 'PROFICIENCIES & CHECKS',
        colSpan: 1,
        fields: [
          { id: 'f_athletics', key: 'athletics', label: 'ATHLETICS', kind: 'number', value: 3 },
          { id: 'f_perception', key: 'perception', label: 'PERCEPTION', kind: 'number', value: 3 },
          { id: 'f_arcana', key: 'arcana', label: 'ARCANA', kind: 'number', value: 2 },
          { id: 'f_stealth', key: 'stealth', label: 'STEALTH', kind: 'number', value: 1 },
          {
            id: 'f_roll_athletics',
            key: 'roll_athletics',
            label: 'ATHLETICS CHECK',
            kind: 'roll',
            rollLabel: 'ROLL ATHLETICS',
            rollExpr: '1d20 + mod_str + athletics',
          },
          {
            id: 'f_roll_perception',
            key: 'roll_perception',
            label: 'PERCEPTION CHECK',
            kind: 'roll',
            rollLabel: 'ROLL PERCEPTION',
            rollExpr: '1d20 + mod_wis + perception',
          },
          {
            id: 'f_roll_con_save',
            key: 'roll_con_save',
            label: 'CON SAVING THROW',
            kind: 'roll',
            rollLabel: 'CON SAVE',
            rollExpr: '1d20 + mod_con + prof',
          },
        ],
      },
      {
        id: 'card_inventario',
        tab: 'geral',
        code: '//INVENTORY',
        title: 'ADVENTURING GEAR',
        colSpan: 1,
        fields: [
          {
            id: 'f_mochila',
            key: 'gear',
            label: 'BACKPACK',
            kind: 'repeatable',
            columns: ['ITEM', 'WEIGHT (LB)'],
            col2Type: 'number',
            rows: [
              { id: 'd_1', col1: 'Longsword +1', col2: 3 },
              { id: 'd_2', col1: 'Half Plate Armor', col2: 40 },
              { id: 'd_3', col1: 'Healer Kit & Potions (2x)', col2: 4 },
              { id: 'd_4', col1: 'Explorer Pack', col2: 12 },
            ],
          },
          {
            id: 'f_carga_max',
            key: 'carry_limit',
            label: 'CARRY_CAPACITY',
            kind: 'calculated',
            formula: 'strength * 15',
            showPlus: false,
          },
        ],
      },
      {
        id: 'card_arcano',
        tab: 'magias',
        code: '//SPELLCASTING',
        title: 'ARCANE SLOTS & SAVE DC',
        colSpan: 1,
        fields: [
          {
            id: 'f_spell_dc',
            key: 'spell_dc',
            label: 'SPELL_SAVE_DC',
            kind: 'calculated',
            formula: '8 + prof + mod_int',
            showPlus: false,
          },
          {
            id: 'f_spell_atk',
            key: 'spell_atk',
            label: 'SPELL_ATTACK_MOD',
            kind: 'calculated',
            formula: 'prof + mod_int',
            showPlus: true,
          },
          {
            id: 'f_slots_1',
            key: 'slots_1st',
            label: '1ST LEVEL SLOTS',
            kind: 'resource',
            value: 3,
            max: 4,
          },
          {
            id: 'f_slots_2',
            key: 'slots_2nd',
            label: '2ND LEVEL SLOTS',
            kind: 'resource',
            value: 2,
            max: 2,
          },
          {
            id: 'f_roll_firebolt',
            key: 'roll_firebolt',
            label: 'CANTRIP ATTACK',
            kind: 'roll',
            rollLabel: 'CAST FIRE BOLT',
            rollExpr: '1d20 + mod_int + prof',
          },
        ],
      },
      {
        id: 'card_grimorio',
        tab: 'magias',
        code: '//GRIMOIRE_&_FEATS',
        title: 'PREPARED SPELLS & FEATURES',
        colSpan: 1,
        fields: [
          {
            id: 'f_lista_magias',
            key: 'spells',
            label: 'SPELLS & CLASS FEATURES',
            kind: 'repeatable',
            columns: ['SPELL / FEATURE', 'SLOT / COST'],
            col2Type: 'text',
            rows: [
              { id: 's_1', col1: 'Shield (+5 AC)', col2: '1ST · REACT' },
              { id: 's_2', col1: 'Misty Step (30ft)', col2: '2ND · BONUS' },
              { id: 's_3', col1: 'Magic Missile (3 darts)', col2: '1ST · ACTION' },
              { id: 's_4', col1: 'Extra Attack (2x)', col2: 'PASSIVE' },
            ],
          },
          {
            id: 'f_concentration',
            key: 'concentration',
            label: 'CONCENTRATION ACTIVE',
            kind: 'boolean',
            value: false,
            hint: 'CON SAVE ON DAMAGE',
          },
        ],
      },
      {
        id: 'card_notas',
        tab: 'magias',
        code: '//CAMPAIGN_LOG',
        title: 'PARTY & QUEST NOTES',
        colSpan: 2,
        fields: [
          {
            id: 'f_notas',
            key: 'notas_campanha',
            label: 'ADVENTURE RECORDS',
            kind: 'text',
            value:
              'Cleared the Sunless Citadel lower gate. Recover the Obsidian Signet from the Red Wizard enclave before the next long rest.',
          },
        ],
      },
    ],
    rollLogs: [
      {
        id: 'log_dnd_1',
        timestamp: '21:40',
        label: 'ATTACK LONGSWORD',
        total: 19,
        formula: '1d20 + 3 + 3',
        breakdown: '1d20[13] → 13 + 3 + 3',
      },
      {
        id: 'log_dnd_2',
        timestamp: '21:35',
        label: 'ROLL PERCEPTION',
        total: 16,
        formula: '1d20 + 1 + 3',
        breakdown: '1d20[12] → 12 + 1 + 3',
      },
    ],
    xp: {
      totalEarned: 1800,
      spent: 0,
      ledger: [
        {
          id: 'xp_dnd_seed_1',
          timestamp: '21:00',
          kind: 'award',
          delta: 1800,
          label: 'MILESTONE TRAINING POOL',
        },
      ],
    },
    dnd5eState: {
      ...createDefaultDnd5eState({
        level: 5,
        inspiration: true,
        tempHp: 0,
        hitDice: { die: 'd10', current: 5, max: 5 },
        deathSaves: { successes: 0, failures: 0 },
        saveProficiencies: { str: true, dex: false, con: true, int: false, wis: false, cha: false },
        skillProficiencies: {
          acrobatics: 'none',
          animal_handling: 'none',
          arcana: 'proficient',
          athletics: 'proficient',
          deception: 'none',
          history: 'none',
          insight: 'none',
          intimidation: 'none',
          investigation: 'none',
          medicine: 'none',
          nature: 'none',
          perception: 'proficient',
          performance: 'none',
          persuasion: 'none',
          religion: 'none',
          sleight_of_hand: 'none',
          stealth: 'proficient',
          survival: 'none',
        },
        spellcasting: {
          ability: 'int',
          slots: createDefaultDnd5eSlots().map((s) =>
            s.level === 1
              ? { level: 1, max: 4, used: 1 }
              : s.level === 2
                ? { level: 2, max: 2, used: 0 }
                : s,
          ),
        },
      }),
      progression: createDefaultDnd5eProgression({ xpTotal: 6500 }),
    },
  };
}

export function createGenericD20Preset(): CharacterSheetState {
  return {
    id: 'sheet_default',
    systemId: 'default',
    systemName: 'SISTEMA GENÉRICO EXEMPLO',
    systemCode: '/SYS: SISTEMA GENÉRICO EXEMPLO',
    characterName: 'KAELEN VANCE · OPERADOR',
    revision: 1,
    updatedAt: nowIsoUtc(),
    deviceId: getOrCreateDeviceId(),
    cards: [
      {
        id: 'card_identidade',
        tab: 'geral',
        code: '//IDENTIFICAÇÃO',
        title: 'PERFIL DO PERSONAGEM',
        colSpan: 2,
        fields: [
          {
            id: 'f_nome',
            key: 'nome_personagem',
            label: 'NOME_OPERATIVO',
            kind: 'text',
            value: 'Kaelen Vance',
          },
          {
            id: 'f_arquetipo',
            key: 'arquetipo',
            label: 'ARQUÉTIPO / CLASSE',
            kind: 'text',
            value: 'Vanguarda Tática',
          },
          {
            id: 'f_nivel',
            key: 'nivel',
            label: 'NÍVEL',
            kind: 'number',
            value: 3,
          },
          {
            id: 'f_bonus_prof',
            key: 'prof',
            label: 'BÔNUS_MAESTRIA',
            kind: 'calculated',
            formula: 'floor((nivel - 1) / 4) + 2',
            showPlus: true,
          },
        ],
      },
      {
        id: 'card_atributos',
        tab: 'geral',
        code: '//ATRIBUTOS',
        title: 'NÚCLEO DE ATRIBUTOS',
        colSpan: 1,
        fields: [
          {
            id: 'f_forca',
            key: 'forca',
            label: 'FORÇA',
            kind: 'number',
            value: 14,
          },
          {
            id: 'f_mod_forca',
            key: 'mod_forca',
            label: 'MOD_FORCA',
            kind: 'calculated',
            formula: 'floor((forca - 10) / 2)',
            showPlus: true,
          },
          {
            id: 'f_roll_forca',
            key: 'roll_forca',
            label: 'TESTE DE FORÇA',
            kind: 'roll',
            rollLabel: 'ROLAR FORÇA',
            rollExpr: '1d20 + mod_forca',
          },
          {
            id: 'f_destreza',
            key: 'destreza',
            label: 'DESTREZA',
            kind: 'number',
            value: 16,
          },
          {
            id: 'f_mod_destreza',
            key: 'mod_destreza',
            label: 'MOD_DESTREZA',
            kind: 'calculated',
            formula: 'floor((destreza - 10) / 2)',
            showPlus: true,
          },
          {
            id: 'f_roll_destreza',
            key: 'roll_destreza',
            label: 'TESTE DE DESTREZA',
            kind: 'roll',
            rollLabel: 'ROLAR DESTREZA',
            rollExpr: '1d20 + mod_destreza',
          },
        ],
      },
      {
        id: 'card_combate',
        tab: 'geral',
        code: '//STATUS_VITAL',
        title: 'COMBATE & RECURSOS',
        colSpan: 1,
        fields: [
          {
            id: 'f_pv',
            key: 'pv',
            label: 'PONTOS DE VIDA',
            kind: 'resource',
            value: 12,
            max: 12,
          },
          {
            id: 'f_estamina',
            key: 'estamina',
            label: 'ENERGIA / FOCO',
            kind: 'resource',
            value: 6,
            max: 8,
          },
          {
            id: 'f_defesa',
            key: 'defesa',
            label: 'DEFESA_BASE',
            kind: 'calculated',
            formula: '10 + mod_destreza',
            showPlus: false,
          },
          {
            id: 'f_inspiracao',
            key: 'inspiracao',
            label: 'INSPIRAÇÃO',
            kind: 'boolean',
            value: true,
            hint: 'MARCADOR TÁTICO / VANTAGEM',
          },
          {
            id: 'f_ataque_espada',
            key: 'ataque_principal',
            label: 'GOLPE TÁTICO',
            kind: 'roll',
            rollLabel: 'ATACAR LÂMINA',
            rollExpr: '1d20 + mod_forca + prof',
          },
          {
            id: 'f_dano_espada',
            key: 'dano_principal',
            label: 'DANO DA LÂMINA',
            kind: 'roll',
            rollLabel: 'ROLAR DANO',
            rollExpr: '1d8 + mod_forca',
          },
        ],
      },
      {
        id: 'card_inventario',
        tab: 'geral',
        code: '//INVENTÁRIO',
        title: 'MOCHILA & CARGA',
        colSpan: 2,
        fields: [
          {
            id: 'f_mochila',
            key: 'mochila',
            label: 'MOCHILA',
            kind: 'repeatable',
            columns: ['ITEM', 'PESO (KG)'],
            col2Type: 'number',
            rows: [
              { id: 'r_1', col1: 'Lâmina Monomolecular', col2: 2.5 },
              { id: 'r_2', col1: 'Kit de Primeiros Socorros', col2: 1.5 },
              { id: 'r_3', col1: 'Corda Sintética (15m)', col2: 2.0 },
              { id: 'r_4', col1: 'Ração Desidratada (3x)', col2: 1.0 },
            ],
          },
          {
            id: 'f_carga_max',
            key: 'carga_max',
            label: 'CAPACIDADE_CARGA',
            kind: 'calculated',
            formula: 'forca * 5',
            showPlus: false,
          },
        ],
      },
      {
        id: 'card_arcano',
        tab: 'magias',
        code: '//MÓDULO_ARCANO',
        title: 'CONJURAÇÃO & RESERVA',
        colSpan: 1,
        fields: [
          {
            id: 'f_intelecto',
            key: 'intelecto',
            label: 'INTELECTO',
            kind: 'number',
            value: 15,
          },
          {
            id: 'f_mod_int',
            key: 'mod_int',
            label: 'MOD_INTELECTO',
            kind: 'calculated',
            formula: 'floor((intelecto - 10) / 2)',
            showPlus: true,
          },
          {
            id: 'f_slots',
            key: 'espacos_magia',
            label: 'SLOTS DE CONJURAÇÃO',
            kind: 'resource',
            value: 3,
            max: 4,
          },
          {
            id: 'f_cd_magia',
            key: 'cd_magia',
            label: 'CD_RESISTÊNCIA',
            kind: 'calculated',
            formula: '8 + prof + mod_int',
            showPlus: false,
          },
          {
            id: 'f_ataque_magico',
            key: 'ataque_magico',
            label: 'CONJURAÇÃO OFENSIVA',
            kind: 'roll',
            rollLabel: 'ROLAR ATAQUE ARCANO',
            rollExpr: '1d20 + mod_int + prof',
          },
        ],
      },
      {
        id: 'card_grimorio',
        tab: 'magias',
        code: '//GRIMÓRIO',
        title: 'MAGIAS & HABILIDADES',
        colSpan: 1,
        fields: [
          {
            id: 'f_lista_magias',
            key: 'grimorio',
            label: 'LISTA DE CONJURAÇÕES',
            kind: 'repeatable',
            columns: ['MAGIA / PROTOCOLO', 'CUSTO'],
            col2Type: 'text',
            rows: [
              { id: 'm_1', col1: 'Disparo de Éter', col2: '1 SLOT' },
              { id: 'm_2', col1: 'Barreira Cinética', col2: '1 SLOT' },
              { id: 'm_3', col1: 'Passo Dimensional', col2: '2 SLOTS' },
            ],
          },
          {
            id: 'f_concentracao',
            key: 'concentracao',
            label: 'CONCENTRAÇÃO ATIVA',
            kind: 'boolean',
            value: false,
            hint: 'MANTER EFEITO CONTÍNUO',
          },
        ],
      },
      {
        id: 'card_notas',
        tab: 'magias',
        code: '//DIÁRIO_CAMPO',
        title: 'ANOTAÇÕES DE CAMPANHA',
        colSpan: 2,
        fields: [
          {
            id: 'f_notas',
            key: 'notas_campanha',
            label: 'REGISTROS DA SESSÃO',
            kind: 'text',
            value:
              'Contato confirmado no Setor 04. Chave de acesso ao arquivo antigo recuperada; verificar selo rúnico antes da próxima descida.',
          },
        ],
      },
    ],
    rollLogs: [
      {
        id: 'log_init_1',
        timestamp: '14:42',
        label: 'ROLAR FORÇA',
        total: 17,
        formula: '1d20 + 2',
        breakdown: '1d20[15] → 15 + 2',
      },
      {
        id: 'log_init_2',
        timestamp: '14:38',
        label: 'ATACAR LÂMINA',
        total: 22,
        formula: '1d20 + 2 + 2',
        breakdown: '1d20[18] → 18 + 2 + 2',
      },
    ],
    xp: {
      totalEarned: 12,
      spent: 0,
      ledger: [],
    },
  };
}

export function createBlankSheet(localeOptions?: {
  newCharacterName?: string;
  customSystemName?: string;
  customSystemCode?: string;
}): CharacterSheetState {
  return {
    id: 'sheet_blank',
    systemId: 'blank',
    systemName: localeOptions?.customSystemName ?? 'SISTEMA CUSTOMIZADO',
    systemCode: localeOptions?.customSystemCode ?? '/SYS: SISTEMA CUSTOMIZADO',
    characterName: localeOptions?.newCharacterName ?? 'NOVO PERSONAGEM',
    revision: 1,
    updatedAt: nowIsoUtc(),
    deviceId: getOrCreateDeviceId(),
    cards: [],
    rollLogs: [],
    xp: {
      totalEarned: 0,
      spent: 0,
      ledger: [],
    },
  };
}

export function createCyberpunkPreset(): CharacterSheetState {
  const base = createGenericD20Preset();
  return {
    ...base,
    id: 'sheet_cyberpunk',
    systemId: 'cyberpunk',
    systemName: 'NET//RUNNER D10 PROTOCOL',
    systemCode: '/SYS: CYBERPUNK D10 PROTOCOL',
    characterName: 'ZERO_K · NETRUNNER',
    revision: 1,
    updatedAt: nowIsoUtc(),
    deviceId: getOrCreateDeviceId(),
    cards: base.cards.map((c) => {
      if (c.id === 'card_atributos') {
        return {
          ...c,
          fields: [
            { id: 'f_forca', key: 'forca', label: 'REFLEXOS', kind: 'number', value: 8 },
            {
              id: 'f_mod_forca',
              key: 'mod_forca',
              label: 'INICIATIVA_NET',
              kind: 'calculated',
              formula: 'forca + 2',
              showPlus: true,
            },
            {
              id: 'f_roll_forca',
              key: 'roll_forca',
              label: 'TESTE REFLEXOS',
              kind: 'roll',
              rollLabel: 'ROLAR REFLEXOS',
              rollExpr: '1d10 + forca',
            },
            { id: 'f_destreza', key: 'destreza', label: 'INTERFACE', kind: 'number', value: 9 },
            {
              id: 'f_mod_destreza',
              key: 'mod_destreza',
              label: 'PODER_ICE',
              kind: 'calculated',
              formula: 'destreza * 2',
              showPlus: false,
            },
            {
              id: 'f_roll_destreza',
              key: 'roll_destreza',
              label: 'INVASÃO ICE',
              kind: 'roll',
              rollLabel: 'HACKEAR NÓ',
              rollExpr: '1d10 + destreza',
            },
          ],
        };
      }
      return c;
    }),
    cyberpunkState: createDefaultCyberpunkState({
      armor: { head: { sp: 11, maxSp: 11 }, body: { sp: 11, maxSp: 11 } },
      humanity: { current: 53, max: 60, baseEmp: 6 },
      cyberware: [
        {
          id: 'cw_neural_link',
          name: 'Interface Neural',
          slot: 'neural',
          humanityLoss: 7,
          notes: 'Link direto para deck tático',
        },
      ],
      weapons: [
        {
          id: 'wpn_heavy_pistol',
          name: 'Pistola Pesada Tática',
          skillKey: 'handgun',
          damageFormula: '3d6',
          rof: 2,
          ammoCurrent: 8,
          ammoMax: 8,
          notes: 'Calibre padrão',
        },
      ],
      criticalInjuries: [],
    }),
  };
}

export function createPresetBySystemId(systemId: SystemId): CharacterSheetState {
  switch (systemId) {
    case 'wod':
      return createWorldOfDarknessSheet();
    case 'dnd5e':
      return createDnd5ePreset();
    case 'cyberpunk':
      return createCyberpunkPreset();
    case 'default':
      return createGenericD20Preset();
    case 'blank':
    default:
      return createBlankSheet();
  }
}

const WOD_BASE_ONE_KEYS = new Set([
  'strength',
  'dexterity',
  'stamina',
  'charisma',
  'manipulation',
  'appearance',
  'composure',
  'perception',
  'intelligence',
  'wits',
  'resolve',
]);

const DND_ABILITY_KEYS = new Set([
  'strength',
  'dexterity',
  'constitution',
  'intelligence',
  'wisdom',
  'charisma',
  'forca',
  'destreza',
  'constituicao',
  'inteligencia',
  'sabedoria',
  'carisma',
  'intelecto',
]);

export function getWodClansForEdition(edition: WodEdition): readonly WodClanPreset[] {
  return getClansForEdition(edition).map((clan) => ({
    id: clan.id,
    editions: [clan.edition] as const,
    labels: { ...clan.name },
    clanDisciplines: clan.clanDisciplines,
    isCaitiff: clan.isCaitiff,
    ...('isThinBlood' in clan ? { isThinBlood: clan.isThinBlood } : {}),
  }));
}

const V20_ONLY_IDENTITY_IDS = new Set(['f_nature', 'f_demeanor', 'f_clan_weakness']);

function buildWodV5EditionCards(cards: SheetCard[]): SheetCard[] {
  const v5IdentityExtras: SheetField[] = WOD_V5_IDENTITY_SPECS
    .filter((spec) => !['concept', 'sire', 'chronicle'].includes(spec.key))
    .map((spec) => ({
      id: spec.id,
      key: spec.key,
      label: spec.label,
      kind: 'text' as const,
      value: '',
      ...(spec.placeholder ? { placeholder: spec.placeholder } : {}),
    }));

  const v5Attributes: SheetField[] = WOD_V5_ATTRIBUTE_SPECS.map((spec) => ({
    id: spec.id,
    key: spec.key,
    label: spec.label,
    kind: 'number' as const,
    attributeGroup: spec.attributeGroup,
    value: 1,
  }));

  const staminaInit = Number(v5Attributes.find((a) => a.key === 'stamina')?.value ?? 1);
  const composureInit = Number(v5Attributes.find((a) => a.key === 'composure')?.value ?? 1);
  const resolveInit = Number(v5Attributes.find((a) => a.key === 'resolve')?.value ?? 1);
  const initialHealthMax = Math.max(4, staminaInit + 3);
  const initialWillpowerMax = Math.max(2, composureInit + resolveInit);

  return cards.map((card) => {
    let nextFields = card.fields;

    if (card.id === 'card_wod_dossier') {
      return {
        ...card,
        code: '//CHRONICLE_TRAITS',
        title: 'CONVICTIONS, QUALITIES & HAVENS',
      };
    }

    if (card.id === 'card_identidade') {
      const baseIdentity = nextFields.filter(
        (f) => !V20_ONLY_IDENTITY_IDS.has(f.id) && !['nature', 'demeanor', 'clan_weakness'].includes((f.key ?? '').trim().toLowerCase()),
      );
      nextFields = [...baseIdentity, ...v5IdentityExtras];
    } else if (card.id === 'card_atributos') {
      const derivedFields = nextFields.filter((f) => f.kind === 'calculated');
      nextFields = [...v5Attributes, ...derivedFields];
    } else if (card.id === 'card_combate') {
      nextFields = nextFields.map((f) => {
        const k = (f.key ?? '').trim().toLowerCase();
        if (f.id === 'f_health' || k === 'health') {
          const {
            bashingDamage: _dropBashing,
            lethalDamage: _dropLethal,
            ...restHealth
          } = f;
          return {
            ...restHealth,
            max: initialHealthMax,
            maxFormula: 'stamina + 3',
            value: initialHealthMax,
            superficialDamage: 0,
            aggravatedDamage: 0,
          };
        }
        if (f.id === 'f_willpower' || k === 'willpower') {
          return {
            ...f,
            max: initialWillpowerMax,
            maxFormula: 'composure + resolve',
            value: initialWillpowerMax,
            superficialDamage: 0,
            aggravatedDamage: 0,
          };
        }
        if (f.id === 'f_hunger' || k === 'hunger') {
          return { ...f, value: 1 };
        }
        if (f.id === 'f_humanity' || k === 'humanity') {
          return { ...f, value: 7, stains: 0 };
        }
        return f;
      });
    }

    return {
      ...card,
      fields: nextFields.map((f) => {
        const isSoak = Boolean(f.isSoak || f.id === 'f_soak' || f.key === 'soak_roll');
        if (f.kind !== 'roll' || isSoak) return f;
        const normalizedExpr =
          typeof f.rollExpr === 'string' && /^pool\(.+,\s*\d+\s*\)$/i.test(f.rollExpr.trim())
            ? f.rollExpr.trim().replace(/,\s*\d+\s*\)$/, ', 2)')
            : f.rollExpr;
        return {
          ...f,
          rollExpr: normalizedExpr,
          rollDifficulty: 2,
          rollDifficultyV5: 2,
          rollSpecialty: false,
        };
      }),
    };
  });
}

export function createNewSheetForSystem(
  systemId: SystemId | string,
  identity?: NewSheetIdentityInput,
): CharacterSheetState {
  const validIds: SystemId[] = ['wod', 'dnd5e', 'cyberpunk', 'default', 'blank'];
  const rawSystemId = String(systemId ?? '').toLowerCase();
  const isV5System = rawSystemId.includes('v5');
  const resolvedId: SystemId = validIds.includes(systemId as SystemId)
    ? (systemId as SystemId)
    : isV5System
      ? 'wod'
      : 'blank';
  const rawPreset =
    resolvedId === 'wod' ? (identity?.edition ?? identity?.rulePreset) : identity?.rulePreset;
  const defaultXpRulePreset: XpRulePreset = rawPreset
    ? normalizeRulePreset(rawPreset)
    : isV5System
      ? 'vampire-v5'
      : 'storyteller-v20';
  const customCharName = identity?.characterName?.trim() || identity?.name?.trim() || '';
  const customSecondaryTrait =
    resolvedId === 'wod'
      ? identity?.clan?.trim() || identity?.secondaryTrait?.trim() || ''
      : identity?.secondaryTrait?.trim() || '';
  const defaultNewName = identity?.localeOptions?.newCharacterName ?? 'NOVO PERSONAGEM';

  if (resolvedId === 'blank') {
    const blank = createBlankSheet(identity?.localeOptions);
    return customCharName
      ? {
          ...blank,
          characterName: customCharName.toUpperCase(),
          rulePreset: defaultXpRulePreset,
          xpRulePreset: defaultXpRulePreset,
        }
      : { ...blank, rulePreset: defaultXpRulePreset, xpRulePreset: defaultXpRulePreset };
  }

  const preset = createPresetBySystemId(resolvedId);
  const freshCards = preset.cards.map((card) => ({
    ...card,
    fields: card.fields.map((field) => {
      const k = (field.key ?? '').trim().toLowerCase();

      if (field.kind === 'text') {
        const sample = typeof field.value === 'string' ? field.value.trim() : '';
        const shouldHint =
          sample.length > 0 && sample.length <= 48 && field.key !== 'notas_campanha';
        let nextTextVal = '';
        if (
          customCharName &&
          (field.id === 'f_nome' || k === 'character_name' || k === 'nome_personagem')
        ) {
          nextTextVal = customCharName;
        } else if (
          customSecondaryTrait &&
          (field.id === 'f_clan' ||
            field.id === 'f_classe' ||
            field.id === 'f_arquetipo' ||
            k === 'clan' ||
            k === 'class_race' ||
            k === 'arquetipo')
        ) {
          nextTextVal = customSecondaryTrait;
        }
        return {
          ...field,
          value: nextTextVal,
          placeholder: shouldHint ? sample : field.placeholder,
        };
      }

      if (field.kind === 'number') {
        let nextNum = 0;
        if (resolvedId === 'wod') {
          if (k === 'generation') nextNum = 13;
          else if (WOD_BASE_ONE_KEYS.has(k)) nextNum = 1;
          else nextNum = 0;
        } else if (resolvedId === 'cyberpunk') {
          if (k === 'nivel' || k === 'level') nextNum = 1;
          else if (DND_ABILITY_KEYS.has(k)) nextNum = 5;
          else nextNum = 0;
        } else {
          if (k === 'level' || k === 'nivel') nextNum = 1;
          else if (DND_ABILITY_KEYS.has(k)) nextNum = 10;
          else nextNum = 0;
        }
        return { ...field, value: nextNum };
      }

      if (field.kind === 'resource') {
        const max = Math.max(1, field.max ?? 10);
        if (field.damageTrack) {
          const isWodV20 = resolvedId === 'wod' && defaultXpRulePreset !== 'vampire-v5';
          return {
            ...field,
            value: max,
            ...(isWodV20 ? { bashingDamage: 0, lethalDamage: 0 } : {}),
            superficialDamage: 0,
            aggravatedDamage: 0,
          };
        }
        if (k === 'hunger') {
          return { ...field, value: 1 };
        }
        if (k === 'humanity') {
          return { ...field, value: Math.min(max, 7) };
        }
        return { ...field, value: max };
      }

      if (field.kind === 'boolean') {
        return { ...field, value: false };
      }

      if (field.kind === 'repeatable') {
        return { ...field, rows: [] };
      }

      return field;
    }),
  }));

  const isWodV5 = resolvedId === 'wod' && defaultXpRulePreset === 'vampire-v5';
  const isWodV20 = resolvedId === 'wod' && !isWodV5;
  const {
    bloodPool: _dropBloodPool,
    virtues: _dropVirtues,
    meritsFlaws: _dropMeritsFlaws,
    havens: _dropHavens,
    touchstones: _dropTouchstones,
    ...presetClean
  } = preset;
  const basePreset = resolvedId === 'wod' ? presetClean : preset;

  const editionCards = isWodV5 ? buildWodV5EditionCards(freshCards) : freshCards;
  const wodEdition =
    resolvedId === 'wod' &&
    (defaultXpRulePreset === 'storyteller-v20' || defaultXpRulePreset === 'vampire-v5')
      ? defaultXpRulePreset
      : null;
  const lang: AppLanguage = identity?.language ?? 'pt-BR';
  const matchedClan =
    wodEdition && customSecondaryTrait
      ? findClanByIdOrName(customSecondaryTrait, wodEdition)
      : null;
  const customWeakness = identity?.clanWeakness?.trim();
  const customBane = identity?.clanBane?.trim();
  const customCompulsion = identity?.clanCompulsion?.trim();

  const resolvedCards = wodEdition
    ? editionCards.map((card) => {
        if (card.id !== 'card_identidade') return card;
        return {
          ...card,
          fields: card.fields.map((f) => {
            const fk = (f.key ?? '').trim().toLowerCase();
            if (fk === 'clan_weakness') {
              if (customWeakness) return { ...f, value: customWeakness };
              if (matchedClan?.edition === 'storyteller-v20') {
                return { ...f, value: matchedClan.weakness[lang] };
              }
            } else if (fk === 'clan_bane') {
              if (customBane) return { ...f, value: customBane };
              if (matchedClan?.edition === 'vampire-v5') {
                return { ...f, value: matchedClan.bane[lang] };
              }
            } else if (fk === 'clan_compulsion') {
              if (customCompulsion) return { ...f, value: customCompulsion };
              if (matchedClan?.edition === 'vampire-v5') {
                return { ...f, value: matchedClan.compulsion[lang] };
              }
            }
            return f;
          }),
        };
      })
    : editionCards;

  return {
    ...basePreset,
    ...(isWodV5
      ? {
          systemName: 'VAMPIRE: THE MASQUERADE // V5',
          systemCode: '/SYS: WORLD OF DARKNESS · VAMPIRE V5',
          touchstones: [],
          meritsFlaws: [],
          havens: [],
        }
      : {}),
    ...(isWodV20
      ? {
          bloodPool: getBloodPoolMaxByGeneration(13),
          virtues: { conscience: 1, selfControl: 1, courage: 1 },
          meritsFlaws: [],
          havens: [],
        }
      : {}),
    ...(resolvedId === 'dnd5e'
      ? {
          dnd5eState: {
            ...createDefaultDnd5eState({
              level: 1,
              inspiration: false,
              tempHp: 0,
              hitDice: { die: 'd8', current: 1, max: 1 },
            }),
            progression: createDefaultDnd5eProgression(),
          },
        }
      : {}),
    systemId: resolvedId,
    characterName: customCharName ? customCharName.toUpperCase() : defaultNewName,
    revision: 1,
    updatedAt: nowIsoUtc(),
    deviceId: getOrCreateDeviceId(),
    rulePreset: defaultXpRulePreset,
    xpRulePreset: defaultXpRulePreset,
    cards: resolvedCards,
    rollLogs: [],
    xp: {
      totalEarned: 0,
      spent: 0,
      ledger: [],
    },
  };
}

export const createFreshSheetForSystem = createNewSheetForSystem;
