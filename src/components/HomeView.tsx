import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Copy, FileJson, FolderOpen, Search, Trash2, X } from 'lucide-react';
import { AppLanguage, createTranslator } from '../core/i18n';
import { localizeSystemName } from '../core/presetI18n';

export interface HomeSheetItem {
  id: string;
  name: string;
  systemId: string;
  updatedAt: string;
  xp?: number;
}

export interface HomeSystemItem {
  id: string;
  name: string;
  description: string;
}

export interface HomeViewProps {
  sheets: HomeSheetItem[];
  activeSheet?: HomeSheetItem;
  systems: HomeSystemItem[];
  language?: AppLanguage;
  onContinueSheet: () => void;
  onSelectSheet: (id: string) => void;
  onNewSheet: () => void;
  onDuplicateSheet: (id: string) => void;
  onDeleteSheet: (id: string) => void;
  onOpenImportExport: () => void;
  onOpenRules: () => void;
}

const DATE_LOCALES: Record<AppLanguage, string> = { 'pt-BR': 'pt-BR', en: 'en-US', es: 'es-ES' };
const PILL_BASE = 'home-filter-pill font-mono-tech min-h-[36px] rounded-[var(--radius-control)] border-[1.5px] border-[var(--border-ink)] px-2.5 py-1 text-[11px] font-bold tracking-wider uppercase cursor-pointer';

function formatUpdatedAt(value: string, language: AppLanguage): string {
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return value.trim() || '—';
  try {
    return new Intl.DateTimeFormat(DATE_LOCALES[language], { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(parsed));
  } catch { return value; }
}

function resolveSystemName(systemId: string, systems: HomeSystemItem[], language: AppLanguage): string {
  const found = systems.find((sys) => sys.id === systemId);
  return localizeSystemName(systemId, found ? found.name : '', language) || systemId.toUpperCase();
}

export const HomeView: React.FC<HomeViewProps> = ({
  sheets, activeSheet, systems, language = 'pt-BR',
  onContinueSheet, onSelectSheet, onNewSheet, onDuplicateSheet, onDeleteSheet, onOpenImportExport, onOpenRules,
}) => {
  const t = useMemo(() => createTranslator(language), [language]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSystemFilter, setSelectedSystemFilter] = useState<string>('all');

  const filterSystemOptions = useMemo(() => {
    const seen = new Set<string>();
    return sheets.reduce<Array<{ id: string; label: string }>>((acc, sheet) => {
      if (!seen.has(sheet.systemId)) {
        seen.add(sheet.systemId);
        acc.push({ id: sheet.systemId, label: resolveSystemName(sheet.systemId, systems, language) });
      }
      return acc;
    }, []);
  }, [sheets, systems, language]);

  const effectiveSystemFilter =
    selectedSystemFilter === 'all' || filterSystemOptions.some((opt) => opt.id === selectedSystemFilter)
      ? selectedSystemFilter
      : 'all';
  useEffect(() => {
    if (effectiveSystemFilter !== selectedSystemFilter) setSelectedSystemFilter('all');
  }, [effectiveSystemFilter, selectedSystemFilter]);
  const showSystemFilters = filterSystemOptions.length >= 2;

  const filteredSheets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sheets.filter((item) =>
      (effectiveSystemFilter === 'all' || item.systemId === effectiveSystemFilter) &&
      (q.length === 0 || item.name.toLowerCase().includes(q)));
  }, [sheets, searchQuery, effectiveSystemFilter]);

  const hasActiveFilters = searchQuery.trim().length > 0 || effectiveSystemFilter !== 'all';

  return (
    <div className="home-view-shell mx-auto w-full max-w-[1320px] space-y-4 sm:space-y-5 pb-8">
      {sheets.length > 0 && activeSheet && (
        <section className="bento-card" aria-labelledby="home-active-session-heading">
          <header className="bento-card-header">
            <h2 id="home-active-session-heading" className="font-mono-tech text-sm sm:text-base font-extrabold tracking-wider text-[var(--ink-primary)] uppercase">// {t('home.sessionHeading')}</h2>
          </header>
          <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="min-w-0 space-y-1">
              <h3 className="font-display text-2xl leading-tight font-extrabold tracking-wide text-[var(--ink-primary)] uppercase break-words sm:text-3xl">{activeSheet.name}</h3>
              <p className="font-mono-tech flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium text-[var(--ink-muted)]">
                <span>{resolveSystemName(activeSheet.systemId, systems, language)}</span><span aria-hidden="true">·</span>
                <span className="tabular-nums">{formatUpdatedAt(activeSheet.updatedAt, language)}</span>
                {typeof activeSheet.xp === 'number' && (<><span aria-hidden="true">·</span><span className="tabular-nums font-bold text-[var(--accent-wine)]">{activeSheet.xp} XP</span></>)}
              </p>
            </div>
            <button type="button" onClick={onContinueSheet} className="cyber-roll-btn flex min-h-[44px] w-full shrink-0 items-center justify-center gap-2 px-5 py-2.5 text-xs font-bold tracking-[0.12em] uppercase sm:w-auto cursor-pointer">
              <span>{t('home.continueSheet')}</span>
            </button>
          </div>
        </section>
      )}

      <section className="bento-card" aria-labelledby="home-my-characters-heading">
        <header className="bento-card-header flex-wrap">
          <h2 id="home-my-characters-heading" className="font-mono-tech text-sm sm:text-base font-extrabold tracking-wider text-[var(--ink-primary)] uppercase">// {t('home.myCharsHeading')}</h2>
          {sheets.length > 0 && (
            <span className="font-mono-tech tabular-nums rounded-[var(--radius-sm)] border border-[var(--border-ink)] bg-[var(--bg-card)] px-2 py-0.5 text-[11px] font-bold text-[var(--ink-primary)]">{filteredSheets.length} / {sheets.length}</span>
          )}
        </header>

        <div className="space-y-4 p-4 sm:p-5">
          {sheets.length === 0 ? (
            <div className="home-view-empty flex flex-col items-center justify-center gap-3 rounded-[var(--radius-card)] border-[length:var(--border-width)] border-dashed border-[var(--border-color)] bg-[var(--bg-card-alt)] px-4 py-8 text-center">
              <p className="font-mono-tech text-xs font-bold tracking-wider text-[var(--ink-primary)] uppercase">{t('home.emptyVaultTitle')}</p>
              <p className="max-w-md text-sm text-[var(--ink-secondary)]">{t('home.emptyVaultDesc')}</p>
              <button type="button" data-testid="home-create-first-btn" onClick={onNewSheet} className="cyber-roll-btn inline-flex min-h-[44px] items-center justify-center gap-2 px-5 py-2.5 text-xs font-bold tracking-[0.12em] uppercase cursor-pointer">
                <span>+ {t('home.createFirstSheet')}</span>
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="relative w-full lg:max-w-sm">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]" aria-hidden="true" />
                  <input type="search" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder={t('home.searchPlaceholder')} aria-label={t('home.searchAria')} className="cyber-input home-search-input min-h-[40px] w-full py-2 pr-10 pl-9 text-base sm:text-sm" />
                  {searchQuery.length > 0 && (
                    <button type="button" onClick={() => setSearchQuery('')} aria-label={t('home.clearSearchAria')} className="absolute top-1/2 right-1 flex min-h-[36px] min-w-[36px] -translate-y-1/2 items-center justify-center rounded-[var(--radius-sm)] text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] cursor-pointer">
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {showSystemFilters && (
                  <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('home.filterBySystemAria')}>
                    <button type="button" onClick={() => setSelectedSystemFilter('all')} aria-pressed={effectiveSystemFilter === 'all'} className={`${PILL_BASE} ${effectiveSystemFilter === 'all' ? 'bg-[var(--accent-black)] text-[var(--ink-inverse)]' : 'bg-[var(--bg-card)] text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]'}`}>
                      {t('home.allFilter', { count: sheets.length })}
                    </button>
                    {filterSystemOptions.map((opt) => (
                      <button key={opt.id} type="button" onClick={() => setSelectedSystemFilter(opt.id)} aria-pressed={effectiveSystemFilter === opt.id} className={`${PILL_BASE} ${effectiveSystemFilter === opt.id ? 'bg-[var(--accent-wine)] text-[var(--ink-inverse)]' : 'bg-[var(--bg-card)] text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]'}`}>
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {filteredSheets.length === 0 ? (
                <div className="home-view-empty rounded-[var(--radius-card)] border-[length:var(--border-width)] border-dashed border-[var(--border-color)] bg-[var(--bg-card-alt)] p-6 text-center space-y-3">
                  <p className="font-mono-tech text-xs font-bold tracking-wider text-[var(--ink-primary)] uppercase">{t('home.emptyFilterTitle')}</p>
                  {hasActiveFilters && (
                    <button type="button" onClick={() => { setSearchQuery(''); setSelectedSystemFilter('all'); }} className="cyber-btn-outline inline-flex min-h-[36px] items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-bold tracking-wider uppercase cursor-pointer">
                      <X className="h-3.5 w-3.5" aria-hidden="true" /><span>{t('home.clearFilters')}</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3.5 min-[560px]:grid-cols-2 lg:grid-cols-3">
                  {filteredSheets.map((item) => {
                    const isCurrentActive = activeSheet?.id === item.id;
                    return (
                      <article key={item.id} className={`flex flex-col justify-between gap-3.5 rounded-[var(--radius-card)] border-[length:var(--border-width)] p-4 ${isCurrentActive ? 'border-[var(--accent-primary)] bg-[var(--bg-card-alt)] shadow-[var(--shadow-btn)]' : 'border-[var(--border-color)] bg-[var(--bg-card)]'}`}>
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="font-mono-tech rounded-[var(--radius-sm)] border border-[var(--border-ink)] bg-[var(--accent-cream-badge)] px-2 py-0.5 text-[10px] font-bold tracking-wider text-[var(--ink-primary)] uppercase">
                              {resolveSystemName(item.systemId, systems, language)}
                            </span>
                            {isCurrentActive && (
                              <span className="font-mono-tech rounded-[var(--radius-sm)] border border-[var(--accent-wine)] bg-[var(--accent-wine-soft)] px-2 py-0.5 text-[10px] font-bold tracking-wider text-[var(--accent-wine)] uppercase">
                                {t('home.activeBadge')}
                              </span>
                            )}
                          </div>
                          <h3 className="font-display text-xl leading-tight font-extrabold tracking-wide text-[var(--ink-primary)] uppercase break-words">{item.name}</h3>
                          <p className="font-mono-tech tabular-nums text-[11px] text-[var(--ink-muted)]">{t('home.updatedShort', { date: formatUpdatedAt(item.updatedAt, language) })}</p>
                        </div>
                        <div className="flex flex-wrap gap-2 pt-1">
                          <button type="button" onClick={() => onSelectSheet(item.id)} aria-label={t('home.openSheetAria', { name: item.name })} className="cyber-roll-btn flex min-h-[36px] flex-1 min-w-[82px] items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-bold tracking-wider uppercase cursor-pointer whitespace-nowrap">
                            <FolderOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span>{t('home.openBtn')}</span>
                          </button>
                          <button type="button" onClick={() => onDuplicateSheet(item.id)} aria-label={t('home.duplicateSheetAria', { name: item.name })} className="cyber-btn-outline flex min-h-[36px] flex-1 min-w-[92px] items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-bold tracking-wider uppercase cursor-pointer whitespace-nowrap">
                            <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span>{t('home.duplicateBtn')}</span>
                          </button>
                          <button type="button" onClick={() => onDeleteSheet(item.id)} aria-label={t('home.deleteSheetAria', { name: item.name })} className="font-mono-tech flex min-h-[36px] flex-1 min-w-[86px] items-center justify-center gap-1 rounded-[var(--radius-control)] border-[1.5px] border-[var(--border-ink)] bg-[var(--bg-card)] px-2.5 py-1.5 text-[11px] font-bold tracking-wider text-[var(--accent-danger)] uppercase hover:border-[var(--accent-danger)] hover:bg-[var(--accent-danger-soft)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-wine)] cursor-pointer whitespace-nowrap">
                            <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span>{t('home.deleteBtn')}</span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </section>

      <footer className="flex flex-wrap items-center justify-end gap-2">
        <button type="button" onClick={onOpenImportExport} className="cyber-btn-outline inline-flex min-h-[36px] items-center justify-center gap-2 px-3.5 py-1.5 text-[11px] font-bold tracking-wider uppercase cursor-pointer">
          <FileJson className="h-3.5 w-3.5 text-[var(--accent-wine)]" aria-hidden="true" /><span>{t('home.importBackupBtn')}</span>
        </button>
        <button type="button" onClick={onOpenRules} className="cyber-btn-outline inline-flex min-h-[36px] items-center justify-center gap-2 px-3.5 py-1.5 text-[11px] font-bold tracking-wider uppercase cursor-pointer">
          <BookOpen className="h-3.5 w-3.5 text-[var(--accent-wine)]" aria-hidden="true" /><span>{t('home.rulesPdfBtn')}</span>
        </button>
      </footer>
    </div>
  );
};

export default HomeView;
