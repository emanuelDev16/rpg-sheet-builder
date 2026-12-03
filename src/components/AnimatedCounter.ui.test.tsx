import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnimatedCounter } from './AnimatedCounter';

const origTheme = document.documentElement.dataset.theme;
const origMatchMedia = window.matchMedia;
const origRaf = globalThis.requestAnimationFrame;
const origCaf = globalThis.cancelAnimationFrame;

afterEach(() => {
  if (origTheme === undefined) delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = origTheme;
  window.matchMedia = origMatchMedia;
  globalThis.requestAnimationFrame = origRaf;
  globalThis.cancelAnimationFrame = origCaf;
});

function mockMatchMedia(reduced: boolean) {
  window.matchMedia = vi.fn((query: string) => ({
    matches: reduced,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

describe('AnimatedCounter UI (JSDOM)', () => {
  it('interpolates with requestAnimationFrame and cancels on unmount', () => {
    mockMatchMedia(false);
    let nextId = 1;
    const queue = new Map<number, FrameRequestCallback>();
    const cancelSpy = vi.fn((id: number) => queue.delete(id));
    globalThis.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      const id = nextId++;
      queue.set(id, cb);
      return id;
    });
    globalThis.cancelAnimationFrame = cancelSpy;

    const { rerender, unmount } = render(<AnimatedCounter value={0} duration={0.4} />);
    expect(screen.getByText('0')).toBeTruthy();

    rerender(<AnimatedCounter value={100} duration={0.4} />);
    expect(queue.size).toBe(1);

    const step = (ts: number) => {
      const entries = [...queue.entries()];
      queue.clear();
      act(() => entries.forEach(([, cb]) => cb(ts)));
    };
    step(1000);
    step(1200);
    const mid = Number(screen.getByText(/^\d+$/).textContent);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(100);

    step(1400);
    expect(screen.getByText('100')).toBeTruthy();

    rerender(<AnimatedCounter value={200} duration={0.4} />);
    unmount();
    expect(cancelSpy).toHaveBeenCalled();
  });

  it('snaps immediately without rAF in eink theme', () => {
    mockMatchMedia(false);
    document.documentElement.dataset.theme = 'eink';
    const rafSpy = vi.fn();
    globalThis.requestAnimationFrame = rafSpy;

    const { rerender } = render(<AnimatedCounter value={10} />);
    rerender(<AnimatedCounter value={42} />);

    expect(screen.getByText('42')).toBeTruthy();
    expect(rafSpy).not.toHaveBeenCalled();
  });

  it('snaps immediately without rAF when prefers-reduced-motion is active', () => {
    mockMatchMedia(true);
    const rafSpy = vi.fn();
    globalThis.requestAnimationFrame = rafSpy;

    const { rerender } = render(<AnimatedCounter value={5} />);
    rerender(<AnimatedCounter value={25} />);

    expect(screen.getByText('25')).toBeTruthy();
    expect(rafSpy).not.toHaveBeenCalled();
  });

  it('handles non-finite value and non-finite duration safely without rAF loop', () => {
    mockMatchMedia(false);
    const rafSpy = vi.fn();
    globalThis.requestAnimationFrame = rafSpy;

    const { rerender } = render(<AnimatedCounter value={Number.NaN} duration={Number.POSITIVE_INFINITY} />);
    expect(screen.getByText('0')).toBeTruthy();

    rerender(<AnimatedCounter value={18} duration={Number.POSITIVE_INFINITY} />);
    expect(screen.getByText('18')).toBeTruthy();
    expect(rafSpy).not.toHaveBeenCalled();
  });
});
