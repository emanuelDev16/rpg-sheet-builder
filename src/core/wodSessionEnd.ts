import {
  executeRemorseCheck,
  type RemorseCheckResult,
  type RulePreset,
} from './formula.ts';
import {
  nowIsoUtc,
  touchSheetMetadata,
  type CharacterSheetState,
  type XpLedgerEntry,
} from './sheetTypes.ts';
import {
  adjustV5WillpowerDamage,
  applyRemorseOutcomeToSheet,
  getSheetHumanityStains,
  getV5WillpowerState,
  resolveRulePreset,
} from './wodSheetMutations.ts';
import { awardXp } from './xpSystem.ts';

export interface EndOfSessionPlan {
  rulePreset: RulePreset;
  hasPendingRemorse: boolean;
  remorseDicePool: number;
  superficialWillpowerToHeal: number;
  suggestedXp: 1 | 2;
}

export interface EndOfSessionOptions {
  runRemorse?: boolean;
  clearSuperficialWillpower?: boolean;
  xpAward?: number;
  xpReason?: string;
  timestamp?: string;
  entryId?: string;
}

export interface EndOfSessionResult {
  sheet: CharacterSheetState;
  remorseResult: RemorseCheckResult | null;
  willpowerHealed: number;
  xpAwarded: number;
  xpEntry: XpLedgerEntry | null;
}

const MAX_SESSION_XP_AWARD = 10;

export function buildEndOfSessionPlan(sheet: CharacterSheetState): EndOfSessionPlan {
  const rulePreset = resolveRulePreset(sheet);
  if (rulePreset !== 'vampire-v5') {
    return {
      rulePreset,
      hasPendingRemorse: false,
      remorseDicePool: 0,
      superficialWillpowerToHeal: 0,
      suggestedXp: 2,
    };
  }
  const { stains, remorsePool } = getSheetHumanityStains(sheet);
  const { superficial } = getV5WillpowerState(sheet);
  return {
    rulePreset,
    hasPendingRemorse: stains > 0,
    remorseDicePool: stains > 0 ? remorsePool : 0,
    superficialWillpowerToHeal: superficial,
    suggestedXp: 1,
  };
}

export function applyEndOfSession(
  sheet: CharacterSheetState,
  options: EndOfSessionOptions,
  rng: () => number = Math.random,
): EndOfSessionResult {
  let nextSheet = sheet;
  const isV5 = resolveRulePreset(sheet) === 'vampire-v5';
  let remorseResult: RemorseCheckResult | null = null;
  let willpowerHealed = 0;

  if (options.runRemorse && isV5) {
    const { humanity, stains } = getSheetHumanityStains(nextSheet);
    if (stains > 0) {
      remorseResult = executeRemorseCheck(humanity, stains, rng);
      nextSheet = applyRemorseOutcomeToSheet(nextSheet, remorseResult.nextHumanity);
    }
  }

  if (options.clearSuperficialWillpower && isV5) {
    const wp = getV5WillpowerState(nextSheet);
    if (wp.superficial > 0) {
      willpowerHealed = wp.superficial;
      nextSheet = adjustV5WillpowerDamage(nextSheet, 'superficial', -wp.superficial);
    }
  }

  const rawXp = options.xpAward;
  const xpAwarded =
    typeof rawXp === 'number' && Number.isFinite(rawXp)
      ? Math.max(0, Math.min(MAX_SESSION_XP_AWARD, Math.round(rawXp)))
      : 0;
  let xpEntry: XpLedgerEntry | null = null;

  if (xpAwarded > 0) {
    const timestamp =
      typeof options.timestamp === 'string' && options.timestamp.trim().length > 0
        ? options.timestamp.trim().slice(0, 40)
        : nowIsoUtc();
    const entryId =
      typeof options.entryId === 'string' && options.entryId.trim().length > 0
        ? options.entryId.trim().slice(0, 64)
        : `xp_eos_${Date.now()}`;
    const reason =
      typeof options.xpReason === 'string' && options.xpReason.trim().length > 0
        ? options.xpReason.trim().toUpperCase().slice(0, 120)
        : 'End of Session';
    const awardRes = awardXp(nextSheet, xpAwarded, reason, timestamp, entryId);
    if (awardRes.ok) {
      nextSheet = touchSheetMetadata(awardRes.sheet);
      xpEntry = nextSheet.xp?.ledger[0] ?? null;
    }
  }

  return {
    sheet: nextSheet,
    remorseResult,
    willpowerHealed,
    xpAwarded: xpEntry ? xpAwarded : 0,
    xpEntry,
  };
}
