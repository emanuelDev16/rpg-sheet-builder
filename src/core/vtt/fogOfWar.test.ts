import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import fc from 'fast-check';
import { getFuzzOptions } from '../fuzzConfig.ts';
import { createOnlineCampaignService, validateRelationshipMapPayload } from '../online/onlineCampaignService.ts';
import {
  appendFogOp, createDefaultFogOfWar, resetFogOfWar, revealAllFog, validateFogOfWar, VTT_MAX_FOG_OPS, type VttFogOp,
} from './fogOfWar.ts';
import { createVttScene, validateVttScene } from './vttSceneModel.ts';
import { createVttService, parsePingEvent } from './vttService.ts';

const FUZZ_OPTS = getFuzzOptions(20261205, 200);
const rectOp = (id: string, extra: Partial<VttFogOp> = {}): VttFogOp => ({ id, mode: 'reveal', shape: 'rect', x: 0, y: 0, width: 100, height: 50, ...extra });
const circleOp = (id: string): VttFogOp => ({ id, mode: 'hide', shape: 'circle', x: 10, y: 10, radius: 40 });
const opArb: fc.Arbitrary<VttFogOp> = fc.oneof(
  fc.record({ id: fc.string({ minLength: 1, maxLength: 12 }).filter((s) => s.trim().length > 0), mode: fc.constantFrom('reveal' as const, 'hide' as const), shape: fc.constant('rect' as const),
    x: fc.double({ min: -1e6, max: 1e6, noNaN: true }), y: fc.double({ min: -1e6, max: 1e6, noNaN: true }),
    width: fc.double({ min: 5, max: 4000, noNaN: true }), height: fc.double({ min: 5, max: 4000, noNaN: true }) }),
  fc.record({ id: fc.string({ minLength: 1, maxLength: 12 }).filter((s) => s.trim().length > 0), mode: fc.constantFrom('reveal' as const, 'hide' as const), shape: fc.constant('circle' as const),
    x: fc.double({ min: -1e6, max: 1e6, noNaN: true }), y: fc.double({ min: -1e6, max: 1e6, noNaN: true }), radius: fc.double({ min: 5, max: 2000, noNaN: true }) }),
);

describe('fogOfWar model', () => {
  it('default/reset/revealAll produce valid, immutable states', () => {
    const base = createDefaultFogOfWar();
    const withOp = appendFogOp(base, rectOp('a'));
    expect(base.ops).toHaveLength(0);
    expect(resetFogOfWar(withOp)).toEqual({ enabled: true, defaultCovered: true, ops: [] });
    expect(revealAllFog(withOp)).toEqual({ enabled: true, defaultCovered: false, ops: [] });
    for (const s of [base, withOp, resetFogOfWar(withOp), revealAllFog(withOp)]) expect(validateFogOfWar(s).valid).toBe(true);
  });

  it('rejects out-of-bounds dimensions, mixed shapes, unknown keys and oversized op lists', () => {
    expect(appendFogOp(createDefaultFogOfWar(), rectOp('a', { width: 4 })).ops).toHaveLength(0);
    expect(appendFogOp(createDefaultFogOfWar(), { ...circleOp('c'), radius: 2001 }).ops).toHaveLength(0);
    expect(validateFogOfWar({ ...createDefaultFogOfWar(), ops: [{ ...circleOp('c'), width: 10 }] }).valid).toBe(false);
    expect(validateFogOfWar({ ...createDefaultFogOfWar(), extra: 1 }).valid).toBe(false);
    const ops = Array.from({ length: VTT_MAX_FOG_OPS + 1 }, (_, i) => circleOp(`o${i}`));
    expect(validateFogOfWar({ enabled: true, defaultCovered: true, ops }).valid).toBe(false);
  });

  it('fuzz: appendFogOp never exceeds the cap and keeps the newest ops', () => {
    fc.assert(fc.property(fc.array(opArb, { maxLength: 260 }), (ops) => {
      const state = ops.reduce(appendFogOp, createDefaultFogOfWar());
      expect(state.ops.length).toBeLessThanOrEqual(VTT_MAX_FOG_OPS);
      expect(state.ops.length).toBe(Math.min(ops.length, VTT_MAX_FOG_OPS));
      if (ops.length) expect(state.ops.at(-1)).toEqual(ops.at(-1));
      expect(validateFogOfWar(state).valid).toBe(true);
    }), FUZZ_OPTS);
  });

  it('fuzz: NaN/Infinity anywhere in an op is rejected', () => {
    const bad = fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY);
    fc.assert(fc.property(opArb, fc.constantFrom('x', 'y', 'width', 'height', 'radius'), bad, (op, key, val) => {
      const poisoned = { ...op, [key]: val };
      expect(validateFogOfWar({ enabled: true, defaultCovered: true, ops: [poisoned] }).valid).toBe(false);
      expect(appendFogOp(createDefaultFogOfWar(), poisoned as VttFogOp).ops).toHaveLength(0);
    }), FUZZ_OPTS);
  });

  it('fuzz: arbitrary JSON never throws and polluted payloads are rejected', () => {
    fc.assert(fc.property(fc.jsonValue(), (raw) => { expect(() => validateFogOfWar(raw)).not.toThrow(); }), FUZZ_OPTS);
    for (const key of ['__proto__', 'constructor', 'prototype']) {
      const polluted = JSON.parse(`{"enabled":true,"defaultCovered":true,"ops":[{"id":"a","mode":"reveal","shape":"circle","x":0,"y":0,"radius":10,"${key}":{"polluted":true}}]}`);
      expect(validateFogOfWar(polluted).valid).toBe(false);
      expect(validateFogOfWar(JSON.parse(`{"enabled":true,"defaultCovered":true,"ops":[],"${key}":{}}`)).valid).toBe(false);
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('VttScene fog integration', () => {
  it('legacy scenes without fogOfWar stay valid; invalid fog is rejected; createVttScene preserves fog', () => {
    const legacy = createVttScene({ id: 's1', name: 'Crypt' });
    expect(legacy.fogOfWar).toBeUndefined();
    expect(validateVttScene(legacy).valid).toBe(true);
    const fog = appendFogOp(resetFogOfWar(createDefaultFogOfWar()), circleOp('c1'));
    const withFog = createVttScene({ ...legacy, fogOfWar: fog });
    expect(withFog.fogOfWar).toEqual(fog);
    expect(withFog.fogOfWar).not.toBe(fog);
    expect(validateVttScene({ ...legacy, fogOfWar: { ...fog, ops: [{ ...circleOp('x'), radius: Infinity }] } }).valid).toBe(false);
  });
});

describe('vttService fog & pings', () => {
  const ping = { id: 'p1', x: 10, y: 20, color: '#ff0000', actorName: 'GM', createdAt: '2026-12-05T12:00:00.000Z' };

  it('degrades cleanly when offline', async () => {
    const svc = createVttService(null);
    expect(await svc.updateSceneFogOfWar('s1', createDefaultFogOfWar())).toMatchObject({ ok: false, offline: true });
    expect(await svc.sendMapPing('c1', ping)).toMatchObject({ ok: false, offline: true });
    expect(svc.subscribeMapPings('c1', () => {})).toMatchObject({ ok: false, offline: true });
  });

  it('broadcasts validated pings and filters hostile incoming payloads', async () => {
    let handler: ((msg: { payload?: unknown }) => void) | undefined;
    const channel = {
      state: 'joined',
      httpSend: vi.fn(async () => ({ success: true })),
      send: vi.fn(async () => 'ok'),
      on: vi.fn((_t: string, _f: unknown, cb: typeof handler) => { handler = cb; return channel; }),
      subscribe: vi.fn(() => channel),
    };
    const client = { channel: vi.fn(() => channel), removeChannel: vi.fn(async () => 'ok') } as unknown as SupabaseClient;
    const svc = createVttService(client);
    expect(await svc.sendMapPing('c1', ping)).toEqual({ ok: true, data: ping });
    expect(await svc.sendMapPing('c1', { ...ping, x: Number.NaN })).toMatchObject({ ok: false });
    expect(channel.send).toHaveBeenCalledTimes(1);
    expect(client.channel).toHaveBeenCalledWith('vtt-pings:c1', expect.objectContaining({ config: expect.objectContaining({ private: true }) }));
    channel.state = 'closed';
    expect(await svc.sendMapPing('c1', ping)).toEqual({ ok: true, data: ping });
    expect(channel.httpSend).toHaveBeenCalledWith('ping', ping);
    channel.httpSend.mockRejectedValueOnce(new Error('boom'));
    expect(await svc.sendMapPing('c1', ping)).toEqual({ ok: false, error: 'boom' });
    const received: unknown[] = [];
    svc.subscribeMapPings('c1', (p) => received.push(p));
    handler?.({ payload: ping });
    handler?.({ payload: JSON.parse('{"__proto__":{"x":1}}') });
    handler?.({ payload: { ...ping, actorName: { toString: () => 'evil' } } });
    handler?.({ payload: { ...ping, color: 'url(https://evil.example/x)' } });
    handler?.({ payload: { ...ping, createdAt: 'yesterday' } });
    expect(received).toEqual([ping]);
    expect(parsePingEvent(null)).toBeNull();
  });
});

describe('shared campaign relationship map', () => {
  const node = { id: 'n1', label: 'Prince', kind: 'sire', x: 10, y: 10 };

  it('validates payload caps and pollution via the sheet relationshipMap validator', () => {
    expect(validateRelationshipMapPayload({ nodes: [], edges: [] })).toEqual([]);
    expect(validateRelationshipMapPayload(undefined).length).toBeGreaterThan(0);
    expect(validateRelationshipMapPayload({ nodes: Array.from({ length: 41 }, (_, i) => ({ ...node, id: `n${i}` })), edges: [] }).length).toBeGreaterThan(0);
    expect(validateRelationshipMapPayload({ nodes: [{ ...node, x: Number.POSITIVE_INFINITY }], edges: [] }).length).toBeGreaterThan(0);
    expect(validateRelationshipMapPayload(JSON.parse('{"nodes":[],"edges":[],"__proto__":{}}')).length).toBeGreaterThan(0);
  });

  it('degrades offline and rejects hostile remote payloads', async () => {
    const offline = createOnlineCampaignService(null);
    expect(await offline.pullCampaignRelationshipMap('c1')).toMatchObject({ ok: false, offline: true });
    expect(await offline.pushCampaignRelationshipMap({ campaignId: 'c1', payload: { nodes: [], edges: [] } })).toMatchObject({ ok: false, offline: true });
    const row = { campaign_id: 'c1', revision: 2, updated_by: 'u1', updated_at: '2026-12-05T12:00:00Z', payload: { nodes: [{ ...node, label: 'x'.repeat(81) }], edges: [] } };
    const b = { select: () => b, eq: () => b, maybeSingle: async () => ({ data: row, error: null }) };
    const svc = createOnlineCampaignService({ from: () => b } as unknown as SupabaseClient);
    expect(await svc.pullCampaignRelationshipMap('c1')).toMatchObject({ ok: false });
    row.payload.nodes[0].label = 'Prince';
    expect(await svc.pullCampaignRelationshipMap('c1')).toMatchObject({ ok: true, data: { campaignId: 'c1', revision: 2 } });
  });
});
