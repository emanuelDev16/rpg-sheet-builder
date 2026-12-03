import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TabNav } from '../TabNav';
import { WodRelationshipMapView } from './WodRelationshipMapView';
import { getTranslations } from '../../core/i18n';
import {
  addTouchstone,
  type CharacterSheetState,
  createCyberpunkPreset,
  createDnd5ePreset,
  createWorldOfDarknessV5Sheet,
  updateFieldValue,
} from '../../core/sheetModel';
import { getSystemAdapter } from '../../core/systems/registry';
import type { ThemeMode } from '../../utils/theme';

const bundle = getTranslations('pt-BR');
const t = bundle.t;

function buildSeedableWodSheet(): CharacterSheetState {
  const base = addTouchstone(
    updateFieldValue(updateFieldValue(createWorldOfDarknessV5Sheet(), 'f_nome', 'Helena Moreau'), 'f_sire', 'Marcus Vane'),
    { id: 'ts_1', conviction: 'Proteger inocentes', touchstone: 'Lucas Silva' },
  );
  return {
    ...base,
    cards: [
      ...base.cards,
      {
        id: 'card_backgrounds',
        tab: 'geral',
        code: '//ANTECEDENTES',
        title: 'ANTECEDENTES',
        colSpan: 1,
        fields: [{ id: 'f_allies', key: 'allies', label: 'Aliados (Polícia)', kind: 'number', value: 2 }],
      },
    ],
  };
}

const Harness: React.FC<{ initialSheet: CharacterSheetState; theme?: ThemeMode }> = ({
  initialSheet,
  theme = 'light',
}) => {
  const [sheet, setSheet] = useState(initialSheet);
  return (
    <WodRelationshipMapView
      sheet={sheet}
      theme={theme}
      t={t}
      onUpdateSheet={(updater) => setSheet((prev) => updater(prev))}
      onBackToSheet={() => {}}
    />
  );
};

describe('WodRelationshipMapView UI (JSDOM)', () => {
  it('auto-seeds PC, Sire, Touchstone, and Allies when clicking Import from Sheet', () => {
    render(<Harness initialSheet={buildSeedableWodSheet()} />);
    expect(screen.queryByTestId('relmap-svg-canvas')).toBeNull();

    fireEvent.click(screen.getByTestId('relmap-seed-btn'));

    const svg = screen.getByTestId('relmap-svg-canvas');
    expect(svg.getAttribute('role')).toBe('group');
    expect(svg.getAttribute('viewBox')).toBe('0 0 1000 700');
    expect(svg.textContent).toContain('Helena Moreau');
    expect(svg.textContent).toContain('Marcus Vane');
    expect(svg.textContent).toContain('Lucas Silva');
    expect(screen.getAllByRole('button', { name: /Helena Moreau|Marcus Vane|Lucas Silva/i }).length).toBeGreaterThanOrEqual(3);

    // Directional Sire edge must terminate on the target node border rather than its center (500, 350)
    const sireLine = svg.querySelector('.wod-relmap-edge-neutral');
    expect(sireLine).toBeTruthy();
    const x2 = Number(sireLine!.getAttribute('x2'));
    const y2 = Number(sireLine!.getAttribute('y2'));
    expect(Math.hypot(x2 - 500, y2 - 350)).toBeGreaterThanOrEqual(20);

    // Keyboard ArrowRight nudges node coordinates
    const sireNode = screen.getByRole('button', { name: /Marcus Vane/i });
    const beforeTransform = sireNode.getAttribute('transform');
    fireEvent.keyDown(sireNode, { key: 'ArrowRight' });
    expect(screen.getByRole('button', { name: /Marcus Vane/i }).getAttribute('transform')).not.toBe(beforeTransform);
  });

  it('switches between Graph and List modes and renders nodes and edges in both', () => {
    render(<Harness initialSheet={buildSeedableWodSheet()} />);
    fireEvent.click(screen.getByTestId('relmap-seed-btn'));

    expect(screen.getByTestId('relmap-mode-graph').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('relmap-svg-canvas')).toBeTruthy();

    fireEvent.click(screen.getByTestId('relmap-mode-list'));
    expect(screen.getByTestId('relmap-mode-list').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('relmap-list-view')).toBeTruthy();
    expect(screen.getByTestId('relmap-list-view').textContent).toContain('Marcus Vane');
    expect(screen.getByTestId('relmap-list-view').textContent).toContain('Sire');

    fireEvent.click(screen.getByTestId('relmap-mode-graph'));
    expect(screen.getByTestId('relmap-svg-canvas')).toBeTruthy();
  });

  it('defaults to List mode on eink theme and narrow viewports (< 768px) while remaining toggleable', () => {
    const { unmount } = render(<Harness initialSheet={buildSeedableWodSheet()} theme="eink" />);
    expect(screen.getByTestId('relmap-mode-list').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByTestId('relmap-seed-btn'));
    expect(screen.getByTestId('relmap-list-view')).toBeTruthy();
    fireEvent.click(screen.getByTestId('relmap-mode-graph'));
    expect(screen.getByTestId('relmap-svg-canvas')).toBeTruthy();
    unmount();

    const prevWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 });
    try {
      render(<Harness initialSheet={buildSeedableWodSheet()} theme="light" />);
      expect(screen.getByTestId('relmap-mode-list').getAttribute('aria-pressed')).toBe('true');
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: prevWidth });
    }
  });

  it('adds a node, links it with a hostile edge, and prunes its edges upon deletion', () => {
    render(<Harness initialSheet={buildSeedableWodSheet()} />);
    fireEvent.click(screen.getByTestId('relmap-seed-btn'));
    fireEvent.click(screen.getByTestId('relmap-mode-list'));

    fireEvent.click(screen.getByTestId('relmap-add-node-btn'));
    const nodeForm = screen.getByTestId('relmap-node-form');
    const nameInput = nodeForm.querySelector('input[type="text"]') as HTMLInputElement;
    // IME guard check: composing Enter must not submit
    fireEvent.change(nameInput, { target: { value: 'Darius' } });
    fireEvent.keyDown(nameInput, { key: 'Enter', isComposing: true });
    expect(screen.getByTestId('relmap-node-form')).toBeTruthy();

    fireEvent.click(screen.getByTestId('relmap-node-save'));
    expect(screen.getByTestId('relmap-list-view').textContent).toContain('Darius');

    fireEvent.click(screen.getByTestId('relmap-add-edge-btn'));
    const edgeForm = screen.getByTestId('relmap-edge-form');
    const edgeInput = edgeForm.querySelector('input[type="text"]') as HTMLInputElement;
    const selects = edgeForm.querySelectorAll('select');
    fireEvent.change(edgeInput, { target: { value: 'Vingança' } });
    fireEvent.change(selects[0], { target: { value: 'hostile' } });
    const dariusOption = Array.from(selects[2].options).find((o) => o.text === 'Darius');
    expect(dariusOption).toBeTruthy();
    fireEvent.change(selects[2], { target: { value: dariusOption!.value } });
    fireEvent.click(screen.getByTestId('relmap-edge-save'));

    expect(screen.getByTestId('relmap-list-view').textContent).toContain('Vingança');

    // Deleting a node while an edge editor is open closes the edge editor so no stale IDs remain
    fireEvent.click(screen.getByTestId('relmap-add-edge-btn'));
    expect(screen.getByTestId('relmap-edge-form')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: `${t('wod.relMap.deleteBtn')} Darius` }));
    expect(screen.queryByTestId('relmap-edge-form')).toBeNull();
    expect(screen.getByTestId('relmap-list-view').textContent).not.toContain('Darius');
    expect(screen.getByTestId('relmap-list-view').textContent).not.toContain('Vingança');
  });

  it('gates TabNav relmap button strictly via adapter.capabilities.supportsRelationshipMap', () => {
    const wodSheet = createWorldOfDarknessV5Sheet();
    const dndSheet = createDnd5ePreset();
    const cpSheet = createCyberpunkPreset();
    const onToggle = vi.fn();

    const { rerender } = render(
      <TabNav
        activeTab="geral"
        systemId="wod"
        language="pt-BR"
        t={bundle.tabNav}
        onSelectTab={() => {}}
        characterName="Helena"
        mode="jogo"
        onChangeCharacterName={() => {}}
        supportsRelationshipMap={getSystemAdapter(wodSheet).capabilities.supportsRelationshipMap}
        isRelationshipMapOpen={false}
        onToggleRelationshipMap={onToggle}
      />,
    );
    const btn = screen.getByTestId('tabnav-relmap-btn');
    expect(btn.textContent).toBe('// MAPA');
    expect(screen.getByRole('tab', { name: /ATRIBUTOS/i }).getAttribute('tabindex')).toBe('0');
    fireEvent.click(btn);
    expect(onToggle).toHaveBeenCalledTimes(1);

    rerender(
      <TabNav
        activeTab="geral"
        systemId="wod"
        language="pt-BR"
        t={bundle.tabNav}
        onSelectTab={() => {}}
        characterName="Helena"
        mode="jogo"
        onChangeCharacterName={() => {}}
        supportsRelationshipMap={getSystemAdapter(wodSheet).capabilities.supportsRelationshipMap}
        isRelationshipMapOpen={true}
        onToggleRelationshipMap={onToggle}
      />,
    );
    expect(screen.getByRole('tab', { name: /ATRIBUTOS/i }).getAttribute('tabindex')).toBe('0');
    expect(screen.getByRole('tab', { name: /ATRIBUTOS/i }).getAttribute('aria-selected')).toBe('false');

    rerender(
      <TabNav
        activeTab="geral"
        systemId="dnd5e"
        language="pt-BR"
        t={bundle.tabNav}
        onSelectTab={() => {}}
        characterName="Aria"
        mode="jogo"
        onChangeCharacterName={() => {}}
        supportsRelationshipMap={getSystemAdapter(dndSheet).capabilities.supportsRelationshipMap}
        isRelationshipMapOpen={false}
        onToggleRelationshipMap={onToggle}
      />,
    );
    expect(screen.queryByTestId('tabnav-relmap-btn')).toBeNull();

    rerender(
      <TabNav
        activeTab="geral"
        systemId="cyberpunk"
        language="pt-BR"
        t={bundle.tabNav}
        onSelectTab={() => {}}
        characterName="V"
        mode="jogo"
        onChangeCharacterName={() => {}}
        supportsRelationshipMap={getSystemAdapter(cpSheet).capabilities.supportsRelationshipMap}
        isRelationshipMapOpen={false}
        onToggleRelationshipMap={onToggle}
      />,
    );
    expect(screen.queryByTestId('tabnav-relmap-btn')).toBeNull();
  });
});
