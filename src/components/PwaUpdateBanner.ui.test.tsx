import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  PwaUpdateBanner,
  registerDefaultSw,
  type SwUpdateRegistrar,
} from './PwaUpdateBanner';

describe('PwaUpdateBanner UI (JSDOM)', () => {
  it('renders nothing when no service worker update is queued', () => {
    const registerSw: SwUpdateRegistrar = () => {};
    render(<PwaUpdateBanner language="pt-BR" registerSw={registerSw} />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('renders accessible role="status" banner with type="button" controls when update is queued', () => {
    let trigger: ((applyUpdate: () => Promise<void>) => void) | undefined;
    const registerSw: SwUpdateRegistrar = (onNeedRefresh) => {
      trigger = onNeedRefresh;
    };

    render(<PwaUpdateBanner language="pt-BR" registerSw={registerSw} />);
    act(() => {
      trigger?.(async () => {});
    });

    const banner = screen.getByRole('status');
    expect(banner.textContent).toContain('Nova versão do GridSheet disponível.');

    const reloadBtn = screen.getByRole('button', { name: 'ATUALIZAR' });
    const dismissBtn = screen.getByRole('button', { name: 'DEPOIS' });
    expect(reloadBtn.getAttribute('type')).toBe('button');
    expect(dismissBtn.getAttribute('type')).toBe('button');
  });

  it('invokes applyUpdate on reload click and hides banner on dismiss click', () => {
    const applyUpdate = vi.fn(async () => {});
    let trigger: ((fn: () => Promise<void>) => void) | undefined;
    const registerSw: SwUpdateRegistrar = (onNeedRefresh) => {
      trigger = onNeedRefresh;
    };

    render(<PwaUpdateBanner language="en" registerSw={registerSw} />);
    act(() => {
      trigger?.(applyUpdate);
    });

    fireEvent.click(screen.getByRole('button', { name: 'RELOAD' }));
    expect(applyUpdate).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'LATER' }));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('renders localized strings in en and es', () => {
    let trigger: ((fn: () => Promise<void>) => void) | undefined;
    const registerSw: SwUpdateRegistrar = (onNeedRefresh) => {
      trigger = onNeedRefresh;
    };

    const { rerender } = render(<PwaUpdateBanner language="en" registerSw={registerSw} />);
    act(() => {
      trigger?.(async () => {});
    });
    expect(screen.getByRole('status').textContent).toContain(
      'A new version of GridSheet is available.',
    );
    expect(screen.getByRole('button', { name: 'RELOAD' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'LATER' })).toBeTruthy();

    rerender(<PwaUpdateBanner language="es" registerSw={registerSw} />);
    expect(screen.getByRole('status').textContent).toContain(
      'Hay una nueva versión de GridSheet disponible.',
    );
    expect(screen.getByRole('button', { name: 'ACTUALIZAR' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'DESPUÉS' })).toBeTruthy();
  });

  it('guards controllerchange so reload runs once and only after user requests SKIP_WAITING', async () => {
    const listeners = new Map<string, Set<EventListener>>();
    const waiting = { postMessage: vi.fn() } as unknown as ServiceWorker;
    const reg = {
      waiting,
      installing: null,
      addEventListener: vi.fn(),
    } as unknown as ServiceWorkerRegistration;
    const sw = {
      controller: {} as ServiceWorker,
      register: vi.fn(async () => reg),
      addEventListener: vi.fn((type: string, cb: EventListener) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(cb);
      }),
      removeEventListener: vi.fn((type: string, cb: EventListener) => {
        listeners.get(type)?.delete(cb);
      }),
    };
    const onReload = vi.fn();
    let applyFn: (() => Promise<void>) | undefined;

    const cleanup = registerDefaultSw(
      (fn) => {
        applyFn = fn;
      },
      { serviceWorker: sw, isProd: true, baseUrl: '/rpg-sheet-builder/', onReload },
    );

    await Promise.resolve();
    expect(sw.register).toHaveBeenCalledWith('/rpg-sheet-builder/sw.js', {
      scope: '/rpg-sheet-builder/',
    });
    expect(applyFn).toBeTypeOf('function');

    const fireControllerChange = () => {
      listeners.get('controllerchange')?.forEach((cb) => cb(new Event('controllerchange')));
    };

    // Unprompted controllerchange from another tab must NOT reload this tab.
    fireControllerChange();
    expect(onReload).not.toHaveBeenCalled();

    await applyFn!();
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });

    fireControllerChange();
    fireControllerChange();
    expect(onReload).toHaveBeenCalledTimes(1);

    cleanup?.();
    expect(sw.removeEventListener).toHaveBeenCalledWith('controllerchange', expect.any(Function));
  });
});
