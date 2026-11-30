import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen } from 'lucide-react';
import {
  catalogItemToCyberpunkCyberware,
  catalogItemToCyberpunkGearRow,
  catalogItemToCyberpunkWeapon,
  type CyberpunkCyberwarePayload,
  type CyberpunkWeaponPayload,
} from '../../core/catalogs/cyberpunk/types';
import type { AppLanguage, AppTranslations } from '../../core/i18n';
import type { RepeatableRow } from '../../core/sheetModel';
import {
  isCatalogItemPresent,
  normalizeCatalogText,
  type SystemCatalog,
  type SystemCatalogItem,
} from '../../core/systems/catalogTypes';
import { CatalogPickerModal } from '../CatalogPickerModal';

export type CyberpunkCatalogSectionId = 'weapons' | 'cyberware' | 'programs_gear';

const MODAL_TITLE_KEY: Record<CyberpunkCatalogSectionId, Parameters<AppTranslations['t']>[0]> = {
  weapons: 'cyberpunk.catalog.weaponsModalTitle',
  cyberware: 'cyberpunk.catalog.cyberwareModalTitle',
  programs_gear: 'cyberpunk.catalog.gearModalTitle',
};

/** Builds a normalized key set from existing weapons, implants, or repeatable gear rows. */
export function buildCyberpunkExistingKeys(
  entries: ReadonlyArray<{ id?: string; name?: string; col1?: string }>,
): Set<string> {
  const keys = new Set<string>();
  for (const entry of entries) {
    const rawName = typeof entry.name === 'string' ? entry.name : typeof entry.col1 === 'string' ? entry.col1 : '';
    const clean = rawName.trim();
    if (clean) {
      keys.add(clean);
      keys.add(normalizeCatalogText(clean));
    }
    if (typeof entry.id === 'string' && entry.id.startsWith('cp_') && entry.id.length > 3) {
      keys.add(entry.id.slice(3));
    }
  }
  return keys;
}

export interface CyberpunkCatalogTriggerProps {
  sectionId: CyberpunkCatalogSectionId;
  lang: AppLanguage;
  loadCatalog: () => Promise<SystemCatalog>;
  existingItemKeys: ReadonlySet<string>;
  existingRowIds?: ReadonlySet<string>;
  t: Pick<AppTranslations, 't'>;
  disabled?: boolean;
  onSelectWeapon?: (payload: CyberpunkWeaponPayload) => void;
  onSelectCyberware?: (payload: CyberpunkCyberwarePayload) => void;
  onSelectGearRow?: (row: RepeatableRow) => void;
  onAddCustom?: () => void;
}

/** Lazy catalog trigger button + portal modal scoped to a Cyberpunk catalog section. */
export const CyberpunkCatalogTrigger: React.FC<CyberpunkCatalogTriggerProps> = ({
  sectionId, lang, loadCatalog, existingItemKeys, existingRowIds, t, disabled = false,
  onSelectWeapon, onSelectCyberware, onSelectGearRow, onAddCustom,
}) => {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  const scopedLoadCatalog = useCallback(async () => {
    const cat = await loadCatalog();
    const scoped = cat.sections.filter((s) => s.id === sectionId);
    return scoped.length > 0 ? { ...cat, sections: scoped } : cat;
  }, [loadCatalog, sectionId]);

  const handleSelect = (item: SystemCatalogItem) => {
    if (disabled || item.sectionId !== sectionId || isCatalogItemPresent(item, existingItemKeys)) return;
    if (sectionId === 'weapons') {
      onSelectWeapon?.(catalogItemToCyberpunkWeapon(item, lang));
      return;
    }
    if (sectionId === 'cyberware') {
      onSelectCyberware?.(catalogItemToCyberpunkCyberware(item, lang));
      return;
    }
    const { col1, col2 } = catalogItemToCyberpunkGearRow(item, lang);
    const baseId = `cp_${item.id}`;
    const rowId = existingRowIds?.has(baseId) ? `${baseId}_${Date.now().toString(36)}` : baseId;
    onSelectGearRow?.({ id: rowId, col1, col2 });
  };

  return (
    <>
      <button
        type="button"
        data-testid={`cp-catalog-btn-${sectionId}`}
        aria-disabled={disabled ? 'true' : undefined}
        onClick={() => { if (!disabled) setOpen(true); }}
        className="cp-catalog-trigger-btn cp-action-btn no-print print:hidden"
      >
        <BookOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{t.t('cyberpunk.catalog.openBtn')}</span>
      </button>
      {open && typeof document !== 'undefined' && createPortal(
        <CatalogPickerModal
          isOpen={open}
          lang={lang}
          loadCatalog={scopedLoadCatalog}
          initialSectionId={sectionId}
          existingItemKeys={existingItemKeys}
          title={t.t(MODAL_TITLE_KEY[sectionId])}
          onSelect={handleSelect}
          onAddCustom={onAddCustom ? () => { onAddCustom(); setOpen(false); } : undefined}
          onClose={() => setOpen(false)}
        />,
        document.body,
      )}
    </>
  );
};
