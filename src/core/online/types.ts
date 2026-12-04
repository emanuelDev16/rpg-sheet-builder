import type { CharacterSheetState, RollLogEntry } from '../sheetTypes.ts';

export type CampaignRole = 'gm' | 'player';

export interface Campaign {
  id: string;
  name: string;
  systemId: string;
  gmUserId: string;
  inviteCode: string;
  createdAt: string;
}

export interface CampaignMember {
  campaignId: string;
  userId: string;
  role: CampaignRole;
  displayName: string;
  joinedAt: string;
}

export interface CampaignSheetRecord {
  id: string;
  campaignId: string;
  ownerUserId: string;
  sheetId: string;
  revision: number;
  payload: CharacterSheetState;
  isSecret: boolean;
  updatedAt: string;
}

export interface CampaignRollRecord {
  id: string;
  campaignId: string;
  userId: string;
  actorName: string;
  entry: RollLogEntry;
  isGmSecret: boolean;
  createdAt: string;
}

export interface OnlineSession {
  userId: string;
  email: string | null;
}

export type OnlineResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; offline?: boolean };

export interface RejectedSheetPayload {
  sheetId: string;
  errors: string[];
}

export type PullSheetsResult =
  | { ok: true; sheets: CampaignSheetRecord[]; rejected: RejectedSheetPayload[] }
  | { ok: false; error: string; offline?: boolean };

export type PushSheetResult =
  | { ok: true; record: CampaignSheetRecord }
  | { ok: false; conflict: true; latestRevision: number; error: string }
  | { ok: false; conflict?: false; error: string; offline?: boolean };

export interface CampaignRealtimeHandlers {
  onSheetChange?: (eventType: 'INSERT' | 'UPDATE', record: CampaignSheetRecord) => void;
  onSheetDelete?: (rowId: string, sheetId?: string) => void;
  onSheetRejected?: (rejected: RejectedSheetPayload) => void;
  onRollInsert?: (record: CampaignRollRecord) => void;
}

export interface RealtimeSubscriptionHandle {
  unsubscribe: () => Promise<void>;
}
