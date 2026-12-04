// @vitest-environment jsdom
import '../../test/setupJsdom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createTranslator } from '../../core/i18n';
import type { createOnlineCampaignService } from '../../core/online/onlineCampaignService';
import type { Campaign, CampaignSheetRecord } from '../../core/online/types';
import { createDefaultSheet } from '../../core/sheetModel';
import OnlineLobbyView from './OnlineLobbyView';

type OnlineService = ReturnType<typeof createOnlineCampaignService>;

function makeMockService(overrides: Partial<OnlineService> = {}): OnlineService {
  const baseCampaign: Campaign = {
    id: 'camp-1',
    name: 'Seattle by Night',
    systemId: 'wod',
    gmUserId: 'user-gm',
    inviteCode: 'NIGHT123',
    createdAt: '2026-01-01T00:00:00Z',
  };
  return {
    getSession: vi.fn().mockResolvedValue({ ok: true, data: { userId: 'user-gm', email: 'gm@example.com' } }),
    signInWithOtp: vi.fn().mockResolvedValue({ ok: true, data: null }),
    signOut: vi.fn().mockResolvedValue({ ok: true, data: null }),
    listMyCampaigns: vi.fn().mockResolvedValue({ ok: true, data: [baseCampaign] }),
    createCampaign: vi.fn().mockResolvedValue({
      ok: true,
      data: { ...baseCampaign, id: 'camp-2', name: 'New Chronicle', inviteCode: 'NEW999' },
    }),
    joinCampaignByCode: vi.fn().mockResolvedValue({
      ok: true,
      data: { ...baseCampaign, id: 'camp-3', name: 'Joined Table', inviteCode: 'JOIN88' },
    }),
    deleteCampaign: vi.fn().mockResolvedValue({ ok: true, data: null }),
    pullCampaignSheets: vi.fn().mockResolvedValue({ ok: true, sheets: [], rejected: [] }),
    pushCampaignSheet: vi.fn().mockResolvedValue({
      ok: true,
      record: {
        id: 'row-1',
        campaignId: 'camp-1',
        ownerUserId: 'user-gm',
        sheetId: 'sheet-1',
        revision: 1,
        payload: createDefaultSheet(),
        isSecret: false,
        updatedAt: '2026-01-01T00:00:00Z',
      } satisfies CampaignSheetRecord,
    }),
    publishCampaignRoll: vi.fn(),
    subscribeToCampaign: vi.fn(),
    ...overrides,
  } as OnlineService;
}

describe('OnlineLobbyView', () => {
  const t = createTranslator('en');
  const activeSheet = { ...createDefaultSheet(), id: 'sheet-1', characterName: 'Elena' };

  it('renders offline notice when online sync is not configured', () => {
    render(
      <OnlineLobbyView
        activeSheet={activeSheet}
        activeSystemId="wod"
        activeCampaignId={null}
        onSelectCampaignId={vi.fn()}
        onOpenPartySheet={vi.fn()}
        onBackToSheet={vi.fn()}
        t={t}
        configuredOverride={false}
      />,
    );
    expect(screen.getByText('OFFLINE / LOCAL MODE ACTIVE')).toBeTruthy();
    expect(screen.getByText(/docs\/supabase-setup\.md/)).toBeTruthy();
  });

  it('renders campaigns, creates/joins a campaign, and links the active sheet', async () => {
    const service = makeMockService();
    const onSelectCampaignId = vi.fn();

    render(
      <OnlineLobbyView
        activeSheet={activeSheet}
        activeSystemId="wod"
        activeCampaignId="camp-1"
        onSelectCampaignId={onSelectCampaignId}
        onOpenPartySheet={vi.fn()}
        onBackToSheet={vi.fn()}
        t={t}
        serviceOverride={service}
        configuredOverride={true}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Seattle by Night (NIGHT123)')).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText('Campaign Name'), { target: { value: 'New Chronicle' } });
    const nameInputs = screen.getAllByLabelText('Your Table Name');
    fireEvent.change(nameInputs[0], { target: { value: 'Storyteller' } });
    fireEvent.click(screen.getByRole('button', { name: 'CREATE CAMPAIGN' }));

    await waitFor(() => {
      expect(service.createCampaign).toHaveBeenCalledWith({
        name: 'New Chronicle',
        systemId: 'wod',
        displayName: 'Storyteller',
      });
    });

    fireEvent.change(screen.getByLabelText('Invite Code'), { target: { value: 'JOIN88' } });
    fireEvent.change(nameInputs[1], { target: { value: 'Player One' } });
    fireEvent.click(screen.getByRole('button', { name: 'JOIN CAMPAIGN' }));

    await waitFor(() => {
      expect(service.joinCampaignByCode).toHaveBeenCalledWith('JOIN88', 'Player One');
    });

    fireEvent.click(screen.getByRole('button', { name: /LINK ACTIVE SHEET \(Elena\)/i }));

    await waitFor(() => {
      expect(service.pushCampaignSheet).toHaveBeenCalledWith(
        expect.objectContaining({
          campaignId: 'camp-1',
          sheetId: 'sheet-1',
        }),
      );
    });
  });
});
