// @vitest-environment jsdom
import '../../test/setupJsdom';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTranslator } from '../../core/i18n';
import { getTokenConditionsForSystem } from '../../core/vtt/tokenConditions';
import { createVttScene } from '../../core/vtt/vttSceneModel';
import { rollContextualInitiative, VttInitiativePanel } from './VttInitiativePanel';
import { VttTokenConditionsPicker } from './VttTokenConditionsPicker';

describe('VTT system-scoped conditions & contextual initiative (JSDOM)', () => {
  const t = createTranslator('en');

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rolls contextual initiative without exploding dice in Cyberpunk RED or WoD V20', () => {
    const dndRng = vi.fn(() => 0.5);
    expect(rollContextualInitiative('dnd5e', -2, dndRng)).toEqual({ sides: 20, die: 11, modifier: -2, total: 9 });
    expect(dndRng).toHaveBeenCalledTimes(1);

    const cpHigh = vi.fn(() => 0.99);
    expect(rollContextualInitiative('cyberpunk', 6, cpHigh)).toEqual({ sides: 10, die: 10, modifier: 6, total: 16 });
    expect(cpHigh).toHaveBeenCalledTimes(1);

    const cpLow = vi.fn(() => 0.0);
    expect(rollContextualInitiative('cyberpunk', 4, cpLow)).toEqual({ sides: 10, die: 1, modifier: 4, total: 5 });
    expect(cpLow).toHaveBeenCalledTimes(1);

    const v20Rng = vi.fn(() => 0.7);
    expect(rollContextualInitiative('wod-v20', 7, v20Rng)).toEqual({ sides: 10, die: 8, modifier: 7, total: 15 });
    expect(v20Rng).toHaveBeenCalledTimes(1);
  });

  it('scopes token conditions by scene system and keeps legacy out-of-scope active conditions removable', () => {
    const onToggle = vi.fn();
    const { rerender } = render(
      <VttTokenConditionsPicker activeConditions={[]} systemId="dnd5e" t={t} onToggle={onToggle} />,
    );
    expect(screen.getByTestId('vtt-cond-btn-concentrating')).toBeTruthy();
    expect(screen.queryByTestId('vtt-cond-btn-frenzy')).toBeNull();
    expect(screen.queryByTestId('vtt-cond-btn-seriously_wounded')).toBeNull();

    const fullCyber = getTokenConditionsForSystem('cyberpunk').slice(0, 7).map((c) => c.id);
    rerender(
      <VttTokenConditionsPicker
        activeConditions={[...fullCyber, 'concentrating']}
        systemId="cyberpunk"
        t={t}
        onToggle={onToggle}
      />,
    );
    expect(screen.getByTestId('vtt-cond-btn-seriously_wounded')).toBeTruthy();
    expect(screen.queryByTestId('vtt-cond-btn-charmed')).toBeNull();

    const legacyBtn = screen.getByTestId('vtt-cond-btn-concentrating');
    expect(legacyBtn.getAttribute('aria-pressed')).toBe('true');
    expect(legacyBtn.getAttribute('data-legacy-scope')).toBe('true');
    expect(legacyBtn.getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(legacyBtn);
    expect(onToggle).toHaveBeenCalledWith('concentrating');

    rerender(<VttTokenConditionsPicker activeConditions={[]} systemId="wod-v5" t={t} onToggle={onToggle} />);
    expect(screen.getByTestId('vtt-cond-btn-frenzy')).toBeTruthy();
    expect(screen.getByTestId('vtt-cond-btn-torpor')).toBeTruthy();
    expect(screen.queryByTestId('vtt-cond-btn-concentrating')).toBeNull();
  });

  it('provides contextual quick-roll shortcuts with htmlFor labels for D&D 5e, Cyberpunk RED, and WoD V20', () => {
    const onAdd = vi.fn();
    const selected = { id: 'tok-1', name: 'V', x: 0, y: 0, sizeCells: 1, color: '#000', label: 'V', isHidden: false };

    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const { rerender } = render(
      <VttInitiativePanel
        scene={createVttScene({ systemId: 'dnd5e' })}
        selectedToken={selected}
        t={t}
        onAddInitiative={onAdd}
        onRemoveInitiative={vi.fn()}
        onNextTurn={vi.fn()}
      />,
    );
    const dndMod = screen.getByLabelText('Mod (DEX)') as HTMLInputElement;
    expect(dndMod.id).toBeTruthy();
    expect(screen.getByLabelText('Actor')).toBeTruthy();
    expect(screen.getByLabelText('Initiative')).toBeTruthy();
    fireEvent.change(dndMod, { target: { value: '3' } });
    fireEvent.click(screen.getByTestId('vtt-init-roll-btn'));
    expect(onAdd).toHaveBeenLastCalledWith('V', 23, 'tok-1');
    expect(screen.getByTestId('vtt-init-roll-result').textContent).toContain('1d20 (20) + 3 = 23');

    rerender(
      <VttInitiativePanel
        scene={createVttScene({ systemId: 'cyberpunk' })}
        selectedToken={null}
        t={t}
        onAddInitiative={onAdd}
        onRemoveInitiative={vi.fn()}
        onNextTurn={vi.fn()}
      />,
    );
    expect(screen.getByTestId('vtt-init-rule-hint').textContent).toContain('no crit/fumble explosion');
    fireEvent.change(screen.getByLabelText('Actor'), { target: { value: 'Solo' } });
    fireEvent.change(screen.getByLabelText('REF Stat'), { target: { value: '8' } });
    fireEvent.click(screen.getByTestId('vtt-init-roll-btn'));
    expect(onAdd).toHaveBeenLastCalledWith('Solo', 18);
    expect(screen.getByTestId('vtt-init-roll-result').textContent).toContain('1d10 (10) + 8 = 18');

    vi.spyOn(Math, 'random').mockReturnValue(0.4);
    rerender(
      <VttInitiativePanel
        scene={createVttScene({ systemId: 'wod-v20' })}
        selectedToken={selected}
        t={t}
        onAddInitiative={onAdd}
        onRemoveInitiative={vi.fn()}
        onNextTurn={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText('Base (DEX+WITS)'), { target: { value: '6' } });
    fireEvent.click(screen.getByTestId('vtt-init-roll-btn'));
    expect(onAdd).toHaveBeenLastCalledWith('V', 11, 'tok-1');
    expect(screen.getByTestId('vtt-init-roll-result').textContent).toContain('1d10 (5) + 6 = 11');
  });

  it('shows WoD V5 narrative order notice without roll button while preserving manual add and Next Turn', () => {
    const onAdd = vi.fn();
    const onNextTurn = vi.fn();
    render(
      <VttInitiativePanel
        scene={createVttScene({ systemId: 'wod-v5', initiative: [{ id: 'i1', name: 'Elena', initiative: 2 }] })}
        selectedToken={null}
        t={t}
        onAddInitiative={onAdd}
        onRemoveInitiative={vi.fn()}
        onNextTurn={onNextTurn}
      />,
    );

    expect(screen.getByTestId('vtt-init-v5-notice').textContent).toContain('Narrative / Simultaneous Order (V5)');
    expect(screen.queryByTestId('vtt-init-roll-btn')).toBeNull();

    fireEvent.change(screen.getByLabelText('Actor'), { target: { value: 'Brujah' } });
    fireEvent.change(screen.getByLabelText('Initiative'), { target: { value: '3' } });
    fireEvent.click(screen.getByTestId('vtt-init-add-btn'));
    expect(onAdd).toHaveBeenCalledWith('Brujah', 3);

    fireEvent.click(screen.getByTestId('vtt-next-turn-btn'));
    expect(onNextTurn).toHaveBeenCalledTimes(1);
  });

  it('scopes roll result to scene.id, parses scientific-notation modifiers, and caps Actor length at 120', () => {
    const onAdd = vi.fn();
    vi.spyOn(Math, 'random').mockReturnValue(0.0);
    const { rerender } = render(
      <VttInitiativePanel
        scene={createVttScene({ id: 'scene-1', systemId: 'dnd5e' })}
        selectedToken={null}
        t={t}
        onAddInitiative={onAdd}
        onRemoveInitiative={vi.fn()}
        onNextTurn={vi.fn()}
      />,
    );

    const actorInput = screen.getByLabelText('Actor') as HTMLInputElement;
    expect(actorInput.maxLength).toBe(120);
    fireEvent.change(actorInput, { target: { value: 'Wizard' } });
    fireEvent.change(screen.getByLabelText('Mod (DEX)'), { target: { value: '1e2' } });
    fireEvent.click(screen.getByTestId('vtt-init-roll-btn'));
    expect(onAdd).toHaveBeenLastCalledWith('Wizard', 101);
    expect(screen.getByTestId('vtt-init-roll-result').textContent).toContain('1d20 (1) + 100 = 101');

    rerender(
      <VttInitiativePanel
        scene={createVttScene({ id: 'scene-2', systemId: 'dnd5e' })}
        selectedToken={null}
        t={t}
        onAddInitiative={onAdd}
        onRemoveInitiative={vi.fn()}
        onNextTurn={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('vtt-init-roll-result')).toBeNull();
  });
});
