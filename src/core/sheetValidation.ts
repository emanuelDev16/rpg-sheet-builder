import { DND5E_SKILLS } from './dnd5eRules.ts';

export interface SheetPayloadValidationResult {
  valid: boolean;
  errors: string[];
}

export const MAX_IMPORT_PAYLOAD_BYTES = 2 * 1024 * 1024;
export const MAX_IMPORT_SHEETS = 100;
export const MAX_VALIDATION_DEPTH = 32;

export const DANGEROUS_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function isValidIsoDateTime(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim().length === 0) return false;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    return false;
  }
  return !Number.isNaN(Date.parse(value));
}

export function findDangerousKeyPath(
  value: unknown,
  path = '$',
  depth = 0,
): string | null {
  if (depth > MAX_VALIDATION_DEPTH) {
    return `${path} (profundidade máxima excedida)`;
  }
  if (!value || typeof value !== 'object') {
    return null;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const hit = findDangerousKeyPath(value[i], `${path}[${i}]`, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.getOwnPropertyNames(record)) {
    if (DANGEROUS_OBJECT_KEYS.has(key)) {
      return `${path}.${key}`;
    }
    const hit = findDangerousKeyPath(record[key], `${path}.${key}`, depth + 1);
    if (hit) return hit;
  }
  return null;
}

const ALLOWED_SYSTEM_IDS = new Set(['wod', 'dnd5e', 'cyberpunk', 'default', 'blank']);
const ALLOWED_TAB_IDS = new Set(['geral', 'magias', 'xp']);
const ALLOWED_FIELD_KINDS = new Set([
  'number',
  'text',
  'calculated',
  'resource',
  'boolean',
  'roll',
  'repeatable',
]);
const ALLOWED_XP_CATEGORIES = new Set(['attribute', 'skill', 'discipline', 'virtue']);
const ALLOWED_FIELD_XP_CATEGORIES = new Set([
  'attribute',
  'skill',
  'discipline',
  'virtue',
  'advantage',
  'discipline_clan',
  'discipline_out_of_clan',
  'discipline_caitiff',
]);
const ALLOWED_ATTRIBUTE_GROUPS = new Set(['physical', 'social', 'mental']);
const ALLOWED_XP_RULE_PRESETS = new Set([
  'storyteller-v20',
  'storyteller_v20',
  'vampire-v5',
  'vampire_v5',
  'custom',
]);
const ALLOWED_SOAK_DAMAGE_TYPES = new Set(['bashing', 'lethal', 'aggravated']);
const ALLOWED_COL2_TYPES = new Set(['number', 'text']);
const ALLOWED_ROLL_STATUSES = new Set([
  'success',
  'critical',
  'messy_critical',
  'failure',
  'bestial_failure',
]);
const ALLOWED_FRENZY_KINDS = new Set(['frenzy', 'rotschreck']);
const ALLOWED_D20_MODES = new Set(['normal', 'advantage', 'disadvantage']);

const ROOT_SHEET_KEYS = new Set([
  'id',
  'systemId',
  'systemName',
  'systemCode',
  'characterName',
  'revision',
  'updatedAt',
  'deviceId',
  'rulePreset',
  'xpRulePreset',
  'customUseNewLevelBase',
  'bloodPool',
  'bloodSurge',
  'stains',
  'virtues',
  'touchstones',
  'meritsFlaws',
  'havens',
  'relationshipMap',
  'poolMacros',
  'dnd5eState',
  'cyberpunkState',
  'tabs',
  'cards',
  'rollLogs',
  'xp',
]);
const VIRTUE_KEYS = new Set(['conscience', 'selfControl', 'courage']);
const TAB_KEYS = new Set(['id', 'label']);
const ROLL_LOG_BOOL_KEYS = [
  'isCritical',
  'isFumble',
  'isPoolRoll',
  'specialty',
  'willpowerUsed',
  'isSoak',
  'messyCritical',
  'isMessyCritical',
  'bestialFailure',
  'isBestialFailure',
  'isRouseCheck',
  'isBloodSurge',
  'isWillpowerReroll',
  'isRemorseCheck',
  'isFrenzyRoll',
  'humanityLost',
  'isDeathSave',
] as const;
const TOUCHSTONE_KEYS = new Set(['id', 'conviction', 'touchstone', 'notes']);
const MERIT_FLAW_KEYS = new Set(['id', 'kind', 'name', 'rating', 'notes', 'catalogId']);
const HAVEN_KEYS = new Set(['id', 'name', 'location', 'rating', 'traits', 'notes']);
const RELATIONSHIP_MAP_KEYS = new Set(['nodes', 'edges']);
const RELATIONSHIP_NODE_KEYS = new Set(['id', 'label', 'kind', 'role', 'notes', 'x', 'y']);
const RELATIONSHIP_EDGE_KEYS = new Set([
  'id',
  'sourceId',
  'targetId',
  'label',
  'tone',
  'directional',
]);
const RELATIONSHIP_NODE_KINDS = new Set([
  'pc',
  'sire',
  'touchstone',
  'coterie',
  'ally',
  'contact',
  'mawla',
  'rival',
  'other',
]);
const RELATIONSHIP_EDGE_TONES = new Set(['bond', 'neutral', 'strain', 'hostile']);
const CARD_KEYS = new Set(['id', 'tab', 'code', 'title', 'colSpan', 'fields']);
const FIELD_KEYS = new Set([
  'id',
  'key',
  'label',
  'kind',
  'value',
  'numValue',
  'textValue',
  'boolValue',
  'max',
  'maxFormula',
  'attributeGroup',
  'damageTrack',
  'bashingDamage',
  'lethalDamage',
  'superficialDamage',
  'aggravatedDamage',
  'stains',
  'soakDamageType',
  'formula',
  'showPlus',
  'rollLabel',
  'rollExpr',
  'rollDifficulty',
  'rollDifficultyV5',
  'rollMod',
  'rollSpecialty',
  'useWillpower',
  'isSoak',
  'xpCategory',
  'columns',
  'col2Type',
  'rows',
  'hint',
  'placeholder',
]);
const ROW_KEYS = new Set(['id', 'col1', 'col2']);
const ROLL_LOG_KEYS = new Set([
  'id',
  'timestamp',
  'label',
  'total',
  'formula',
  'breakdown',
  'isCritical',
  'isFumble',
  'isPoolRoll',
  'rolls',
  'difficulty',
  'specialty',
  'willpowerUsed',
  'isSoak',
  'soakDamageType',
  'doubledTensCount',
  'onesCount',
  'canceledOnes',
  'outcome',
  'status',
  'margin',
  'rulePreset',
  'woundPenalty',
  'normalDice',
  'normalRolls',
  'hungerDice',
  'hungerRolls',
  'messyCritical',
  'isMessyCritical',
  'bestialFailure',
  'isBestialFailure',
  'critPairsCount',
  'isRouseCheck',
  'isBloodSurge',
  'isWillpowerReroll',
  'isRemorseCheck',
  'isFrenzyRoll',
  'frenzyKind',
  'humanityLost',
  'rerolledIndices',
  'd20Mode',
  'd20Dice',
  'd20Kept',
  'd20Discarded',
  'isDeathSave',
]);
const DND5E_STATE_KEYS = new Set([
  'level',
  'inspiration',
  'tempHp',
  'hitDice',
  'deathSaves',
  'saveProficiencies',
  'skillProficiencies',
  'spellcasting',
  'progression',
]);
const DND5E_PROGRESSION_KEYS = new Set([
  'mode',
  'milestoneStyle',
  'xpTotal',
  'sessionsCount',
  'sessionsPerLevel',
  'history',
]);
const DND5E_PROGRESSION_ENTRY_KEYS = new Set([
  'id',
  'timestamp',
  'kind',
  'deltaXp',
  'deltaSessions',
  'fromLevel',
  'toLevel',
  'hpGain',
  'hpMethod',
  'note',
]);
const DND5E_PROGRESSION_MODES = new Set(['xp', 'milestone']);
const DND5E_MILESTONE_STYLES = new Set(['sessions', 'free']);
const DND5E_PROGRESSION_KINDS = new Set(['xp_gain', 'session', 'milestone', 'level_up']);
const DND5E_HP_METHODS = new Set(['average', 'roll', 'manual']);
const DND5E_HIT_DICE_KEYS = new Set(['die', 'current', 'max']);
const DND5E_DEATH_SAVE_KEYS = new Set(['successes', 'failures']);
const DND5E_ABILITY_KEYS = new Set(['str', 'dex', 'con', 'int', 'wis', 'cha']);
const DND5E_SKILL_KEYS = new Set(DND5E_SKILLS.map((s) => s.key));
const DND5E_SKILL_PROF_VALUES = new Set(['none', 'proficient', 'expertise']);
const DND5E_SPELLCASTING_KEYS = new Set(['ability', 'slots']);
const DND5E_SPELL_SLOT_KEYS = new Set(['level', 'max', 'used']);
const CYBERPUNK_STATE_KEYS = new Set(['armor', 'humanity', 'cyberware', 'weapons', 'criticalInjuries']);
const CYBERPUNK_ARMOR_KEYS = new Set(['head', 'body']);
const CYBERPUNK_ARMOR_PIECE_KEYS = new Set(['sp', 'maxSp']);
const CYBERPUNK_HUMANITY_KEYS = new Set(['current', 'max', 'baseEmp']);
const CYBERPUNK_CYBERWARE_KEYS = new Set(['id', 'name', 'slot', 'humanityLoss', 'notes']);
const CYBERPUNK_WEAPON_KEYS = new Set([
  'id',
  'name',
  'skillKey',
  'damageFormula',
  'rof',
  'ammoCurrent',
  'ammoMax',
  'notes',
]);
const CYBERPUNK_INJURY_KEYS = new Set(['id', 'name', 'effect', 'treated']);
const XP_STATE_KEYS = new Set([
  'totalEarned',
  'spent',
  'ledger',
  'outOfClanFieldIds',
  'customMultipliers',
  'xpRulePreset',
  'customUseNewLevelBase',
]);
const XP_LEDGER_KEYS = new Set([
  'id',
  'timestamp',
  'kind',
  'delta',
  'xpSpent',
  'label',
  'fieldId',
  'category',
  'fromValue',
  'toValue',
  'createdField',
  'createdFieldIds',
  'createdCardId',
  'prevSpecialtyLabel',
  'prevRollSpecialty',
]);
const POOL_MACRO_KEYS = new Set([
  'id',
  'label',
  'primaryTraitId',
  'secondaryTraitId',
  'modifier',
  'difficulty',
  'specialty',
]);

function checkPlainObject(
  value: unknown,
  path: string,
  allowedKeys: Set<string>,
  errors: string[],
): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    errors.push(`${path}: esperado objeto JSON.`);
    return false;
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.getOwnPropertyNames(obj)) {
    if (DANGEROUS_OBJECT_KEYS.has(key)) {
      errors.push(`${path}: chave proibida "${key}" (risco de Prototype Pollution).`);
    } else if (!allowedKeys.has(key)) {
      errors.push(`${path}: propriedade não permitida "${key}" (additionalProperties: false).`);
    }
  }
  return true;
}

function hasAllowedString(value: unknown, allowed: Set<string> | readonly string[]): boolean {
  if (typeof value !== 'string') return false;
  return allowed instanceof Set ? allowed.has(value) : allowed.includes(value);
}

function formatInvalidValue(value: unknown): string {
  return typeof value === 'string' ? value : typeof value;
}

function checkInt(
  val: unknown,
  path: string,
  errors: string[],
  opts: { min?: number; max?: number; optional?: boolean } = {},
): void {
  if (opts.optional && val === undefined) return;
  if (
    typeof val !== 'number' ||
    !Number.isInteger(val) ||
    (opts.min !== undefined && val < opts.min) ||
    (opts.max !== undefined && val > opts.max)
  ) {
    if (opts.min !== undefined && opts.max !== undefined) {
      errors.push(`${path}: deve ser inteiro entre ${opts.min} e ${opts.max}.`);
    } else if (opts.min !== undefined) {
      errors.push(`${path}: deve ser inteiro >= ${opts.min}.`);
    } else {
      errors.push(`${path}: deve ser inteiro.`);
    }
  }
}

function checkStr(
  val: unknown,
  path: string,
  errors: string[],
  opts: { min?: number; max: number; optional?: boolean; pattern?: RegExp },
): void {
  if (opts.optional && val === undefined) return;
  const min = opts.min ?? 0;
  if (
    typeof val !== 'string' ||
    val.length < min ||
    val.length > opts.max ||
    (opts.pattern && !opts.pattern.test(val))
  ) {
    errors.push(
      opts.optional
        ? `${path}: string inválida (${min}..${opts.max} caracteres).`
        : `${path}: string obrigatória (${min}..${opts.max} caracteres).`,
    );
  }
}

function checkBool(val: unknown, path: string, errors: string[], optional = false): void {
  if (optional && val === undefined) return;
  if (typeof val !== 'boolean') {
    errors.push(`${path}: deve ser booleano.`);
  }
}

function checkFiniteNumber(
  val: unknown,
  path: string,
  errors: string[],
  min: number,
  max: number,
): void {
  if (typeof val !== 'number' || !Number.isFinite(val) || val < min || val > max) {
    errors.push(`${path}: deve ser número finito entre ${min} e ${max}.`);
  }
}

function checkEnum(
  val: unknown,
  path: string,
  allowed: Set<string> | readonly string[],
  errors: string[],
  optional = false,
): void {
  if (optional && val === undefined) return;
  if (!hasAllowedString(val, allowed)) {
    errors.push(`${path}: valor inválido "${formatInvalidValue(val)}".`);
  }
}

function checkIntArray(
  val: unknown,
  path: string,
  errors: string[],
  opts: { maxItems?: number; min?: number; max?: number; optional?: boolean } = {},
): void {
  if (opts.optional && val === undefined) return;
  if (
    !Array.isArray(val) ||
    (opts.maxItems !== undefined && val.length > opts.maxItems) ||
    val.some(
      (item) =>
        typeof item !== 'number' ||
        !Number.isInteger(item) ||
        (opts.min !== undefined && item < opts.min) ||
        (opts.max !== undefined && item > opts.max),
    )
  ) {
    errors.push(`${path}: esperado array de inteiros válido.`);
  }
}

function validateSheetField(field: unknown, fPath: string, errors: string[]): void {
  if (!checkPlainObject(field, fPath, FIELD_KEYS, errors)) return;
  if (
    typeof field.id !== 'string' ||
    field.id.length < 1 ||
    field.id.length > 64 ||
    !/^[a-zA-Z0-9_-]+$/.test(field.id)
  ) {
    errors.push(`${fPath}.id: identificador inválido.`);
  }
  checkStr(field.key, `${fPath}.key`, errors, { min: 1, max: 64 });
  checkStr(field.label, `${fPath}.label`, errors, { min: 1, max: 100 });
  if (!hasAllowedString(field.kind, ALLOWED_FIELD_KINDS)) {
    errors.push(`${fPath}.kind: tipo de campo inválido "${formatInvalidValue(field.kind)}".`);
  }
  if (field.value !== undefined && field.value !== null) {
    const isValidValue =
      typeof field.value === 'boolean' ||
      (typeof field.value === 'string' && field.value.length <= 20000) ||
      (typeof field.value === 'number' && Number.isFinite(field.value));
    if (!isValidValue) {
      errors.push(`${fPath}.value: valor inválido ou excede limite permitido.`);
    }
  }
  if (
    field.numValue !== undefined &&
    field.numValue !== null &&
    (typeof field.numValue !== 'number' || !Number.isFinite(field.numValue))
  ) {
    errors.push(`${fPath}.numValue: deve ser número finito ou null.`);
  }
  if (field.textValue !== undefined && field.textValue !== null && typeof field.textValue !== 'string') {
    errors.push(`${fPath}.textValue: deve ser string ou null.`);
  }
  if (field.boolValue !== undefined && field.boolValue !== null && typeof field.boolValue !== 'boolean') {
    errors.push(`${fPath}.boolValue: deve ser booleano ou null.`);
  }
  if (
    (field.id === 'f_blood_potency' ||
      (typeof field.key === 'string' && field.key.trim().toLowerCase() === 'blood_potency')) &&
    field.kind === 'number' &&
    typeof field.value === 'number' &&
    (!Number.isInteger(field.value) || field.value < 0 || field.value > 10)
  ) {
    errors.push(`${fPath}.value: blood_potency deve ser inteiro entre 0 e 10.`);
  }
  checkInt(field.max, `${fPath}.max`, errors, { min: 1, max: 100000, optional: true });
  checkStr(field.maxFormula, `${fPath}.maxFormula`, errors, { max: 256, optional: true });
  checkStr(field.formula, `${fPath}.formula`, errors, { max: 256, optional: true });
  checkBool(field.showPlus, `${fPath}.showPlus`, errors, true);
  checkStr(field.rollLabel, `${fPath}.rollLabel`, errors, { max: 80, optional: true });
  checkStr(field.rollExpr, `${fPath}.rollExpr`, errors, { max: 256, optional: true });
  checkInt(field.rollMod, `${fPath}.rollMod`, errors, { min: -100, max: 100, optional: true });
  if (
    field.attributeGroup !== undefined &&
    !hasAllowedString(field.attributeGroup, ALLOWED_ATTRIBUTE_GROUPS)
  ) {
    errors.push(`${fPath}.attributeGroup: grupo inválido "${formatInvalidValue(field.attributeGroup)}".`);
  }
  checkBool(field.damageTrack, `${fPath}.damageTrack`, errors, true);
  checkEnum(field.soakDamageType, `${fPath}.soakDamageType`, ALLOWED_SOAK_DAMAGE_TYPES, errors, true);
  checkInt(field.rollDifficulty, `${fPath}.rollDifficulty`, errors, { min: 1, max: 10, optional: true });
  checkInt(field.rollDifficultyV5, `${fPath}.rollDifficultyV5`, errors, { min: 1, max: 10, optional: true });
  checkBool(field.rollSpecialty, `${fPath}.rollSpecialty`, errors, true);
  checkBool(field.useWillpower, `${fPath}.useWillpower`, errors, true);
  checkBool(field.isSoak, `${fPath}.isSoak`, errors, true);
  if (
    field.xpCategory !== undefined &&
    !hasAllowedString(field.xpCategory, ALLOWED_FIELD_XP_CATEGORIES)
  ) {
    errors.push(`${fPath}.xpCategory: categoria XP inválida "${formatInvalidValue(field.xpCategory)}".`);
  }
  checkInt(field.bashingDamage, `${fPath}.bashingDamage`, errors, { min: 0, max: 100000, optional: true });
  checkInt(field.lethalDamage, `${fPath}.lethalDamage`, errors, { min: 0, max: 100000, optional: true });
  checkInt(field.superficialDamage, `${fPath}.superficialDamage`, errors, { min: 0, max: 100000, optional: true });
  checkInt(field.aggravatedDamage, `${fPath}.aggravatedDamage`, errors, { min: 0, max: 100000, optional: true });
  checkInt(field.stains, `${fPath}.stains`, errors, { min: 0, max: 10, optional: true });
  if (field.columns !== undefined) {
    if (
      !Array.isArray(field.columns) ||
      field.columns.length > 4 ||
      field.columns.some((c) => typeof c !== 'string' || c.length > 64)
    ) {
      errors.push(`${fPath}.columns: esperado array de até 4 strings (máx 64 caracteres).`);
    }
  }
  checkEnum(field.col2Type, `${fPath}.col2Type`, ALLOWED_COL2_TYPES, errors, true);
  checkStr(field.hint, `${fPath}.hint`, errors, { max: 240, optional: true });
  checkStr(field.placeholder, `${fPath}.placeholder`, errors, { max: 240, optional: true });
  if (field.rows !== undefined) {
    if (!Array.isArray(field.rows) || field.rows.length > 200) {
      errors.push(`${fPath}.rows: esperado array com até 200 linhas.`);
    } else {
      field.rows.forEach((row, rIdx) => {
        const rPath = `${fPath}.rows[${rIdx}]`;
        if (!checkPlainObject(row, rPath, ROW_KEYS, errors)) return;
        checkStr(row.id, `${rPath}.id`, errors, { min: 1, max: 64 });
        checkStr(row.col1, `${rPath}.col1`, errors, { max: 200 });
        if (
          typeof row.col2 !== 'string' &&
          (typeof row.col2 !== 'number' || !Number.isFinite(row.col2))
        ) {
          errors.push(`${rPath}.col2: deve ser string ou número finito.`);
        }
      });
    }
  }
}

function validateRollLogEntry(log: unknown, lPath: string, errors: string[]): void {
  if (!checkPlainObject(log, lPath, ROLL_LOG_KEYS, errors)) return;
  checkStr(log.id, `${lPath}.id`, errors, { min: 1, max: 64 });
  checkStr(log.timestamp, `${lPath}.timestamp`, errors, { min: 1, max: 40 });
  checkStr(log.label, `${lPath}.label`, errors, { min: 1, max: 120 });
  if (typeof log.total !== 'number' || !Number.isFinite(log.total)) {
    errors.push(`${lPath}.total: número finito obrigatório.`);
  }
  checkStr(log.formula, `${lPath}.formula`, errors, { max: 256 });
  checkStr(log.breakdown, `${lPath}.breakdown`, errors, { max: 512 });

  for (const bk of ROLL_LOG_BOOL_KEYS) {
    checkBool(log[bk], `${lPath}.${bk}`, errors, true);
  }

  checkIntArray(log.rolls, `${lPath}.rolls`, errors, { optional: true });
  checkIntArray(log.normalDice, `${lPath}.normalDice`, errors, { optional: true });
  checkIntArray(log.normalRolls, `${lPath}.normalRolls`, errors, { optional: true });
  checkIntArray(log.hungerRolls, `${lPath}.hungerRolls`, errors, { optional: true });
  checkIntArray(log.rerolledIndices, `${lPath}.rerolledIndices`, errors, { optional: true });
  if (log.hungerDice !== undefined) {
    const validInt = typeof log.hungerDice === 'number' && Number.isInteger(log.hungerDice);
    const validArr =
      Array.isArray(log.hungerDice) &&
      log.hungerDice.every((d) => typeof d === 'number' && Number.isInteger(d));
    if (!validInt && !validArr) {
      errors.push(`${lPath}.hungerDice: deve ser inteiro ou array de inteiros.`);
    }
  }

  checkInt(log.difficulty, `${lPath}.difficulty`, errors, { min: 1, max: 10, optional: true });
  checkEnum(log.soakDamageType, `${lPath}.soakDamageType`, ALLOWED_SOAK_DAMAGE_TYPES, errors, true);
  checkInt(log.doubledTensCount, `${lPath}.doubledTensCount`, errors, { min: 0, optional: true });
  checkInt(log.onesCount, `${lPath}.onesCount`, errors, { min: 0, optional: true });
  checkInt(log.canceledOnes, `${lPath}.canceledOnes`, errors, { min: 0, optional: true });
  checkInt(log.critPairsCount, `${lPath}.critPairsCount`, errors, { min: 0, optional: true });
  checkStr(log.outcome, `${lPath}.outcome`, errors, { max: 80, optional: true });
  checkEnum(log.status, `${lPath}.status`, ALLOWED_ROLL_STATUSES, errors, true);
  checkInt(log.margin, `${lPath}.margin`, errors, { optional: true });
  checkEnum(log.rulePreset, `${lPath}.rulePreset`, ALLOWED_XP_RULE_PRESETS, errors, true);
  checkInt(log.woundPenalty, `${lPath}.woundPenalty`, errors, { optional: true });
  checkEnum(log.frenzyKind, `${lPath}.frenzyKind`, ALLOWED_FRENZY_KINDS, errors, true);
  checkEnum(log.d20Mode, `${lPath}.d20Mode`, ALLOWED_D20_MODES, errors, true);
  checkIntArray(log.d20Dice, `${lPath}.d20Dice`, errors, { maxItems: 2, min: 1, max: 20, optional: true });
  checkInt(log.d20Kept, `${lPath}.d20Kept`, errors, { min: 1, max: 20, optional: true });
  if (log.d20Discarded !== undefined && log.d20Discarded !== null) {
    checkInt(log.d20Discarded, `${lPath}.d20Discarded`, errors, { min: 1, max: 20 });
  }
}

function validateXpLedgerEntry(entry: unknown, xPath: string, errors: string[]): void {
  if (!checkPlainObject(entry, xPath, XP_LEDGER_KEYS, errors)) return;
  checkStr(entry.id, `${xPath}.id`, errors, { min: 1, max: 64 });
  checkStr(entry.timestamp, `${xPath}.timestamp`, errors, { min: 1, max: 40 });
  if (entry.kind !== 'award' && entry.kind !== 'upgrade') {
    errors.push(`${xPath}.kind: deve ser "award" ou "upgrade".`);
  }
  checkInt(entry.delta, `${xPath}.delta`, errors);
  checkInt(entry.xpSpent, `${xPath}.xpSpent`, errors, { min: 0, optional: true });
  checkStr(entry.label, `${xPath}.label`, errors, { min: 1, max: 120 });
  checkStr(entry.fieldId, `${xPath}.fieldId`, errors, { max: 64, optional: true });
  checkEnum(entry.category, `${xPath}.category`, ALLOWED_XP_CATEGORIES, errors, true);
  checkInt(entry.fromValue, `${xPath}.fromValue`, errors, { optional: true });
  checkInt(entry.toValue, `${xPath}.toValue`, errors, { optional: true });
  checkBool(entry.createdField, `${xPath}.createdField`, errors, true);
  if (entry.createdFieldIds !== undefined) {
    if (
      !Array.isArray(entry.createdFieldIds) ||
      entry.createdFieldIds.length > 8 ||
      entry.createdFieldIds.some(
        (fid) => typeof fid !== 'string' || fid.length < 1 || fid.length > 64,
      )
    ) {
      errors.push(`${xPath}.createdFieldIds: esperado array de até 8 IDs válidos.`);
    }
  }
  checkStr(entry.createdCardId, `${xPath}.createdCardId`, errors, { max: 64, optional: true });
  checkStr(entry.prevSpecialtyLabel, `${xPath}.prevSpecialtyLabel`, errors, { max: 120, optional: true });
  checkBool(entry.prevRollSpecialty, `${xPath}.prevRollSpecialty`, errors, true);
}

export function validateSheetPayload(data: unknown): SheetPayloadValidationResult {
  const errors: string[] = [];
  const dangerousPath = findDangerousKeyPath(data);
  if (dangerousPath) {
    errors.push(`${dangerousPath}: chave proibida (risco de Prototype Pollution).`);
    return { valid: false, errors };
  }
  if (!checkPlainObject(data, '$', ROOT_SHEET_KEYS, errors)) {
    return { valid: false, errors };
  }

  checkStr(data.systemName, '$.systemName', errors, { min: 1, max: 120 });
  checkStr(data.systemCode, '$.systemCode', errors, { min: 1, max: 80 });
  checkStr(data.characterName, '$.characterName', errors, { min: 1, max: 120 });
  checkStr(data.id, '$.id', errors, { min: 1, max: 64, optional: true, pattern: /^[a-zA-Z0-9_-]+$/ });

  if (data.systemId !== undefined && !hasAllowedString(data.systemId, ALLOWED_SYSTEM_IDS)) {
    errors.push(`$.systemId: sistema inválido "${formatInvalidValue(data.systemId)}".`);
  }
  checkInt(data.revision, '$.revision', errors, { min: 1, optional: true });
  if (data.updatedAt !== undefined && !isValidIsoDateTime(data.updatedAt)) {
    errors.push('$.updatedAt: deve ser timestamp ISO-8601 válido.');
  }
  checkStr(data.deviceId, '$.deviceId', errors, { min: 1, max: 128, optional: true });
  if (data.rulePreset !== undefined && !hasAllowedString(data.rulePreset, ALLOWED_XP_RULE_PRESETS)) {
    errors.push(`$.rulePreset: preset de regras inválido "${formatInvalidValue(data.rulePreset)}".`);
  }
  if (data.xpRulePreset !== undefined && !hasAllowedString(data.xpRulePreset, ALLOWED_XP_RULE_PRESETS)) {
    errors.push(`$.xpRulePreset: preset de XP inválido "${formatInvalidValue(data.xpRulePreset)}".`);
  }
  checkBool(data.customUseNewLevelBase, '$.customUseNewLevelBase', errors, true);
  checkInt(data.bloodPool, '$.bloodPool', errors, { min: 0, max: 50, optional: true });
  checkBool(data.bloodSurge, '$.bloodSurge', errors, true);
  checkInt(data.stains, '$.stains', errors, { min: 0, max: 10, optional: true });

  if (data.virtues !== undefined) {
    if (checkPlainObject(data.virtues, '$.virtues', VIRTUE_KEYS, errors)) {
      for (const vk of VIRTUE_KEYS) {
        checkInt(data.virtues[vk], `$.virtues.${vk}`, errors, { min: 1, max: 5, optional: true });
      }
    }
  }

  if (data.tabs !== undefined) {
    if (!Array.isArray(data.tabs) || data.tabs.length > 20) {
      errors.push('$.tabs: esperado array com até 20 itens.');
    } else {
      data.tabs.forEach((tab, idx) => {
        if (checkPlainObject(tab, `$.tabs[${idx}]`, TAB_KEYS, errors)) {
          checkEnum(tab.id, `$.tabs[${idx}].id`, ALLOWED_TAB_IDS, errors);
          checkStr(tab.label, `$.tabs[${idx}].label`, errors, { min: 1, max: 80 });
        }
      });
    }
  }

  if (!Array.isArray(data.cards)) {
    errors.push('$.cards: array obrigatório.');
  } else {
    if (data.cards.length > 50) {
      errors.push('$.cards: máximo de 50 cartões excedido.');
    }
    data.cards.forEach((card, cIdx) => {
      const cPath = `$.cards[${cIdx}]`;
      if (!checkPlainObject(card, cPath, CARD_KEYS, errors)) return;
      checkStr(card.id, `${cPath}.id`, errors, { min: 1, max: 64 });
      if (!hasAllowedString(card.tab, ALLOWED_TAB_IDS)) {
        errors.push(`${cPath}.tab: aba inválida "${formatInvalidValue(card.tab)}".`);
      }
      checkStr(card.code, `${cPath}.code`, errors, { max: 64 });
      checkStr(card.title, `${cPath}.title`, errors, { min: 1, max: 100 });
      checkInt(card.colSpan, `${cPath}.colSpan`, errors, { min: 1, max: 4 });
      if (!Array.isArray(card.fields) || card.fields.length > 100) {
        errors.push(`${cPath}.fields: array obrigatório (máx 100).`);
        return;
      }
      card.fields.forEach((field, fIdx) => validateSheetField(field, `${cPath}.fields[${fIdx}]`, errors));
    });
  }

  if (data.rollLogs !== undefined) {
    if (!Array.isArray(data.rollLogs) || data.rollLogs.length > 200) {
      errors.push('$.rollLogs: esperado array com até 200 entradas.');
    } else {
      data.rollLogs.forEach((log, lIdx) => validateRollLogEntry(log, `$.rollLogs[${lIdx}]`, errors));
    }
  }

  if (data.xp !== undefined) {
    if (checkPlainObject(data.xp, '$.xp', XP_STATE_KEYS, errors)) {
      checkInt(data.xp.totalEarned, '$.xp.totalEarned', errors, { min: 0 });
      checkInt(data.xp.spent, '$.xp.spent', errors, { min: 0 });
      if (!Array.isArray(data.xp.ledger) || data.xp.ledger.length > 500) {
        errors.push('$.xp.ledger: array obrigatório (máx 500 itens).');
      } else {
        data.xp.ledger.forEach((entry, xIdx) => validateXpLedgerEntry(entry, `$.xp.ledger[${xIdx}]`, errors));
      }
      if (data.xp.outOfClanFieldIds !== undefined) {
        if (
          !Array.isArray(data.xp.outOfClanFieldIds) ||
          data.xp.outOfClanFieldIds.some(
            (fid) => typeof fid !== 'string' || fid.length < 1 || fid.length > 64,
          )
        ) {
          errors.push('$.xp.outOfClanFieldIds: esperado array de IDs válidos (1..64 caracteres).');
        }
      }
      if (data.xp.customMultipliers !== undefined) {
        if (
          !data.xp.customMultipliers ||
          typeof data.xp.customMultipliers !== 'object' ||
          Array.isArray(data.xp.customMultipliers)
        ) {
          errors.push('$.xp.customMultipliers: esperado objeto JSON.');
        } else {
          const multObj = data.xp.customMultipliers as Record<string, unknown>;
          for (const mk of Object.getOwnPropertyNames(multObj)) {
            if (DANGEROUS_OBJECT_KEYS.has(mk)) {
              errors.push(`$.xp.customMultipliers.${mk}: chave proibida (risco de Prototype Pollution).`);
              continue;
            }
            checkInt(multObj[mk], `$.xp.customMultipliers.${mk}`, errors, { min: 1 });
          }
        }
      }
      if (
        data.xp.xpRulePreset !== undefined &&
        !hasAllowedString(data.xp.xpRulePreset, ALLOWED_XP_RULE_PRESETS)
      ) {
        errors.push(`$.xp.xpRulePreset: preset de XP inválido "${formatInvalidValue(data.xp.xpRulePreset)}".`);
      }
      checkBool(data.xp.customUseNewLevelBase, '$.xp.customUseNewLevelBase', errors, true);
    }
  }

  if (data.touchstones !== undefined) {
    if (!Array.isArray(data.touchstones) || data.touchstones.length > 20) {
      errors.push('$.touchstones: esperado array com até 20 entradas.');
    } else {
      data.touchstones.forEach((item, tIdx) => {
        const tPath = `$.touchstones[${tIdx}]`;
        if (!checkPlainObject(item, tPath, TOUCHSTONE_KEYS, errors)) return;
        checkStr(item.id, `${tPath}.id`, errors, { min: 1, max: 64 });
        checkStr(item.conviction, `${tPath}.conviction`, errors, { max: 240 });
        checkStr(item.touchstone, `${tPath}.touchstone`, errors, { max: 160 });
        checkStr(item.notes, `${tPath}.notes`, errors, { max: 500, optional: true });
      });
    }
  }

  if (data.meritsFlaws !== undefined) {
    if (!Array.isArray(data.meritsFlaws) || data.meritsFlaws.length > 100) {
      errors.push('$.meritsFlaws: esperado array com até 100 entradas.');
    } else {
      data.meritsFlaws.forEach((item, mIdx) => {
        const mPath = `$.meritsFlaws[${mIdx}]`;
        if (!checkPlainObject(item, mPath, MERIT_FLAW_KEYS, errors)) return;
        checkStr(item.id, `${mPath}.id`, errors, { min: 1, max: 64 });
        if (item.kind !== 'merit' && item.kind !== 'flaw') {
          errors.push(`${mPath}.kind: deve ser "merit" ou "flaw".`);
        }
        checkStr(item.name, `${mPath}.name`, errors, { max: 120 });
        checkInt(item.rating, `${mPath}.rating`, errors, { min: 1, max: 5 });
        checkStr(item.notes, `${mPath}.notes`, errors, { max: 500, optional: true });
        checkStr(item.catalogId, `${mPath}.catalogId`, errors, { min: 1, max: 64, optional: true });
      });
    }
  }

  if (data.havens !== undefined) {
    if (!Array.isArray(data.havens) || data.havens.length > 20) {
      errors.push('$.havens: esperado array com até 20 entradas.');
    } else {
      data.havens.forEach((item, hIdx) => {
        const hPath = `$.havens[${hIdx}]`;
        if (!checkPlainObject(item, hPath, HAVEN_KEYS, errors)) return;
        checkStr(item.id, `${hPath}.id`, errors, { min: 1, max: 64 });
        checkStr(item.name, `${hPath}.name`, errors, { max: 120 });
        checkStr(item.location, `${hPath}.location`, errors, { max: 200, optional: true });
        checkInt(item.rating, `${hPath}.rating`, errors, { min: 0, max: 5 });
        if (
          !Array.isArray(item.traits) ||
          item.traits.length > 30 ||
          item.traits.some(
            (trait) => typeof trait !== 'string' || trait.length < 1 || trait.length > 80,
          )
        ) {
          errors.push(`${hPath}.traits: esperado array de até 30 strings (1..80 caracteres).`);
        }
        checkStr(item.notes, `${hPath}.notes`, errors, { max: 500, optional: true });
      });
    }
  }

  if (data.relationshipMap !== undefined) {
    const rm = data.relationshipMap;
    if (checkPlainObject(rm, '$.relationshipMap', RELATIONSHIP_MAP_KEYS, errors)) {
      if (!Array.isArray(rm.nodes) || rm.nodes.length > 40) {
        errors.push('$.relationshipMap.nodes: esperado array com até 40 nós.');
      } else {
        rm.nodes.forEach((node, nIdx) => {
          const np = `$.relationshipMap.nodes[${nIdx}]`;
          if (!checkPlainObject(node, np, RELATIONSHIP_NODE_KEYS, errors)) return;
          checkStr(node.id, `${np}.id`, errors, { min: 1, max: 64 });
          checkStr(node.label, `${np}.label`, errors, { min: 1, max: 80 });
          checkEnum(node.kind, `${np}.kind`, RELATIONSHIP_NODE_KINDS, errors);
          checkStr(node.role, `${np}.role`, errors, { max: 80, optional: true });
          checkStr(node.notes, `${np}.notes`, errors, { max: 300, optional: true });
          checkFiniteNumber(node.x, `${np}.x`, errors, 0, 1000);
          checkFiniteNumber(node.y, `${np}.y`, errors, 0, 700);
        });
      }
      if (!Array.isArray(rm.edges) || rm.edges.length > 80) {
        errors.push('$.relationshipMap.edges: esperado array com até 80 arestas.');
      } else {
        rm.edges.forEach((edge, eIdx) => {
          const ep = `$.relationshipMap.edges[${eIdx}]`;
          if (!checkPlainObject(edge, ep, RELATIONSHIP_EDGE_KEYS, errors)) return;
          checkStr(edge.id, `${ep}.id`, errors, { min: 1, max: 64 });
          checkStr(edge.sourceId, `${ep}.sourceId`, errors, { min: 1, max: 64 });
          checkStr(edge.targetId, `${ep}.targetId`, errors, { min: 1, max: 64 });
          checkStr(edge.label, `${ep}.label`, errors, { min: 1, max: 60 });
          checkEnum(edge.tone, `${ep}.tone`, RELATIONSHIP_EDGE_TONES, errors);
          checkBool(edge.directional, `${ep}.directional`, errors, true);
        });
      }
    }
  }

  if (data.poolMacros !== undefined) {
    if (!Array.isArray(data.poolMacros) || data.poolMacros.length > 20) {
      errors.push('$.poolMacros: esperado array com até 20 macros.');
    } else {
      data.poolMacros.forEach((macro, mIdx) => {
        const mp = `$.poolMacros[${mIdx}]`;
        if (!checkPlainObject(macro, mp, POOL_MACRO_KEYS, errors)) return;
        checkStr(macro.id, `${mp}.id`, errors, { min: 1, max: 64 });
        checkStr(macro.label, `${mp}.label`, errors, { min: 1, max: 60 });
        checkStr(macro.primaryTraitId, `${mp}.primaryTraitId`, errors, { min: 1, max: 64 });
        checkStr(macro.secondaryTraitId, `${mp}.secondaryTraitId`, errors, { min: 0, max: 64, optional: true });
        checkInt(macro.modifier, `${mp}.modifier`, errors, { min: -20, max: 20, optional: true });
        checkInt(macro.difficulty, `${mp}.difficulty`, errors, { min: 1, max: 10, optional: true });
        checkBool(macro.specialty, `${mp}.specialty`, errors, true);
      });
    }
  }

  if (data.dnd5eState !== undefined) {
    const ds = data.dnd5eState;
    if (checkPlainObject(ds, '$.dnd5eState', DND5E_STATE_KEYS, errors)) {
      checkInt(ds.level, '$.dnd5eState.level', errors, { min: 1, max: 20 });
      checkBool(ds.inspiration, '$.dnd5eState.inspiration', errors);
      checkInt(ds.tempHp, '$.dnd5eState.tempHp', errors, { min: 0, max: 100000 });
      if (checkPlainObject(ds.hitDice, '$.dnd5eState.hitDice', DND5E_HIT_DICE_KEYS, errors)) {
        checkEnum(ds.hitDice.die, '$.dnd5eState.hitDice.die', ['d6', 'd8', 'd10', 'd12'], errors);
        checkInt(ds.hitDice.current, '$.dnd5eState.hitDice.current', errors, { min: 0, max: 20 });
        checkInt(ds.hitDice.max, '$.dnd5eState.hitDice.max', errors, { min: 1, max: 20 });
      }
      if (checkPlainObject(ds.deathSaves, '$.dnd5eState.deathSaves', DND5E_DEATH_SAVE_KEYS, errors)) {
        checkInt(ds.deathSaves.successes, '$.dnd5eState.deathSaves.successes', errors, { min: 0, max: 3 });
        checkInt(ds.deathSaves.failures, '$.dnd5eState.deathSaves.failures', errors, { min: 0, max: 3 });
      }
      if (checkPlainObject(ds.saveProficiencies, '$.dnd5eState.saveProficiencies', DND5E_ABILITY_KEYS, errors)) {
        for (const ab of DND5E_ABILITY_KEYS) {
          checkBool(ds.saveProficiencies[ab], `$.dnd5eState.saveProficiencies.${ab}`, errors);
        }
      }
      if (checkPlainObject(ds.skillProficiencies, '$.dnd5eState.skillProficiencies', DND5E_SKILL_KEYS, errors)) {
        for (const sk of DND5E_SKILL_KEYS) {
          checkEnum(ds.skillProficiencies[sk], `$.dnd5eState.skillProficiencies.${sk}`, DND5E_SKILL_PROF_VALUES, errors);
        }
      }
      if (checkPlainObject(ds.spellcasting, '$.dnd5eState.spellcasting', DND5E_SPELLCASTING_KEYS, errors)) {
        checkEnum(ds.spellcasting.ability, '$.dnd5eState.spellcasting.ability', ['int', 'wis', 'cha'], errors);
        if (!Array.isArray(ds.spellcasting.slots) || ds.spellcasting.slots.length > 9) {
          errors.push('$.dnd5eState.spellcasting.slots: esperado array com até 9 itens.');
        } else {
          ds.spellcasting.slots.forEach((slot, sIdx) => {
            const sp = `$.dnd5eState.spellcasting.slots[${sIdx}]`;
            if (!checkPlainObject(slot, sp, DND5E_SPELL_SLOT_KEYS, errors)) return;
            checkInt(slot.level, `${sp}.level`, errors, { min: 1, max: 9 });
            checkInt(slot.max, `${sp}.max`, errors, { min: 0, max: 20 });
            checkInt(slot.used, `${sp}.used`, errors, { min: 0, max: 20 });
          });
        }
      }
      if (ds.progression !== undefined) {
        const prog = ds.progression;
        if (checkPlainObject(prog, '$.dnd5eState.progression', DND5E_PROGRESSION_KEYS, errors)) {
          checkEnum(prog.mode, '$.dnd5eState.progression.mode', DND5E_PROGRESSION_MODES, errors);
          checkEnum(prog.milestoneStyle, '$.dnd5eState.progression.milestoneStyle', DND5E_MILESTONE_STYLES, errors, true);
          checkInt(prog.xpTotal, '$.dnd5eState.progression.xpTotal', errors, { min: 0 });
          checkInt(prog.sessionsCount, '$.dnd5eState.progression.sessionsCount', errors, { min: 0 });
          checkInt(prog.sessionsPerLevel, '$.dnd5eState.progression.sessionsPerLevel', errors, {
            min: 1,
            max: 20,
            optional: true,
          });
          if (!Array.isArray(prog.history) || prog.history.length > 100) {
            errors.push('$.dnd5eState.progression.history: esperado array com até 100 entradas.');
          } else {
            prog.history.forEach((entry, hIdx) => {
              const hp = `$.dnd5eState.progression.history[${hIdx}]`;
              if (!checkPlainObject(entry, hp, DND5E_PROGRESSION_ENTRY_KEYS, errors)) return;
              checkStr(entry.id, `${hp}.id`, errors, { min: 1, max: 64 });
              checkStr(entry.timestamp, `${hp}.timestamp`, errors, { min: 1, max: 40 });
              checkEnum(entry.kind, `${hp}.kind`, DND5E_PROGRESSION_KINDS, errors);
              checkInt(entry.deltaXp, `${hp}.deltaXp`, errors, { optional: true });
              checkInt(entry.deltaSessions, `${hp}.deltaSessions`, errors, { optional: true });
              checkInt(entry.fromLevel, `${hp}.fromLevel`, errors, { min: 1, max: 20, optional: true });
              checkInt(entry.toLevel, `${hp}.toLevel`, errors, { min: 1, max: 20, optional: true });
              checkInt(entry.hpGain, `${hp}.hpGain`, errors, { min: 1, max: 1000, optional: true });
              checkEnum(entry.hpMethod, `${hp}.hpMethod`, DND5E_HP_METHODS, errors, true);
              checkStr(entry.note, `${hp}.note`, errors, { max: 240, optional: true });
            });
          }
        }
      }
    }
  }

  if (data.cyberpunkState !== undefined) {
    const cs = data.cyberpunkState;
    if (checkPlainObject(cs, '$.cyberpunkState', CYBERPUNK_STATE_KEYS, errors)) {
      if (checkPlainObject(cs.armor, '$.cyberpunkState.armor', CYBERPUNK_ARMOR_KEYS, errors)) {
        for (const loc of ['head', 'body'] as const) {
          const piece = cs.armor[loc];
          const lp = `$.cyberpunkState.armor.${loc}`;
          if (checkPlainObject(piece, lp, CYBERPUNK_ARMOR_PIECE_KEYS, errors)) {
            checkInt(piece.sp, `${lp}.sp`, errors, { min: 0, max: 30 });
            checkInt(piece.maxSp, `${lp}.maxSp`, errors, { min: 0, max: 30 });
          }
        }
      }
      if (checkPlainObject(cs.humanity, '$.cyberpunkState.humanity', CYBERPUNK_HUMANITY_KEYS, errors)) {
        checkInt(cs.humanity.current, '$.cyberpunkState.humanity.current', errors, { min: 0, max: 100 });
        checkInt(cs.humanity.max, '$.cyberpunkState.humanity.max', errors, { min: 0, max: 100 });
        checkInt(cs.humanity.baseEmp, '$.cyberpunkState.humanity.baseEmp', errors, { min: 1, max: 10 });
      }
      if (!Array.isArray(cs.cyberware) || cs.cyberware.length > 40) {
        errors.push('$.cyberpunkState.cyberware: esperado array com até 40 itens.');
      } else {
        cs.cyberware.forEach((item, cIdx) => {
          const cp = `$.cyberpunkState.cyberware[${cIdx}]`;
          if (!checkPlainObject(item, cp, CYBERPUNK_CYBERWARE_KEYS, errors)) return;
          checkStr(item.id, `${cp}.id`, errors, { min: 1, max: 64 });
          checkStr(item.name, `${cp}.name`, errors, { min: 1, max: 120 });
          checkStr(item.slot, `${cp}.slot`, errors, { min: 1, max: 64 });
          checkInt(item.humanityLoss, `${cp}.humanityLoss`, errors, { min: 0, max: 30 });
          checkStr(item.notes, `${cp}.notes`, errors, { max: 500, optional: true });
        });
      }
      if (!Array.isArray(cs.weapons) || cs.weapons.length > 20) {
        errors.push('$.cyberpunkState.weapons: esperado array com até 20 itens.');
      } else {
        cs.weapons.forEach((wpn, wIdx) => {
          const wp = `$.cyberpunkState.weapons[${wIdx}]`;
          if (!checkPlainObject(wpn, wp, CYBERPUNK_WEAPON_KEYS, errors)) return;
          checkStr(wpn.id, `${wp}.id`, errors, { min: 1, max: 64 });
          checkStr(wpn.name, `${wp}.name`, errors, { min: 1, max: 120 });
          checkStr(wpn.skillKey, `${wp}.skillKey`, errors, { min: 1, max: 64 });
          checkStr(wpn.damageFormula, `${wp}.damageFormula`, errors, { min: 1, max: 64 });
          checkInt(wpn.rof, `${wp}.rof`, errors, { min: 1, max: 4 });
          checkInt(wpn.ammoCurrent, `${wp}.ammoCurrent`, errors, { min: 0, max: 999 });
          checkInt(wpn.ammoMax, `${wp}.ammoMax`, errors, { min: 0, max: 999 });
          checkStr(wpn.notes, `${wp}.notes`, errors, { max: 500, optional: true });
        });
      }
      if (!Array.isArray(cs.criticalInjuries) || cs.criticalInjuries.length > 20) {
        errors.push('$.cyberpunkState.criticalInjuries: esperado array com até 20 itens.');
      } else {
        cs.criticalInjuries.forEach((inj, iIdx) => {
          const ip = `$.cyberpunkState.criticalInjuries[${iIdx}]`;
          if (!checkPlainObject(inj, ip, CYBERPUNK_INJURY_KEYS, errors)) return;
          checkStr(inj.id, `${ip}.id`, errors, { min: 1, max: 64 });
          checkStr(inj.name, `${ip}.name`, errors, { min: 1, max: 120 });
          checkStr(inj.effect, `${ip}.effect`, errors, { min: 1, max: 240 });
          checkBool(inj.treated, `${ip}.treated`, errors);
        });
      }
    }
  }

  return { valid: errors.length === 0, errors };
}
