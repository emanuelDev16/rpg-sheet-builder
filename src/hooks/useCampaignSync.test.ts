// @vitest-environment jsdom
import '../test/setupJsdom';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getTranslations } from '../core/i18n';
import type { createOnlineCampaignService } from '../core/online/onlineCampaignService';
import type { Campaign, CampaignRealtimeHandlers, CampaignRollRecord, CampaignSheetRecord } from '../core/online/types';
import { createDefaultSheet, evaluateSheet, getV5WillpowerState, type CharacterSheetState, type RollLogEntry } from '../core/sheetModel';
import { useCampaignSync } from './useCampaignSync';
import { createRollHandlers } from './useRollHandlers';

type OnlineService = ReturnType<typeof createOnlineCampaignService>;
const makeSheet = (id = 'sheet-1', name = 'Elena', rev = 1): CharacterSheetState => ({ ...createDefaultSheet(), id, characterName: name, revision: rev, rollLogs: [] });
const makeRoll = (id = 'roll-1', label = 'Brawl'): RollLogEntry => ({ id, timestamp: '20:00', label, total: 3, formula: '5d10', breakdown: '5d10 -> 3' });

function makeHarness(opts: { role?: 'gm' | 'player'; initialSheets?: CampaignSheetRecord[] } = {}) {
  const userId = opts.role === 'player' ? 'user-p1' : 'user-gm';
  const unsubscribes = [vi.fn(async () => {}), vi.fn(async () => {})];
  let subIdx = 0;
  let capturedHandlers: CampaignRealtimeHandlers = {};
  const campaign: Campaign = { id: 'camp-1', name: 'Seattle', systemId: 'wod', gmUserId: 'user-gm', inviteCode: 'CODE12', createdAt: '2026-01-01T00:00:00Z' };
  const service = {
    getSession: vi.fn(async () => ({ ok: true as const, data: { userId, email: 'test@example.com' } })),
    listMyCampaigns: vi.fn(async () => ({ ok: true as const, data: [campaign] })),
    pullCampaignSheets: vi.fn(async () => ({ ok: true as const, sheets: opts.initialSheets ?? [], rejected: [] })),
    pushCampaignSheet: vi.fn(async (input: { campaignId: string; sheetId: string; payload: CharacterSheetState; expectedRevision?: number; isSecret?: boolean }) => ({
      ok: true as const,
      record: { id: 'row-1', campaignId: input.campaignId, ownerUserId: userId, sheetId: input.sheetId, revision: (input.expectedRevision ?? 1) + 1, payload: input.payload, isSecret: Boolean(input.isSecret), updatedAt: '2026-01-01T00:00:00Z' },
    })),
    publishCampaignRoll: vi.fn(async (input: { campaignId: string; actorName: string; entry: RollLogEntry; isGmSecret?: boolean }) => ({
      ok: true as const,
      data: { id: `srv_${input.entry.id}`, campaignId: input.campaignId, userId, actorName: input.actorName, entry: input.entry, isGmSecret: Boolean(input.isGmSecret), createdAt: '2026-01-01T00:00:00Z' } satisfies CampaignRollRecord,
    })),
    subscribeToCampaign: vi.fn((_cid: string, handlers: CampaignRealtimeHandlers) => {
      capturedHandlers = handlers;
      const fn = unsubscribes[subIdx] ?? vi.fn(async () => {});
      subIdx += 1;
      return { ok: true as const, data: { unsubscribe: fn } };
    }),
  } as unknown as OnlineService;
  return { service, unsubscribes, getHandlers: () => capturedHandlers };
}

describe('useCampaignSync', () => {
  afterEach(() => { vi.useRealTimers(); });
  it('skips subscription when unconfigured/inactive and cleans up channels on switch & unmount', async () => {
    const h = makeHarness();
    const { result, rerender, unmount } = renderHook(
      ({ cid, cfg }: { cid: string | null; cfg: boolean }) => useCampaignSync({
        activeCampaignId: cid, activeSheet: makeSheet(), onApplyRemoteSheet: vi.fn(), serviceOverride: h.service, configuredOverride: cfg,
      }),
      { initialProps: { cid: null as string | null, cfg: false } },
    );
    expect(result.current.isLive).toBe(false);
    expect(h.service.subscribeToCampaign).not.toHaveBeenCalled();

    await act(async () => { rerender({ cid: 'camp-1', cfg: true }); await Promise.resolve(); });
    expect(result.current.isLive).toBe(true);
    expect(h.service.subscribeToCampaign).toHaveBeenCalledTimes(1);

    await act(async () => { rerender({ cid: 'camp-2', cfg: true }); await Promise.resolve(); });
    expect(h.unsubscribes[0]).toHaveBeenCalledTimes(1);
    expect(h.service.subscribeToCampaign).toHaveBeenCalledTimes(2);

    unmount();
    expect(h.unsubscribes[1]).toHaveBeenCalledTimes(1);
  });
  it('deduplicates local rolls against Realtime echo, supports GM secret toggle, and wires onRollPublished', async () => {
    const h = makeHarness({ role: 'gm' });
    const sheet = makeSheet();
    const { result } = renderHook(() => useCampaignSync({
      activeCampaignId: 'camp-1', activeSheet: sheet, onApplyRemoteSheet: vi.fn(), serviceOverride: h.service, configuredOverride: true,
    }));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(result.current.campaignRole).toBe('gm');

    act(() => { result.current.toggleGmSecretRoll(); });
    expect(result.current.gmSecretRoll).toBe(true);

    const localRoll = makeRoll('roll-local', 'Stealth');
    await act(async () => { result.current.publishRoll(localRoll); await Promise.resolve(); });
    expect(h.service.publishCampaignRoll).toHaveBeenCalledWith(expect.objectContaining({ campaignId: 'camp-1', actorName: 'Elena', entry: localRoll, isGmSecret: true }));
    expect(result.current.rollMetaById['roll-local']).toEqual({ actorName: 'Elena', isGmSecret: true, isRemote: false });

    act(() => {
      h.getHandlers().onRollInsert?.({ id: 'db-1', campaignId: 'camp-1', userId: 'user-gm', actorName: 'Elena', entry: localRoll, isGmSecret: true, createdAt: '2026-01-01T00:00:00Z' });
      h.getHandlers().onRollInsert?.({ id: 'db-2', campaignId: 'camp-1', userId: 'user-p1', actorName: 'Marcus', entry: makeRoll('roll-remote', 'Brawl'), isGmSecret: false, createdAt: '2026-01-01T00:01:00Z' });
    });
    expect(result.current.mergedLogs.map((l) => l.id)).toEqual(['roll-remote', 'roll-local']);
    expect(result.current.rollMetaById['roll-remote']).toEqual({ actorName: 'Marcus', isGmSecret: false, isRemote: true });

    const onRollPublished = vi.fn();
    const handlers = createRollHandlers({
      sheet, setSheet: vi.fn(), evaluation: evaluateSheet(sheet), activeSystemId: 'wod', rulePreset: 'vampire-v5',
      supportsD20Advantage: false, supportsPoolComposer: true, language: 'en', t: getTranslations('en'),
      effectiveWoundPenalty: 0, bloodPotency: 1, bloodSurgeBonus: 2, currentWillpower: 3, v5WillpowerState: getV5WillpowerState(sheet),
      canV5WillpowerReroll: true, triggerFlash: vi.fn(), clearFlash: vi.fn(), onOpenMobileSidebar: vi.fn(), onRollPublished,
      rng: () => 0.8, latestEligibleV5Roll: null, showMobileToastWithTimeout: vi.fn(), dismissMobileRollToast: vi.fn(),
      rerollArmedLogId: null, setRerollArmedLogId: vi.fn(), rerollPreDamageRef: { current: null },
    });
    handlers.appendRollLog('Quick', '2d10');
    expect(onRollPublished).toHaveBeenCalledTimes(1);
  });
  it('rejects invalid or __proto__-polluted remote sheet payloads and applies valid ones', async () => {
    const h = makeHarness();
    const onApplyRemoteSheet = vi.fn();
    renderHook(() => useCampaignSync({
      activeCampaignId: 'camp-1', activeSheet: makeSheet('sheet-1', 'Elena', 1), onApplyRemoteSheet, serviceOverride: h.service, configuredOverride: true,
    }));
    await act(async () => { await Promise.resolve(); });

    const polluted = JSON.parse('{"id":"sheet-1","systemId":"wod","systemName":"WoD","systemCode":"V5","characterName":"Mallory","revision":2,"updatedAt":"2026-01-01T00:00:00Z","deviceId":"d1","cards":[],"rollLogs":[],"__proto__":{"polluted":true}}');
    act(() => {
      h.getHandlers().onSheetChange?.('UPDATE', { id: 'r1', campaignId: 'camp-1', ownerUserId: 'u2', sheetId: 'sheet-1', revision: 2, payload: { characterName: 123 } as unknown as CharacterSheetState, isSecret: false, updatedAt: '2026-01-01T00:00:00Z' });
      h.getHandlers().onSheetChange?.('UPDATE', { id: 'r1', campaignId: 'camp-1', ownerUserId: 'u2', sheetId: 'sheet-1', revision: 2, payload: polluted as CharacterSheetState, isSecret: false, updatedAt: '2026-01-01T00:00:00Z' });
    });
    expect(onApplyRemoteSheet).not.toHaveBeenCalled();

    const validRemote: CampaignSheetRecord = { id: 'r1', campaignId: 'camp-1', ownerUserId: 'u2', sheetId: 'sheet-1', revision: 2, payload: makeSheet('sheet-1', 'Remote Elena', 2), isSecret: false, updatedAt: '2026-01-01T00:00:00Z' };
    act(() => { h.getHandlers().onSheetChange?.('UPDATE', validRemote); });
    expect(onApplyRemoteSheet).toHaveBeenCalledWith(validRemote);
  });
  it('debounces sheet push, enters conflict state on revision mismatch, and resolves via reloadLatest or keepLocal', async () => {
    vi.useFakeTimers();
    const initialRecord: CampaignSheetRecord = { id: 'r1', campaignId: 'camp-1', ownerUserId: 'user-gm', sheetId: 'sheet-1', revision: 1, payload: makeSheet('sheet-1', 'Elena', 1), isSecret: false, updatedAt: '2026-01-01T00:00:00Z' };
    const remoteRecord: CampaignSheetRecord = { ...initialRecord, revision: 3, payload: makeSheet('sheet-1', 'Remote Rev 3', 3) };
    const h = makeHarness({ initialSheets: [initialRecord] });
    vi.mocked(h.service.pushCampaignSheet)
      .mockResolvedValueOnce({ ok: false, conflict: true, latestRevision: 3, error: 'Revision conflict' })
      .mockResolvedValueOnce({ ok: true, record: { ...initialRecord, revision: 4, payload: makeSheet('sheet-1', 'Local Edited', 4) } });
    const onApplyRemoteSheet = vi.fn();

    const { result, rerender } = renderHook(
      ({ sheet }: { sheet: CharacterSheetState }) => useCampaignSync({
        activeCampaignId: 'camp-1', activeSheet: sheet, onApplyRemoteSheet, serviceOverride: h.service, configuredOverride: true, debounceMs: 300,
      }),
      { initialProps: { sheet: makeSheet('sheet-1', 'Elena', 1) } },
    );
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });

    rerender({ sheet: makeSheet('sheet-1', 'Local Edited', 1) });
    await act(async () => { await vi.advanceTimersByTimeAsync(350); });
    expect(h.service.pushCampaignSheet).toHaveBeenCalledWith(expect.objectContaining({ campaignId: 'camp-1', sheetId: 'sheet-1', expectedRevision: 1 }));
    expect(result.current.conflict).toEqual({ sheetId: 'sheet-1', localRevision: 1, remoteRevision: 3, remoteRecord: null });
    expect(onApplyRemoteSheet).not.toHaveBeenCalled();

    vi.mocked(h.service.pullCampaignSheets).mockResolvedValueOnce({ ok: true, sheets: [remoteRecord], rejected: [] });
    await act(async () => { await result.current.reloadLatest(); });
    expect(result.current.conflict).toBeNull();
    expect(onApplyRemoteSheet).toHaveBeenCalledWith(remoteRecord);

    rerender({ sheet: makeSheet('sheet-1', 'Local Conflict 2', 3) });
    act(() => {
      h.getHandlers().onSheetChange?.('UPDATE', { ...remoteRecord, revision: 4, payload: makeSheet('sheet-1', 'Remote Rev 4', 4) });
    });
    expect(result.current.conflict?.remoteRevision).toBe(4);
    await act(async () => { await result.current.keepLocal(); });
    expect(h.service.pushCampaignSheet).toHaveBeenLastCalledWith(expect.objectContaining({ expectedRevision: 4 }));
    expect(result.current.conflict).toBeNull();
  });

  it('isolates conflicts per sheet, ignores stale in-flight pushes across campaign switches, and avoids push echo after normalized remote apply', async () => {
    vi.useFakeTimers();
    const rec1: CampaignSheetRecord = { id: 'r1', campaignId: 'camp-1', ownerUserId: 'user-gm', sheetId: 'sheet-1', revision: 1, payload: makeSheet('sheet-1', 'Elena', 1), isSecret: false, updatedAt: '2026-01-01T00:00:00Z' };
    const h = makeHarness({ initialSheets: [rec1] });
    let resolveSlowPush!: (res: { ok: false; conflict: true; latestRevision: number; error: string }) => void;
    vi.mocked(h.service.pushCampaignSheet).mockImplementationOnce(() => new Promise((resolve) => { resolveSlowPush = resolve; }));
    const onApplyRemoteSheet = vi.fn((r: CampaignSheetRecord) => ({ ...r.payload, id: r.sheetId, characterName: `${r.payload.characterName} [NORM]` }));

    const { result, rerender } = renderHook(
      ({ cid, sheet }: { cid: string; sheet: CharacterSheetState }) => useCampaignSync({
        activeCampaignId: cid, activeSheet: sheet, onApplyRemoteSheet, serviceOverride: h.service, configuredOverride: true, debounceMs: 100,
      }),
      { initialProps: { cid: 'camp-1', sheet: makeSheet('sheet-1', 'Elena', 1) } },
    );
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    act(() => { h.getHandlers().onSheetChange?.('UPDATE', { ...rec1, revision: 2, payload: makeSheet('sheet-1', 'Remote', 2) }); });
    rerender({ cid: 'camp-1', sheet: makeSheet('sheet-1', 'Remote [NORM]', 2) });
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    expect(h.service.pushCampaignSheet).not.toHaveBeenCalled();

    rerender({ cid: 'camp-1', sheet: makeSheet('sheet-1', 'Trigger Slow', 2) });
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    expect(h.service.pushCampaignSheet).toHaveBeenCalledTimes(1);
    await act(async () => { rerender({ cid: 'camp-2', sheet: makeSheet('sheet-1', 'Camp2 Clean', 1) }); await Promise.resolve(); });
    await act(async () => { resolveSlowPush({ ok: false, conflict: true, latestRevision: 9, error: 'Conflict' }); await Promise.resolve(); });
    expect(result.current.conflict).toBeNull();

    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    rerender({ cid: 'camp-2', sheet: makeSheet('sheet-1', 'Dirty', 1) });
    act(() => { h.getHandlers().onSheetChange?.('UPDATE', { ...rec1, revision: 3, payload: makeSheet('sheet-1', 'Remote 3', 3) }); });
    expect(result.current.conflict?.sheetId).toBe('sheet-1');
    rerender({ cid: 'camp-2', sheet: makeSheet('sheet-2', 'Other', 1) });
    expect(result.current.conflict).toBeNull();
    await act(async () => { await result.current.keepLocal(); });
    expect(h.service.pushCampaignSheet).toHaveBeenCalledTimes(1);
  });
});
