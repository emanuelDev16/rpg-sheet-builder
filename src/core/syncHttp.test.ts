import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSyncApp, resolveBindHost, SYNC_TOKEN } from '../../server';
import { validateCanonicalSheetPayload } from './roomSync';
import { createWorldOfDarknessV5Sheet, toCanonicalSheet } from './sheetModel';

function listenOnLoopback(app: ReturnType<typeof createSyncApp>['app']) {
  return new Promise<{ server: http.Server; baseUrl: string }>((resolve, reject) => {
    const server = http.createServer(app);
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function closeServer(server: http.Server | undefined) {
  return new Promise<void>((resolve) => {
    if (!server) return resolve();
    server.close(() => resolve());
  });
}

function makeSheet(id: string, difficulty?: number) {
  const base = toCanonicalSheet({
    ...createWorldOfDarknessV5Sheet(),
    id,
    revision: 1,
    updatedAt: '2026-12-01T12:00:00.000Z',
    deviceId: 'dev-http-test',
  });
  if (difficulty !== undefined) {
    base.tabs[0].cards[0].fields.push({
      id: 'f_v5_diff1_test',
      label: 'V5 Diff 1',
      type: 'roll_button',
      rollConfig: { mode: 'storyteller_skill', expression: 'pool(3, 1)', difficulty },
    });
  }
  return base;
}

describe('Express sync HTTP integration & hardening', () => {
  let tmpDir = '';
  let server: http.Server;
  let baseUrl = '';
  const auth = { Authorization: `Bearer ${SYNC_TOKEN}` };
  const sendJson = (url: string, method: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(url, { method, headers: { ...auth, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gridsheet-sync-http-'));
    const { app } = createSyncApp(undefined, { dataDir: tmpDir });
    const started = await listenOnLoopback(app);
    server = started.server;
    baseUrl = started.baseUrl;
  });

  afterAll(async () => {
    await closeServer(server);
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('rejects non-loopback HOST unless ALLOW_LAN_SYNC is true', () => {
    expect(resolveBindHost({ HOST: '0.0.0.0' })).toBe('127.0.0.1');
    expect(resolveBindHost({ HOST: '192.168.1.10', ALLOW_LAN_SYNC: 'false' })).toBe('127.0.0.1');
    expect(resolveBindHost({ HOST: '::1' })).toBe('::1');
    expect(resolveBindHost({ HOST: 'localhost' })).toBe('localhost');
    expect(resolveBindHost({ HOST: '0.0.0.0', ALLOW_LAN_SYNC: 'true' })).toBe('0.0.0.0');
  });

  it('enforces Bearer auth, security headers, and 403 APK guard', async () => {
    for (const p of ['/api/sync', '/api/workspace-sync', '/api/sheets', '/api/download-apk']) {
      const res = await fetch(`${baseUrl}${p}`);
      expect(res.status).toBe(401);
      expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('x-frame-options')).toBe('DENY');
      expect(res.headers.get('cache-control')).toBe('no-store');
      const body = await res.json();
      expect(body.error).toBe('UNAUTHORIZED');
      expect(JSON.stringify(body)).not.toContain(SYNC_TOKEN);
    }

    const apkRes = await fetch(`${baseUrl}/api/download-apk`, { headers: auth });
    expect(apkRes.status).toBe(403);
    expect((await apkRes.json()).error).toBe('FORBIDDEN');
  });

  it('handles 201, 200, 409, 412, 400, and 404 across /api/sync, /api/workspace-sync, and /api/sheets', async () => {
    const sheet = makeSheet('http_sheet_1');

    const createRes = await sendJson(`${baseUrl}/api/sync`, 'POST', sheet, { 'If-None-Match': '*' });
    expect(createRes.status).toBe(201);
    expect(createRes.headers.get('etag')).toBe('"1"');

    const getRes = await fetch(`${baseUrl}/api/sync/http_sheet_1`, { headers: auth });
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get('etag')).toBe('"1"');

    const updateRes = await sendJson(`${baseUrl}/api/workspace-sync/http_sheet_1`, 'PUT', { ...sheet, name: 'UPDATED HTTP' }, { 'If-Match': '"1"' });
    expect(updateRes.status).toBe(200);
    expect(updateRes.headers.get('etag')).toBe('"2"');
    expect(fs.readdirSync(tmpDir).filter((f) => f.endsWith('.tmp'))).toEqual([]);

    const conflictRes = await sendJson(`${baseUrl}/api/sheets/http_sheet_1`, 'PUT', { ...sheet, name: 'STALE CLIENT' }, { 'If-Match': '"1"' });
    expect(conflictRes.status).toBe(409);
    const conflictBody = await conflictRes.json();
    expect(conflictBody.error).toBe('REVISION_CONFLICT');
    expect(conflictBody.serverSheet.revision).toBe(2);

    const noPrecondRes = await sendJson(`${baseUrl}/api/sheets/http_sheet_1`, 'PUT', sheet);
    expect(noPrecondRes.status).toBe(412);
    expect((await noPrecondRes.json()).error).toBe('PRECONDITION_REQUIRED');

    const badSchemaRes = await sendJson(`${baseUrl}/api/sync`, 'POST', { ...sheet, id: 'bad_sheet', revision: 0 }, { 'If-None-Match': '*' });
    expect(badSchemaRes.status).toBe(400);
    expect((await badSchemaRes.json()).error).toBe('SCHEMA_VALIDATION_FAILED');

    const badIdRes = await sendJson(`${baseUrl}/api/sync/bad%20id!`, 'POST', sheet, { 'If-None-Match': '*' });
    expect(badIdRes.status).toBe(400);
    expect((await badIdRes.json()).error).toBe('SCHEMA_VALIDATION_FAILED');

    const notFoundRes = await fetch(`${baseUrl}/api/sheets/nonexistent`, { headers: auth });
    expect(notFoundRes.status).toBe(404);
    expect((await notFoundRes.json()).error).toBe('SHEET_NOT_FOUND');
  });

  it('returns 404 on PUT to nonexistent sheet and does not leave a ghost record', async () => {
    const ghost = makeSheet('ghost_sheet');
    const putRes = await sendJson(`${baseUrl}/api/sync/ghost_sheet`, 'PUT', { ...ghost, revision: 5 }, { 'If-Match': '"5"' });
    expect(putRes.status).toBe(404);
    expect((await putRes.json()).error).toBe('SHEET_NOT_FOUND');

    const getRes = await fetch(`${baseUrl}/api/sync/ghost_sheet`, { headers: auth });
    expect(getRes.status).toBe(404);
    expect((await getRes.json()).error).toBe('SHEET_NOT_FOUND');
  });

  it('accepts V5 sheet with rollConfig.difficulty === 1', async () => {
    const v5Sheet = makeSheet('v5_diff1_sheet', 1);
    expect(validateCanonicalSheetPayload(v5Sheet).ok).toBe(true);
    expect(validateCanonicalSheetPayload(makeSheet('v5_diff0', 0)).ok).toBe(false);
    const createRes = await sendJson(`${baseUrl}/api/sheets`, 'POST', v5Sheet, { 'If-None-Match': '*' });
    expect(createRes.status).toBe(201);

    const updateRes = await sendJson(`${baseUrl}/api/sheets/v5_diff1_sheet`, 'PUT', { ...v5Sheet, name: 'V5 DIFF 1 UPDATED' }, { 'If-Match': '"1"' });
    expect(updateRes.status).toBe(200);
  });

  it('returns HTTP 500 instead of faking 200 when disk persistence fails', async () => {
    const blockingFile = path.join(tmpDir, 'not-a-directory');
    fs.writeFileSync(blockingFile, 'lock', 'utf8');
    const { app } = createSyncApp([], { dataDir: blockingFile });
    const failing = await listenOnLoopback(app);
    try {
      const res = await sendJson(`${failing.baseUrl}/api/sync`, 'POST', makeSheet('persist_fail_sheet'), { 'If-None-Match': '*' });
      expect(res.status).toBe(500);
      expect((await res.json()).error).toBe('PERSISTENCE_FAILED');
      const getAfterFail = await fetch(`${failing.baseUrl}/api/sync/persist_fail_sheet`, { headers: auth });
      expect(getAfterFail.status).toBe(404);
    } finally {
      await closeServer(failing.server);
    }
  });
});
