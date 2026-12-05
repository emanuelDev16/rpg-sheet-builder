// @vitest-environment jsdom
import '../../test/setupJsdom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createTranslator } from '../../core/i18n';
import type { CampaignRelationshipMapRecord, createOnlineCampaignService } from '../../core/online/onlineCampaignService';
import type { Campaign, CampaignSheetRecord, OnlineSession } from '../../core/online/types';
import { createDefaultSheet } from '../../core/sheetModel';
import { CampaignRelationshipMapPanel } from './CampaignRelationshipMapPanel';
import { CampaignRoomPanel } from './CampaignRoomPanel';

type OnlineService = ReturnType<typeof createOnlineCampaignService>;

function makeSheetRecord(sheetId: string, characterName: string, isSecret = false): CampaignSheetRecord {
  return {
    id: `row-${sheetId}`,
    campaignId: 'camp-1',
    ownerUserId: 'user-1',
    sheetId,
    revision: 1,
    payload: { ...createDefaultSheet(), id: sheetId, characterName, systemName: 'Vampire V5' },
    isSecret,
    updatedAt: '2026-12-05T00:00:00Z',
  };
}

function makeMockService(overrides: Partial<OnlineService> = {}): OnlineService {
  return {
    pullCampaignSheets: vi.fn().mockResolvedValue({ ok: true, sheets: [], rejected: [] }),
    pullCampaignRelationshipMap: vi.fn().mockResolvedValue({ ok: true, data: null }),
    pushCampaignRelationshipMap: vi.fn().mockImplementation(async ({ campaignId, payload, expectedRevision }) => ({
      ok: true,
      record: {
        campaignId,
        payload,
        revision: (expectedRevision ?? 0) + 1,
        updatedBy: 'user-1',
        updatedAt: '2026-12-05T00:01:00Z',
      } satisfies CampaignRelationshipMapRecord,
    })),
    subscribeToCampaignRelationshipMap: vi.fn().mockReturnValue({ ok: true as const, data: { unsubscribe: vi.fn().mockResolvedValue(undefined) } }),
    ...overrides,
  } as unknown as OnlineService;
}

describe('CampaignRelationshipMapPanel & CampaignRoomPanel integration (JSDOM)', () => {
  const t = createTranslator('en');

  it('pulls initial map, reuses WodRelationshipSvgCanvas, and toggles to WodRelationshipList', async () => {
    const initial: CampaignRelationshipMapRecord = {
      campaignId: 'camp-1',
      revision: 2,
      updatedBy: 'user-gm',
      updatedAt: '2026-12-05T00:00:00Z',
      payload: {
        nodes: [
          { id: 'n1', label: 'Elena', kind: 'coterie', x: 300, y: 300 },
          { id: 'n2', label: 'Prince Marcus', kind: 'rival', x: 700, y: 300 },
        ],
        edges: [{ id: 'e1', sourceId: 'n1', targetId: 'n2', label: 'Blood Feud', tone: 'hostile', directional: true }],
      },
    };
    const service = makeMockService({
      pullCampaignRelationshipMap: vi.fn().mockResolvedValue({ ok: true, data: initial }),
    });

    render(
      <CampaignRelationshipMapPanel
        campaignId="camp-1"
        campaignSystemId="wod"
        sheets={[]}
        service={service}
        t={t}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('campaign-relmap-status').textContent).toBe('SYNCED · REV 2'));
    expect(screen.getByTestId('relmap-svg-canvas')).toBeTruthy();
    expect(screen.getByTestId('relmap-node-n1')).toBeTruthy();

    fireEvent.click(screen.getByTestId('campaign-relmap-mode-list'));
    expect(screen.getByTestId('relmap-list-view')).toBeTruthy();
    expect(screen.getByTestId('relmap-list-node-n2')).toBeTruthy();
  });

  it('seeds non-secret party sheets without duplicate labels, skips no-op push, and uses pc for non-WoD', async () => {
    const initial: CampaignRelationshipMapRecord = {
      campaignId: 'camp-1',
      revision: 1,
      updatedBy: 'user-gm',
      updatedAt: '2026-12-05T00:00:00Z',
      payload: { nodes: [{ id: 'existing-1', label: 'elena', kind: 'coterie', x: 500, y: 350 }], edges: [] },
    };
    const onFlash = vi.fn();
    const service = makeMockService({
      pullCampaignRelationshipMap: vi.fn().mockResolvedValue({ ok: true, data: initial }),
    });
    const sheets = [
      makeSheetRecord('s1', 'Elena', false),
      makeSheetRecord('s2', 'Lucian', false),
      makeSheetRecord('s3', 'Hidden Antagonist', true),
    ];

    const { rerender } = render(
      <CampaignRelationshipMapPanel
        campaignId="camp-1"
        campaignSystemId="wod"
        sheets={sheets}
        service={service}
        t={t}
        onFlash={onFlash}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('campaign-relmap-status').textContent).toBe('SYNCED · REV 1'));
    fireEvent.click(screen.getByTestId('campaign-relmap-seed-btn'));

    await waitFor(() => expect(service.pushCampaignRelationshipMap).toHaveBeenCalledTimes(1));
    const pushArg = (service.pushCampaignRelationshipMap as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(pushArg.expectedRevision).toBe(1);
    expect(pushArg.payload.nodes.map((n: { label: string }) => n.label)).toEqual(['elena', 'Lucian']);
    expect(pushArg.payload.nodes[1].kind).toBe('coterie');
    expect(onFlash).toHaveBeenCalledWith('Added 1 character(s) to the map.');

    fireEvent.click(screen.getByTestId('campaign-relmap-seed-btn'));
    expect(service.pushCampaignRelationshipMap).toHaveBeenCalledTimes(1);
    expect(onFlash).toHaveBeenCalledWith('All visible party characters are already on the map.');

    const dndService = makeMockService();
    rerender(
      <CampaignRelationshipMapPanel
        campaignId="camp-2"
        campaignSystemId="dnd5e"
        sheets={[makeSheetRecord('s4', 'Aria', false)]}
        service={dndService}
        t={t}
      />,
    );
    await waitFor(() => expect(screen.getByTestId('campaign-relmap-status').textContent).toBe('NEW MAP'));
    fireEvent.click(screen.getByTestId('campaign-relmap-seed-btn'));
    await waitFor(() => expect(dndService.pushCampaignRelationshipMap).toHaveBeenCalledTimes(1));
    const dndPush = (dndService.pushCampaignRelationshipMap as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(dndPush.expectedRevision).toBeUndefined();
    expect(dndPush.payload.nodes[0].label).toBe('Aria');
    expect(dndPush.payload.nodes[0].kind).toBe('pc');
  });

  it('handles optimistic revision conflict, locks mutations, and reloads latest on demand', async () => {
    const pullMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        data: { campaignId: 'camp-1', revision: 3, updatedBy: 'u1', updatedAt: '2026-12-05T00:00:00Z', payload: { nodes: [], edges: [] } },
      })
      .mockResolvedValueOnce({
        ok: true,
        data: {
          campaignId: 'camp-1',
          revision: 5,
          updatedBy: 'u2',
          updatedAt: '2026-12-05T00:02:00Z',
          payload: { nodes: [{ id: 'n5', label: 'Remote Elder', kind: 'mawla', x: 500, y: 350 }], edges: [] },
        },
      });
    const pushMock = vi.fn().mockResolvedValue({ ok: false, conflict: true, latestRevision: 5, error: 'Revision conflict' });
    const service = makeMockService({ pullCampaignRelationshipMap: pullMock, pushCampaignRelationshipMap: pushMock });

    render(
      <CampaignRelationshipMapPanel
        campaignId="camp-1"
        campaignSystemId="wod"
        sheets={[makeSheetRecord('s1', 'Nadia', false)]}
        service={service}
        t={t}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('campaign-relmap-status').textContent).toBe('SYNCED · REV 3'));
    fireEvent.click(screen.getByTestId('campaign-relmap-seed-btn'));

    await waitFor(() => expect(screen.getByTestId('campaign-relmap-conflict')).toBeTruthy());
    expect(screen.getByTestId('campaign-relmap-conflict').textContent).toContain('remote 5');
    expect(screen.getByTestId('campaign-relmap-seed-btn').getAttribute('aria-disabled')).toBe('true');

    fireEvent.click(screen.getByTestId('campaign-relmap-seed-btn'));
    expect(pushMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('campaign-relmap-reload-btn'));
    await waitFor(() => expect(screen.getByTestId('campaign-relmap-status').textContent).toBe('SYNCED · REV 5'));
    expect(screen.queryByTestId('campaign-relmap-conflict')).toBeNull();
    expect(screen.getByTestId('relmap-node-n5')).toBeTruthy();
  });

  it('rolls back optimistic state on non-conflict errors or rejected pushes and blocks rapid double-click', async () => {
    let resolvePending!: (v: unknown) => void;
    const pushMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, error: 'RLS permission denied' })
      .mockRejectedValueOnce(new Error('Network offline'))
      .mockImplementationOnce(() => new Promise((r) => { resolvePending = r; }));
    const service = makeMockService({ pushCampaignRelationshipMap: pushMock });

    render(
      <CampaignRelationshipMapPanel
        campaignId="camp-1"
        campaignSystemId="wod"
        sheets={[makeSheetRecord('s1', 'Nadia', false)]}
        service={service}
        t={t}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('campaign-relmap-status').textContent).toBe('NEW MAP'));

    // (a) Non-conflict error rolls back optimistic node
    fireEvent.click(screen.getByTestId('campaign-relmap-seed-btn'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('RLS permission denied'));
    expect(screen.queryByText('Nadia')).toBeNull();

    // (b) Rejected promise rolls back safely without unhandled rejection
    fireEvent.click(screen.getByTestId('campaign-relmap-seed-btn'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Network offline'));
    expect(screen.queryByText('Nadia')).toBeNull();

    // (c) Synchronous double-click triggers only 1 push
    const seedBtn = screen.getByTestId('campaign-relmap-seed-btn');
    fireEvent.click(seedBtn);
    fireEvent.click(seedBtn);
    expect(pushMock).toHaveBeenCalledTimes(3);

    await act(async () => {
      resolvePending({
        ok: true,
        record: {
          campaignId: 'camp-1',
          revision: 1,
          updatedBy: 'user-1',
          updatedAt: '2026-12-05T00:05:00Z',
          payload: { nodes: [{ id: 'party_s1', label: 'Nadia', kind: 'coterie', x: 500, y: 350 }], edges: [] },
        },
      });
    });
    expect(screen.getByTestId('campaign-relmap-status').textContent).toBe('SYNCED · REV 1');
  });

  it('applies Realtime map updates live and unsubscribes on unmount', async () => {
    const unsubscribe = vi.fn().mockResolvedValue(undefined);
    let realtimeCallback: ((rec: CampaignRelationshipMapRecord | null) => void) | undefined;
    const service = makeMockService({
      subscribeToCampaignRelationshipMap: vi.fn((_id, onChange) => {
        realtimeCallback = onChange;
        return { ok: true as const, data: { unsubscribe } };
      }),
    });

    const { unmount } = render(
      <CampaignRelationshipMapPanel campaignId="camp-1" campaignSystemId="wod" sheets={[]} service={service} t={t} />,
    );
    await waitFor(() => expect(realtimeCallback).toBeDefined());

    act(() => {
      realtimeCallback?.({
        campaignId: 'camp-1',
        revision: 4,
        updatedBy: 'u2',
        updatedAt: '2026-12-05T00:03:00Z',
        payload: { nodes: [{ id: 'rt-1', label: 'Sheriff', kind: 'ally', x: 400, y: 200 }], edges: [] },
      });
    });

    expect(screen.getByTestId('campaign-relmap-status').textContent).toBe('SYNCED · REV 4');
    expect(screen.getByTestId('relmap-node-rt-1')).toBeTruthy();

    unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('switches between Room and Party Map inside CampaignRoomPanel', async () => {
    const campaign: Campaign = {
      id: 'camp-1',
      name: 'Chicago by Night',
      systemId: 'wod',
      gmUserId: 'gm-1',
      inviteCode: 'CHIC1234',
      createdAt: '2026-12-05T00:00:00Z',
    };
    const session: OnlineSession = { userId: 'gm-1', email: 'gm@example.com' };
    const service = makeMockService({
      pullCampaignSheets: vi.fn().mockResolvedValue({ ok: true, sheets: [makeSheetRecord('s1', 'Helena', false)], rejected: [] }),
    });

    render(
      <CampaignRoomPanel
        campaign={campaign}
        session={session}
        activeSheet={{ ...createDefaultSheet(), id: 's1', characterName: 'Helena' }}
        service={service}
        t={t}
        onOpenPartySheet={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByText('Helena')).toBeTruthy());
    expect(screen.getByTestId('campaign-room-tab-room').getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByTestId('campaign-room-tab-map'));
    await waitFor(() => expect(screen.getByTestId('campaign-relmap-panel')).toBeTruthy());
    expect(screen.getByTestId('campaign-room-tab-map').getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByTestId('campaign-room-tab-room'));
    expect(screen.getByText('SHARED SHEETS')).toBeTruthy();
  });
});
