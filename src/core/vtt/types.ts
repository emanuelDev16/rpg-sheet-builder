import type { VttFogOfWarState } from './fogOfWar.ts';
import type { VttTokenConditionId } from './tokenConditions.ts';
import type { VttDistanceMetric, VttSceneSystemId } from './vttSystemRules.ts';

export type { VttTokenConditionId } from './tokenConditions.ts';
export type { VttDistanceMetric, VttSceneSystemId, VttSystemScope, VttUnitLabel } from './vttSystemRules.ts';

export interface VttPoint {
  x: number;
  y: number;
}

export interface VttCamera {
  x: number;
  y: number;
  zoom: number;
}

export interface VttGridConfig {
  gridSize: number;
  gridColor: string;
  gridVisible: boolean;
  unitsPerCell: number;
  unitLabel: string;
  systemId?: VttSceneSystemId;
  distanceMetric?: VttDistanceMetric;
}

export interface VttToken {
  id: string;
  name: string;
  x: number;
  y: number;
  sizeCells: number;
  color: string;
  label: string;
  sheetId?: string;
  ownerUserId?: string;
  hpCurrent?: number;
  hpMax?: number;
  ac?: number;
  sp?: number;
  isHidden: boolean;
  conditions?: VttTokenConditionId[];
}

export interface VttInitiativeEntry {
  id: string;
  tokenId?: string;
  name: string;
  initiative: number;
  isHidden?: boolean;
}

export interface VttScene extends VttGridConfig {
  id: string;
  name: string;
  backgroundUrl?: string;
  width: number;
  height: number;
  tokens: VttToken[];
  initiative: VttInitiativeEntry[];
  activeTurnIndex: number;
  fogOfWar?: VttFogOfWarState;
}

/** Ephemeral map ping sent over Realtime Broadcast (never persisted). */
export interface VttPingEvent {
  id: string;
  x: number;
  y: number;
  color: string;
  actorName: string;
  createdAt: string;
}

export interface VttDistanceMeasurement {
  worldDistance: number;
  cells: number;
  units: number;
  chebyshevCells: number;
}

export type VttRulerSnapMode = 'free' | 'center' | 'corner';

export interface VttPolylineMeasurement {
  totalCells: number;
  totalUnits: number;
  segments: Array<{ cells: number; units: number }>;
}

export interface VttSceneSummary {
  id: string;
  campaignId: string;
  name: string;
  isActive: boolean;
  updatedAt: string;
}

export interface VttLocalWorkspace {
  activeSceneId: string;
  scenes: VttScene[];
}

export interface VttValidationResult {
  valid: boolean;
  errors: string[];
}

export interface VttSceneRecord {
  id: string;
  campaignId: string;
  scene: VttScene;
  isActive: boolean;
  updatedAt: string;
}

export interface VttTokenRecord {
  id: string;
  campaignId: string;
  sceneId: string;
  ownerUserId: string | null;
  token: VttToken;
  updatedAt: string;
}

export interface VttRealtimeHandlers {
  onSceneChange?: (eventType: 'INSERT' | 'UPDATE', record: VttSceneRecord) => void;
  onSceneDelete?: (sceneId: string) => void;
  onTokenChange?: (eventType: 'INSERT' | 'UPDATE', record: VttTokenRecord) => void;
  onTokenDelete?: (tokenId: string) => void;
  onRejected?: (kind: 'scene' | 'token', id: string, errors: string[]) => void;
}
