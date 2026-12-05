import { findDangerousKeyPath } from '../sheetValidation.ts';
import type { VttValidationResult } from './types.ts';

export interface VttFogOp {
  id: string;
  mode: 'reveal' | 'hide';
  shape: 'rect' | 'circle';
  x: number;
  y: number;
  width?: number;
  height?: number;
  radius?: number;
}

export interface VttFogOfWarState {
  enabled: boolean;
  defaultCovered: boolean;
  ops: VttFogOp[];
}

export const VTT_MAX_FOG_OPS = 200;
const MAX_COORD = 1e9; // mirrors VTT_MAX_COORD; not imported to avoid a cycle with vttSceneModel
const STATE_KEYS = new Set(['enabled', 'defaultCovered', 'ops']);
const OP_KEYS = new Set(['id', 'mode', 'shape', 'x', 'y', 'width', 'height', 'radius']);

const isPlainRecord = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v));
const inRange = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const fail = (error: string): VttValidationResult => ({ valid: false, errors: [error] });

function guard(raw: unknown, label: string, keys: Set<string>): VttValidationResult | null {
  if (!isPlainRecord(raw)) return fail(`${label} must be a plain object.`);
  const danger = findDangerousKeyPath(raw);
  if (danger) return fail(`Forbidden key at ${danger}`);
  const extra = Object.keys(raw).find((k) => !keys.has(k));
  return extra ? fail(`${label} has unknown key "${extra}".`) : null;
}

export function validateFogOp(raw: unknown): VttValidationResult {
  const pre = guard(raw, 'Fog op', OP_KEYS);
  if (pre) return pre;
  const r = raw as Record<string, unknown>, errors: string[] = [];
  if (typeof r.id !== 'string' || r.id.trim().length === 0 || r.id.length > 64) errors.push('Fog op id is invalid.');
  if (r.mode !== 'reveal' && r.mode !== 'hide') errors.push('Fog op mode must be reveal|hide.');
  if (!inRange(r.x, -MAX_COORD, MAX_COORD) || !inRange(r.y, -MAX_COORD, MAX_COORD)) errors.push('Fog op coordinates out of range.');
  if (r.shape === 'rect') {
    if (!inRange(r.width, 5, 4000) || !inRange(r.height, 5, 4000)) errors.push('Fog rect width/height must be 5..4000.');
    if (r.radius !== undefined) errors.push('Fog rect must not have radius.');
  } else if (r.shape === 'circle') {
    if (!inRange(r.radius, 5, 2000)) errors.push('Fog circle radius must be 5..2000.');
    if (r.width !== undefined || r.height !== undefined) errors.push('Fog circle must not have width/height.');
  } else errors.push('Fog op shape must be rect|circle.');
  return { valid: errors.length === 0, errors };
}

export function validateFogOfWar(raw: unknown): VttValidationResult {
  const pre = guard(raw, 'Fog of war', STATE_KEYS);
  if (pre) return pre;
  const r = raw as Record<string, unknown>, errors: string[] = [];
  if (typeof r.enabled !== 'boolean') errors.push('Fog enabled must be boolean.');
  if (typeof r.defaultCovered !== 'boolean') errors.push('Fog defaultCovered must be boolean.');
  if (!Array.isArray(r.ops)) errors.push('Fog ops must be an array.');
  else if (r.ops.length > VTT_MAX_FOG_OPS) errors.push(`Fog exceeds max ${VTT_MAX_FOG_OPS} ops.`);
  else r.ops.forEach((op, i) => { const c = validateFogOp(op); if (!c.valid) errors.push(`ops[${i}]: ${c.errors[0]}`); });
  return { valid: errors.length === 0, errors };
}

export const createDefaultFogOfWar = (): VttFogOfWarState => ({ enabled: false, defaultCovered: true, ops: [] });

export const cloneFogOfWar = (s: VttFogOfWarState): VttFogOfWarState => ({ ...s, ops: s.ops.map((o) => ({ ...o })) });

/** Appends a validated op; drops the oldest ops beyond VTT_MAX_FOG_OPS. Invalid ops are ignored. */
export function appendFogOp(state: VttFogOfWarState, op: VttFogOp): VttFogOfWarState {
  if (!validateFogOp(op).valid) return state;
  return { ...state, ops: [...state.ops, { ...op }].slice(-VTT_MAX_FOG_OPS) };
}

export const resetFogOfWar = (state: VttFogOfWarState): VttFogOfWarState => ({ ...state, enabled: true, defaultCovered: true, ops: [] });

export const revealAllFog = (state: VttFogOfWarState): VttFogOfWarState => ({ ...state, enabled: true, defaultCovered: false, ops: [] });
