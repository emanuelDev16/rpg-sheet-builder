import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Plus, Search, ShieldAlert, X } from 'lucide-react';
import type { TranslateFn, TranslationKey } from '../../core/i18n';
import { nowIsoUtc } from '../../core/sheetTypes';
import {
  createNpcFromTemplate, getNpcArchetypesBySystem, STORYTELLER_NPC_TEMPLATES, type StorytellerNpc,
  type StorytellerNpcArchetype, type StorytellerNpcSystemId, type StorytellerNpcTemplateKey,
} from '../../core/storytellerNpcs';
import { defaultStorytellerNpcStore, type StorytellerNpcStore } from '../../core/storytellerNpcStore';
import { NpcStatblockCard, type NpcPoolKind } from './NpcStatblockCard';

export type NpcSystemFilter = 'all' | 'wod-v5' | 'wod-v20' | 'dnd5e' | 'cyberpunk';

export interface StorytellerNpcViewProps {
  t: TranslateFn;
  onBackToSheet: () => void;
  onNpcRoll: (npc: StorytellerNpc, kind: NpcPoolKind) => { total: number; rolls: number[] } | void;
  onSendNpcToVtt: (npc: StorytellerNpc) => Promise<boolean> | boolean;
  storeOverride?: StorytellerNpcStore;
  activeSystem?: string;
  activeRulePreset?: string;
}

const SYSTEM_FILTERS: readonly { id: NpcSystemFilter; labelKey: TranslationKey }[] = [
  { id: 'all', labelKey: 'storyteller.sysFilter.all' }, { id: 'wod-v5', labelKey: 'storyteller.sysFilter.wodV5' },
  { id: 'wod-v20', labelKey: 'storyteller.sysFilter.wodV20' }, { id: 'dnd5e', labelKey: 'storyteller.sysFilter.dnd5e' },
  { id: 'cyberpunk', labelKey: 'storyteller.sysFilter.cyberpunk' },
];
const ARCHETYPE_FILTERS: readonly ('all' | StorytellerNpcArchetype)[] = [
  'all', 'mortal_security', 'ghoul_retainer', 'vampire_neonate', 'inquisition_hunter', 'custom',
];

function resolveInitialSysFilter(activeSystem?: string, activeRulePreset?: string): NpcSystemFilter {
  const sys = (activeSystem ?? '').toLowerCase(), preset = (activeRulePreset ?? '').toLowerCase();
  if (sys === 'dnd5e' || sys === 'cyberpunk') return sys;
  if (sys === 'wod-v20' || preset.includes('v20')) return 'wod-v20';
  if (sys === 'wod' || sys === 'wod-v5' || preset.includes('v5')) return 'wod-v5';
  return 'all';
}

function makeCustomNpc(name: string, sysFilter: NpcSystemFilter): StorytellerNpc {
  const id = typeof globalThis.crypto?.randomUUID === 'function' ? `npc_${globalThis.crypto.randomUUID()}` : `npc_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const systemId: StorytellerNpcSystemId = sysFilter === 'all' || sysFilter === 'wod-v5' ? 'wod' : sysFilter;
  const isDnd = systemId === 'dnd5e', isCp = systemId === 'cyberpunk';
  return {
    id, name: name.trim().slice(0, 80) || 'Custom NPC', archetype: 'custom', systemId,
    physicalPool: 4, socialPool: 4, mentalPool: 4,
    healthMax: isDnd ? 11 : isCp ? 20 : 6, healthSuperficial: 0, healthAggravated: 0,
    willpowerMax: 5, willpowerSuperficial: 0, difficulty: systemId === 'wod-v20' ? 6 : 3, powers: [], notes: '',
    ...(isDnd ? { systemStats: { dnd5e: { ac: 12, cr: '1/8', initBonus: 0, attackBonus: 2, damageFormula: '1d6' } } } : {}),
    ...(isCp ? { systemStats: { cyberpunk: { ref: 5, sp: 4, combatBase: 10, damageFormula: '2d6' } } } : {}),
    updatedAt: nowIsoUtc(),
  };
}

export const StorytellerNpcView: React.FC<StorytellerNpcViewProps> = ({
  t, onBackToSheet, onNpcRoll, onSendNpcToVtt, storeOverride, activeSystem, activeRulePreset,
}) => {
  const store = storeOverride ?? defaultStorytellerNpcStore;
  const [npcs, setNpcs] = useState<StorytellerNpc[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | StorytellerNpcArchetype>('all');
  const [sysFilter, setSysFilter] = useState<NpcSystemFilter>(() => resolveInitialSysFilter(activeSystem, activeRulePreset));
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void store.list().then((items) => {
      if (cancelled) return;
      setNpcs((prev) => {
        const ids = new Set(prev.map((n) => n.id));
        return [...prev, ...items.filter((n) => !ids.has(n.id))];
      });
    });
    return () => { cancelled = true; };
  }, [store]);

  const persistNewNpc = (npc: StorytellerNpc) => {
    setNpcs((prev) => [npc, ...prev]);
    void store.save(npc).then((ok) => { if (!ok) setNpcs((prev) => prev.filter((item) => item.id !== npc.id)); });
  };
  const handleSpawnTemplate = (archetype: StorytellerNpcTemplateKey) => {
    const tpl = STORYTELLER_NPC_TEMPLATES.find((item) => item.archetype === archetype);
    persistNewNpc(createNpcFromTemplate(archetype, { name: tpl ? t(tpl.labelKey as TranslationKey) : archetype }));
  };
  const handleSpawnCustom = () => persistNewNpc(makeCustomNpc(t('storyteller.npc.archetype.custom'), sysFilter));
  const handleUpdate = (next: StorytellerNpc) => {
    const prevNpc = npcs.find((item) => item.id === next.id);
    setNpcs((prev) => prev.map((item) => (item.id === next.id ? next : item)));
    void store.save(next).then((ok) => { if (!ok && prevNpc) setNpcs((prev) => prev.map((item) => (item.id === next.id ? prevNpc : item))); });
  };
  const handleDelete = (id: string) => { setNpcs((prev) => prev.filter((item) => item.id !== id)); void store.remove(id); };
  const handleRoll = (npc: StorytellerNpc, kind: NpcPoolKind) => {
    const res = onNpcRoll(npc, kind);
    if (res) setStatusMessage(`${npc.name} · ${t('storyteller.npc.lastRollBadge', { total: res.total, dice: res.rolls.join(', ') })}`);
  };
  const handleSendVtt = async (npc: StorytellerNpc) => {
    setSendingId(npc.id);
    try {
      const ok = await onSendNpcToVtt(npc);
      setStatusMessage(t(ok ? 'storyteller.npc.sentVttFlash' : 'storyteller.npc.sentVttError', { name: npc.name }));
    } finally { setSendingId((prev) => (prev === npc.id ? null : prev)); }
  };

  const visibleTemplates = useMemo(() => (sysFilter === 'all' ? STORYTELLER_NPC_TEMPLATES : getNpcArchetypesBySystem(sysFilter)), [sysFilter]);
  const filteredNpcs = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return npcs.filter((item) => (
      (filter === 'all' || item.archetype === filter)
      && (!needle || item.name.toLowerCase().includes(needle) || item.powers.some((p) => p.toLowerCase().includes(needle)) || item.notes.toLowerCase().includes(needle))
    ));
  }, [npcs, query, filter]);

  return (
    <main className="gm-npc-shell" data-testid="storyteller-npc-view">
      <div className="gm-npc-toolbar">
        <div className="flex flex-wrap items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-[var(--accent-wine)] shrink-0" aria-hidden="true" />
          <h1 className="font-mono-tech text-sm sm:text-base font-bold uppercase tracking-wider text-[var(--ink-primary)]">{t('storyteller.heading')}</h1>
          <span data-testid="gm-npc-count" className="gm-npc-pill">{t('storyteller.countBadge', { count: npcs.length })}</span>
        </div>
        <button type="button" data-testid="gm-npc-back-btn" onClick={onBackToSheet} className="gm-npc-btn gm-npc-btn--secondary min-h-[36px] px-3 flex items-center gap-1.5">
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" /><span>{t('storyteller.backToSheet')}</span>
        </button>
      </div>

      <section data-testid="gm-npc-spawn-bar" className="gm-npc-bar flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('storyteller.sysFilter.aria')}>
          <span className="font-mono-tech text-[11px] font-bold uppercase tracking-wider text-[var(--accent-wine)] mr-1">{t('storyteller.quickSpawnLabel')}</span>
          {SYSTEM_FILTERS.map((sf) => (
            <button key={sf.id} type="button" data-testid={`gm-sys-filter-${sf.id}`} aria-pressed={sysFilter === sf.id} onClick={() => setSysFilter(sf.id)}
              className={`gm-npc-btn min-h-[36px] px-2.5 ${sysFilter === sf.id ? 'gm-npc-btn--active' : 'gm-npc-btn--secondary'}`}>{t(sf.labelKey)}</button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {visibleTemplates.map((tpl) => (
            <button key={tpl.archetype} type="button" data-testid={`gm-spawn-${tpl.archetype}`} onClick={() => handleSpawnTemplate(tpl.archetype)}
              className="gm-npc-btn gm-npc-btn--secondary min-h-[36px] px-2.5 flex items-center gap-1">
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /><span>{t(tpl.labelKey as TranslationKey)}</span>
            </button>
          ))}
          <button type="button" data-testid="gm-spawn-custom" onClick={handleSpawnCustom} className="gm-npc-btn gm-npc-btn--active min-h-[36px] px-2.5">{t('storyteller.addCustomBtn')}</button>
        </div>
      </section>

      <div className="gm-npc-bar flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full lg:max-w-xs">
          <label htmlFor="gm-npc-search-input" className="sr-only">{t('storyteller.searchAria')}</label>
          <Search className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 w-3.5 h-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
          <input id="gm-npc-search-input" type="search" data-testid="gm-npc-search" value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder={t('storyteller.searchPlaceholder')} aria-label={t('storyteller.searchAria')} className="gm-npc-input mobile-touch-input w-full min-h-[36px] pl-8 pr-8" />
          {query.length > 0 && (
            <button type="button" onClick={() => setQuery('')} aria-label={t('searchBar.clearAria')}
              className="absolute top-1/2 right-1 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-[var(--ink-muted)] cursor-pointer"><X className="w-3.5 h-3.5" aria-hidden="true" /></button>
          )}
        </div>
        <div role="group" aria-label={t('storyteller.filterAria')} className="flex flex-wrap items-center gap-1.5">
          {ARCHETYPE_FILTERS.map((f) => (
            <button key={f} type="button" data-testid={`gm-filter-${f}`} aria-pressed={filter === f} onClick={() => setFilter(f)}
              className={`gm-npc-btn min-h-[36px] px-2.5 ${filter === f ? 'gm-npc-btn--active' : 'gm-npc-btn--secondary'}`}>
              {f === 'all' ? t('storyteller.filterAll', { count: npcs.length }) : t(`storyteller.npc.archetype.${f}` as TranslationKey)}
            </button>
          ))}
        </div>
      </div>

      {statusMessage && <div role="status" aria-live="polite" data-testid="gm-npc-status" className="gm-npc-status px-3 py-2">{statusMessage}</div>}

      {filteredNpcs.length === 0 ? (
        <section data-testid="gm-npc-empty" className="gm-npc-empty p-6 text-center">
          <p className="font-mono-tech text-xs font-bold uppercase text-[var(--ink-primary)]">{t('storyteller.emptyTitle')}</p>
          <p className="text-xs text-[var(--ink-secondary)] mt-1">{t('storyteller.emptyHint')}</p>
        </section>
      ) : (
        <div className="gm-npc-grid">
          {filteredNpcs.map((npc) => (
            <NpcStatblockCard key={npc.id} npc={npc} t={t} onUpdate={handleUpdate} onDelete={handleDelete}
              onRollPool={handleRoll} onSendToVtt={(target) => void handleSendVtt(target)} sendingVtt={sendingId === npc.id} />
          ))}
        </div>
      )}
    </main>
  );
};

export default StorytellerNpcView;
