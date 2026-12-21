// @vitest-environment jsdom
import '../../test/setupJsdom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createTranslator } from '../../core/i18n';
import { createNpcFromTemplate, npcToVttToken, type StorytellerNpc } from '../../core/storytellerNpcs';
import { resolveNpcQuickRoll } from '../../core/storytellerNpcRolls';
import type { StorytellerNpcStore } from '../../core/storytellerNpcStore';
import type { NpcPoolKind } from './NpcStatblockCard';
import { StorytellerNpcView } from './StorytellerNpcView';

function makeMemoryStore(initial: StorytellerNpc[] = []): StorytellerNpcStore {
  const map = new Map<string, StorytellerNpc>(initial.map((n) => [n.id, n]));
  return {
    async list() {
      return Array.from(map.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    async save(npc) {
      map.set(npc.id, npc);
      return true;
    },
    async remove(id) {
      map.delete(id);
    },
    async clear() {
      map.clear();
    },
  };
}

describe('StorytellerNpcView UI (JSDOM)', () => {
  const t = createTranslator('en');

  it('spawns starter archetypes and custom NPC and persists across remounts', async () => {
    const store = makeMemoryStore();
    const { unmount } = render(
      <StorytellerNpcView
        t={t}
        storeOverride={store}
        onBackToSheet={vi.fn()}
        onNpcRoll={vi.fn()}
        onSendNpcToVtt={vi.fn(async () => true)}
      />,
    );

    expect(screen.getByTestId('gm-npc-empty')).toBeTruthy();
    fireEvent.click(screen.getByTestId('gm-spawn-vampire_neonate'));
    fireEvent.click(screen.getByTestId('gm-spawn-custom'));

    expect(screen.getByTestId('gm-npc-count').textContent).toBe('2 NPC(S)');
    expect(screen.getByRole('heading', { name: 'Vampire Neonate' })).toBeTruthy();

    await waitFor(async () => {
      expect(await store.list()).toHaveLength(2);
    });
    unmount();

    render(
      <StorytellerNpcView
        t={t}
        storeOverride={store}
        onBackToSheet={vi.fn()}
        onNpcRoll={vi.fn()}
        onSendNpcToVtt={vi.fn(async () => true)}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('gm-npc-count').textContent).toBe('2 NPC(S)');
    });
    expect(screen.getByRole('heading', { name: 'Vampire Neonate' })).toBeTruthy();

    const spawnButtons = Array.from(document.querySelectorAll('[data-testid^="gm-spawn-"]'));
    expect(spawnButtons.length).toBeGreaterThan(4);
    for (const btn of spawnButtons) {
      const text = (btn.textContent ?? '').trim();
      expect(text.length).toBeGreaterThan(0);
      expect(text).not.toContain('storyteller.');
    }
    fireEvent.click(screen.getByTestId('gm-spawn-dnd_guard'));
    expect(screen.getByRole('heading', { name: 'Guard (5e)' })).toBeTruthy();
    const guardCard = screen.getByRole('heading', { name: 'Guard (5e)' }).closest('article');
    expect(guardCard?.textContent).toContain('Guard (5e)');
  });

  it('executes 1-click Physical/Social/Mental rolls, updates Health/Willpower, and bridges to VTT', async () => {
    const store = makeMemoryStore();
    const onNpcRoll = vi.fn((_npc: StorytellerNpc, _kind: NpcPoolKind) => ({ total: 4, rolls: [9, 7, 6, 8, 2, 3, 4] }));
    const onSendNpcToVtt = vi.fn(async () => true);

    render(
      <StorytellerNpcView
        t={t}
        storeOverride={store}
        onBackToSheet={vi.fn()}
        onNpcRoll={onNpcRoll}
        onSendNpcToVtt={onSendNpcToVtt}
      />,
    );

    fireEvent.click(screen.getByTestId('gm-spawn-mortal_security'));
    const card = screen.getByTestId(/^npc-card-/);
    const id = card.getAttribute('data-testid')!.replace('npc-card-', '');

    // Every button declares type="button" and roll buttons follow WCAG 2.5.3 Label in Name
    const buttons = Array.from(document.querySelectorAll('button'));
    expect(buttons.every((b) => b.getAttribute('type') === 'button')).toBe(true);
    const physBtn = screen.getByTestId(`npc-roll-physical-${id}`);
    expect(physBtn.getAttribute('aria-label')?.startsWith(physBtn.textContent ?? '')).toBe(true);

    fireEvent.click(physBtn);
    fireEvent.click(screen.getByTestId(`npc-roll-social-${id}`));
    fireEvent.click(screen.getByTestId(`npc-roll-mental-${id}`));
    expect(onNpcRoll.mock.calls.map((c) => c[1])).toEqual(['physical', 'social', 'mental']);
    expect(screen.getByTestId('gm-npc-status').textContent).toContain('4 SUC');

    // Health and Willpower steppers + aria-disabled bounds
    const supDec = screen.getByTestId(`npc-hp-sup-dec-${id}`);
    expect(supDec.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(supDec);
    expect(screen.getByTestId(`npc-hp-sup-val-${id}`).textContent).toBe('0');

    fireEvent.click(screen.getByTestId(`npc-hp-sup-inc-${id}`));
    fireEvent.click(screen.getByTestId(`npc-hp-agg-inc-${id}`));
    expect(screen.getByTestId(`npc-hp-sup-val-${id}`).textContent).toBe('1');
    expect(screen.getByTestId(`npc-hp-agg-val-${id}`).textContent).toBe('1');

    const wpInc = screen.getByTestId(`npc-wp-inc-${id}`);
    const wpDec = screen.getByTestId(`npc-wp-dec-${id}`);
    expect(wpInc.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(wpDec);
    expect(screen.getByTestId(`npc-wp-val-${id}`).textContent).toBe('3/4');
    fireEvent.click(wpInc);
    expect(screen.getByTestId(`npc-wp-val-${id}`).textContent).toBe('4/4');
    fireEvent.click(wpDec);
    expect(screen.getByTestId(`npc-wp-val-${id}`).textContent).toBe('3/4');

    // Collapsible powers & notes + Send to VTT
    const toggle = screen.getByTestId(`npc-details-toggle-${id}`);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId(`npc-details-${id}`).textContent).toContain('Firearms');

    fireEvent.click(screen.getByTestId(`npc-send-vtt-${id}`));
    await waitFor(() => {
      expect(onSendNpcToVtt).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('gm-npc-status').textContent).toContain('sent hidden to VTT');
    });
  });

  it('filters by archetype/search, edits NPC inline, and deletes cleanly', async () => {
    const store = makeMemoryStore();
    render(
      <StorytellerNpcView
        t={t}
        storeOverride={store}
        onBackToSheet={vi.fn()}
        onNpcRoll={vi.fn()}
        onSendNpcToVtt={vi.fn(async () => true)}
      />,
    );

    fireEvent.click(screen.getByTestId('gm-spawn-ghoul_retainer'));
    fireEvent.click(screen.getByTestId('gm-spawn-inquisition_hunter'));

    fireEvent.click(screen.getByTestId('gm-filter-ghoul_retainer'));
    expect(screen.getByTestId('gm-filter-ghoul_retainer').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('heading', { name: 'Ghoul Retainer' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Inquisition Hunter' })).toBeNull();

    fireEvent.click(screen.getByTestId('gm-filter-all'));
    fireEvent.change(screen.getByTestId('gm-npc-search'), { target: { value: 'Thermal' } });
    expect(screen.getByRole('heading', { name: 'Inquisition Hunter' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Ghoul Retainer' })).toBeNull();

    const hunterId = screen.getByTestId(/^npc-card-/).getAttribute('data-testid')!.replace('npc-card-', '');
    fireEvent.click(screen.getByTestId(`npc-edit-${hunterId}`));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Firstlight Captain' } });
    fireEvent.change(screen.getByLabelText('Powers (comma-separated)'), { target: { value: 'Tactical Sweep, Tactical Sweep' } });
    fireEvent.change(screen.getByLabelText('Storyteller Notes'), { target: { value: 'Ambushes near Elysium gate' } });
    fireEvent.click(screen.getByTestId(`npc-save-${hunterId}`));
    fireEvent.change(screen.getByTestId('gm-npc-search'), { target: { value: 'Elysium' } });
    expect(screen.getByRole('heading', { name: 'Firstlight Captain' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Ghoul Retainer' })).toBeNull();
    fireEvent.change(screen.getByTestId('gm-npc-search'), { target: { value: '' } });
    expect(screen.getByRole('heading', { name: 'Firstlight Captain' })).toBeTruthy();

    fireEvent.click(screen.getByTestId(`npc-delete-${hunterId}`));
    expect(screen.queryByRole('heading', { name: 'Firstlight Captain' })).toBeNull();
    expect(screen.getByTestId('gm-npc-count').textContent).toBe('1 NPC(S)');
  });

  it('rolls back optimistic spawn and edit when store.save returns false', async () => {
    const store: StorytellerNpcStore = {
      ...makeMemoryStore(),
      save: vi.fn(async () => false),
    };
    render(
      <StorytellerNpcView
        t={t}
        storeOverride={store}
        onBackToSheet={vi.fn()}
        onNpcRoll={vi.fn()}
        onSendNpcToVtt={vi.fn(async () => true)}
      />,
    );

    fireEvent.click(screen.getByTestId('gm-spawn-vampire_neonate'));
    await waitFor(() => {
      expect(screen.getByTestId('gm-npc-count').textContent).toBe('0 NPC(S)');
    });
  });

  it('preserves multi-system healthMax above 20 on inline edit and renders numeric HP readout', async () => {
    const dndNpc = createNpcFromTemplate('mortal_security', {
      id: 'npc_dnd_ui',
      name: 'Orc War Chief',
      systemId: 'dnd5e',
      healthMax: 52,
      systemStats: { dnd5e: { ac: 16, cr: '4', initBonus: 1, attackBonus: 6, damageFormula: '1d12+4' } },
    });
    const store = makeMemoryStore([dndNpc]);
    render(
      <StorytellerNpcView
        t={t}
        storeOverride={store}
        onBackToSheet={vi.fn()}
        onNpcRoll={vi.fn()}
        onSendNpcToVtt={vi.fn(async () => true)}
      />,
    );

    const hpReadout = await screen.findByTestId('npc-hp-val-npc_dnd_ui');
    expect(hpReadout.textContent).toBe('52/52');

    fireEvent.click(screen.getByTestId('npc-edit-npc_dnd_ui'));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Orc Commander' } });
    fireEvent.click(screen.getByTestId('npc-save-npc_dnd_ui'));

    await waitFor(async () => {
      const saved = (await store.list()).find((n) => n.id === 'npc_dnd_ui');
      expect(saved?.name).toBe('Orc Commander');
      expect(saved?.healthMax).toBe(52);
    });
    expect(screen.getByTestId('npc-hp-val-npc_dnd_ui').textContent).toBe('52/52');
  });

  it('initializes system filter from activeSystem/activeRulePreset, filters starter templates, and spawns system custom NPCs', async () => {
    const store = makeMemoryStore();
    render(
      <StorytellerNpcView
        t={t}
        activeSystem="wod"
        activeRulePreset="storyteller-v20"
        storeOverride={store}
        onBackToSheet={vi.fn()}
        onNpcRoll={vi.fn()}
        onSendNpcToVtt={vi.fn(async () => true)}
      />,
    );

    expect(screen.getByTestId('gm-sys-filter-wod-v20').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('gm-spawn-v20_bruiser')).toBeTruthy();
    expect(screen.queryByTestId('gm-spawn-dnd_guard')).toBeNull();

    fireEvent.click(screen.getByTestId('gm-spawn-custom'));
    fireEvent.click(screen.getByTestId('gm-sys-filter-dnd5e'));
    expect(screen.getByTestId('gm-sys-filter-dnd5e').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('gm-spawn-dnd_guard')).toBeTruthy();
    expect(screen.queryByTestId('gm-spawn-v20_bruiser')).toBeNull();
    fireEvent.click(screen.getByTestId('gm-spawn-custom'));

    fireEvent.click(screen.getByTestId('gm-sys-filter-cyberpunk'));
    expect(screen.getByTestId('gm-spawn-cp_corp_sec')).toBeTruthy();
    fireEvent.click(screen.getByTestId('gm-spawn-custom'));

    await waitFor(async () => {
      const saved = await store.list();
      expect(saved.map((n) => n.systemId).sort()).toEqual(['cyberpunk', 'dnd5e', 'wod-v20']);
    });
  });

  it('renders combat blocks, steppers, roll labels, edits, and legacy/generic hydration accurately', async () => {
    const legacyWod: StorytellerNpc = {
      id: 'npc_legacy', name: 'Old Prince', archetype: 'vampire_neonate', systemId: 'wod',
      physicalPool: 5, socialPool: 6, mentalPool: 5, healthMax: 7, healthSuperficial: 0,
      healthAggravated: 0, willpowerMax: 6, willpowerSuperficial: 0, difficulty: 4,
      powers: [], notes: '', updatedAt: '2026-12-01T00:00:00.000Z',
    };
    const badFormulaDnd = createNpcFromTemplate('dnd_guard', { id: 'npc_dnd_bad', name: 'Bandit', healthMax: 30 });
    badFormulaDnd.systemStats = { dnd5e: { ac: 12, cr: '1/2', initBonus: 1, attackBonus: 3, damageFormula: 'bad!' } };
    const cpNpc = createNpcFromTemplate('cp_corp_sec', { id: 'npc_cp', name: 'Arasaka Guard' });
    const genericNpc = createNpcFromTemplate('mortal_security', { id: 'npc_gen', name: 'Generic Foe', systemId: 'generic', healthMax: 40 });
    const store = makeMemoryStore([legacyWod, badFormulaDnd, cpNpc, genericNpc]);
    const onNpcRoll = vi.fn(() => ({ total: 19, rolls: [16] }));

    render(
      <StorytellerNpcView
        t={t}
        storeOverride={store}
        onBackToSheet={vi.fn()}
        onNpcRoll={onNpcRoll}
        onSendNpcToVtt={vi.fn(async () => true)}
      />,
    );

    const legacyBlock = await screen.findByTestId('npc-combat-block-npc_legacy');
    expect(legacyBlock.getAttribute('data-combat-mode')).toBe('wod-v5');
    expect(screen.getByTestId('npc-card-npc_gen').textContent).toContain('Generic');

    const dndBlock = screen.getByTestId('npc-combat-block-npc_dnd_bad');
    expect(dndBlock.getAttribute('data-combat-mode')).toBe('dnd5e');
    expect(dndBlock.textContent).toContain('AC 12');
    const dndAtk = screen.getByTestId('npc-roll-physical-npc_dnd_bad');
    expect(dndAtk.textContent).toBe('ATTACK');
    expect(dndAtk.getAttribute('aria-label')?.startsWith('ATTACK')).toBe(true);
    fireEvent.click(dndAtk);
    expect(screen.getByTestId('gm-npc-status').textContent).toContain('Result 19');
    expect(screen.getByTestId('gm-npc-status').textContent).not.toContain('SUC');
    fireEvent.click(screen.getByTestId('npc-hp-inc-npc_dnd_bad'));
    expect(screen.getByTestId('npc-hp-inc-npc_dnd_bad').getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByTestId('npc-hp-dec-npc_dnd_bad'));
    expect(screen.getByTestId('npc-hp-val-npc_dnd_bad').textContent).toBe('29/30');

    // Editing drops previously corrupted damageFormula so save succeeds instead of rolling back
    fireEvent.click(screen.getByTestId('npc-edit-npc_dnd_bad'));
    fireEvent.change(screen.getByLabelText('AC'), { target: { value: '15' } });
    fireEvent.change(screen.getByLabelText('CR'), { target: { value: '1' } });
    fireEvent.click(screen.getByTestId('npc-save-npc_dnd_bad'));
    await waitFor(async () => {
      const saved = (await store.list()).find((n) => n.id === 'npc_dnd_bad');
      expect(saved?.systemStats?.dnd5e?.ac).toBe(15);
      expect(saved?.systemStats?.dnd5e?.cr).toBe('1');
      expect(saved?.systemStats?.dnd5e?.damageFormula).toBeUndefined();
    });

    const cpBlock = screen.getByTestId('npc-combat-block-npc_cp');
    expect(cpBlock.getAttribute('data-combat-mode')).toBe('cyberpunk');
    expect(cpBlock.textContent).toContain('SP 11');
    expect(cpBlock.textContent).toContain('REF 6');
    expect(cpBlock.textContent).toContain('COMBAT BASE 12');
    fireEvent.click(screen.getByTestId('npc-edit-npc_cp'));
    fireEvent.change(screen.getByLabelText('SP'), { target: { value: '13' } });
    fireEvent.click(screen.getByTestId('npc-save-npc_cp'));
    await waitFor(async () => {
      const saved = (await store.list()).find((n) => n.id === 'npc_cp');
      expect(saved?.systemStats?.cyberpunk?.sp).toBe(13);
    });
    expect(screen.getByTestId('npc-card-npc_gen').querySelector('input')).toBeNull();
    fireEvent.click(screen.getByTestId('npc-edit-npc_gen'));
    expect(screen.getByLabelText('Max Health').getAttribute('max')).toBe('999');
  });

  it('filters starter archetypes across systems and hydrates legacy WoD NPC with WP bounds', async () => {
    const legacyV20: StorytellerNpc = {
      id: 'npc_legacy_v20', name: 'Elder Regent', archetype: 'vampire_neonate', systemId: 'wod',
      physicalPool: 5, socialPool: 6, mentalPool: 6, healthMax: 7, healthSuperficial: 0,
      healthAggravated: 0, willpowerMax: 2, willpowerSuperficial: 0, difficulty: 6,
      powers: [], notes: '', updatedAt: '2026-12-01T00:00:00.000Z',
    };
    const store = makeMemoryStore([legacyV20]);
    render(
      <StorytellerNpcView
        t={t}
        activeRulePreset="storyteller-v20"
        storeOverride={store}
        onBackToSheet={vi.fn()}
        onNpcRoll={vi.fn()}
        onSendNpcToVtt={vi.fn(async () => true)}
      />,
    );

    const legacyBlock = await screen.findByTestId('npc-combat-block-npc_legacy_v20');
    expect(legacyBlock.getAttribute('data-combat-mode')).toBe('wod-v20');
    expect(legacyBlock.querySelectorAll('.gm-npc-pip')).toHaveLength(7);

    const wpDec = screen.getByTestId('npc-wp-dec-npc_legacy_v20');
    const wpInc = screen.getByTestId('npc-wp-inc-npc_legacy_v20');
    expect(screen.getByTestId('npc-wp-val-npc_legacy_v20').textContent).toBe('2/2');
    expect(wpInc.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(wpDec);
    fireEvent.click(wpDec);
    expect(screen.getByTestId('npc-wp-val-npc_legacy_v20').textContent).toBe('0/2');
    expect(wpDec.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(wpDec);
    expect(screen.getByTestId('npc-wp-val-npc_legacy_v20').textContent).toBe('0/2');
    fireEvent.click(wpInc);
    fireEvent.click(wpInc);
    expect(screen.getByTestId('npc-wp-val-npc_legacy_v20').textContent).toBe('2/2');
    expect(wpInc.getAttribute('aria-disabled')).toBe('true');

    fireEvent.click(screen.getByTestId('gm-sys-filter-wod-v5'));
    expect(screen.getByTestId('gm-sys-filter-wod-v5').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('gm-spawn-vampire_neonate')).toBeTruthy();
    expect(screen.queryByTestId('gm-spawn-dnd_guard')).toBeNull();
    expect(screen.queryByTestId('gm-spawn-cp_corp_sec')).toBeNull();

    fireEvent.click(screen.getByTestId('gm-sys-filter-dnd5e'));
    expect(screen.getByTestId('gm-sys-filter-dnd5e').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('gm-spawn-dnd_guard')).toBeTruthy();
    expect(screen.queryByTestId('gm-spawn-vampire_neonate')).toBeNull();

    fireEvent.click(screen.getByTestId('gm-sys-filter-cyberpunk'));
    expect(screen.getByTestId('gm-sys-filter-cyberpunk').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('gm-spawn-cp_corp_sec')).toBeTruthy();
    expect(screen.queryByTestId('gm-spawn-dnd_guard')).toBeNull();

    fireEvent.click(screen.getByTestId('gm-sys-filter-all'));
    expect(screen.getByTestId('gm-sys-filter-all').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('gm-spawn-vampire_neonate')).toBeTruthy();
    expect(screen.getByTestId('gm-spawn-dnd_guard')).toBeTruthy();
    expect(screen.getByTestId('gm-spawn-cp_corp_sec')).toBeTruthy();
  });

  it('renders numeric HP > 20 for dnd5e/cyberpunk, SP armor badge, and enforces 0-HP floor', async () => {
    const dnd = createNpcFromTemplate('dnd_guard', {
      id: 'npc_dnd_hp', name: 'Ogre Brute', healthMax: 45,
      systemStats: { dnd5e: { ac: 16, cr: '4', initBonus: 1, attackBonus: 6, damageFormula: '1d12+4' } },
    });
    const cp = createNpcFromTemplate('cp_corp_sec', {
      id: 'npc_cp_hp', name: 'Trauma Heavy', healthMax: 35,
      systemStats: { cyberpunk: { sp: 11, ref: 6, combatBase: 12, damageFormula: '3d6' } },
    });
    const cpDown = createNpcFromTemplate('cp_corp_sec', {
      id: 'npc_cp_zero', name: 'Downed Solo', healthMax: 25, healthSuperficial: 25,
      systemStats: { cyberpunk: { sp: 7, ref: 5, combatBase: 10, damageFormula: '2d6' } },
    });
    const store = makeMemoryStore([dnd, cp, cpDown]);
    render(
      <StorytellerNpcView
        t={t}
        storeOverride={store}
        onBackToSheet={vi.fn()}
        onNpcRoll={vi.fn()}
        onSendNpcToVtt={vi.fn(async () => true)}
      />,
    );

    const dndBlock = await screen.findByTestId('npc-combat-block-npc_dnd_hp');
    const cpBlock = screen.getByTestId('npc-combat-block-npc_cp_hp');
    expect(dndBlock.querySelectorAll('.gm-npc-pip')).toHaveLength(0);
    expect(cpBlock.querySelectorAll('.gm-npc-pip')).toHaveLength(0);
    expect(cpBlock.textContent).toContain('SP 11');

    expect(screen.getByTestId('npc-hp-val-npc_dnd_hp').textContent).toBe('45/45');
    fireEvent.click(screen.getByTestId('npc-hp-dec-npc_dnd_hp'));
    expect(screen.getByTestId('npc-hp-val-npc_dnd_hp').textContent).toBe('44/45');
    fireEvent.click(screen.getByTestId('npc-hp-inc-npc_dnd_hp'));
    expect(screen.getByTestId('npc-hp-val-npc_dnd_hp').textContent).toBe('45/45');

    expect(screen.getByTestId('npc-hp-val-npc_cp_hp').textContent).toBe('35/35');
    fireEvent.click(screen.getByTestId('npc-hp-dec-npc_cp_hp'));
    expect(screen.getByTestId('npc-hp-val-npc_cp_hp').textContent).toBe('34/35');
    fireEvent.click(screen.getByTestId('npc-hp-inc-npc_cp_hp'));
    expect(screen.getByTestId('npc-hp-val-npc_cp_hp').textContent).toBe('35/35');

    const zeroDec = screen.getByTestId('npc-hp-dec-npc_cp_zero');
    expect(screen.getByTestId('npc-hp-val-npc_cp_zero').textContent).toBe('0/25');
    expect(zeroDec.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(zeroDec);
    expect(screen.getByTestId('npc-hp-val-npc_cp_zero').textContent).toBe('0/25');
  });

  it('triggers quick rolls and sends VTT tokens preserving system metadata', async () => {
    const dnd = createNpcFromTemplate('dnd_guard', {
      id: 'npc_vtt_dnd', name: 'Iron Knight', healthMax: 45,
      systemStats: { dnd5e: { ac: 16, cr: '4', initBonus: 1, attackBonus: 6, damageFormula: '1d12+4' } },
    });
    const cp = createNpcFromTemplate('cp_corp_sec', {
      id: 'npc_vtt_cp', name: 'Net Guard', healthMax: 35,
      systemStats: { cyberpunk: { sp: 11, ref: 6, combatBase: 12, damageFormula: '3d6' } },
    });
    const wod: StorytellerNpc = {
      id: 'npc_vtt_wod', name: 'Brujah Enforcer', archetype: 'vampire_neonate', systemId: 'wod',
      physicalPool: 6, socialPool: 4, mentalPool: 3, healthMax: 7, healthSuperficial: 0,
      healthAggravated: 0, willpowerMax: 5, willpowerSuperficial: 0, difficulty: 3,
      powers: [], notes: '', updatedAt: '2026-12-01T00:00:00.000Z',
    };
    const store = makeMemoryStore([dnd, cp, wod]);
    const onNpcRoll = vi.fn((npc: StorytellerNpc, kind: NpcPoolKind) => {
      const r = resolveNpcQuickRoll(npc, kind, () => 0.5);
      return { total: r.total, rolls: r.rolls };
    });
    const sent: Array<{ npc: StorytellerNpc; token: ReturnType<typeof npcToVttToken> }> = [];
    const onSendNpcToVtt = vi.fn(async (npc: StorytellerNpc) => {
      sent.push({ npc, token: npcToVttToken(npc, { x: 128, y: 128 }) });
      return true;
    });

    render(
      <StorytellerNpcView
        t={t}
        storeOverride={store}
        onBackToSheet={vi.fn()}
        onNpcRoll={onNpcRoll}
        onSendNpcToVtt={onSendNpcToVtt}
      />,
    );

    await screen.findByTestId('npc-card-npc_vtt_dnd');
    fireEvent.click(screen.getByTestId('npc-hp-dec-npc_vtt_dnd'));
    for (const kind of ['physical', 'social', 'mental'] as const) {
      fireEvent.click(screen.getByTestId(`npc-roll-${kind}-npc_vtt_dnd`));
      expect(screen.getByTestId('gm-npc-status').textContent).toContain('Result');
      expect(screen.getByTestId('gm-npc-status').textContent).not.toContain('SUC');
    }
    fireEvent.click(screen.getByTestId('npc-send-vtt-npc_vtt_dnd'));

    fireEvent.click(screen.getByTestId('npc-hp-dec-npc_vtt_cp'));
    for (const kind of ['physical', 'social', 'mental'] as const) {
      fireEvent.click(screen.getByTestId(`npc-roll-${kind}-npc_vtt_cp`));
      expect(screen.getByTestId('gm-npc-status').textContent).toContain('Result');
      expect(screen.getByTestId('gm-npc-status').textContent).not.toContain('SUC');
    }
    fireEvent.click(screen.getByTestId('npc-send-vtt-npc_vtt_cp'));

    fireEvent.click(screen.getByTestId('npc-roll-physical-npc_vtt_wod'));
    expect(screen.getByTestId('gm-npc-status').textContent).toContain('SUC');
    fireEvent.click(screen.getByTestId('npc-send-vtt-npc_vtt_wod'));

    await waitFor(() => expect(sent).toHaveLength(3));
    expect(onNpcRoll).toHaveBeenCalledTimes(7);

    const [dndSent, cpSent, wodSent] = sent;
    expect(dndSent.npc.systemId).toBe('dnd5e');
    expect(dndSent.npc.systemStats?.dnd5e?.ac).toBe(16);
    expect(dndSent.token).toMatchObject({ ac: 16, hpCurrent: 44, hpMax: 45, isHidden: true });
    expect(dndSent.token.sp).toBeUndefined();

    expect(cpSent.npc.systemId).toBe('cyberpunk');
    expect(cpSent.npc.systemStats?.cyberpunk?.sp).toBe(11);
    expect(cpSent.token).toMatchObject({ sp: 11, hpCurrent: 34, hpMax: 35, isHidden: true });
    expect(cpSent.token.ac).toBeUndefined();

    expect(wodSent.token).toMatchObject({ hpCurrent: 7, hpMax: 7, isHidden: true });
    expect(wodSent.token.ac).toBeUndefined();
    expect(wodSent.token.sp).toBeUndefined();
  });
});
