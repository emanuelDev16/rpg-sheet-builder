import type { SupabaseClient } from '@supabase/supabase-js';
import type { CharacterSheetState, RelationshipMapData, RollLogEntry } from '../sheetTypes.ts';
import { findDangerousKeyPath, validateSheetPayload } from '../sheetValidation.ts';
import { getSupabaseClient } from './supabaseClient.ts';
import type {
  Campaign, CampaignRealtimeHandlers, CampaignRollRecord, CampaignSheetRecord,
  OnlineResult, OnlineSession, PullSheetsResult, PushSheetResult,
  RealtimeSubscriptionHandle, RejectedSheetPayload,
} from './types.ts';

const OFFLINE = { ok: false, offline: true, error: 'Online sync is not configured.' } as const;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v));
const asStr = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const asInt = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) ? v : null);
const asBool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);

function generateInviteCode(len = 8): string {
  const bytes = new Uint8Array(len);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

function mapCampaign(row: unknown): Campaign | null {
  if (!isRecord(row)) return null;
  const id = asStr(row.id), name = asStr(row.name), systemId = asStr(row.system_id);
  const gmUserId = asStr(row.gm_user_id), inviteCode = asStr(row.invite_code), createdAt = asStr(row.created_at);
  return id && name && systemId && gmUserId && inviteCode && createdAt ? { id, name, systemId, gmUserId, inviteCode, createdAt } : null;
}

function parseSheetRow(row: unknown): { ok: true; record: CampaignSheetRecord } | { ok: false; rejected: RejectedSheetPayload } {
  if (!isRecord(row)) return { ok: false, rejected: { sheetId: 'unknown', errors: ['Invalid sheet row'] } };
  const sheetId = asStr(row.sheet_id) ?? 'unknown';
  const id = asStr(row.id), campaignId = asStr(row.campaign_id), ownerUserId = asStr(row.owner_user_id);
  const revision = asInt(row.revision), isSecret = asBool(row.is_secret), updatedAt = asStr(row.updated_at);
  if (!id || !campaignId || !ownerUserId || sheetId === 'unknown' || revision === null || revision < 1 || isSecret === null || !updatedAt) {
    return { ok: false, rejected: { sheetId, errors: ['Malformed sheet record metadata'] } };
  }
  const check = validateSheetPayload(row.payload);
  if (!check.valid) return { ok: false, rejected: { sheetId, errors: check.errors } };
  return { ok: true, record: { id, campaignId, ownerUserId, sheetId, revision, payload: row.payload as CharacterSheetState, isSecret, updatedAt } };
}

function toPushResult(data: unknown): PushSheetResult {
  const parsed = parseSheetRow(data);
  return parsed.ok ? { ok: true, record: parsed.record } : { ok: false, error: parsed.rejected.errors.join('; ') };
}

function parseRollRow(row: unknown): CampaignRollRecord | null {
  if (!isRecord(row) || findDangerousKeyPath(row.entry)) return null;
  const id = asStr(row.id), campaignId = asStr(row.campaign_id), userId = asStr(row.user_id);
  const actorName = asStr(row.actor_name), isGmSecret = asBool(row.is_gm_secret), createdAt = asStr(row.created_at);
  if (!id || !campaignId || !userId || !actorName || isGmSecret === null || !createdAt || !isRecord(row.entry)) return null;
  const e = row.entry;
  if (!asStr(e.id) || !asStr(e.timestamp) || !asStr(e.label) || !asStr(e.formula) || typeof e.breakdown !== 'string' || typeof e.total !== 'number' || !Number.isFinite(e.total)) {
    return null;
  }
  return { id, campaignId, userId, actorName, entry: e as unknown as RollLogEntry, isGmSecret, createdAt };
}
async function fetchLatestRevision(client: SupabaseClient, campaignId: string, sheetId: string): Promise<number | null> {
  const { data } = await client.from('campaign_sheets').select('revision').eq('campaign_id', campaignId).eq('sheet_id', sheetId).maybeSingle();
  return isRecord(data) && typeof data.revision === 'number' ? data.revision : null;
}

export interface CampaignRelationshipMapRecord {
  campaignId: string;
  payload: RelationshipMapData;
  revision: number;
  updatedBy: string | null;
  updatedAt: string;
}
export type PushRelationshipMapResult =
  | { ok: true; record: CampaignRelationshipMapRecord }
  | { ok: false; conflict?: boolean; latestRevision?: number; error: string; offline?: boolean };

/** Reuses the sheet-level relationshipMap validator (40 nodes, 80 edges, finite coords, length caps). */
export function validateRelationshipMapPayload(raw: unknown): string[] {
  if (!isRecord(raw)) return ['$.relationshipMap: esperado objeto.'];
  const danger = findDangerousKeyPath(raw);
  if (danger) return [`${danger}: chave proibida.`];
  return validateSheetPayload({ relationshipMap: raw }).errors.filter((e) => e.startsWith('$.relationshipMap'));
}

function parseRelationshipMapRow(row: unknown): { ok: true; record: CampaignRelationshipMapRecord } | { ok: false; errors: string[] } {
  if (!isRecord(row)) return { ok: false, errors: ['Invalid relationship map row.'] };
  const campaignId = asStr(row.campaign_id), revision = asInt(row.revision), updatedAt = asStr(row.updated_at);
  const rawBy = row.updated_by ?? null, updatedBy = rawBy === null ? null : asStr(rawBy);
  if (!campaignId || revision === null || revision < 1 || !updatedAt || (rawBy !== null && updatedBy === null)) {
    return { ok: false, errors: ['Malformed relationship map metadata.'] };
  }
  const errors = validateRelationshipMapPayload(row.payload);
  return errors.length ? { ok: false, errors } : { ok: true, record: { campaignId, payload: row.payload as RelationshipMapData, revision, updatedBy, updatedAt } };
}

const toMapPushResult = (data: unknown): PushRelationshipMapResult => {
  const parsed = parseRelationshipMapRow(data);
  return parsed.ok ? { ok: true, record: parsed.record } : { ok: false, error: parsed.errors.join('; ') };
};

async function fetchLatestMapRevision(client: SupabaseClient, campaignId: string): Promise<number | null> {
  const { data } = await client.from('campaign_relationship_maps').select('revision').eq('campaign_id', campaignId).maybeSingle();
  return isRecord(data) && typeof data.revision === 'number' ? data.revision : null;
}
export function createOnlineCampaignService(injectedClient?: SupabaseClient | null) {
  const client = injectedClient !== undefined ? injectedClient : getSupabaseClient();
  async function requireUserId(): Promise<OnlineResult<string>> {
    if (!client) return OFFLINE;
    const { data, error } = await client.auth.getUser();
    if (error) return { ok: false, error: error.message };
    const uid = data.user?.id;
    return typeof uid === 'string' && uid ? { ok: true, data: uid } : { ok: false, error: 'Authentication required.' };
  }
  return {
    async getSession(): Promise<OnlineResult<OnlineSession | null>> {
      if (!client) return OFFLINE;
      const { data, error } = await client.auth.getSession();
      if (error) return { ok: false, error: error.message };
      const u = data.session?.user;
      return { ok: true, data: u?.id ? { userId: u.id, email: typeof u.email === 'string' ? u.email : null } : null };
    },
    async signInWithOtp(email: string, emailRedirectTo?: string): Promise<OnlineResult<null>> {
      if (!client) return OFFLINE;
      const { error } = await client.auth.signInWithOtp({ email: email.trim(), options: emailRedirectTo ? { emailRedirectTo } : undefined });
      return error ? { ok: false, error: error.message } : { ok: true, data: null };
    },
    async signOut(): Promise<OnlineResult<null>> {
      if (!client) return OFFLINE;
      const { error } = await client.auth.signOut();
      return error ? { ok: false, error: error.message } : { ok: true, data: null };
    },
    async listMyCampaigns(): Promise<OnlineResult<Campaign[]>> {
      if (!client) return OFFLINE;
      const { data, error } = await client.from('campaigns').select('*').order('created_at', { ascending: false });
      return error ? { ok: false, error: error.message } : { ok: true, data: Array.isArray(data) ? data.map(mapCampaign).filter((c): c is Campaign => c !== null) : [] };
    },
    async createCampaign(input: { name: string; systemId: string; displayName: string; inviteCode?: string }): Promise<OnlineResult<Campaign>> {
      if (!client) return OFFLINE;
      const name = input.name.trim(), systemId = input.systemId.trim(), displayName = input.displayName.trim();
      if (!name || !systemId || !displayName) return { ok: false, error: 'Campaign name, systemId, and displayName are required.' };
      const auth = await requireUserId();
      if (!auth.ok) return auth;
      const inviteCode = (input.inviteCode ?? generateInviteCode()).trim().toUpperCase();
      const { data, error } = await client.from('campaigns').insert({ name, system_id: systemId, gm_user_id: auth.data, invite_code: inviteCode }).select().single();
      if (error) return { ok: false, error: error.message };
      const campaign = mapCampaign(data);
      if (!campaign) return { ok: false, error: 'Invalid campaign response from server.' };
      const mRes = await client.from('campaign_members').insert({ campaign_id: campaign.id, user_id: auth.data, role: 'gm', display_name: displayName });
      return mRes.error ? { ok: false, error: mRes.error.message } : { ok: true, data: campaign };
    },
    async joinCampaignByCode(code: string, displayName: string): Promise<OnlineResult<Campaign>> {
      if (!client) return OFFLINE;
      const { data, error } = await client.rpc('join_campaign_by_code', { p_code: code.trim().toUpperCase(), p_display_name: displayName.trim() });
      if (error) return { ok: false, error: error.message };
      const campaign = mapCampaign(Array.isArray(data) ? data[0] : data);
      return campaign ? { ok: true, data: campaign } : { ok: false, error: 'Invalid campaign response from server.' };
    },
    async deleteCampaign(campaignId: string): Promise<OnlineResult<null>> {
      if (!client) return OFFLINE;
      const { error } = await client.from('campaigns').delete().eq('id', campaignId);
      return error ? { ok: false, error: error.message } : { ok: true, data: null };
    },
    async pullCampaignSheets(campaignId: string): Promise<PullSheetsResult> {
      if (!client) return OFFLINE;
      const { data, error } = await client.from('campaign_sheets').select('*').eq('campaign_id', campaignId).order('updated_at', { ascending: false });
      if (error) return { ok: false, error: error.message };
      const sheets: CampaignSheetRecord[] = [], rejected: RejectedSheetPayload[] = [];
      for (const row of Array.isArray(data) ? data : []) {
        const parsed = parseSheetRow(row);
        if (parsed.ok) sheets.push(parsed.record);
        else rejected.push(parsed.rejected);
      }
      return { ok: true, sheets, rejected };
    },
    async pushCampaignSheet(input: { campaignId: string; sheetId: string; payload: CharacterSheetState; expectedRevision?: number; isSecret?: boolean }): Promise<PushSheetResult> {
      if (!client) return OFFLINE;
      const check = validateSheetPayload(input.payload);
      if (!check.valid) return { ok: false, error: `Invalid sheet payload: ${check.errors[0] ?? 'validation failed'}` };
      if (input.expectedRevision !== undefined && (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 1)) return { ok: false, error: 'Invalid expectedRevision.' };
      const auth = await requireUserId();
      if (!auth.ok) return auth;
      const isSecret = input.isSecret ?? false;
      if (input.expectedRevision === undefined) {
        const { data, error } = await client.from('campaign_sheets').insert({
          campaign_id: input.campaignId, owner_user_id: auth.data, sheet_id: input.sheetId, revision: 1, payload: input.payload, is_secret: isSecret,
        }).select().single();
        if (error) {
          if (error.code === '23505') return { ok: false, conflict: true, latestRevision: (await fetchLatestRevision(client, input.campaignId, input.sheetId)) ?? 0, error: 'Revision conflict' };
          return { ok: false, error: error.message };
        }
        return toPushResult(data);
      }
      const { data, error } = await client.from('campaign_sheets')
        .update({ payload: input.payload, revision: input.expectedRevision + 1, is_secret: isSecret, updated_at: new Date().toISOString() })
        .eq('campaign_id', input.campaignId).eq('sheet_id', input.sheetId).eq('revision', input.expectedRevision).select().maybeSingle();
      if (error) return { ok: false, error: error.message };
      if (!data) {
        const latest = await fetchLatestRevision(client, input.campaignId, input.sheetId);
        if (latest === null) return { ok: false, error: 'Sheet not found or access denied.' };
        if (latest === input.expectedRevision) return { ok: false, error: 'Permission denied updating sheet.' };
        return { ok: false, conflict: true, latestRevision: latest, error: 'Revision conflict' };
      }
      return toPushResult(data);
    },
    async publishCampaignRoll(input: { campaignId: string; actorName: string; entry: RollLogEntry; isGmSecret?: boolean }): Promise<OnlineResult<CampaignRollRecord>> {
      if (!client) return OFFLINE;
      const dangerous = findDangerousKeyPath(input.entry);
      if (dangerous) return { ok: false, error: `Invalid roll entry: ${dangerous}` };
      const auth = await requireUserId();
      if (!auth.ok) return auth;
      const { data, error } = await client.from('campaign_roll_logs').insert({
        campaign_id: input.campaignId, user_id: auth.data, actor_name: input.actorName.trim(), entry: input.entry, is_gm_secret: input.isGmSecret ?? false,
      }).select().single();
      if (error) return { ok: false, error: error.message };
      const record = parseRollRow(data);
      return record ? { ok: true, data: record } : { ok: false, error: 'Invalid roll log response from server.' };
    },
    subscribeToCampaign(campaignId: string, handlers: CampaignRealtimeHandlers): OnlineResult<RealtimeSubscriptionHandle> {
      if (!client) return OFFLINE;
      const channel = client.channel(`campaign:${campaignId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'campaign_sheets', filter: `campaign_id=eq.${campaignId}` }, (msg) => {
          if (msg.eventType === 'DELETE') {
            const old = isRecord(msg.old) ? msg.old : null, rowId = old ? asStr(old.id) : null;
            if (rowId) handlers.onSheetDelete?.(rowId, (old ? asStr(old.sheet_id) : null) ?? undefined);
            return;
          }
          const parsed = parseSheetRow(msg.new);
          if (parsed.ok) handlers.onSheetChange?.(msg.eventType as 'INSERT' | 'UPDATE', parsed.record);
          else handlers.onSheetRejected?.(parsed.rejected);
        })
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'campaign_roll_logs', filter: `campaign_id=eq.${campaignId}` }, (msg) => {
          const record = parseRollRow(msg.new);
          if (record) handlers.onRollInsert?.(record);
        })
        .subscribe();
      return { ok: true, data: { unsubscribe: async () => { await client.removeChannel(channel); } } };
    },
    async pullCampaignRelationshipMap(campaignId: string): Promise<OnlineResult<CampaignRelationshipMapRecord | null>> {
      if (!client) return OFFLINE;
      const { data, error } = await client.from('campaign_relationship_maps').select('*').eq('campaign_id', campaignId).maybeSingle();
      if (error) return { ok: false, error: error.message };
      if (!data) return { ok: true, data: null };
      const parsed = parseRelationshipMapRow(data);
      return parsed.ok ? { ok: true, data: parsed.record } : { ok: false, error: `Rejected remote relationship map: ${parsed.errors[0]}` };
    },
    async pushCampaignRelationshipMap(input: { campaignId: string; payload: RelationshipMapData; expectedRevision?: number }): Promise<PushRelationshipMapResult> {
      if (!client) return OFFLINE;
      const errors = validateRelationshipMapPayload(input.payload);
      if (errors.length) return { ok: false, error: `Invalid relationship map: ${errors[0]}` };
      if (input.expectedRevision !== undefined && (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 1)) return { ok: false, error: 'Invalid expectedRevision.' };
      const auth = await requireUserId();
      if (!auth.ok) return auth;
      if (input.expectedRevision === undefined) {
        const { data, error } = await client.from('campaign_relationship_maps')
          .insert({ campaign_id: input.campaignId, payload: input.payload, revision: 1, updated_by: auth.data }).select().single();
        if (!error) return toMapPushResult(data);
        if (error.code === '23505') return { ok: false, conflict: true, latestRevision: (await fetchLatestMapRevision(client, input.campaignId)) ?? 0, error: 'Revision conflict' };
        return { ok: false, error: error.message };
      }
      const { data, error } = await client.from('campaign_relationship_maps')
        .update({ payload: input.payload, revision: input.expectedRevision + 1, updated_by: auth.data, updated_at: new Date().toISOString() })
        .eq('campaign_id', input.campaignId).eq('revision', input.expectedRevision).select().maybeSingle();
      if (error) return { ok: false, error: error.message };
      if (data) return toMapPushResult(data);
      const latest = await fetchLatestMapRevision(client, input.campaignId);
      if (latest === null) return { ok: false, error: 'Relationship map not found or access denied.' };
      return latest === input.expectedRevision ? { ok: false, error: 'Permission denied updating relationship map.' } : { ok: false, conflict: true, latestRevision: latest, error: 'Revision conflict' };
    },
    subscribeToCampaignRelationshipMap(
      campaignId: string,
      onChange: (record: CampaignRelationshipMapRecord | null) => void,
      onRejected?: (errors: string[]) => void,
    ): OnlineResult<RealtimeSubscriptionHandle> {
      if (!client) return OFFLINE;
      const channel = client.channel(`campaign-map:${campaignId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'campaign_relationship_maps', filter: `campaign_id=eq.${campaignId}` }, (msg) => {
          if (msg.eventType === 'DELETE') { onChange(null); return; }
          const parsed = parseRelationshipMapRow(msg.new);
          if (parsed.ok) onChange(parsed.record);
          else onRejected?.(parsed.errors);
        })
        .subscribe();
      return { ok: true, data: { unsubscribe: async () => { await client.removeChannel(channel); } } };
    },
  };
}
