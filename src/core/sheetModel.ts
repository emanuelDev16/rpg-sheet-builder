import {
  evaluateFormula,
  getV5BloodSurgeBonus,
  parseWodPoolExpression,
  rollDiceExpression,
  type RulePreset,
  type SoakDamageType,
  type VariableMap,
} from './formula.ts';
import {
  DANGEROUS_OBJECT_KEYS,
  findDangerousKeyPath,
  isValidIsoDateTime,
  MAX_IMPORT_PAYLOAD_BYTES,
  MAX_IMPORT_SHEETS,
  MAX_VALIDATION_DEPTH,
  type SheetPayloadValidationResult,
  validateSheetPayload,
} from './sheetValidation.ts';
import {
  detectSystemId,
  touchSheetMetadata,
  type CanonicalBentoCard,
  type CanonicalField,
  type CanonicalRollConfig,
  type CanonicalSheet,
  type CanonicalTab,
  type CharacterSheetState,
  type ComputedFieldInfo,
  type FieldKind,
  type ParsedImportPayloadResult,
  type SheetCard,
  type SheetEvaluation,
  type SheetField,
  type SystemId,
  type TabId,
} from './sheetTypes.ts';
import { createPresetBySystemId } from './sheetPresets.ts';
import {
  computeWoundPenalty,
  migrateLegacySheetMetadata,
  migrateLegacyWodSheet,
} from './wodSheetMutations.ts';

export {
  findDangerousKeyPath,
  isValidIsoDateTime,
  MAX_IMPORT_PAYLOAD_BYTES,
  MAX_IMPORT_SHEETS,
  MAX_VALIDATION_DEPTH,
  type SheetPayloadValidationResult,
  validateSheetPayload,
};

export {
  DEVICE_ID_STORAGE_KEY,
  getOrCreateDeviceId,
  nowIsoUtc,
  SYSTEM_OPTIONS,
  detectSystemId,
  touchSheetMetadata,
} from './sheetTypes.ts';

export type {
  RulePreset,
  SoakDamageType,
  CyberpunkArmorLocation,
  CyberpunkArmorPiece,
  CyberpunkArmorState,
  CyberpunkCriticalInjuryEntry,
  CyberpunkCyberwareEntry,
  CyberpunkHumanityState,
  CyberpunkState,
  CyberpunkWeaponEntry,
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
  Dnd5eHpMethod,
  Dnd5eMilestoneStyle,
  Dnd5eProgressionEntry,
  Dnd5eProgressionEntryKind,
  Dnd5eProgressionMode,
  Dnd5eProgressionSnapshot,
  Dnd5eProgressionState,
  Dnd5eSessionProgress,
  Dnd5eXpProgress,
  TabId,
  AppMode,
  SystemId,
  SystemOption,
  FieldKind,
  AttributeGroup,
  RepeatableRow,
  SheetField,
  SheetCard,
  RollLogEntry,
  XpUpgradeCategory,
  FieldXpCategory,
  XpRulePreset,
  VirtuesState,
  TouchstoneEntry,
  MeritFlawKind,
  MeritFlawEntry,
  HavenEntry,
  RelationshipNodeKind,
  RelationshipEdgeTone,
  RelationshipNode,
  RelationshipEdge,
  RelationshipMapData,
  WodPoolMacro,
  XpLedgerEntry,
  XpState,
  CharacterSheetState,
  Sheet,
  CanonicalFieldType,
  CanonicalRollConfig,
  CanonicalField,
  CanonicalBentoCard,
  CanonicalTab,
  CanonicalSheet,
  WorkspaceState,
  ComputedFieldInfo,
  SheetEvaluation,
  HumanityStainsResult,
  V5WillpowerState,
  WodEdition,
  WodClanPreset,
  NewSheetIdentityInput,
  ParsedImportPayloadResult,
} from './sheetTypes.ts';

export {
  createWorldOfDarknessSheet,
  createDefaultSheet,
  createWorldOfDarknessV5Sheet,
  createDnd5ePreset,
  createGenericD20Preset,
  createBlankSheet,
  createCyberpunkPreset,
  createPresetBySystemId,
  getWodClansForEdition,
  createNewSheetForSystem,
  createFreshSheetForSystem,
} from './sheetPresets.ts';

export {
  migrateLegacySheetMetadata,
  updateFieldValue,
  adjustResourceValue,
  consumeWillpowerForRoll,
  adjustHealthDamage,
  resolveRulePreset,
  setSheetRulePreset,
  getBloodPoolMaxByGeneration,
  getSheetBloodPool,
  adjustSheetBloodPool,
  getSheetVirtues,
  updateSheetVirtue,
  getV20HealthBreakdown,
  adjustV20HealthDamage,
  cycleV20HealthCell,
  getV5HealthBreakdown,
  halveV5SuperficialDamage,
  adjustV5HealthDamage,
  applyV5SuperficialHalving,
  computeWoundPenalty,
  applyHumanityStains,
  getSheetHumanityStains,
  applyV5WillpowerDamage,
  healV5WillpowerDamage,
  getV5WillpowerState,
  adjustV5WillpowerDamage,
  adjustSheetHumanityStains,
  applyRemorseOutcomeToSheet,
  applyV5WillpowerSuperficialDamage,
  applyRouseCheckHunger,
  toggleSheetBloodSurge,
  addTouchstone,
  updateTouchstone,
  removeTouchstone,
  addMeritFlaw,
  updateMeritFlaw,
  removeMeritFlaw,
  addHaven,
  updateHaven,
  removeHaven,
  upsertRelationshipNode,
  moveRelationshipNode,
  removeRelationshipNode,
  upsertRelationshipEdge,
  removeRelationshipEdge,
  mergeSeededRelationshipMap,
  MAX_POOL_MACROS,
  addPoolMacro,
  updatePoolMacro,
  removePoolMacro,
  migrateLegacyDnd5eSheet,
  migrateLegacyCyberpunkSheet,
  migrateLegacyWodSheet,
  migrateWorkspaceSheets,
} from './wodSheetMutations.ts';

export {
  RELATIONSHIP_MAP_WIDTH,
  RELATIONSHIP_MAP_HEIGHT,
  RELATIONSHIP_MAX_NODES,
  RELATIONSHIP_MAX_EDGES,
  RELATIONSHIP_PC_CENTER,
  clampNodeCoords,
  computeRadialNodePosition,
  pruneOrphanEdges,
  seedRelationshipMapFromSheet,
} from './wodRelationshipMap.ts';

export function evaluateSheet(sheet: CharacterSheetState): SheetEvaluation {
  const variables: VariableMap = {};
  const computedByFieldId: Record<string, ComputedFieldInfo> = {};
  const formulaErrors: Array<{ fieldId: string; label: string; error: string }> = [];
  let totalCargoWeight = 0;

  // Pass 1: collect direct numeric, resource, and boolean variables
  for (const card of sheet.cards) {
    for (const field of card.fields) {
      const key = field.key.trim().toLowerCase();
      if (!key) continue;
      if (field.kind === 'number') {
        const num = typeof field.value === 'number' ? field.value : Number(field.value ?? 0);
        variables[key] = Number.isFinite(num) ? num : 0;
      } else if (field.kind === 'resource') {
        const max = Math.max(1, field.max ?? 12);
        const num = typeof field.value === 'number' ? field.value : 0;
        variables[key] = num;
        variables[`${key}_max`] = max;
        if (field.damageTrack) {
          const sup = Math.max(0, field.superficialDamage ?? 0);
          const agg = Math.max(0, field.aggravatedDamage ?? 0);
          variables[`${key}_superficial`] = sup;
          variables[`${key}_aggravated`] = agg;
          variables[`${key}_total_sup_eq`] = agg * max + sup;
        }
      } else if (field.kind === 'boolean') {
        variables[key] = field.value ? 1 : 0;
      } else if (field.kind === 'repeatable' && field.col2Type === 'number') {
        for (const row of field.rows ?? []) {
          const w = typeof row.col2 === 'number' ? row.col2 : Number(row.col2);
          if (Number.isFinite(w)) totalCargoWeight += w;
        }
      }
    }
  }

  variables['carga_total'] = Number(totalCargoWeight.toFixed(2));
  variables['wound_penalty'] = computeWoundPenalty(sheet);

  // Resolve dynamic resource maxFormula expressions (e.g. V5 health = stamina + 3, willpower = composure + resolve)
  for (const card of sheet.cards) {
    for (const field of card.fields) {
      if (field.kind !== 'resource' || !field.maxFormula?.trim()) continue;
      const key = field.key.trim().toLowerCase();
      const maxRes = evaluateFormula(field.maxFormula, variables, false);
      if (maxRes.ok && Number.isFinite(maxRes.value)) {
        if (key) {
          variables[`${key}_max`] = Math.max(1, Math.round(maxRes.value));
        }
      } else {
        formulaErrors.push({
          fieldId: field.id,
          label: field.label,
          error: maxRes.error ?? 'Fórmula de máximo inválida',
        });
      }
    }
  }

  // Pass 2: evaluate calculated fields with formulaMap, cycle detection, and memoization
  const calcFields = sheet.cards.flatMap((c) => c.fields).filter((f) => f.kind === 'calculated');
  const formulaMap: Record<string, string> = {};
  for (const field of calcFields) {
    const key = field.key.trim().toLowerCase();
    if (key) {
      formulaMap[key] = field.formula ?? '0';
    }
  }
  const resolvedMemo: Record<string, number> = {};
  for (const field of calcFields) {
    const key = field.key.trim().toLowerCase();
    const res = evaluateFormula(field.formula ?? '0', variables, field.showPlus ?? true, {
      formulaMap,
      visited: key ? new Set([key]) : new Set(),
      resolvedMemo,
    });
    computedByFieldId[field.id] = {
      value: res.value,
      formatted: res.formatted,
      ok: res.ok,
      error: res.error,
    };
    if (res.ok && key) {
      variables[key] = res.value;
      resolvedMemo[key] = res.value;
    }
  }

  for (const field of calcFields) {
    const info = computedByFieldId[field.id];
    if (info && !info.ok) {
      formulaErrors.push({
        fieldId: field.id,
        label: field.label,
        error: info.error ?? 'Erro de fórmula',
      });
    }
  }

  // Also validate roll button formulas so status bar catches broken roll formulas too
  const rollFields = sheet.cards.flatMap((c) => c.fields).filter((f) => f.kind === 'roll');
  for (const field of rollFields) {
    const testRoll = rollDiceExpression(field.rollExpr ?? '', variables, () => 0.5);
    if (!testRoll.ok) {
      formulaErrors.push({
        fieldId: field.id,
        label: field.rollLabel ?? field.label,
        error: testRoll.error ?? 'Fórmula de dado inválida',
      });
    }
  }

  return {
    variables,
    computedByFieldId,
    formulaErrors,
    totalCargoWeight: Number(totalCargoWeight.toFixed(2)),
  };
}

export function resolveRollPreview(
  expression: string,
  vars: VariableMap,
  options?: {
    difficulty?: number;
    modifier?: number;
    specialty?: boolean;
    rulePreset?: RulePreset;
    woundPenalty?: number;
    isSoak?: boolean;
    soakDamageType?: SoakDamageType;
    bloodSurge?: boolean;
  },
): string {
  const cleaned = expression.trim();
  if (!cleaned) return '';

  const parsedPool = parseWodPoolExpression(cleaned);
  if (parsedPool) {
    const preset: RulePreset = options?.rulePreset ?? 'storyteller-v20';
    const isSoak = Boolean(options?.isSoak);
    const soakType: SoakDamageType = options?.soakDamageType ?? 'lethal';
    const effectiveVars =
      isSoak && preset !== 'vampire-v5' && soakType === 'aggravated'
        ? { ...vars, stamina: 0, vigor: 0 }
        : vars;

    const countRes = evaluateFormula(parsedPool.countExpr, effectiveVars, false);
    const diffRes = evaluateFormula(parsedPool.diffExpr, effectiveVars, false);
    if (countRes.ok && (diffRes.ok || options?.difficulty !== undefined || preset === 'vampire-v5')) {
      const mod =
        typeof options?.modifier === 'number' && Number.isFinite(options.modifier)
          ? Math.round(options.modifier)
          : 0;
      const wound =
        !isSoak && typeof options?.woundPenalty === 'number' && Number.isFinite(options.woundPenalty)
          ? Math.min(0, Math.round(options.woundPenalty))
          : 0;
      const surge =
        preset === 'vampire-v5' && !isSoak && options?.bloodSurge
          ? getV5BloodSurgeBonus(vars.blood_potency)
          : 0;
      const poolSize = Math.max(0, Math.min(30, Math.round(countRes.value) + mod + surge + wound));
      if (preset === 'vampire-v5' && !isSoak) {
        const rawV5Target =
          typeof options?.difficulty === 'number' && Number.isFinite(options.difficulty)
            ? options.difficulty
            : parsedPool.hasExplicitDiff && diffRes.ok
              ? diffRes.value
              : 2;
        const v5Target = Math.max(1, Math.min(10, Math.round(rawV5Target)));
        return `${poolSize}d10 · DIFF (META) ${v5Target}`;
      }
      const rawDiff =
        typeof options?.difficulty === 'number' && Number.isFinite(options.difficulty)
          ? options.difficulty
          : diffRes.value;
      const diff = Math.max(2, Math.min(10, Math.round(rawDiff)));
      const specSuffix = options?.specialty ? ' · SPEC' : '';
      return `${poolSize}d10 @ DIFF ${diff}${specSuffix}`;
    }
  }

  return cleaned
    .replace(/\b([a-zA-Z_][a-zA-Z0-9_]*)\b/g, (match) => {
      const lower = match.toLowerCase();
      if (/^d\d+$/i.test(lower)) return match;
      if (Object.prototype.hasOwnProperty.call(vars, lower)) {
        return `${vars[lower]}`;
      }
      return match;
    })
    .replace(/\+\s*-(\d+)/g, '- $1');
}

export function addRepeatableRow(
  sheet: CharacterSheetState,
  fieldId: string,
  newId: string,
): CharacterSheetState {
  return touchSheetMetadata({
    ...sheet,
    cards: sheet.cards.map((card) => ({
      ...card,
      fields: card.fields.map((f) => {
        if (f.id !== fieldId || f.kind !== 'repeatable') return f;
        const defaultCol2 = f.col2Type === 'number' ? 1.0 : '1 SLOT';
        const rows = [...(f.rows ?? []), { id: newId, col1: 'Novo Item', col2: defaultCol2 }];
        return { ...f, rows };
      }),
    })),
  });
}

export function updateRepeatableRow(
  sheet: CharacterSheetState,
  fieldId: string,
  rowId: string,
  col: 'col1' | 'col2',
  val: string | number,
): CharacterSheetState {
  return touchSheetMetadata({
    ...sheet,
    cards: sheet.cards.map((card) => ({
      ...card,
      fields: card.fields.map((f) => {
        if (f.id !== fieldId || f.kind !== 'repeatable') return f;
        const rows = (f.rows ?? []).map((r) => (r.id === rowId ? { ...r, [col]: val } : r));
        return { ...f, rows };
      }),
    })),
  });
}

export function removeRepeatableRow(
  sheet: CharacterSheetState,
  fieldId: string,
  rowId: string,
): CharacterSheetState {
  return touchSheetMetadata({
    ...sheet,
    cards: sheet.cards.map((card) => ({
      ...card,
      fields: card.fields.map((f) => {
        if (f.id !== fieldId || f.kind !== 'repeatable') return f;
        const rows = (f.rows ?? []).filter((r) => r.id !== rowId);
        return { ...f, rows };
      }),
    })),
  });
}

export function updateFieldSchema(
  sheet: CharacterSheetState,
  fieldId: string,
  patch: Partial<SheetField>,
): CharacterSheetState {
  return touchSheetMetadata({
    ...sheet,
    cards: sheet.cards.map((card) => ({
      ...card,
      fields: card.fields.map((f) => (f.id === fieldId ? { ...f, ...patch } : f)),
    })),
  });
}

function buildUniqueFieldKey(existingKeys: Set<string>, rawKey: string): string {
  const base = rawKey.trim() || 'field';
  if (!existingKeys.has(base)) return base;
  let suffix = 2;
  while (existingKeys.has(`${base}_${suffix}`)) {
    suffix += 1;
  }
  return `${base}_${suffix}`;
}

export function reorderFieldInCard(
  fields: SheetField[],
  fieldId: string,
  direction: 'up' | 'down',
): SheetField[] {
  const idx = fields.findIndex((f) => f.id === fieldId);
  if (idx === -1) return fields;
  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= fields.length) return fields;
  const next = [...fields];
  const [moved] = next.splice(idx, 1);
  next.splice(targetIdx, 0, moved);
  return next;
}

export function addFieldToCard(
  sheet: CharacterSheetState,
  cardId: string,
  newField: SheetField,
): CharacterSheetState {
  const sysId = detectSystemId(sheet);

  return touchSheetMetadata({
    ...sheet,
    cards: sheet.cards.map((card) => {
      if (card.id !== cardId) return card;

      const existingKeys = new Set(card.fields.map((f) => f.key));
      let normalizedField: SheetField = { ...newField };

      if (normalizedField.kind === 'roll') {
        const clampedDiff = Math.max(
          1,
          Math.min(10, Math.round(normalizedField.rollDifficulty ?? 6)),
        );
        const matchingNumericField = card.fields.find(
          (f) => f.kind === 'number' && f.key === normalizedField.key,
        );
        const cardSig = `${card.code} ${card.title}`.toUpperCase();
        const isD10RollCard =
          sysId === 'wod' ||
          /SKILL|PERICIA|PERÍCIA|HABILIDAD|ABILIT|DISCIPLIN|PODER|POWER|ARCANO|POOL|D10/.test(
            cardSig,
          );

        const nextKey = matchingNumericField
          ? buildUniqueFieldKey(existingKeys, `roll_${matchingNumericField.key}`)
          : buildUniqueFieldKey(existingKeys, normalizedField.key);

        let nextExpr = normalizedField.rollExpr ?? '2d6';
        if (nextExpr.trim() === '2d6') {
          if (matchingNumericField) {
            nextExpr = `pool(${matchingNumericField.key}, ${clampedDiff})`;
          } else if (isD10RollCard) {
            nextExpr = `pool(1, ${clampedDiff})`;
          }
        }

        normalizedField = {
          ...normalizedField,
          key: nextKey,
          rollExpr: nextExpr,
          rollDifficulty: clampedDiff,
          rollSpecialty: Boolean(normalizedField.rollSpecialty ?? false),
          rollMod:
            typeof normalizedField.rollMod === 'number' && Number.isFinite(normalizedField.rollMod)
              ? Math.round(normalizedField.rollMod)
              : 0,
        };
      } else {
        normalizedField = {
          ...normalizedField,
          key: buildUniqueFieldKey(existingKeys, normalizedField.key),
        };
      }

      return { ...card, fields: [...card.fields, normalizedField] };
    }),
  });
}

export function removeFieldFromCard(
  sheet: CharacterSheetState,
  cardId: string,
  fieldId: string,
): CharacterSheetState {
  return touchSheetMetadata({
    ...sheet,
    cards: sheet.cards.map((card) =>
      card.id === cardId
        ? { ...card, fields: card.fields.filter((f) => f.id !== fieldId) }
        : card,
    ),
  });
}

export function addCardToSheet(
  sheet: CharacterSheetState,
  newCard: SheetCard,
): CharacterSheetState {
  return touchSheetMetadata({
    ...sheet,
    cards: [...sheet.cards, newCard],
  });
}

export function updateCardSchema(
  sheet: CharacterSheetState,
  cardId: string,
  patch: Partial<Pick<SheetCard, 'code' | 'title' | 'colSpan' | 'tab' | 'fields'>>,
): CharacterSheetState {
  return touchSheetMetadata({
    ...sheet,
    cards: sheet.cards.map((card) => (card.id === cardId ? { ...card, ...patch } : card)),
  });
}

export function removeCardFromSheet(
  sheet: CharacterSheetState,
  cardId: string,
): CharacterSheetState {
  return touchSheetMetadata({
    ...sheet,
    cards: sheet.cards.filter((card) => card.id !== cardId),
  });
}

function sanitizeCanonicalFieldId(rawId: string, fallbackIndex: number): string {
  const cleaned = rawId.trim().replace(/[^a-zA-Z0-9_]/g, '_');
  const prefixed = /^[a-zA-Z_]/.test(cleaned) ? cleaned : `f_${cleaned || fallbackIndex}`;
  return prefixed.slice(0, 64);
}

export function toCanonicalSheet(sheet: CharacterSheetState): CanonicalSheet {
  const migrated = migrateLegacySheetMetadata(sheet);
  const sysId = detectSystemId(migrated);
  const tabDefs: Array<{ id: TabId; title: string }> = [
    { id: 'geral', title: 'GERAL' },
    { id: 'magias', title: 'MAGIAS' },
    { id: 'xp', title: 'XP' },
  ];

  const tabs: CanonicalTab[] = tabDefs.map((tabDef) => {
    const tabCards = migrated.cards.filter((c) => c.tab === tabDef.id);
    const cards: CanonicalBentoCard[] = tabCards.slice(0, 50).map((card, cIdx) => {
      const fields: CanonicalField[] = card.fields.slice(0, 100).map((field, fIdx) => {
        const canonicalId = sanitizeCanonicalFieldId(field.key || field.id, fIdx);
        const label = (field.label || canonicalId).slice(0, 100);

        if (field.kind === 'roll') {
          const expr = (field.rollExpr || '1d20').slice(0, 256);
          const isPool = Boolean(parseWodPoolExpression(expr));
          const mode: CanonicalRollConfig['mode'] = field.isSoak
            ? 'storyteller_soak'
            : isPool
              ? 'storyteller_skill'
              : 'standard';
          const rollConfig: CanonicalRollConfig = {
            mode,
            expression: expr,
          };
          if (typeof field.rollDifficulty === 'number') {
            rollConfig.difficulty = Math.max(1, Math.min(10, Math.round(field.rollDifficulty)));
          }
          if (typeof field.rollSpecialty === 'boolean') {
            rollConfig.specialty = field.rollSpecialty;
          }
          return {
            id: canonicalId,
            label,
            type: 'roll_button',
            rollConfig,
          };
        }

        if (field.kind === 'repeatable') {
          return {
            id: canonicalId,
            label,
            type: 'repeatable_list',
            rows: (field.rows ?? []).slice(0, 200).map((r) => ({
              id: r.id,
              col1: r.col1,
              col2: r.col2,
            })),
          };
        }

        if (field.kind === 'calculated') {
          return {
            id: canonicalId,
            label,
            type: 'calculated',
            formula: (field.formula ?? '0').slice(0, 256),
          };
        }

        if (field.kind === 'resource') {
          return {
            id: canonicalId,
            label,
            type: 'resource',
            value: typeof field.value === 'number' ? field.value : 0,
            maxValue: typeof field.max === 'number' ? field.max : 10,
          };
        }

        if (field.kind === 'boolean') {
          return {
            id: canonicalId,
            label,
            type: 'boolean',
            value: Boolean(field.value),
          };
        }

        if (field.kind === 'text') {
          return {
            id: canonicalId,
            label,
            type: 'text',
            value: typeof field.value === 'string' ? field.value : String(field.value ?? ''),
          };
        }

        return {
          id: canonicalId,
          label,
          type: 'number',
          value: typeof field.value === 'number' ? field.value : Number(field.value ?? 0),
        };
      });

      const canonicalCard: CanonicalBentoCard = {
        id: (card.id || `card_${cIdx}`).slice(0, 64),
        title: (card.title || 'BLOCO').slice(0, 80),
        columns: Math.max(1, Math.min(4, card.colSpan ?? 1)),
        fields,
      };
      if (card.code) {
        canonicalCard.tag = card.code.slice(0, 40);
      }
      return canonicalCard;
    });

    return {
      id: tabDef.id,
      title: tabDef.title,
      cards,
    };
  });

  return {
    id: (migrated.id || `sheet_${sysId}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64),
    name: (migrated.characterName || 'NOVO PERSONAGEM').slice(0, 120),
    systemId: sysId,
    revision: Math.max(1, Math.floor(migrated.revision)),
    updatedAt: migrated.updatedAt,
    deviceId: migrated.deviceId,
    tabs,
  };
}

export function parseAndValidateImportPayload(rawText: string): ParsedImportPayloadResult {
  if (
    typeof rawText !== 'string' ||
    new TextEncoder().encode(rawText).byteLength > MAX_IMPORT_PAYLOAD_BYTES
  ) {
    return {
      valid: false,
      sheets: [],
      errors: ['Payload JSON excede o tamanho máximo permitido (2 MB).'],
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      valid: false,
      sheets: [],
      errors: ['Não foi possível ler o arquivo JSON selecionado.'],
    };
  }

  const dangerousPath = findDangerousKeyPath(parsed);
  if (dangerousPath) {
    return {
      valid: false,
      sheets: [],
      errors: [`${dangerousPath}: chave proibida (risco de Prototype Pollution).`],
    };
  }

  if (Array.isArray(parsed)) {
    if (parsed.length === 0) {
      return {
        valid: false,
        sheets: [],
        errors: ['O arquivo JSON contém uma lista vazia de fichas.'],
      };
    }
    if (parsed.length > MAX_IMPORT_SHEETS) {
      return {
        valid: false,
        sheets: [],
        errors: [`O arquivo JSON excede o limite de ${MAX_IMPORT_SHEETS} fichas por importação.`],
      };
    }
    const validSheets: CharacterSheetState[] = [];
    for (let i = 0; i < parsed.length; i += 1) {
      const validation = validateSheetPayload(parsed[i]);
      if (!validation.valid) {
        return {
          valid: false,
          sheets: [],
          errors: validation.errors.map((err) => `[#${i + 1}] ${err}`),
        };
      }
      validSheets.push(migrateLegacyWodSheet(parsed[i] as CharacterSheetState, { storage: null }));
    }
    return { valid: true, sheets: validSheets, errors: [] };
  }

  if (
    parsed &&
    typeof parsed === 'object' &&
    !Array.isArray(parsed) &&
    'sheets' in parsed &&
    Array.isArray((parsed as { sheets: unknown }).sheets)
  ) {
    const bundle = parsed as Record<string, unknown>;
    for (const key of Object.getOwnPropertyNames(bundle)) {
      if (DANGEROUS_OBJECT_KEYS.has(key)) {
        return {
          valid: false,
          sheets: [],
          errors: [`$.${key}: chave proibida (risco de Prototype Pollution).`],
        };
      }
    }
    const bundleSheets = bundle.sheets as unknown[];
    if (bundleSheets.length === 0) {
      return {
        valid: false,
        sheets: [],
        errors: ['O pacote JSON não contém nenhuma ficha.'],
      };
    }
    if (bundleSheets.length > MAX_IMPORT_SHEETS) {
      return {
        valid: false,
        sheets: [],
        errors: [`O pacote JSON excede o limite de ${MAX_IMPORT_SHEETS} fichas por importação.`],
      };
    }
    const validSheets: CharacterSheetState[] = [];
    for (let i = 0; i < bundleSheets.length; i += 1) {
      const validation = validateSheetPayload(bundleSheets[i]);
      if (!validation.valid) {
        return {
          valid: false,
          sheets: [],
          errors: validation.errors.map((err) => `[#${i + 1}] ${err}`),
        };
      }
      validSheets.push(
        migrateLegacyWodSheet(bundleSheets[i] as CharacterSheetState, { storage: null }),
      );
    }
    return { valid: true, sheets: validSheets, errors: [] };
  }

  const validation = validateSheetPayload(parsed);
  if (!validation.valid) {
    return {
      valid: false,
      sheets: [],
      errors: validation.errors,
    };
  }
  return {
    valid: true,
    sheets: [migrateLegacyWodSheet(parsed as CharacterSheetState, { storage: null })],
    errors: [],
  };
}

export function fromCanonicalSheet(
  canonical: CanonicalSheet,
  baseSheet?: CharacterSheetState,
): CharacterSheetState {
  const validSysIds: SystemId[] = ['wod', 'dnd5e', 'cyberpunk', 'default', 'blank'];
  const sysId: SystemId = validSysIds.includes(canonical.systemId as SystemId)
    ? (canonical.systemId as SystemId)
    : baseSheet
      ? detectSystemId(baseSheet)
      : 'wod';

  const template = baseSheet ?? createPresetBySystemId(sysId);
  const existingFieldsById = new Map<string, SheetField>();
  for (const c of template.cards) {
    for (const f of c.fields) {
      existingFieldsById.set(f.id, f);
      existingFieldsById.set(f.key, f);
    }
  }

  const cards: SheetCard[] = [];
  for (const tab of canonical.tabs) {
    const tabId: TabId =
      tab.id === 'magias' || tab.id === 'xp' ? (tab.id as TabId) : 'geral';
    for (const cCard of tab.cards) {
      const existingCard = template.cards.find((c) => c.id === cCard.id);
      const fields: SheetField[] = cCard.fields.map((cf) => {
        const prev = existingFieldsById.get(cf.id);
        const kind: FieldKind =
          cf.type === 'roll_button'
            ? 'roll'
            : cf.type === 'repeatable_list'
              ? 'repeatable'
              : cf.type === 'dots'
                ? 'number'
                : (cf.type as FieldKind);

        return {
          ...prev,
          id: prev?.id ?? cf.id,
          key: prev?.key ?? cf.id,
          label: cf.label,
          kind,
          value: cf.value !== null && cf.value !== undefined ? cf.value : prev?.value,
          max: typeof cf.maxValue === 'number' ? cf.maxValue : prev?.max,
          formula: cf.formula ?? prev?.formula,
          rollExpr: cf.rollConfig?.expression ?? prev?.rollExpr,
          rollDifficulty: cf.rollConfig?.difficulty ?? prev?.rollDifficulty,
          rollSpecialty: cf.rollConfig?.specialty ?? prev?.rollSpecialty,
          isSoak:
            cf.rollConfig?.mode === 'storyteller_soak'
              ? true
              : prev?.isSoak,
          rows: Array.isArray(cf.rows)
            ? cf.rows.map((r, idx) => ({
                id: String(r.id ?? `r_${idx}`),
                col1: String(r.col1 ?? ''),
                col2: typeof r.col2 === 'number' || typeof r.col2 === 'string' ? r.col2 : String(r.col2 ?? ''),
              }))
            : prev?.rows,
        };
      });

      cards.push({
        id: cCard.id,
        tab: tabId,
        code: cCard.tag ?? existingCard?.code ?? '//BLOCO',
        title: cCard.title,
        colSpan: cCard.columns === 2 ? 2 : 1,
        fields,
      });
    }
  }

  return {
    ...template,
    id: canonical.id,
    systemId: sysId,
    characterName: canonical.name,
    revision: Math.max(1, Math.floor(canonical.revision)),
    updatedAt: canonical.updatedAt,
    deviceId: canonical.deviceId,
    cards,
  };
}
