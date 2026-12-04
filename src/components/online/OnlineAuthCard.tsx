import React, { useState } from 'react';
import type { TranslateFn } from '../../core/i18n';
import type { createOnlineCampaignService } from '../../core/online/onlineCampaignService';
import { getSupabaseClient } from '../../core/online/supabaseClient';
import type { OnlineSession } from '../../core/online/types';

type AuthMode = 'password' | 'signup' | 'magic';

export interface OnlineAuthCardProps {
  session: OnlineSession | null;
  service: ReturnType<typeof createOnlineCampaignService>;
  t: TranslateFn;
  onSessionChange: (session: OnlineSession | null) => void;
  onFlash?: (msg: string) => void;
}

export const OnlineAuthCard: React.FC<OnlineAuthCardProps> = ({
  session, service, t, onSessionChange, onFlash,
}) => {
  const [authMode, setAuthMode] = useState<AuthMode>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async () => {
    const cleanEmail = email.trim();
    if (busy || !cleanEmail) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      if (authMode === 'magic') {
        const res = await service.signInWithOtp(cleanEmail);
        if (!res.ok) setErrorMsg(res.error);
        else setStatusMsg(t('online.authMagicSent', { email: cleanEmail }));
        return;
      }
      const client = getSupabaseClient();
      if (!client) { setErrorMsg('Supabase client unavailable.'); return; }
      const res = authMode === 'signup'
        ? await client.auth.signUp({ email: cleanEmail, password })
        : await client.auth.signInWithPassword({ email: cleanEmail, password });
      if (res.error) setErrorMsg(res.error.message);
      else if (res.data.user?.id) {
        onSessionChange({ userId: res.data.user.id, email: res.data.user.email ?? null });
        onFlash?.(t('online.authSignInSuccess'));
      } else if (authMode === 'signup') setStatusMsg(t('online.authSignUpSent'));
    } finally { setBusy(false); }
  };

  const handleSignOut = async () => {
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await service.signOut();
      if (!res.ok) setErrorMsg(res.error);
      else onSessionChange(null);
    } finally { setBusy(false); }
  };

  const onEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter') void handleSubmit();
  };

  if (session) {
    return (
      <section className="online-card" aria-label={t('online.authTitle')}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="online-section-title">{t('online.authTitle')}</h2>
            <p className="font-mono-tech text-xs text-[var(--text-primary)]">
              {t('online.authSignedInAs', { email: session.email ?? session.userId })}
            </p>
          </div>
          <button type="button" className="online-btn online-btn--secondary" aria-disabled={busy || undefined} onClick={() => void handleSignOut()}>
            {t('online.authSignOut')}
          </button>
        </div>
        {errorMsg && <p role="alert" className="online-alert mt-2">{errorMsg}</p>}
      </section>
    );
  }

  const tabs = [
    ['password', 'online.authTabPassword'],
    ['signup', 'online.authTabSignUp'],
    ['magic', 'online.authTabMagic'],
  ] as const;

  return (
    <section className="online-card" aria-label={t('online.authTitle')}>
      <h2 className="online-section-title mb-2">{t('online.authTitle')}</h2>
      <div className="flex flex-wrap gap-1.5 mb-3" role="tablist" aria-label={t('online.authTitle')}>
        {tabs.map(([modeKey, labelKey]) => (
          <button
            key={modeKey} type="button" role="tab" aria-selected={authMode === modeKey}
            className={`online-btn ${authMode === modeKey ? 'online-btn--primary' : 'online-btn--secondary'}`}
            onClick={() => { setAuthMode(modeKey); setErrorMsg(null); setStatusMsg(null); }}
          >
            {t(labelKey)}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label htmlFor="online-auth-email" className="online-label">{t('online.authEmailLabel')}</label>
          <input id="online-auth-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}
            onKeyDown={onEnter} placeholder={t('online.authEmailPlaceholder')} className="online-input w-full" />
        </div>
        {authMode !== 'magic' && (
          <div>
            <label htmlFor="online-auth-password" className="online-label">{t('online.authPasswordLabel')}</label>
            <input id="online-auth-password" type="password" autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
              value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={onEnter}
              placeholder={t('online.authPasswordPlaceholder')} className="online-input w-full" />
          </div>
        )}
      </div>
      <div className="mt-3">
        <button type="button" className="online-btn online-btn--primary" aria-disabled={busy || !email.trim() || undefined} onClick={() => void handleSubmit()}>
          {authMode === 'magic' ? t('online.authMagicBtn') : authMode === 'signup' ? t('online.authSignUpBtn') : t('online.authSignInBtn')}
        </button>
      </div>
      {statusMsg && <p role="status" className="online-status mt-2">{statusMsg}</p>}
      {errorMsg && <p role="alert" className="online-alert mt-2">{errorMsg}</p>}
    </section>
  );
};
