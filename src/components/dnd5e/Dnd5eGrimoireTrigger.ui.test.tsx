import React, { Suspense, useMemo, useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BentoCard } from '../BentoCard';
import { buildGrimoireExistingKeys } from './Dnd5eGrimoireTrigger';
import { getTranslations } from '../../core/i18n';
import {
  addRepeatableRow,
  type AppMode,
  type CharacterSheetState,
  createDnd5ePreset,
  createWorldOfDarknessSheet,
  evaluateSheet,
  removeRepeatableRow,
  updateFieldValue,
  updateRepeatableRow,
} from '../../core/sheetModel';
import { getSystemAdapter } from '../../core/systems/registry';
import { useDnd5eHandlers } from '../../hooks/useDnd5eHandlers';

const tBundle = getTranslations('pt-BR');

function buildTestDnd5eSheet(): CharacterSheetState {
  const base = createDnd5ePreset();
  const state = base.dnd5eState!;
  return {
    ...base,
    dnd5eState: {
      ...state,
      level: 5,
      spellcasting: {
        ability: 'int',
        slots: state.spellcasting.slots.map((s) =>
          s.level === 2 ? { ...s, max: 2, used: 0 } : s.level === 3 ? { ...s, max: 1, used: 1 } : s,
        ),
      },
    },
  };
}

const GrimoireHarness: React.FC<{
  initialSheet: CharacterSheetState;
  initialMode?: AppMode;
  cardId?: string;
  initialRollMode?: 'normal' | 'advantage' | 'disadvantage';
  onSnapshot?: (sheet: CharacterSheetState) => void;
}> = ({
  initialSheet,
  initialMode = 'jogo',
  cardId = 'card_grimorio',
  initialRollMode = 'normal',
  onSnapshot,
}) => {
  const [sheet, setSheet] = useState(initialSheet);
  const [mode, setMode] = useState<AppMode>(initialMode);
  const [flash, setFlash] = useState('');
  const evaluation = useMemo(() => evaluateSheet(sheet), [sheet]);
  const adapter = useMemo(() => getSystemAdapter(sheet), [sheet]);

  const {
    dnd5eContext,
    setRollMode,
    handleAddDnd5eGrimoireRow,
    handleCastDnd5eGrimoireItem,
  } = useDnd5eHandlers({
    enabled: adapter.capabilities.supportsD20Advantage,
    sheet,
    setSheet,
    evaluation,
    t: tBundle,
    triggerFlash: setFlash,
    showToast: vi.fn(),
  });

  React.useEffect(() => {
    setRollMode(initialRollMode);
  }, [initialRollMode, setRollMode]);

  React.useEffect(() => {
    onSnapshot?.(sheet);
  }, [sheet, onSnapshot]);

  const card = sheet.cards.find((c) => c.id === cardId) ?? sheet.cards[0]!;
  const concField = sheet.cards.flatMap((c) => c.fields).find((f) => f.id === 'f_concentration');

  return (
    <div>
      <button type="button" data-testid="toggle-mode-btn" onClick={() => setMode((m) => (m === 'jogo' ? 'edicao' : 'jogo'))}>
        {mode}
      </button>
      <div data-testid="flash-msg">{flash}</div>
      <div data-testid="conc-state">{String(Boolean(concField?.value))}</div>
      <div data-testid="latest-log-label">{sheet.rollLogs[0]?.label ?? ''}</div>
      <div data-testid="latest-log-formula">{sheet.rollLogs[0]?.formula ?? ''}</div>
      <div data-testid="latest-log-breakdown">{sheet.rollLogs[0]?.breakdown ?? ''}</div>
      <div data-testid="latest-log-dice-count">{String(sheet.rollLogs[0]?.d20Dice?.length ?? 0)}</div>
      <div data-testid="slot-2-used">{String(sheet.dnd5eState?.spellcasting.slots.find((s) => s.level === 2)?.used ?? 0)}</div>
      <div data-testid="slot-3-used">{String(sheet.dnd5eState?.spellcasting.slots.find((s) => s.level === 3)?.used ?? 0)}</div>
      <Suspense fallback={<div>loading</div>}>
        <BentoCard
          card={card}
          mode={mode}
          systemId={sheet.systemId}
          rulePreset={sheet.rulePreset}
          adapter={adapter}
          evaluation={evaluation}
          t={tBundle.cards}
          dnd5eContext={dnd5eContext}
          onChangeValue={(fid, val) => setSheet((prev) => updateFieldValue(prev, fid, val))}
          onAdjustResource={() => {}}
          onRoll={() => {}}
          onAddRow={(fid) => setSheet((prev) => addRepeatableRow(prev, fid, `manual_${Date.now()}`))}
          onUpdateRow={(fid, rid, col, val) => setSheet((prev) => updateRepeatableRow(prev, fid, rid, col, val))}
          onRemoveRow={(fid, rid) => setSheet((prev) => removeRepeatableRow(prev, fid, rid))}
          onUpdateSchema={() => {}}
          onRemoveField={() => {}}
          onAddField={() => {}}
          onUpdateCard={() => {}}
          onRemoveCard={() => {}}
          onCastDnd5eGrimoireItem={handleCastDnd5eGrimoireItem}
          onAddDnd5eGrimoireRow={handleAddDnd5eGrimoireRow}
        />
      </Suspense>
    </div>
  );
};

describe('Dnd5eGrimoireTrigger & Play-mode actions (JSDOM)', () => {
  it('renders + CATÁLOGO SRD in card_grimorio only for dnd5e, opens CatalogPickerModal, adds spell/feature, and enforces existingItemKeys', async () => {
    let latestSheet = buildTestDnd5eSheet();
    const { rerender } = render(
      <GrimoireHarness initialSheet={latestSheet} onSnapshot={(s) => { latestSheet = s; }} />,
    );

    expect(screen.getByText('ADICIONAR LINHA')).toBeTruthy();
    const catalogBtn = screen.getByTestId('dnd5e-grimoire-catalog-btn');
    expect(catalogBtn.textContent).toContain('+ CATÁLOGO SRD');

    fireEvent.click(catalogBtn);
    await waitFor(() => expect(screen.getByTestId('catalog-picker-search')).toBeTruthy());

    // Portal check: dialog mounts in document.body outside card_grimorio
    const dialog = screen.getByTestId('catalog-picker-dialog');
    const cardEl = document.querySelector('[data-card-id="card_grimorio"]');
    expect(cardEl?.contains(dialog)).toBe(false);
    expect(dialog.parentElement?.parentElement).toBe(document.body);

    // Preset row 'Shield (+5 AC)' blocks duplicate 'shield'
    fireEvent.change(screen.getByTestId('catalog-picker-search'), { target: { value: 'Escudo Arcano' } });
    await waitFor(() => expect(screen.getByTestId('catalog-item-shield')).toBeTruthy());
    expect(screen.getByTestId('catalog-select-shield').getAttribute('aria-disabled')).toBe('true');

    // Search & add Fireball (3º · CD DES)
    fireEvent.change(screen.getByTestId('catalog-picker-search'), { target: { value: 'Bola de Fogo' } });
    await waitFor(() => expect(screen.getByTestId('catalog-select-fireball')).toBeTruthy());
    fireEvent.click(screen.getByTestId('catalog-select-fireball'));
    expect(screen.getByTestId('catalog-select-fireball').getAttribute('aria-disabled')).toBe('true');

    // Switch to class_features and add Second Wind (costLabel formatted safely as Guerreiro · L1)
    fireEvent.click(screen.getByTestId('catalog-section-tab-class_features'));
    fireEvent.change(screen.getByTestId('catalog-picker-search'), { target: { value: 'Retomar' } });
    await waitFor(() => expect(screen.getByTestId('catalog-select-fighter-second-wind')).toBeTruthy());
    fireEvent.click(screen.getByTestId('catalog-select-fighter-second-wind'));

    fireEvent.click(screen.getByRole('button', { name: /^fechar$/i }));

    const rows = latestSheet.cards.find((c) => c.id === 'card_grimorio')?.fields.find((f) => f.id === 'f_lista_magias')?.rows ?? [];
    expect(rows.some((r) => r.id === 'srd_fireball' && r.col1 === 'Bola de Fogo' && r.col2 === '3º · CD DES')).toBe(true);
    expect(rows.some((r) => r.id === 'srd_fighter-second-wind' && r.col2 === 'Guerreiro · L1')).toBe(true);
    // Class feature uses USAR (not LANÇAR)
    expect(screen.getByTestId('dnd5e-grimoire-use-srd_fighter-second-wind').textContent).toBe('USAR');

    // Non-grimoire card (inventory) and non-D&D 5e sheet (WoD card_grimorio) must NOT render + CATÁLOGO SRD
    rerender(<GrimoireHarness key="inv" initialSheet={latestSheet} cardId="card_inventario" />);
    expect(screen.queryByTestId('dnd5e-grimoire-catalog-btn')).toBeNull();

    const wodSheet = createWorldOfDarknessSheet();
    rerender(<GrimoireHarness key="wod" initialSheet={wodSheet} cardId="card_grimorio" />);
    expect(screen.queryByTestId('dnd5e-grimoire-catalog-btn')).toBeNull();
  });

  it('consumes slot, activates concentration, logs DC/attack with rollMode, warns when out of slots, and logs trait USAR', () => {
    const sheet = buildTestDnd5eSheet();
    const listField = sheet.cards.find((c) => c.id === 'card_grimorio')!.fields.find((f) => f.id === 'f_lista_magias')!;
    listField.rows = [
      { id: 'r_hold', col1: 'Imobilizar Pessoa', col2: '2º · CONC · CD SAB' },
      { id: 'r_fireball', col1: 'Bola de Fogo', col2: '3º · CD DES' },
      { id: 'r_bolt', col1: 'Raio de Fogo', col2: 'TRUQUE · ATK' },
      { id: 'r_extra', col1: 'Extra Attack (2x)', col2: 'PASSIVE' },
    ];

    render(<GrimoireHarness initialSheet={sheet} initialRollMode="advantage" />);

    // 1. Leveled concentration save spell (2º slot: 0/2 -> 1/2, concentration -> true, logs CD MAGIA)
    const holdBtn = screen.getByTestId('dnd5e-grimoire-cast-r_hold');
    expect(holdBtn.textContent).toBe('LANÇAR (2º)');
    fireEvent.click(holdBtn);
    expect(screen.getByTestId('slot-2-used').textContent).toBe('1');
    expect(screen.getByTestId('conc-state').textContent).toBe('true');
    expect(screen.getByTestId('latest-log-label').textContent).toContain('CD MAGIA');
    expect(screen.getByTestId('latest-log-label').textContent).toContain('SAB');
    expect(screen.getByTestId('latest-log-breakdown').textContent).toContain('CONCENTRAÇÃO ATIVA');

    // 2. Leveled spell with exhausted 3º slot (1/1 used) logs warning without breaking
    const fireballBtn = screen.getByTestId('dnd5e-grimoire-cast-r_fireball');
    expect(fireballBtn.textContent).toBe('LANÇAR (3º)');
    fireEvent.click(fireballBtn);
    expect(screen.getByTestId('slot-3-used').textContent).toBe('1');
    expect(screen.getByTestId('latest-log-label').textContent).toContain('SEM ESPAÇO (3º)');

    // 3. Cantrip attack rolls 2d20 under Advantage without consuming slots
    const boltBtn = screen.getByTestId('dnd5e-grimoire-cast-r_bolt');
    expect(boltBtn.textContent).toBe('LANÇAR');
    fireEvent.click(boltBtn);
    expect(screen.getByTestId('latest-log-label').textContent).toContain('ATAQUE MÁGICO');
    expect(screen.getByTestId('latest-log-dice-count').textContent).toBe('2');
    expect(screen.getByTestId('slot-2-used').textContent).toBe('1');

    // 4. Trait / Feat logs USAR
    const extraBtn = screen.getByTestId('dnd5e-grimoire-use-r_extra');
    expect(extraBtn.textContent).toBe('USAR');
    fireEvent.click(extraBtn);
    expect(screen.getByTestId('latest-log-label').textContent).toContain('TRAÇO USADO');

    // 5. Edit mode hides row triggers while preserving + CATÁLOGO SRD and + ADICIONAR LINHA
    fireEvent.click(screen.getByTestId('toggle-mode-btn'));
    expect(screen.queryByTestId('dnd5e-grimoire-cast-r_hold')).toBeNull();
    expect(screen.queryByTestId('dnd5e-grimoire-use-r_extra')).toBeNull();
    expect(screen.getByTestId('dnd5e-grimoire-catalog-btn')).toBeTruthy();
    expect(screen.getByText('ADICIONAR LINHA')).toBeTruthy();
  });

  it('preserves card_arcano Dnd5eSpellSlotsPanel and Spell Attack button intact', async () => {
    render(<GrimoireHarness initialSheet={buildTestDnd5eSheet()} cardId="card_arcano" />);
    await waitFor(() => expect(screen.getByTestId('dnd5e-spellcasting-panel')).toBeTruthy());
    expect(screen.getByTestId('dnd5e-spell-atk-btn')).toBeTruthy();
    expect(screen.getByTestId('dnd5e-spell-dc')).toBeTruthy();
  });

  it('handles malformed rows safely in buildGrimoireExistingKeys', () => {
    const keys = buildGrimoireExistingKeys([
      { id: undefined as unknown as string, col1: 42 as unknown as string, col2: '1ST' },
      { id: 'srd_magic-missile', col1: '  Mísseis Mágicos (3) ', col2: '1º' },
    ]);
    expect(keys.has('magic-missile')).toBe(true);
    expect(keys.has('misseis magicos')).toBe(true);
  });
});
