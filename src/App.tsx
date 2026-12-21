import { Fragment, lazy, Suspense, use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dices, X } from 'lucide-react';
import {
  addCardToSheet,
  addFieldToCard,
  addHaven,
  addMeritFlaw,
  addPoolMacro,
  addRepeatableRow,
  addTouchstone,
  adjustHealthDamage,
  adjustResourceValue,
  adjustSheetBloodPool,
  adjustSheetHumanityStains,
  adjustV20HealthDamage,
  adjustV5HealthDamage,
  adjustV5WillpowerDamage,
  AppMode,
  applyV5SuperficialHalving,
  CharacterSheetState,
  computeWoundPenalty,
  createDefaultSheet,
  createNewSheetForSystem,
  createPresetBySystemId,
  cycleV20HealthCell,
  detectSystemId,
  evaluateSheet,
  FieldKind,
  getSheetBloodPool,
  getSheetVirtues,
  getV5WillpowerState,
  NewSheetIdentityInput,
  nowIsoUtc,
  removeCardFromSheet,
  removeFieldFromCard,
  removeHaven,
  removeMeritFlaw,
  removePoolMacro,
  removeRepeatableRow,
  removeTouchstone,
  resolveRulePreset,
  RollLogEntry,
  RulePreset,
  setSheetRulePreset,
  SheetCard,
  SheetField,
  SystemId,
  TabId,
  toggleSheetBloodSurge,
  touchSheetMetadata,
  updateCardSchema,
  updateFieldSchema,
  updateFieldValue,
  updateHaven,
  updateMeritFlaw,
  updateRepeatableRow,
  updateSheetVirtue,
  updateTouchstone,
  type WodPoolMacro,
  WorkspaceState,
} from './core/sheetModel';
import { applyEndOfSession, type EndOfSessionOptions } from './core/wodSessionEnd';
import { playDiceClatter, playDiceRollStart } from './core/diceAudio';
import { buildDiceVisualEvent, type DiceVisualEvent } from './core/diceVisualEvent';
import { applyConfirmedRevision, resolveKeepImportSheetId, useRoomSync } from './hooks/useRoomSync';
import { useCampaignSync } from './hooks/useCampaignSync';
import { isOnlineConfigured } from './core/online/supabaseClient';
import { getV5BloodSurgeBonus, rollDiceExpression } from './core/formula';
import type { StorytellerNpc } from './core/storytellerNpcs';
import { resolveNpcQuickRoll, type NpcQuickRollKind } from './core/storytellerNpcRolls';
import { normalizeDnd5eState } from './core/dnd5eRules';
import { normalizeCyberpunkState } from './core/cyberpunkRules';
import { getSystemAdapter } from './core/systems/registry';
import { useDnd5eHandlers } from './hooks/useDnd5eHandlers';
import { useCyberpunkHandlers } from './hooks/useCyberpunkHandlers';
import { useRollHandlers } from './hooks/useRollHandlers';
import {
  AppLanguage,
  getLocalizedSystemOptions,
  getTranslations,
  LANGUAGE_OPTIONS,
  LANGUAGE_STORAGE_KEY,
  readStoredLanguage,
} from './core/i18n';
import { localizeFieldRollLabel } from './core/presetI18n';
import {
  AUTOSAVE_DEBOUNCE_MS,
  createDebouncedSheetSaver,
  CustomSheetTemplate,
  DebouncedSheetSaver,
  deleteCustomTemplate,
  getDefaultSheetsStore,
  PersistenceSnapshot,
  resolveSheetRecordId,
  saveCustomTemplate,
  SheetsStore,
} from './core/sheetsStore';
import {
  createSuspenseResource,
  HydratedWorkspacePayload,
  hydrateWorkspaceFromStore,
  loadInitialWorkspaceBootstrap,
  SuspenseResource,
  withSafeXpState,
} from './core/workspaceHydration';
import { filterCardsByQuery } from './core/sheetSearch';
import { isOfficialVampireSheet } from './core/wodSkillsCatalog';
import { TopBar } from './components/TopBar';
import { TabNav } from './components/TabNav';
import { SheetSearchBar } from './components/SheetSearchBar';
import { BentoCard, type CyberpunkCardContext } from './components/BentoCard';
import { BentoGridSkeleton } from './components/BentoGridSkeleton';
import { CustomCardBuilder } from './components/CustomCardBuilder';
import { StatusBar } from './components/StatusBar';
import { SheetModal } from './components/SheetModal';
import { ProgressionWorkspace } from './components/progression/ProgressionWorkspace';
import { HomeSheetItem, HomeSystemItem, HomeView } from './components/HomeView';
import { PwaUpdateBanner } from './components/PwaUpdateBanner';
import type { CampaignSheetRecord } from './core/online/types';

const RulesSearchPanel = lazy(() =>
  import('./components/RulesSearchPanel').then((m) => ({ default: m.RulesSearchPanel })),
);
const RollLogSidebar = lazy(() =>
  import('./components/RollLogSidebar').then((m) => ({ default: m.RollLogSidebar })),
);
const RollDiceChips = lazy(() =>
  import('./components/RollLogSidebar').then((m) => ({ default: m.RollDiceChips })),
);
const WodRelationshipMapView = lazy(() => import('./components/wod/WodRelationshipMapView'));
const WodEndSessionModal = lazy(() =>
  import('./components/wod/WodEndSessionModal').then((m) => ({ default: m.WodEndSessionModal })),
);
const OnlineLobbyView = lazy(() => import('./components/online/OnlineLobbyView'));
const VttBoardView = lazy(() => import('./components/vtt/VttBoardView'));
const StorytellerNpcView = lazy(() => import('./components/storyteller/StorytellerNpcView'));
const DiceRollCanvasOverlay = lazy(() => import('./components/dice/DiceRollCanvasOverlay'));

function LazySectionFallback({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="p-4 bg-[var(--bg-card)] text-[var(--ink-muted)] border border-[var(--border-subtle)] rounded-[var(--radius-card)] font-mono-tech text-[11px] uppercase tracking-wider"
    >
      {label}
    </div>
  );
}
import {
  applyThemeToDocument,
  persistTheme,
  readStoredTheme,
  ThemeMode,
} from './utils/theme';
import { MotionRoot } from './components/motion/MotionRoot';
import {
  persistDiceAnimationPreference,
  readDiceAnimationPreference,
} from './utils/motionPreferences';
import { useFocusTrap } from './utils/useFocusTrap';
import {
  BENTO_TWO_COLUMN_MEDIA_QUERY,
  isFullWidthBentoCard,
  partitionBentoCardSegments,
  shouldUseTwoColumnMasonry,
} from './utils/bentoLayout';
import {
  type PaperPrintStyle,
  persistPaperPrintStyle,
  printActiveSheetView,
  readStoredPaperPrintStyle,
} from './core/printSheet';
import {
  awardXp,
  buyBackgroundWithXp,
  buyCatalogAdvantageWithXp,
  buyCatalogDisciplineWithXp,
  buyCatalogSkillWithXp,
  buySpecialtyWithXp,
  getAvailableXp,
  getSheetClanName,
  setXpRulePresetConfig,
  undoLastUpgrade,
  upgradeTraitWithXp,
} from './core/xpSystem';

function nowTimeString(): string {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function useTwoColBentoLayout(): boolean {
  const [matchesTwoCol, setMatchesTwoCol] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return Boolean(window.matchMedia(BENTO_TWO_COLUMN_MEDIA_QUERY)?.matches);
  });
  const [isPrinting, setIsPrinting] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return Boolean(window.matchMedia('print')?.matches);
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }

    const twoColMql = window.matchMedia(BENTO_TWO_COLUMN_MEDIA_QUERY);
    const printMql = window.matchMedia('print');

    const syncViewportState = () => {
      setMatchesTwoCol(Boolean(twoColMql?.matches));
      setIsPrinting(Boolean(printMql?.matches));
    };
    const updateTwoCol = () => setMatchesTwoCol(Boolean(twoColMql?.matches));
    const updatePrint = () => setIsPrinting(Boolean(printMql?.matches));
    const handleBeforePrint = () => setIsPrinting(true);

    syncViewportState();

    const addMqlListener = (mql: MediaQueryList | null | undefined, handler: () => void) => {
      if (!mql) return () => {};
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', handler);
        return () => mql.removeEventListener('change', handler);
      }
      if (typeof mql.addListener === 'function') {
        mql.addListener(handler);
        return () => mql.removeListener(handler);
      }
      return () => {};
    };

    const cleanupTwoCol = addMqlListener(twoColMql, updateTwoCol);
    const cleanupPrint = addMqlListener(printMql, updatePrint);
    window.addEventListener('resize', syncViewportState);
    window.addEventListener('orientationchange', syncViewportState);
    window.addEventListener('beforeprint', handleBeforePrint);
    window.addEventListener('afterprint', updatePrint);
    window.addEventListener('focus', updatePrint);

    return () => {
      cleanupTwoCol();
      cleanupPrint();
      window.removeEventListener('resize', syncViewportState);
      window.removeEventListener('orientationchange', syncViewportState);
      window.removeEventListener('beforeprint', handleBeforePrint);
      window.removeEventListener('afterprint', updatePrint);
      window.removeEventListener('focus', updatePrint);
    };
  }, []);

  return shouldUseTwoColumnMasonry(matchesTwoCol, isPrinting);
}

interface HydratedAppWorkspaceProps {
  hydrationResource: SuspenseResource<HydratedWorkspacePayload>;
  sheetsStore: SheetsStore;
  language: AppLanguage;
  theme: ThemeMode;
  diceAnimationEnabled: boolean;
  onChangeLanguage: (language: AppLanguage) => void;
  onChangeTheme: (theme: ThemeMode) => void;
  onToggleDiceAnimation: () => void;
}

export default function App() {
  const [language, setLanguage] = useState<AppLanguage>(readStoredLanguage);
  const [theme, setTheme] = useState<ThemeMode>(readStoredTheme);
  const [diceAnimationEnabled, setDiceAnimationEnabled] = useState<boolean>(
    readDiceAnimationPreference,
  );
  const [sheetsStore] = useState<SheetsStore>(() => getDefaultSheetsStore());
  const [hydrationResource] = useState<SuspenseResource<HydratedWorkspacePayload>>(() => {
    const initialLang = readStoredLanguage();
    return createSuspenseResource(
      hydrateWorkspaceFromStore(sheetsStore, loadInitialWorkspaceBootstrap(), {
        idbInitErrorMessage: getTranslations(initialLang).t('app.idbInitFailed'),
      }),
    );
  });

  useEffect(() => {
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
    } catch {
      // Ignore storage errors
    }
    const langMeta = LANGUAGE_OPTIONS.find((opt) => opt.id === language);
    if (langMeta && typeof document !== 'undefined') {
      document.documentElement.lang = langMeta.htmlLang;
    }
  }, [language]);

  useEffect(() => {
    applyThemeToDocument(theme);
    persistTheme(theme);
  }, [theme]);

  useEffect(() => {
    persistDiceAnimationPreference(diceAnimationEnabled);
  }, [diceAnimationEnabled]);

  return (
    <MotionRoot theme={theme} userEnabled={diceAnimationEnabled}>
      <Suspense fallback={<BentoGridSkeleton language={language} />}>
        <HydratedAppWorkspace
          hydrationResource={hydrationResource}
          sheetsStore={sheetsStore}
          language={language}
          theme={theme}
          diceAnimationEnabled={diceAnimationEnabled}
          onChangeLanguage={setLanguage}
          onChangeTheme={setTheme}
          onToggleDiceAnimation={() => setDiceAnimationEnabled((prev) => !prev)}
        />
      </Suspense>
    </MotionRoot>
  );
}

function HydratedAppWorkspace({
  hydrationResource,
  sheetsStore,
  language,
  theme,
  diceAnimationEnabled,
  onChangeLanguage,
  onChangeTheme,
  onToggleDiceAnimation,
}: HydratedAppWorkspaceProps) {
  const hydrated = use(hydrationResource.promise);
  const [workspace, setWorkspace] = useState<WorkspaceState>(hydrated.workspace);
  const [activeView, setActiveView] = useState<'home' | 'sheet' | 'online' | 'vtt' | 'storyteller'>('home');
  const [activeCampaignId, setActiveCampaignId] = useState<string | null>(null);
  const [homeRulesOpen, setHomeRulesOpen] = useState(false);
  const homeRulesDrawerRef = useRef<HTMLElement>(null);
  const homeRulesCloseBtnRef = useRef<HTMLButtonElement>(null);
  const [persistedSheets, setPersistedSheets] = useState<CharacterSheetState[]>(
    hydrated.persistedSheets,
  );
  const [activeTab, setActiveTab] = useState<TabId>('geral');
  const [showRelationshipMap, setShowRelationshipMap] = useState(false);
  const [endSessionOpen, setEndSessionOpen] = useState(false);
  const [mode, setMode] = useState<AppMode>('jogo');
  const [searchQuery, setSearchQuery] = useState('');
  const [modalMode, setModalMode] = useState<'new' | 'open' | 'save' | null>(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [mobileSidebarTab, setMobileSidebarTab] = useState<'logs' | 'rules'>('logs');
  const [mobileSidebarTabSeq, setMobileSidebarTabSeq] = useState(0);
  const [printStyle, setPrintStyle] = useState<PaperPrintStyle>(readStoredPaperPrintStyle);
  const [flashMessage, setFlashMessage] = useState<string | null>(null);
  const [customTemplates, setCustomTemplates] = useState<CustomSheetTemplate[]>(
    hydrated.customTemplates,
  );
  const [persistenceState, setPersistenceState] = useState<PersistenceSnapshot>(() =>
    hydrated.idbError
      ? {
          status: 'error',
          lastSavedAtMillis: null,
          errorMessage: hydrated.idbError,
          pendingCount: 0,
        }
      : {
          status: 'idle',
          lastSavedAtMillis: null,
          errorMessage: null,
          pendingCount: 0,
        },
  );
  const t = useMemo(() => getTranslations(language), [language]);

  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;
  const persistedSheetsRef = useRef<CharacterSheetState[]>(persistedSheets);
  persistedSheetsRef.current = persistedSheets;
  const skipNextIdbScheduleRef = useRef(true);
  const sheetsStoreRef = useRef(sheetsStore);
  sheetsStoreRef.current = sheetsStore;
  const debouncedSaverRef = useRef<DebouncedSheetSaver | null>(null);

  const triggerFlash = (msg: string) => {
    setFlashMessage(msg);
    window.setTimeout(() => {
      setFlashMessage((curr) => (curr === msg ? null : curr));
    }, 2400);
  };

  const { roomSyncState, markSystemDirty, forceRoomSync } = useRoomSync({
    workspace,
    workspaceRef,
    initialBootstrap: hydrated.bootstrap,
    hadPersistedLocal: hydrated.hadPersistedLocal,
    t,
    triggerFlash,
    normalizeAdoptedWorkspace: (ws) => {
      const adoptedActive = ws.sheetsBySystem[ws.activeSystemId];
      return adoptedActive
        ? {
            ...ws,
            sheetsBySystem: {
              ...ws.sheetsBySystem,
              [ws.activeSystemId]: withSafeXpState(adoptedActive),
            },
          }
        : ws;
    },
    onAdoptRemoteWorkspace: (adopted) => {
      workspaceRef.current = adopted;
      setWorkspace(adopted);
    },
    onConfirmRevision: (sysId, confirmedRevision) => {
      workspaceRef.current = applyConfirmedRevision(workspaceRef.current, sysId, confirmedRevision);
      setWorkspace((prev) => applyConfirmedRevision(prev, sysId, confirmedRevision));
    },
  });

  const activeSystemId = workspace.activeSystemId;
  const sheet = useMemo(
    () =>
      workspace.sheetsBySystem[activeSystemId] ?? createPresetBySystemId(activeSystemId),
    [workspace, activeSystemId],
  );
  const rulePreset = useMemo(() => resolveRulePreset(sheet), [sheet]);
  const woundPenalty = useMemo(
    () => computeWoundPenalty(sheet, rulePreset),
    [sheet, rulePreset],
  );
  const v5WillpowerState = useMemo(() => getV5WillpowerState(sheet), [sheet]);
  const isWillpowerImpaired = rulePreset === 'vampire-v5' && v5WillpowerState.isImpaired;
  const effectiveWoundPenalty =
    rulePreset === 'vampire-v5' && woundPenalty === 0 && isWillpowerImpaired ? -2 : woundPenalty;
  const bloodPool = useMemo(() => getSheetBloodPool(sheet), [sheet]);
  const virtues = useMemo(() => getSheetVirtues(sheet), [sheet]);
  const sheetClan = useMemo(() => getSheetClanName(sheet), [sheet]);
  const bloodSurge = Boolean(sheet.bloodSurge);

  const refreshPersistedSheets = async () => {
    try {
      const items = await sheetsStoreRef.current.listSheets();
      setPersistedSheets(items);
    } catch {
      // Ignore IndexedDB listing errors
    }
  };

  const flushLocalPersistence = async () => {
    const saver = debouncedSaverRef.current;
    if (!saver) return;
    await saver.flush();
  };

  useEffect(() => {
    const saver = createDebouncedSheetSaver({
      store: sheetsStoreRef.current,
      debounceMs: AUTOSAVE_DEBOUNCE_MS,
      onStatusChange: (nextStatus) => {
        setPersistenceState(nextStatus);
      },
    });
    debouncedSaverRef.current = saver;

    const flushBeforeLeaving = () => {
      void saver.flush();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void saver.flush();
      }
    };

    window.addEventListener('beforeunload', flushBeforeLeaving);
    window.addEventListener('pagehide', flushBeforeLeaving);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.removeEventListener('beforeunload', flushBeforeLeaving);
      window.removeEventListener('pagehide', flushBeforeLeaving);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      saver.dispose();
      if (debouncedSaverRef.current === saver) {
        debouncedSaverRef.current = null;
      }
    };
  }, []);

  const localMutationSeqRef = useRef(0);
  const lastSeenMutationSeqRef = useRef(0);

  const setSheet = (
    updater: CharacterSheetState | ((prev: CharacterSheetState) => CharacterSheetState),
  ) => {
    localMutationSeqRef.current += 1;
    setWorkspace((prevWs) => {
      const sysId = prevWs.activeSystemId;
      const currentSheet =
        prevWs.sheetsBySystem[sysId] ??
        createPresetBySystemId(sysId);
      const rawNext =
        typeof updater === 'function' ? updater(currentSheet) : updater;
      const baseRev = markSystemDirty(sysId, currentSheet.revision, currentSheet.id);
      const nextSheet = {
        ...touchSheetMetadata(rawNext),
        revision: baseRev,
      };
      return {
        ...prevWs,
        sheetsBySystem: {
          ...prevWs.sheetsBySystem,
          [sysId]: nextSheet,
        },
      };
    });
  };

  useEffect(() => {
    if (skipNextIdbScheduleRef.current) {
      skipNextIdbScheduleRef.current = false;
      return;
    }
    const sysId = workspace.activeSystemId;
    const activeSheet =
      workspace.sheetsBySystem[sysId] ?? createPresetBySystemId(sysId);
    debouncedSaverRef.current?.scheduleSave(activeSheet, {
      activeSheetId: resolveSheetRecordId(activeSheet),
      activeSystemId: sysId,
    });
  }, [workspace]);

  useEffect(() => {
    if (!homeRulesOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setHomeRulesOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [homeRulesOpen]);

  const evaluation = useMemo(() => evaluateSheet(sheet), [sheet]);
  const systemAdapter = useMemo(() => getSystemAdapter(sheet), [sheet]);
  const canShowRelationshipMap = systemAdapter.capabilities.supportsRelationshipMap;
  const isRelationshipMapOpen = canShowRelationshipMap && showRelationshipMap;
  const currentWillpower =
    rulePreset === 'vampire-v5'
      ? v5WillpowerState.available
      : typeof evaluation.variables.willpower === 'number'
        ? evaluation.variables.willpower
        : 0;
  const canV5WillpowerReroll =
    rulePreset === 'vampire-v5' ? !v5WillpowerState.isFullyAggravated : currentWillpower > 0;
  const bloodPotency = useMemo(() => {
    const rawBp = evaluation.variables.blood_potency;
    return typeof rawBp === 'number' && Number.isFinite(rawBp)
      ? Math.max(0, Math.min(10, Math.round(rawBp)))
      : 1;
  }, [evaluation.variables.blood_potency]);
  const bloodSurgeBonus = useMemo(
    () => getV5BloodSurgeBonus(bloodPotency),
    [bloodPotency],
  );

  const campaignSync = useCampaignSync({
    activeCampaignId,
    activeSheet: sheet,
    onApplyRemoteSheet: (record) => {
      const normalized = withSafeXpState({ ...record.payload, id: record.sheetId });
      const sysId = detectSystemId(normalized);
      setWorkspace((prevWs) => ({
        ...prevWs,
        sheetsBySystem: { ...prevWs.sheetsBySystem, [sysId]: normalized },
      }));
      return normalized;
    },
    onFlash: triggerFlash,
  });

  const {
    isAudioMuted,
    mobileRollToast,
    rerollArmedLogId,
    lastSoakTotal,
    latestEligibleV5Roll,
    dismissMobileRollToast,
    showMobileToastWithTimeout,
    handleToggleAudioMute,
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
  } = useRollHandlers({
    sheet,
    setSheet,
    evaluation,
    activeSystemId,
    rulePreset,
    supportsD20Advantage: systemAdapter.capabilities.supportsD20Advantage,
    supportsPoolComposer: systemAdapter.capabilities.supportsPoolComposer,
    language,
    t,
    effectiveWoundPenalty,
    bloodPotency,
    bloodSurgeBonus,
    currentWillpower,
    v5WillpowerState,
    canV5WillpowerReroll,
    triggerFlash,
    clearFlash: () => setFlashMessage(null),
    onOpenMobileSidebar: () => setMobileSidebarOpen(true),
    onRollPublished: campaignSync.publishRoll,
  });

  const [activeDiceVisualEvent, setActiveDiceVisualEvent] = useState<DiceVisualEvent | null>(null);
  const lastRollRef = useRef<{ sheetId: string | undefined; sysId: SystemId; logs: RollLogEntry[] } | null>(null);
  const diceEventSeqRef = useRef(0);
  const handleDismissDiceOverlay = useCallback(() => setActiveDiceVisualEvent(null), []);

  useEffect(() => {
    const prev = lastRollRef.current;
    lastRollRef.current = { sheetId: sheet.id, sysId: activeSystemId, logs: sheet.rollLogs };
    const isLocal = localMutationSeqRef.current !== lastSeenMutationSeqRef.current;
    if (!isLocal || !prev || prev.sheetId !== sheet.id || prev.sysId !== activeSystemId || prev.logs === sheet.rollLogs) {
      return;
    }
    const top = sheet.rollLogs[0];
    const triggered = top && !prev.logs.some((l) => l.id === top.id)
      ? top
      : sheet.rollLogs.find((l) => {
          const old = prev.logs.find((p) => p.id === l.id);
          return Boolean(
            old && old !== l && l.isWillpowerReroll &&
              (!old.isWillpowerReroll || old.timestamp !== l.timestamp || old.total !== l.total),
          );
        });
    if (!triggered) return;
    const visual = buildDiceVisualEvent(triggered, activeSystemId);
    if (!visual) return;
    diceEventSeqRef.current += 1;
    playDiceRollStart(visual.dice.length);
    setActiveDiceVisualEvent({ ...visual, id: `${visual.id}:${diceEventSeqRef.current}` });
  }, [sheet.id, activeSystemId, sheet.rollLogs]);

  useEffect(() => {
    lastSeenMutationSeqRef.current = localMutationSeqRef.current;
  }, [workspace]);

  const isOfficialWod =
    systemAdapter.capabilities.supportsStructuredDossier &&
    isOfficialVampireSheet(activeSystemId, rulePreset);
  useEffect(() => {
    if (!isOfficialWod) setEndSessionOpen(false);
  }, [isOfficialWod]);
  const visibleCards = useMemo(
    () =>
      sheet.cards.filter(
        (card) => card.tab === activeTab && (card.id !== 'card_wod_dossier' || isOfficialWod),
      ),
    [sheet.cards, activeTab, isOfficialWod],
  );

  const structuredSearchContext = useMemo(
    () => ({
      systemId: activeSystemId,
      rulePreset,
      touchstones: sheet.touchstones,
      meritsFlaws: sheet.meritsFlaws,
      havens: sheet.havens,
      relationshipMap: sheet.relationshipMap,
    }),
    [activeSystemId, rulePreset, sheet.touchstones, sheet.meritsFlaws, sheet.havens, sheet.relationshipMap],
  );

  const filteredCards = useMemo(
    () => filterCardsByQuery(visibleCards, searchQuery, structuredSearchContext),
    [visibleCards, searchQuery, structuredSearchContext],
  );

  const matchedFieldCount = useMemo(
    () =>
      filteredCards.reduce(
        (sum, entry) => sum + entry.matchedFields.length + (entry.structuredMatchesCount ?? 0),
        0,
      ),
    [filteredCards],
  );

  const useTwoColMasonry = useTwoColBentoLayout();
  const segmentedCards = useMemo(
    () => partitionBentoCardSegments(filteredCards, (entry) => isFullWidthBentoCard(entry.card)),
    [filteredCards],
  );

  const allAvailableSheets = useMemo(() => {
    const byId = new Map<string, CharacterSheetState>();
    for (const item of persistedSheets) {
      byId.set(resolveSheetRecordId(item), item);
    }
    for (const wsItem of Object.values(workspace.sheetsBySystem)) {
      if (!wsItem) continue;
      byId.set(resolveSheetRecordId(wsItem), wsItem);
    }
    return Array.from(byId.values()).sort((a, b) =>
      String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')),
    );
  }, [persistedSheets, workspace.sheetsBySystem]);

  const homeSheets = useMemo<HomeSheetItem[]>(
    () =>
      allAvailableSheets.map((item) => ({
        id: resolveSheetRecordId(item),
        name: item.characterName?.trim() || t.t('home.unnamedCharacter'),
        systemId: detectSystemId(item),
        updatedAt: item.updatedAt,
      })),
    [allAvailableSheets, t],
  );

  const activeHomeSheet = useMemo<HomeSheetItem | undefined>(() => {
    if (!sheet) return undefined;
    return {
      id: resolveSheetRecordId(sheet),
      name: sheet.characterName?.trim() || t.t('home.unnamedCharacter'),
      systemId: detectSystemId(sheet),
      updatedAt: sheet.updatedAt,
      xp: sheet.xp ? getAvailableXp(sheet.xp) : undefined,
    };
  }, [sheet, t]);

  const homeSystems = useMemo<HomeSystemItem[]>(
    () =>
      getLocalizedSystemOptions(language)
        .filter((opt) => opt.id !== 'blank')
        .map((opt) => ({
          id: opt.id,
          name: opt.shortLabel,
          description: opt.description,
        })),
    [language],
  );

  const handleSelectRulePreset = (preset: RulePreset) => {
    resetWillpowerReroll();
    setXpRulePresetConfig(sheet, preset);
    setSheet((prev) => setSheetRulePreset(prev, preset));
  };

  const handleAdjustV5WillpowerDamage = (
    damageType: 'superficial' | 'aggravated',
    delta: number,
  ) => {
    setSheet((prev) => adjustV5WillpowerDamage(prev, damageType, delta));
  };

  const handleAdjustHumanityStains = (delta: number) => {
    const previewRes = adjustSheetHumanityStains(sheet, delta);
    setSheet((prev) => adjustSheetHumanityStains(prev, delta).sheet);
    if (previewRes.overflowStains > 0) {
      triggerFlash(t.t('cards.vital.degenerationFlash', { count: previewRes.overflowStains }));
    }
  };

  const {
    dnd5eContext,
    rollD20: handleDnd5eD20Roll,
    rollMode: dnd5eRollMode,
    setRollMode: setDnd5eRollMode,
    handleAddDnd5eGrimoireRow,
    handleCastDnd5eGrimoireItem,
  } = useDnd5eHandlers({
    enabled: systemAdapter.capabilities.supportsD20Advantage,
    sheet,
    setSheet,
    evaluation,
    t,
    triggerFlash,
    showToast: showMobileToastWithTimeout,
  });

  const cyberpunkHandlers = useCyberpunkHandlers({
    updateSheet: setSheet,
    t,
    triggerFlash,
    showToast: showMobileToastWithTimeout,
  });

  const cyberpunkContext = useMemo<CyberpunkCardContext | undefined>(() => {
    if (systemAdapter.id !== 'cyberpunk') return undefined;
    const hpField = sheet.cards
      .flatMap((c) => c.fields)
      .find((f) => {
        const k = f.key.trim().toLowerCase();
        return f.kind === 'resource' && (f.id === 'f_pv' || f.id === 'f_hp' || k === 'pv' || k === 'hp');
      });
    const maxHp = Math.max(
      1,
      Math.round(typeof hpField?.max === 'number' && Number.isFinite(hpField.max) ? hpField.max : 12),
    );
    const currentHp =
      typeof hpField?.value === 'number' && Number.isFinite(hpField.value)
        ? Math.round(hpField.value)
        : maxHp;
    return {
      state: normalizeCyberpunkState(sheet.cyberpunkState),
      hp: { current: currentHp, max: maxHp },
      ...cyberpunkHandlers,
    };
  }, [systemAdapter.id, sheet.cards, sheet.cyberpunkState, cyberpunkHandlers]);

  const handleAddField = (cardId: string, kind: FieldKind, customLabel?: string) => {
    const uid = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const cleanLabel = customLabel?.trim().toUpperCase();
    const derivedKey = cleanLabel
      ? cleanLabel
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_|_$/g, '')
      : '';
    const shortUid = uid.slice(0, 4);
    const defaults: Record<FieldKind, SheetField> = {
      number: {
        id: `f_${uid}`,
        key: derivedKey || `attr_${shortUid}`,
        label: cleanLabel || t.t('app.fieldDefault.number'),
        kind: 'number',
        value: 0,
      },
      text: {
        id: `f_${uid}`,
        key: derivedKey || `txt_${shortUid}`,
        label: cleanLabel || t.t('app.fieldDefault.text'),
        kind: 'text',
        value: '',
      },
      calculated: {
        id: `f_${uid}`,
        key: derivedKey || `calc_${shortUid}`,
        label: cleanLabel || t.t('app.fieldDefault.calculated'),
        kind: 'calculated',
        formula: '0',
        showPlus: true,
      },
      resource: {
        id: `f_${uid}`,
        key: derivedKey || `res_${shortUid}`,
        label: cleanLabel || t.t('app.fieldDefault.resource'),
        kind: 'resource',
        value: 4,
        max: 6,
      },
      boolean: {
        id: `f_${uid}`,
        key: derivedKey || `flag_${shortUid}`,
        label: cleanLabel || t.t('app.fieldDefault.boolean'),
        kind: 'boolean',
        value: false,
      },
      roll: {
        id: `f_${uid}`,
        key: derivedKey || `roll_${shortUid}`,
        label: cleanLabel || t.t('app.fieldDefault.roll'),
        kind: 'roll',
        rollLabel: cleanLabel || t.t('app.fieldDefault.rollLabel'),
        rollExpr: '2d6',
      },
      repeatable: {
        id: `f_${uid}`,
        key: derivedKey || `list_${shortUid}`,
        label: cleanLabel || t.t('app.fieldDefault.repeatable'),
        kind: 'repeatable',
        columns: [t.t('cards.defaultItemCol'), t.t('cards.defaultValueCol')],
        col2Type: 'text',
        rows: [],
      },
    };
    setSheet((prev) => addFieldToCard(prev, cardId, defaults[kind]));
  };

  const handleCreateCard = (newCard: SheetCard) => {
    setSheet((prev) => addCardToSheet(prev, newCard));
    triggerFlash(t.t('app.cardCreated', { title: newCard.title }));
  };

  const handleNewSheet = () => {
    setMobileSidebarOpen(false);
    setModalMode('new');
  };

  const buildUniqueSheetId = (sysId: SystemId): string =>
    `sheet_${sysId}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;

  const handleCreateNewSheet = (
    targetSystemId: SystemId,
    identity?: NewSheetIdentityInput,
  ) => {
    void flushLocalPersistence();
    const existingTarget = workspaceRef.current.sheetsBySystem[targetSystemId];

    const customName = identity?.characterName?.trim() || identity?.name?.trim() || '';
    const baseFresh = createNewSheetForSystem(targetSystemId, {
      ...identity,
      language: identity?.language ?? language,
      localeOptions: {
        newCharacterName: t.modal.newCharacterName,
        customSystemName: t.t('system.blank.systemName'),
        customSystemCode: t.t('system.blank.systemCode'),
      },
    });
    const defaultId = resolveSheetRecordId(baseFresh);
    const hasCollision =
      persistedSheetsRef.current.some((s) => resolveSheetRecordId(s) === defaultId) ||
      Boolean(existingTarget);
    const nextRecordId = hasCollision ? buildUniqueSheetId(targetSystemId) : defaultId;
    const baseRev = markSystemDirty(
      targetSystemId,
      nextRecordId === existingTarget?.id ? existingTarget?.revision : 1,
      nextRecordId,
    );

    if (targetSystemId === 'blank') {
      const blank: CharacterSheetState = {
        ...baseFresh,
        id: nextRecordId,
        characterName: customName ? customName.toUpperCase() : t.modal.newCharacterName,
        revision: baseRev,
      };
      setWorkspace((prevWs) => ({
        activeSystemId: 'blank',
        sheetsBySystem: {
          ...prevWs.sheetsBySystem,
          blank,
        },
      }));
      setPersistedSheets((prev) => [
        blank,
        ...prev.filter((item) => resolveSheetRecordId(item) !== nextRecordId),
      ]);
      void sheetsStoreRef.current.saveSheet(blank).then(() => refreshPersistedSheets());
      setActiveTab('geral');
      setShowRelationshipMap(false);
      setMode('edicao');
      setSearchQuery('');
      setMobileSidebarOpen(false);
      setHomeRulesOpen(false);
      setActiveView('sheet');
      dismissMobileRollToast();
      triggerFlash(t.t('app.blankSheetCreated'));
      return;
    }

    const fresh: CharacterSheetState = {
      ...baseFresh,
      id: nextRecordId,
      characterName: customName ? customName.toUpperCase() : t.modal.newCharacterName,
      revision: baseRev,
    };
    setWorkspace((prevWs) => ({
      activeSystemId: targetSystemId,
      sheetsBySystem: {
        ...prevWs.sheetsBySystem,
        [targetSystemId]: fresh,
      },
    }));
    setPersistedSheets((prev) => [
      fresh,
      ...prev.filter((item) => resolveSheetRecordId(item) !== nextRecordId),
    ]);
    void sheetsStoreRef.current.saveSheet(fresh).then(() => refreshPersistedSheets());
    setActiveTab('geral');
    setShowRelationshipMap(false);
    setMode('jogo');
    setSearchQuery('');
    setMobileSidebarOpen(false);
    setHomeRulesOpen(false);
    setActiveView('sheet');
    dismissMobileRollToast();
    const sysLabel =
      getLocalizedSystemOptions(language).find((s) => s.id === targetSystemId)?.shortLabel ??
      targetSystemId;
    triggerFlash(t.t('app.newSheetCreated', { system: sysLabel }));
  };

  const handleCreateWizardSheet = (builtSheet: CharacterSheetState) => {
    void flushLocalPersistence();
    const targetSystemId: SystemId = 'wod';
    const existingTarget = workspaceRef.current.sheetsBySystem[targetSystemId];

    const defaultId = resolveSheetRecordId(builtSheet);
    const hasCollision =
      persistedSheetsRef.current.some((s) => resolveSheetRecordId(s) === defaultId) ||
      Boolean(existingTarget);
    const nextRecordId = hasCollision ? buildUniqueSheetId(targetSystemId) : defaultId;
    const baseRev = markSystemDirty(
      targetSystemId,
      nextRecordId === existingTarget?.id ? existingTarget?.revision : 1,
      nextRecordId,
    );

    const finalSheet: CharacterSheetState = withSafeXpState({
      ...builtSheet,
      id: nextRecordId,
      systemId: targetSystemId,
      revision: baseRev,
    });

    setWorkspace((prevWs) => ({
      activeSystemId: targetSystemId,
      sheetsBySystem: {
        ...prevWs.sheetsBySystem,
        [targetSystemId]: finalSheet,
      },
    }));
    setPersistedSheets((prev) => [
      finalSheet,
      ...prev.filter((item) => resolveSheetRecordId(item) !== nextRecordId),
    ]);
    void sheetsStoreRef.current
      .saveSheet(finalSheet)
      .then(() =>
        Promise.all([
          sheetsStoreRef.current.setActiveSheetId(nextRecordId),
          sheetsStoreRef.current.setActiveSystemId(targetSystemId),
        ]),
      )
      .then(() => refreshPersistedSheets());
    setActiveTab('geral');
    setShowRelationshipMap(false);
    setMode('jogo');
    setSearchQuery('');
    setMobileSidebarOpen(false);
    setHomeRulesOpen(false);
    setActiveView('sheet');
    dismissMobileRollToast();
    const sysLabel =
      getLocalizedSystemOptions(language).find((s) => s.id === targetSystemId)?.shortLabel ??
      targetSystemId;
    triggerFlash(t.t('app.newSheetCreated', { system: sysLabel }));
  };

  const handleSelectHomeSheet = async (sheetId: string) => {
    await flushLocalPersistence();
    const localMatch = allAvailableSheets.find(
      (item) => resolveSheetRecordId(item) === sheetId,
    );
    const rawTarget = localMatch ?? (await sheetsStoreRef.current.getSheet(sheetId));
    if (!rawTarget) {
      triggerFlash(t.t('app.sheetNotFound'));
      return;
    }
    const normalized = withSafeXpState({ ...rawTarget, id: sheetId });
    const sysId = detectSystemId(normalized);
    setWorkspace((prevWs) => ({
      activeSystemId: sysId,
      sheetsBySystem: {
        ...prevWs.sheetsBySystem,
        [sysId]: normalized,
      },
    }));
    await Promise.all([
      sheetsStoreRef.current.setActiveSheetId(sheetId),
      sheetsStoreRef.current.setActiveSystemId(sysId),
    ]);
    setActiveTab('geral');
    setShowRelationshipMap(false);
    setSearchQuery('');
    setMobileSidebarOpen(false);
    setHomeRulesOpen(false);
    setActiveView('sheet');
    if (sysId === 'blank' && normalized.cards.length === 0) {
      setMode('edicao');
    } else {
      setMode('jogo');
    }
    triggerFlash(t.t('app.sheetOpened', { name: normalized.characterName }));
  };

  const handleDuplicateHomeSheet = async (sheetId: string) => {
    await flushLocalPersistence();
    const localMatch = allAvailableSheets.find(
      (item) => resolveSheetRecordId(item) === sheetId,
    );
    const source = localMatch ?? (await sheetsStoreRef.current.getSheet(sheetId));
    if (!source) {
      triggerFlash(t.t('app.sheetNotFound'));
      return;
    }
    const sysId = detectSystemId(source);
    const clonedBase = structuredClone(source);
    const nextId = buildUniqueSheetId(sysId);
    const baseName = source.characterName?.trim() || t.t('app.unnamedPerson');
    const duplicated: CharacterSheetState = {
      ...clonedBase,
      id: nextId,
      systemId: sysId,
      characterName: `${baseName} (${t.t('app.copySuffix')})`,
      revision: 1,
      updatedAt: nowIsoUtc(),
    };
    const saved = await sheetsStoreRef.current.saveSheet(duplicated);
    await refreshPersistedSheets();
    triggerFlash(t.t('app.sheetDuplicated', { name: saved.characterName }));
  };

  const handleDeleteHomeSheet = async (sheetId: string) => {
    await debouncedSaverRef.current?.cancelPendingAndAwait(sheetId);
    await sheetsStoreRef.current.deleteSheet(sheetId);
    const remaining = (await sheetsStoreRef.current.listSheets()).filter(
      (item) => resolveSheetRecordId(item) !== sheetId,
    );
    setPersistedSheets(remaining);

    setWorkspace((prevWs) => {
      const nextMap: Partial<Record<SystemId, CharacterSheetState>> = {
        ...prevWs.sheetsBySystem,
      };
      let changed = false;
      for (const [key, value] of Object.entries(nextMap) as Array<
        [SystemId, CharacterSheetState | undefined]
      >) {
        if (!value || resolveSheetRecordId(value) !== sheetId) continue;
        changed = true;
        const replacement = remaining.find((item) => detectSystemId(item) === key);
        if (replacement) {
          nextMap[key] = withSafeXpState(replacement);
        } else {
          delete nextMap[key];
        }
      }
      if (!changed) return prevWs;

      skipNextIdbScheduleRef.current = true;
      let nextActiveSys = prevWs.activeSystemId;
      if (!nextMap[nextActiveSys]) {
        if (remaining[0]) {
          const fallbackSys = detectSystemId(remaining[0]);
          nextMap[fallbackSys] = withSafeXpState(remaining[0]);
          nextActiveSys = fallbackSys;
        } else {
          nextMap.wod = createDefaultSheet();
          nextActiveSys = 'wod';
        }
      }
      return {
        activeSystemId: nextActiveSys,
        sheetsBySystem: nextMap,
      };
    });
    triggerFlash(t.t('app.sheetDeleted'));
  };

  const handleSwitchSystem = (nextSystemId: SystemId) => {
    void flushLocalPersistence();
    const existing = workspace.sheetsBySystem[nextSystemId];
    const nextSheet = existing ? withSafeXpState(existing) : createPresetBySystemId(nextSystemId);
    setWorkspace((prevWs) => ({
      activeSystemId: nextSystemId,
      sheetsBySystem: {
        ...prevWs.sheetsBySystem,
        [nextSystemId]: nextSheet,
      },
    }));
    setSearchQuery('');
    setShowRelationshipMap(false);
    if (nextSystemId === 'blank' && nextSheet.cards.length === 0) {
      if (activeTab === 'xp') setActiveTab('geral');
      setMode('edicao');
    } else if (activeSystemId === 'blank' && nextSystemId !== 'blank') {
      setMode('jogo');
    }
    const sysLabel =
      getLocalizedSystemOptions(language).find((s) => s.id === nextSystemId)?.shortLabel ??
      nextSystemId;
    triggerFlash(t.t('app.systemSwitched', { system: sysLabel }));
  };

  const handleLoadPreset = (presetId: SystemId) => {
    void flushLocalPersistence();
    const existingTarget = workspaceRef.current.sheetsBySystem[presetId];
    const presetBase = createPresetBySystemId(presetId);
    const baseRev = markSystemDirty(
      presetId,
      presetBase.id === existingTarget?.id ? existingTarget?.revision : 1,
      presetBase.id,
    );

    const fresh: CharacterSheetState = {
      ...presetBase,
      revision: baseRev,
    };
    setWorkspace((prevWs) => ({
      activeSystemId: presetId,
      sheetsBySystem: {
        ...prevWs.sheetsBySystem,
        [presetId]: fresh,
      },
    }));
    setActiveTab('geral');
    setShowRelationshipMap(false);
    setSearchQuery('');
    setMobileSidebarOpen(false);
    setHomeRulesOpen(false);
    setActiveView('sheet');
    dismissMobileRollToast();
    if (presetId === 'blank' && fresh.cards.length === 0) {
      setMode('edicao');
    } else {
      setMode('jogo');
    }
    triggerFlash(t.t('app.presetLoaded'));
  };

  const handleAwardXp = (delta: number, reason: string): { ok: boolean; error?: string } => {
    const entryId = `xp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    let outcome: { ok: boolean; error?: string } = { ok: true };
    setSheet((prev) => {
      const res = awardXp(prev, delta, reason, nowTimeString(), entryId, language);
      outcome = { ok: res.ok, error: res.error };
      return res.ok ? res.sheet : prev;
    });
    if (outcome.ok) {
      triggerFlash(
        t.t('app.xpAwarded', { delta: delta > 0 ? `+${delta}` : String(delta) }),
      );
    }
    return outcome;
  };

  const handleUpgradeTrait = (fieldId: string) => {
    const entryId = `xp_upg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    let flashText: string | null = null;
    setSheet((prev) => {
      const res = upgradeTraitWithXp(prev, fieldId, nowTimeString(), entryId, language);
      if (!res.ok || !res.trait) {
        flashText = t.t('app.xpError', {
          error: res.error ?? t.t('app.xpUpgradeFailed'),
        });
        return prev;
      }
      flashText = `// XP: ${res.trait.label} ${res.trait.currentValue} → ${res.trait.nextValue} (-${res.trait.cost} XP)`;
      return res.sheet;
    });
    if (flashText) triggerFlash(flashText);
  };

  const handleBuySpecialty = (
    skillFieldId: string,
    focus: string,
  ): { ok: boolean; error?: string } => {
    const entryId = `xp_spec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    let result: { ok: boolean; error?: string } = { ok: true };
    setSheet((prev) => {
      const res = buySpecialtyWithXp(prev, skillFieldId, focus, nowTimeString(), entryId, language);
      if (!res.ok) {
        result = { ok: false, error: res.error };
        return prev;
      }
      return res.sheet;
    });
    if (result.ok) {
      triggerFlash(t.t('app.xpSpecFlash', { focus, cost: 3 }));
    }
    return result;
  };

  const handleBuyBackground = (
    label: string,
    customCost?: number,
  ): { ok: boolean; error?: string } => {
    const entryId = `xp_bg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    let result: { ok: boolean; error?: string } = { ok: true };
    setSheet((prev) => {
      const res = buyBackgroundWithXp(prev, label, nowTimeString(), entryId, customCost, language);
      if (!res.ok) {
        result = { ok: false, error: res.error };
        return prev;
      }
      return res.sheet;
    });
    if (result.ok) {
      triggerFlash(
        t.t('app.xpBackgroundFlash', {
          label: label.toUpperCase(),
          cost: customCost ?? 3,
        }),
      );
    }
    return result;
  };

  const runCatalogPurchase = (
    prefix: string,
    executor: (
      prev: CharacterSheetState,
      timestamp: string,
      entryId: string,
    ) => { ok: boolean; sheet: CharacterSheetState; cost?: number; label?: string; error?: string },
  ): { ok: boolean; error?: string } => {
    const entryId = `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const res = executor(sheet, nowTimeString(), entryId);
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    setSheet(() => res.sheet);
    triggerFlash(
      t.t('app.xpAcquired', {
        label: res.label ?? '',
        cost: res.cost ?? 0,
      }),
    );
    return { ok: true };
  };

  const handleBuyCatalogSkill = (skillIdOrVar: string): { ok: boolean; error?: string } =>
    runCatalogPurchase('xp_skill', (prev, ts, id) =>
      buyCatalogSkillWithXp(prev, skillIdOrVar, ts, id, language),
    );

  const handleBuyCatalogDiscipline = (discIdOrName: string): { ok: boolean; error?: string } =>
    runCatalogPurchase('xp_disc', (prev, ts, id) =>
      buyCatalogDisciplineWithXp(prev, discIdOrName, ts, id, language),
    );

  const handleAddPoolMacro = (macro: WodPoolMacro) => {
    setSheet((prev) => addPoolMacro(prev, macro));
  };

  const handleRemovePoolMacro = (macroId: string) => {
    setSheet((prev) => removePoolMacro(prev, macroId));
  };

  const handleConfirmEndSession = (options: EndOfSessionOptions) => {
    const res = applyEndOfSession(sheet, {
      ...options,
      timestamp: nowTimeString(),
      entryId: `xp_eos_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    });
    let nextSheet = res.sheet;
    if (res.remorseResult) {
      const r = res.remorseResult;
      const breakdown = r.passed
        ? t.t('sidebar.roll.remorsePassBreakdown', { pool: r.pool, dice: r.dice.join(', '), successes: r.successes, humanity: r.nextHumanity })
        : t.t('sidebar.roll.remorseFailBreakdown', { pool: r.pool, dice: r.dice.join(', '), successes: r.successes, prev: r.previousHumanity, next: r.nextHumanity });
      const entry: RollLogEntry = {
        id: `log_remorse_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: nowTimeString(),
        label: t.t('sidebar.roll.remorseLogLabel'),
        total: r.successes,
        formula: `${r.pool}d10 (${t.t('sidebar.roll.remorseBadge')})`,
        breakdown,
        rolls: r.dice,
        difficulty: 6,
        outcome: r.passed ? 'success' : 'failure',
        isPoolRoll: true,
        rulePreset: 'vampire-v5',
        hungerDice: 0,
        isRemorseCheck: true,
        humanityLost: !r.passed,
      };
      playDiceClatter({ diceCount: r.dice.length || 1, isCritical: false, isFumble: !r.passed });
      showMobileToastWithTimeout(entry);
      nextSheet = { ...nextSheet, rollLogs: [entry, ...nextSheet.rollLogs].slice(0, 30) };
      campaignSync.publishRoll(entry);
    }
    setSheet(() => nextSheet);
    setEndSessionOpen(false);
    triggerFlash(t.t('wod.endSession.appliedFlash', { xp: res.xpAwarded, wp: res.willpowerHealed }));
  };

  const handleNpcRoll = (npc: StorytellerNpc, kind: NpcQuickRollKind) => {
    const res = resolveNpcQuickRoll(npc, kind);
    const pool = res.kind === 'physical' ? npc.physicalPool : res.kind === 'social' ? npc.socialPool : npc.mentalPool;
    const poolLabel = t.t(res.labelKey as Parameters<typeof t.t>[0], { pool });
    const isD20Check = !res.isPoolRoll && res.formula.startsWith('1d20') && res.rolls.length > 0;
    const entry: RollLogEntry = {
      id: `log_npc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: nowTimeString(),
      label: `${npc.name} · ${poolLabel}`.slice(0, 120),
      total: res.total,
      formula: res.formula.slice(0, 256),
      breakdown: res.breakdown.slice(0, 512),
      rolls: res.rolls,
      ...(res.difficulty !== undefined ? { difficulty: res.difficulty } : {}),
      ...(res.outcome !== undefined ? { outcome: res.outcome } : {}),
      ...(res.status !== undefined ? { status: res.status } : {}),
      ...(res.margin !== undefined ? { margin: res.margin } : {}),
      isCritical: res.isCritical,
      isFumble: res.isFumble,
      isPoolRoll: res.isPoolRoll,
      ...(res.rulePreset !== undefined ? { rulePreset: res.rulePreset } : {}),
      ...(res.rulePreset === 'vampire-v5' ? { hungerDice: 0 } : {}),
      ...(isD20Check ? { d20Mode: 'normal' as const, d20Dice: res.rolls, d20Kept: res.rolls[0] } : {}),
      ...(res.critPairsCount !== undefined ? { critPairsCount: res.critPairsCount } : {}),
    };
    playDiceClatter({ diceCount: res.rolls.length || 1, isCritical: res.isCritical, isFumble: res.isFumble });
    showMobileToastWithTimeout(entry);
    setSheet((prev) => ({ ...prev, rollLogs: [entry, ...prev.rollLogs].slice(0, 30) }));
    campaignSync.publishRoll(entry);
    triggerFlash(
      t.t(res.isPoolRoll ? 'storyteller.npc.rolledFlash' : 'storyteller.npc.rolledNumericFlash', {
        name: npc.name,
        pool: poolLabel,
        total: res.total,
      }),
    );
    return { total: res.total, rolls: res.rolls };
  };

  const handleSendNpcToVtt = async (npc: StorytellerNpc): Promise<boolean> => {
    try {
      const [{ npcToVttToken }, { loadLocalVttScene, makeVttUuid, saveLocalVttScene }, { addToken, createVttScene }] =
        await Promise.all([
          import('./core/storytellerNpcs'),
          import('./core/vtt/vttLocalStore'),
          import('./core/vtt/vttSceneModel'),
        ]);
      const currentScene = (await loadLocalVttScene()) ?? createVttScene();
      const idx = currentScene.tokens.length;
      const coords = {
        x: currentScene.gridSize * (2 + (idx % 6)),
        y: currentScene.gridSize * (2 + Math.floor(idx / 6)),
      };
      const token = npcToVttToken(npc, coords);
      const nextScene = addToken(currentScene, token);
      const localAdded = nextScene.tokens.some((tok) => tok.id === token.id);
      const localSaved = localAdded && (await saveLocalVttScene(nextScene));
      let ok = localSaved;
      if (localSaved && activeCampaignId && isOnlineConfigured() && campaignSync.campaignRole === 'gm') {
        const { createVttService } = await import('./core/vtt/vttService');
        const vttSvc = createVttService();
        const scenesRes = await vttSvc.listScenes(activeCampaignId);
        const targetScene = scenesRes.ok ? (scenesRes.data.find((s) => s.isActive) ?? scenesRes.data[0]) : undefined;
        const remoteToken = npcToVttToken(npc, coords, { tokenId: makeVttUuid() });
        const upsertRes = targetScene ? await vttSvc.upsertToken(activeCampaignId, targetScene.id, remoteToken) : { ok: false };
        ok = Boolean(localSaved && upsertRes.ok);
      }
      triggerFlash(t.t(ok ? 'storyteller.npc.sentVttFlash' : 'storyteller.npc.sentVttError', { name: npc.name }));
      return ok;
    } catch {
      triggerFlash(t.t('storyteller.npc.sentVttError', { name: npc.name }));
      return false;
    }
  };

  const handleBuyCatalogAdvantage = (
    advIdOrName: string,
    customCost?: number,
  ): { ok: boolean; error?: string } =>
    runCatalogPurchase('xp_adv', (prev, ts, id) =>
      buyCatalogAdvantageWithXp(prev, advIdOrName, ts, id, language, customCost),
    );

  const handleUndoLastUpgrade = () => {
    let flashText: string | null = null;
    setSheet((prev) => {
      const res = undoLastUpgrade(prev, language);
      if (!res.ok) {
        flashText = `// XP: ${res.error ?? t.t('app.xpNothingToUndo')}`;
        return prev;
      }
      flashText = t.t('app.xpReverted', { label: res.revertedLabel ?? '' });
      return res.sheet;
    });
    if (flashText) triggerFlash(flashText);
  };

  const availableXp = useMemo(() => getAvailableXp(sheet.xp), [sheet.xp]);

  const handleChangePrintStyle = (newStyle: PaperPrintStyle) => {
    setPrintStyle(newStyle);
    persistPaperPrintStyle(newStyle);
  };

  const handlePrintPdf = (styleOverride?: PaperPrintStyle) => {
    void flushLocalPersistence();
    const targetStyle = styleOverride ?? printStyle;
    if (styleOverride && styleOverride !== printStyle) {
      setPrintStyle(styleOverride);
      persistPaperPrintStyle(styleOverride);
    }
    const res = printActiveSheetView(sheet, activeTab, {
      lang: language,
      printStyle: targetStyle,
    });
    if (!res.ok && res.error) {
      triggerFlash(t.t('app.pdfError', { error: res.error }));
    } else {
      triggerFlash(t.t('app.pdfReady', { title: res.documentTitle }));
    }
  };

  const handlePrintPdfRef = useRef(handlePrintPdf);
  handlePrintPdfRef.current = handlePrintPdf;

  useEffect(() => {
    if (activeView !== 'sheet') return;
    const handlePrintShortcut = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229 || e.repeat) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        handlePrintPdfRef.current();
      }
    };
    window.addEventListener('keydown', handlePrintShortcut);
    return () => window.removeEventListener('keydown', handlePrintShortcut);
  }, [activeView]);

  useFocusTrap(
    homeRulesOpen,
    homeRulesDrawerRef,
    () => setHomeRulesOpen(false),
    homeRulesCloseBtnRef,
  );

  const openMobileSidebarTab = (tab: 'logs' | 'rules') => {
    setMobileSidebarTab(tab);
    setMobileSidebarTabSeq((n) => n + 1);
    setMobileSidebarOpen(true);
  };

  const renderBentoCard = (entry: (typeof filteredCards)[number]) => (
    <BentoCard
      key={entry.card.id}
      card={entry.card}
      displayFields={entry.matchedFields}
      filteredInfo={
        entry.isFiltered
          ? { shown: entry.matchedFields.length, total: entry.totalFieldCount }
          : undefined
      }
      mode={mode}
      systemId={activeSystemId}
      rulePreset={rulePreset}
      adapter={systemAdapter}
      clan={sheetClan}
      woundPenalty={effectiveWoundPenalty}
      bloodPool={bloodPool}
      virtues={virtues}
      bloodSurge={bloodSurge}
      bloodSurgeBonus={bloodSurgeBonus}
      bloodPotency={bloodPotency}
      lastSoakTotal={lastSoakTotal}
      canWillpowerSurge={Boolean(latestEligibleV5Roll)}
      v5WillpowerState={v5WillpowerState}
      evaluation={evaluation}
      t={t.cards}
      onChangeValue={(fid, val) =>
        setSheet((prev) => {
          const next = updateFieldValue(prev, fid, val);
          if (systemAdapter.id === 'dnd5e' && (fid === 'f_nivel' || prev.cards.some((c) => c.fields.some((f) => f.id === fid && f.key.trim().toLowerCase() === 'level')))) {
            const lvl = Math.max(1, Math.min(20, Math.round(Number(val) || 1)));
            const base = normalizeDnd5eState(next.dnd5eState, { level: lvl });
            return { ...next, dnd5eState: { ...base, level: lvl } };
          }
          return next;
        })
      }
      dnd5eContext={dnd5eContext}
      cyberpunkContext={cyberpunkContext}
      onCastDnd5eGrimoireItem={handleCastDnd5eGrimoireItem}
      onAddDnd5eGrimoireRow={handleAddDnd5eGrimoireRow}
      onAdjustResource={(fid, delta) =>
        setSheet((prev) => adjustResourceValue(prev, fid, delta))
      }
      onAdjustHealthDamage={(fid, dmgType, delta) =>
        setSheet((prev) => adjustHealthDamage(prev, fid, dmgType, delta))
      }
      onCycleV20HealthCell={(fid, idx) =>
        setSheet((prev) => cycleV20HealthCell(prev, fid, idx))
      }
      onAdjustV20HealthDamage={(fid, dmgType, delta) =>
        setSheet((prev) => adjustV20HealthDamage(prev, fid, dmgType, delta))
      }
      onAdjustV5HealthDamage={(fid, dmgType, delta) =>
        setSheet((prev) => adjustV5HealthDamage(prev, fid, dmgType, delta))
      }
      onAdjustV5WillpowerDamage={handleAdjustV5WillpowerDamage}
      onAdjustHumanityStains={handleAdjustHumanityStains}
      onTriggerRemorseCheck={handleTriggerRemorseCheck}
      onTriggerFrenzyRoll={handleTriggerFrenzyRoll}
      onApplyV5SuperficialHalving={(fid, rawDmg) =>
        setSheet((prev) => applyV5SuperficialHalving(prev, fid, rawDmg).sheet)
      }
      onMendSuperficialWithRouse={handleMendSuperficialWithRouse}
      onAdjustBloodPool={(delta) =>
        setSheet((prev) => adjustSheetBloodPool(prev, delta))
      }
      onSetBloodPool={(nextVal) =>
        setSheet((prev) => adjustSheetBloodPool(prev, nextVal, true))
      }
      onUpdateVirtue={(virtueKey, nextVal) =>
        setSheet((prev) => updateSheetVirtue(prev, virtueKey, nextVal))
      }
      onRouseCheck={handleRouseCheck}
      onSpendPowerBlood={handleSpendPowerBlood}
      onToggleBloodSurge={() =>
        setSheet((prev) => toggleSheetBloodSurge(prev))
      }
      onTriggerWillpowerSurge={handleTriggerWillpowerSurge}
      onRoll={(field) => handleFieldRoll(field, handleDnd5eD20Roll)}
      onAddRow={(fid) =>
        setSheet((prev) =>
          addRepeatableRow(
            prev,
            fid,
            `r_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 4)}`,
          ),
        )
      }
      onUpdateRow={(fid, rid, col, val) =>
        setSheet((prev) => updateRepeatableRow(prev, fid, rid, col, val))
      }
      onRemoveRow={(fid, rid) =>
        setSheet((prev) => removeRepeatableRow(prev, fid, rid))
      }
      onUpdateSchema={(fid, patch) =>
        setSheet((prev) => updateFieldSchema(prev, fid, patch))
      }
      onRemoveField={(cid, fid) =>
        setSheet((prev) => removeFieldFromCard(prev, cid, fid))
      }
      onAddField={handleAddField}
      onUpdateCard={(cid, patch) =>
        setSheet((prev) => updateCardSchema(prev, cid, patch))
      }
      onRemoveCard={(cid) => {
        setSheet((prev) => removeCardFromSheet(prev, cid));
        triggerFlash(t.t('app.cardRemoved'));
      }}
      touchstones={sheet.touchstones ?? []}
      meritsFlaws={sheet.meritsFlaws ?? []}
      havens={sheet.havens ?? []}
      searchQuery={searchQuery}
      onAddTouchstone={(entry) => setSheet((prev) => addTouchstone(prev, entry))}
      onUpdateTouchstone={(id, patch) => setSheet((prev) => updateTouchstone(prev, id, patch))}
      onRemoveTouchstone={(id) => setSheet((prev) => removeTouchstone(prev, id))}
      onAddMeritFlaw={(entry) => setSheet((prev) => addMeritFlaw(prev, entry))}
      onUpdateMeritFlaw={(id, patch) => setSheet((prev) => updateMeritFlaw(prev, id, patch))}
      onRemoveMeritFlaw={(id) => setSheet((prev) => removeMeritFlaw(prev, id))}
      onAddHaven={(entry) => setSheet((prev) => addHaven(prev, entry))}
      onUpdateHaven={(id, patch) => setSheet((prev) => updateHaven(prev, id, patch))}
      onRemoveHaven={(id) => setSheet((prev) => removeHaven(prev, id))}
    />
  );

  return (
    <div className="app-screen-root print-shell h-[100dvh] lg:h-screen print:h-auto flex flex-col bg-[var(--bg-base)] text-[var(--text-primary)] overflow-hidden print:overflow-visible">
      <TopBar
        systemCode={sheet.systemCode}
        activeSystemId={activeSystemId}
        sheetName={sheet.characterName}
        mode={mode}
        language={language}
        theme={theme}
        isAudioMuted={isAudioMuted}
        diceAnimationEnabled={diceAnimationEnabled}
        activeView={activeView}
        t={t.topBar}
        onGoHome={() => {
          setMobileSidebarOpen(false);
          setHomeRulesOpen(false);
          setShowRelationshipMap(false);
          setEndSessionOpen(false);
          setActiveView('home');
        }}
        onGoOnline={() => {
          setMobileSidebarOpen(false);
          setHomeRulesOpen(false);
          setShowRelationshipMap(false);
          setEndSessionOpen(false);
          setActiveView('online');
        }}
        onGoVtt={() => {
          setMobileSidebarOpen(false);
          setHomeRulesOpen(false);
          setShowRelationshipMap(false);
          setEndSessionOpen(false);
          setActiveView('vtt');
        }}
        onGoStoryteller={() => {
          setMobileSidebarOpen(false);
          setHomeRulesOpen(false);
          setShowRelationshipMap(false);
          setEndSessionOpen(false);
          setActiveView('storyteller');
        }}
        onChangeSystemCode={(systemCode) => setSheet((prev) => ({ ...prev, systemCode }))}
        onSwitchSystem={handleSwitchSystem}
        onChangeLanguage={onChangeLanguage}
        onChangeTheme={onChangeTheme}
        onToggleAudioMute={handleToggleAudioMute}
        onToggleDiceAnimation={onToggleDiceAnimation}
        onModeChange={setMode}
        onNewSheet={handleNewSheet}
        onOpenModal={() => setModalMode('open')}
        onSaveModal={() => setModalMode('save')}
        printStyle={printStyle}
        onChangePrintStyle={handleChangePrintStyle}
        onPrintPdf={handlePrintPdf}
      />

      {activeView === 'home' ? (
        <>
          <main className="print-main cyber-grid-canvas flex-1 p-3 sm:p-6 overflow-y-auto min-h-0">
            <HomeView
              sheets={homeSheets}
              activeSheet={activeHomeSheet}
              systems={homeSystems}
              language={language}
              onContinueSheet={() => {
                setHomeRulesOpen(false);
                setActiveView('sheet');
              }}
              onSelectSheet={(id) => void handleSelectHomeSheet(id)}
              onNewSheet={handleNewSheet}
              onDuplicateSheet={(id) => void handleDuplicateHomeSheet(id)}
              onDeleteSheet={(id) => void handleDeleteHomeSheet(id)}
              onOpenImportExport={() => setModalMode('open')}
              onOpenRules={() => setHomeRulesOpen(true)}
            />
          </main>

          {homeRulesOpen && (
            <div
              className="no-print print:hidden fixed inset-0 z-40 flex justify-end bg-[var(--overlay-backdrop)]"
              role="presentation"
              onClick={(e) => {
                if (e.target === e.currentTarget) {
                  setHomeRulesOpen(false);
                }
              }}
            >
              <aside
                ref={homeRulesDrawerRef}
                role="dialog"
                aria-modal="true"
                aria-label={t.sidebar.rulesTab}
                data-testid="home-rules-drawer"
                className="mobile-drawer-panel overscroll-contain w-[min(94vw,400px)] bg-[var(--bg-card)] border-l-[length:var(--border-width)] border-[var(--border-color)] shadow-[var(--shadow-drawer)] flex flex-col min-h-0"
              >
                <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[var(--bg-strip)] border-b-[length:var(--border-width)] border-[var(--border-color)] shrink-0">
                  <span className="font-mono-tech text-[11px] font-bold tracking-wider uppercase text-[var(--accent-wine)]">
                    {t.t('sidebar.rulesDrawerTitle')}
                  </span>
                  <button
                    ref={homeRulesCloseBtnRef}
                    type="button"
                    aria-label={t.t('sidebar.closeRulesAria')}
                    onClick={() => setHomeRulesOpen(false)}
                    className="cyber-btn-outline mobile-touch-stepper w-8 h-8 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
                <Suspense fallback={<LazySectionFallback label={t.t('app.loadingWorkspace')} />}>
                  <RulesSearchPanel
                    systemId={activeSystemId}
                    systemName={sheet.systemName}
                    language={language}
                    t={t.sidebar}
                  />
                </Suspense>
              </aside>
            </div>
          )}
        </>
      ) : activeView === 'online' ? (
        <Suspense fallback={<LazySectionFallback label={t.t('online.loading')} />}>
          <OnlineLobbyView
            activeSheet={sheet}
            activeSystemId={activeSystemId}
            activeCampaignId={activeCampaignId}
            onSelectCampaignId={setActiveCampaignId}
            onOpenPartySheet={async (record: CampaignSheetRecord, _readOnly: boolean) => {
              await flushLocalPersistence();
              const normalized = withSafeXpState({ ...record.payload, id: record.sheetId });
              const sysId = detectSystemId(normalized);
              setWorkspace((prevWs) => ({
                activeSystemId: sysId,
                sheetsBySystem: { ...prevWs.sheetsBySystem, [sysId]: normalized },
              }));
              campaignSync.trackSheetRecord({ ...record, payload: normalized });
              setActiveTab('geral');
              setShowRelationshipMap(false);
              setMode('jogo');
              setActiveView('sheet');
              triggerFlash(t.t('online.sheetOpenedFlash', { name: normalized.characterName }));
            }}
            onBackToSheet={() => setActiveView('sheet')}
            onFlash={triggerFlash}
            t={t.t}
          />
        </Suspense>
      ) : activeView === 'vtt' ? (
        <Suspense fallback={<LazySectionFallback label={t.t('vtt.loading')} />}>
          <VttBoardView
            activeSheet={sheet}
            theme={theme}
            t={t.t}
            activeCampaignId={activeCampaignId}
            campaignRole={campaignSync.campaignRole}
            onBackToSheet={() => setActiveView('sheet')}
            onFlash={triggerFlash}
          />
        </Suspense>
      ) : activeView === 'storyteller' ? (
        <Suspense fallback={<LazySectionFallback label={t.t('storyteller.loading')} />}>
          <StorytellerNpcView
            t={t.t}
            activeSystem={systemAdapter.id}
            activeRulePreset={rulePreset}
            onBackToSheet={() => setActiveView('sheet')}
            onNpcRoll={handleNpcRoll}
            onSendNpcToVtt={handleSendNpcToVtt}
          />
        </Suspense>
      ) : (
        <>
          <div className="flex-1 flex flex-col lg:flex-row min-h-0">
            <main className="print-main cyber-grid-canvas flex-1 p-3 sm:p-6 overflow-y-auto min-h-0">
              <div className="max-w-[1140px] mx-auto">
            {campaignSync.conflict && (
              <div
                role="alert"
                data-testid="online-conflict-banner"
                className="no-print print:hidden online-card mb-3 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="online-section-title">{t.t('online.conflictTitle')}</p>
                  <p className="font-mono-tech text-xs text-[var(--text-primary)]">
                    {t.t('online.conflictBody', {
                      local: campaignSync.conflict.localRevision,
                      remote: campaignSync.conflict.remoteRevision,
                    })}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="online-btn online-btn--primary"
                    onClick={() => void campaignSync.reloadLatest()}
                  >
                    {t.t('online.conflictReloadBtn')}
                  </button>
                  <button
                    type="button"
                    className="online-btn online-btn--secondary"
                    onClick={() => void campaignSync.keepLocal()}
                  >
                    {t.t('online.conflictKeepLocalBtn')}
                  </button>
                </div>
              </div>
            )}
            <TabNav
              activeTab={activeTab}
              systemId={activeSystemId}
              rulePreset={rulePreset}
              language={language}
              t={t.tabNav}
              onSelectTab={(tab) => {
                setShowRelationshipMap(false);
                setActiveTab(tab);
              }}
              onSelectRulePreset={handleSelectRulePreset}
              supportsRelationshipMap={canShowRelationshipMap}
              isRelationshipMapOpen={isRelationshipMapOpen}
              onToggleRelationshipMap={() => setShowRelationshipMap((prev) => !prev)}
              characterName={sheet.characterName}
              mode={mode}
              onChangeCharacterName={(characterName) =>
                setSheet((prev) => ({ ...prev, characterName }))
              }
            />

            {isRelationshipMapOpen ? (
              <Suspense fallback={<LazySectionFallback label={t.t('wod.relMap.loading')} />}>
                <WodRelationshipMapView
                  sheet={sheet}
                  theme={theme}
                  t={t.t}
                  onUpdateSheet={(updater) => setSheet((prev) => updater(prev))}
                  onBackToSheet={() => setShowRelationshipMap(false)}
                  onFlash={triggerFlash}
                />
              </Suspense>
            ) : (
            <div
              role="tabpanel"
              id={`sheet-tabpanel-${activeTab}`}
              aria-labelledby={`sheet-tab-${activeTab}`}
            >
              {activeTab !== 'xp' && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex-1 min-w-[220px]">
                    <SheetSearchBar
                      query={searchQuery}
                      onChangeQuery={setSearchQuery}
                      matchedFieldCount={matchedFieldCount}
                      matchedCardCount={filteredCards.length}
                      t={t.searchBar}
                    />
                  </div>
                  {systemAdapter.capabilities.supportsD20Advantage && mode === 'jogo' && (
                    <div
                      role="group"
                      aria-label={t.t('dnd5e.rollModeGroupAria')}
                      data-testid="dnd5e-roll-mode-bar"
                      className="dnd5e-roll-mode-bar no-print print:hidden flex items-center gap-1 p-1 mb-4 border-[length:var(--border-width)] border-[var(--border-color)] rounded-[var(--radius-card)] bg-[var(--bg-card)] shadow-[var(--shadow-btn)] shrink-0"
                    >
                      {([
                        ['disadvantage', t.t('dnd5e.rollModeDis')],
                        ['normal', t.t('dnd5e.rollModeNormal')],
                        ['advantage', t.t('dnd5e.rollModeAdv')],
                      ] as const).map(([modeVal, modeLabel]) => {
                        const active = dnd5eRollMode === modeVal;
                        return (
                          <button
                            key={modeVal}
                            type="button"
                            aria-pressed={active}
                            data-testid={`dnd5e-roll-mode-${modeVal}`}
                            onClick={() => setDnd5eRollMode(modeVal)}
                            className={`dnd5e-roll-mode-btn min-h-[36px] px-2.5 py-1 font-mono-tech text-[10px] font-extrabold uppercase tracking-wider border border-[var(--border-color)] rounded-[var(--radius-pill)] cursor-pointer transition-colors ${
                              active
                                ? 'bg-[var(--accent-primary)] text-[var(--accent-contrast)]'
                                : 'bg-[var(--bg-card-alt)] text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]'
                            }`}
                          >
                            {modeLabel}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'xp' ? (
              <ProgressionWorkspace
                sheet={sheet}
                language={language}
                t={t.t}
                xpT={t.xp}
                onUpdateSheet={(updater) =>
                  setSheet((prev) => touchSheetMetadata(updater(prev)))
                }
                onAppendRollLog={(entry) => {
                  setSheet((prev) => ({
                    ...prev,
                    rollLogs: [entry, ...prev.rollLogs].slice(0, 30),
                  }));
                  showMobileToastWithTimeout(entry);
                }}
                onFlash={triggerFlash}
                onAwardXp={handleAwardXp}
                onUpgradeTrait={handleUpgradeTrait}
                onBuySpecialty={handleBuySpecialty}
                onBuyBackground={handleBuyBackground}
                onBuyCatalogSkill={handleBuyCatalogSkill}
                onBuyCatalogDiscipline={handleBuyCatalogDiscipline}
                onBuyCatalogAdvantage={handleBuyCatalogAdvantage}
                onUndoLastUpgrade={handleUndoLastUpgrade}
                onSelectRulePreset={handleSelectRulePreset}
              />
            ) : (
              <div
                data-bento-layout={useTwoColMasonry ? 'masonry-2col' : 'flat-1col'}
                className={
                  useTwoColMasonry
                    ? 'bento-print-grid bento-masonry-stack'
                    : 'bento-print-grid grid grid-cols-1 gap-4 items-start'
                }
              >
                {searchQuery.trim() && filteredCards.length === 0 ? (
                  <section
                    data-testid="sheet-search-empty"
                    className="bento-card lg:col-span-2 p-6 text-center flex flex-col items-center gap-2 border-dashed"
                  >
                    <p className="font-mono-tech text-xs font-bold uppercase text-[var(--ink-primary)]">
                      {t.searchBar.emptyTitle(searchQuery.trim())}
                    </p>
                    <p className="font-mono-tech text-[11px] text-[var(--ink-muted)]">
                      {t.searchBar.emptyHint}
                    </p>
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="cyber-btn-outline mt-1 px-3 py-1 text-[11px] font-bold uppercase cursor-pointer"
                    >
                      {t.searchBar.clearText}
                    </button>
                  </section>
                ) : useTwoColMasonry ? (
                  segmentedCards.map((segment, segIdx) =>
                    segment.type === 'full' ? (
                      <Fragment
                        key={`bento-full-${segment.items[0]?.originalIndex ?? segIdx}`}
                      >
                        {segment.items.map(({ card: entry }) => renderBentoCard(entry))}
                      </Fragment>
                    ) : (
                      <div
                        key={`bento-cols-${segment.left[0]?.originalIndex ?? segIdx}`}
                        className="bento-columns-row"
                        data-testid={`bento-columns-row-${segIdx}`}
                      >
                        <div className="bento-column" data-testid={`bento-column-left-${segIdx}`}>
                          {segment.left.map(({ card: entry }) => renderBentoCard(entry))}
                        </div>
                        <div className="bento-column" data-testid={`bento-column-right-${segIdx}`}>
                          {segment.right.map(({ card: entry }) => renderBentoCard(entry))}
                        </div>
                      </div>
                    ),
                  )
                ) : (
                  filteredCards.map((entry) => renderBentoCard(entry))
                )}
                {(visibleCards.length === 0 || mode === 'edicao') && (
                  <CustomCardBuilder
                    activeTab={activeTab}
                    isEmptySheet={visibleCards.length === 0}
                    systemId={activeSystemId}
                    rulePreset={rulePreset}
                    existingFieldKeys={Object.keys(evaluation.variables)}
                    availableVariables={evaluation.variables}
                    t={t.customBuilder}
                    onCreateCard={handleCreateCard}
                  />
                )}
              </div>
            )}
            </div>
            )}
            </div>
        </main>

        <Suspense
          fallback={
            <aside
              role="status"
              aria-busy="true"
              aria-live="polite"
              className="hidden lg:flex lg:w-[320px] xl:w-[360px] shrink-0 p-4 bg-[var(--bg-card)] text-[var(--ink-muted)] border-l-[length:var(--border-width)] border-[var(--border-color)] font-mono-tech text-[11px] uppercase tracking-wider"
            >
              {t.t('app.loadingWorkspace')}
            </aside>
          }
        >
          <RollLogSidebar
            logs={campaignSync.isLive ? campaignSync.mergedLogs : sheet.rollLogs}
            sheet={sheet}
            systemId={activeSystemId}
            rulePreset={rulePreset}
            systemName={sheet.systemName}
            language={language}
            woundPenalty={woundPenalty}
            isWillpowerImpaired={isWillpowerImpaired}
            bloodPotency={bloodPotency}
            bloodSurge={bloodSurge}
            bloodSurgeBonus={bloodSurgeBonus}
            currentWillpower={currentWillpower}
            currentHunger={Math.max(0, Math.min(5, Math.round(evaluation.variables.hunger ?? 0)))}
            t={t.sidebar}
            rerollArmedLogId={rerollArmedLogId}
            canWillpowerReroll={canV5WillpowerReroll || Boolean(rerollArmedLogId)}
            onArmWillpowerReroll={handleArmWillpowerReroll}
            onWillpowerReroll={handleConfirmWillpowerReroll}
            onCancelReroll={handleCancelWillpowerReroll}
            onRollComposedPool={handleComposedPoolRoll}
            onAddPoolMacro={handleAddPoolMacro}
            onRemovePoolMacro={handleRemovePoolMacro}
            onOpenEndSession={isOfficialWod ? () => setEndSessionOpen(true) : undefined}
            requestedTab={mobileSidebarTab}
            requestedTabSeq={mobileSidebarTabSeq}
            isMobileOpen={mobileSidebarOpen}
            onCloseMobile={() => setMobileSidebarOpen(false)}
            onQuickRoll={(expr) =>
              appendRollLog(t.t('app.quickRollLabel', { expr: expr.toUpperCase() }), expr)
            }
            onClearLogs={() => {
              handleClearRollLogs();
              campaignSync.clearLiveRolls();
            }}
            isOnlineCampaignActive={campaignSync.isLive}
            onlineCampaignRole={campaignSync.campaignRole}
            gmSecretRoll={campaignSync.gmSecretRoll}
            onToggleGmSecretRoll={campaignSync.toggleGmSecretRoll}
            rollMetaById={campaignSync.isLive ? campaignSync.rollMetaById : undefined}
          />
        </Suspense>
      </div>

      <div className="no-print print:hidden relative shrink-0 mobile-bottom-dock bg-[var(--bg-card)] border-t-[length:var(--border-width)] border-[var(--border-color)] lg:border-t-0 lg:bg-transparent">
        {mobileRollToast && (
          <div
            role="status"
            aria-live="polite"
            data-testid="mobile-roll-toast"
            className="mobile-roll-toast lg:hidden absolute bottom-full mb-2 z-30 flex flex-col gap-2 px-3 py-2.5 max-h-[70dvh] overflow-y-auto bg-[var(--bg-card)] border-[length:var(--border-width)] border-[var(--border-color)] rounded-[var(--radius-card)] shadow-[var(--shadow-card)]"
          >
            <div className="flex items-start justify-between gap-2 min-w-0">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <span
                  data-testid="mobile-roll-toast-total"
                  className="font-display text-2xl font-extrabold leading-none text-[var(--ink-primary)] tabular-nums shrink-0"
                >
                  {mobileRollToast.total}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span className="font-mono-tech text-[10px] font-bold uppercase text-[var(--ink-primary)] truncate">
                      {localizeFieldRollLabel({ label: mobileRollToast.label }, language)}
                    </span>
                    {(() => {
                      if (mobileRollToast.isPoolRoll) {
                        const isV5Toast =
                          mobileRollToast.rulePreset === 'vampire-v5' &&
                          !mobileRollToast.isRouseCheck &&
                          !mobileRollToast.isRemorseCheck;
                        const v5ToastTarget = Math.max(
                          1,
                          Math.min(10, Math.round(mobileRollToast.difficulty ?? 2)),
                        );
                        const v5ToastSucceeded = mobileRollToast.total >= v5ToastTarget;
                        const v5ToastBestial =
                          isV5Toast &&
                          (Boolean(mobileRollToast.bestialFailure) ||
                            (!v5ToastSucceeded &&
                              (mobileRollToast.hungerRolls ?? []).includes(1) &&
                              (mobileRollToast.rolls?.length ?? 0) > 0));
                        const v5ToastMessy =
                          isV5Toast && Boolean(mobileRollToast.messyCritical) && v5ToastSucceeded;
                        const outcome = isV5Toast
                          ? v5ToastBestial
                            ? 'botch'
                            : v5ToastSucceeded
                              ? 'success'
                              : 'failure'
                          : mobileRollToast.outcome ??
                            (mobileRollToast.isFumble
                              ? 'botch'
                              : mobileRollToast.total > 0
                                ? 'success'
                                : 'failure');
                        if (mobileRollToast.isRemorseCheck) {
                          return (
                            <>
                              <span className="roll-badge-remorse text-[9px] font-extrabold px-1.5 py-0.5 rounded-[var(--radius-pill)] uppercase shrink-0">
                                {t.t('sidebar.roll.remorseBadge')}
                              </span>
                              <span
                                data-testid="mobile-roll-toast-status"
                                className={`font-mono-tech text-[9px] font-extrabold px-1.5 py-0.5 border rounded-[var(--radius-pill)] uppercase shrink-0 ${
                                  outcome === 'success' && !mobileRollToast.humanityLost
                                    ? 'bg-[var(--accent-primary)] text-[var(--accent-contrast)] border-[var(--border-color)]'
                                    : 'bg-[var(--accent-danger-soft)] text-[var(--accent-danger)] border-[var(--accent-danger)]'
                                }`}
                              >
                                {outcome === 'success' && !mobileRollToast.humanityLost
                                  ? t.t('sidebar.roll.remorsePass')
                                  : t.t('sidebar.roll.remorseFail')}
                              </span>
                            </>
                          );
                        }
                        if (mobileRollToast.isFrenzyRoll) {
                          const resisted = isV5Toast ? v5ToastSucceeded : outcome === 'success';
                          return (
                            <>
                              <span
                                data-testid="mobile-roll-toast-frenzy-badge"
                                className="roll-badge-frenzy text-[9px] font-extrabold px-1.5 py-0.5 rounded-[var(--radius-pill)] uppercase shrink-0"
                              >
                                {mobileRollToast.frenzyKind === 'rotschreck'
                                  ? t.t('sidebar.roll.rotschreckBadge')
                                  : t.t('sidebar.roll.frenzyBadge')}
                              </span>
                              <span
                                data-testid="mobile-roll-toast-status"
                                className={`font-mono-tech text-[9px] font-extrabold px-1.5 py-0.5 border rounded-[var(--radius-pill)] uppercase shrink-0 ${
                                  resisted
                                    ? 'bg-[var(--accent-primary)] text-[var(--accent-contrast)] border-[var(--border-color)]'
                                    : 'bg-[var(--accent-danger-soft)] text-[var(--accent-danger)] border-[var(--accent-danger)]'
                                }`}
                              >
                                {resisted
                                  ? t.t('sidebar.roll.frenzyResisted')
                                  : t.t('sidebar.roll.frenzyFailed')}
                              </span>
                            </>
                          );
                        }
                        if (mobileRollToast.isRouseCheck) {
                          const isBpRouseReroll = Boolean(
                            (mobileRollToast.rerolledIndices?.length ?? 0) > 0,
                          );
                          return (
                            <>
                              <span
                                data-testid="mobile-roll-toast-status"
                                className={`font-mono-tech text-[9px] font-extrabold px-1.5 py-0.5 border rounded-[var(--radius-pill)] uppercase shrink-0 ${
                                  outcome === 'success'
                                    ? 'bg-[var(--accent-primary)] text-[var(--accent-contrast)] border-[var(--border-color)]'
                                    : 'bg-[var(--accent-danger-soft)] text-[var(--accent-danger)] border-[var(--accent-danger)]'
                                }`}
                              >
                                {outcome === 'success'
                                  ? t.t('sidebar.roll.rousePass')
                                  : t.t('sidebar.roll.rouseFail')}
                              </span>
                              {isBpRouseReroll && (
                                <span
                                  data-testid="mobile-roll-toast-bp-reroll-badge"
                                  className="font-mono-tech text-[9px] font-extrabold px-1.5 py-0.5 bg-[var(--accent-cream-badge)] text-[var(--accent-wine)] border border-[var(--accent-wine)] rounded-[var(--radius-pill)] uppercase shrink-0"
                                >
                                  {t.t('sidebar.roll.rouseBpRerollBadge')}
                                </span>
                              )}
                            </>
                          );
                        }
                        if (v5ToastMessy) {
                          return (
                            <span
                              data-testid="mobile-roll-toast-status"
                              className="v5-status-badge--messy text-[9px] font-extrabold px-2 py-0.5 rounded-[var(--radius-pill)] uppercase tracking-wider shrink-0"
                            >
                              {t.t('sidebar.roll.messyCritical')}
                            </span>
                          );
                        }
                        if (v5ToastBestial) {
                          return (
                            <span
                              data-testid="mobile-roll-toast-status"
                              className="v5-status-badge--bestial text-[9px] font-extrabold px-2 py-0.5 rounded-[var(--radius-pill)] uppercase tracking-wider shrink-0"
                            >
                              {t.t('sidebar.roll.bestialFailure')}
                            </span>
                          );
                        }
                        if (outcome === 'botch') {
                          return (
                            <span
                              data-testid="mobile-roll-toast-status"
                              className="font-mono-tech text-[9px] font-extrabold px-1.5 py-0.5 bg-[var(--accent-danger-soft)] text-[var(--accent-danger)] border border-[var(--accent-danger)] rounded-[var(--radius-pill)] uppercase shrink-0"
                            >
                              {t.t('sidebar.roll.botch')}
                            </span>
                          );
                        }
                        if (outcome === 'failure') {
                          return (
                            <span
                              data-testid="mobile-roll-toast-status"
                              className="font-mono-tech text-[9px] font-extrabold px-1.5 py-0.5 bg-[var(--bg-strip)] text-[var(--text-secondary)] border border-[var(--border-color)] rounded-[var(--radius-pill)] uppercase shrink-0"
                            >
                              {t.t('sidebar.roll.failure')}
                            </span>
                          );
                        }
                        return (
                          <span
                            data-testid="mobile-roll-toast-status"
                            className="font-mono-tech text-[9px] font-extrabold px-1.5 py-0.5 bg-[var(--accent-primary)] text-[var(--accent-contrast)] border border-[var(--border-color)] rounded-[var(--radius-pill)] uppercase shrink-0"
                          >
                            {t.t('sidebar.roll.success')}
                          </span>
                        );
                      }
                      if (mobileRollToast.isCritical) {
                        return (
                          <span
                            data-testid="mobile-roll-toast-status"
                            className="font-mono-tech text-[9px] font-extrabold px-1.5 py-0.5 bg-[var(--accent-primary)] text-[var(--accent-contrast)] border border-[var(--border-color)] rounded-[var(--radius-pill)] uppercase shrink-0"
                          >
                            {t.t('sidebar.roll.critShort')}
                          </span>
                        );
                      }
                      if (mobileRollToast.isFumble) {
                        return (
                          <span
                            data-testid="mobile-roll-toast-status"
                            className="font-mono-tech text-[9px] font-extrabold px-1.5 py-0.5 bg-[var(--accent-danger-soft)] text-[var(--accent-danger)] border border-[var(--accent-danger)] rounded-[var(--radius-pill)] uppercase shrink-0"
                          >
                            {t.t('sidebar.roll.fumble1')}
                          </span>
                        );
                      }
                      return null;
                    })()}
                  </div>
                  <div className="font-mono-tech text-[10px] text-[var(--ink-secondary)] truncate">
                    {mobileRollToast.isPoolRoll &&
                    !mobileRollToast.isRemorseCheck &&
                    !mobileRollToast.isRouseCheck
                      ? mobileRollToast.rulePreset === 'vampire-v5' && !mobileRollToast.isRouseCheck
                        ? (() => {
                            const v5T = Math.max(
                              1,
                              Math.min(10, Math.round(mobileRollToast.difficulty ?? 2)),
                            );
                            const v5M =
                              typeof mobileRollToast.margin === 'number'
                                ? mobileRollToast.margin
                                : mobileRollToast.total - v5T;
                            const score = t.t('sidebar.roll.v5Score', {
                              total: mobileRollToast.total,
                              target: v5T,
                            });
                            return `${score}${
                              v5M >= 0
                                ? ` · ${t.t('sidebar.roll.margin', { margin: v5M })}`
                                : ` · ${t.t('sidebar.roll.failure')}`
                            } · ${mobileRollToast.rolls?.length ?? 0}d10 (${t.t('cards.pool.diffMeta')} ${v5T})`;
                          })()
                        : `${mobileRollToast.total} ${
                            mobileRollToast.isSoak
                              ? t.t('sidebar.roll.soaked')
                              : mobileRollToast.total === 1
                                ? t.t('sidebar.roll.sucSingular')
                                : t.t('sidebar.roll.sucPlural')
                          } · ${
                            mobileRollToast.rolls && mobileRollToast.rolls.length > 0
                              ? `${mobileRollToast.rolls.length}d10 (${t.t('cards.pool.diffTn')} ${mobileRollToast.difficulty ?? 6})`
                              : mobileRollToast.formula
                          }`
                      : mobileRollToast.breakdown}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  data-testid="mobile-roll-toast-open-log"
                  onClick={() => {
                    dismissMobileRollToast();
                    openMobileSidebarTab('logs');
                  }}
                  className="cyber-btn-outline min-h-[36px] px-2.5 py-1 text-[10px] font-bold uppercase cursor-pointer"
                >
                  {t.t('statusBar.mobileLogsBtn')}
                </button>
                <button
                  type="button"
                  data-testid="mobile-roll-toast-close"
                  aria-label={t.t('sidebar.closeToastAria')}
                  onClick={dismissMobileRollToast}
                  className="cyber-btn-outline min-h-[36px] min-w-[36px] w-9 h-9 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {mobileRollToast.isPoolRoll &&
              mobileRollToast.rolls &&
              mobileRollToast.rolls.length > 0 && (
                <div className="border-t border-[var(--border-subtle)] pt-1.5">
                  <Suspense fallback={null}>
                    <RollDiceChips
                      entry={mobileRollToast}
                      t={t.sidebar}
                      testIdPrefix="mobile-toast"
                    />
                  </Suspense>
                </div>
              )}

            {mobileRollToast.isPoolRoll &&
              mobileRollToast.rulePreset === 'vampire-v5' &&
              !mobileRollToast.isRouseCheck &&
              !mobileRollToast.isRemorseCheck &&
              !mobileRollToast.isFrenzyRoll &&
              !mobileRollToast.isWillpowerReroll &&
              (mobileRollToast.rolls?.length ?? 0) > (mobileRollToast.hungerDice ?? 0) && (
                <button
                  type="button"
                  data-testid="mobile-toast-reroll-wp-btn"
                  disabled={!canV5WillpowerReroll && !rerollArmedLogId}
                  title={
                    canV5WillpowerReroll || rerollArmedLogId
                      ? t.t('sidebar.roll.rerollWillpower')
                      : t.t('sidebar.roll.wpAllAggravated')
                  }
                  onClick={() => handleArmWillpowerReroll(mobileRollToast.id)}
                  className="cyber-btn-outline min-h-[36px] w-full px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-wider cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-center"
                >
                  {t.t('sidebar.roll.rerollWillpower')}
                </button>
              )}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 lg:block">
          <div className="flex-1 min-w-0">
            <StatusBar
              mode={mode}
              errorCount={evaluation.formulaErrors.length}
              firstError={evaluation.formulaErrors[0]?.error}
              totalCargoWeight={evaluation.totalCargoWeight}
              availableXp={availableXp}
              rollCount={sheet.rollLogs.length}
              flashMessage={flashMessage}
              roomSyncState={roomSyncState}
              persistenceState={persistenceState}
              language={language}
              t={t.statusBar}
              onFlushSave={() => {
                void (async () => {
                  await flushLocalPersistence();
                  await debouncedSaverRef.current?.saveNow(sheet, {
                    activeSheetId: resolveSheetRecordId(sheet),
                    activeSystemId,
                  });
                })();
              }}
              onForceRoomSync={forceRoomSync}
            />
          </div>

          <div className="lg:hidden flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="mobile-dock-rules-btn"
              aria-label={t.sidebar.rulesTab}
              aria-expanded={mobileSidebarOpen && mobileSidebarTab === 'rules'}
              onClick={() => {
                if (mobileSidebarOpen && mobileSidebarTab === 'rules') {
                  setMobileSidebarOpen(false);
                } else {
                  openMobileSidebarTab('rules');
                }
              }}
              className="cyber-btn-outline min-h-[44px] px-2.5 py-1.5 text-[10px] font-bold tracking-wider uppercase flex items-center gap-1 shrink-0 cursor-pointer whitespace-nowrap"
            >
              <span>{t.t('statusBar.mobileRulesBtn')}</span>
            </button>

            <button
              type="button"
              data-testid="mobile-drawer-fab"
              aria-label={`${t.sidebar.rollLogsTab} / ${t.sidebar.rulesTab}`}
              aria-expanded={mobileSidebarOpen && mobileSidebarTab === 'logs'}
              onClick={() => {
                if (mobileSidebarOpen && mobileSidebarTab === 'logs') {
                  setMobileSidebarOpen(false);
                } else {
                  openMobileSidebarTab('logs');
                }
              }}
              className="mobile-drawer-fab cyber-roll-btn min-h-[44px] px-2.5 py-1.5 text-[10px] font-bold tracking-wider uppercase flex items-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap"
            >
              <Dices className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t.t('statusBar.mobileLogsBtn')}</span>
              <span className="px-1.5 py-0.5 bg-[var(--accent-primary)] text-[var(--accent-contrast)] border border-[var(--accent-contrast)]/45 rounded-[var(--radius-pill)] tabular-nums leading-none">
                {sheet.rollLogs.length}
              </span>
            </button>
          </div>
        </div>
      </div>
        </>
      )}

      <SheetModal
        mode={modalMode}
        sheet={sheet}
        activeSystemId={activeSystemId}
        workspaceSheets={allAvailableSheets}
        customTemplates={customTemplates}
        language={language}
        t={t.modal}
        onClose={() => setModalMode(null)}
        onCreateNewSheet={handleCreateNewSheet}
        onCreateWizardSheet={handleCreateWizardSheet}
        onLoadPreset={handleLoadPreset}
        onPrintPdf={handlePrintPdf}
        onFlushSave={flushLocalPersistence}
        onCreateSnapshot={(sheetsToSnap, reason) =>
          sheetsStoreRef.current.createWorkspaceSnapshot(sheetsToSnap, reason)
        }
        onListSnapshots={() => sheetsStoreRef.current.listWorkspaceSnapshots()}
        onImportSheets={async (importedSheets, importMode) => {
          await flushLocalPersistence();
          const nextMap: Partial<Record<SystemId, CharacterSheetState>> = {
            ...workspaceRef.current.sheetsBySystem,
          };
          const existingIds = new Set<string>(
            persistedSheetsRef.current.map((item) => resolveSheetRecordId(item)),
          );
          for (const wsSheet of Object.values(nextMap)) {
            if (wsSheet) existingIds.add(resolveSheetRecordId(wsSheet));
          }
          let lastSystemId: SystemId = workspaceRef.current.activeSystemId;

          for (const rawNext of importedSheets) {
            const normalized = withSafeXpState(rawNext);
            const nextSys = detectSystemId(normalized);
            const baseId = resolveSheetRecordId(normalized);
            const hasExistingInSystem = Boolean(nextMap[nextSys]);
            const resolvedId =
              importMode === 'keep'
                ? resolveKeepImportSheetId(baseId, existingIds)
                : baseId;
            existingIds.add(resolvedId);
            const sheetToPersist: CharacterSheetState = {
              ...normalized,
              id: resolvedId,
            };
            await sheetsStoreRef.current.saveSheet(sheetToPersist);
            if (importMode === 'overwrite' || !hasExistingInSystem) {
              markSystemDirty(nextSys, sheetToPersist.revision, resolvedId);
              nextMap[nextSys] = sheetToPersist;
            }
            lastSystemId = nextSys;
          }

          setWorkspace({
            activeSystemId: lastSystemId,
            sheetsBySystem: nextMap,
          });
          await refreshPersistedSheets();
          setSearchQuery('');
          setHomeRulesOpen(false);
          setShowRelationshipMap(false);
          setActiveView('sheet');
          triggerFlash(t.t('app.jsonImported'));
        }}
        onRestoreSnapshot={async (snapshotId) => {
          await debouncedSaverRef.current?.cancelPendingAndAwait();
          const restored = await sheetsStoreRef.current.restoreWorkspaceSnapshot(snapshotId);
          const restoredMap: Partial<Record<SystemId, CharacterSheetState>> = {};
          for (const item of restored) {
            const normalized = withSafeXpState(item);
            const sysId = detectSystemId(normalized);
            if (!restoredMap[sysId]) {
              restoredMap[sysId] = normalized;
            }
          }
          const nextActiveSys = restoredMap[workspaceRef.current.activeSystemId]
            ? workspaceRef.current.activeSystemId
            : (Object.keys(restoredMap)[0] as SystemId | undefined) ?? 'wod';
          if (!restoredMap[nextActiveSys]) {
            restoredMap[nextActiveSys] = createDefaultSheet();
          }
          for (const [sysId, restoredSheet] of Object.entries(restoredMap)) {
            if (restoredSheet) {
              markSystemDirty(sysId as SystemId, restoredSheet.revision, resolveSheetRecordId(restoredSheet));
            }
          }
          setWorkspace({
            activeSystemId: nextActiveSys,
            sheetsBySystem: restoredMap,
          });
          await refreshPersistedSheets();
          setSearchQuery('');
          setHomeRulesOpen(false);
          setShowRelationshipMap(false);
          setActiveView('sheet');
          triggerFlash(t.t('app.snapshotRestored'));
          return restored;
        }}
        onImportJson={(next) => {
          void flushLocalPersistence();
          const normalized = withSafeXpState(next);
          const nextId = detectSystemId(normalized);
          markSystemDirty(nextId, normalized.revision, resolveSheetRecordId(normalized));
          setWorkspace((prevWs) => ({
            activeSystemId: nextId,
            sheetsBySystem: {
              ...prevWs.sheetsBySystem,
              [nextId]: normalized,
            },
          }));
          void sheetsStoreRef.current.saveSheet(normalized).then(() => refreshPersistedSheets());
          setSearchQuery('');
          setHomeRulesOpen(false);
          setShowRelationshipMap(false);
          setActiveView('sheet');
          triggerFlash(t.t('app.jsonImported'));
        }}
        onSaveLocal={async () => {
          try {
            await flushLocalPersistence();
            await debouncedSaverRef.current?.saveNow(sheet, {
              activeSheetId: resolveSheetRecordId(sheet),
              activeSystemId,
            });
            await refreshPersistedSheets();
            triggerFlash(t.t('app.savedLocal'));
          } catch {
            triggerFlash(t.t('app.saveLocalError'));
          }
        }}
        onSaveCustomTemplate={async (templateName) => {
          try {
            await flushLocalPersistence();
            const saved = await saveCustomTemplate({
              name: templateName,
              sheet,
            });
            setCustomTemplates((prev) => [
              saved,
              ...prev.filter((item) => item.id !== saved.id),
            ]);
            triggerFlash(t.t('app.templateSaved', { name: saved.name }));
          } catch {
            triggerFlash(t.t('app.saveTemplateError'));
          }
        }}
        onLoadCustomTemplate={(template) => {
          void flushLocalPersistence();
          const normalized = withSafeXpState(template.sheet);
          const nextSys = detectSystemId(normalized);
          setWorkspace((prevWs) => ({
            activeSystemId: nextSys,
            sheetsBySystem: {
              ...prevWs.sheetsBySystem,
              [nextSys]: normalized,
            },
          }));
          setActiveTab('geral');
          setSearchQuery('');
          setHomeRulesOpen(false);
          setShowRelationshipMap(false);
          setActiveView('sheet');
          triggerFlash(t.t('app.templateLoaded', { name: template.name }));
        }}
        onDeleteCustomTemplate={async (templateId) => {
          await deleteCustomTemplate(templateId);
          setCustomTemplates((prev) => prev.filter((item) => item.id !== templateId));
        }}
      />
      {isOfficialWod && endSessionOpen && (
        <Suspense fallback={null}>
          <WodEndSessionModal
            isOpen={endSessionOpen}
            sheet={sheet}
            t={t.t}
            onClose={() => setEndSessionOpen(false)}
            onConfirm={handleConfirmEndSession}
          />
        </Suspense>
      )}
      {activeDiceVisualEvent && (
        <Suspense fallback={null}>
          <DiceRollCanvasOverlay
            event={activeDiceVisualEvent}
            theme={theme}
            diceAnimationEnabled={diceAnimationEnabled}
            t={t.t}
            onDismiss={handleDismissDiceOverlay}
          />
        </Suspense>
      )}
      <PwaUpdateBanner language={language} />
    </div>
  );
}
