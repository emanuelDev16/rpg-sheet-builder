import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen } from 'lucide-react';
import { formatDnd5eGrimoireRow, formatOrdinalEn, parseDnd5eGrimoireMeta } from '../../core/catalogs/dnd5e/types';
import type { Dnd5eSpellSlotEntry } from '../../core/dnd5eRules';
import type { AppLanguage, AppTranslations } from '../../core/i18n';
import type { RepeatableRow } from '../../core/sheetModel';
import {
  isCatalogItemPresent,
  normalizeCatalogText,
  type SystemCatalog,
  type SystemCatalogItem,
} from '../../core/systems/catalogTypes';
import { CatalogPickerModal } from '../CatalogPickerModal';

export function buildGrimoireExistingKeys(rows: readonly RepeatableRow[]): Set<string> {
  const keys = new Set<string>();
  for (const row of rows) {
    if (typeof row.col1 === 'string' && row.col1.trim()) {
      const clean = row.col1.trim();
      keys.add(clean);
      keys.add(normalizeCatalogText(clean));
      const base = clean.split('(')[0]?.trim();
      if (base && base !== clean) keys.add(normalizeCatalogText(base));
    }
    if (typeof row.id === 'string' && row.id.startsWith('srd_') && row.id.length > 4) {
      keys.add(row.id.slice(4));
    }
  }
  return keys;
}

export function formatDnd5eCatalogSelection(
  item: SystemCatalogItem,
  lang: AppLanguage,
  t: AppTranslations['cards'],
): { col1: string; col2: string } {
  if (item.sectionId === 'spells') {
    return formatDnd5eGrimoireRow(item, lang);
  }
  const col1 = item.name[lang]?.trim() || item.name.en;
  const rawCost = item.costLabel?.[lang]?.trim() ?? '';
  if (item.sectionId === 'class_features') {
    const col2 = rawCost
      ? rawCost.replace(/\b(?:Nv|Lv)\s*(\d+)/gi, 'L$1')
      : t.t('dnd5e.grimoire.featureFallbackCol2');
    return { col1, col2 };
  }
  const fallback = item.meta?.kind === 'feat'
    ? t.t('dnd5e.grimoire.featFallbackCol2')
    : t.t('dnd5e.grimoire.traitFallbackCol2');
  return { col1, col2: rawCost || fallback };
}

export interface Dnd5eGrimoireTriggerProps {
  fieldId: string;
  rows: readonly RepeatableRow[];
  lang: AppLanguage;
  loadCatalog: () => Promise<SystemCatalog>;
  t: AppTranslations['cards'];
  onAddCatalogRow: (fieldId: string, row: RepeatableRow) => void;
  onAddManualRow: (fieldId: string) => void;
}

export const Dnd5eGrimoireTrigger: React.FC<Dnd5eGrimoireTriggerProps> = ({
  fieldId, rows, lang, loadCatalog, t, onAddCatalogRow, onAddManualRow,
}) => {
  const [open, setOpen] = useState(false);
  const existingKeys = useMemo(() => buildGrimoireExistingKeys(rows), [rows]);

  const handleSelect = (item: SystemCatalogItem) => {
    if (isCatalogItemPresent(item, existingKeys)) return;
    const { col1, col2 } = formatDnd5eCatalogSelection(item, lang, t);
    const baseId = `srd_${item.id}`;
    const usedIds = new Set(rows.map((r) => r.id));
    const rowId = usedIds.has(baseId) ? `${baseId}_${Date.now().toString(36)}` : baseId;
    onAddCatalogRow(fieldId, { id: rowId, col1, col2 });
  };

  return (
    <>
      <button
        type="button"
        data-testid="dnd5e-grimoire-catalog-btn"
        onClick={() => setOpen(true)}
        className="dnd5e-grimoire-catalog-btn no-print print:hidden"
      >
        <BookOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{t.t('dnd5e.grimoire.catalogBtn')}</span>
      </button>
      {open && typeof document !== 'undefined' && createPortal(
        <CatalogPickerModal
          isOpen={open}
          lang={lang}
          loadCatalog={loadCatalog}
          initialSectionId="spells"
          existingItemKeys={existingKeys}
          title={t.t('dnd5e.grimoire.catalogModalTitle')}
          onSelect={handleSelect}
          onAddCustom={() => {
            onAddManualRow(fieldId);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />,
        document.body,
      )}
    </>
  );
};

export interface Dnd5eGrimoireRowTriggerProps {
  row: RepeatableRow;
  lang: AppLanguage;
  slots?: readonly Dnd5eSpellSlotEntry[];
  t: AppTranslations['cards'];
  onCast: (row: RepeatableRow) => void;
}

export const Dnd5eGrimoireRowTrigger: React.FC<Dnd5eGrimoireRowTriggerProps> = ({
  row, lang, slots, t, onCast,
}) => {
  const meta = parseDnd5eGrimoireMeta(row.col2);
  const itemName = (typeof row.col1 === 'string' && row.col1.trim()) || t.t('dnd5e.grimoire.unnamedItem');
  const isLeveledSpell = meta.spellLevel !== null && meta.spellLevel >= 1;
  const matchedSlot = isLeveledSpell ? slots?.find((s) => s.level === meta.spellLevel) : undefined;
  const slotExhausted = Boolean(isLeveledSpell && slots && (!matchedSlot || matchedSlot.used >= matchedSlot.max));

  const label = isLeveledSpell
    ? t.t('dnd5e.grimoire.castLevelBtn', {
        level: lang === 'en' ? formatOrdinalEn(meta.spellLevel!) : `${meta.spellLevel}º`,
      })
    : meta.isCantrip
      ? t.t('dnd5e.grimoire.castCantripBtn')
      : t.t('dnd5e.grimoire.useTraitBtn');

  return (
    <button
      type="button"
      data-testid={meta.spellLevel !== null ? `dnd5e-grimoire-cast-${row.id}` : `dnd5e-grimoire-use-${row.id}`}
      title={slotExhausted ? t.t('dnd5e.grimoire.noSlotHint', { level: meta.spellLevel! }) : undefined}
      aria-label={`${label}: ${itemName}`}
      onClick={() => onCast(row)}
      className={`dnd5e-grimoire-trigger-btn${meta.spellLevel === null ? ' is-trait' : ''}${slotExhausted ? ' is-empty' : ''}`}
    >
      {label}
    </button>
  );
};
