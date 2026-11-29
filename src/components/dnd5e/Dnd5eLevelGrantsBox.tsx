import React, { useId, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, Sparkles, Wand2 } from 'lucide-react';
import { formatDnd5eGrimoireRow } from '../../core/catalogs/dnd5e/types';
import { applyDnd5eAsiChoice, DND5E_ASI_MAX_SCORE, DND5E_MAX_LEVEL, type Dnd5eAsiMode, isStandardAsiLevel } from '../../core/dnd5eProgression';
import { DND5E_ABILITIES, type Dnd5eAbilityKey, formatSignedMod, getAbilityModifier } from '../../core/dnd5eRules';
import type { AppLanguage, TranslateFn } from '../../core/i18n';
import type { CharacterSheetState, RepeatableRow } from '../../core/sheetModel';
import { isCatalogItemPresent, normalizeCatalogText, type SystemCatalog, type SystemCatalogItem } from '../../core/systems/catalogTypes';
import { getSystemAdapter } from '../../core/systems/registry';
import { CatalogPickerModal } from '../CatalogPickerModal';
import { buildGrimoireExistingKeys } from './Dnd5eGrimoireTrigger';

export interface Dnd5eLevelGrantsBoxProps {
  sheet: CharacterSheetState; level: number; lang: AppLanguage; t: TranslateFn;
  loadCatalog?: () => Promise<SystemCatalog>;
  onUpdateSheet: (updater: (prev: CharacterSheetState) => CharacterSheetState) => void;
  onFlash?: (msg: string) => void;
}

function findGrimoireField(sheet: CharacterSheetState): { fieldId: string; rows: RepeatableRow[] } | null {
  const byCard = sheet.cards.find((c) => c.id === 'card_grimorio')?.fields.filter((f) => f.kind === 'repeatable') ?? [];
  const byTab = sheet.cards.filter((c) => c.tab === 'magias').flatMap((c) => c.fields.filter((f) => f.kind === 'repeatable'));
  const allRep = sheet.cards.flatMap((c) => c.fields.filter((f) => f.kind === 'repeatable'));
  const match = (list: typeof allRep) => list.find((f) => f.id === 'f_lista_magias' || f.key.trim().toLowerCase() === 'spells') ?? list[0];
  const target = match(byCard) ?? match(byTab) ?? allRep.find((f) => f.id === 'f_lista_magias' || f.key.trim().toLowerCase() === 'spells');
  return target && target.kind === 'repeatable' ? { fieldId: target.id, rows: target.rows ?? [] } : null;
}

function formatGrantRow(item: SystemCatalogItem, lang: AppLanguage, t: TranslateFn): { col1: string; col2: string } {
  if (item.sectionId === 'spells') return formatDnd5eGrimoireRow(item, lang);
  const col1 = item.name[lang]?.trim() || item.name.en;
  const rawCost = item.costLabel?.[lang]?.trim() ?? '';
  if (item.sectionId === 'class_features') {
    return { col1, col2: rawCost ? rawCost.replace(/\b(?:Nv|Lv)\s*(\d+)/gi, 'L$1') : t('dnd5e.grimoire.featureFallbackCol2') };
  }
  const fallback = item.meta?.kind === 'feat' ? t('dnd5e.grimoire.featFallbackCol2') : t('dnd5e.grimoire.traitFallbackCol2');
  return { col1, col2: rawCost || fallback };
}

export const Dnd5eLevelGrantsBox: React.FC<Dnd5eLevelGrantsBoxProps> = ({
  sheet, level, lang, t, loadCatalog, onUpdateSheet, onFlash,
}) => {
  const uid = useId();
  const [asiMode, setAsiMode] = useState<Dnd5eAsiMode>('+2');
  const [primaryAttr, setPrimaryAttr] = useState<Dnd5eAbilityKey>('str');
  const [secondaryAttr, setSecondaryAttr] = useState<Dnd5eAbilityKey>('dex');
  const [picker, setPicker] = useState<{ sectionId: string; filters?: Record<string, string> } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const curLevel = Number.isFinite(level) ? Math.max(1, Math.min(DND5E_MAX_LEVEL, Math.trunc(level))) : 1;
  const showAsi = isStandardAsiLevel(curLevel);
  const catalogLoader = loadCatalog ?? getSystemAdapter(sheet).loadCatalog;

  const scores = useMemo(() => {
    const fields = sheet.cards.flatMap((c) => c.fields);
    return Object.fromEntries(DND5E_ABILITIES.map((ab) => {
      const f = fields.find((fld) => fld.kind === 'number' && (fld.id === ab.fieldId || fld.key.trim().toLowerCase() === ab.fieldKey));
      return [ab.key, typeof f?.value === 'number' && Number.isFinite(f.value) ? Math.trunc(f.value) : 10];
    })) as Record<Dnd5eAbilityKey, number>;
  }, [sheet.cards]);

  const grimoire = useMemo(() => findGrimoireField(sheet), [sheet]);
  const canPickCatalog = Boolean(catalogLoader && grimoire);
  const existingKeys = useMemo(() => buildGrimoireExistingKeys(grimoire?.rows ?? []), [grimoire?.rows]);
  const asiPreview = useMemo(
    () => applyDnd5eAsiChoice(sheet, { mode: asiMode, primaryAttr, secondaryAttr: asiMode === '+1/+1' ? secondaryAttr : undefined }),
    [sheet, asiMode, primaryAttr, secondaryAttr],
  );

  const asiWarning = !asiPreview.applied
    ? asiPreview.reason === 'same_attribute' ? t('dnd5e.grants.errSameAttr')
      : asiPreview.reason === 'already_capped' ? t('dnd5e.grants.errCapped') : null
    : null;

  const notify = (msg: string) => { setFeedback(msg); onFlash?.(msg); };

  const handleApplyAsi = () => {
    if (!asiPreview.applied) return;
    const choice = { mode: asiMode, primaryAttr, secondaryAttr: asiMode === '+1/+1' ? secondaryAttr : undefined };
    onUpdateSheet((prev) => { const res = applyDnd5eAsiChoice(prev, choice); return res.applied ? res.sheet : prev; });
    const summary = asiPreview.changes.map((c) => `${t(`dnd5e.abilityShort.${c.attr}`)} ${c.from}→${c.to}`).join(' · ');
    notify(t('dnd5e.grants.asiApplied', { summary }));
  };

  const appendGrimoireRow = (row: RepeatableRow, dedupByName: boolean): boolean => {
    if (!grimoire) return false;
    const norm = normalizeCatalogText(typeof row.col1 === 'string' ? row.col1 : '');
    onUpdateSheet((prev) => ({
      ...prev,
      cards: prev.cards.map((card) => ({
        ...card,
        fields: card.fields.map((f) => {
          if (f.id !== grimoire.fieldId || f.kind !== 'repeatable') return f;
          const rows = f.rows ?? [];
          const dup = rows.some((r) => r.id === row.id || (dedupByName && norm.length > 0 && typeof r.col1 === 'string' && normalizeCatalogText(r.col1) === norm));
          return dup ? f : { ...f, rows: [...rows, row] };
        }),
      })),
    }));
    return true;
  };

  const handleSelectCatalogItem = (item: SystemCatalogItem) => {
    if (isCatalogItemPresent(item, existingKeys)) return;
    const { col1, col2 } = formatGrantRow(item, lang, t);
    const baseId = `srd_${item.id}`;
    const usedIds = new Set((grimoire?.rows ?? []).map((r) => r.id));
    if (!appendGrimoireRow({ id: usedIds.has(baseId) ? `${baseId}_${Date.now().toString(36)}` : baseId, col1, col2 }, true)) return;
    notify(t('dnd5e.grants.addedToGrimoire', { name: col1 }));
  };

  const handleAddCustomItem = (sectionId: string) => {
    const col1 = sectionId === 'traits_feats' ? t('dnd5e.grimoire.featFallbackCol2')
      : sectionId === 'class_features' ? t('dnd5e.grimoire.featureFallbackCol2') : t('dnd5e.grimoire.unnamedItem');
    const col2 = sectionId === 'class_features' ? `L${curLevel}` : 'CUSTOM';
    if (!appendGrimoireRow({ id: `custom_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, col1, col2 }, false)) return;
    setPicker(null);
    notify(t('dnd5e.grants.addedToGrimoire', { name: col1 }));
  };

  const renderAttrSelect = (id: string, testId: string, label: string, val: Dnd5eAbilityKey, onChange: (k: Dnd5eAbilityKey) => void) => (
    <div className={`${asiMode === '+1/+1' ? 'sm:col-span-4' : 'sm:col-span-8'} flex flex-col gap-1`}>
      <label htmlFor={id} className="font-mono-tech text-[10px] font-bold uppercase text-[var(--ink-secondary)]">{label}</label>
      <select id={id} data-testid={testId} value={val} onChange={(e) => onChange(e.target.value as Dnd5eAbilityKey)} className="dnd5e-grants-select cyber-input px-2.5 py-1.5 font-mono-tech font-bold">
        {DND5E_ABILITIES.map((ab) => {
          const sc = scores[ab.key];
          return <option key={ab.key} value={ab.key}>{t(`dnd5e.ability.${ab.key}`)} ({sc} · {formatSignedMod(getAbilityModifier(sc))}{sc >= DND5E_ASI_MAX_SCORE ? ` · ${t('dnd5e.grants.maxTag')}` : ''})</option>;
        })}
      </select>
    </div>
  );

  return (
    <section data-testid="dnd5e-level-grants-box" className="bento-card dnd5e-grants-box p-4 flex flex-col gap-3" aria-label={t('dnd5e.grants.title')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-mono-tech text-xs font-extrabold uppercase tracking-wider text-[var(--ink-primary)]">{t('dnd5e.grants.title')}</h3>
          <span className="px-2 py-0.5 border border-[var(--border-color)] rounded-[var(--radius-pill)] bg-[var(--bg-card-alt)] font-mono-tech text-[10px] font-black tabular-nums text-[var(--ink-primary)]">{t('dnd5e.grants.levelTag', { level: curLevel })}</span>
        </div>
        <span className="font-mono-tech text-[10px] text-[var(--ink-muted)]">{t('dnd5e.grants.optionalHint')}</span>
      </div>
      {showAsi && (
        <div data-testid="dnd5e-grants-asi-block" className="dnd5e-grants-asi p-3 flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono-tech text-[11px] font-black uppercase inline-flex items-center gap-1.5 text-[var(--ink-primary)]"><Sparkles className="w-3.5 h-3.5" aria-hidden="true" />{t('dnd5e.grants.asiHeading', { level: curLevel })}</span>
            {canPickCatalog && (
              <button type="button" data-testid="dnd5e-grants-feat-btn" onClick={() => setPicker({ sectionId: 'traits_feats', filters: { kind: 'feat' } })} className="cyber-btn-outline min-h-[36px] px-2.5 py-1 font-mono-tech text-[11px] font-extrabold uppercase cursor-pointer">{t('dnd5e.grants.pickFeatBtn')}</button>
            )}
          </div>
          <div role="group" aria-label={t('dnd5e.grants.asiModeAria')} className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {(['+2', '+1/+1'] as const).map((m) => (
              <button key={m} type="button" aria-pressed={asiMode === m} data-testid={m === '+2' ? 'dnd5e-asi-mode-plus2' : 'dnd5e-asi-mode-split'} onClick={() => { setAsiMode(m); if (m === '+1/+1' && secondaryAttr === primaryAttr) setSecondaryAttr(DND5E_ABILITIES.find((a) => a.key !== primaryAttr)!.key); }}
                className={`dnd5e-prog-mode-btn min-h-[36px] px-2.5 py-1.5 border border-[var(--border-color)] rounded-[var(--radius-card)] font-mono-tech text-[11px] font-extrabold uppercase cursor-pointer ${asiMode === m ? 'bg-[var(--accent-primary)] text-[var(--accent-contrast)]' : 'bg-[var(--bg-card-alt)] text-[var(--ink-primary)]'}`}>
                {m === '+2' ? t('dnd5e.grants.modePlus2') : t('dnd5e.grants.modeSplit')}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
            {renderAttrSelect(`${uid}-asi-primary`, 'dnd5e-asi-primary-select', t('dnd5e.grants.primaryAttrLabel'), primaryAttr, setPrimaryAttr)}
            {asiMode === '+1/+1' && renderAttrSelect(`${uid}-asi-secondary`, 'dnd5e-asi-secondary-select', t('dnd5e.grants.secondaryAttrLabel'), secondaryAttr, setSecondaryAttr)}
            <button type="button" aria-disabled={!asiPreview.applied ? 'true' : undefined} data-testid="dnd5e-asi-apply-btn" onClick={handleApplyAsi} className="sm:col-span-4 cyber-roll-btn min-h-[36px] px-3 py-1.5 text-[11px] font-extrabold uppercase cursor-pointer">{t('dnd5e.grants.applyAsiBtn')}</button>
          </div>
          {asiWarning && <p role="alert" data-testid="dnd5e-grants-asi-warning" className="font-mono-tech text-[11px] font-bold text-[var(--accent-danger)] m-0">{asiWarning}</p>}
        </div>
      )}
      {canPickCatalog && (
        <div className="flex flex-wrap gap-2">
          <button type="button" data-testid="dnd5e-grants-class-feature-btn" onClick={() => setPicker({ sectionId: 'class_features', filters: { level: `${curLevel}` } })} className="cyber-btn-outline min-h-[36px] px-3 py-1.5 font-mono-tech text-[11px] font-extrabold uppercase inline-flex items-center gap-1.5 cursor-pointer"><Wand2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /><span>{t('dnd5e.grants.classFeatureBtn', { level: curLevel })}</span></button>
          <button type="button" data-testid="dnd5e-grants-spell-btn" onClick={() => setPicker({ sectionId: 'spells' })} className="cyber-btn-outline min-h-[36px] px-3 py-1.5 font-mono-tech text-[11px] font-extrabold uppercase inline-flex items-center gap-1.5 cursor-pointer"><BookOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /><span>{t('dnd5e.grants.spellBtn')}</span></button>
        </div>
      )}
      {feedback && <p role="status" data-testid="dnd5e-grants-feedback" className="dnd5e-grants-feedback px-2.5 py-1.5 font-mono-tech text-[11px] font-bold m-0">{feedback}</p>}
      {picker && canPickCatalog && typeof document !== 'undefined' && createPortal(
        <CatalogPickerModal isOpen lang={lang} loadCatalog={catalogLoader} initialSectionId={picker.sectionId} initialFilters={picker.filters} existingItemKeys={existingKeys} title={t('dnd5e.grimoire.catalogModalTitle')} onSelect={handleSelectCatalogItem} onAddCustom={handleAddCustomItem} onClose={() => setPicker(null)} />,
        document.body,
      )}
    </section>
  );
};
