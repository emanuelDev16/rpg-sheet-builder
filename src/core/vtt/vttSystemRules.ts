export type VttSystemScope = 'wod' | 'dnd5e' | 'cyberpunk' | 'all';
export type VttSceneSystemId = 'wod-v20' | 'wod-v5' | 'dnd5e' | 'cyberpunk' | 'generic';
export type VttDistanceMetric = 'euclidean' | 'chebyshev' | 'alternating-5-10-5';
export type VttUnitLabel = 'm' | 'ft' | 'sq';
export type VttInitiativeMode = 'numeric' | 'narrative';
export type CyberpunkRangeBand = '0-6m' | '7-12m' | '13-25m' | '26-50m' | '51-100m' | '101m+';

export interface VttSystemProfile {
  readonly defaultUnitsPerCell: number;
  readonly defaultUnitLabel: string;
  readonly defaultMetric: VttDistanceMetric;
  readonly conditionScope: VttSystemScope;
  readonly initiativeMode: VttInitiativeMode;
}

export const VTT_SCENE_SYSTEM_IDS: readonly VttSceneSystemId[] = Object.freeze([
  'wod-v20',
  'wod-v5',
  'dnd5e',
  'cyberpunk',
  'generic',
]);

export const VTT_UNIT_LABELS: readonly VttUnitLabel[] = Object.freeze(['m', 'ft', 'sq']);

export const VTT_DISTANCE_METRICS: readonly VttDistanceMetric[] = Object.freeze([
  'euclidean',
  'chebyshev',
  'alternating-5-10-5',
]);

export function isValidVttSceneSystemId(value: unknown): value is VttSceneSystemId {
  return typeof value === 'string' && (
    value === 'wod-v20' || value === 'wod-v5' || value === 'dnd5e' || value === 'cyberpunk' || value === 'generic'
  );
}

export function isValidVttDistanceMetric(value: unknown): value is VttDistanceMetric {
  return typeof value === 'string' && (
    value === 'euclidean' || value === 'chebyshev' || value === 'alternating-5-10-5'
  );
}

const DND5E_PROFILE: VttSystemProfile = Object.freeze({
  defaultUnitsPerCell: 5,
  defaultUnitLabel: 'ft',
  defaultMetric: 'chebyshev',
  conditionScope: 'dnd5e',
  initiativeMode: 'numeric',
});

const CYBERPUNK_PROFILE: VttSystemProfile = Object.freeze({
  defaultUnitsPerCell: 2,
  defaultUnitLabel: 'm',
  defaultMetric: 'euclidean',
  conditionScope: 'cyberpunk',
  initiativeMode: 'numeric',
});

const WOD_V20_PROFILE: VttSystemProfile = Object.freeze({
  defaultUnitsPerCell: 2,
  defaultUnitLabel: 'm',
  defaultMetric: 'euclidean',
  conditionScope: 'wod',
  initiativeMode: 'numeric',
});

const WOD_V5_PROFILE: VttSystemProfile = Object.freeze({
  defaultUnitsPerCell: 2,
  defaultUnitLabel: 'm',
  defaultMetric: 'euclidean',
  conditionScope: 'wod',
  initiativeMode: 'narrative',
});

const DEFAULT_PROFILE: VttSystemProfile = Object.freeze({
  defaultUnitsPerCell: 5,
  defaultUnitLabel: 'ft',
  defaultMetric: 'euclidean',
  conditionScope: 'all',
  initiativeMode: 'numeric',
});

const WOD_V5_PRESETS = new Set(['vampire-v5', 'vampire_v5', 'wod-v5']);
const WOD_V20_PRESETS = new Set(['storyteller-v20', 'storyteller_v20', 'wod-v20']);

/** Resolves default VTT grid, distance metric, condition scope, and initiative mode for a system. */
export function getVttSystemProfile(systemId?: string, rulePreset?: string): VttSystemProfile {
  const id = typeof systemId === 'string' ? systemId.trim().toLowerCase() : '';
  const preset = typeof rulePreset === 'string' ? rulePreset.trim().toLowerCase() : '';
  if (id === 'dnd5e') return DND5E_PROFILE;
  if (id === 'cyberpunk') return CYBERPUNK_PROFILE;
  if (id === 'wod-v5') return WOD_V5_PROFILE;
  if (id === 'wod-v20') return WOD_V20_PROFILE;
  if (id === 'wod') return WOD_V5_PRESETS.has(preset) ? WOD_V5_PROFILE : WOD_V20_PROFILE;
  if (!id) {
    if (WOD_V5_PRESETS.has(preset)) return WOD_V5_PROFILE;
    if (WOD_V20_PRESETS.has(preset)) return WOD_V20_PROFILE;
  }
  return DEFAULT_PROFILE;
}

/** Maps a range in meters to Cyberpunk RED's weapon DV range band. */
export function getCyberpunkRangeBand(meters: number): CyberpunkRangeBand {
  if (typeof meters !== 'number' || Number.isNaN(meters) || meters <= 6) return '0-6m';
  if (meters <= 12) return '7-12m';
  if (meters <= 25) return '13-25m';
  if (meters <= 50) return '26-50m';
  if (meters <= 100) return '51-100m';
  return '101m+';
}
