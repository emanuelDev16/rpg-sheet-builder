import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Dnd5eLevelGrantsBox } from './Dnd5eLevelGrantsBox';
import { Dnd5eProgressionWorkspace } from './Dnd5eProgressionWorkspace';
import { createDefaultDnd5eProgression } from '../../core/dnd5eProgression';
import { createDefaultDnd5eState } from '../../core/dnd5eRules';
import { getTranslations } from '../../core/i18n';
import { type CharacterSheetState, createFreshSheetForSystem } from '../../core/sheetModel';
import { getSystemAdapter } from '../../core/systems/registry';

const t = getTranslations('pt-BR').t;

function buildSheet(level = 4): CharacterSheetState {
  const base = createFreshSheetForSystem('dnd5e');
  const dnd5eBase = base.dnd5eState ?? createDefaultDnd5eState({ level });
  return {
    ...base,
    dnd5eState: {
      ...dnd5eBase,
      level,
      hitDice: { ...dnd5eBase.hitDice, max: level, current: level },
      progression: createDefaultDnd5eProgression(),
    },
  };
}

const GrantsHarness: React.FC<{ initialSheet: CharacterSheetState; level: number; onSnap?: (s: CharacterSheetState) => void }> = ({
  initialSheet, level, onSnap,
}) => {
  const [sheet, setSheet] = useState(initialSheet);
  const update = (updater: (prev: CharacterSheetState) => CharacterSheetState) => {
    setSheet((prev) => {
      const next = updater(prev);
      onSnap?.(next);
      return next;
    });
  };
  return (
    <Dnd5eLevelGrantsBox
      sheet={sheet}
      level={level}
      lang="pt-BR"
      t={t}
      loadCatalog={getSystemAdapter(sheet).loadCatalog}
      onUpdateSheet={update}
    />
  );
};

const readAttr = (sheet: CharacterSheetState, id: string) =>
  sheet.cards.flatMap((c) => c.fields).find((f) => f.id === id)?.value;

const readGrimoireRows = (sheet: CharacterSheetState) => {
  const f = sheet.cards.flatMap((c) => c.fields).find((fld) => fld.id === 'f_lista_magias');
  return f && f.kind === 'repeatable' ? (f.rows ?? []) : [];
};

describe('Dnd5eLevelGrantsBox UI (JSDOM)', () => {
  it('shows ASI block only at levels 4, 8, 12, 16, 19 while keeping catalog shortcuts at all levels', () => {
    const asiLevels = [4, 8, 12, 16, 19];
    const nonAsiLevels = [1, 3, 5, 20];

    for (const lvl of asiLevels) {
      const { unmount } = render(<GrantsHarness initialSheet={buildSheet(lvl)} level={lvl} />);
      expect(screen.getByTestId('dnd5e-grants-asi-block')).toBeTruthy();
      expect(screen.getByTestId('dnd5e-grants-class-feature-btn').textContent).toContain(`NV ${lvl}`);
      expect(screen.getByTestId('dnd5e-grants-spell-btn')).toBeTruthy();
      unmount();
    }

    for (const lvl of nonAsiLevels) {
      const { unmount } = render(<GrantsHarness initialSheet={buildSheet(lvl)} level={lvl} />);
      expect(screen.queryByTestId('dnd5e-grants-asi-block')).toBeNull();
      expect(screen.getByTestId('dnd5e-grants-class-feature-btn').textContent).toContain(`NV ${lvl}`);
      expect(screen.getByTestId('dnd5e-grants-spell-btn')).toBeTruthy();
      unmount();
    }
  });

  it('applies +2 ASI with 20 cap clamp and blocks when attribute is already 20', () => {
    let latest = buildSheet(4);
    latest = {
      ...latest,
      cards: latest.cards.map((c) => ({
        ...c,
        fields: c.fields.map((f) => (f.id === 'f_strength' ? { ...f, value: 19 } : f)),
      })),
    };

    render(<GrantsHarness initialSheet={latest} level={4} onSnap={(s) => { latest = s; }} />);

    fireEvent.click(screen.getByTestId('dnd5e-asi-apply-btn'));
    expect(readAttr(latest, 'f_strength')).toBe(20);
    expect(screen.getByTestId('dnd5e-grants-feedback').textContent).toContain('19→20');

    expect(screen.getByTestId('dnd5e-asi-apply-btn').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('dnd5e-grants-asi-warning').textContent).toBe(t('dnd5e.grants.errCapped'));
    fireEvent.click(screen.getByTestId('dnd5e-asi-apply-btn'));
    expect(readAttr(latest, 'f_strength')).toBe(20);
  });

  it('applies +1/+1 to two distinct abilities and warns when same attribute is selected', () => {
    let latest = buildSheet(8);
    render(<GrantsHarness initialSheet={latest} level={8} onSnap={(s) => { latest = s; }} />);

    fireEvent.click(screen.getByTestId('dnd5e-asi-mode-split'));
    fireEvent.change(screen.getByTestId('dnd5e-asi-primary-select'), { target: { value: 'dex' } });
    fireEvent.change(screen.getByTestId('dnd5e-asi-secondary-select'), { target: { value: 'dex' } });

    expect(screen.getByTestId('dnd5e-grants-asi-warning').textContent).toBe(t('dnd5e.grants.errSameAttr'));
    expect(screen.getByTestId('dnd5e-asi-apply-btn').getAttribute('aria-disabled')).toBe('true');

    fireEvent.change(screen.getByTestId('dnd5e-asi-secondary-select'), { target: { value: 'con' } });
    expect(screen.queryByTestId('dnd5e-grants-asi-warning')).toBeNull();
    fireEvent.click(screen.getByTestId('dnd5e-asi-apply-btn'));

    expect(readAttr(latest, 'f_dexterity')).toBe(11);
    expect(readAttr(latest, 'f_constitution')).toBe(11);
    expect(screen.getByTestId('dnd5e-grants-feedback').textContent).toContain('DES 10→11');
  });

  it('opens pre-filtered CatalogPickerModal for Feat, Class Feature (NV X), and Spells and writes into /02 grimoire', async () => {
    let latest = buildSheet(5);
    const { rerender } = render(<GrantsHarness key="lvl4" initialSheet={buildSheet(4)} level={4} onSnap={(s) => { latest = s; }} />);

    // 1) Choose Feat (level 4)
    fireEvent.click(screen.getByTestId('dnd5e-grants-feat-btn'));
    await waitFor(() => expect(screen.getByTestId('catalog-select-feat-grappler')).toBeTruthy());
    expect(screen.getByTestId('catalog-filter-kind-feat').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('catalog-add-custom-btn')).toBeTruthy();

    fireEvent.click(screen.getByTestId('catalog-select-feat-grappler'));
    expect(readGrimoireRows(latest).some((r) => r.id === 'srd_feat-grappler' && r.col1 === 'Agarrador')).toBe(true);
    expect(screen.getByTestId('dnd5e-grants-feedback').textContent).toContain('Adicionado ao Grimório /02: Agarrador');

    // Close modal and switch to level 5
    fireEvent.click(screen.getByLabelText(t('catalogPicker.closeAria')));
    rerender(<GrantsHarness key="lvl5" initialSheet={latest} level={5} onSnap={(s) => { latest = s; }} />);

    // 2) Class Feature filtered by level 5
    fireEvent.click(screen.getByTestId('dnd5e-grants-class-feature-btn'));
    await waitFor(() => expect(screen.getByTestId('catalog-select-barbarian-extra-attack')).toBeTruthy());
    expect(screen.getByTestId('catalog-filter-level-5').getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByTestId('catalog-select-barbarian-extra-attack'));
    expect(readGrimoireRows(latest).some((r) => r.id === 'srd_barbarian-extra-attack' && String(r.col2).includes('L5'))).toBe(true);
    expect(screen.getByTestId('dnd5e-grants-feedback').textContent).toContain('Adicionado ao Grimório /02');

    // Close modal and open Spells
    fireEvent.click(screen.getByLabelText(t('catalogPicker.closeAria')));
    fireEvent.click(screen.getByTestId('dnd5e-grants-spell-btn'));
    await waitFor(() => expect(screen.getByTestId('catalog-select-acid-splash')).toBeTruthy());

    fireEvent.click(screen.getByTestId('catalog-select-acid-splash'));
    const addedSpell = readGrimoireRows(latest).find((r) => r.id === 'srd_acid-splash');
    expect(addedSpell).toEqual({ id: 'srd_acid-splash', col1: 'Espirro Ácido', col2: 'TRUQUE · CD DES' });
    expect(screen.getByTestId('dnd5e-grants-feedback').textContent).toContain('Adicionado ao Grimório /02: Espirro Ácido');
  });

  it('never blocks leveling up in Dnd5eProgressionWorkspace when ASI/grants are untouched', () => {
    const WorkspaceHarness: React.FC = () => {
      const [sheet, setSheet] = useState(buildSheet(3));
      return (
        <Dnd5eProgressionWorkspace
          sheet={sheet}
          t={t}
          onUpdateSheet={(updater) => setSheet((prev) => updater(prev))}
          onAppendRollLog={() => {}}
        />
      );
    };

    render(<WorkspaceHarness />);
    expect(screen.getByTestId('dnd5e-level-grants-box')).toBeTruthy();
    expect(screen.queryByTestId('dnd5e-grants-asi-block')).toBeNull();

    // Level 3 -> 4 freely without picking any grant
    fireEvent.click(screen.getByTestId('dnd5e-levelup-confirm-btn'));
    expect(screen.getByTestId('dnd5e-prog-level').textContent).toBe('4');
    expect(screen.getByTestId('dnd5e-grants-asi-block')).toBeTruthy();

    // Level 4 -> 5 freely without applying ASI or picking a feat
    fireEvent.click(screen.getByTestId('dnd5e-levelup-confirm-btn'));
    expect(screen.getByTestId('dnd5e-prog-level').textContent).toBe('5');
    expect(screen.queryByTestId('dnd5e-grants-asi-block')).toBeNull();
  });

  it('adds a custom item via modal footer and hides catalog shortcuts when no repeatable grimoire field exists', async () => {
    let latest = buildSheet(4);
    const first = render(<GrantsHarness initialSheet={latest} level={4} onSnap={(s) => { latest = s; }} />);

    fireEvent.click(screen.getByTestId('dnd5e-grants-feat-btn'));
    await waitFor(() => expect(screen.getByTestId('catalog-add-custom-btn')).toBeTruthy());
    fireEvent.click(screen.getByTestId('catalog-add-custom-btn'));

    expect(screen.queryByTestId('catalog-picker-dialog')).toBeNull();
    expect(readGrimoireRows(latest).some((r) => r.id.startsWith('custom_') && r.col2 === 'CUSTOM')).toBe(true);
    expect(screen.getByTestId('dnd5e-grants-feedback').textContent).toContain('Adicionado ao Grimório /02');
    first.unmount();

    // Sheet without any repeatable field must not expose catalog shortcuts (prevents false-success feedback)
    const noGrimoireSheet: CharacterSheetState = {
      ...buildSheet(4),
      cards: buildSheet(4).cards.map((c) => ({ ...c, fields: c.fields.filter((f) => f.kind !== 'repeatable') })),
    };
    render(<GrantsHarness initialSheet={noGrimoireSheet} level={4} />);
    expect(screen.getByTestId('dnd5e-grants-asi-block')).toBeTruthy();
    expect(screen.queryByTestId('dnd5e-grants-feat-btn')).toBeNull();
    expect(screen.queryByTestId('dnd5e-grants-class-feature-btn')).toBeNull();
    expect(screen.queryByTestId('dnd5e-grants-spell-btn')).toBeNull();
  });
});
