import React, { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CyberpunkCyberwarePanel } from './CyberpunkCyberwarePanel';
import { CyberpunkWeaponsPanel } from './CyberpunkWeaponsPanel';
import { BentoCard } from '../BentoCard';
import { RollLogSidebar } from '../RollLogSidebar';
import { createDefaultCyberpunkState, type CyberpunkState } from '../../core/cyberpunkRules';
import { getTranslations } from '../../core/i18n';
import { createFreshSheetForSystem, evaluateSheet, type CharacterSheetState, type RollLogEntry } from '../../core/sheetModel';
import { cyberpunkAdapter } from '../../core/systems/cyberpunkAdapter';
import { useCyberpunkHandlers } from '../../hooks/useCyberpunkHandlers';

const i18n = getTranslations('pt-BR');

const Harness: React.FC<{ initialOverrides?: Partial<CyberpunkState> }> = ({ initialOverrides }) => {
  const [sheet, setSheet] = useState<CharacterSheetState>(() => {
    const base = createFreshSheetForSystem('cyberpunk');
    return {
      ...base,
      cyberpunkState: { ...createDefaultCyberpunkState(), ...base.cyberpunkState, ...initialOverrides },
    };
  });
  const handlers = useCyberpunkHandlers({ updateSheet: (updater) => setSheet((prev) => updater(prev)), t: i18n });
  const cpState = sheet.cyberpunkState ?? createDefaultCyberpunkState();
  return (
    <>
      <CyberpunkWeaponsPanel
        cyberpunkState={cpState}
        t={i18n}
        handleFireWeapon={handlers.handleFireWeapon}
        handleReloadWeapon={handlers.handleReloadWeapon}
        handleAddWeapon={handlers.handleAddWeapon}
        handleRemoveWeapon={handlers.handleRemoveWeapon}
      />
      <CyberpunkCyberwarePanel
        cyberpunkState={cpState}
        t={i18n}
        handleAddCyberware={handlers.handleAddCyberware}
        handleUpdateCyberware={handlers.handleUpdateCyberware}
        handleRemoveCyberware={handlers.handleRemoveCyberware}
      />
    </>
  );
};

describe('CyberpunkWeaponsPanel & CyberpunkCyberwarePanel UI (JSDOM)', () => {
  it('fires, reloads, enforces out-of-ammo aria-disabled, adds with IME guard, removes, and respects 20-weapon cap', () => {
    const weapon = { id: 'wpn_1', name: 'Malorian 3516', skillKey: 'handgun', damageFormula: '5d6', rof: 2, ammoCurrent: 1, ammoMax: 4 };
    render(<Harness initialOverrides={{ weapons: [weapon] }} />);

    expect(screen.getByTestId('cp-weapon-damage-wpn_1').textContent).toContain('5d6');
    expect(screen.getByTestId('cp-weapon-rof-wpn_1').textContent).toContain('ROF 2');
    expect(screen.getByTestId('cp-weapon-ammo-wpn_1').textContent).toBe('1 / 4');

    const fireBtn = screen.getByTestId('cp-weapon-fire-wpn_1');
    fireEvent.click(fireBtn);
    expect(screen.getByTestId('cp-weapon-ammo-wpn_1').textContent).toBe('0 / 4');
    expect(fireBtn.getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('cp-weapon-empty-badge-wpn_1')).toBeTruthy();

    fireEvent.click(fireBtn);
    expect(screen.getByTestId('cp-weapon-ammo-wpn_1').textContent).toBe('0 / 4');

    const reloadBtn = screen.getByTestId('cp-weapon-reload-wpn_1');
    fireEvent.click(reloadBtn);
    expect(screen.getByTestId('cp-weapon-ammo-wpn_1').textContent).toBe('4 / 4');
    expect(reloadBtn.getAttribute('aria-disabled')).toBe('true');

    const nameInput = screen.getByTestId('cp-weapon-name-input') as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: 'Unity' } });
    fireEvent(nameInput, new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }));
    expect(screen.getAllByTestId(/^cp-weapon-row-/)).toHaveLength(1);

    fireEvent.keyDown(nameInput, { key: 'Enter' });
    expect(screen.getAllByTestId(/^cp-weapon-row-/)).toHaveLength(2);
    expect(nameInput.value).toBe('');

    fireEvent.click(screen.getByTestId('cp-weapon-remove-wpn_1'));
    expect(screen.queryByTestId('cp-weapon-row-wpn_1')).toBeNull();

    for (const btn of screen.getAllByRole('button')) expect(btn.getAttribute('type')).toBe('button');
  });

  it('prevents clearing input when at 20-weapon cap', () => {
    const fullWeapons = Array.from({ length: 20 }, (_, i) => ({
      id: `w_${i}`, name: `Arm ${i}`, skillKey: 'handgun', damageFormula: '2d6', rof: 1, ammoCurrent: 8, ammoMax: 8,
    }));
    render(<Harness initialOverrides={{ weapons: fullWeapons }} />);
    const nameInput = screen.getByTestId('cp-weapon-name-input') as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: 'Overflow Gun' } });
    const addBtn = screen.getByTestId('cp-weapon-add-btn');
    expect(addBtn.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(addBtn);
    expect(nameInput.value).toBe('Overflow Gun');
    expect(screen.getAllByTestId(/^cp-weapon-row-/)).toHaveLength(20);
  });

  it('tracks humanity, triggers cyberpsychosis alert at EMP <= 2, edits inline, and removes cyberware', () => {
    render(<Harness initialOverrides={{ humanity: { current: 60, max: 60, baseEmp: 6 }, cyberware: [] }} />);
    expect(screen.getByTestId('cp-humanity-value').textContent).toBe('60 / 60');
    expect(screen.getByTestId('cp-effective-emp-value').textContent).toBe('6');
    expect(screen.queryByTestId('cp-cyberpsychosis-badge')).toBeNull();

    fireEvent.change(screen.getByTestId('cp-cyberware-name-input'), { target: { value: 'Sandevistan' } });
    fireEvent.change(screen.getByTestId('cp-cyberware-slot-input'), { target: { value: 'neural' } });
    fireEvent.change(screen.getByTestId('cp-cyberware-hl-input'), { target: { value: '30' } });
    fireEvent.change(screen.getByTestId('cp-cyberware-notes-input'), { target: { value: 'Reflex boost' } });
    fireEvent.click(screen.getByTestId('cp-cyberware-add-btn'));

    expect(screen.getByTestId('cp-humanity-value').textContent).toBe('30 / 60');
    expect(screen.getByTestId('cp-effective-emp-value').textContent).toBe('3');
    expect(screen.queryByTestId('cp-cyberpsychosis-badge')).toBeNull();

    fireEvent.change(screen.getByTestId('cp-cyberware-name-input'), { target: { value: 'Mantis Blades' } });
    fireEvent.change(screen.getByTestId('cp-cyberware-hl-input'), { target: { value: '14' } });
    fireEvent.click(screen.getByTestId('cp-cyberware-add-btn'));

    expect(screen.getByTestId('cp-humanity-value').textContent).toBe('16 / 60');
    expect(screen.getByTestId('cp-effective-emp-value').textContent).toBe('1');
    const alert = screen.getByTestId('cp-cyberpsychosis-badge');
    expect(alert.getAttribute('role')).toBe('alert');
    expect(within(alert).getByText(i18n.t('cyberpunk.cyberware.cyberpsychosisRisk'))).toBeTruthy();

    const rows = screen.getAllByTestId(/^cp-cyberware-row-/);
    const firstId = rows[0].getAttribute('data-testid')!.replace('cp-cyberware-row-', '');
    fireEvent.click(screen.getByTestId(`cp-cyberware-edit-${firstId}`));
    fireEvent.change(screen.getByTestId(`cp-cyberware-edit-name-${firstId}`), { target: { value: 'Sandevistan Mk.IV' } });
    fireEvent.change(screen.getByTestId(`cp-cyberware-edit-hl-${firstId}`), { target: { value: '10' } });
    fireEvent.change(screen.getByTestId(`cp-cyberware-edit-notes-${firstId}`), { target: { value: '' } });
    fireEvent.click(screen.getByTestId(`cp-cyberware-save-${firstId}`));

    expect(screen.getByTestId(`cp-cyberware-row-${firstId}`).textContent).toContain('Sandevistan Mk.IV');
    expect(screen.getByTestId('cp-humanity-value').textContent).toBe('36 / 60');
    expect(screen.getByTestId('cp-effective-emp-value').textContent).toBe('3');
    expect(screen.queryByTestId('cp-cyberpsychosis-badge')).toBeNull();

    fireEvent.click(screen.getByTestId(`cp-cyberware-remove-${firstId}`));
    expect(screen.queryByTestId(`cp-cyberware-row-${firstId}`)).toBeNull();
    expect(screen.getByTestId('cp-humanity-value').textContent).toBe('46 / 60');
  });

  it('renders exploding 10 (+X) / 1 (-X) and badges in RollLogSidebar without altering D&D 5e or WoD logs', () => {
    const logs: RollLogEntry[] = [
      { id: 'log_cp_1', timestamp: '10:00', label: '1D10 EXPLOSIVO', total: 22, formula: '1d10 + 5', breakdown: '1d10[10] + CRIT +1D10[+7] + 5 = 22', rolls: [10, 7], isCritical: true, isFumble: false },
      { id: 'log_cp_2', timestamp: '10:01', label: '1D10 EXPLOSIVO', total: -5, formula: '1d10 - 2', breakdown: '1d10[1] - FUMBLE -1D10[-4] - 2 = -5', rolls: [1, 4], isCritical: false, isFumble: true },
      { id: 'log_d20_1', timestamp: '10:02', label: 'ATAQUE', total: 23, formula: '1d20 + 3', breakdown: 'd20[20] → 20 + 3 = 23', d20Dice: [20], d20Kept: 20, isCritical: true, isFumble: false },
      { id: 'log_wod_1', timestamp: '10:03', label: 'BRIGA', total: 3, formula: '2d10@6', breakdown: '2d10[10, 6] ≥6', rolls: [10, 6], isPoolRoll: true, isCritical: true, outcome: 'success' },
    ];
    render(<RollLogSidebar logs={logs} systemId="cyberpunk" systemName="NET//RUNNER D10 PROTOCOL" t={i18n.sidebar} onQuickRoll={() => {}} onClearLogs={() => {}} />);

    expect(screen.getByTestId('latest-cp-exploding-die').textContent).toBe('10 (+7)');
    expect(screen.getByTestId('latest-roll-cp-crit-badge').textContent).toBe(i18n.t('cyberpunk.combat.critBadge'));
    expect(screen.getByText('1 (-4)')).toBeTruthy();
    expect(screen.getByText(i18n.t('cyberpunk.combat.fumbleBadge'))).toBeTruthy();
    expect(screen.getByText('d20: 20')).toBeTruthy();
    expect(screen.getByText(i18n.t('sidebar.roll.nat20Badge'))).toBeTruthy();
    expect(screen.queryByText('10 (+6)')).toBeNull();
  });

  it('lazy-dispatches Cyberpunk combat panel in BentoCard only in Play mode', async () => {
    const noop = () => {};
    const BentoHarness: React.FC<{ mode: 'jogo' | 'edicao' }> = ({ mode }) => {
      const [sheet, setSheet] = useState<CharacterSheetState>(() => createFreshSheetForSystem('cyberpunk'));
      const handlers = useCyberpunkHandlers({ updateSheet: (updater) => setSheet((prev) => updater(prev)), t: i18n });
      const combatCard = sheet.cards.find((c) => c.id === 'card_combate')!;
      return (
        <BentoCard
          card={combatCard}
          mode={mode}
          systemId="cyberpunk"
          adapter={cyberpunkAdapter}
          evaluation={evaluateSheet(sheet)}
          t={i18n.cards}
          cyberpunkContext={{ state: sheet.cyberpunkState ?? createDefaultCyberpunkState(), hp: { current: 12, max: 12 }, ...handlers }}
          onChangeValue={noop}
          onAdjustResource={noop}
          onRoll={noop}
          onAddRow={noop}
          onUpdateRow={noop}
          onRemoveRow={noop}
          onUpdateSchema={noop}
          onRemoveField={noop}
          onAddField={noop}
          onUpdateCard={noop}
          onRemoveCard={noop}
        />
      );
    };

    const { rerender } = render(<BentoHarness mode="jogo" />);
    expect(await screen.findByTestId('cyberpunk-combat-panel')).toBeTruthy();
    rerender(<BentoHarness mode="edicao" />);
    expect(screen.queryByTestId('cyberpunk-combat-panel')).toBeNull();
  });
});
