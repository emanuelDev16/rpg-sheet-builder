import type {
  FrenzyKind,
  RulePreset,
  SoakDamageType,
  V5RollStatus,
  VariableMap,
  WodOutcome,
} from './formula.ts';
import type { AppLanguage } from './i18n.ts';
import type { DisciplineAffinity } from './wodClansDisciplinesCatalog.ts';
import type {
  Dnd5eRollMode,
  Dnd5eState,
} from './dnd5eRules.ts';
import type {
  CyberpunkArmorLocation,
  CyberpunkArmorPiece,
  CyberpunkArmorState,
  CyberpunkCriticalInjuryEntry,
  CyberpunkCyberwareEntry,
  CyberpunkHumanityState,
  CyberpunkState,
  CyberpunkWeaponEntry,
} from './cyberpunkRules.ts';

export type { RulePreset, SoakDamageType };
export type {
  CyberpunkArmorLocation,
  CyberpunkArmorPiece,
  CyberpunkArmorState,
  CyberpunkCriticalInjuryEntry,
  CyberpunkCyberwareEntry,
  CyberpunkHumanityState,
  CyberpunkState,
  CyberpunkWeaponEntry,
};
export type {
  Dnd5eAbilityKey,
  Dnd5eDeathSavesState,
  Dnd5eHitDiceState,
  Dnd5eHitDieType,
  Dnd5eRollMode,
  Dnd5eSaveProficiencies,
  Dnd5eSkillKey,
  Dnd5eSkillProficiencies,
  Dnd5eSkillProficiency,
  Dnd5eSpellcastingAbilityKey,
  Dnd5eSpellcastingState,
  Dnd5eSpellSlotEntry,
  Dnd5eState,
} from './dnd5eRules.ts';
export type {
  Dnd5eHpMethod,
  Dnd5eMilestoneStyle,
  Dnd5eProgressionEntry,
  Dnd5eProgressionEntryKind,
  Dnd5eProgressionMode,
  Dnd5eProgressionSnapshot,
  Dnd5eProgressionState,
  Dnd5eSessionProgress,
  Dnd5eXpProgress,
} from './dnd5eProgression.ts';

export const DEVICE_ID_STORAGE_KEY = 'grid_sheet_device_id_v1';

let fallbackInMemoryDeviceId: string | null = null;

function generateUuidV4(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function getOrCreateDeviceId(
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null,
): string {
  const targetStorage =
    storage !== undefined
      ? storage
      : typeof globalThis !== 'undefined' && 'localStorage' in globalThis
        ? globalThis.localStorage
        : null;

  if (targetStorage) {
    try {
      const existing = targetStorage.getItem(DEVICE_ID_STORAGE_KEY);
      if (typeof existing === 'string' && existing.trim().length > 0) {
        return existing.trim();
      }
      const created = generateUuidV4();
      targetStorage.setItem(DEVICE_ID_STORAGE_KEY, created);
      fallbackInMemoryDeviceId = created;
      return created;
    } catch {
      // Fall through to in-memory UUID when storage is blocked
    }
  }

  if (!fallbackInMemoryDeviceId) {
    fallbackInMemoryDeviceId = generateUuidV4();
  }
  return fallbackInMemoryDeviceId;
}

export function nowIsoUtc(): string {
  return new Date().toISOString();
}

export type TabId = 'geral' | 'magias' | 'xp';
export type AppMode = 'jogo' | 'edicao';
export type SystemId = 'wod' | 'dnd5e' | 'cyberpunk' | 'default' | 'blank';

export interface SystemOption {
  id: SystemId;
  label: string;
  shortLabel: string;
  description: string;
}

export const SYSTEM_OPTIONS: SystemOption[] = [
  {
    id: 'wod',
    label: 'WORLD OF DARKNESS (STORYTELLER d10)',
    shortLabel: 'WOD · STORYTELLER d10',
    description: 'Atributos, Health (Superficial/Aggravated), Willpower, Hunger, Disciplines e pools Nd10',
  },
  {
    id: 'dnd5e',
    label: 'D&D 5E (D20 SYSTEM)',
    shortLabel: 'D&D 5E · d20',
    description: '6 Atributos D&D 5e, Modificadores, HP, Slots de Magia, Perícias e 1d20',
  },
  {
    id: 'cyberpunk',
    label: 'NET//RUNNER D10 PROTOCOL',
    shortLabel: 'CYBERPUNK · d10',
    description: 'Sistema cyberpunk 1d10 com Reflexos, Interface e Invasão ICE',
  },
  {
    id: 'default',
    label: 'SISTEMA GENÉRICO EXEMPLO (D20)',
    shortLabel: 'GENÉRICO · d20',
    description: 'Atributos D20, PV segmentado, mochila com peso e módulo arcano',
  },
  {
    id: 'blank',
    label: 'CUSTOM · CRIAR DO ZERO',
    shortLabel: 'CUSTOM · DO ZERO',
    description: 'Ficha vazia para criar cada bloco e cada campo manualmente no Modo Edição',
  },
];

export type FieldKind =
  | 'number'
  | 'text'
  | 'calculated'
  | 'resource'
  | 'boolean'
  | 'roll'
  | 'repeatable';

export type AttributeGroup = 'physical' | 'social' | 'mental';

export interface RepeatableRow {
  id: string;
  col1: string;
  col2: number | string;
}

export interface SheetField {
  id: string;
  key: string; // variable identifier used in formulas (e.g. 'forca', 'mod_forca')
  label: string;
  kind: FieldKind;
  attributeGroup?: AttributeGroup;
  value?: number | string | boolean;
  max?: number;
  maxFormula?: string;
  damageTrack?: boolean;
  bashingDamage?: number;
  lethalDamage?: number;
  superficialDamage?: number;
  aggravatedDamage?: number;
  stains?: number;
  soakDamageType?: SoakDamageType;
  formula?: string;
  showPlus?: boolean;
  rollLabel?: string;
  rollExpr?: string;
  rollDifficulty?: number;
  rollDifficultyV5?: number;
  rollSpecialty?: boolean;
  rollMod?: number;
  isSoak?: boolean;
  xpCategory?: FieldXpCategory;
  columns?: [string, string];
  col2Type?: 'number' | 'text';
  rows?: RepeatableRow[];
  hint?: string;
  placeholder?: string;
}

export interface SheetCard {
  id: string;
  tab: TabId;
  code: string; // e.g. "//ATRIBUTOS"
  title: string;
  colSpan?: 1 | 2;
  fields: SheetField[];
}

export interface RollLogEntry {
  id: string;
  timestamp: string;
  label: string;
  total: number;
  formula: string;
  breakdown: string;
  rolls?: number[];
  difficulty?: number;
  specialty?: boolean;
  willpowerUsed?: boolean;
  isSoak?: boolean;
  soakDamageType?: SoakDamageType;
  onesCount?: number;
  canceledOnes?: number;
  doubledTensCount?: number;
  outcome?: WodOutcome;
  status?: V5RollStatus;
  margin?: number;
  isCritical?: boolean;
  isFumble?: boolean;
  isPoolRoll?: boolean;
  rulePreset?: RulePreset;
  woundPenalty?: number;
  normalDice?: number[];
  normalRolls?: number[];
  hungerDice?: number;
  hungerRolls?: number[];
  messyCritical?: boolean;
  isMessyCritical?: boolean;
  bestialFailure?: boolean;
  isBestialFailure?: boolean;
  critPairsCount?: number;
  isRouseCheck?: boolean;
  isBloodSurge?: boolean;
  isWillpowerReroll?: boolean;
  isRemorseCheck?: boolean;
  isFrenzyRoll?: boolean;
  frenzyKind?: FrenzyKind;
  humanityLost?: boolean;
  rerolledIndices?: number[];
  d20Mode?: Dnd5eRollMode;
  d20Dice?: number[];
  d20Kept?: number;
  d20Discarded?: number | null;
  isDeathSave?: boolean;
}

export type XpUpgradeCategory = 'attribute' | 'skill' | 'discipline' | 'virtue';
export type FieldXpCategory = XpUpgradeCategory | DisciplineAffinity | 'advantage';
export type XpRulePreset = RulePreset;

export interface VirtuesState {
  conscience: number;
  selfControl: number;
  courage: number;
}

export interface TouchstoneEntry {
  id: string;
  conviction: string;
  touchstone: string;
  notes?: string;
}

export type MeritFlawKind = 'merit' | 'flaw';

export interface MeritFlawEntry {
  id: string;
  kind: MeritFlawKind;
  name: string;
  rating: number;
  notes?: string;
  catalogId?: string;
}

export interface HavenEntry {
  id: string;
  name: string;
  location?: string;
  rating: number;
  traits: string[];
  notes?: string;
}

export type RelationshipNodeKind =
  | 'pc'
  | 'sire'
  | 'touchstone'
  | 'coterie'
  | 'ally'
  | 'contact'
  | 'mawla'
  | 'rival'
  | 'other';

export type RelationshipEdgeTone = 'bond' | 'neutral' | 'strain' | 'hostile';

export interface RelationshipNode {
  id: string;
  label: string;
  kind: RelationshipNodeKind;
  role?: string;
  notes?: string;
  x: number;
  y: number;
}

export interface RelationshipEdge {
  id: string;
  sourceId: string;
  targetId: string;
  label: string;
  tone: RelationshipEdgeTone;
  directional?: boolean;
}

export interface RelationshipMapData {
  nodes: RelationshipNode[];
  edges: RelationshipEdge[];
}

export interface WodPoolMacro {
  id: string;
  label: string;
  primaryTraitId: string;
  secondaryTraitId?: string;
  modifier?: number;
  difficulty?: number;
  specialty?: boolean;
}

export interface XpLedgerEntry {
  id: string;
  timestamp: string;
  kind: 'award' | 'upgrade';
  delta: number;
  xpSpent?: number;
  label: string;
  fieldId?: string;
  category?: XpUpgradeCategory;
  fromValue?: number;
  toValue?: number;
  createdField?: boolean;
  createdFieldIds?: string[];
  createdCardId?: string;
  prevSpecialtyLabel?: string;
  prevRollSpecialty?: boolean;
}

export interface XpState {
  totalEarned: number;
  spent: number;
  ledger: XpLedgerEntry[];
}

export interface CharacterSheetState {
  id?: string;
  systemId?: SystemId;
  systemName: string;
  systemCode: string;
  characterName: string;
  revision: number;
  updatedAt: string;
  deviceId: string;
  rulePreset?: RulePreset;
  xpRulePreset?: XpRulePreset;
  customUseNewLevelBase?: boolean;
  bloodPool?: number;
  bloodSurge?: boolean;
  stains?: number;
  virtues?: VirtuesState;
  touchstones?: TouchstoneEntry[];
  meritsFlaws?: MeritFlawEntry[];
  havens?: HavenEntry[];
  relationshipMap?: RelationshipMapData;
  poolMacros?: WodPoolMacro[];
  dnd5eState?: Dnd5eState;
  cyberpunkState?: CyberpunkState;
  cards: SheetCard[];
  rollLogs: RollLogEntry[];
  xp?: XpState;
}

export type Sheet = CharacterSheetState;

export type CanonicalFieldType =
  | 'number'
  | 'text'
  | 'resource'
  | 'calculated'
  | 'boolean'
  | 'dots'
  | 'roll_button'
  | 'repeatable_list';

export interface CanonicalRollConfig {
  mode: 'standard' | 'storyteller_skill' | 'storyteller_soak';
  expression: string;
  difficulty?: number;
  specialty?: boolean;
  useWillpower?: boolean;
}

export interface CanonicalField {
  id: string;
  label: string;
  type: CanonicalFieldType;
  value?: number | string | boolean | null;
  maxValue?: number | null;
  maxDots?: number;
  formula?: string;
  rollConfig?: CanonicalRollConfig;
  subFields?: CanonicalField[];
  rows?: Array<Record<string, number | string | boolean | null>>;
}

export interface CanonicalBentoCard {
  id: string;
  tag?: string;
  title: string;
  columns: number;
  fields: CanonicalField[];
}

export interface CanonicalTab {
  id: string;
  title: string;
  cards: CanonicalBentoCard[];
}

export interface CanonicalSheet {
  id: string;
  name: string;
  systemId: string;
  revision: number;
  updatedAt: string;
  deviceId: string;
  tabs: CanonicalTab[];
}

export interface WorkspaceState {
  activeSystemId: SystemId;
  sheetsBySystem: Partial<Record<SystemId, CharacterSheetState>>;
}

export interface ComputedFieldInfo {
  value: number;
  formatted: string;
  ok: boolean;
  error?: string;
}

export interface SheetEvaluation {
  variables: VariableMap;
  computedByFieldId: Record<string, ComputedFieldInfo>;
  formulaErrors: Array<{ fieldId: string; label: string; error: string }>;
  totalCargoWeight: number;
}

export interface HumanityStainsResult {
  humanity: number;
  stains: number;
  overflowStains: number;
  isDegenerating: boolean;
  remorsePool: number;
}

export interface V5WillpowerState {
  max: number;
  superficial: number;
  aggravated: number;
  available: number;
  isImpaired: boolean;
  isFullyAggravated: boolean;
}

export type WodEdition = 'vampire-v5' | 'storyteller-v20';

export interface WodClanPreset {
  id: string;
  editions: readonly WodEdition[];
  labels: Record<'pt-BR' | 'en' | 'es', string>;
  clanDisciplines: readonly string[];
  isCaitiff: boolean;
  isThinBlood?: boolean;
}

export interface NewSheetIdentityInput {
  characterName?: string;
  name?: string;
  secondaryTrait?: string;
  clan?: string;
  rulePreset?: RulePreset;
  edition?: WodEdition;
  language?: AppLanguage;
  clanWeakness?: string;
  clanBane?: string;
  clanCompulsion?: string;
  localeOptions?: {
    newCharacterName?: string;
    customSystemName?: string;
    customSystemCode?: string;
  };
}

export interface ParsedImportPayloadResult {
  valid: boolean;
  sheets: CharacterSheetState[];
  errors: string[];
}

export interface WodAttributeSpec {
  id: string;
  key: string;
  label: string;
  attributeGroup: AttributeGroup;
}

export interface WodIdentitySpec {
  id: string;
  key: string;
  label: string;
  placeholder?: string;
}

export const WOD_V20_ATTRIBUTE_SPECS: readonly WodAttributeSpec[] = [
  { id: 'f_strength', key: 'strength', label: 'STRENGTH', attributeGroup: 'physical' },
  { id: 'f_dexterity', key: 'dexterity', label: 'DEXTERITY', attributeGroup: 'physical' },
  { id: 'f_stamina', key: 'stamina', label: 'STAMINA', attributeGroup: 'physical' },
  { id: 'f_charisma', key: 'charisma', label: 'CHARISMA', attributeGroup: 'social' },
  { id: 'f_manipulation', key: 'manipulation', label: 'MANIPULATION', attributeGroup: 'social' },
  { id: 'f_appearance', key: 'appearance', label: 'APPEARANCE', attributeGroup: 'social' },
  { id: 'f_perception', key: 'perception', label: 'PERCEPTION', attributeGroup: 'mental' },
  { id: 'f_intelligence', key: 'intelligence', label: 'INTELLIGENCE', attributeGroup: 'mental' },
  { id: 'f_wits', key: 'wits', label: 'WITS', attributeGroup: 'mental' },
];

export const WOD_V5_ATTRIBUTE_SPECS: readonly WodAttributeSpec[] = [
  { id: 'f_strength', key: 'strength', label: 'STRENGTH', attributeGroup: 'physical' },
  { id: 'f_dexterity', key: 'dexterity', label: 'DEXTERITY', attributeGroup: 'physical' },
  { id: 'f_stamina', key: 'stamina', label: 'STAMINA', attributeGroup: 'physical' },
  { id: 'f_charisma', key: 'charisma', label: 'CHARISMA', attributeGroup: 'social' },
  { id: 'f_manipulation', key: 'manipulation', label: 'MANIPULATION', attributeGroup: 'social' },
  { id: 'f_composure', key: 'composure', label: 'COMPOSURE', attributeGroup: 'social' },
  { id: 'f_intelligence', key: 'intelligence', label: 'INTELLIGENCE', attributeGroup: 'mental' },
  { id: 'f_wits', key: 'wits', label: 'WITS', attributeGroup: 'mental' },
  { id: 'f_resolve', key: 'resolve', label: 'RESOLVE', attributeGroup: 'mental' },
];

export const WOD_V20_IDENTITY_SPECS: readonly WodIdentitySpec[] = [
  { id: 'f_concept', key: 'concept', label: 'CONCEPT' },
  { id: 'f_sire', key: 'sire', label: 'SIRE' },
  { id: 'f_chronicle', key: 'chronicle', label: 'CHRONICLE' },
  { id: 'f_nature', key: 'nature', label: 'NATURE' },
  { id: 'f_demeanor', key: 'demeanor', label: 'DEMEANOR' },
  { id: 'f_clan_weakness', key: 'clan_weakness', label: 'CLAN WEAKNESS' },
];

export const WOD_V5_IDENTITY_SPECS: readonly WodIdentitySpec[] = [
  { id: 'f_concept', key: 'concept', label: 'CONCEPT' },
  { id: 'f_sire', key: 'sire', label: 'SIRE' },
  { id: 'f_chronicle', key: 'chronicle', label: 'CHRONICLE' },
  { id: 'f_predator_type', key: 'predator_type', label: 'PREDATOR TYPE', placeholder: 'Siren' },
  { id: 'f_ambition', key: 'ambition', label: 'AMBITION', placeholder: 'Control the Harbor Elysium' },
  { id: 'f_desire', key: 'desire', label: 'DESIRE', placeholder: 'Expose the rival Primogen' },
  { id: 'f_clan_bane', key: 'clan_bane', label: 'CLAN BANE', placeholder: 'Rarefied Tastes' },
  { id: 'f_clan_compulsion', key: 'clan_compulsion', label: 'CLAN COMPULSION', placeholder: 'Arrogance' },
];

export function detectSystemId(sheet: CharacterSheetState): SystemId {
  if (sheet.systemId) return sheet.systemId;
  const sig = `${sheet.systemName} ${sheet.systemCode}`.toUpperCase();
  if (sig.includes('DARKNESS') || sig.includes('STORYTELLER') || sig.includes('VAMPIRE')) {
    return 'wod';
  }
  if (sig.includes('D&D') || sig.includes('DND') || sig.includes('5E')) {
    return 'dnd5e';
  }
  if (sig.includes('CYBERPUNK') || sig.includes('RUNNER')) {
    return 'cyberpunk';
  }
  if (sig.includes('GENÉRICO') || sig.includes('GENERICO')) {
    return 'default';
  }
  return 'blank';
}

export function touchSheetMetadata(
  sheet: CharacterSheetState,
  options?: { updatedAt?: string; deviceId?: string },
): CharacterSheetState {
  const sysId = detectSystemId(sheet);
  const revision =
    typeof sheet.revision === 'number' && Number.isInteger(sheet.revision) && sheet.revision >= 1
      ? sheet.revision
      : 1;
  return {
    ...sheet,
    id:
      typeof sheet.id === 'string' && sheet.id.trim().length > 0
        ? sheet.id.trim()
        : `sheet_${sysId}`,
    systemId: sysId,
    revision,
    updatedAt: options?.updatedAt ?? nowIsoUtc(),
    deviceId:
      options?.deviceId ??
      (typeof sheet.deviceId === 'string' && sheet.deviceId.trim().length > 0
        ? sheet.deviceId.trim()
        : getOrCreateDeviceId()),
  };
}
