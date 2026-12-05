import React, { useCallback, useEffect, useState } from 'react';
import type { TranslateFn } from '../../core/i18n';
import type { createOnlineCampaignService } from '../../core/online/onlineCampaignService';
import { getSupabaseClient } from '../../core/online/supabaseClient';
import type { Campaign, CampaignMember, CampaignSheetRecord, OnlineSession } from '../../core/online/types';
import type { CharacterSheetState } from '../../core/sheetTypes';
import { resolveSheetRecordId } from '../../core/sheetsStore';
import { CampaignRelationshipMapPanel } from './CampaignRelationshipMapPanel';

export interface CampaignRoomPanelProps {
  campaign: Campaign;
  session: OnlineSession;
  activeSheet: CharacterSheetState;
  service: ReturnType<typeof createOnlineCampaignService>;
  t: TranslateFn;
  onOpenPartySheet: (record: CampaignSheetRecord, readOnly: boolean) => void;
  onFlash?: (msg: string) => void;
}

export const CampaignRoomPanel: React.FC<CampaignRoomPanelProps> = ({
  campaign, session, activeSheet, service, t, onOpenPartySheet, onFlash,
}) => {
  const [members, setMembers] = useState<CampaignMember[]>([]);
  const [sheets, setSheets] = useState<CampaignSheetRecord[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [activeTab, setActiveTab] = useState<'room' | 'map'>('room');

  const isGm = campaign.gmUserId === session.userId;
  const activeSheetId = resolveSheetRecordId(activeSheet);
  const linkedActiveRecord = sheets.find((s) => s.sheetId === activeSheetId) ?? null;

  const loadRoomData = useCallback(async () => {
    setErrorMsg(null);
    const sheetsRes = await service.pullCampaignSheets(campaign.id);
    if (!sheetsRes.ok) setErrorMsg(sheetsRes.error);
    else setSheets(sheetsRes.sheets);
    const client = getSupabaseClient();
    if (!client) return;
    const { data } = await client
      .from('campaign_members')
      .select('campaign_id, user_id, role, display_name, joined_at')
      .eq('campaign_id', campaign.id);
    if (Array.isArray(data)) {
      setMembers(data.map((row) => {
        const r = row as Record<string, unknown>;
        return {
          campaignId: typeof r.campaign_id === 'string' ? r.campaign_id : campaign.id,
          userId: typeof r.user_id === 'string' ? r.user_id : '',
          role: r.role === 'gm' ? 'gm' : 'player',
          displayName: typeof r.display_name === 'string' ? r.display_name : 'Player',
          joinedAt: typeof r.joined_at === 'string' ? r.joined_at : '',
        };
      }));
    }
  }, [campaign.id, service]);

  useEffect(() => { setActiveTab('room'); void loadRoomData(); }, [campaign.id, loadRoomData]);

  const handleCopyInvite = async () => {
    try { await navigator.clipboard?.writeText(campaign.inviteCode); } catch { /* clipboard optional */ }
    onFlash?.(t('online.codeCopied', { code: campaign.inviteCode }));
  };

  const runMutation = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    try { await fn(); } finally { setBusy(false); }
  };

  const handleLinkOrSync = () => runMutation(async () => {
    const res = await service.pushCampaignSheet({
      campaignId: campaign.id,
      sheetId: activeSheetId,
      payload: activeSheet,
      expectedRevision: linkedActiveRecord?.revision,
      isSecret: linkedActiveRecord?.isSecret ?? false,
    });
    if (!res.ok) setErrorMsg(res.error);
    else { onFlash?.(t('online.sheetLinkedFlash')); await loadRoomData(); }
  });

  const handleUnlink = (record: CampaignSheetRecord) => runMutation(async () => {
    const client = getSupabaseClient();
    if (!client) return;
    const { error } = await client.from('campaign_sheets').delete().eq('id', record.id);
    if (error) setErrorMsg(error.message);
    else { onFlash?.(t('online.sheetUnlinkedFlash')); await loadRoomData(); }
  });

  const handleToggleSecret = (record: CampaignSheetRecord) => runMutation(async () => {
    const client = getSupabaseClient();
    if (!isGm || !client) return;
    const { error } = await client.from('campaign_sheets').update({ is_secret: !record.isSecret }).eq('id', record.id);
    if (error) setErrorMsg(error.message);
    else await loadRoomData();
  });

  const visibleSheets = isGm ? sheets : sheets.filter((s) => !s.isSecret || s.ownerUserId === session.userId);

  return (
    <section className="online-card space-y-4" aria-label={campaign.name}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
        <div>
          <h2 className="font-mono-tech text-sm font-bold uppercase tracking-wider text-[var(--ink-primary)]">{campaign.name}</h2>
          <p className="font-mono-tech text-[11px] text-[var(--ink-muted)] uppercase">
            {campaign.systemId} · {t('online.roomInviteLabel')} <strong className="text-[var(--ink-primary)]">{campaign.inviteCode}</strong>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label={t('online.relMap.tabAria')} className="inline-flex border-[length:var(--border-width)] border-[var(--border-color)] rounded-[var(--radius-pill)] overflow-hidden">
            <button type="button" aria-pressed={activeTab === 'room'} data-testid="campaign-room-tab-room" onClick={() => setActiveTab('room')} className={`wod-relmap-mode-btn${activeTab === 'room' ? ' is-active' : ''}`}>{t('online.relMap.tabRoom')}</button>
            <button type="button" aria-pressed={activeTab === 'map'} data-testid="campaign-room-tab-map" onClick={() => setActiveTab('map')} className={`wod-relmap-mode-btn${activeTab === 'map' ? ' is-active' : ''}`}>{t('online.relMap.tabPartyMap')}</button>
          </div>
          <button type="button" className="online-btn online-btn--secondary" onClick={() => void handleCopyInvite()}>{t('online.copyCodeBtn')}</button>
        </div>
      </div>

      {activeTab === 'map' ? (
        <CampaignRelationshipMapPanel key={campaign.id} campaignId={campaign.id} campaignSystemId={campaign.systemId} sheets={sheets} service={service} t={t} onFlash={onFlash} />
      ) : (
        <>

      <div>
        <h3 className="online-section-title mb-2">{t('online.rosterTitle')}</h3>
        {members.length === 0 ? (
          <p className="font-mono-tech text-xs text-[var(--ink-muted)]">{t('online.rosterEmpty')}</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {members.map((m) => (
              <li key={m.userId} className="online-badge-row">
                <span className="font-mono-tech text-xs font-bold text-[var(--ink-primary)]">{m.displayName}</span>
                <span className="online-pill">{m.role === 'gm' ? t('online.roleGm') : t('online.rolePlayer')}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h3 className="online-section-title">{t('online.sheetsTitle')}</h3>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="online-btn online-btn--primary" aria-disabled={busy || undefined} onClick={() => void handleLinkOrSync()}>
              {linkedActiveRecord ? t('online.syncActiveBtn', { name: activeSheet.characterName }) : t('online.linkActiveBtn', { name: activeSheet.characterName })}
            </button>
            {linkedActiveRecord && (
              <button type="button" className="online-btn online-btn--secondary" aria-disabled={busy || undefined} onClick={() => void handleUnlink(linkedActiveRecord)}>
                {t('online.unlinkBtn')}
              </button>
            )}
          </div>
        </div>
        {visibleSheets.length === 0 ? (
          <p className="font-mono-tech text-xs text-[var(--ink-muted)]">{t('online.sheetsEmpty')}</p>
        ) : (
          <ul className="space-y-2">
            {visibleSheets.map((record) => {
              const canEdit = isGm || record.ownerUserId === session.userId;
              return (
                <li key={record.id} className="online-sheet-row">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-tech text-xs font-bold text-[var(--ink-primary)] truncate">{record.payload.characterName}</span>
                      {record.isSecret && <span className="online-pill">{t('online.secretBadge')}</span>}
                    </div>
                    <p className="font-mono-tech text-[11px] text-[var(--ink-muted)]">{record.payload.systemName} · rev {record.revision}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {isGm && (
                      <button type="button" className="online-btn online-btn--secondary" onClick={() => void handleToggleSecret(record)}>
                        {t('online.toggleSecretBtn')}
                      </button>
                    )}
                    <button type="button" className="online-btn online-btn--primary" onClick={() => onOpenPartySheet(record, !canEdit)}>
                      {canEdit ? t('online.openEditBtn') : t('online.openReadBtn')}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {errorMsg && <p role="alert" className="online-alert">{errorMsg}</p>}
        </>
      )}
    </section>
  );
};
