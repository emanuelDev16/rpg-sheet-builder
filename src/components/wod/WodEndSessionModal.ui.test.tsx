import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { WodEndSessionModal } from './WodEndSessionModal';
import { WodPoolComposer } from '../WodPoolComposer';
import { getTranslations } from '../../core/i18n';
import {
  addPoolMacro,
  adjustSheetHumanityStains,
  adjustV5WillpowerDamage,
  type CharacterSheetState,
  createWorldOfDarknessSheet,
  createWorldOfDarknessV5Sheet,
  getSheetHumanityStains,
  getV5WillpowerState,
  removePoolMacro,
} from '../../core/sheetModel';
import { applyEndOfSession } from '../../core/wodSessionEnd';
import { getAvailableXp } from '../../core/xpSystem';
import { extractWodRollableTraits } from '../../utils/wodPoolComposer';

const bundle = getTranslations('pt-BR');

describe('WodEndSessionModal & WodPoolComposer Favorite Macros (JSDOM)', () => {
  it('displays V5 pending Remorse, clears superficial WP while keeping aggravated, grants XP, and dismisses on Escape', () => {
    let initial = createWorldOfDarknessV5Sheet();
    initial = adjustSheetHumanityStains(initial, 2).sheet;
    initial = adjustV5WillpowerDamage(initial, 'aggravated', 1);
    initial = adjustV5WillpowerDamage(initial, 'superficial', 2);
    const startXp = getAvailableXp(initial.xp);

    const onLogRemorse = vi.fn();
    const Harness: React.FC = () => {
      const [sheet, setSheet] = useState<CharacterSheetState>(initial);
      const [isOpen, setIsOpen] = useState(true);
      return (
        <div>
          <span data-testid="state-xp">{getAvailableXp(sheet.xp)}</span>
          <span data-testid="state-stains">{getSheetHumanityStains(sheet).stains}</span>
          <span data-testid="state-wp-sup">{getV5WillpowerState(sheet).superficial}</span>
          <span data-testid="state-wp-agg">{getV5WillpowerState(sheet).aggravated}</span>
          <WodEndSessionModal
            isOpen={isOpen}
            sheet={sheet}
            t={bundle.t}
            onClose={() => setIsOpen(false)}
            onConfirm={(options) => {
              const res = applyEndOfSession(sheet, { ...options, entryId: 'eos_ui_1' }, () => 0.75);
              setSheet(res.sheet);
              if (res.remorseResult) onLogRemorse(res.remorseResult);
              setIsOpen(false);
            }}
          />
        </div>
      );
    };

    const { rerender } = render(<Harness />);
    expect(screen.getByTestId('wod-end-session-dialog')).toBeTruthy();
    const remorseCheck = screen.getByTestId('end-session-remorse-check') as HTMLInputElement;
    expect(remorseCheck.checked).toBe(true);
    expect(screen.getByText(/1d10/)).toBeTruthy();
    const wpCheck = screen.getByTestId('end-session-wp-check') as HTMLInputElement;
    expect(wpCheck.checked).toBe(true);
    expect(screen.getByTestId('end-session-xp-value').textContent).toBe('1');

    fireEvent.click(screen.getByTestId('end-session-xp-inc'));
    expect(screen.getByTestId('end-session-xp-value').textContent).toBe('2');
    fireEvent.change(screen.getByTestId('end-session-note-input'), { target: { value: 'Elysium Pact' } });
    fireEvent.click(screen.getByTestId('end-session-confirm-btn'));

    expect(screen.queryByTestId('wod-end-session-dialog')).toBeNull();
    expect(onLogRemorse).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('state-stains').textContent).toBe('0');
    expect(screen.getByTestId('state-wp-sup').textContent).toBe('0');
    expect(screen.getByTestId('state-wp-agg').textContent).toBe('1');
    expect(screen.getByTestId('state-xp').textContent).toBe(String(startXp + 2));

    // Escape closes an open modal
    const onEscapeClose = vi.fn();
    rerender(
      <WodEndSessionModal
        isOpen
        sheet={initial}
        t={bundle.t}
        onClose={onEscapeClose}
        onConfirm={vi.fn()}
      />,
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onEscapeClose).toHaveBeenCalledTimes(1);

    // Rerendering with a background sheet update (revision/rollLogs) preserves user's XP & note edits
    fireEvent.click(screen.getByTestId('end-session-xp-inc'));
    fireEvent.change(screen.getByTestId('end-session-note-input'), { target: { value: 'Draft Session Note' } });
    rerender(
      <WodEndSessionModal
        isOpen
        sheet={{ ...initial, revision: initial.revision + 1, rollLogs: [{ id: 'bg_1', timestamp: '12:00', label: 'BG', total: 1, formula: '1d10', breakdown: '1' }, ...initial.rollLogs] }}
        t={bundle.t}
        onClose={onEscapeClose}
        onConfirm={vi.fn()}
      />,
    );
    expect(screen.getByTestId('end-session-xp-value').textContent).toBe('2');
    expect((screen.getByTestId('end-session-note-input') as HTMLInputElement).value).toBe('Draft Session Note');
  });

  it('handles V5 without stains and hides V5 tracks on V20 sheets', () => {
    const cleanV5 = createWorldOfDarknessV5Sheet();
    const { rerender } = render(
      <WodEndSessionModal isOpen sheet={cleanV5} t={bundle.t} onClose={vi.fn()} onConfirm={vi.fn()} />,
    );
    expect(screen.getByTestId('end-session-remorse-none')).toBeTruthy();
    expect(screen.queryByTestId('end-session-remorse-check')).toBeNull();

    const v20 = createWorldOfDarknessSheet();
    rerender(
      <WodEndSessionModal isOpen sheet={v20} t={bundle.t} onClose={vi.fn()} onConfirm={vi.fn()} />,
    );
    expect(screen.queryByTestId('end-session-wp-check')).toBeNull();
    expect(screen.getByTestId('end-session-xp-value').textContent).toBe('2');
  });

  it('saves, loads, 1-click rolls, gracefully handles deleted traits, and deletes Favorite Pool Macros', () => {
    const base = addPoolMacro(createWorldOfDarknessV5Sheet(), {
      id: 'm_orphan',
      label: 'Deleted Trait Macro',
      primaryTraitId: 'missing_primary_id',
      secondaryTraitId: 'missing_secondary_id',
      modifier: 1,
      difficulty: 3,
    });
    const traits = extractWodRollableTraits(base, 'pt-BR');
    const altPrimary = traits.attributes[1]?.id ?? traits.all[0].id;
    const altSecondary = traits.skills[0]?.id ?? '';
    const onRollComposedPool = vi.fn();

    const MacroHarness: React.FC = () => {
      const [sheet, setSheet] = useState<CharacterSheetState>(base);
      return (
        <WodPoolComposer
          sheet={sheet}
          rulePreset="vampire-v5"
          language="pt-BR"
          t={bundle.sidebar}
          onRollComposedPool={onRollComposedPool}
          onAddMacro={(macro) => setSheet((prev) => addPoolMacro(prev, macro))}
          onRemoveMacro={(id) => setSheet((prev) => removePoolMacro(prev, id))}
        />
      );
    };

    render(<MacroHarness />);
    fireEvent.click(screen.getByTestId('wod-pool-composer-toggle'));

    // Orphan macro with deleted traits loads cleanly without crashing
    fireEvent.click(screen.getByTestId('wod-macro-chip-m_orphan'));
    expect(screen.getByTestId('pool-composer-mod-value').textContent).toBe('+1');

    // Configure pool and save a new favorite macro (verifying IME guard on Enter)
    fireEvent.change(screen.getByTestId('pool-composer-primary'), { target: { value: altPrimary } });
    if (altSecondary) {
      fireEvent.change(screen.getByTestId('pool-composer-secondary'), { target: { value: altSecondary } });
    }
    fireEvent.click(screen.getByTestId('pool-composer-mod-inc'));
    fireEvent.click(screen.getByTestId('wod-macro-save-toggle'));

    const input = screen.getByTestId('wod-macro-label-input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Shadow Ambush' } });
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 }); // IME composition ignored
    expect(screen.queryByText('Shadow Ambush')).toBeNull();
    fireEvent.keyDown(input, { key: 'Enter' });

    const loadBtn = screen.getByRole('button', { name: /Shadow Ambush — carregar macro/i });
    const testId = loadBtn.getAttribute('data-testid') ?? '';
    const savedId = testId.replace('wod-macro-chip-', '');
    expect(savedId).toBeTruthy();

    // Change away, restore via chip, and 1-click roll
    fireEvent.click(screen.getByTestId('pool-composer-reset'));
    expect(screen.getByTestId('pool-composer-mod-value').textContent).toBe('0');
    fireEvent.click(screen.getByTestId(`wod-macro-chip-${savedId}`));
    expect(screen.getByTestId('pool-composer-mod-value').textContent).toBe('+2');

    fireEvent.click(screen.getByTestId(`wod-macro-roll-${savedId}`));
    expect(onRollComposedPool).toHaveBeenCalledTimes(1);

    // Delete macro via accessible remove button
    fireEvent.click(screen.getByTestId(`wod-macro-delete-${savedId}`));
    expect(screen.queryByTestId(`wod-macro-chip-${savedId}`)).toBeNull();
  });
});
