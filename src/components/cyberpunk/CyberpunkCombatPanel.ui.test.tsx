import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CyberpunkCombatPanel } from './CyberpunkCombatPanel';
import { createDefaultCyberpunkState, type CyberpunkState } from '../../core/cyberpunkRules';
import { getTranslations } from '../../core/i18n';
import { createFreshSheetForSystem, type CharacterSheetState } from '../../core/sheetModel';
import { useCyberpunkHandlers } from '../../hooks/useCyberpunkHandlers';

const i18n = getTranslations('pt-BR');

const CombatHarness: React.FC<{ initialOverrides?: Partial<CyberpunkState> }> = ({ initialOverrides }) => {
  const [sheet, setSheet] = useState<CharacterSheetState>(() => {
    const base = createFreshSheetForSystem('cyberpunk');
    return {
      ...base,
      cyberpunkState: { ...createDefaultCyberpunkState(), ...base.cyberpunkState, ...initialOverrides },
    };
  });
  const handlers = useCyberpunkHandlers({ updateSheet: (updater) => setSheet((prev) => updater(prev)), t: i18n });
  const cpState = sheet.cyberpunkState ?? createDefaultCyberpunkState();
  const hpField = sheet.cards.flatMap((c) => c.fields).find((f) => {
    const k = f.key.trim().toLowerCase();
    return f.kind === 'resource' && (f.id === 'f_pv' || f.id === 'f_hp' || k === 'pv' || k === 'hp');
  });
  const maxHp = Math.max(1, Math.round(typeof hpField?.max === 'number' && Number.isFinite(hpField.max) ? hpField.max : 12));
  const currentHp = Math.max(0, Math.round(typeof hpField?.value === 'number' && Number.isFinite(hpField.value) ? hpField.value : maxHp));

  return (
    <>
      <span data-testid="cp-test-hp">{`${currentHp}/${maxHp}`}</span>
      <CyberpunkCombatPanel
        cyberpunkState={cpState}
        currentHp={currentHp}
        maxHp={maxHp}
        t={i18n}
        handleApplyArmorDamage={handlers.handleApplyArmorDamage}
        handleRepairArmorSp={handlers.handleRepairArmorSp}
        handleAddCriticalInjury={handlers.handleAddCriticalInjury}
        handleToggleCriticalInjury={handlers.handleToggleCriticalInjury}
        handleRemoveCriticalInjury={handlers.handleRemoveCriticalInjury}
        handleExplodingD10Roll={handlers.handleExplodingD10Roll}
      />
    </>
  );
};

describe('CyberpunkCombatPanel UI (JSDOM)', () => {
  it('applies penetrating damage with SP ablation, blocks non-penetrating hits, and repairs SP', () => {
    render(<CombatHarness initialOverrides={{ armor: { head: { sp: 11, maxSp: 11 }, body: { sp: 11, maxSp: 11 } } }} />);
    const parseHp = () => screen.getByTestId('cp-test-hp').textContent!.split('/').map(Number);
    const [initialHp, maxHp] = parseHp();

    expect(screen.getByTestId('cp-armor-sp-body').textContent).toBe('11 / 11');
    expect(screen.getByTestId('cp-repair-sp-btn').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('cp-wound-badge').textContent).toBe(i18n.t('cyberpunk.combat.woundHealthy'));

    const dmgInput = screen.getByTestId('cp-damage-input');
    const applyBtn = screen.getByTestId('cp-apply-damage-btn');
    fireEvent.change(dmgInput, { target: { value: '11' } });
    fireEvent.click(applyBtn);
    expect(screen.getByTestId('cp-armor-sp-body').textContent).toBe('11 / 11');
    expect(parseHp()[0]).toBe(initialHp);
    expect(screen.getByTestId('cp-repair-sp-btn').getAttribute('aria-disabled')).toBe('true');

    const penDelta = Math.ceil(maxHp / 2);
    fireEvent.change(dmgInput, { target: { value: String(11 + penDelta) } });
    fireEvent.click(applyBtn);
    expect(screen.getByTestId('cp-armor-sp-body').textContent).toBe('10 / 11');
    expect(parseHp()[0]).toBe(Math.max(0, initialHp - penDelta));
    expect(screen.getByTestId('cp-wound-badge').textContent).toBe(i18n.t('cyberpunk.combat.woundSerious'));
    expect(screen.getByTestId('cp-wound-penalty')).toBeTruthy();
    expect(screen.getByTestId('cp-repair-sp-btn').getAttribute('aria-disabled')).toBeNull();

    fireEvent.click(screen.getByTestId('cp-repair-sp-btn'));
    expect(screen.getByTestId('cp-armor-sp-body').textContent).toBe('11 / 11');
    expect(screen.getByTestId('cp-repair-sp-btn').getAttribute('aria-disabled')).toBe('true');

    fireEvent.click(screen.getByTestId('cp-headshot-toggle'));
    expect(screen.getByTestId('cp-armor-loc-head').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('cp-headshot-toggle').getAttribute('aria-pressed')).toBe('true');
    const hpBeforeHead = parseHp()[0];
    fireEvent.change(dmgInput, { target: { value: '13' } });
    fireEvent.click(applyBtn);
    expect(screen.getByTestId('cp-armor-sp-head').textContent).toBe('10 / 11');
    expect(parseHp()[0]).toBe(Math.max(0, hpBeforeHead - 4));
    fireEvent.click(screen.getByTestId('cp-repair-sp-btn'));
    expect(screen.getByTestId('cp-armor-sp-head').textContent).toBe('11 / 11');
  });

  it('adds, toggles treated state, and removes Critical Injuries, and rolls exploding d10', () => {
    render(<CombatHarness initialOverrides={{ criticalInjuries: [] }} />);
    expect(screen.getByText(i18n.t('cyberpunk.combat.critInjuriesEmpty'))).toBeTruthy();
    expect(screen.getByTestId('cp-add-injury-btn').getAttribute('aria-disabled')).toBe('true');

    fireEvent.change(screen.getByTestId('cp-injury-name-input'), { target: { value: 'Broken Leg' } });
    fireEvent.change(screen.getByTestId('cp-injury-effect-input'), { target: { value: '-4 MOVE' } });
    fireEvent.click(screen.getByTestId('cp-add-injury-btn'));

    const toggleBtn = screen.getByTestId(/^cp-injury-toggle-/);
    const id = toggleBtn.getAttribute('data-testid')!.replace('cp-injury-toggle-', '');
    expect(toggleBtn.getAttribute('aria-pressed')).toBe('false');
    expect(toggleBtn.textContent).toBe(i18n.t('cyberpunk.combat.critInjuryActive'));

    fireEvent.click(toggleBtn);
    expect(toggleBtn.getAttribute('aria-pressed')).toBe('true');
    expect(toggleBtn.textContent).toBe(i18n.t('cyberpunk.combat.critInjuryTreated'));

    fireEvent.click(toggleBtn);
    expect(toggleBtn.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(screen.getByTestId(`cp-injury-remove-${id}`));
    expect(screen.queryByTestId(`cp-injury-toggle-${id}`)).toBeNull();
    expect(screen.getByText(i18n.t('cyberpunk.combat.critInjuriesEmpty'))).toBeTruthy();

    fireEvent.click(screen.getByTestId('cp-roll-d10-btn'));
    expect(screen.getByTestId('cp-last-roll')).toBeTruthy();
    for (const btn of screen.getAllByRole('button')) expect(btn.getAttribute('type')).toBe('button');
  });

  it('prevents clearing input when at 20-critical-injury cap', () => {
    const fullInjuries = Array.from({ length: 20 }, (_, i) => ({
      id: `inj_${i}`, name: `Injury ${i}`, effect: '-1', treated: false,
    }));
    render(<CombatHarness initialOverrides={{ criticalInjuries: fullInjuries }} />);
    const nameInput = screen.getByTestId('cp-injury-name-input') as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: 'Overflow Injury' } });
    const addBtn = screen.getByTestId('cp-add-injury-btn');
    expect(addBtn.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(addBtn);
    expect(nameInput.value).toBe('Overflow Injury');
    expect(screen.getAllByTestId(/^cp-injury-toggle-/)).toHaveLength(20);
  });
});
