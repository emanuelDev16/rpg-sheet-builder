import { describe, expect, it, vi } from 'vitest';
import { getTranslations } from '../core/i18n';
import {
  adjustSheetHumanityStains,
  adjustV5HealthDamage,
  createDefaultSheet,
  createPresetBySystemId,
  evaluateSheet,
  getSheetBloodPool,
  getSheetHumanityStains,
  getV5HealthBreakdown,
  getV5WillpowerState,
  setSheetRulePreset,
  validateSheetPayload,
  type CharacterSheetState,
  type RollLogEntry,
  type RulePreset,
  type SheetField,
  type SystemId,
} from '../core/sheetModel';
import {
  createRollHandlers,
  isEligibleV5WillpowerReroll,
  type WillpowerDamageSnapshot,
} from './useRollHandlers';

function makeRngSequence(values: number[], fallback = 0.5): () => number {
  let index = 0;
  return () => {
    if (index < values.length) {
      const val = values[index];
      index += 1;
      return val;
    }
    return fallback;
  };
}

function getHungerValue(sheet: CharacterSheetState): number {
  const field = sheet.cards
    .flatMap((c) => c.fields)
    .find((f) => f.id === 'f_hunger' || f.key === 'hunger');
  return typeof field?.value === 'number' ? field.value : 0;
}

function getWillpowerValue(sheet: CharacterSheetState): number {
  const field = sheet.cards
    .flatMap((c) => c.fields)
    .find((f) => f.id === 'f_willpower' || f.key === 'willpower');
  return typeof field?.value === 'number' ? field.value : 0;
}

function setupHarness(options: {
  sheet?: CharacterSheetState;
  activeSystemId?: SystemId;
  rulePreset?: RulePreset;
  supportsD20Advantage?: boolean;
  supportsPoolComposer?: boolean;
  bloodPotency?: number;
  bloodSurgeBonus?: number;
  rng?: () => number;
  rerollArmedLogId?: string | null;
}) {
  let currentSheet = options.sheet ?? createDefaultSheet();
  const activeSystemId = options.activeSystemId ?? 'wod';
  const rulePreset = options.rulePreset ?? currentSheet.rulePreset ?? 'vampire-v5';
  const t = getTranslations('en');
  const toasts: RollLogEntry[] = [];
  const flashes: string[] = [];
  let clearedFlashCount = 0;
  let dismissToastCount = 0;
  let openSidebarCount = 0;
  let rerollArmedLogId: string | null = options.rerollArmedLogId ?? null;
  const rerollPreDamageRef: { current: WillpowerDamageSnapshot | null } = { current: null };

  const build = () => {
    const evaluation = evaluateSheet(currentSheet);
    const v5WillpowerState = getV5WillpowerState(currentSheet);
    const currentWillpower =
      rulePreset === 'vampire-v5'
        ? v5WillpowerState.available
        : typeof evaluation.variables.willpower === 'number'
          ? evaluation.variables.willpower
          : 0;
    const latestEligibleV5Roll =
      currentSheet.rollLogs.find(isEligibleV5WillpowerReroll) ?? null;

    return createRollHandlers({
      sheet: currentSheet,
      setSheet: (updater) => {
        currentSheet = typeof updater === 'function' ? updater(currentSheet) : updater;
      },
      evaluation,
      activeSystemId,
      rulePreset,
      supportsD20Advantage: options.supportsD20Advantage ?? false,
      supportsPoolComposer: options.supportsPoolComposer ?? activeSystemId === 'wod',
      language: 'en',
      t,
      effectiveWoundPenalty: 0,
      bloodPotency: options.bloodPotency ?? 1,
      bloodSurgeBonus: options.bloodSurgeBonus ?? 2,
      currentWillpower,
      v5WillpowerState,
      canV5WillpowerReroll:
        rulePreset === 'vampire-v5' ? !v5WillpowerState.isFullyAggravated : currentWillpower > 0,
      triggerFlash: (msg) => {
        flashes.push(msg);
      },
      clearFlash: () => {
        clearedFlashCount += 1;
      },
      onOpenMobileSidebar: () => {
        openSidebarCount += 1;
      },
      rng: options.rng ?? (() => 0.5),
      latestEligibleV5Roll,
      showMobileToastWithTimeout: (entry) => {
        toasts.push(entry);
      },
      dismissMobileRollToast: () => {
        dismissToastCount += 1;
      },
      rerollArmedLogId,
      setRerollArmedLogId: (logId) => {
        rerollArmedLogId = logId;
      },
      rerollPreDamageRef,
    });
  };

  return {
    get sheet() {
      return currentSheet;
    },
    get toasts() {
      return toasts;
    },
    get flashes() {
      return flashes;
    },
    get clearedFlashCount() {
      return clearedFlashCount;
    },
    get dismissToastCount() {
      return dismissToastCount;
    },
    get openSidebarCount() {
      return openSidebarCount;
    },
    get rerollArmedLogId() {
      return rerollArmedLogId;
    },
    getHandlers: build,
  };
}

describe('useRollHandlers / createRollHandlers', () => {
  it('appends a schema-valid RollLogEntry for generic formula rolls and delegates 1d20 when enabled', () => {
    const harness = setupHarness({
      sheet: { ...createPresetBySystemId('dnd5e'), rollLogs: [] },
      activeSystemId: 'dnd5e',
      rulePreset: 'custom',
      supportsD20Advantage: true,
      supportsPoolComposer: false,
      rng: makeRngSequence([0.5, 0.5]), // d6 -> 4, 4 => 8 + 3 = 11
    });

    harness.getHandlers().appendRollLog('Fireball', '2d6+3');
    expect(harness.sheet.rollLogs).toHaveLength(1);
    expect(harness.sheet.rollLogs[0].total).toBe(11);
    expect(harness.sheet.rollLogs[0].rolls).toEqual([4, 4]);
    expect(harness.toasts).toHaveLength(1);
    expect(validateSheetPayload(harness.sheet)).toEqual({ valid: true, errors: [] });

    const d20Spy = vi.fn();
    const d20Field: SheetField = {
      id: 'f_atk',
      key: 'atk',
      label: 'Longsword',
      kind: 'roll',
      rollExpr: '1d20+4',
    };
    harness.getHandlers().handleFieldRoll(d20Field, d20Spy);
    expect(d20Spy).toHaveBeenCalledWith('Longsword', 4);
  });

  it('executes V5 Discipline Rouse checks with Blood Potency reroll and updates Hunger only on double fail', () => {
    // BP 3 rerolls level <= 2; rng [0.1, 0.2] => d10 [2, 3] => double fail (+1 Hunger)
    const doubleFailHarness = setupHarness({
      bloodPotency: 3,
      rng: makeRngSequence([0.1, 0.2]),
    });
    const initialHunger = getHungerValue(doubleFailHarness.sheet);

    doubleFailHarness.getHandlers().handleRouseCheck({ label: 'Awe', powerLevel: 2 });
    const failEntry = doubleFailHarness.sheet.rollLogs[0];
    expect(failEntry.isRouseCheck).toBe(true);
    expect(failEntry.rolls).toEqual([2, 3]);
    expect(failEntry.rerolledIndices).toEqual([1]);
    expect(failEntry.outcome).toBe('failure');
    expect(getHungerValue(doubleFailHarness.sheet)).toBe(initialHunger + 1);
    expect(validateSheetPayload(doubleFailHarness.sheet)).toEqual({ valid: true, errors: [] });

    // rng [0.1, 0.8] => d10 [2, 9] => reroll passes, Hunger stays unchanged
    const rerollPassHarness = setupHarness({
      bloodPotency: 3,
      rng: makeRngSequence([0.1, 0.8]),
    });
    const baseHunger = getHungerValue(rerollPassHarness.sheet);
    rerollPassHarness.getHandlers().handleRouseCheck({ label: 'Awe', powerLevel: 2 });
    const passEntry = rerollPassHarness.sheet.rollLogs[0];
    expect(passEntry.rolls).toEqual([2, 9]);
    expect(passEntry.rerolledIndices).toEqual([1]);
    expect(passEntry.outcome).toBe('success');
    expect(getHungerValue(rerollPassHarness.sheet)).toBe(baseHunger);

    // Above BP reroll cap (level 3 at BP 3) or generic Rouse: 1 die, no rerolledIndices
    const noRerollHarness = setupHarness({
      bloodPotency: 3,
      rng: makeRngSequence([0.1, 0.8]),
    });
    noRerollHarness.getHandlers().handleRouseCheck({ label: 'Dread Gaze', powerLevel: 3 });
    expect(noRerollHarness.sheet.rollLogs[0].rolls).toEqual([2]);
    expect(noRerollHarness.sheet.rollLogs[0].rerolledIndices).toBeUndefined();
  });

  it('deducts V20 bloodPool.current on handleSpendPowerBlood and guards insufficient blood', () => {
    const v20Sheet = setSheetRulePreset(createDefaultSheet(), 'storyteller-v20');
    const harness = setupHarness({
      sheet: v20Sheet,
      rulePreset: 'storyteller-v20',
    });
    const beforePool = getSheetBloodPool(harness.sheet).current;
    expect(beforePool).toBeGreaterThanOrEqual(2);

    harness.getHandlers().handleSpendPowerBlood(2, 'Potence');
    expect(getSheetBloodPool(harness.sheet).current).toBe(beforePool - 2);
    expect(harness.sheet.rollLogs[0].total).toBe(-2);
    expect(harness.sheet.rollLogs[0].isPoolRoll).toBe(false);
    expect(harness.sheet.rollLogs[0].rulePreset).toBe('storyteller-v20');
    expect(validateSheetPayload(harness.sheet)).toEqual({ valid: true, errors: [] });

    const remaining = getSheetBloodPool(harness.sheet).current;
    const logsCountBefore = harness.sheet.rollLogs.length;
    harness.getHandlers().handleSpendPowerBlood(remaining + 5, 'Blood Rage');
    expect(getSheetBloodPool(harness.sheet).current).toBe(remaining);
    expect(harness.sheet.rollLogs).toHaveLength(logsCountBefore);
    expect(harness.flashes.at(-1)).toBeTruthy();

    // Non-finite cost must safely clamp to 1 instead of bypassing with NaN
    harness.getHandlers().handleSpendPowerBlood(Number.NaN, 'Corrupted');
    expect(getSheetBloodPool(harness.sheet).current).toBe(remaining - 1);
    expect(harness.sheet.rollLogs[0].total).toBe(-1);
    expect(validateSheetPayload(harness.sheet)).toEqual({ valid: true, errors: [] });
  });

  it('runs V5 Composed Pool Roll with Blood Surge Rouse (no BP reroll) and clears bloodSurge', () => {
    const v5Sheet = { ...createDefaultSheet(), bloodSurge: true, rollLogs: [] };
    const startHunger = getHungerValue(v5Sheet);
    // Pool has 4 base + 2 surge = 6 dice (0.7 => 8 each), then Blood Surge Rouse die = 0.1 => 2 (fail)
    const harness = setupHarness({
      sheet: v5Sheet,
      rulePreset: 'vampire-v5',
      bloodPotency: 5,
      bloodSurgeBonus: 2,
      rng: makeRngSequence([0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.1, 0.9]),
    });

    harness.getHandlers().handleComposedPoolRoll({
      label: 'Brawl + Strength',
      basePool: 4,
      difficulty: 2,
      modifier: 0,
      specialty: false,
      rulePreset: 'vampire-v5',
      woundPenalty: 0,
      ignoreWoundPenalty: false,
      useWillpower: false,
      bloodSurge: true,
      bloodSurgeBonus: 2,
      formulaSummary: 'Brawl + Strength + Blood Surge (+2)',
    });

    expect(harness.sheet.rollLogs).toHaveLength(2);
    const [poolEntry, rouseEntry] = harness.sheet.rollLogs;
    expect(poolEntry.isBloodSurge).toBe(true);
    expect(rouseEntry.isRouseCheck).toBe(true);
    // Blood Surge Rouse must remain a single die (never BP Discipline reroll)
    expect(rouseEntry.rolls).toEqual([2]);
    expect(getHungerValue(harness.sheet)).toBe(startHunger + 1);
    expect(harness.sheet.bloodSurge).toBe(false);
    expect(validateSheetPayload(harness.sheet)).toEqual({ valid: true, errors: [] });
  });

  it('spends 1 Willpower and resets wp_boost on V20 Composed Pool Roll', () => {
    const baseV20 = setSheetRulePreset(createDefaultSheet(), 'storyteller-v20');
    const v20WithBoost: CharacterSheetState = {
      ...baseV20,
      cards: baseV20.cards.map((card) => ({
        ...card,
        fields: card.fields.map((f) =>
          f.id === 'f_wp_boost' || f.key === 'wp_boost' ? { ...f, value: true } : f,
        ),
      })),
    };
    const startWp = getWillpowerValue(v20WithBoost);
    const harness = setupHarness({
      sheet: v20WithBoost,
      rulePreset: 'storyteller-v20',
      rng: makeRngSequence([0.7, 0.7, 0.7]),
    });

    harness.getHandlers().handleComposedPoolRoll({
      label: 'Alertness',
      basePool: 3,
      difficulty: 6,
      modifier: 0,
      specialty: false,
      rulePreset: 'storyteller-v20',
      woundPenalty: 0,
      ignoreWoundPenalty: false,
      useWillpower: true,
      bloodSurge: false,
      bloodSurgeBonus: 0,
      formulaSummary: 'Alertness (diff 6) + WP',
    });

    expect(getWillpowerValue(harness.sheet)).toBe(startWp - 1);
    const wpBoost = harness.sheet.cards
      .flatMap((c) => c.fields)
      .find((f) => f.id === 'f_wp_boost' || f.key === 'wp_boost');
    expect(wpBoost?.value).toBe(false);
    expect(harness.sheet.rollLogs[0].willpowerUsed).toBe(true);
  });

  it('handles V5 Willpower reroll arm, cancel snapshot restore, and confirm reroll', () => {
    const base = createDefaultSheet();
    const baseSheet: CharacterSheetState = {
      ...base,
      cards: base.cards.map((card) => ({
        ...card,
        fields: card.fields.map((f) =>
          f.id === 'f_willpower' || f.key === 'willpower'
            ? { ...f, superficialDamage: 0, aggravatedDamage: 0 }
            : f,
        ),
      })),
    };
    const eligibleLog: RollLogEntry = {
      id: 'log_v5_pool_1',
      timestamp: '12:00',
      label: 'Stealth',
      total: 1,
      formula: 'pool(3, 2)',
      breakdown: '3d10[2, 3, 7]',
      rolls: [2, 3, 7],
      difficulty: 2,
      outcome: 'failure',
      isPoolRoll: true,
      rulePreset: 'vampire-v5',
      hungerDice: 1,
      hungerRolls: [2],
    };
    const harness = setupHarness({
      sheet: { ...baseSheet, rollLogs: [eligibleLog] },
      rulePreset: 'vampire-v5',
      rng: makeRngSequence([0.8]), // reroll index 1 (normal die 3) -> 9
    });
    const initialWp = getV5WillpowerState(harness.sheet).available;

    harness.getHandlers().handleArmWillpowerReroll('log_v5_pool_1');
    expect(harness.rerollArmedLogId).toBe('log_v5_pool_1');
    expect(harness.dismissToastCount).toBe(1);
    expect(getV5WillpowerState(harness.sheet).available).toBe(initialWp - 1);

    harness.getHandlers().handleCancelWillpowerReroll();
    expect(harness.rerollArmedLogId).toBeNull();
    expect(harness.clearedFlashCount).toBe(1);
    expect(getV5WillpowerState(harness.sheet).available).toBe(initialWp);

    harness.getHandlers().handleArmWillpowerReroll('log_v5_pool_1');
    harness.getHandlers().handleConfirmWillpowerReroll('log_v5_pool_1', [1]);
    expect(harness.rerollArmedLogId).toBeNull();
    const updated = harness.sheet.rollLogs[0];
    expect(updated.isWillpowerReroll).toBe(true);
    expect(updated.willpowerUsed).toBe(true);
    expect(updated.rerolledIndices).toEqual([1]);
    expect(updated.rolls).toEqual([2, 9, 7]);
    expect(validateSheetPayload(harness.sheet)).toEqual({ valid: true, errors: [] });
  });

  it('mends superficial Health via single-die Rouse without BP reroll', () => {
    const damaged = adjustV5HealthDamage(createDefaultSheet(), 'f_health', 'superficial', 3);
    const startHunger = getHungerValue(damaged);
    const startSuperficial = getV5HealthBreakdown(
      damaged.cards.flatMap((c) => c.fields).find((f) => f.id === 'f_health')!,
    ).superficial;

    const harness = setupHarness({
      sheet: { ...damaged, rollLogs: [] },
      rulePreset: 'vampire-v5',
      bloodPotency: 4, // mendSuperficialPerRouse = 3; BP 4 must NOT reroll mend Rouse
      rng: makeRngSequence([0.1, 0.9]), // 2 -> fail
    });

    harness.getHandlers().handleMendSuperficialWithRouse('f_health');
    const healthAfter = harness.sheet.cards
      .flatMap((c) => c.fields)
      .find((f) => f.id === 'f_health')!;
    expect(getV5HealthBreakdown(healthAfter).superficial).toBeLessThan(startSuperficial);
    expect(harness.sheet.rollLogs[0].isRouseCheck).toBe(true);
    expect(harness.sheet.rollLogs[0].rolls).toEqual([2]);
    expect(getHungerValue(harness.sheet)).toBe(startHunger + 1);
    expect(validateSheetPayload(harness.sheet)).toEqual({ valid: true, errors: [] });
  });

  it('executes V5 Remorse check and V20/V5 Frenzy/Rotschreck rolls cleanly', () => {
    const withStains = adjustSheetHumanityStains(createDefaultSheet(), 2).sheet;
    const beforeHum = getSheetHumanityStains(withStains).humanity;

    const remorseHarness = setupHarness({
      sheet: { ...withStains, rollLogs: [] },
      rulePreset: 'vampire-v5',
      rng: () => 0.1, // all 1d10 -> 2 -> Remorse fails
    });
    remorseHarness.getHandlers().handleTriggerRemorseCheck();
    const remorseEntry = remorseHarness.sheet.rollLogs[0];
    expect(remorseEntry.isRemorseCheck).toBe(true);
    expect(remorseEntry.humanityLost).toBe(true);
    expect(getSheetHumanityStains(remorseHarness.sheet).humanity).toBe(beforeHum - 1);
    expect(getSheetHumanityStains(remorseHarness.sheet).stains).toBe(0);
    expect(validateSheetPayload(remorseHarness.sheet)).toEqual({ valid: true, errors: [] });

    const frenzyHarness = setupHarness({
      sheet: { ...createDefaultSheet(), rollLogs: [] },
      rulePreset: 'vampire-v5',
      rng: () => 0.8,
    });
    frenzyHarness.getHandlers().handleTriggerFrenzyRoll({ kind: 'rotschreck', difficulty: 3 });
    const frenzyEntry = frenzyHarness.sheet.rollLogs[0];
    expect(frenzyEntry.isFrenzyRoll).toBe(true);
    expect(frenzyEntry.frenzyKind).toBe('rotschreck');
    expect(validateSheetPayload(frenzyHarness.sheet)).toEqual({ valid: true, errors: [] });
  });
});
