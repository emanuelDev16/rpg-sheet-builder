import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { CharacterSheetState, RollLogEntry } from '../sheetTypes.ts';
import { createOnlineCampaignService } from './onlineCampaignService.ts';
import { getSupabaseClient, isOnlineConfigured, resetSupabaseClient } from './supabaseClient.ts';

function validSheet(name = 'Elena'): CharacterSheetState {
  return {
    id: 'sheet-1', systemId: 'wod', systemName: 'Vampire: The Masquerade', systemCode: 'V5',
    characterName: name, revision: 1, updatedAt: '2026-12-04T12:00:00.000Z', deviceId: 'dev-1', cards: [], rollLogs: [],
  };
}
const validRoll = (): RollLogEntry => ({ id: 'roll-1', timestamp: '2026-12-04T12:05:00.000Z', label: 'Brawl', total: 3, formula: '5d10', breakdown: '8, 9, 10, 2, 4' });
type ChangeHandler = (payload: { eventType?: string; new?: unknown; old?: unknown }) => void;

function createMockSupabase(options?: {
  userId?: string | null; selectRows?: unknown[]; updateData?: unknown; insertData?: unknown;
  insertError?: { code?: string; message: string } | null; latestRevision?: number; rpcData?: unknown;
}) {
  const listeners: Array<{ table: string; cb: ChangeHandler }> = [];
  const channelMock = {
    on: vi.fn((_t: string, cfg: { table: string }, cb: ChangeHandler) => { listeners.push({ table: cfg.table, cb }); return channelMock; }),
    subscribe: vi.fn(() => channelMock),
  };
  const removeChannel = vi.fn(async () => 'ok');
  const eqCalls: Array<[string, unknown]> = [];
  const memberInsert = vi.fn(async (_payload: unknown) => ({ data: null, error: null }));
  const memberUpsert = vi.fn(async (_payload: unknown) => ({ data: null, error: null }));

  const makeBuilder = (table: string) => {
    let mode: 'select' | 'insert' | 'update' | 'delete' = 'select', selectCols = '*';
    const b = {
      select: vi.fn((cols = '*') => { selectCols = cols; return b; }),
      insert: vi.fn((payload: unknown) => { mode = 'insert'; return table === 'campaign_members' ? memberInsert(payload) : b; }),
      update: vi.fn(() => { mode = 'update'; return b; }),
      upsert: vi.fn((payload: unknown) => (table === 'campaign_members' ? memberUpsert(payload) : Promise.resolve({ data: null, error: null }))),
      delete: vi.fn(() => { mode = 'delete'; return b; }),
      eq: vi.fn((col: string, val: unknown) => { eqCalls.push([col, val]); return b; }),
      order: vi.fn(async () => ({ data: options?.selectRows ?? [], error: null })),
      single: vi.fn(async () => mode === 'insert'
        ? { data: options?.insertData ?? null, error: options?.insertError ?? null }
        : { data: options?.selectRows?.[0] ?? null, error: null }),
      maybeSingle: vi.fn(async () => {
        if (mode === 'update') return { data: options?.updateData ?? null, error: null };
        if (table === 'campaign_sheets' && selectCols === 'revision') {
          return { data: options?.latestRevision !== undefined ? { revision: options.latestRevision } : null, error: null };
        }
        return { data: null, error: null };
      }),
    };
    return b;
  };
  const client = {
    auth: {
      getUser: vi.fn(async () => ({ data: { user: options?.userId ? { id: options.userId, email: 'gm@example.com' } : null }, error: null })),
      getSession: vi.fn(async () => ({ data: { session: options?.userId ? { user: { id: options.userId, email: 'gm@example.com' } } : null }, error: null })),
      signInWithOtp: vi.fn(async () => ({ error: null })), signOut: vi.fn(async () => ({ error: null })),
    },
    rpc: vi.fn(async () => ({ data: options?.rpcData ?? null, error: null })),
    from: vi.fn((table: string) => makeBuilder(table)),
    channel: vi.fn(() => channelMock),
    removeChannel,
  };
  return { client: client as unknown as SupabaseClient, spies: { client, channelMock, removeChannel, eqCalls, listeners, memberInsert, memberUpsert } };
}

describe('onlineCampaignService & supabaseClient', () => {
  afterEach(() => { resetSupabaseClient(); vi.unstubAllEnvs(); });

  it('degrades cleanly when Supabase env vars are missing or URL scheme is invalid', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
    expect(isOnlineConfigured()).toBe(false);
    expect(isOnlineConfigured({ VITE_SUPABASE_URL: 'javascript:alert(1)', VITE_SUPABASE_ANON_KEY: 'k' })).toBe(false);
    expect(isOnlineConfigured({ VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_ANON_KEY: 'anon' })).toBe(true);
    expect(getSupabaseClient()).toBeNull();

    const service = createOnlineCampaignService(null);
    expect(await service.getSession()).toEqual({ ok: false, offline: true, error: 'Online sync is not configured.' });
    expect(await service.pullCampaignSheets('camp-1')).toEqual({ ok: false, offline: true, error: 'Online sync is not configured.' });
    expect(await service.pushCampaignSheet({ campaignId: 'camp-1', sheetId: 's1', payload: validSheet(), expectedRevision: 1 })).toEqual({ ok: false, offline: true, error: 'Online sync is not configured.' });
    expect(service.subscribeToCampaign('camp-1', {})).toEqual({ ok: false, offline: true, error: 'Online sync is not configured.' });
  });

  it('validates createCampaign inputs and inserts GM membership without upsert', async () => {
    const campaignRow = { id: 'c1', name: 'Chronicle', system_id: 'wod', gm_user_id: 'gm-1', invite_code: 'ABCD1234', created_at: '2026-12-04T12:00:00.000Z' };
    const { client, spies } = createMockSupabase({ userId: 'gm-1', insertData: campaignRow });
    const service = createOnlineCampaignService(client);
    expect((await service.createCampaign({ name: 'Chronicle', systemId: 'wod', displayName: '   ' })).ok).toBe(false);
    expect(spies.client.from).not.toHaveBeenCalled();

    const res = await service.createCampaign({ name: ' Chronicle ', systemId: ' wod ', displayName: ' Storyteller ', inviteCode: 'abcd1234' });
    expect(res).toEqual({ ok: true, data: { id: 'c1', name: 'Chronicle', systemId: 'wod', gmUserId: 'gm-1', inviteCode: 'ABCD1234', createdAt: '2026-12-04T12:00:00.000Z' } });
    expect(spies.memberInsert).toHaveBeenCalledWith({ campaign_id: 'c1', user_id: 'gm-1', role: 'gm', display_name: 'Storyteller' });
    expect(spies.memberUpsert).not.toHaveBeenCalled();
  });

  it('validates remote sheets via validateSheetPayload and drops malformed or __proto__ payloads', async () => {
    const polluted = JSON.parse('{"systemName":"WoD","systemCode":"V5","characterName":"Mallory","cards":[],"rollLogs":[],"__proto__":{"polluted":true}}');
    const { client } = createMockSupabase({
      selectRows: [
        { id: 'row-1', campaign_id: 'c1', owner_user_id: 'u1', sheet_id: 'sheet-good', revision: 2, payload: validSheet(), is_secret: false, updated_at: '2026-12-04T12:00:00.000Z' },
        { id: 'row-2', campaign_id: 'c1', owner_user_id: 'u2', sheet_id: 'sheet-bad', revision: 1, payload: { characterName: 123 }, is_secret: false, updated_at: '2026-12-04T12:00:00.000Z' },
        { id: 'row-3', campaign_id: 'c1', owner_user_id: 'u3', sheet_id: 'sheet-proto', revision: 1, payload: polluted, is_secret: false, updated_at: '2026-12-04T12:00:00.000Z' },
      ],
    });
    const res = await createOnlineCampaignService(client).pullCampaignSheets('c1');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.sheets.map((s) => s.sheetId)).toEqual(['sheet-good']);
    expect(res.rejected.map((r) => r.sheetId)).toEqual(['sheet-bad', 'sheet-proto']);
  });

  it('enforces optimistic revision locking and distinguishes RLS denial or missing sheet', async () => {
    const updatedRow = { id: 'row-1', campaign_id: 'c1', owner_user_id: 'u1', sheet_id: 'sheet-1', revision: 3, payload: validSheet(), is_secret: false, updated_at: '2026-12-04T12:05:00.000Z' };
    const okMock = createMockSupabase({ userId: 'u1', updateData: updatedRow });
    expect((await createOnlineCampaignService(okMock.client).pushCampaignSheet({ campaignId: 'c1', sheetId: 'sheet-1', payload: validSheet(), expectedRevision: 2 })).ok).toBe(true);
    expect(okMock.spies.eqCalls).toContainEqual(['revision', 2]);

    const conflictMock = createMockSupabase({ userId: 'u1', updateData: null, latestRevision: 5 });
    expect(await createOnlineCampaignService(conflictMock.client).pushCampaignSheet({ campaignId: 'c1', sheetId: 'sheet-1', payload: validSheet(), expectedRevision: 2 }))
      .toEqual({ ok: false, conflict: true, latestRevision: 5, error: 'Revision conflict' });

    const deniedMock = createMockSupabase({ userId: 'u1', updateData: null, latestRevision: 2 });
    expect(await createOnlineCampaignService(deniedMock.client).pushCampaignSheet({ campaignId: 'c1', sheetId: 'sheet-1', payload: validSheet(), expectedRevision: 2 }))
      .toEqual({ ok: false, error: 'Permission denied updating sheet.' });

    const missingMock = createMockSupabase({ userId: 'u1', updateData: null });
    expect(await createOnlineCampaignService(missingMock.client).pushCampaignSheet({ campaignId: 'c1', sheetId: 'sheet-1', payload: validSheet(), expectedRevision: 2 }))
      .toEqual({ ok: false, error: 'Sheet not found or access denied.' });
    expect((await createOnlineCampaignService(missingMock.client).pushCampaignSheet({ campaignId: 'c1', sheetId: 'sheet-1', payload: {} as CharacterSheetState, expectedRevision: 1 })).ok).toBe(false);
  });

  it('normalizes invite code in joinCampaignByCode and guards publishCampaignRoll against __proto__', async () => {
    const { client, spies } = createMockSupabase({
      userId: 'u1',
      rpcData: { id: 'c1', name: 'Chronicle', system_id: 'wod', gm_user_id: 'gm-1', invite_code: 'ABCD1234', created_at: '2026-12-04T12:00:00.000Z' },
      insertData: { id: 'r1', campaign_id: 'c1', user_id: 'u1', actor_name: 'Elena', entry: validRoll(), is_gm_secret: false, created_at: '2026-12-04T12:05:00.000Z' },
    });
    const service = createOnlineCampaignService(client);
    expect((await service.joinCampaignByCode(' abcd1234 ', ' Elena ')).ok).toBe(true);
    expect(spies.client.rpc).toHaveBeenCalledWith('join_campaign_by_code', { p_code: 'ABCD1234', p_display_name: 'Elena' });
    expect((await service.publishCampaignRoll({ campaignId: 'c1', actorName: 'Elena', entry: validRoll() })).ok).toBe(true);

    const pollutedRoll = JSON.parse('{"id":"r2","timestamp":"2026-12-04T12:05:00.000Z","label":"X","total":1,"formula":"1d10","breakdown":"1","__proto__":{"x":1}}');
    expect((await service.publishCampaignRoll({ campaignId: 'c1', actorName: 'Elena', entry: pollutedRoll })).ok).toBe(false);
  });

  it('validates Realtime sheet events, handles DELETE via onSheetDelete, routes rolls, and cleans up on unsubscribe()', async () => {
    const { client, spies } = createMockSupabase({ userId: 'u1' });
    const onSheetChange = vi.fn(), onSheetDelete = vi.fn(), onSheetRejected = vi.fn(), onRollInsert = vi.fn();
    const sub = createOnlineCampaignService(client).subscribeToCampaign('c1', { onSheetChange, onSheetDelete, onSheetRejected, onRollInsert });
    expect(sub.ok).toBe(true);
    if (!sub.ok) return;

    const sheetListener = spies.listeners.find((l) => l.table === 'campaign_sheets')!;
    const rollListener = spies.listeners.find((l) => l.table === 'campaign_roll_logs')!;
    sheetListener.cb({ eventType: 'UPDATE', new: { id: 'row-1', campaign_id: 'c1', owner_user_id: 'u1', sheet_id: 's1', revision: 2, payload: validSheet(), is_secret: false, updated_at: '2026-12-04T12:00:00.000Z' } });
    sheetListener.cb({ eventType: 'UPDATE', new: { id: 'row-2', campaign_id: 'c1', owner_user_id: 'u2', sheet_id: 's2', revision: 1, payload: { invalid: true }, is_secret: false, updated_at: '2026-12-04T12:00:00.000Z' } });
    sheetListener.cb({ eventType: 'DELETE', old: { id: 'row-1' } });
    rollListener.cb({ new: { id: 'r1', campaign_id: 'c1', user_id: 'u1', actor_name: 'Elena', entry: validRoll(), is_gm_secret: false, created_at: '2026-12-04T12:05:00.000Z' } });

    expect(onSheetChange).toHaveBeenCalledTimes(1);
    expect(onSheetRejected).toHaveBeenCalledTimes(1);
    expect(onSheetDelete).toHaveBeenCalledWith('row-1', undefined);
    expect(onRollInsert).toHaveBeenCalledTimes(1);
    await sub.data.unsubscribe();
    expect(spies.removeChannel).toHaveBeenCalledWith(spies.channelMock);
  });
});
