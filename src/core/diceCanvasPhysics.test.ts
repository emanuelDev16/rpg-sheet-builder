import { describe, expect, it } from 'vitest';
import type { RollLogEntry } from './sheetTypes';
import {
  buildDiceVisualEvent,
  EXPLOSION_SPAWN_DELAY_MS,
  MAX_VISUAL_DICE,
} from './diceVisualEvent';
import {
  createDiceSimulation,
  settleDiceSimulation,
  stepDiceSimulation,
} from './diceCanvasPhysics';
import { playDiceImpact, playDiceRollStart, setDiceAudioMuted } from './diceAudio';

function makeSeededRng(seed = 42): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeLog(overrides: Partial<RollLogEntry>): RollLogEntry {
  return {
    id: 'log_test',
    timestamp: '12:00',
    label: 'Test Roll',
    total: 0,
    formula: '',
    breakdown: '',
    ...overrides,
  };
}

describe('buildDiceVisualEvent', () => {
  it('returns null when entry has no valid dice results', () => {
    expect(buildDiceVisualEvent(makeLog({ rolls: [] }), 'wod')).toBeNull();
    expect(buildDiceVisualEvent(makeLog({}), 'dnd5e')).toBeNull();
  });

  it('maps WoD V5 hunger dice, messy critical, bestial failure, and V20 botch deterministically', () => {
    const v5Messy = buildDiceVisualEvent(
      makeLog({
        id: 'log_v5_messy',
        label: 'Brawl',
        total: 4,
        formula: '5d10',
        breakdown: '4 successes',
        isPoolRoll: true,
        rulePreset: 'vampire-v5',
        rolls: [8, 9, 4, 10, 10],
        hungerDice: 2,
        hungerRolls: [10, 10],
        messyCritical: true,
        isCritical: true,
      }),
      'wod',
    );
    expect(v5Messy).not.toBeNull();
    expect(v5Messy?.badge).toBe('MESSY_CRITICAL');
    expect(v5Messy?.isCritical).toBe(true);
    expect(v5Messy?.isFumble).toBe(false);
    expect(v5Messy?.dice.map((d) => ({ v: d.finalValue, h: Boolean(d.isHunger), s: d.sides }))).toEqual([
      { v: 8, h: false, s: 10 },
      { v: 9, h: false, s: 10 },
      { v: 4, h: false, s: 10 },
      { v: 10, h: true, s: 10 },
      { v: 10, h: true, s: 10 },
    ]);

    const v5Bestial = buildDiceVisualEvent(
      makeLog({
        isPoolRoll: true,
        rulePreset: 'vampire-v5',
        rolls: [3, 1],
        hungerDice: 1,
        hungerRolls: [1],
        bestialFailure: true,
      }),
      'wod',
    );
    expect(v5Bestial?.badge).toBe('BESTIAL_FAILURE');
    expect(v5Bestial?.isFumble).toBe(true);

    const v20Botch = buildDiceVisualEvent(
      makeLog({
        isPoolRoll: true,
        rulePreset: 'storyteller-v20',
        rolls: [1, 3, 5],
        outcome: 'botch',
        isFumble: true,
      }),
      'wod',
    );
    expect(v20Botch?.badge).toBe('BOTCH');
    expect(v20Botch?.dice.every((d) => !d.isHunger)).toBe(true);
  });

  it('maps D&D 5e d20 advantage/disadvantage discarded die (including ties) and mixed polygons', () => {
    const advTie = buildDiceVisualEvent(
      makeLog({
        id: 'log_d20_adv',
        formula: '1d20 + 5 (ADV)',
        breakdown: 'd20[14, 14] -> 14 + 5 = 19',
        d20Mode: 'advantage',
        d20Dice: [14, 14],
        d20Kept: 14,
        d20Discarded: 14,
      }),
      'dnd5e',
    );
    expect(advTie?.dice).toHaveLength(2);
    expect(advTie?.dice[0]).toMatchObject({ sides: 20, finalValue: 14 });
    expect(advTie?.dice[0].isDiscarded).toBeUndefined();
    expect(advTie?.dice[1]).toMatchObject({ sides: 20, finalValue: 14, isDiscarded: true });

    const nat20 = buildDiceVisualEvent(
      makeLog({ d20Mode: 'disadvantage', d20Dice: [20, 20], d20Kept: 20, isCritical: true }),
      'dnd5e',
    );
    expect(nat20?.badge).toBe('NAT_20');

    const nat1 = buildDiceVisualEvent(
      makeLog({ d20Mode: 'normal', d20Dice: [1], d20Kept: 1, isFumble: true }),
      'dnd5e',
    );
    expect(nat1?.badge).toBe('NAT_1');

    const mixed = buildDiceVisualEvent(
      makeLog({ formula: '2d6 + 1d8 + 3', rolls: [6, 4, 7], total: 20 }),
      'dnd5e',
    );
    expect(mixed?.dice.map((d) => d.sides)).toEqual([6, 6, 8]);
    expect(mixed?.dice.map((d) => d.finalValue)).toEqual([6, 4, 7]);
  });

  it('maps Cyberpunk RED exploding 10 and 1 with delayed second d10 ejection', () => {
    const crit = buildDiceVisualEvent(
      makeLog({
        id: 'log_cp_1',
        formula: '1d10 + 5',
        breakdown: '1d10[10] + CRIT +1D10[+7] + 5 = 22',
        rolls: [10, 7],
        isCritical: true,
        isFumble: false,
      }),
      'cyberpunk',
    );
    expect(crit?.badge).toBe('CRIT_EXPLOSION');
    expect(crit?.isCritical).toBe(true);
    expect(crit?.dice).toEqual([
      { id: 'log_cp_1-d0', sides: 10, finalValue: 10 },
      { id: 'log_cp_1-d1', sides: 10, finalValue: 7, isExploded: true, spawnDelayMs: EXPLOSION_SPAWN_DELAY_MS },
    ]);

    const fumble = buildDiceVisualEvent(
      makeLog({
        id: 'log_cp_2',
        formula: '1d10 - 2',
        breakdown: '1d10[1] - FUMBLE -1D10[-4] - 2 = -5',
        rolls: [1, 4],
        isCritical: false,
        isFumble: true,
      }),
      'cyberpunk',
    );
    expect(fumble?.badge).toBe('FUMBLE_EXPLOSION');
    expect(fumble?.isFumble).toBe(true);
    expect(fumble?.dice[1].isExploded).toBe(true);
  });

  it('caps visual dice at 20 while preserving hunger dice and full summaryText', () => {
    const rolls = Array.from({ length: 24 }, (_, i) => (i % 10) + 1);
    const ev = buildDiceVisualEvent(
      makeLog({
        id: 'log_big',
        total: 18,
        breakdown: '18 successes from 24d10',
        isPoolRoll: true,
        rulePreset: 'vampire-v5',
        rolls,
        hungerDice: 4,
        hungerRolls: rolls.slice(20),
      }),
      'wod',
    );
    expect(ev).not.toBeNull();
    expect(ev?.dice).toHaveLength(MAX_VISUAL_DICE);
    expect(ev?.dice.filter((d) => d.isHunger)).toHaveLength(4);
    expect(ev?.summaryText).toBe('18 successes from 24d10');
  });

  it('guards against mixed 1d10+1d4 formulas, token suffixes like mod2, and non-finite hungerDice', () => {
    const mixed = buildDiceVisualEvent(
      makeLog({ formula: '1d10 + 1d4', rolls: [10, 3] }),
      'dnd5e',
    );
    expect(mixed?.badge).toBeUndefined();
    expect(mixed?.dice.map((d) => d.sides)).toEqual([10, 4]);

    const modToken = buildDiceVisualEvent(
      makeLog({ formula: '2d6 + mod2', rolls: [3, 5] }),
      'dnd5e',
    );
    expect(modToken?.dice.map((d) => d.sides)).toEqual([6, 6]);

    const nanHunger = buildDiceVisualEvent(
      makeLog({
        isPoolRoll: true,
        rulePreset: 'vampire-v5',
        rolls: [4, 7, 9],
        hungerDice: Number.NaN,
      }),
      'wod',
    );
    expect(nanHunger?.dice.every((d) => !d.isHunger)).toBe(true);
  });
});

describe('diceCanvasPhysics simulation', () => {
  it('converges 100% of dice to finalValue, angle 0, and finite in-bounds coordinates', () => {
    const ev = buildDiceVisualEvent(
      makeLog({
        id: 'sim_pool',
        isPoolRoll: true,
        rulePreset: 'vampire-v5',
        rolls: [10, 9, 6, 3, 2, 10, 1],
        hungerDice: 2,
      }),
      'wod',
    )!;
    const vp = { width: 640, height: 360 };
    const sim = createDiceSimulation(ev, vp, 'normal', makeSeededRng(123));

    expect(sim.durationMs).toBe(550);
    expect(sim.bodies.every((b) => b.x > vp.width * 0.7 && b.y > vp.height * 0.7)).toBe(true);

    let guard = 0;
    while (!sim.done && guard < 100) {
      stepDiceSimulation(sim, 16);
      guard += 1;
    }

    expect(sim.done).toBe(true);
    for (const b of sim.bodies) {
      expect(b.settled).toBe(true);
      expect(b.displayValue).toBe(b.finalValue);
      expect(Object.is(b.angle, 0)).toBe(true);
      expect(b.scaleZ).toBe(1);
      expect(Number.isFinite(b.x) && b.x >= b.radius && b.x <= vp.width - b.radius).toBe(true);
      expect(Number.isFinite(b.y) && b.y >= b.radius && b.y <= vp.height - b.radius).toBe(true);
    }
  });

  it('supports fast speed, single huge dtMs step, and tiny viewports safely', () => {
    const ev = buildDiceVisualEvent(makeLog({ formula: '2d6', rolls: [6, 2] }), 'dnd5e')!;
    const fastSim = createDiceSimulation(ev, { width: 80, height: 80 }, 'fast', makeSeededRng(7));
    expect(fastSim.durationMs).toBe(320);

    stepDiceSimulation(fastSim, 2000);
    expect(fastSim.done).toBe(true);
    for (const b of fastSim.bodies) {
      expect(b.displayValue).toBe(b.finalValue);
      expect(Object.is(b.angle, 0)).toBe(true);
      expect(b.x >= b.radius && b.x <= 80 - b.radius).toBe(true);
      expect(b.y >= b.radius && b.y <= 80 - b.radius).toBe(true);
    }
  });

  it('ejects Cyberpunk exploded die after spawnDelayMs from base die and settles cleanly', () => {
    const ev = buildDiceVisualEvent(
      makeLog({ id: 'log_cp_sim', formula: '1d10', rolls: [10, 8], isCritical: true }),
      'cyberpunk',
    )!;
    const sim = createDiceSimulation(ev, { width: 480, height: 300 }, 'normal', makeSeededRng(99));
    expect(sim.bodies[0].spawned).toBe(true);
    expect(sim.bodies[1].spawned).toBe(false);

    while (sim.elapsedMs < sim.bodies[1].spawnDelayMs) {
      stepDiceSimulation(sim, 16);
    }
    expect(sim.bodies[1].spawned).toBe(true);
    expect(Math.hypot(sim.bodies[1].vx, sim.bodies[1].vy)).toBeGreaterThan(0);

    while (!sim.done) stepDiceSimulation(sim, 16);
    expect(sim.bodies.map((b) => b.displayValue)).toEqual([10, 8]);
    expect(sim.bodies.every((b) => Object.is(b.angle, 0) && b.settled)).toBe(true);
  });

  it('settleDiceSimulation snaps immediately to clean centered grid at angle 0', () => {
    const ev = buildDiceVisualEvent(
      makeLog({ formula: '4d6', rolls: [1, 2, 3, 4] }),
      'dnd5e',
    )!;
    const sim = createDiceSimulation(ev, { width: 500, height: 300 }, 'normal', makeSeededRng(1));
    settleDiceSimulation(sim);

    expect(sim.done).toBe(true);
    expect(sim.elapsedMs).toBe(sim.durationMs);
    const coords = new Set(sim.bodies.map((b) => `${Math.round(b.x)}:${Math.round(b.y)}`));
    expect(coords.size).toBe(4);
    for (const b of sim.bodies) {
      expect(b.settled).toBe(true);
      expect(b.displayValue).toBe(b.finalValue);
      expect(Object.is(b.angle, 0)).toBe(true);
      expect(b.x >= b.radius && b.x <= 500 - b.radius).toBe(true);
      expect(b.y >= b.radius && b.y <= 300 - b.radius).toBe(true);
    }
  });

  it('ignores non-finite spawnDelayMs and settles cleanly on tab-switch dtMs > 4096', () => {
    const simInf = createDiceSimulation(
      {
        id: 'inf_delay',
        label: 'Test',
        systemId: 'dnd5e',
        dice: [{ id: 'd0', sides: 20, finalValue: 15, spawnDelayMs: Number.POSITIVE_INFINITY }],
        summaryText: '15',
        isCritical: false,
        isFumble: false,
      },
      { width: 400, height: 300 },
      'normal',
      makeSeededRng(3),
    );
    expect(Number.isFinite(simInf.durationMs)).toBe(true);
    stepDiceSimulation(simInf, 1000);
    expect(simInf.done).toBe(true);
    expect(simInf.bodies[0].displayValue).toBe(15);

    const ev = buildDiceVisualEvent(makeLog({ formula: '4d6', rolls: [2, 3, 4, 5] }), 'dnd5e')!;
    const simTab = createDiceSimulation(ev, { width: 500, height: 300 }, 'normal', makeSeededRng(5));
    stepDiceSimulation(simTab, 5000);
    expect(simTab.done).toBe(true);
    const coords = new Set(simTab.bodies.map((b) => `${Math.round(b.x)}:${Math.round(b.y)}`));
    expect(coords.size).toBe(4);
  });
});

describe('2-stage diceAudio cues', () => {
  it('returns false safely when muted or in headless Node without AudioContext', () => {
    setDiceAudioMuted(true);
    expect(playDiceRollStart(4)).toBe(false);
    expect(playDiceImpact({ isCritical: true })).toBe(false);

    setDiceAudioMuted(false);
    expect(playDiceRollStart(4)).toBe(false);
    expect(playDiceImpact({ isFumble: true })).toBe(false);
  });

  it('triggers Web Audio nodes only when unmuted and tolerates NaN diceCount', () => {
    let ctorCalls = 0;
    let startedNodes = 0;
    const mockCtx = {
      state: 'running' as AudioContextState,
      sampleRate: 44100,
      currentTime: 0,
      destination: {},
      resume: async () => {},
      createBuffer: (_c: number, len: number) => ({ sampleRate: 44100, getChannelData: () => new Float32Array(len) }),
      createBufferSource: () => ({ buffer: null, connect: () => {}, start: () => { startedNodes += 1; }, stop: () => {} }),
      createBiquadFilter: () => ({ type: 'bandpass', frequency: { setValueAtTime: () => {} }, Q: { setValueAtTime: () => {} }, connect: () => {} }),
      createGain: () => ({ gain: { setValueAtTime: () => {}, linearRampToValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} }, connect: () => {} }),
      createOscillator: () => ({ type: 'triangle', frequency: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} }, connect: () => {}, start: () => { startedNodes += 1; }, stop: () => {} }),
    };
    const originalWindow = globalThis.window;
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: {
        AudioContext: function MockAudioContext() {
          ctorCalls += 1;
          return mockCtx;
        },
      },
    });
    try {
      setDiceAudioMuted(true);
      expect(playDiceRollStart()).toBe(false);
      expect(playDiceImpact({ isCritical: true })).toBe(false);
      expect(ctorCalls).toBe(0);

      setDiceAudioMuted(false);
      expect(playDiceRollStart(Number.NaN)).toBe(true);
      expect(startedNodes).toBeGreaterThan(0);
      const afterStart = startedNodes;
      expect(playDiceImpact({ isCritical: true })).toBe(true);
      expect(playDiceImpact({ isFumble: true })).toBe(true);
      expect(startedNodes).toBeGreaterThan(afterStart);
    } finally {
      mockCtx.state = 'closed';
      setDiceAudioMuted(false);
      Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: originalWindow });
    }
  });
});
