import type {
  LocalizedText, SystemCatalog, SystemCatalogFilterOption,
} from '../../systems/catalogTypes.ts';
import {
  DND5E_CLASSES, DND5E_CLASS_FEATURES, DND5E_CLASS_LABELS, classFeatureToCatalogItem,
} from './classFeatures.ts';
import {
  DND5E_RACES, DND5E_RACE_LABELS, DND5E_RACIAL_TRAITS_AND_FEATS, traitOrFeatToCatalogItem,
} from './racialTraitsAndFeats.ts';
import { DND5E_SPELLS_HIGH } from './spellsHigh.ts';
import { DND5E_SPELLS_LOW } from './spellsLow.ts';
import { DND5E_SPELLS_MID } from './spellsMid.ts';
import {
  DND5E_SPELL_CLASSES, DND5E_SPELL_SCHOOLS, type Dnd5eSpellSchool,
  formatOrdinalEn, spellEntryToCatalogItem, tupleToDnd5eSpell,
} from './types.ts';

export * from './types.ts';
export { DND5E_CLASSES, DND5E_CLASS_LABELS, type Dnd5eClassId } from './classFeatures.ts';
export { DND5E_RACES, DND5E_RACE_LABELS, type Dnd5eRaceId } from './racialTraitsAndFeats.ts';

export const DND5E_SRD_ATTRIBUTION = 'D&D 5e SRD 5.1 (CC-BY-4.0 — Wizards of the Coast LLC)';

export const DND5E_SRD_ATTRIBUTION_I18N: LocalizedText = {
  'pt-BR': 'Baseado no D&D 5e SRD 5.1 (CC-BY-4.0 — Wizards of the Coast LLC)',
  en: 'Based on D&D 5e SRD 5.1 (CC-BY-4.0 — Wizards of the Coast LLC)',
  es: 'Basado en D&D 5e SRD 5.1 (CC-BY-4.0 — Wizards of the Coast LLC)',
};

const SCHOOL_LABELS: Record<Dnd5eSpellSchool, LocalizedText> = {
  abj: { 'pt-BR': 'Abjuração', en: 'Abjuration', es: 'Abjuración' },
  con: { 'pt-BR': 'Conjuração', en: 'Conjuration', es: 'Conjuración' },
  div: { 'pt-BR': 'Adivinhação', en: 'Divination', es: 'Adivinación' },
  enc: { 'pt-BR': 'Encantamento', en: 'Enchantment', es: 'Encantamiento' },
  evo: { 'pt-BR': 'Evocação', en: 'Evocation', es: 'Evocación' },
  ill: { 'pt-BR': 'Ilusão', en: 'Illusion', es: 'Ilusión' },
  nec: { 'pt-BR': 'Necromancia', en: 'Necromancy', es: 'Necromancia' },
  trs: { 'pt-BR': 'Transmutação', en: 'Transmutation', es: 'Transmutación' },
};

function levelOption(level: number): SystemCatalogFilterOption {
  return {
    value: `${level}`,
    label: level === 0
      ? { 'pt-BR': 'Truque', en: 'Cantrip', es: 'Truco' }
      : { 'pt-BR': `${level}º`, en: formatOrdinalEn(level).toLowerCase(), es: `${level}º` },
  };
}

let cachedCatalog: SystemCatalog | null = null;

/** Builds and caches the unified D&D 5e SRD 5.1 SystemCatalog (spells, class features, traits & feats). */
export function buildDnd5eCatalog(): SystemCatalog {
  if (cachedCatalog) return cachedCatalog;

  const spellEntries = [...DND5E_SPELLS_LOW, ...DND5E_SPELLS_MID, ...DND5E_SPELLS_HIGH].map(tupleToDnd5eSpell);
  const spellLevels = Array.from(new Set(spellEntries.map((e) => e.level))).sort((a, b) => a - b);
  const featureLevels = Array.from({ length: 20 }, (_, idx) => idx + 1);

  cachedCatalog = {
    systemId: 'dnd5e',
    attribution: DND5E_SRD_ATTRIBUTION,
    sections: [
      {
        id: 'spells',
        label: { 'pt-BR': 'Magias (SRD 5.1)', en: 'Spells (SRD 5.1)', es: 'Conjuros (SRD 5.1)' },
        filterGroups: [
          {
            id: 'level',
            label: { 'pt-BR': 'Círculo', en: 'Level', es: 'Nivel' },
            options: spellLevels.map(levelOption),
          },
          {
            id: 'classes',
            label: { 'pt-BR': 'Classe', en: 'Class', es: 'Clase' },
            options: DND5E_SPELL_CLASSES.map((c) => ({ value: c, label: DND5E_CLASS_LABELS[c] })),
          },
          {
            id: 'concentration',
            label: { 'pt-BR': 'Concentração', en: 'Concentration', es: 'Concentración' },
            options: [{
              value: 'true',
              label: { 'pt-BR': 'Concentração', en: 'Concentration', es: 'Concentración' },
            }],
          },
          {
            id: 'school',
            label: { 'pt-BR': 'Escola', en: 'School', es: 'Escuela' },
            options: DND5E_SPELL_SCHOOLS.map((s) => ({ value: s, label: SCHOOL_LABELS[s] })),
          },
        ],
        items: spellEntries.map(spellEntryToCatalogItem),
      },
      {
        id: 'class_features',
        label: { 'pt-BR': 'Traços de Classe', en: 'Class Features', es: 'Rasgos de Clase' },
        filterGroups: [
          {
            id: 'classId',
            label: { 'pt-BR': 'Classe', en: 'Class', es: 'Clase' },
            options: DND5E_CLASSES.map((c) => ({ value: c, label: DND5E_CLASS_LABELS[c] })),
          },
          {
            id: 'level',
            label: { 'pt-BR': 'Nível', en: 'Level', es: 'Nivel' },
            options: featureLevels.map((lvl) => ({
              value: `${lvl}`,
              label: { 'pt-BR': `Nv ${lvl}`, en: `Lv ${lvl}`, es: `Nv ${lvl}` },
            })),
          },
        ],
        items: DND5E_CLASS_FEATURES.map(classFeatureToCatalogItem),
      },
      {
        id: 'traits_feats',
        label: { 'pt-BR': 'Traços Raciais & Talentos', en: 'Traits & Feats', es: 'Rasgos y Dotes' },
        filterGroups: [
          {
            id: 'kind',
            label: { 'pt-BR': 'Tipo', en: 'Kind', es: 'Tipo' },
            options: [
              { value: 'racial_trait', label: { 'pt-BR': 'Traço Racial', en: 'Racial Trait', es: 'Rasgo Racial' } },
              { value: 'feat', label: { 'pt-BR': 'Talento', en: 'Feat', es: 'Dote' } },
            ],
          },
          {
            id: 'race',
            label: { 'pt-BR': 'Raça', en: 'Race', es: 'Raza' },
            options: DND5E_RACES.map((r) => ({ value: r, label: DND5E_RACE_LABELS[r] })),
          },
        ],
        items: DND5E_RACIAL_TRAITS_AND_FEATS.map(traitOrFeatToCatalogItem),
      },
    ],
  };

  return cachedCatalog;
}

/** Async wrapper preserved for compatibility with existing catalog callers. */
export function loadDnd5eCatalog(): Promise<SystemCatalog> {
  return Promise.resolve(buildDnd5eCatalog());
}
