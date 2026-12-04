import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { TranslateFn } from '../../core/i18n';
import { createOnlineCampaignService } from '../../core/online/onlineCampaignService';
import { isOnlineConfigured } from '../../core/online/supabaseClient';
import type { Campaign, CampaignSheetRecord, OnlineSession } from '../../core/online/types';
import type { SystemId } from '../../core/sheetModel';
import type { CharacterSheetState } from '../../core/sheetTypes';
import { CampaignRoomPanel } from './CampaignRoomPanel';
import { OnlineAuthCard } from './OnlineAuthCard';

export interface OnlineLobbyViewProps {
  activeSheet: CharacterSheetState;
  activeSystemId: SystemId;
  activeCampaignId: string | null;
  onSelectCampaignId: (id: string | null) => void;
  onOpenPartySheet: (record: CampaignSheetRecord, readOnly: boolean) => void;
  onBackToSheet: () => void;
  onFlash?: (msg: string) => void;
  t: TranslateFn;
  serviceOverride?: ReturnType<typeof createOnlineCampaignService>;
  configuredOverride?: boolean;
}

const OnlineLobbyView: React.FC<OnlineLobbyViewProps> = ({
  activeSheet, activeSystemId, activeCampaignId, onSelectCampaignId,
  onOpenPartySheet, onBackToSheet, onFlash, t, serviceOverride, configuredOverride,
}) => {
  const configured = configuredOverride ?? isOnlineConfigured();
  const service = useMemo(() => serviceOverride ?? createOnlineCampaignService(), [serviceOverride]);

  const [session, setSession] = useState<OnlineSession | null>(null);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [createName, setCreateName] = useState('');
  const [createDisplayName, setCreateDisplayName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [joinDisplayName, setJoinDisplayName] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refreshCampaigns = useCallback(async () => {
    const res = await service.listMyCampaigns();
    if (res.ok) setCampaigns(res.data);
    else if (!res.offline) setErrorMsg(res.error);
  }, [service]);

  useEffect(() => {
    if (!configured) return;
    void (async () => {
      const res = await service.getSession();
      if (res.ok) {
        setSession(res.data);
        if (res.data) await refreshCampaigns();
      }
    })();
  }, [configured, refreshCampaigns, service]);

  const handleCreateCampaign = async () => {
    if (busy || !createName.trim() || !createDisplayName.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await service.createCampaign({
        name: createName.trim(), systemId: activeSystemId, displayName: createDisplayName.trim(),
      });
      if (!res.ok) setErrorMsg(res.error);
      else { setCreateName(''); onSelectCampaignId(res.data.id); await refreshCampaigns(); }
    } finally { setBusy(false); }
  };

  const handleJoinCampaign = async () => {
    if (busy || !joinCode.trim() || !joinDisplayName.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await service.joinCampaignByCode(joinCode.trim(), joinDisplayName.trim());
      if (!res.ok) setErrorMsg(res.error);
      else { setJoinCode(''); onSelectCampaignId(res.data.id); await refreshCampaigns(); }
    } finally { setBusy(false); }
  };

  const onEnter = (fn: () => Promise<void>) => (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter') void fn();
  };

  const selectedCampaign = campaigns.find((c) => c.id === activeCampaignId) ?? campaigns[0] ?? null;

  return (
    <main className="print-main cyber-grid-canvas flex-1 p-3 sm:p-6 overflow-y-auto min-h-0">
      <div className="max-w-[1140px] mx-auto space-y-4">
        <div className="online-card flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-mono-tech text-base sm:text-lg font-bold uppercase tracking-wider text-[var(--ink-primary)]">
              {t('online.heading')}
            </h1>
            <p className="font-mono-tech text-xs text-[var(--ink-muted)]">{t('online.subtitle')}</p>
          </div>
          <button type="button" className="online-btn online-btn--secondary" onClick={onBackToSheet}>
            {t('online.backToSheet')}
          </button>
        </div>

        {!configured ? (
          <section className="online-card space-y-2" aria-label={t('online.offlineTitle')}>
            <h2 className="online-section-title">{t('online.offlineTitle')}</h2>
            <p className="text-sm text-[var(--text-primary)]">{t('online.offlineBody')}</p>
            <p className="font-mono-tech text-xs text-[var(--ink-muted)]">
              <a href="https://github.com/emanueldev16/rpg-sheet-builder/blob/main/docs/supabase-setup.md" target="_blank" rel="noopener noreferrer" className="underline text-[var(--accent-primary)]">
                {t('online.offlineGuide')}
              </a>
            </p>
          </section>
        ) : (
          <>
            <OnlineAuthCard
              session={session} service={service} t={t} onFlash={onFlash}
              onSessionChange={(next) => { setSession(next); if (next) void refreshCampaigns(); else setCampaigns([]); }}
            />
            {session && (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <section className="online-card space-y-2.5" aria-label={t('online.createTitle')}>
                    <h2 className="online-section-title">{t('online.createTitle')}</h2>
                    <div>
                      <label htmlFor="online-create-name" className="online-label">{t('online.campaignNameLabel')}</label>
                      <input id="online-create-name" type="text" value={createName} onChange={(e) => setCreateName(e.target.value)}
                        onKeyDown={onEnter(handleCreateCampaign)} placeholder={t('online.campaignNamePlaceholder')} className="online-input w-full" />
                    </div>
                    <div>
                      <label htmlFor="online-create-display" className="online-label">{t('online.displayNameLabel')}</label>
                      <input id="online-create-display" type="text" value={createDisplayName} onChange={(e) => setCreateDisplayName(e.target.value)}
                        onKeyDown={onEnter(handleCreateCampaign)} placeholder={t('online.displayNamePlaceholder')} className="online-input w-full" />
                    </div>
                    <button type="button" className="online-btn online-btn--primary"
                      aria-disabled={busy || !createName.trim() || !createDisplayName.trim() || undefined}
                      onClick={() => void handleCreateCampaign()}>{t('online.createBtn')}</button>
                  </section>
                  <section className="online-card space-y-2.5" aria-label={t('online.joinTitle')}>
                    <h2 className="online-section-title">{t('online.joinTitle')}</h2>
                    <div>
                      <label htmlFor="online-join-code" className="online-label">{t('online.inviteCodeLabel')}</label>
                      <input id="online-join-code" type="text" value={joinCode} onChange={(e) => setJoinCode(e.target.value)}
                        onKeyDown={onEnter(handleJoinCampaign)} placeholder={t('online.inviteCodePlaceholder')} className="online-input w-full uppercase" />
                    </div>
                    <div>
                      <label htmlFor="online-join-display" className="online-label">{t('online.displayNameLabel')}</label>
                      <input id="online-join-display" type="text" value={joinDisplayName} onChange={(e) => setJoinDisplayName(e.target.value)}
                        onKeyDown={onEnter(handleJoinCampaign)} placeholder={t('online.displayNamePlaceholder')} className="online-input w-full" />
                    </div>
                    <button type="button" className="online-btn online-btn--primary"
                      aria-disabled={busy || !joinCode.trim() || !joinDisplayName.trim() || undefined}
                      onClick={() => void handleJoinCampaign()}>{t('online.joinBtn')}</button>
                  </section>
                </div>
                {errorMsg && <p role="alert" className="online-alert">{errorMsg}</p>}
                <section className="online-card space-y-2" aria-label={t('online.campaignsTitle')}>
                  <h2 className="online-section-title">{t('online.campaignsTitle')}</h2>
                  {campaigns.length === 0 ? (
                    <p className="font-mono-tech text-xs text-[var(--ink-muted)]">{t('online.campaignsEmpty')}</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {campaigns.map((c) => (
                        <button key={c.id} type="button" aria-pressed={selectedCampaign?.id === c.id}
                          className={`online-btn ${selectedCampaign?.id === c.id ? 'online-btn--primary' : 'online-btn--secondary'}`}
                          onClick={() => onSelectCampaignId(c.id)}>{c.name} ({c.inviteCode})</button>
                      ))}
                    </div>
                  )}
                </section>
                {selectedCampaign && (
                  <CampaignRoomPanel campaign={selectedCampaign} session={session} activeSheet={activeSheet}
                    service={service} t={t} onOpenPartySheet={onOpenPartySheet} onFlash={onFlash} />
                )}
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
};

export default OnlineLobbyView;
