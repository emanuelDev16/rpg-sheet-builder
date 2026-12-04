import React, { useEffect, useState } from 'react';
import { translate, type AppLanguage } from '../core/i18n';

export type SwUpdateRegistrar = (
  onNeedRefresh: (applyUpdate: () => Promise<void>) => void,
) => void | (() => void);

export interface SwRegistrarOptions {
  serviceWorker?: Pick<
    ServiceWorkerContainer,
    'register' | 'addEventListener' | 'removeEventListener' | 'controller'
  >;
  isProd?: boolean;
  baseUrl?: string;
  onReload?: () => void;
}

export interface PwaUpdateBannerProps {
  language: AppLanguage;
  registerSw?: SwUpdateRegistrar;
}

/** Registers the generated Service Worker and triggers `onNeedRefresh` only on prompt updates. */
export function registerDefaultSw(
  onNeedRefresh: (applyUpdate: () => Promise<void>) => void,
  opts?: SwRegistrarOptions,
): void | (() => void) {
  const sw = opts?.serviceWorker ?? (typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined);
  const isProd = opts?.isProd ?? import.meta.env.PROD;
  if (typeof window === 'undefined' || !sw || !isProd) return;

  let cancelled = false;
  let userRequestedReload = false;
  let reloading = false;
  const onReload = opts?.onReload ?? (() => window.location.reload());
  const onControllerChange = () => {
    if (!userRequestedReload || reloading) return;
    reloading = true;
    onReload();
  };
  sw.addEventListener('controllerchange', onControllerChange);

  const baseUrl = opts?.baseUrl ?? (import.meta.env.BASE_URL || './');
  const swUrl = `${baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`}sw.js`;
  const notifyWaiting = (worker: ServiceWorker | null) => {
    if (!worker || cancelled) return;
    onNeedRefresh(async () => {
      userRequestedReload = true;
      worker.postMessage({ type: 'SKIP_WAITING' });
    });
  };

  void sw
    .register(swUrl, { scope: baseUrl })
    .then((reg) => {
      if (cancelled) return;
      if (reg.waiting) notifyWaiting(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const installing = reg.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && sw.controller) {
            notifyWaiting(reg.waiting ?? installing);
          }
        });
      });
    })
    .catch(() => {
      // Ignore registration failures in restricted/private contexts.
    });

  return () => {
    cancelled = true;
    sw.removeEventListener('controllerchange', onControllerChange);
  };
}

/** Non-intrusive tri-theme prompt allowing the user to apply a queued SW update safely. */
export function PwaUpdateBanner({
  language,
  registerSw = registerDefaultSw,
}: PwaUpdateBannerProps) {
  const [applyUpdate, setApplyUpdate] = useState<(() => Promise<void>) | null>(null);
  useEffect(() => registerSw((fn) => setApplyUpdate(() => fn)), [registerSw]);
  if (!applyUpdate) return null;

  return (
    <div role="status" aria-live="polite" className="pwa-update-banner z-[var(--z-modal)]">
      <p className="pwa-update-banner__msg">{translate(language, 'pwa.updateAvailable')}</p>
      <div className="pwa-update-banner__actions">
        <button type="button" onClick={() => void applyUpdate()} className="pwa-update-banner__btn pwa-update-banner__btn--primary">
          {translate(language, 'pwa.reload')}
        </button>
        <button type="button" onClick={() => setApplyUpdate(null)} className="pwa-update-banner__btn pwa-update-banner__btn--secondary">
          {translate(language, 'pwa.dismiss')}
        </button>
      </div>
    </div>
  );
}
