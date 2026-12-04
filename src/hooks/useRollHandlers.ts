import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isDiceAudioMuted, playDiceClatter, setDiceAudioMuted } from '../core/diceAudio';
import {
  type DiceRollResult,
  evaluateFormula,
  executeDisciplineRouseCheck,
  executeRemorseCheck,
  executeRouseCheck,
  type FrenzyKind,
  getV5BloodPotencyStats,
  isWodPoolExpression,
  rerollV5PoolDice,
  resolveFrenzyRoll,
  rollDiceExpression,
  type V20FrenzyVirtue,
  type WodPoolOptions,
} from '../core/formula';
import type { AppLanguage, AppTranslations } from '../core/i18n';
import { localizeFieldRollLabel } from '../core/presetI18n';
import {
  adjustResourceValue,
  adjustSheetBloodPool,
  adjustV5HealthDamage,
  adjustV5WillpowerDamage,
  applyRemorseOutcomeToSheet,
  applyRouseCheckHunger,
  consumeWillpowerForRoll,
  getSheetBloodPool,
  getSheetHumanityStains,
  getV5HealthBreakdown,
  type CharacterSheetState,
  type RollLogEntry,
  type RulePreset,
  type SheetEvaluation,
  type SheetField,
  type SystemId,
} from '../core/sheetModel';
import { isOfficialVampireSheet } from '../core/wodSkillsCatalog';
import type { WodComposedRollRequest } from '../utils/wodPoolComposer';

function nowTimeString(): string {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export interface WillpowerDamageSnapshot {
  value: number;
  superficial?: number;
  aggravated?: number;
}

export interface UseRollHandlersParams {
  sheet: CharacterSheetState;
  setSheet: (updater: CharacterSheetState | ((prev: CharacterSheetState) => CharacterSheetState)) => void;
  evaluation: SheetEvaluation;
  activeSystemId: SystemId;
  rulePreset: RulePreset;
  supportsD20Advantage: boolean;
  supportsPoolComposer: boolean;
  language: AppLanguage;
  t: AppTranslations;
  effectiveWoundPenalty: number;
  bloodPotency: number;
  bloodSurgeBonus: number;
  currentWillpower: number;
  v5WillpowerState: { available: number; isFullyAggravated: boolean };
  canV5WillpowerReroll: boolean;
  triggerFlash: (msg: string) => void;
  clearFlash: () => void;
  onOpenMobileSidebar: () => void;
  onRollPublished?: (entry: RollLogEntry) => void;
  rng?: () => number;
}

export interface CreateRollHandlersParams extends UseRollHandlersParams {
  latestEligibleV5Roll: RollLogEntry | null;
  showMobileToastWithTimeout: (entry: RollLogEntry) => void;
  dismissMobileRollToast: () => void;
  rerollArmedLogId: string | null;
  setRerollArmedLogId: (logId: string | null) => void;
  rerollPreDamageRef: { current: WillpowerDamageSnapshot | null };
}

export function isEligibleV5WillpowerReroll(entry: RollLogEntry): boolean {
  return Boolean(
    entry.isPoolRoll &&
      entry.rulePreset === 'vampire-v5' &&
      !entry.isRouseCheck &&
      !entry.isRemorseCheck &&
      !entry.isFrenzyRoll &&
      !entry.isWillpowerReroll &&
      (entry.rolls?.length ?? 0) > (entry.hungerDice ?? 0),
  );
}

function buildRollLogEntry(
  entryLabel: string,
  res: DiceRollResult,
  idPrefix = 'log',
): RollLogEntry {
  return {
    id: `${idPrefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: nowTimeString(),
    label: entryLabel,
    total: res.total,
    formula: res.resolvedExpression,
    breakdown: res.breakdown,
    rolls: res.rolls,
    difficulty: res.difficulty,
    specialty: res.specialty,
    willpowerUsed: res.willpowerUsed,
    isSoak: res.isSoak,
    soakDamageType: res.soakDamageType,
    onesCount: res.onesCount,
    canceledOnes: res.canceledOnes,
    doubledTensCount: res.doubledTensCount,
    outcome: res.outcome,
    status: res.status,
    margin: res.margin,
    isCritical: res.isCritical,
    isFumble: res.isFumble,
    isPoolRoll: res.isPoolRoll,
    rulePreset: res.rulePreset,
    woundPenalty: res.woundPenalty,
    hungerDice: res.hungerDice,
    hungerRolls: res.hungerRolls,
    messyCritical: res.messyCritical,
    bestialFailure: res.bestialFailure,
    critPairsCount: res.critPairsCount,
    isBloodSurge: res.isBloodSurge,
    isRouseCheck: res.isRouseCheck,
    isRemorseCheck: res.isRemorseCheck,
    isFrenzyRoll: res.isFrenzyRoll,
    frenzyKind: res.frenzyKind,
    humanityLost: res.humanityLost,
  };
}

/**
 * Pure controller factory for generic & WoD roll execution, Rouse/Remorse/Frenzy checks,
 * blood spending, and V5 Willpower reroll state transitions.
 */
export function createRollHandlers(params: CreateRollHandlersParams) {
  const {
    sheet,
    setSheet,
    evaluation,
    activeSystemId,
    rulePreset,
    supportsD20Advantage,
    supportsPoolComposer,
    language,
    t,
    effectiveWoundPenalty,
    bloodPotency,
    bloodSurgeBonus,
    currentWillpower,
    v5WillpowerState,
    canV5WillpowerReroll,
    triggerFlash,
    clearFlash,
    onOpenMobileSidebar,
    onRollPublished,
    rng = Math.random,
    latestEligibleV5Roll,
    showMobileToastWithTimeout,
    dismissMobileRollToast,
    rerollArmedLogId,
    setRerollArmedLogId,
    rerollPreDamageRef,
  } = params;

  const resetWillpowerReroll = () => {
    setRerollArmedLogId(null);
    rerollPreDamageRef.current = null;
  };

  const appendRollLog = (
    label: string,
    expression: string,
    poolOptions?: WodPoolOptions,
  ) => {
    const isPool = isWodPoolExpression(expression);
    const effectiveRulePreset = poolOptions?.rulePreset ?? rulePreset;
    const isSoak = Boolean(poolOptions?.isSoak);
    const isV5 = effectiveRulePreset === 'vampire-v5';

    const allFields = sheet.cards.flatMap((c) => c.fields);
    const willpowerField = allFields.find((f) => f.id === 'f_willpower' || f.key === 'willpower');
    const wpBoostField = allFields.find((f) => f.id === 'f_wp_boost' || f.key === 'wp_boost');
    const sheetWillpower =
      typeof willpowerField?.value === 'number'
        ? willpowerField.value
        : evaluation.variables.willpower ?? 0;
    const wpBlocked = isV5 || (isSoak && poolOptions?.soakDamageType === 'aggravated');
    const wpAutoSuccess =
      isPool && !wpBlocked && Boolean(wpBoostField?.value) && sheetWillpower > 0;

    const result = rollDiceExpression(
      expression,
      evaluation.variables,
      rng,
      isPool
        ? {
            ...poolOptions,
            rulePreset: effectiveRulePreset,
            woundPenalty: poolOptions?.woundPenalty ?? effectiveWoundPenalty,
            hungerDice: evaluation.variables.hunger ?? 0,
            bloodSurge: isV5 && !isSoak && Boolean(sheet.bloodSurge),
            bloodSurgeDice: bloodSurgeBonus,
            willpowerAutoSuccess: wpAutoSuccess,
          }
        : undefined,
    );
    if (!result.ok) {
      triggerFlash(t.t('app.rollError', { error: result.error ?? '' }));
      return;
    }

    const entry = buildRollLogEntry(label, result);
    playDiceClatter({
      diceCount: result.rolls.length || 1,
      isCritical: result.isCritical,
      isFumble: Boolean(result.isFumble || result.bestialFailure),
    });
    showMobileToastWithTimeout(entry);
    setSheet((prev) => {
      const updatedSheet = wpAutoSuccess ? consumeWillpowerForRoll(prev) : prev;
      const clearedSurgeSheet =
        result.isBloodSurge && updatedSheet.bloodSurge
          ? { ...updatedSheet, bloodSurge: false }
          : updatedSheet;
      return {
        ...clearedSurgeSheet,
        rollLogs: [entry, ...clearedSurgeSheet.rollLogs].slice(0, 30),
      };
    });
    onRollPublished?.(entry);
  };

  const handleFieldRoll = (
    field: SheetField,
    onDnd5eD20Roll?: (label: string, modifier: number) => void,
  ) => {
    const expr = field.rollExpr ?? '2d6';
    const isPool = isWodPoolExpression(expr);
    if (supportsD20Advantage && !isPool && onDnd5eD20Roll) {
      const d20Match = expr.match(/^\s*1d20(?:\s*([+-].*))?$/i);
      if (d20Match) {
        const modExpr = (d20Match[1] ?? '').trim().replace(/^\+/, '');
        const modEval = modExpr ? evaluateFormula(modExpr, evaluation.variables) : { ok: true, value: 0 };
        if (modEval.ok) {
          onDnd5eD20Roll(localizeFieldRollLabel(field, language), Math.trunc(modEval.value));
          return;
        }
      }
    }
    const isSoak = Boolean(field.isSoak || field.id === 'f_soak' || field.key === 'soak_roll');
    const effectiveFieldDiff =
      rulePreset === 'vampire-v5' && !isSoak
        ? (field.rollDifficultyV5 ?? field.rollDifficulty ?? 2)
        : field.rollDifficulty;
    appendRollLog(
      localizeFieldRollLabel(field, language),
      expr,
      isPool
        ? {
            difficulty: effectiveFieldDiff,
            specialty: field.rollSpecialty,
            modifier: field.rollMod,
            isSoak,
            soakDamageType: field.soakDamageType ?? 'lethal',
            rulePreset,
            woundPenalty: effectiveWoundPenalty,
          }
        : undefined,
    );
  };

  const handleComposedPoolRoll = (request: WodComposedRollRequest) => {
    if (!supportsPoolComposer || !isOfficialVampireSheet(activeSystemId, rulePreset)) return;
    const isV5 = request.rulePreset === 'vampire-v5';
    const surgeActive = isV5 && Boolean(request.bloodSurge);
    const wpAutoSuccess = !isV5 && Boolean(request.useWillpower) && currentWillpower > 0;
    const currentHunger = Math.max(0, Math.min(5, Math.round(evaluation.variables.hunger ?? 0)));
    const expression = `pool(${Math.max(0, Math.round(request.basePool))}, ${request.difficulty})`;

    const result = rollDiceExpression(expression, evaluation.variables, rng, {
      rulePreset: request.rulePreset,
      difficulty: request.difficulty,
      modifier: request.modifier,
      specialty: !isV5 && request.specialty,
      woundPenalty: request.ignoreWoundPenalty ? 0 : request.woundPenalty,
      isWoundExempt: request.ignoreWoundPenalty,
      hungerDice: isV5 ? currentHunger : 0,
      bloodSurge: surgeActive,
      bloodSurgeDice: request.bloodSurgeBonus,
      willpowerAutoSuccess: wpAutoSuccess,
    });
    if (!result.ok) {
      triggerFlash(t.t('app.rollError', { error: result.error ?? '' }));
      return;
    }

    const poolEntry = buildRollLogEntry(request.label, result);
    const rouseResult = surgeActive ? executeRouseCheck(rng) : null;
    const rouseHungerDelta = rouseResult?.hungerDelta ?? 0;
    const rouseEntry = rouseResult
      ? buildRollLogEntry(
          `${t.t('cards.powers.rouseLogPrefix')} · ${t.t('sidebar.roll.surgeChip')}`,
          rouseResult,
          'log_rouse',
        )
      : null;

    playDiceClatter({
      diceCount: result.rolls.length || 1,
      isCritical: result.isCritical,
      isFumble: Boolean(result.isFumble || result.bestialFailure),
    });
    showMobileToastWithTimeout(poolEntry);

    setSheet((prev) => {
      let nextSheet = prev;
      if (wpAutoSuccess) {
        const wpField = nextSheet.cards
          .flatMap((c) => c.fields)
          .find((f) => f.id === 'f_willpower' || f.key === 'willpower');
        if (wpField && typeof wpField.value === 'number' && wpField.value > 0) {
          nextSheet = adjustResourceValue(nextSheet, wpField.id, -1);
        }
        nextSheet = {
          ...nextSheet,
          cards: nextSheet.cards.map((card) => ({
            ...card,
            fields: card.fields.map((f) =>
              (f.id === 'f_wp_boost' || f.key === 'wp_boost') && f.kind === 'boolean'
                ? { ...f, value: false }
                : f,
            ),
          })),
        };
      }

      if (surgeActive) {
        if (rouseHungerDelta > 0) {
          nextSheet = applyRouseCheckHunger(nextSheet, rouseHungerDelta);
        }
        if (nextSheet.bloodSurge) {
          nextSheet = { ...nextSheet, bloodSurge: false };
        }
      }

      const appendedEntries = rouseEntry ? [poolEntry, rouseEntry] : [poolEntry];
      return {
        ...nextSheet,
        rollLogs: [...appendedEntries, ...nextSheet.rollLogs].slice(0, 30),
      };
    });
    onRollPublished?.(poolEntry);
    if (rouseEntry) onRollPublished?.(rouseEntry);
  };

  const handleRouseCheck = (options?: {
    label?: string;
    count?: number;
    powerLevel?: number;
  }) => {
    const count =
      typeof options?.count === 'number' && Number.isFinite(options.count)
        ? Math.max(1, Math.min(5, Math.round(options.count)))
        : 1;
    const powerLevel =
      typeof options?.powerLevel === 'number' && Number.isFinite(options.powerLevel)
        ? Math.round(options.powerLevel)
        : undefined;
    const checks = Array.from({ length: count }, () =>
      executeDisciplineRouseCheck(bloodPotency, powerLevel, rng),
    );
    const rolls: number[] = [];
    const rerolledIndices: number[] = [];
    for (const res of checks) {
      rolls.push(res.dice[0]);
      if (res.rerolledByBloodPotency && res.dice.length > 1) {
        rolls.push(res.dice[1]);
        rerolledIndices.push(rolls.length - 1);
      }
    }
    const anyRerolledByBp = rerolledIndices.length > 0;
    const passedCount = checks.filter((res) => res.passed).length;
    const totalHungerDelta = checks.reduce((sum, res) => sum + res.hungerDelta, 0);
    const cleanPowerLabel = options?.label?.trim();
    const entryLabel = cleanPowerLabel
      ? `${t.t('cards.powers.rouseLogPrefix')} · ${cleanPowerLabel}`.slice(0, 120)
      : t.t('cards.vital.rouseCheckBtn');
    const bpTag = anyRerolledByBp ? ` · ${t.t('sidebar.roll.rouseBpRerollBadge')}` : '';
    const formula =
      count === 1
        ? t.t('app.rouseFormulaSingle', { rolls: rolls.length, bpTag })
        : t.t('app.rouseFormulaMulti', { rolls: rolls.length, count, bpTag });
    const breakdown =
      count === 1
        ? `${rolls.length}d10[${rolls.join(', ')}] ≥6${bpTag} → ${
            checks[0].passed
              ? t.t('sidebar.roll.rousePass')
              : t.t('sidebar.roll.rouseFail')
          }`
        : `${rolls.length}d10[${rolls.join(', ')}] ≥6${bpTag} → ${passedCount}/${count} OK (${
            totalHungerDelta === 0
              ? t.t('sidebar.roll.rousePass')
              : `+${totalHungerDelta} ${t.t('poolComposer.hungerWord')}`
          })`;

    const entry: RollLogEntry = {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: nowTimeString(),
      label: entryLabel,
      total: passedCount,
      formula: formula.slice(0, 256),
      breakdown: breakdown.slice(0, 512),
      rolls,
      difficulty: 6,
      outcome: totalHungerDelta === 0 ? 'success' : 'failure',
      isPoolRoll: true,
      rulePreset: 'vampire-v5',
      isRouseCheck: true,
      ...(anyRerolledByBp ? { rerolledIndices } : {}),
    };
    playDiceClatter({ diceCount: rolls.length, isCritical: false, isFumble: false });
    showMobileToastWithTimeout(entry);
    setSheet((prev) => {
      const nextWithHunger = applyRouseCheckHunger(prev, totalHungerDelta);
      return {
        ...nextWithHunger,
        rollLogs: [entry, ...nextWithHunger.rollLogs].slice(0, 30),
      };
    });
    onRollPublished?.(entry);
  };

  const handleMendSuperficialWithRouse = (fieldId?: string) => {
    if (rulePreset !== 'vampire-v5') return;
    const allFields = sheet.cards.flatMap((c) => c.fields);
    const healthField =
      (fieldId ? allFields.find((f) => f.id === fieldId) : undefined) ??
      allFields.find((f) => f.id === 'f_health' || f.key === 'health');
    if (!healthField) return;
    const { superficial } = getV5HealthBreakdown(healthField);
    if (superficial <= 0) return;

    const mendAmount = getV5BloodPotencyStats(bloodPotency).mendSuperficialPerRouse;
    const healedAmount = Math.min(superficial, mendAmount);
    const rouseResult = executeRouseCheck(rng);
    const die = rouseResult.rolls[0] ?? 1;
    const hungerDelta = rouseResult.hungerDelta ?? 0;
    const passed = hungerDelta === 0;
    const breakdown = passed
      ? t.t('sidebar.roll.mendRousePassBreakdown', { die, healed: healedAmount })
      : t.t('sidebar.roll.mendRouseFailBreakdown', {
          die,
          hungerDelta,
          healed: healedAmount,
        });

    const entry: RollLogEntry = {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: nowTimeString(),
      label: t.t('sidebar.roll.mendRouseLogLabel'),
      total: passed ? 1 : 0,
      formula: rouseResult.resolvedExpression,
      breakdown,
      rolls: rouseResult.rolls,
      difficulty: 6,
      outcome: passed ? 'success' : 'failure',
      isPoolRoll: true,
      rulePreset: 'vampire-v5',
      isRouseCheck: true,
    };

    playDiceClatter({ diceCount: 1, isCritical: false, isFumble: false });
    showMobileToastWithTimeout(entry);

    setSheet((prev) => {
      const targetField =
        prev.cards.flatMap((c) => c.fields).find((f) => f.id === healthField.id) ?? healthField;
      const prevSup = getV5HealthBreakdown(targetField).superficial;
      const actualHealed = Math.min(prevSup, mendAmount);
      if (actualHealed <= 0) return prev;
      let nextSheet = adjustV5HealthDamage(prev, targetField.id, 'superficial', -actualHealed);
      if (hungerDelta > 0) {
        nextSheet = applyRouseCheckHunger(nextSheet, hungerDelta);
      }
      return {
        ...nextSheet,
        rollLogs: [entry, ...nextSheet.rollLogs].slice(0, 30),
      };
    });
    onRollPublished?.(entry);
  };

  const handleSpendPowerBlood = (cost: number, powerName: string) => {
    const spendAmount = Number.isFinite(cost) ? Math.max(1, Math.min(10, Math.round(cost))) : 1;
    const cleanPower = powerName.trim() || t.t('cards.powers.bloodLogPrefix');
    const { current } = getSheetBloodPool(sheet);
    if (current < spendAmount) {
      triggerFlash(
        t.t('cards.powers.insufficientBloodFlash', {
          power: cleanPower,
          current,
          cost: spendAmount,
        }),
      );
      return;
    }
    const after = Math.max(0, current - spendAmount);
    const formula = t.t('cards.powers.bloodLogFormula', {
      cost: spendAmount,
      before: current,
      after,
    });
    const breakdown = t.t('cards.powers.bloodLogBreakdown', {
      power: cleanPower,
      cost: spendAmount,
      before: current,
      after,
    });
    const entry: RollLogEntry = {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: nowTimeString(),
      label: `${t.t('cards.powers.bloodLogPrefix')} · ${cleanPower}`.slice(0, 120),
      total: -spendAmount,
      formula: formula.slice(0, 256),
      breakdown: breakdown.slice(0, 512),
      isPoolRoll: false,
      rulePreset: 'storyteller-v20',
    };
    showMobileToastWithTimeout(entry);
    triggerFlash(`${entry.label} (${formula})`);
    setSheet((prev) => {
      const currentPool = getSheetBloodPool(prev).current;
      if (currentPool < spendAmount) return prev;
      const nextWithBlood = adjustSheetBloodPool(prev, -spendAmount);
      return {
        ...nextWithBlood,
        rollLogs: [entry, ...nextWithBlood.rollLogs].slice(0, 30),
      };
    });
    onRollPublished?.(entry);
  };

  const handleArmWillpowerReroll = (logId: string) => {
    const target = sheet.rollLogs.find((l) => l.id === logId && isEligibleV5WillpowerReroll(l));
    if (!target || rerollArmedLogId === logId) return;
    if (!rerollArmedLogId) {
      if (!canV5WillpowerReroll) {
        triggerFlash(
          t.t(
            rulePreset === 'vampire-v5'
              ? 'sidebar.roll.wpAllAggravated'
              : 'sidebar.roll.noWillpowerLeft',
          ),
        );
        return;
      }
      const wpField = sheet.cards
        .flatMap((c) => c.fields)
        .find((f) => f.id === 'f_willpower' || f.key === 'willpower');
      rerollPreDamageRef.current = wpField
        ? {
            value: typeof wpField.value === 'number' ? wpField.value : v5WillpowerState.available,
            superficial: wpField.superficialDamage,
            aggravated: wpField.aggravatedDamage,
          }
        : null;
      setSheet((prev) => adjustV5WillpowerDamage(prev, 'superficial', 1));
    }
    setRerollArmedLogId(logId);
    dismissMobileRollToast();
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      onOpenMobileSidebar();
    }
    triggerFlash(t.t('sidebar.roll.rerollPrompt'));
  };

  const handleTriggerWillpowerSurge = () => {
    if (!latestEligibleV5Roll) return;
    handleArmWillpowerReroll(latestEligibleV5Roll.id);
  };

  const handleConfirmWillpowerReroll = (logId: string, indices: number[]) => {
    const target = sheet.rollLogs.find((l) => l.id === logId);
    if (!target || !target.rolls || target.rolls.length === 0 || indices.length === 0) {
      resetWillpowerReroll();
      return;
    }
    const rerolled = rerollV5PoolDice(
      target.rolls,
      target.hungerDice ?? 0,
      indices,
      rng,
      {
        difficulty: target.difficulty ?? 2,
        woundPenalty: target.woundPenalty,
        isBloodSurge: target.isBloodSurge,
      },
    );
    const updatedEntry: RollLogEntry = {
      ...target,
      total: rerolled.total,
      formula: rerolled.resolvedExpression,
      breakdown: rerolled.breakdown,
      rolls: rerolled.rolls,
      difficulty: rerolled.difficulty,
      onesCount: rerolled.onesCount,
      outcome: rerolled.outcome,
      status: rerolled.status,
      margin: rerolled.margin,
      isCritical: rerolled.isCritical,
      isFumble: rerolled.isFumble,
      hungerRolls: rerolled.hungerRolls,
      messyCritical: rerolled.messyCritical,
      bestialFailure: rerolled.bestialFailure,
      critPairsCount: rerolled.critPairsCount,
      willpowerUsed: true,
      isWillpowerReroll: true,
      rerolledIndices: rerolled.rerolledIndices,
    };
    playDiceClatter({
      diceCount: rerolled.rerolledIndices?.length || 1,
      isCritical: rerolled.isCritical,
      isFumble: Boolean(rerolled.isFumble || rerolled.bestialFailure),
    });
    showMobileToastWithTimeout(updatedEntry);
    setSheet((prev) => ({
      ...prev,
      rollLogs: prev.rollLogs.map((l) => (l.id === logId ? updatedEntry : l)),
    }));
    onRollPublished?.(updatedEntry);
    resetWillpowerReroll();
    triggerFlash(`${t.t('sidebar.roll.wpRerollChip')}: ${rerolled.total}`);
  };

  const handleCancelWillpowerReroll = () => {
    if (rerollArmedLogId) {
      const snapshot = rerollPreDamageRef.current;
      setSheet((prev) => {
        if (!snapshot) {
          return adjustV5WillpowerDamage(prev, 'superficial', -1);
        }
        return {
          ...prev,
          cards: prev.cards.map((card) => ({
            ...card,
            fields: card.fields.map((f) =>
              (f.id === 'f_willpower' || f.key === 'willpower') && f.kind === 'resource'
                ? {
                    ...f,
                    value: snapshot.value,
                    superficialDamage: snapshot.superficial,
                    aggravatedDamage: snapshot.aggravated,
                  }
                : f,
            ),
          })),
        };
      });
    }
    resetWillpowerReroll();
    clearFlash();
  };

  const handleTriggerRemorseCheck = () => {
    const { humanity, stains } = getSheetHumanityStains(sheet);
    if (stains <= 0) return;
    const res = executeRemorseCheck(humanity, stains, rng);
    const breakdown = res.passed
      ? t.t('sidebar.roll.remorsePassBreakdown', {
          pool: res.pool,
          dice: res.dice.join(', '),
          successes: res.successes,
          humanity: res.nextHumanity,
        })
      : t.t('sidebar.roll.remorseFailBreakdown', {
          pool: res.pool,
          dice: res.dice.join(', '),
          successes: res.successes,
          prev: res.previousHumanity,
          next: res.nextHumanity,
        });
    const entry: RollLogEntry = {
      id: `log_remorse_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: nowTimeString(),
      label: t.t('sidebar.roll.remorseLogLabel'),
      total: res.successes,
      formula: `${res.pool}d10 (${t.t('sidebar.roll.remorseBadge')})`,
      breakdown,
      rolls: res.dice,
      difficulty: 6,
      outcome: res.passed ? 'success' : 'failure',
      isPoolRoll: true,
      rulePreset: 'vampire-v5',
      hungerDice: 0,
      isRemorseCheck: true,
      humanityLost: !res.passed,
    };
    playDiceClatter({
      diceCount: res.dice.length || 1,
      isCritical: false,
      isFumble: !res.passed,
    });
    showMobileToastWithTimeout(entry);
    triggerFlash(
      `${entry.label}: ${res.passed ? t.t('sidebar.roll.remorsePass') : t.t('sidebar.roll.remorseFail')}`,
    );
    setSheet((prev) => {
      const updatedHum = applyRemorseOutcomeToSheet(prev, res.nextHumanity);
      return {
        ...updatedHum,
        rollLogs: [entry, ...updatedHum.rollLogs].slice(0, 30),
      };
    });
    onRollPublished?.(entry);
  };

  const handleTriggerFrenzyRoll = (options: {
    difficulty?: number;
    virtue?: V20FrenzyVirtue;
    kind?: FrenzyKind;
  }) => {
    const res = resolveFrenzyRoll(sheet, {
      ...options,
      rulePreset,
      rng,
    });
    const entryLabel =
      res.frenzyKind === 'rotschreck'
        ? t.t('sidebar.roll.rotschreckLogLabel')
        : t.t('sidebar.roll.frenzyLogLabel');
    const entry = buildRollLogEntry(entryLabel, res, 'log_frenzy');
    playDiceClatter({
      diceCount: res.rolls.length || 1,
      isCritical: res.isCritical,
      isFumble: Boolean(res.isFumble),
    });
    showMobileToastWithTimeout(entry);
    triggerFlash(
      `${entryLabel}: ${res.resisted ? t.t('sidebar.roll.frenzyResisted') : t.t('sidebar.roll.frenzyFailed')}`,
    );
    setSheet((prev) => ({
      ...prev,
      rollLogs: [entry, ...prev.rollLogs].slice(0, 30),
    }));
    onRollPublished?.(entry);
  };

  const handleClearRollLogs = () => {
    resetWillpowerReroll();
    setSheet((prev) => ({ ...prev, rollLogs: [] }));
  };

  return {
    resetWillpowerReroll,
    appendRollLog,
    handleFieldRoll,
    handleComposedPoolRoll,
    handleRouseCheck,
    handleMendSuperficialWithRouse,
    handleSpendPowerBlood,
    handleArmWillpowerReroll,
    handleTriggerWillpowerSurge,
    handleConfirmWillpowerReroll,
    handleCancelWillpowerReroll,
    handleTriggerRemorseCheck,
    handleTriggerFrenzyRoll,
    handleClearRollLogs,
  };
}

/**
 * React hook encapsulating generic and WoD roll execution, Willpower reroll state,
 * dice audio mute state, and the mobile roll toast lifecycle.
 */
export function useRollHandlers(params: UseRollHandlersParams) {
  const [isAudioMuted, setIsAudioMuted] = useState<boolean>(isDiceAudioMuted);
  const [mobileRollToast, setMobileRollToast] = useState<RollLogEntry | null>(null);
  const mobileRollToastTimerRef = useRef<number | null>(null);
  const [rerollArmedLogId, setRerollArmedLogId] = useState<string | null>(null);
  const rerollPreDamageRef = useRef<WillpowerDamageSnapshot | null>(null);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && mobileRollToastTimerRef.current !== null) {
        window.clearTimeout(mobileRollToastTimerRef.current);
      }
    };
  }, []);

  const lastSoakTotal = useMemo(
    () => params.sheet.rollLogs.find((l) => l.isSoak)?.total ?? null,
    [params.sheet.rollLogs],
  );

  const latestEligibleV5Roll = useMemo(
    () => params.sheet.rollLogs.find(isEligibleV5WillpowerReroll) ?? null,
    [params.sheet.rollLogs],
  );

  const dismissMobileRollToast = useCallback(() => {
    if (typeof window !== 'undefined' && mobileRollToastTimerRef.current !== null) {
      window.clearTimeout(mobileRollToastTimerRef.current);
      mobileRollToastTimerRef.current = null;
    }
    setMobileRollToast(null);
  }, []);

  const showMobileToastWithTimeout = useCallback((entry: RollLogEntry) => {
    setMobileRollToast(entry);
    if (typeof window === 'undefined') return;
    if (mobileRollToastTimerRef.current !== null) {
      window.clearTimeout(mobileRollToastTimerRef.current);
    }
    const timeoutMs =
      entry.rulePreset === 'vampire-v5' && entry.isPoolRoll && !entry.isRouseCheck ? 6500 : 4000;
    mobileRollToastTimerRef.current = window.setTimeout(() => {
      mobileRollToastTimerRef.current = null;
      setMobileRollToast((curr) => (curr?.id === entry.id ? null : curr));
    }, timeoutMs);
  }, []);

  const handleToggleAudioMute = useCallback(() => {
    setIsAudioMuted((prev) => {
      const next = !prev;
      setDiceAudioMuted(next);
      return next;
    });
  }, []);

  const handlers = createRollHandlers({
    ...params,
    latestEligibleV5Roll,
    showMobileToastWithTimeout,
    dismissMobileRollToast,
    rerollArmedLogId,
    setRerollArmedLogId,
    rerollPreDamageRef,
  });

  return {
    isAudioMuted,
    mobileRollToast,
    rerollArmedLogId,
    lastSoakTotal,
    latestEligibleV5Roll,
    dismissMobileRollToast,
    showMobileToastWithTimeout,
    handleToggleAudioMute,
    ...handlers,
  };
}
