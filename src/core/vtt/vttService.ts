import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseClient } from '../online/supabaseClient.ts';
import type { OnlineResult, RealtimeSubscriptionHandle } from '../online/types.ts';
import { findDangerousKeyPath, isValidIsoDateTime } from '../sheetValidation.ts';
import { validateFogOfWar, type VttFogOfWarState } from './fogOfWar.ts';
import type {
  VttPingEvent, VttRealtimeHandlers, VttScene, VttSceneRecord, VttSceneSummary, VttToken, VttTokenRecord,
} from './types.ts';
import { createBlankVttScene, sanitizeVttBackgroundUrl, validateVttScene, validateVttToken, VTT_MAX_COORD } from './vttSceneModel.ts';

const OFFLINE = { ok: false, offline: true, error: 'Online VTT sync is not configured.' } as const;
const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v));
const asStr = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const asBool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);
const asNum = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
// private: true => members-only via realtime.messages RLS (migration 0003); public topics would let anyone spy/spoof pings.
const PING_CHANNEL_OPTS = { config: { private: true, broadcast: { self: false, ack: false } } };
const PING_COLOR_RE = /^(?:#[0-9a-f]{3,8}|[a-z]{3,20})$/i;
const pingTopic = (campaignId: string) => `vtt-pings:${campaignId}`;
const isShortStr = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= max;

export function parsePingEvent(raw: unknown): VttPingEvent | null {
  if (!isRecord(raw) || findDangerousKeyPath(raw)) return null;
  const x = asNum(raw.x), y = asNum(raw.y);
  if (!isShortStr(raw.id, 128) || x === null || y === null || Math.abs(x) > VTT_MAX_COORD || Math.abs(y) > VTT_MAX_COORD) return null;
  if (typeof raw.color !== 'string' || !PING_COLOR_RE.test(raw.color) || !isShortStr(raw.actorName, 120) || !isValidIsoDateTime(raw.createdAt)) return null;
  return { id: raw.id, x, y, color: raw.color, actorName: raw.actorName, createdAt: raw.createdAt };
}

function parseSceneRow(row: unknown): { ok: true; record: VttSceneRecord } | { ok: false; id: string; errors: string[] } {
  if (!isRecord(row) || findDangerousKeyPath(row)) return { ok: false, id: 'unknown', errors: ['Invalid or polluted scene row.'] };
  const id = asStr(row.id) ?? 'unknown', campaignId = asStr(row.campaign_id), name = asStr(row.name);
  const isActive = asBool(row.is_active), updatedAt = asStr(row.updated_at);
  if (id === 'unknown' || !campaignId || !name || isActive === null || !updatedAt || !isRecord(row.config)) {
    return { ok: false, id, errors: ['Malformed scene row metadata.'] };
  }
  const c = row.config;
  const candidate: VttScene = {
    id, name,
    gridSize: c.gridSize as number, gridColor: c.gridColor as string, gridVisible: c.gridVisible as boolean,
    unitsPerCell: c.unitsPerCell as number, unitLabel: c.unitLabel as string,
    ...(c.systemId !== undefined ? { systemId: c.systemId as VttScene['systemId'] } : {}),
    ...(c.distanceMetric !== undefined ? { distanceMetric: c.distanceMetric as VttScene['distanceMetric'] } : {}),
    width: c.width as number, height: c.height as number,
    ...(c.backgroundUrl !== undefined ? { backgroundUrl: c.backgroundUrl as string } : {}),
    tokens: [],
    initiative: (c.initiative === undefined ? [] : c.initiative) as VttScene['initiative'],
    activeTurnIndex: (c.activeTurnIndex === undefined ? 0 : c.activeTurnIndex) as number,
    ...(row.fog_of_war !== undefined && row.fog_of_war !== null ? { fogOfWar: row.fog_of_war as VttFogOfWarState } : {}),
  };
  const check = validateVttScene(candidate);
  return check.valid ? { ok: true, record: { id, campaignId, scene: candidate, isActive, updatedAt } } : { ok: false, id, errors: check.errors };
}

function parseTokenRow(row: unknown): { ok: true; record: VttTokenRecord } | { ok: false; id: string; errors: string[] } {
  if (!isRecord(row) || findDangerousKeyPath(row)) return { ok: false, id: 'unknown', errors: ['Invalid or polluted token row.'] };
  const id = asStr(row.id) ?? 'unknown', sceneId = asStr(row.scene_id), campaignId = asStr(row.campaign_id);
  const ownerUserId = row.owner_user_id === null || row.owner_user_id === undefined ? null : asStr(row.owner_user_id);
  const name = asStr(row.name), x = asNum(row.x), y = asNum(row.y), isHidden = asBool(row.is_hidden), updatedAt = asStr(row.updated_at);
  if (id === 'unknown' || !sceneId || !campaignId || name === null || x === null || y === null || isHidden === null || !updatedAt || !isRecord(row.payload)) {
    return { ok: false, id, errors: ['Malformed token row metadata.'] };
  }
  if (row.owner_user_id !== null && row.owner_user_id !== undefined && ownerUserId === null) {
    return { ok: false, id, errors: ['Invalid token owner_user_id.'] };
  }
  const p = row.payload;
  const candidate: VttToken = {
    id, name, x, y, sizeCells: p.sizeCells as number, color: p.color as string, label: p.label as string, isHidden,
    ...(p.sheetId !== undefined ? { sheetId: p.sheetId as string } : {}),
    ...(ownerUserId ? { ownerUserId } : {}),
    ...(p.hpCurrent !== undefined ? { hpCurrent: p.hpCurrent as number } : {}),
    ...(p.hpMax !== undefined ? { hpMax: p.hpMax as number } : {}),
    ...(p.ac !== undefined ? { ac: p.ac as number } : {}),
    ...(p.sp !== undefined ? { sp: p.sp as number } : {}),
    ...(p.conditions !== undefined ? { conditions: p.conditions as VttToken['conditions'] } : {}),
  };
  const check = validateVttToken(candidate);
  return check.valid ? { ok: true, record: { id, campaignId, sceneId, ownerUserId, token: candidate, updatedAt } } : { ok: false, id, errors: check.errors };
}

const sceneToDbConfig = (s: VttScene): Record<string, unknown> => {
  const bg = sanitizeVttBackgroundUrl(s.backgroundUrl);
  return {
    gridSize: s.gridSize, gridColor: s.gridColor, gridVisible: s.gridVisible, unitsPerCell: s.unitsPerCell, unitLabel: s.unitLabel,
    ...(s.systemId !== undefined ? { systemId: s.systemId } : {}),
    ...(s.distanceMetric !== undefined ? { distanceMetric: s.distanceMetric } : {}),
    width: s.width, height: s.height, ...(bg ? { backgroundUrl: bg } : {}),
    initiative: s.initiative, activeTurnIndex: s.activeTurnIndex,
  };
};

const tokenToDbPayload = (t: VttToken): Record<string, unknown> => ({
  sizeCells: t.sizeCells, color: t.color, label: t.label,
  ...(t.sheetId !== undefined ? { sheetId: t.sheetId } : {}),
  ...(t.hpCurrent !== undefined ? { hpCurrent: t.hpCurrent } : {}),
  ...(t.hpMax !== undefined ? { hpMax: t.hpMax } : {}),
  ...(t.ac !== undefined ? { ac: t.ac } : {}),
  ...(t.sp !== undefined ? { sp: t.sp } : {}),
  ...(t.conditions !== undefined ? { conditions: t.conditions } : {}),
});

function parseSceneSummaryRow(row: unknown): VttSceneSummary | null {
  if (!isRecord(row) || findDangerousKeyPath(row)) return null;
  const id = asStr(row.id), campaignId = asStr(row.campaign_id), name = asStr(row.name);
  const isActive = asBool(row.is_active), updatedAt = asStr(row.updated_at);
  if (!isShortStr(id, 128) || !isShortStr(campaignId, 128) || !isShortStr(name, 120) || isActive === null || !isShortStr(updatedAt, 64)) return null;
  return { id, campaignId, name, isActive, updatedAt };
}

function toSingleResult<T>(parsed: { ok: true; record: T } | { ok: false; errors: string[] }, fallback: string): OnlineResult<T> {
  return parsed.ok ? { ok: true, data: parsed.record } : { ok: false, error: parsed.errors[0] ?? fallback };
}

export function createVttService(injectedClient?: SupabaseClient | null) {
  const client = injectedClient !== undefined ? injectedClient : getSupabaseClient();
  return {
    async listScenes(campaignId: string): Promise<OnlineResult<VttSceneRecord[]>> {
      if (!client) return OFFLINE;
      const { data, error } = await client.from('vtt_scenes').select('*').eq('campaign_id', campaignId).order('updated_at', { ascending: false });
      if (error) return { ok: false, error: error.message };
      const out: VttSceneRecord[] = [];
      for (const row of Array.isArray(data) ? data : []) {
        const parsed = parseSceneRow(row);
        if (parsed.ok) out.push(parsed.record);
      }
      return { ok: true, data: out };
    },
    async listCampaignScenes(campaignId: string): Promise<OnlineResult<VttSceneSummary[]>> {
      if (!client) return OFFLINE;
      if (!isShortStr(campaignId, 128)) return { ok: false, error: 'Invalid campaign id.' };
      const { data, error } = await client
        .from('vtt_scenes')
        .select('id, campaign_id, name, is_active, updated_at')
        .eq('campaign_id', campaignId)
        .order('updated_at', { ascending: false });
      if (error) return { ok: false, error: error.message };
      const out: VttSceneSummary[] = [];
      for (const row of Array.isArray(data) ? data : []) {
        const parsed = parseSceneSummaryRow(row);
        if (parsed) out.push(parsed);
      }
      return { ok: true, data: out };
    },
    async createCampaignScene(campaignId: string, sceneOrName: VttScene | string, isActive = false): Promise<OnlineResult<VttSceneRecord>> {
      if (!client) return OFFLINE;
      if (!isShortStr(campaignId, 128)) return { ok: false, error: 'Invalid campaign id.' };
      if (typeof sceneOrName === 'string' && !isShortStr(sceneOrName, 120)) return { ok: false, error: 'Invalid scene name.' };
      const scene = typeof sceneOrName === 'string' ? createBlankVttScene(sceneOrName) : sceneOrName;
      const check = validateVttScene(scene);
      if (!check.valid) return { ok: false, error: `Invalid VTT scene: ${check.errors[0] ?? 'validation failed'}` };
      const { data, error } = await client.from('vtt_scenes').insert({
        id: scene.id, campaign_id: campaignId, name: scene.name.trim(), config: sceneToDbConfig(scene),
        ...(scene.fogOfWar ? { fog_of_war: scene.fogOfWar } : {}),
        is_active: false, updated_at: new Date().toISOString(),
      }).select().single();
      if (error) return { ok: false, error: error.message };
      const parsed = parseSceneRow(data);
      if (!parsed.ok) return { ok: false, error: parsed.errors[0] ?? 'Invalid scene response.' };
      if (isActive) {
        const rpcRes = await client.rpc('activate_vtt_scene', { p_campaign_id: campaignId, p_scene_id: parsed.record.id });
        if (rpcRes.error) return { ok: false, error: rpcRes.error.message };
        return { ok: true, data: { ...parsed.record, isActive: true } };
      }
      return { ok: true, data: parsed.record };
    },
    async renameCampaignScene(campaignId: string, sceneId: string, name: string): Promise<OnlineResult<VttSceneRecord>> {
      if (!client) return OFFLINE;
      if (!isShortStr(campaignId, 128) || !isShortStr(sceneId, 128) || !isShortStr(name, 120)) {
        return { ok: false, error: 'Invalid scene rename input.' };
      }
      const { data, error } = await client
        .from('vtt_scenes')
        .update({ name: name.trim(), updated_at: new Date().toISOString() })
        .eq('id', sceneId)
        .eq('campaign_id', campaignId)
        .select()
        .single();
      return error ? { ok: false, error: error.message } : toSingleResult(parseSceneRow(data), 'Invalid scene response.');
    },
    async deleteCampaignScene(campaignId: string, sceneId: string): Promise<OnlineResult<null>> {
      if (!client) return OFFLINE;
      if (!isShortStr(campaignId, 128) || !isShortStr(sceneId, 128)) return { ok: false, error: 'Invalid scene delete input.' };
      const { error } = await client.from('vtt_scenes').delete().eq('id', sceneId).eq('campaign_id', campaignId);
      return error ? { ok: false, error: error.message } : { ok: true, data: null };
    },
    async activateCampaignScene(campaignId: string, sceneId: string): Promise<OnlineResult<null>> {
      if (!client) return OFFLINE;
      if (!isShortStr(campaignId, 128) || !isShortStr(sceneId, 128)) return { ok: false, error: 'Invalid scene activation input.' };
      const { error } = await client.rpc('activate_vtt_scene', { p_campaign_id: campaignId, p_scene_id: sceneId });
      return error ? { ok: false, error: error.message } : { ok: true, data: null };
    },
    async upsertScene(campaignId: string, scene: VttScene, isActive = false): Promise<OnlineResult<VttSceneRecord>> {
      if (!client) return OFFLINE;
      const check = validateVttScene(scene);
      if (!check.valid) return { ok: false, error: `Invalid VTT scene: ${check.errors[0] ?? 'validation failed'}` };
      const { data, error } = await client.from('vtt_scenes').upsert({
        id: scene.id, campaign_id: campaignId, name: scene.name.trim(), config: sceneToDbConfig(scene),
        ...(scene.fogOfWar ? { fog_of_war: scene.fogOfWar } : {}),
        is_active: isActive, updated_at: new Date().toISOString(),
      }).select().single();
      return error ? { ok: false, error: error.message } : toSingleResult(parseSceneRow(data), 'Invalid scene response.');
    },
    async updateSceneFogOfWar(sceneId: string, fogOfWar: VttFogOfWarState): Promise<OnlineResult<VttSceneRecord>> {
      if (!client) return OFFLINE;
      const check = validateFogOfWar(fogOfWar);
      if (!check.valid) return { ok: false, error: `Invalid fog of war: ${check.errors[0] ?? 'validation failed'}` };
      const { data, error } = await client.from('vtt_scenes').update({ fog_of_war: fogOfWar, updated_at: new Date().toISOString() }).eq('id', sceneId).select().single();
      return error ? { ok: false, error: error.message } : toSingleResult(parseSceneRow(data), 'Invalid scene response.');
    },
    async sendMapPing(campaignId: string, ping: VttPingEvent): Promise<OnlineResult<VttPingEvent>> {
      if (!client) return OFFLINE;
      const clean = parsePingEvent(ping);
      if (!clean) return { ok: false, error: 'Invalid map ping.' };
      const channel = client.channel(pingTopic(campaignId), PING_CHANNEL_OPTS);
      try {
        // Unsubscribed senders use explicit REST delivery instead of send()'s deprecated implicit fallback.
        if (channel.state === 'joined') {
          const status = await channel.send({ type: 'broadcast', event: 'ping', payload: clean });
          return status === 'ok' ? { ok: true, data: clean } : { ok: false, error: `Map ping failed: ${status}` };
        }
        await channel.httpSend('ping', clean);
        return { ok: true, data: clean };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : 'Map ping failed.' };
      }
    },
    subscribeMapPings(campaignId: string, onPing: (ping: VttPingEvent) => void): OnlineResult<RealtimeSubscriptionHandle> {
      if (!client) return OFFLINE;
      const channel = client.channel(pingTopic(campaignId), PING_CHANNEL_OPTS)
        .on('broadcast', { event: 'ping' }, (msg: { payload?: unknown }) => { const ping = parsePingEvent(msg.payload); if (ping) onPing(ping); })
        .subscribe();
      return { ok: true, data: { unsubscribe: async () => { await client.removeChannel(channel); } } };
    },
    async deleteScene(sceneId: string): Promise<OnlineResult<null>> {
      if (!client) return OFFLINE;
      const { error } = await client.from('vtt_scenes').delete().eq('id', sceneId);
      return error ? { ok: false, error: error.message } : { ok: true, data: null };
    },
    async listTokens(sceneId: string): Promise<OnlineResult<VttTokenRecord[]>> {
      if (!client) return OFFLINE;
      const { data, error } = await client.from('vtt_tokens').select('*').eq('scene_id', sceneId).order('updated_at', { ascending: false });
      if (error) return { ok: false, error: error.message };
      const out: VttTokenRecord[] = [];
      for (const row of Array.isArray(data) ? data : []) {
        const parsed = parseTokenRow(row);
        if (parsed.ok) out.push(parsed.record);
      }
      return { ok: true, data: out };
    },
    async upsertToken(campaignId: string, sceneId: string, token: VttToken): Promise<OnlineResult<VttTokenRecord>> {
      if (!client) return OFFLINE;
      const check = validateVttToken(token);
      if (!check.valid) return { ok: false, error: `Invalid VTT token: ${check.errors[0] ?? 'validation failed'}` };
      const { data, error } = await client.from('vtt_tokens').upsert({
        id: token.id, scene_id: sceneId, campaign_id: campaignId, owner_user_id: token.ownerUserId ?? null,
        name: token.name.trim(), x: token.x, y: token.y, payload: tokenToDbPayload(token),
        is_hidden: token.isHidden, updated_at: new Date().toISOString(),
      }).select().single();
      return error ? { ok: false, error: error.message } : toSingleResult(parseTokenRow(data), 'Invalid token response.');
    },
    async updateTokenPosition(tokenId: string, x: number, y: number): Promise<OnlineResult<VttTokenRecord>> {
      if (!client) return OFFLINE;
      if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > VTT_MAX_COORD || Math.abs(y) > VTT_MAX_COORD) {
        return { ok: false, error: 'Token coordinates out of range.' };
      }
      const { data, error } = await client.from('vtt_tokens').update({ x, y, updated_at: new Date().toISOString() }).eq('id', tokenId).select().single();
      return error ? { ok: false, error: error.message } : toSingleResult(parseTokenRow(data), 'Invalid token response.');
    },
    async deleteToken(tokenId: string): Promise<OnlineResult<null>> {
      if (!client) return OFFLINE;
      const { error } = await client.from('vtt_tokens').delete().eq('id', tokenId);
      return error ? { ok: false, error: error.message } : { ok: true, data: null };
    },
    subscribeToCampaignVtt(campaignId: string, handlers: VttRealtimeHandlers): OnlineResult<RealtimeSubscriptionHandle> {
      if (!client) return OFFLINE;
      const route = <T>(
        msg: { eventType?: string; new?: unknown; old?: unknown },
        kind: 'scene' | 'token',
        parse: (r: unknown) => { ok: true; record: T } | { ok: false; id: string; errors: string[] },
        onChange?: (ev: 'INSERT' | 'UPDATE', rec: T) => void,
        onDelete?: (id: string) => void,
      ) => {
        if (msg.eventType === 'DELETE') {
          const id = isRecord(msg.old) ? asStr(msg.old.id) : null;
          if (id) onDelete?.(id);
          return;
        }
        if (msg.eventType !== 'INSERT' && msg.eventType !== 'UPDATE') return;
        const parsed = parse(msg.new);
        if (parsed.ok) onChange?.(msg.eventType as 'INSERT' | 'UPDATE', parsed.record);
        else handlers.onRejected?.(kind, parsed.id, parsed.errors);
      };
      const channel = client.channel(`vtt:${campaignId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'vtt_scenes', filter: `campaign_id=eq.${campaignId}` },
          (msg) => route(msg, 'scene', parseSceneRow, handlers.onSceneChange, handlers.onSceneDelete))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'vtt_tokens', filter: `campaign_id=eq.${campaignId}` },
          (msg) => route(msg, 'token', parseTokenRow, handlers.onTokenChange, handlers.onTokenDelete))
        .subscribe();
      return { ok: true, data: { unsubscribe: async () => { await client.removeChannel(channel); } } };
    },
  };
}
