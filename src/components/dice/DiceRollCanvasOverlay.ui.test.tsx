import { act, fireEvent, render, screen } from '@testing-library/react';
import { domAnimation, LazyMotion } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as diceAudio from '../../core/diceAudio';
import type { DiceVisualEvent, DiceVisualSides } from '../../core/diceVisualEvent';
import { createTranslator } from '../../core/i18n';
import DiceRollCanvasOverlay from './DiceRollCanvasOverlay';
import { dot3, getPolyMesh } from './dicePolyhedra3d';

const t = createTranslator('en');
const origGetContext = HTMLCanvasElement.prototype.getContext;
const origRaf = globalThis.requestAnimationFrame;
const origCaf = globalThis.cancelAnimationFrame;

interface CanvasSpy {
  fillTextCalls: string[];
  strokeCount: number;
  shadowBlurs: number[];
  gradientCalls: number;
}

function installCanvasSpy(): CanvasSpy {
  const spy: CanvasSpy = { fillTextCalls: [], strokeCount: 0, shadowBlurs: [], gradientCalls: 0 };
  const makeGrad = () => {
    spy.gradientCalls += 1;
    return { addColorStop: vi.fn() };
  };
  const mockCtx = new Proxy(
    {
      shadowBlur: 0,
      shadowColor: 'transparent',
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      globalAlpha: 1,
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      font: '12px monospace',
      textAlign: 'center',
      textBaseline: 'middle',
      setTransform: vi.fn(),
      transform: vi.fn(),
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
      clip: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      arc: vi.fn(),
      ellipse: vi.fn(),
      fillRect: vi.fn(),
      createLinearGradient: vi.fn(makeGrad),
      createRadialGradient: vi.fn(makeGrad),
      fill: vi.fn(() => {
        spy.shadowBlurs.push(mockCtx.shadowBlur);
      }),
      stroke: vi.fn(() => {
        spy.strokeCount += 1;
      }),
      fillText: vi.fn((text: string) => {
        spy.fillTextCalls.push(String(text));
      }),
    },
    {},
  ) as unknown as CanvasRenderingContext2D;

  HTMLCanvasElement.prototype.getContext = vi.fn(() => mockCtx) as unknown as typeof origGetContext;
  return spy;
}

function makeEvent(overrides: Partial<DiceVisualEvent> = {}): DiceVisualEvent {
  return {
    id: 'ev-1',
    label: 'Brawl + Strength',
    systemId: 'wod',
    dice: [
      { id: 'd1', sides: 10, finalValue: 8 },
      { id: 'h1', sides: 10, finalValue: 1, isHunger: true },
    ],
    summaryText: '3 successes',
    isCritical: false,
    isFumble: false,
    ...overrides,
  };
}

describe('DiceRollCanvasOverlay (JSDOM)', () => {
  let rafQueue: Map<number, FrameRequestCallback>;
  let nextRafId: number;
  let cancelSpy: ReturnType<typeof vi.fn>;
  let impactSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers();
    rafQueue = new Map();
    nextRafId = 1;
    cancelSpy = vi.fn((id: number) => { rafQueue.delete(id); });
    globalThis.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    });
    globalThis.cancelAnimationFrame = cancelSpy as unknown as typeof cancelAnimationFrame;
    impactSpy = vi.spyOn(diceAudio, 'playDiceImpact').mockReturnValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    HTMLCanvasElement.prototype.getContext = origGetContext;
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCaf;
  });

  const flushFrame = (ts: number) => {
    const entries = [...rafQueue.entries()];
    rafQueue.clear();
    act(() => { entries.forEach(([, cb]) => cb(ts)); });
  };

  it('animates via rAF until settled, plays impact, shows verdict card, and auto-dismisses', () => {
    const canvasSpy = installCanvasSpy();
    const onDismiss = vi.fn();

    render(
      <LazyMotion features={domAnimation} strict>
        <DiceRollCanvasOverlay
          event={makeEvent({ badge: 'NAT_20', isCritical: true })}
          theme="dark"
          diceAnimationEnabled={true}
          t={t}
          onDismiss={onDismiss}
          speed="fast"
        />
      </LazyMotion>,
    );

    expect(rafQueue.size).toBe(1);
    expect(screen.getByRole('status').getAttribute('aria-live')).toBe('polite');
    expect(screen.queryByTestId('dice-verdict-card')).toBeNull();

    for (let ts = 0; ts <= 400 && rafQueue.size > 0; ts += 80) {
      flushFrame(ts);
    }

    expect(rafQueue.size).toBe(0);
    expect(canvasSpy.shadowBlurs.some((b) => b > 0)).toBe(true);
    expect(canvasSpy.gradientCalls).toBeGreaterThan(0);
    expect(canvasSpy.fillTextCalls).toContain('8');
    expect(canvasSpy.fillTextCalls).toContain('1');
    expect(impactSpy).toHaveBeenCalledTimes(1);
    expect(impactSpy).toHaveBeenCalledWith({ isCritical: true, isFumble: false });

    const card = screen.getByTestId('dice-verdict-card');
    expect(card.closest('[aria-live="polite"]')).toBeTruthy();
    expect(card.textContent).toContain('NAT 20');
    expect(card.textContent).toContain('3 successes');

    act(() => { vi.advanceTimersByTime(2399); });
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('dismisses on click and Escape while cancelling active rAF and ignoring IME composition', () => {
    installCanvasSpy();
    const onDismiss = vi.fn();

    render(
      <LazyMotion features={domAnimation} strict>
        <DiceRollCanvasOverlay
          event={makeEvent()}
          theme="light"
          diceAnimationEnabled={true}
          t={t}
          onDismiss={onDismiss}
        />
      </LazyMotion>,
    );

    expect(rafQueue.size).toBe(1);
    fireEvent.keyDown(window, { key: 'Escape', isComposing: true });
    expect(onDismiss).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(cancelSpy).toHaveBeenCalled();
    expect(rafQueue.size).toBe(0);

    fireEvent.click(screen.getByTestId('dice-roll-overlay'));
    expect(onDismiss).toHaveBeenCalledTimes(2);
  });

  it('cancels prior rAF (mid-flight and settled) and auto-dismiss timer when a new roll arrives rapidly', () => {
    installCanvasSpy();
    const onDismiss = vi.fn();

    const { rerender } = render(
      <LazyMotion features={domAnimation} strict>
        <DiceRollCanvasOverlay
          event={makeEvent({ id: 'ev-0' })}
          theme="dark"
          diceAnimationEnabled={true}
          t={t}
          onDismiss={onDismiss}
          speed="fast"
        />
      </LazyMotion>,
    );

    expect(rafQueue.size).toBe(1);
    rerender(
      <LazyMotion features={domAnimation} strict>
        <DiceRollCanvasOverlay
          event={makeEvent({ id: 'ev-1' })}
          theme="dark"
          diceAnimationEnabled={true}
          t={t}
          onDismiss={onDismiss}
          speed="fast"
        />
      </LazyMotion>,
    );
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(rafQueue.size).toBe(1);

    for (let ts = 0; ts <= 400 && rafQueue.size > 0; ts += 80) flushFrame(ts);
    expect(screen.getByTestId('dice-verdict-card')).toBeTruthy();

    act(() => { vi.advanceTimersByTime(1500); });
    rerender(
      <LazyMotion features={domAnimation} strict>
        <DiceRollCanvasOverlay
          event={makeEvent({ id: 'ev-2', summaryText: '5 successes' })}
          theme="dark"
          diceAnimationEnabled={true}
          t={t}
          onDismiss={onDismiss}
          speed="fast"
        />
      </LazyMotion>,
    );

    act(() => { vi.advanceTimersByTime(1000); });
    expect(onDismiss).not.toHaveBeenCalled();

    for (let ts = 0; ts <= 400 && rafQueue.size > 0; ts += 80) flushFrame(ts);
    expect(screen.getByTestId('dice-verdict-card').textContent).toContain('5 successes');

    act(() => { vi.advanceTimersByTime(2400); });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('skips rAF completely in eink theme, draws double-bordered Hunger die + H marker, and shows fumble badge', () => {
    const canvasSpy = installCanvasSpy();
    const onDismiss = vi.fn();

    render(
      <LazyMotion features={domAnimation} strict>
        <DiceRollCanvasOverlay
          event={makeEvent({ badge: 'BESTIAL_FAILURE', isFumble: true })}
          theme="eink"
          diceAnimationEnabled={true}
          t={t}
          onDismiss={onDismiss}
        />
      </LazyMotion>,
    );

    expect(globalThis.requestAnimationFrame).not.toHaveBeenCalled();
    expect(canvasSpy.gradientCalls).toBe(0);
    expect(canvasSpy.fillTextCalls).toContain('H');
    expect(canvasSpy.fillTextCalls).toContain('8');
    expect(canvasSpy.fillTextCalls).toContain('1');
    expect(canvasSpy.strokeCount).toBeGreaterThanOrEqual(3);
    expect(canvasSpy.shadowBlurs.length).toBeGreaterThanOrEqual(2);
    expect(canvasSpy.shadowBlurs.every((b) => b === 0)).toBe(true);

    const card = screen.getByTestId('dice-verdict-card');
    expect(card.getAttribute('data-tone')).toBe('fumble');
    expect(card.textContent).toContain('BESTIAL FAILURE');
  });

  it('skips rAF when diceAnimationEnabled is false, handles prototype-like systemId safely, and dismisses when clicking card', () => {
    const canvasSpy = installCanvasSpy();
    const onDismiss = vi.fn();

    render(
      <LazyMotion features={domAnimation} strict>
        <DiceRollCanvasOverlay
          event={makeEvent({ id: 'ev-off', systemId: 'toString' })}
          theme="dark"
          diceAnimationEnabled={false}
          t={t}
          onDismiss={onDismiss}
        />
      </LazyMotion>,
    );

    expect(globalThis.requestAnimationFrame).not.toHaveBeenCalled();
    expect(canvasSpy.gradientCalls).toBeGreaterThan(0);
    expect(canvasSpy.fillTextCalls).toContain('8');
    const card = screen.getByTestId('dice-verdict-card');
    expect(card.textContent).toContain('TOSTRING');

    fireEvent.click(card);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('renders all six 3D sharp-edge resin polyhedra (d4-d20) in light theme without throwing', () => {
    const canvasSpy = installCanvasSpy();
    const onDismiss = vi.fn();

    render(
      <LazyMotion features={domAnimation} strict>
        <DiceRollCanvasOverlay
          event={makeEvent({
            id: 'ev-poly6',
            systemId: 'dnd5e',
            dice: [
              { id: 'p4', sides: 4, finalValue: 4 },
              { id: 'p6', sides: 6, finalValue: 6 },
              { id: 'p8', sides: 8, finalValue: 7 },
              { id: 'p10', sides: 10, finalValue: 9 },
              { id: 'p12', sides: 12, finalValue: 11 },
              { id: 'p20', sides: 20, finalValue: 20 },
            ],
            summaryText: '4 + 6 + 7 + 9 + 11 + 20',
          })}
          theme="light"
          diceAnimationEnabled={false}
          t={t}
          onDismiss={onDismiss}
        />
      </LazyMotion>,
    );

    expect(globalThis.requestAnimationFrame).not.toHaveBeenCalled();
    expect(canvasSpy.gradientCalls).toBeGreaterThan(0);
    for (const sides of [4, 6, 8, 10, 12, 20] as DiceVisualSides[]) {
      const mesh = getPolyMesh(sides);
      expect(mesh.faces).toHaveLength(sides);
      expect(mesh.faces.every((f) => dot3(f.normal, f.center) > 0)).toBe(true);
      expect(mesh.faces[0].normal[2]).toBeGreaterThan(0.999);
    }
    for (const val of ['4', '6', '7', '9', '11', '20']) {
      expect(canvasSpy.fillTextCalls).toContain(val);
    }
    expect(screen.getByTestId('dice-verdict-card')).toBeTruthy();
  });
});
