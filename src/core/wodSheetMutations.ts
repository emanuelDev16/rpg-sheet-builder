import {
  evaluateFormula,
  normalizeRulePreset,
  type RulePreset,
  type VariableMap,
} from './formula.ts';
import {
  createDefaultDnd5eSlots,
  DND5E_SKILLS,
  type Dnd5eHitDieType,
  type Dnd5eSkillKey,
  type Dnd5eSkillProficiency,
  type Dnd5eSpellcastingAbilityKey,
  type Dnd5eState,
  normalizeDnd5eState,
} from './dnd5eRules.ts';
import { normalizeDnd5eProgression } from './dnd5eProgression.ts';
import { normalizeCyberpunkState } from './cyberpunkRules.ts';
import { isValidIsoDateTime } from './sheetValidation.ts';
import {
  clampNodeCoords,
  pruneOrphanEdges,
  RELATIONSHIP_MAX_EDGES,
  RELATIONSHIP_MAX_NODES,
  seedRelationshipMapFromSheet,
} from './wodRelationshipMap.ts';
import {
  detectSystemId,
  getOrCreateDeviceId,
  nowIsoUtc,
  touchSheetMetadata,
  WOD_V20_ATTRIBUTE_SPECS,
  WOD_V20_IDENTITY_SPECS,
  WOD_V5_ATTRIBUTE_SPECS,
  WOD_V5_IDENTITY_SPECS,
  type CharacterSheetState,
  type HavenEntry,
  type HumanityStainsResult,
  type MeritFlawEntry,
  type RelationshipEdge,
  type RelationshipMapData,
  type RelationshipNode,
  type SheetCard,
  type SheetField,
  type SystemId,
  type TouchstoneEntry,
  type V5WillpowerState,
  type VirtuesState,
  type WodPoolMacro,
  type WorkspaceState,
} from './sheetTypes.ts';

export function migrateLegacySheetMetadata(
  sheet: Partial<CharacterSheetState> & Pick<CharacterSheetState, 'systemName' | 'systemCode' | 'characterName' | 'cards'>,
  options?: {
    deviceId?: string;
    nowIso?: string;
    storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  },
): CharacterSheetState {
  const sysId = detectSystemId(sheet as CharacterSheetState);
  const revision =
    typeof sheet.revision === 'number' && Number.isInteger(sheet.revision) && sheet.revision >= 1
      ? sheet.revision
      : 1;
  const updatedAt = isValidIsoDateTime(sheet.updatedAt)
    ? sheet.updatedAt
    : options?.nowIso ?? nowIsoUtc();
  const deviceId =
    typeof sheet.deviceId === 'string' && sheet.deviceId.trim().length > 0
      ? sheet.deviceId.trim()
      : options?.deviceId ?? getOrCreateDeviceId(options?.storage);
  const id =
    typeof sheet.id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(sheet.id.trim())
      ? sheet.id.trim()
      : `sheet_${sysId}`;

  const rawRulePreset = (sheet.rulePreset ?? sheet.xpRulePreset) as string | undefined;
  const resolvedRulePreset: RulePreset = normalizeRulePreset(rawRulePreset);

  return {
    ...sheet,
    id,
    systemId: sysId,
    revision,
    updatedAt,
    deviceId,
    rulePreset: resolvedRulePreset,
    xpRulePreset: resolvedRulePreset,
    rollLogs: Array.isArray(sheet.rollLogs) ? sheet.rollLogs : [],
  };
}

function syncWillpowerToggleWithResource(sheet: CharacterSheetState): CharacterSheetState {
  const wpField = sheet.cards
    .flatMap((c) => c.fields)
    .find((f) => f.id === 'f_willpower' || f.key === 'willpower');
  const wpVal = typeof wpField?.value === 'number' ? wpField.value : 0;
  if (wpVal > 0) return sheet;

  const boostField = sheet.cards
    .flatMap((c) => c.fields)
    .find((f) => f.id === 'f_wp_boost' || f.key === 'wp_boost');
  if (!boostField || !boostField.value) return sheet;

  return {
    ...sheet,
    cards: sheet.cards.map((card) => ({
      ...card,
      fields: card.fields.map((f) =>
        f.id === boostField.id ? { ...f, value: false } : f,
      ),
    })),
  };
}

function syncV5DerivedTrackMaxes(
  sheet: CharacterSheetState,
  changedFieldId: string,
): CharacterSheetState {
  if (resolveRulePreset(sheet) !== 'vampire-v5') return sheet;

  const allFields = sheet.cards.flatMap((c) => c.fields);
  const editedField = allFields.find((f) => f.id === changedFieldId);
  if (!editedField || editedField.kind !== 'number') return sheet;

  const editedKey = (editedField.key ?? '').trim().toLowerCase();
  const editedVal = typeof editedField.value === 'number' && Number.isFinite(editedField.value)
    ? Math.round(editedField.value)
    : null;
  if (editedVal === null) return sheet;

  const isStaminaEdit = editedField.id === 'f_stamina' || editedKey === 'stamina';
  const isWillpowerAttrEdit = editedKey === 'composure' || editedKey === 'resolve';
  if (!isStaminaEdit && !isWillpowerAttrEdit) return sheet;

  const attrVars: VariableMap = {};
  for (const f of allFields) {
    if (f.kind !== 'number') continue;
    const fk = (f.key ?? '').trim().toLowerCase();
    if (fk && typeof f.value === 'number' && Number.isFinite(f.value)) {
      attrVars[fk] = Math.round(f.value);
    }
  }

  const evalDerivedMax = (
    maxFormula: string | undefined,
    defaultFormula: string,
    minFloor: number,
  ): number => {
    const expr = maxFormula?.trim() || defaultFormula;
    const res = evaluateFormula(expr, attrVars, false);
    if (res.ok && Number.isFinite(res.value)) {
      return Math.max(minFloor, Math.round(res.value));
    }
    const fallbackRes = evaluateFormula(defaultFormula, attrVars, false);
    return fallbackRes.ok && Number.isFinite(fallbackRes.value)
      ? Math.max(minFloor, Math.round(fallbackRes.value))
      : minFloor;
  };

  const hasComposure = allFields.some(
    (f) => f.kind === 'number' && (f.key ?? '').trim().toLowerCase() === 'composure',
  );
  const hasResolve = allFields.some(
    (f) => f.kind === 'number' && (f.key ?? '').trim().toLowerCase() === 'resolve',
  );

  return {
    ...sheet,
    cards: sheet.cards.map((card) => ({
      ...card,
      fields: card.fields.map((f) => {
        if (isStaminaEdit && f.kind === 'resource' && (f.id === 'f_health' || f.key === 'health')) {
          const nextHealthMax = evalDerivedMax(f.maxFormula, 'stamina + 3', 4);
          const agg = Math.min(nextHealthMax, Math.max(0, f.aggravatedDamage ?? 0));
          const sup = Math.min(nextHealthMax - agg, Math.max(0, f.superficialDamage ?? 0));
          return {
            ...f,
            max: nextHealthMax,
            aggravatedDamage: agg,
            superficialDamage: sup,
            value: Math.max(0, nextHealthMax - agg - sup),
          };
        }
        if (
          isWillpowerAttrEdit &&
          hasComposure &&
          hasResolve &&
          f.kind === 'resource' &&
          (f.id === 'f_willpower' || f.key === 'willpower')
        ) {
          const nextWillpowerMax = evalDerivedMax(f.maxFormula, 'composure + resolve', 2);
          const agg = Math.min(nextWillpowerMax, Math.max(0, f.aggravatedDamage ?? 0));
          const sup = Math.min(nextWillpowerMax - agg, Math.max(0, f.superficialDamage ?? 0));
          const hasDamageTracking =
            typeof f.superficialDamage === 'number' || typeof f.aggravatedDamage === 'number';
          return {
            ...f,
            max: nextWillpowerMax,
            ...(hasDamageTracking
              ? { superficialDamage: sup, aggravatedDamage: agg }
              : {}),
            value: Math.max(0, nextWillpowerMax - agg - sup),
          };
        }
        return f;
      }),
    })),
  };
}

export function updateFieldValue(
  sheet: CharacterSheetState,
  fieldId: string,
  nextValue: number | string | boolean,
): CharacterSheetState {
  const updated: CharacterSheetState = touchSheetMetadata({
    ...sheet,
    cards: sheet.cards.map((card) => ({
      ...card,
      fields: card.fields.map((f) => {
        if (f.id !== fieldId) return f;
        if (
          (f.id === 'f_humanity' || f.key === 'humanity') &&
          typeof nextValue === 'number' &&
          Number.isFinite(nextValue) &&
          typeof f.stains === 'number'
        ) {
          const clampedH = Math.max(0, Math.min(10, Math.round(nextValue)));
          return {
            ...f,
            value: clampedH,
            stains: Math.max(0, Math.min(10 - clampedH, Math.round(f.stains))),
          };
        }
        return { ...f, value: nextValue };
      }),
    })),
  });
  const withDerivedTracks =
    typeof nextValue === 'number' && Number.isFinite(nextValue)
      ? syncV5DerivedTrackMaxes(updated, fieldId)
      : updated;
  return syncWillpowerToggleWithResource(withDerivedTracks);
}

export function adjustResourceValue(
  sheet: CharacterSheetState,
  fieldId: string,
  delta: number,
): CharacterSheetState {
  const updated: CharacterSheetState = touchSheetMetadata({
    ...sheet,
    cards: sheet.cards.map((card) => ({
      ...card,
      fields: card.fields.map((f) => {
        if (f.id !== fieldId || f.kind !== 'resource') return f;
        const max = Math.max(1, f.max ?? 12);
        const current = typeof f.value === 'number' ? f.value : 0;
        const clamped = Math.max(0, Math.min(max, current + delta));
        if (f.damageTrack) {
          const nextAgg = Math.max(0, max - clamped);
          const nextSup = clamped === 0 ? 0 : Math.min(max - 1, f.superficialDamage ?? 0);
          return {
            ...f,
            value: clamped,
            aggravatedDamage: nextAgg,
            superficialDamage: nextSup,
          };
        }
        if ((f.id === 'f_humanity' || f.key === 'humanity') && typeof f.stains === 'number') {
          return {
            ...f,
            value: clamped,
            stains: Math.max(0, Math.min(10 - clamped, Math.round(f.stains))),
          };
        }
        return { ...f, value: clamped };
      }),
    })),
  });
  return syncWillpowerToggleWithResource(updated);
}

export function consumeWillpowerForRoll(sheet: CharacterSheetState): CharacterSheetState {
  const wpField = sheet.cards
    .flatMap((c) => c.fields)
    .find((f) => f.id === 'f_willpower' || f.key === 'willpower');
  const wpVal = typeof wpField?.value === 'number' ? wpField.value : 0;
  const boostField = sheet.cards
    .flatMap((c) => c.fields)
    .find((f) => f.id === 'f_wp_boost' || f.key === 'wp_boost');

  if (!wpField || !boostField || !boostField.value || wpVal <= 0) {
    return syncWillpowerToggleWithResource(sheet);
  }

  return touchSheetMetadata({
    ...sheet,
    cards: sheet.cards.map((card) => ({
      ...card,
      fields: card.fields.map((f) => {
        if (f.id === wpField.id && f.kind === 'resource') {
          return { ...f, value: Math.max(0, wpVal - 1) };
        }
        if (f.id === boostField.id && f.kind === 'boolean') {
          return { ...f, value: false };
        }
        return f;
      }),
    })),
  });
}

export function adjustHealthDamage(
  sheet: CharacterSheetState,
  fieldId: string,
  damageType: 'superficial' | 'aggravated',
  delta: number,
): CharacterSheetState {
  return touchSheetMetadata({
    ...sheet,
    cards: sheet.cards.map((card) => ({
      ...card,
      fields: card.fields.map((f) => {
        if (f.id !== fieldId || f.kind !== 'resource') return f;
        const max = Math.max(1, f.max ?? 7);
        const currentAgg = Math.max(
          0,
          Math.min(
            max,
            typeof f.aggravatedDamage === 'number'
              ? f.aggravatedDamage
              : Math.max(0, max - (typeof f.value === 'number' ? f.value : max)),
          ),
        );
        const currentSup =
          currentAgg >= max ? 0 : Math.max(0, Math.min(max - 1, f.superficialDamage ?? 0));

        const totalSup = currentAgg * max + currentSup;
        const maxTotalSup = max * max;
        const deltaSup = damageType === 'aggravated' ? delta * max : delta;
        const nextTotalSup = Math.max(0, Math.min(maxTotalSup, totalSup + deltaSup));

        const nextAgg = Math.floor(nextTotalSup / max);
        const nextSup = nextAgg >= max ? 0 : nextTotalSup % max;
        const nextHealth = Math.max(0, max - nextAgg);

        return {
          ...f,
          damageTrack: true,
          max,
          value: nextHealth,
          superficialDamage: nextSup,
          aggravatedDamage: nextAgg,
        };
      }),
    })),
  });
}

export function resolveRulePreset(sheet: CharacterSheetState): RulePreset {
  const raw = (sheet.rulePreset ?? sheet.xpRulePreset) as string | undefined;
  return normalizeRulePreset(raw);
}

export function setSheetRulePreset(
  sheet: CharacterSheetState,
  preset: RulePreset,
): CharacterSheetState {
  return touchSheetMetadata({
    ...sheet,
    rulePreset: preset,
    xpRulePreset: preset,
  });
}

export function getBloodPoolMaxByGeneration(generation?: number): number {
  if (typeof generation !== 'number' || !Number.isFinite(generation)) return 13;
  const gen = Math.round(generation);
  if (gen <= 4) return 50;
  if (gen === 5) return 40;
  if (gen === 6) return 30;
  if (gen === 7) return 20;
  if (gen === 8) return 15;
  if (gen === 9) return 14;
  if (gen === 10) return 13;
  if (gen === 11) return 12;
  if (gen === 12) return 11;
  return 10;
}

export function getSheetBloodPool(sheet: CharacterSheetState): { current: number; max: number } {
  const genField = sheet.cards
    .flatMap((c) => c.fields)
    .find((f) => f.id === 'f_generation' || f.key === 'generation');
  const generation = typeof genField?.value === 'number' ? genField.value : 10;
  const max = getBloodPoolMaxByGeneration(generation);
  const bpField = sheet.cards
    .flatMap((c) => c.fields)
    .find((f) => f.id === 'f_blood_pool' || f.key === 'blood_pool');
  const rawVal =
    typeof bpField?.value === 'number'
      ? bpField.value
      : typeof sheet.bloodPool === 'number'
        ? sheet.bloodPool
        : Math.min(max, 10);
  const current = Math.max(0, Math.min(max, Math.round(rawVal)));
  return { current, max };
}

export function adjustSheetBloodPool(
  sheet: CharacterSheetState,
  deltaOrValue: number,
  absolute = false,
): CharacterSheetState {
  const { current, max } = getSheetBloodPool(sheet);
  const nextVal = Math.max(0, Math.min(max, Math.round(absolute ? deltaOrValue : current + deltaOrValue)));
  const hasField = sheet.cards
    .flatMap((c) => c.fields)
    .some((f) => f.id === 'f_blood_pool' || f.key === 'blood_pool');

  return touchSheetMetadata({
    ...sheet,
    bloodPool: nextVal,
    cards: hasField
      ? sheet.cards.map((card) => ({
          ...card,
          fields: card.fields.map((f) =>
            f.id === 'f_blood_pool' || f.key === 'blood_pool' ? { ...f, value: nextVal, max } : f,
          ),
        }))
      : sheet.cards,
  });
}

export function getSheetVirtues(sheet: CharacterSheetState): VirtuesState {
  return {
    conscience: Math.max(1, Math.min(5, Math.round(sheet.virtues?.conscience ?? 3))),
    selfControl: Math.max(1, Math.min(5, Math.round(sheet.virtues?.selfControl ?? 3))),
    courage: Math.max(1, Math.min(5, Math.round(sheet.virtues?.courage ?? 4))),
  };
}

export function updateSheetVirtue(
  sheet: CharacterSheetState,
  virtue: keyof VirtuesState,
  nextVal: number,
): CharacterSheetState {
  const curr = getSheetVirtues(sheet);
  const clamped = Math.max(1, Math.min(5, Math.round(nextVal)));
  return touchSheetMetadata({
    ...sheet,
    virtues: {
      ...curr,
      [virtue]: clamped,
    },
  });
}

export function getV20HealthBreakdown(field: SheetField): {
  max: number;
  aggravated: number;
  lethal: number;
  bashing: number;
  totalDamage: number;
  healthy: number;
} {
  const max = Math.max(1, field.max ?? 7);
  const agg = Math.max(
    0,
    Math.min(
      max,
      typeof field.aggravatedDamage === 'number'
        ? field.aggravatedDamage
        : Math.max(0, max - (typeof field.value === 'number' ? field.value : max)),
    ),
  );
  const remainingAfterAgg = Math.max(0, max - agg);
  const letRaw = Math.max(0, field.lethalDamage ?? 0);
  const letDmg = Math.min(remainingAfterAgg, letRaw);
  const remainingAfterLet = Math.max(0, remainingAfterAgg - letDmg);
  const bashRaw = Math.max(
    0,
    typeof field.bashingDamage === 'number' ? field.bashingDamage : field.superficialDamage ?? 0,
  );
  const bashDmg = Math.min(remainingAfterLet, bashRaw);
  const totalDamage = agg + letDmg + bashDmg;
  return {
    max,
    aggravated: agg,
    lethal: letDmg,
    bashing: bashDmg,
    totalDamage,
    healthy: Math.max(0, max - totalDamage),
  };
}

export function adjustV20HealthDamage(
  sheet: CharacterSheetState,
  fieldId: string,
  damageType: 'bashing' | 'lethal' | 'aggravated',
  delta: number,
): CharacterSheetState {
  return touchSheetMetadata({
    ...sheet,
    cards: sheet.cards.map((card) => ({
      ...card,
      fields: card.fields.map((f) => {
        if (f.id !== fieldId || f.kind !== 'resource') return f;
        const { max, aggravated, lethal, bashing } = getV20HealthBreakdown(f);
        let nextAgg = aggravated;
        let nextLet = lethal;
        let nextBash = bashing;

        if (delta > 0) {
          for (let step = 0; step < delta; step += 1) {
            const total = nextAgg + nextLet + nextBash;
            if (damageType === 'bashing') {
              if (total < max) {
                nextBash += 1;
              } else if (nextBash > 0) {
                // Overflow bashing upgrades existing bashing to lethal per Storyteller rules
                nextBash -= 1;
                nextLet += 1;
              }
            } else if (damageType === 'lethal') {
              if (total < max) {
                nextLet += 1;
              } else if (nextBash > 0) {
                nextBash -= 1;
                nextLet += 1;
              }
            } else if (damageType === 'aggravated') {
              if (total < max) {
                nextAgg += 1;
              } else if (nextBash > 0) {
                nextBash -= 1;
                nextAgg += 1;
              } else if (nextLet > 0) {
                nextLet -= 1;
                nextAgg += 1;
              }
            }
          }
        } else if (delta < 0) {
          const steps = Math.abs(delta);
          if (damageType === 'bashing') nextBash = Math.max(0, nextBash - steps);
          if (damageType === 'lethal') nextLet = Math.max(0, nextLet - steps);
          if (damageType === 'aggravated') nextAgg = Math.max(0, nextAgg - steps);
        }

        const healthy = Math.max(0, max - (nextAgg + nextLet + nextBash));
        return {
          ...f,
          damageTrack: true,
          max,
          value: healthy,
          aggravatedDamage: nextAgg,
          lethalDamage: nextLet,
          bashingDamage: nextBash,
          superficialDamage: nextBash,
        };
      }),
    })),
  });
}

export function cycleV20HealthCell(
  sheet: CharacterSheetState,
  fieldId: string,
  boxIndex: number,
): CharacterSheetState {
  const field = sheet.cards.flatMap((c) => c.fields).find((f) => f.id === fieldId);
  if (!field) return sheet;
  const { max, aggravated, lethal, bashing } = getV20HealthBreakdown(field);
  if (boxIndex < 0 || boxIndex >= max) return sheet;

  let nextAgg = aggravated;
  let nextLet = lethal;
  let nextBash = bashing;

  if (boxIndex < aggravated) {
    // Aggravated -> cleared
    nextAgg = Math.max(0, aggravated - 1);
  } else if (boxIndex < aggravated + lethal) {
    // Lethal -> Aggravated
    nextLet = Math.max(0, lethal - 1);
    nextAgg = Math.min(max, aggravated + 1);
  } else if (boxIndex < aggravated + lethal + bashing) {
    // Bashing -> Lethal
    nextBash = Math.max(0, bashing - 1);
    nextLet = Math.min(max - nextAgg, lethal + 1);
  } else {
    // Empty -> Bashing
    if (nextAgg + nextLet + nextBash < max) {
      nextBash += 1;
    }
  }

  const healthy = Math.max(0, max - (nextAgg + nextLet + nextBash));
  return touchSheetMetadata({
    ...sheet,
    cards: sheet.cards.map((card) => ({
      ...card,
      fields: card.fields.map((f) =>
        f.id === fieldId
          ? {
              ...f,
              damageTrack: true,
              max,
              value: healthy,
              aggravatedDamage: nextAgg,
              lethalDamage: nextLet,
              bashingDamage: nextBash,
              superficialDamage: nextBash,
            }
          : f,
      ),
    })),
  });
}

export function getV5HealthBreakdown(field: SheetField): {
  max: number;
  aggravated: number;
  superficial: number;
  totalDamage: number;
  healthy: number;
} {
  const max = Math.max(1, field.max ?? 7);
  const agg = Math.max(
    0,
    Math.min(
      max,
      typeof field.aggravatedDamage === 'number'
        ? field.aggravatedDamage
        : Math.max(0, max - (typeof field.value === 'number' ? field.value : max)),
    ),
  );
  const remaining = Math.max(0, max - agg);
  const sup = Math.max(0, Math.min(remaining, field.superficialDamage ?? 0));
  const totalDamage = agg + sup;
  return {
    max,
    aggravated: agg,
    superficial: sup,
    totalDamage,
    healthy: Math.max(0, max - totalDamage),
  };
}

export function halveV5SuperficialDamage(rawDamage: number): number {
  const clean = Math.max(0, Math.round(rawDamage));
  return Math.ceil(clean / 2);
}

export function adjustV5HealthDamage(
  sheet: CharacterSheetState,
  fieldId: string,
  damageType: 'superficial' | 'aggravated',
  delta: number,
): CharacterSheetState {
  return touchSheetMetadata({
    ...sheet,
    cards: sheet.cards.map((card) => ({
      ...card,
      fields: card.fields.map((f) => {
        if (f.id !== fieldId || f.kind !== 'resource') return f;
        const { max, aggravated, superficial } = getV5HealthBreakdown(f);
        let nextAgg = aggravated;
        let nextSup = superficial;

        if (delta > 0) {
          for (let step = 0; step < delta; step += 1) {
            if (damageType === 'superficial') {
              if (nextAgg + nextSup < max) {
                nextSup += 1;
              } else if (nextSup > 0) {
                // V5 overflow: excess superficial converts existing superficial into aggravated
                nextSup -= 1;
                nextAgg = Math.min(max, nextAgg + 1);
              }
            } else {
              if (nextAgg < max) {
                nextAgg += 1;
                nextSup = Math.min(nextSup, max - nextAgg);
              }
            }
          }
        } else if (delta < 0) {
          const steps = Math.abs(delta);
          if (damageType === 'superficial') {
            nextSup = Math.max(0, nextSup - steps);
          } else {
            nextAgg = Math.max(0, nextAgg - steps);
          }
        }

        const nextHealthy = Math.max(0, max - nextAgg);
        return {
          ...f,
          damageTrack: true,
          max,
          value: nextHealthy,
          superficialDamage: nextSup,
          aggravatedDamage: nextAgg,
        };
      }),
    })),
  });
}

export function applyV5SuperficialHalving(
  sheet: CharacterSheetState,
  fieldId: string,
  rawIncomingDamage: number,
): { sheet: CharacterSheetState; appliedDamage: number } {
  const appliedDamage = halveV5SuperficialDamage(rawIncomingDamage);
  if (appliedDamage <= 0) return { sheet, appliedDamage: 0 };
  return {
    sheet: adjustV5HealthDamage(sheet, fieldId, 'superficial', appliedDamage),
    appliedDamage,
  };
}

export function computeWoundPenalty(
  sheet: CharacterSheetState,
  presetOverride?: RulePreset,
): number {
  const sysId = detectSystemId(sheet);
  if (sysId !== 'wod') return 0;
  const healthField = sheet.cards
    .flatMap((c) => c.fields)
    .find((f) => f.id === 'f_health' || (f.kind === 'resource' && f.damageTrack));
  if (!healthField) return 0;

  const preset = presetOverride ?? resolveRulePreset(sheet);
  if (preset === 'vampire-v5') {
    const { max, totalDamage } = getV5HealthBreakdown(healthField);
    return totalDamage >= max ? -2 : 0;
  }

  const { max, totalDamage } = getV20HealthBreakdown(healthField);
  if (totalDamage <= 0) return 0;
  if (max === 7) {
    if (totalDamage <= 1) return 0; // Bruised (0)
    if (totalDamage <= 3) return -1; // Hurt / Injured (-1)
    if (totalDamage <= 5) return -2; // Wounded / Mauled (-2)
    return -5; // Crippled / Incapacitated (-5)
  }
  const ratio = totalDamage / max;
  if (ratio <= 1 / 7) return 0;
  if (ratio <= 3 / 7) return -1;
  if (ratio <= 5 / 7) return -2;
  return -5;
}

export function applyHumanityStains(
  humanity: number,
  currentStains: number,
  delta: number,
): HumanityStainsResult {
  const clampedHumanity =
    typeof humanity === 'number' && Number.isFinite(humanity)
      ? Math.max(0, Math.min(10, Math.round(humanity)))
      : 7;
  const clampedCurrentStains =
    typeof currentStains === 'number' && Number.isFinite(currentStains)
      ? Math.max(0, Math.min(10, Math.round(currentStains)))
      : 0;
  const roundedDelta =
    typeof delta === 'number' && Number.isFinite(delta) ? Math.round(delta) : 0;

  const maxFitStains = Math.max(0, 10 - clampedHumanity);
  const rawNextStains = Math.max(0, clampedCurrentStains + roundedDelta);
  const overflowStains = Math.max(0, rawNextStains - maxFitStains);
  const stains = Math.min(maxFitStains, rawNextStains);
  const remorsePool = Math.max(1, 10 - clampedHumanity - stains);

  return {
    humanity: clampedHumanity,
    stains,
    overflowStains,
    isDegenerating: overflowStains > 0,
    remorsePool,
  };
}

export function getSheetHumanityStains(sheet: CharacterSheetState): {
  humanity: number;
  stains: number;
  remorsePool: number;
} {
  const humField = sheet.cards
    .flatMap((c) => c.fields)
    .find((f) => f.id === 'f_humanity' || f.key.trim().toLowerCase() === 'humanity');
  const rawHumanity =
    typeof humField?.value === 'number' && Number.isFinite(humField.value) ? humField.value : 7;
  const humanity = Math.max(0, Math.min(10, Math.round(rawHumanity)));
  const rawStains =
    typeof humField?.stains === 'number' && Number.isFinite(humField.stains)
      ? humField.stains
      : typeof sheet.stains === 'number' && Number.isFinite(sheet.stains)
        ? sheet.stains
        : 0;
  const stains = Math.max(0, Math.min(10 - humanity, Math.round(rawStains)));
  const remorsePool = Math.max(1, 10 - humanity - stains);
  return { humanity, stains, remorsePool };
}

export function applyV5WillpowerDamage(
  willpowerField: SheetField,
  type: 'superficial' | 'aggravated',
  amount: number,
): SheetField {
  const max = Math.max(1, Math.round(willpowerField.max ?? 5));
  let nextAgg = Math.max(0, Math.min(max, Math.round(willpowerField.aggravatedDamage ?? 0)));
  let nextSup = Math.max(
    0,
    Math.min(max - nextAgg, Math.round(willpowerField.superficialDamage ?? 0)),
  );
  const delta = typeof amount === 'number' && Number.isFinite(amount) ? Math.round(amount) : 0;

  if (delta > 0) {
    for (let step = 0; step < delta; step += 1) {
      if (type === 'superficial') {
        if (nextAgg + nextSup < max) {
          nextSup += 1;
        } else if (nextSup > 0) {
          // Official V5 overflow: superficial on a full track converts 1 superficial into aggravated
          nextSup -= 1;
          nextAgg = Math.min(max, nextAgg + 1);
        }
      } else if (nextAgg < max) {
        nextAgg += 1;
        nextSup = Math.min(nextSup, max - nextAgg);
      }
    }
  } else if (delta < 0) {
    const steps = Math.abs(delta);
    if (type === 'superficial') {
      nextSup = Math.max(0, nextSup - steps);
    } else {
      nextAgg = Math.max(0, nextAgg - steps);
    }
  }

  const available = Math.max(0, max - nextAgg - nextSup);
  return {
    ...willpowerField,
    max,
    value: available,
    superficialDamage: nextSup,
    aggravatedDamage: nextAgg,
  };
}

export function healV5WillpowerDamage(
  willpowerField: SheetField,
  type: 'superficial' | 'aggravated',
  amount = 1,
): SheetField {
  const healSteps =
    typeof amount === 'number' && Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  return applyV5WillpowerDamage(willpowerField, type, -healSteps);
}

export function getV5WillpowerState(sheet: CharacterSheetState): V5WillpowerState {
  const allFields = sheet.cards.flatMap((c) => c.fields);
  const wpField = allFields.find(
    (f) => f.id === 'f_willpower' || f.key.trim().toLowerCase() === 'willpower',
  );
  const composureField = allFields.find(
    (f) => f.kind === 'number' && f.key.trim().toLowerCase() === 'composure',
  );
  const resolveField = allFields.find(
    (f) => f.kind === 'number' && f.key.trim().toLowerCase() === 'resolve',
  );
  const hasDerivedAttrs =
    resolveRulePreset(sheet) === 'vampire-v5' &&
    typeof composureField?.value === 'number' &&
    Number.isFinite(composureField.value) &&
    typeof resolveField?.value === 'number' &&
    Number.isFinite(resolveField.value);

  const max = hasDerivedAttrs
    ? Math.max(1, Math.round(composureField!.value as number) + Math.round(resolveField!.value as number))
    : Math.max(1, Math.round(wpField?.max ?? 5));
  const aggravated = Math.max(0, Math.min(max, Math.round(wpField?.aggravatedDamage ?? 0)));
  const remainingAfterAgg = Math.max(0, max - aggravated);
  const hasExplicitTrack =
    typeof wpField?.superficialDamage === 'number' ||
    typeof wpField?.aggravatedDamage === 'number';
  const superficial = hasExplicitTrack
    ? Math.max(0, Math.min(remainingAfterAgg, Math.round(wpField?.superficialDamage ?? 0)))
    : Math.max(
        0,
        Math.min(
          remainingAfterAgg,
          max -
            Math.round(
              typeof wpField?.value === 'number' && Number.isFinite(wpField.value)
                ? wpField.value
                : max,
            ),
        ),
      );
  const available = Math.max(0, max - superficial - aggravated);
  return {
    max,
    superficial,
    aggravated,
    available,
    isImpaired: max > 0 && superficial + aggravated >= max,
    isFullyAggravated: max > 0 && aggravated >= max,
  };
}

export function adjustV5WillpowerDamage(
  sheet: CharacterSheetState,
  damageType: 'superficial' | 'aggravated',
  delta: number,
): CharacterSheetState {
  const { max: derivedMax } = getV5WillpowerState(sheet);
  const updated = touchSheetMetadata({
    ...sheet,
    cards: sheet.cards.map((card) => ({
      ...card,
      fields: card.fields.map((f) => {
        if ((f.id !== 'f_willpower' && f.key !== 'willpower') || f.kind !== 'resource') return f;
        const nextField = applyV5WillpowerDamage(
          { ...f, max: f.max ?? derivedMax },
          damageType,
          delta,
        );
        return nextField;
      }),
    })),
  });
  return syncWillpowerToggleWithResource(updated);
}

export function adjustSheetHumanityStains(
  sheet: CharacterSheetState,
  delta: number,
): {
  sheet: CharacterSheetState;
  humanity: number;
  stains: number;
  overflowStains: number;
} {
  const { humanity, stains } = getSheetHumanityStains(sheet);
  const res = applyHumanityStains(humanity, stains, delta);
  const hasHumField = sheet.cards
    .flatMap((c) => c.fields)
    .some((f) => f.id === 'f_humanity' || f.key.trim().toLowerCase() === 'humanity');

  let nextSheet: CharacterSheetState = touchSheetMetadata({
    ...sheet,
    ...(sheet.stains !== undefined ? { stains: res.stains } : {}),
    cards: hasHumField
      ? sheet.cards.map((card) => ({
          ...card,
          fields: card.fields.map((f) =>
            f.id === 'f_humanity' || f.key.trim().toLowerCase() === 'humanity'
              ? { ...f, value: res.humanity, max: 10, stains: res.stains }
              : f,
          ),
        }))
      : sheet.cards,
  });

  if (res.overflowStains > 0 && resolveRulePreset(nextSheet) === 'vampire-v5') {
    nextSheet = adjustV5WillpowerDamage(nextSheet, 'aggravated', res.overflowStains);
  }

  return {
    sheet: nextSheet,
    humanity: res.humanity,
    stains: res.stains,
    overflowStains: res.overflowStains,
  };
}

export function applyRemorseOutcomeToSheet(
  sheet: CharacterSheetState,
  nextHumanity: number,
): CharacterSheetState {
  const clampedHumanity = Math.max(0, Math.min(10, Math.round(nextHumanity)));
  return touchSheetMetadata({
    ...sheet,
    ...(sheet.stains !== undefined ? { stains: 0 } : {}),
    cards: sheet.cards.map((card) => ({
      ...card,
      fields: card.fields.map((f) =>
        f.id === 'f_humanity' || f.key.trim().toLowerCase() === 'humanity'
          ? { ...f, value: clampedHumanity, max: 10, stains: 0 }
          : f,
      ),
    })),
  });
}

export function applyV5WillpowerSuperficialDamage(
  sheet: CharacterSheetState,
  delta = 1,
): CharacterSheetState {
  const updated = touchSheetMetadata({
    ...sheet,
    cards: sheet.cards.map((card) => ({
      ...card,
      fields: card.fields.map((f) => {
        if ((f.id !== 'f_willpower' && f.key !== 'willpower') || f.kind !== 'resource') return f;
        const max = Math.max(1, f.max ?? 8);
        const hasExplicitTrack =
          typeof f.superficialDamage === 'number' || typeof f.aggravatedDamage === 'number';
        const currentVal = typeof f.value === 'number' ? Math.max(0, Math.min(max, f.value)) : max;
        if (!hasExplicitTrack && currentVal < max) {
          const currentSup = Math.max(0, Math.min(max, f.superficialDamage ?? 0));
          if (delta > 0) {
            const spent = Math.min(currentVal, delta);
            return {
              ...f,
              value: Math.max(0, currentVal - spent),
              superficialDamage: Math.min(max, currentSup + spent),
            };
          }
          const healed = Math.min(currentSup, Math.abs(delta));
          return {
            ...f,
            value: Math.min(max, currentVal + healed),
            superficialDamage: Math.max(0, currentSup - healed),
          };
        }
        return applyV5WillpowerDamage(f, 'superficial', delta);
      }),
    })),
  });
  return syncWillpowerToggleWithResource(updated);
}

export function applyRouseCheckHunger(
  sheet: CharacterSheetState,
  hungerDelta: number,
): CharacterSheetState {
  if (hungerDelta <= 0) return sheet;
  return adjustResourceValue(sheet, 'f_hunger', hungerDelta);
}

export function toggleSheetBloodSurge(
  sheet: CharacterSheetState,
  nextState?: boolean,
): CharacterSheetState {
  const next = nextState !== undefined ? nextState : !Boolean(sheet.bloodSurge);
  return touchSheetMetadata({
    ...sheet,
    bloodSurge: next,
  });
}

function createWodDossierCard(isV5: boolean): SheetCard {
  return {
    id: 'card_wod_dossier',
    tab: 'magias',
    code: isV5 ? '//CHRONICLE_TRAITS' : '//TRAITS_&_HAVENS',
    title: isV5 ? 'CONVICTIONS, QUALITIES & HAVENS' : 'QUALITIES, FLAWS & HAVENS',
    colSpan: 2,
    fields: [],
  };
}

function clampMeritFlawRating(rating: number): number {
  return Number.isFinite(rating) ? Math.max(1, Math.min(5, Math.round(rating))) : 1;
}

function clampHavenRating(rating: number): number {
  return Number.isFinite(rating) ? Math.max(0, Math.min(5, Math.round(rating))) : 0;
}

export function addTouchstone(
  sheet: CharacterSheetState,
  entry: TouchstoneEntry,
): CharacterSheetState {
  const existing = Array.isArray(sheet.touchstones) ? sheet.touchstones : [];
  return touchSheetMetadata({
    ...sheet,
    touchstones: [...existing, entry],
  });
}

export function updateTouchstone(
  sheet: CharacterSheetState,
  id: string,
  patch: Partial<Omit<TouchstoneEntry, 'id'>>,
): CharacterSheetState {
  const existing = Array.isArray(sheet.touchstones) ? sheet.touchstones : [];
  return touchSheetMetadata({
    ...sheet,
    touchstones: existing.map((item) => (item.id === id ? { ...item, ...patch } : item)),
  });
}

export function removeTouchstone(sheet: CharacterSheetState, id: string): CharacterSheetState {
  const existing = Array.isArray(sheet.touchstones) ? sheet.touchstones : [];
  return touchSheetMetadata({
    ...sheet,
    touchstones: existing.filter((item) => item.id !== id),
  });
}

export function addMeritFlaw(
  sheet: CharacterSheetState,
  entry: MeritFlawEntry,
): CharacterSheetState {
  const existing = Array.isArray(sheet.meritsFlaws) ? sheet.meritsFlaws : [];
  return touchSheetMetadata({
    ...sheet,
    meritsFlaws: [...existing, { ...entry, rating: clampMeritFlawRating(entry.rating) }],
  });
}

export function updateMeritFlaw(
  sheet: CharacterSheetState,
  id: string,
  patch: Partial<Omit<MeritFlawEntry, 'id'>>,
): CharacterSheetState {
  const existing = Array.isArray(sheet.meritsFlaws) ? sheet.meritsFlaws : [];
  return touchSheetMetadata({
    ...sheet,
    meritsFlaws: existing.map((item) =>
      item.id === id
        ? {
            ...item,
            ...patch,
            rating:
              patch.rating !== undefined ? clampMeritFlawRating(patch.rating) : item.rating,
          }
        : item,
    ),
  });
}

export function removeMeritFlaw(sheet: CharacterSheetState, id: string): CharacterSheetState {
  const existing = Array.isArray(sheet.meritsFlaws) ? sheet.meritsFlaws : [];
  return touchSheetMetadata({
    ...sheet,
    meritsFlaws: existing.filter((item) => item.id !== id),
  });
}

export function addHaven(sheet: CharacterSheetState, entry: HavenEntry): CharacterSheetState {
  const existing = Array.isArray(sheet.havens) ? sheet.havens : [];
  return touchSheetMetadata({
    ...sheet,
    havens: [
      ...existing,
      {
        ...entry,
        rating: clampHavenRating(entry.rating),
        traits: Array.isArray(entry.traits) ? [...entry.traits] : [],
      },
    ],
  });
}

export function updateHaven(
  sheet: CharacterSheetState,
  id: string,
  patch: Partial<Omit<HavenEntry, 'id'>>,
): CharacterSheetState {
  const existing = Array.isArray(sheet.havens) ? sheet.havens : [];
  return touchSheetMetadata({
    ...sheet,
    havens: existing.map((item) =>
      item.id === id
        ? {
            ...item,
            ...patch,
            rating: patch.rating !== undefined ? clampHavenRating(patch.rating) : item.rating,
            traits: patch.traits !== undefined ? [...patch.traits] : item.traits,
          }
        : item,
    ),
  });
}

export function removeHaven(sheet: CharacterSheetState, id: string): CharacterSheetState {
  const existing = Array.isArray(sheet.havens) ? sheet.havens : [];
  return touchSheetMetadata({
    ...sheet,
    havens: existing.filter((item) => item.id !== id),
  });
}

function getSheetRelationshipMap(sheet: CharacterSheetState): RelationshipMapData {
  const raw = sheet.relationshipMap;
  return {
    nodes: Array.isArray(raw?.nodes) ? raw.nodes : [],
    edges: Array.isArray(raw?.edges) ? raw.edges : [],
  };
}

export function upsertRelationshipNode(
  sheet: CharacterSheetState,
  node: RelationshipNode,
): CharacterSheetState {
  const id = typeof node.id === 'string' ? node.id.trim().slice(0, 64) : '';
  const label = typeof node.label === 'string' ? node.label.trim().slice(0, 80) : '';
  if (!id || !label) return sheet;
  const map = getSheetRelationshipMap(sheet);
  const idx = map.nodes.findIndex((n) => n.id === id);
  if (idx === -1 && map.nodes.length >= RELATIONSHIP_MAX_NODES) return sheet;
  const sanitized: RelationshipNode = {
    id,
    label,
    kind: node.kind,
    ...(typeof node.role === 'string' ? { role: node.role.slice(0, 80) } : {}),
    ...(typeof node.notes === 'string' ? { notes: node.notes.slice(0, 300) } : {}),
    ...clampNodeCoords(node.x, node.y),
  };
  const nodes =
    idx === -1 ? [...map.nodes, sanitized] : map.nodes.map((n, i) => (i === idx ? sanitized : n));
  return touchSheetMetadata({
    ...sheet,
    relationshipMap: { nodes, edges: [...map.edges] },
  });
}

export function moveRelationshipNode(
  sheet: CharacterSheetState,
  nodeId: string,
  x: number,
  y: number,
): CharacterSheetState {
  const map = getSheetRelationshipMap(sheet);
  if (!map.nodes.some((n) => n.id === nodeId)) return sheet;
  const coords = clampNodeCoords(x, y);
  return touchSheetMetadata({
    ...sheet,
    relationshipMap: {
      nodes: map.nodes.map((n) => (n.id === nodeId ? { ...n, ...coords } : n)),
      edges: [...map.edges],
    },
  });
}

export function removeRelationshipNode(
  sheet: CharacterSheetState,
  nodeId: string,
): CharacterSheetState {
  const map = getSheetRelationshipMap(sheet);
  if (!map.nodes.some((n) => n.id === nodeId)) return sheet;
  return touchSheetMetadata({
    ...sheet,
    relationshipMap: pruneOrphanEdges({
      nodes: map.nodes.filter((n) => n.id !== nodeId),
      edges: map.edges,
    }),
  });
}

export function upsertRelationshipEdge(
  sheet: CharacterSheetState,
  edge: RelationshipEdge,
): CharacterSheetState {
  const id = typeof edge.id === 'string' ? edge.id.trim().slice(0, 64) : '';
  const label = typeof edge.label === 'string' ? edge.label.trim().slice(0, 60) : '';
  if (!id || !label) return sheet;
  const map = getSheetRelationshipMap(sheet);
  const nodeIds = new Set(map.nodes.map((n) => n.id));
  if (!nodeIds.has(edge.sourceId) || !nodeIds.has(edge.targetId)) return sheet;
  const idx = map.edges.findIndex((e) => e.id === id);
  if (idx === -1 && map.edges.length >= RELATIONSHIP_MAX_EDGES) return sheet;
  const sanitized: RelationshipEdge = {
    ...edge,
    id,
    label,
  };
  const edges =
    idx === -1 ? [...map.edges, sanitized] : map.edges.map((e, i) => (i === idx ? sanitized : e));
  return touchSheetMetadata({
    ...sheet,
    relationshipMap: { nodes: [...map.nodes], edges },
  });
}

export function removeRelationshipEdge(
  sheet: CharacterSheetState,
  edgeId: string,
): CharacterSheetState {
  const map = getSheetRelationshipMap(sheet);
  if (!map.edges.some((e) => e.id === edgeId)) return sheet;
  return touchSheetMetadata({
    ...sheet,
    relationshipMap: {
      nodes: [...map.nodes],
      edges: map.edges.filter((e) => e.id !== edgeId),
    },
  });
}

export function mergeSeededRelationshipMap(sheet: CharacterSheetState): CharacterSheetState {
  return touchSheetMetadata({
    ...sheet,
    relationshipMap: seedRelationshipMapFromSheet(sheet),
  });
}

export function migrateLegacyDnd5eSheet(sheet: CharacterSheetState): CharacterSheetState {
  if (detectSystemId(sheet) !== 'dnd5e') return sheet;
  const allFields = sheet.cards.flatMap((c) => c.fields);
  const byKey = (k: string) => allFields.find((f) => f.key.trim().toLowerCase() === k);
  const levelVal = Number(byKey('level')?.value ?? byKey('nivel')?.value ?? 1);
  const level = Number.isFinite(levelVal) ? Math.max(1, Math.min(20, Math.trunc(levelVal))) : 1;
  const inspField = byKey('inspiration');
  const hdField = byKey('hit_dice');
  const hdMatch = String(hdField?.label ?? '').match(/\b(d6|d8|d10|d12)\b/i);
  const hdDie = (hdMatch ? hdMatch[1].toLowerCase() : 'd8') as Dnd5eHitDieType;
  const hdMax = typeof hdField?.max === 'number' && hdField.max >= 1 ? hdField.max : level;
  const hdCur = typeof hdField?.value === 'number' ? Math.max(0, Math.min(hdMax, Math.trunc(hdField.value))) : hdMax;

  const saveProficiencies = { str: false, dex: false, con: false, int: false, wis: false, cha: false };
  for (const ab of ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const) {
    if (allFields.some((f) => new RegExp(`(?:roll_${ab}_save|save_${ab})`, 'i').test(f.key) && /prof/i.test(f.rollExpr ?? ''))) {
      saveProficiencies[ab] = true;
    }
  }

  const skillProficiencies = Object.fromEntries(
    DND5E_SKILLS.map((s) => {
      const f = byKey(s.key);
      const val = typeof f?.value === 'number' ? f.value : 0;
      const prof: Dnd5eSkillProficiency = val > 0 ? 'proficient' : 'none';
      return [s.key, prof];
    }),
  ) as Record<Dnd5eSkillKey, Dnd5eSkillProficiency>;

  const spellField = byKey('spell_dc') ?? byKey('spell_atk');
  const spellFormula = String(spellField?.formula ?? '').toLowerCase();
  const spellAbility: Dnd5eSpellcastingAbilityKey = spellFormula.includes('mod_wis')
    ? 'wis'
    : spellFormula.includes('mod_cha')
      ? 'cha'
      : 'int';
  const slots = createDefaultDnd5eSlots().map((def) => {
    const sf = allFields.find((f) => f.kind === 'resource' && new RegExp(`^slots_${def.level}(?:st|nd|rd|th)?$`, 'i').test(f.key));
    if (!sf) return def;
    const max = Math.max(0, Math.min(20, Math.trunc(sf.max ?? 0)));
    const avail = Math.max(0, Math.min(max, Math.trunc(typeof sf.value === 'number' ? sf.value : max)));
    return { level: def.level, max, used: Math.max(0, max - avail) };
  });

  const baseNormalized = normalizeDnd5eState(sheet.dnd5eState, {
    level,
    inspiration: Boolean(inspField?.value),
    tempHp: 0,
    hitDice: { die: hdDie, current: hdCur, max: hdMax },
    deathSaves: { successes: 0, failures: 0 },
    saveProficiencies,
    skillProficiencies,
    spellcasting: { ability: spellAbility, slots },
  });
  const normalized: Dnd5eState = {
    ...baseNormalized,
    progression: normalizeDnd5eProgression(sheet.dnd5eState?.progression),
  };

  if (sheet.dnd5eState && JSON.stringify(sheet.dnd5eState) === JSON.stringify(normalized)) {
    return sheet;
  }
  return { ...sheet, dnd5eState: normalized };
}

export function migrateLegacyCyberpunkSheet(sheet: CharacterSheetState): CharacterSheetState {
  if (detectSystemId(sheet) !== 'cyberpunk') return sheet;
  const empField = sheet.cards
    .flatMap((c) => c.fields)
    .find((f) => {
      const k = f.key.trim().toLowerCase();
      return k === 'emp' || k === 'empatia' || k === 'empathy';
    });
  const rawEmp = typeof empField?.value === 'number' && Number.isFinite(empField.value) ? Math.trunc(empField.value) : 6;
  const baseEmp = Math.min(10, Math.max(1, rawEmp));
  const normalized = normalizeCyberpunkState(sheet.cyberpunkState, {
    humanity: { current: baseEmp * 10, max: baseEmp * 10, baseEmp },
  });
  if (sheet.cyberpunkState && JSON.stringify(sheet.cyberpunkState) === JSON.stringify(normalized)) {
    return sheet;
  }
  return { ...sheet, cyberpunkState: normalized };
}

export function migrateLegacyWodSheet(
  sheet: CharacterSheetState,
  options?: {
    deviceId?: string;
    nowIso?: string;
    storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  },
): CharacterSheetState {
  const withMeta = migrateLegacySheetMetadata(sheet, options);
  const sysId = detectSystemId(withMeta);
  if (sysId === 'dnd5e') return migrateLegacyDnd5eSheet(withMeta);
  if (sysId === 'cyberpunk') return migrateLegacyCyberpunkSheet(withMeta);
  if (sysId !== 'wod') return withMeta;
  const isV5 = resolveRulePreset(withMeta) === 'vampire-v5';
  const expectedAttrs = isV5 ? WOD_V5_ATTRIBUTE_SPECS : WOD_V20_ATTRIBUTE_SPECS;
  const attrGroupByKey = new Map(expectedAttrs.map((spec) => [spec.key, spec.attributeGroup]));
  const expectedIdentity = isV5 ? WOD_V5_IDENTITY_SPECS : WOD_V20_IDENTITY_SPECS;
  let changed = false;

  const cards = withMeta.cards.map((card) => {
    let cardChanged = false;
    let nextTitle = card.title;

    if (card.id === 'card_combate' && card.title === 'HEALTH · WILLPOWER · BLOOD') {
      nextTitle = 'HEALTH · WILLPOWER · HUNGER';
      cardChanged = true;
    }

    let fields = card.fields.map((field) => {
      const fk = (field.key ?? '').trim().toLowerCase();
      if (card.id === 'card_combate' && (field.id === 'f_blood_pool' || fk === 'blood_pool')) {
        cardChanged = true;
        return {
          id: 'f_hunger',
          key: 'hunger',
          label: 'HUNGER',
          kind: 'resource' as const,
          value: 1,
          max: 5,
        };
      }
      if (card.id === 'card_combate' && field.id === 'f_health' && !field.damageTrack) {
        cardChanged = true;
        const max = Math.max(1, field.max ?? 7);
        const currVal = typeof field.value === 'number' ? Math.max(0, Math.min(max, field.value)) : max;
        return {
          ...field,
          max,
          value: currVal,
          damageTrack: true,
          superficialDamage: field.superficialDamage ?? 0,
          aggravatedDamage: field.aggravatedDamage ?? Math.max(0, max - currVal),
          ...(isV5 && !field.maxFormula ? { maxFormula: 'stamina + 3' } : {}),
        };
      }
      if (
        card.id === 'card_combate' &&
        isV5 &&
        field.kind === 'resource' &&
        (field.id === 'f_health' || fk === 'health') &&
        !field.maxFormula
      ) {
        cardChanged = true;
        return {
          ...field,
          maxFormula: 'stamina + 3',
        };
      }
      if (
        card.id === 'card_combate' &&
        isV5 &&
        field.kind === 'resource' &&
        (field.id === 'f_willpower' || fk === 'willpower') &&
        (!field.maxFormula ||
          field.superficialDamage === undefined ||
          field.aggravatedDamage === undefined)
      ) {
        cardChanged = true;
        const wpMax = Math.max(1, Math.round(field.max ?? 5));
        const wpAgg = Math.max(0, Math.min(wpMax, Math.round(field.aggravatedDamage ?? 0)));
        const wpVal =
          typeof field.value === 'number' && Number.isFinite(field.value)
            ? Math.max(0, Math.min(wpMax, Math.round(field.value)))
            : wpMax - wpAgg;
        const wpSup =
          typeof field.superficialDamage === 'number'
            ? Math.max(0, Math.min(wpMax - wpAgg, Math.round(field.superficialDamage)))
            : Math.max(0, Math.min(wpMax - wpAgg, wpMax - wpAgg - wpVal));
        return {
          ...field,
          maxFormula: field.maxFormula || 'composure + resolve',
          superficialDamage: wpSup,
          aggravatedDamage: wpAgg,
        };
      }
      if (
        card.id === 'card_combate' &&
        isV5 &&
        field.kind === 'resource' &&
        (field.id === 'f_humanity' || fk === 'humanity')
      ) {
        const humVal =
          typeof field.value === 'number' && Number.isFinite(field.value)
            ? Math.max(0, Math.min(10, Math.round(field.value)))
            : 7;
        const rawStains = field.stains ?? withMeta.stains;
        const clampedStains =
          typeof rawStains === 'number' && Number.isFinite(rawStains)
            ? Math.max(0, Math.min(10 - humVal, Math.round(rawStains)))
            : 0;
        if (field.stains !== clampedStains || field.stains === undefined) {
          cardChanged = true;
          return {
            ...field,
            stains: clampedStains,
          };
        }
      }
      if (
        card.id === 'card_atributos' &&
        field.attributeGroup === undefined &&
        attrGroupByKey.has(fk)
      ) {
        cardChanged = true;
        return {
          ...field,
          attributeGroup: attrGroupByKey.get(fk),
        };
      }
      if (
        (field.id === 'f_wp_boost' || fk === 'wp_boost') &&
        field.label !== 'WILLPOWER (+1 AUTO SUCCESS)'
      ) {
        cardChanged = true;
        return {
          ...field,
          label: 'WILLPOWER (+1 AUTO SUCCESS)',
          hint: 'SPENT ON NEXT ROLL',
        };
      }
      if (
        field.id === 'f_soak' &&
        (field.rollExpr === 'pool(stamina, 6)' || !field.isSoak)
      ) {
        cardChanged = true;
        return {
          ...field,
          rollExpr: 'pool(stamina + fortitude_armor, 6)',
          rollDifficulty: field.rollDifficulty ?? 6,
          rollSpecialty: field.rollSpecialty ?? false,
          rollMod: field.rollMod ?? 0,
          isSoak: true,
        };
      }
      if (field.kind === 'roll' && field.rollExpr && /\+\s*wp_boost\b/i.test(field.rollExpr)) {
        cardChanged = true;
        return {
          ...field,
          rollExpr: field.rollExpr.replace(/\s*\+\s*wp_boost\b/gi, ''),
        };
      }
      return field;
    });

    if (card.id === 'card_atributos') {
      const existingIds = new Set(fields.map((f) => f.id));
      const existingKeys = new Set(fields.map((f) => (f.key ?? '').trim().toLowerCase()));
      const missingAttrs: SheetField[] = expectedAttrs
        .filter((spec) => !existingIds.has(spec.id) && !existingKeys.has(spec.key))
        .map((spec) => ({
          id: spec.id,
          key: spec.key,
          label: spec.label,
          kind: 'number' as const,
          attributeGroup: spec.attributeGroup,
          value: 1,
        }));
      if (missingAttrs.length > 0) {
        cardChanged = true;
        const firstCalcIdx = fields.findIndex((f) => f.kind === 'calculated');
        if (firstCalcIdx !== -1) {
          fields = [
            ...fields.slice(0, firstCalcIdx),
            ...missingAttrs,
            ...fields.slice(firstCalcIdx),
          ];
        } else {
          fields = [...fields, ...missingAttrs];
        }
      }
    }

    if (card.id === 'card_identidade') {
      const existingIds = new Set(fields.map((f) => f.id));
      const existingKeys = new Set(fields.map((f) => (f.key ?? '').trim().toLowerCase()));
      const missingIdentity: SheetField[] = expectedIdentity
        .filter((spec) => !existingIds.has(spec.id) && !existingKeys.has(spec.key))
        .map((spec) => ({
          id: spec.id,
          key: spec.key,
          label: spec.label,
          kind: 'text' as const,
          value: '',
        }));
      if (missingIdentity.length > 0) {
        cardChanged = true;
        fields = [...fields, ...missingIdentity];
      }
    }

    if (
      card.id === 'card_combate' &&
      !fields.some((f) => f.id === 'f_fortitude_armor' || f.key === 'fortitude_armor')
    ) {
      cardChanged = true;
      const armorField: SheetField = {
        id: 'f_fortitude_armor',
        key: 'fortitude_armor',
        label: 'FORTITUDE / ARMOR',
        kind: 'number',
        value: 0,
      };
      const wpIdx = fields.findIndex((f) => f.id === 'f_wp_boost');
      if (wpIdx !== -1) {
        fields = [...fields.slice(0, wpIdx), armorField, ...fields.slice(wpIdx)];
      } else {
        fields = [...fields, armorField];
      }
    }

    if (cardChanged) {
      changed = true;
      return { ...card, title: nextTitle, fields };
    }
    return card;
  });

  let nextCards = changed ? cards : withMeta.cards;
  let nextSheet: CharacterSheetState = changed ? { ...withMeta, cards: nextCards } : { ...withMeta };

  if (resolveRulePreset(nextSheet) !== 'custom' && !nextCards.some((c) => c.id === 'card_wod_dossier')) {
    const dossierCard = createWodDossierCard(isV5);
    const notesIdx = nextCards.findIndex((c) => c.id === 'card_notas');
    nextCards =
      notesIdx >= 0
        ? [...nextCards.slice(0, notesIdx), dossierCard, ...nextCards.slice(notesIdx)]
        : [...nextCards, dossierCard];
    nextSheet = { ...nextSheet, cards: nextCards };
  }

  if (nextSheet.meritsFlaws === undefined) {
    nextSheet = { ...nextSheet, meritsFlaws: [] };
  }
  if (nextSheet.havens === undefined) {
    nextSheet = { ...nextSheet, havens: [] };
  }
  if (isV5 && nextSheet.touchstones === undefined) {
    nextSheet = { ...nextSheet, touchstones: [] };
  }
  if (nextSheet.relationshipMap !== undefined) {
    const rawMap = nextSheet.relationshipMap;
    if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) {
      const { relationshipMap: _drop, ...rest } = nextSheet;
      nextSheet = rest;
    } else {
      const rawNodes = Array.isArray(rawMap.nodes)
        ? rawMap.nodes
            .filter(
              (n): n is RelationshipNode =>
                Boolean(n) &&
                typeof n === 'object' &&
                !Array.isArray(n) &&
                typeof n.id === 'string' &&
                typeof n.label === 'string',
            )
            .slice(0, RELATIONSHIP_MAX_NODES)
        : [];
      const rawEdges = Array.isArray(rawMap.edges)
        ? rawMap.edges
            .filter(
              (e): e is RelationshipEdge =>
                Boolean(e) &&
                typeof e === 'object' &&
                !Array.isArray(e) &&
                typeof e.sourceId === 'string' &&
                typeof e.targetId === 'string',
            )
            .slice(0, RELATIONSHIP_MAX_EDGES)
        : [];
      nextSheet = {
        ...nextSheet,
        relationshipMap: pruneOrphanEdges({
          nodes: rawNodes.map((n) => ({ ...n, ...clampNodeCoords(n.x, n.y) })),
          edges: rawEdges,
        }),
      };
    }
  }

  return syncWillpowerToggleWithResource(nextSheet);
}

export const MAX_POOL_MACROS = 20;

function sanitizePoolMacro(macro: WodPoolMacro): WodPoolMacro | null {
  const id = typeof macro.id === 'string' ? macro.id.trim().slice(0, 64) : '';
  const label = typeof macro.label === 'string' ? macro.label.trim().slice(0, 60) : '';
  const primaryTraitId =
    typeof macro.primaryTraitId === 'string' ? macro.primaryTraitId.trim().slice(0, 64) : '';
  if (!id || !label || !primaryTraitId) return null;
  const secondaryTraitId =
    typeof macro.secondaryTraitId === 'string' && macro.secondaryTraitId.trim().length > 0
      ? macro.secondaryTraitId.trim().slice(0, 64)
      : undefined;
  const modifier =
    typeof macro.modifier === 'number' && Number.isFinite(macro.modifier)
      ? Math.max(-20, Math.min(20, Math.round(macro.modifier)))
      : undefined;
  const difficulty =
    typeof macro.difficulty === 'number' && Number.isFinite(macro.difficulty)
      ? Math.max(1, Math.min(10, Math.round(macro.difficulty)))
      : undefined;
  return {
    id,
    label,
    primaryTraitId,
    ...(secondaryTraitId !== undefined ? { secondaryTraitId } : {}),
    ...(modifier !== undefined ? { modifier } : {}),
    ...(difficulty !== undefined ? { difficulty } : {}),
    ...(typeof macro.specialty === 'boolean' ? { specialty: macro.specialty } : {}),
  };
}

export function addPoolMacro(sheet: CharacterSheetState, macro: WodPoolMacro): CharacterSheetState {
  const existing = Array.isArray(sheet.poolMacros) ? sheet.poolMacros : [];
  if (existing.length >= MAX_POOL_MACROS) return sheet;
  const sanitized = sanitizePoolMacro(macro);
  if (!sanitized || existing.some((m) => m.id === sanitized.id)) return sheet;
  return touchSheetMetadata({
    ...sheet,
    poolMacros: [...existing, sanitized],
  });
}

export function updatePoolMacro(
  sheet: CharacterSheetState,
  id: string,
  patch: Partial<Omit<WodPoolMacro, 'id'>>,
): CharacterSheetState {
  const existing = Array.isArray(sheet.poolMacros) ? sheet.poolMacros : [];
  const idx = existing.findIndex((m) => m.id === id);
  if (idx === -1) return sheet;
  const sanitized = sanitizePoolMacro({ ...existing[idx], ...patch, id: existing[idx].id });
  if (!sanitized) return sheet;
  return touchSheetMetadata({
    ...sheet,
    poolMacros: existing.map((m, i) => (i === idx ? sanitized : m)),
  });
}

export function removePoolMacro(sheet: CharacterSheetState, id: string): CharacterSheetState {
  const existing = Array.isArray(sheet.poolMacros) ? sheet.poolMacros : [];
  if (!existing.some((m) => m.id === id)) return sheet;
  return touchSheetMetadata({
    ...sheet,
    poolMacros: existing.filter((m) => m.id !== id),
  });
}

export function migrateWorkspaceSheets(
  workspace: WorkspaceState,
  options?: {
    deviceId?: string;
    nowIso?: string;
    storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  },
): WorkspaceState {
  const migratedSheets: Partial<Record<SystemId, CharacterSheetState>> = {};
  for (const [key, sheetVal] of Object.entries(workspace.sheetsBySystem)) {
    if (!sheetVal) continue;
    const sysId = key as SystemId;
    const migrated = migrateLegacyWodSheet({ ...sheetVal, systemId: sysId }, options);
    migratedSheets[sysId] = { ...migrated, systemId: sysId };
  }
  return {
    activeSystemId: workspace.activeSystemId,
    sheetsBySystem: migratedSheets,
  };
}
