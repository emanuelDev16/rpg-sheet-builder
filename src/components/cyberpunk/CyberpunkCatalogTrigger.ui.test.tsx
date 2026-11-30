import React, { useMemo, useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BentoCard } from '../BentoCard';
import { CyberpunkCyberwarePanel } from './CyberpunkCyberwarePanel';
import { CyberpunkWeaponsPanel } from './CyberpunkWeaponsPanel';
import { createDefaultCyberpunkState, type CyberpunkState } from '../../core/cyberpunkRules';
import { getTranslations } from '../../core/i18n';
import {
  addRepeatableRow, createCyberpunkPreset, createDnd5ePreset, createFreshSheetForSystem,
  createWorldOfDarknessSheet, evaluateSheet, updateCardSchema, type CharacterSheetState,
} from '../../core/sheetModel';
import { cyberpunkAdapter } from '../../core/systems/cyberpunkAdapter';
import { getSystemAdapter } from '../../core/systems/registry';
import { useCyberpunkHandlers } from '../../hooks/useCyberpunkHandlers';

const i18n = getTranslations('pt-BR');

const PanelsHarness: React.FC<{
  initialOverrides?: Partial<CyberpunkState>;
  loadCatalog: NonNullable<typeof cyberpunkAdapter.loadCatalog>;
}> = ({ initialOverrides, loadCatalog }) => {
  const [sheet, setSheet] = useState<CharacterSheetState>(() => {
    const base = createCyberpunkPreset();
    return { ...base, cyberpunkState: { ...createDefaultCyberpunkState(), ...base.cyberpunkState, ...initialOverrides } };
  });
  const handlers = useCyberpunkHandlers({ updateSheet: (u) => setSheet((prev) => u(prev)), t: i18n });
  const cpState = sheet.cyberpunkState ?? createDefaultCyberpunkState();
  return (
    <>
      <CyberpunkWeaponsPanel cyberpunkState={cpState} t={i18n.cards} loadCatalog={loadCatalog} {...handlers} />
      <CyberpunkCyberwarePanel cyberpunkState={cpState} t={i18n.cards} loadCatalog={loadCatalog} {...handlers} />
    </>
  );
};

const BentoGearHarness: React.FC<{
  initialSheet: CharacterSheetState;
  cardId: string;
  loadCatalog?: typeof cyberpunkAdapter.loadCatalog;
  onAddRowSpy?: (fieldId: string) => void;
  onSnapshot?: (sheet: CharacterSheetState) => void;
}> = ({ initialSheet, cardId, loadCatalog, onAddRowSpy, onSnapshot }) => {
  const [sheet, setSheet] = useState(initialSheet);
  const evaluation = useMemo(() => evaluateSheet(sheet), [sheet]);
  const baseAdapter = useMemo(() => getSystemAdapter(sheet), [sheet]);
  const adapter = useMemo(
    () => (loadCatalog && baseAdapter.id === 'cyberpunk' ? { ...baseAdapter, loadCatalog } : baseAdapter),
    [baseAdapter, loadCatalog],
  );
  React.useEffect(() => { onSnapshot?.(sheet); }, [sheet, onSnapshot]);
  const card = sheet.cards.find((c) => c.id === cardId) ?? sheet.cards[0]!;
  const noop = () => {};
  return (
    <BentoCard
      card={card} mode="jogo" systemId={sheet.systemId} rulePreset={sheet.rulePreset}
      adapter={adapter} evaluation={evaluation} t={i18n.cards}
      onChangeValue={noop} onAdjustResource={noop} onRoll={noop}
      onAddRow={(fid) => { onAddRowSpy?.(fid); setSheet((prev) => addRepeatableRow(prev, fid, `man_${Date.now()}`)); }}
      onUpdateRow={noop} onRemoveRow={noop} onUpdateSchema={noop} onRemoveField={noop} onAddField={noop}
      onUpdateCard={(cid, patch) => setSheet((prev) => updateCardSchema(prev, cid, patch))} onRemoveCard={noop}
    />
  );
};

describe('CyberpunkCatalogTrigger UI (JSDOM)', () => {
  it('lazy-loads weapons section, prevents duplicates, adds mapped weapon, and enforces 20-weapon cap', async () => {
    const loader = vi.fn(() => cyberpunkAdapter.loadCatalog!());
    const { rerender } = render(
      <PanelsHarness
        loadCatalog={loader}
        initialOverrides={{
          weapons: [{ id: 'w1', name: 'Pistola Tática Leve', skillKey: 'handgun', damageFormula: '1d6', rof: 2, ammoCurrent: 14, ammoMax: 14 }],
        }}
      />,
    );

    expect(loader).not.toHaveBeenCalled();
    const openBtn = screen.getByTestId('cp-catalog-btn-weapons');
    expect(openBtn.textContent).toContain('+ CATÁLOGO');
    fireEvent.click(openBtn);

    await waitFor(() => expect(screen.getByTestId('catalog-section-tab-weapons')).toBeTruthy());
    expect(loader).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('catalog-section-tab-weapons').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('catalog-picker-dialog').parentElement?.parentElement).toBe(document.body);
    for (const btn of screen.getAllByRole('button')) expect(btn.getAttribute('type')).toBe('button');

    const dupBtn = screen.getByTestId('catalog-select-wpn-pistol-light');
    expect(dupBtn.getAttribute('aria-disabled')).toBe('true');
    expect(within(screen.getByTestId('catalog-item-wpn-pistol-light')).getByText('JÁ NA FICHA')).toBeTruthy();
    fireEvent.click(dupBtn);
    expect(screen.getAllByTestId(/^cp-weapon-row-/)).toHaveLength(1);

    fireEvent.click(screen.getByTestId('catalog-select-wpn-rifle-assault'));
    await waitFor(() => expect(screen.getAllByTestId(/^cp-weapon-row-/)).toHaveLength(2));
    expect(within(screen.getByTestId('cyberpunk-weapons-panel')).getByText('Fuzil de Assalto Modular')).toBeTruthy();
    expect(screen.getByTestId('catalog-select-wpn-rifle-assault').getAttribute('aria-disabled')).toBe('true');

    const nearCapWeapons = Array.from({ length: 19 }, (_, i) => ({
      id: `cap_${i}`, name: `Arm ${i}`, skillKey: 'handgun', damageFormula: '2d6', rof: 1, ammoCurrent: 8, ammoMax: 8,
    }));
    rerender(<PanelsHarness key="cap-wpn" loadCatalog={loader} initialOverrides={{ weapons: nearCapWeapons }} />);
    const cappedBtn = screen.getByTestId('cp-catalog-btn-weapons');
    fireEvent.click(cappedBtn);
    await waitFor(() => expect(screen.getByTestId('catalog-select-wpn-pistol-medium')).toBeTruthy());
    fireEvent.click(screen.getByTestId('catalog-select-wpn-pistol-medium'));
    await waitFor(() => expect(screen.queryByTestId('catalog-picker-dialog')).toBeNull());
    expect(cappedBtn.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(cappedBtn);
    expect(screen.queryByTestId('catalog-picker-dialog')).toBeNull();
  });

  it('lazy-loads cyberware section, prevents duplicates, recalculates Humanity/EMP, and enforces 40-implant cap', async () => {
    const loader = vi.fn(() => cyberpunkAdapter.loadCatalog!());
    const { rerender } = render(
      <PanelsHarness
        loadCatalog={loader}
        initialOverrides={{
          humanity: { current: 30, max: 60, baseEmp: 6 },
          cyberware: [{ id: 'cw_1', name: 'Barramento Sináptico', slot: 'neural', humanityLoss: 7 }],
        }}
      />,
    );

    expect(screen.getByTestId('cp-humanity-value').textContent).toBe('53 / 60');
    expect(screen.getByTestId('cp-effective-emp-value').textContent).toBe('5');

    fireEvent.click(screen.getByTestId('cp-catalog-btn-cyberware'));
    await waitFor(() => expect(screen.getByTestId('catalog-section-tab-cyberware')).toBeTruthy());
    expect(screen.getByTestId('catalog-select-cw-neural-bus').getAttribute('aria-disabled')).toBe('true');

    fireEvent.click(screen.getByTestId('catalog-select-cw-neural-reflex'));
    await waitFor(() => expect(screen.getByTestId('cp-humanity-value').textContent).toBe('39 / 60'));
    expect(screen.getByTestId('cp-effective-emp-value').textContent).toBe('3');

    fireEvent.click(screen.getByTestId('catalog-select-cw-ext-plating'));
    await waitFor(() => expect(screen.getByTestId('cp-humanity-value').textContent).toBe('25 / 60'));
    expect(screen.getByTestId('cp-effective-emp-value').textContent).toBe('2');
    expect(screen.getByTestId('cp-cyberpsychosis-badge')).toBeTruthy();

    const fullCw = Array.from({ length: 40 }, (_, i) => ({ id: `cw_${i}`, name: `Mod ${i}`, slot: 'neural', humanityLoss: 0 }));
    rerender(<PanelsHarness key="cap-cw" loadCatalog={loader} initialOverrides={{ cyberware: fullCw }} />);
    expect(screen.getByTestId('cp-catalog-btn-cyberware').getAttribute('aria-disabled')).toBe('true');
  });

  it('wires + CATÁLOGO to Cyberpunk programs_gear repeatable list and keeps non-target systems/cards isolated', async () => {
    let latestSheet = createCyberpunkPreset();
    const fList = latestSheet.cards.find((c) => c.id === 'card_grimorio')!.fields.find((f) => f.id === 'f_lista_magias')!;
    fList.rows = [{ id: 'r_pre', col1: 'Protocolo Turbo-Scan', col2: 'BOOSTER · +2 SPD' }];

    const loader = vi.fn(() => cyberpunkAdapter.loadCatalog!());
    const addRowSpy = vi.fn();
    const { rerender } = render(
      <BentoGearHarness
        initialSheet={latestSheet} cardId="card_grimorio" loadCatalog={loader}
        onAddRowSpy={addRowSpy} onSnapshot={(s) => { latestSheet = s; }}
      />,
    );

    expect(screen.getByText('ADICIONAR LINHA')).toBeTruthy();
    const gearBtn = screen.getByTestId('cp-catalog-btn-programs_gear');
    expect(loader).not.toHaveBeenCalled();
    fireEvent.click(gearBtn);

    await waitFor(() => expect(screen.getByTestId('catalog-section-tab-programs_gear')).toBeTruthy());
    expect(screen.getByTestId('catalog-select-prg-boost-speed').getAttribute('aria-disabled')).toBe('true');

    fireEvent.click(screen.getByTestId('catalog-select-prg-ice-breaker'));
    await waitFor(() => {
      const rows = latestSheet.cards.find((c) => c.id === 'card_grimorio')?.fields.find((f) => f.id === 'f_lista_magias')?.rows ?? [];
      expect(rows.some((r) => r.id === 'cp_prg-ice-breaker' && r.col1 === 'Rompe-Gelo Cinético' && r.col2 === 'ANTI-ICE · 3d6 ICE')).toBe(true);
    });

    fireEvent.click(screen.getByTestId('catalog-add-custom-btn'));
    expect(addRowSpy).toHaveBeenCalledWith('f_lista_magias');
    expect(screen.queryByTestId('catalog-picker-dialog')).toBeNull();

    rerender(<BentoGearHarness key="cp-inv" initialSheet={latestSheet} cardId="card_inventario" loadCatalog={loader} />);
    expect(screen.queryByTestId('cp-catalog-btn-programs_gear')).toBeNull();

    rerender(<BentoGearHarness key="wod" initialSheet={createWorldOfDarknessSheet()} cardId="card_grimorio" />);
    expect(screen.queryByTestId('cp-catalog-btn-programs_gear')).toBeNull();

    rerender(<BentoGearHarness key="dnd" initialSheet={createDnd5ePreset()} cardId="card_grimorio" />);
    expect(screen.queryByTestId('cp-catalog-btn-programs_gear')).toBeNull();

    const blankSheet: CharacterSheetState = {
      ...createFreshSheetForSystem('blank'),
      cards: [{
        id: 'card_blank_gear', tab: 'geral', code: '//GEAR', title: 'GEAR', colSpan: 1,
        fields: [{ id: 'f_blank_rep', key: 'programs_gear', label: 'LIST', kind: 'repeatable', columns: ['ITEM', 'TAG'], col2Type: 'text', rows: [] }],
      }],
    };
    rerender(<BentoGearHarness key="blank" initialSheet={blankSheet} cardId="card_blank_gear" />);
    expect(screen.queryByTestId('cp-catalog-btn-programs_gear')).toBeNull();
  });
});
