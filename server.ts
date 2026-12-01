import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import {
  createWorkspaceMirrorPayload,
  OptimisticSheetStore,
  validateCanonicalSheetPayload,
  validateWorkspaceMirrorInput,
  type WorkspaceMirrorPayload,
} from './src/core/roomSync.ts';
import {
  type CanonicalSheet,
  findDangerousKeyPath,
  fromCanonicalSheet,
  toCanonicalSheet,
} from './src/core/sheetModel.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

export function resolveBindHost(env: NodeJS.ProcessEnv = process.env): string {
  const explicitHost = env.HOST?.trim();
  if (env.ALLOW_LAN_SYNC === 'true') {
    return explicitHost || '0.0.0.0';
  }
  if (explicitHost && LOOPBACK_HOSTS.has(explicitHost.toLowerCase())) {
    return explicitHost;
  }
  return '127.0.0.1';
}

const ROOM_MIRROR_DIR = path.resolve(__dirname, '.data');
const ROOM_MIRROR_FILE = path.join(ROOM_MIRROR_DIR, 'room-sync-mirror.json');
const SHEETS_STORE_FILE = path.join(ROOM_MIRROR_DIR, 'sheets-store.json');
const SHEET_SCHEMA_PATH = path.resolve(__dirname, 'shared-specs/sheet.schema.json');

const ENV_SYNC_TOKEN = process.env.SYNC_TOKEN?.trim();
export const SYNC_TOKEN: string =
  ENV_SYNC_TOKEN && ENV_SYNC_TOKEN.length > 0
    ? ENV_SYNC_TOKEN
    : (() => {
        const generated = crypto.randomBytes(16).toString('hex');
        console.log(
          '[SYNC AUTH] SYNC_TOKEN ausente no ambiente. Token efêmero inicializado (redacted).',
        );
        return generated;
      })();

const DEFAULT_DEV_ORIGINS = [
  `http://localhost:${PORT}`,
  `http://127.0.0.1:${PORT}`,
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];

export function resolveAllowedCorsOrigins(rawCorsOrigin = process.env.CORS_ORIGIN): string[] {
  if (typeof rawCorsOrigin === 'string' && rawCorsOrigin.trim().length > 0) {
    return rawCorsOrigin
      .split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0 && origin !== '*');
  }
  return DEFAULT_DEV_ORIGINS;
}

export function cors(options?: { origins?: string[] }): express.RequestHandler {
  const allowedOrigins = new Set(options?.origins ?? resolveAllowedCorsOrigins());
  return (req, res, next) => {
    const requestOrigin = req.header('origin');
    if (requestOrigin && allowedOrigins.has(requestOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', requestOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, If-Match, If-None-Match',
      );
      res.setHeader('Access-Control-Expose-Headers', 'ETag');
    }
    if (req.method.toUpperCase() === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  };
}

export function verifySyncBearerToken(
  authHeader: string | undefined,
  expectedToken: string = SYNC_TOKEN,
): boolean {
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return false;
  }
  const providedToken = authHeader.slice('Bearer '.length).trim();
  if (!providedToken || !expectedToken) {
    return false;
  }
  const providedBuffer = Buffer.from(providedToken, 'utf8');
  const expectedBuffer = Buffer.from(expectedToken, 'utf8');
  if (providedBuffer.length !== expectedBuffer.length) {
    return false;
  }
  return crypto.timingSafeEqual(providedBuffer, expectedBuffer);
}

export function requireSyncAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction,
): void {
  const authHeader = req.header('authorization') ?? undefined;
  if (!verifySyncBearerToken(authHeader)) {
    res.status(401).json({
      ok: false,
      error: 'UNAUTHORIZED',
      message: 'Cabeçalho Authorization: Bearer <token> inválido ou ausente.',
    });
    return;
  }
  next();
}

export function createAjvSheetValidator() {
  const rawSchema = JSON.parse(fs.readFileSync(SHEET_SCHEMA_PATH, 'utf8')) as Record<string, unknown>;
  const AjvCtor = (Ajv2020 as unknown as { default?: typeof Ajv2020 }).default ?? Ajv2020;
  const ajv = new AjvCtor({ allErrors: true, strict: false });
  const applyFormats = (addFormats as unknown as { default?: typeof addFormats }).default ?? addFormats;
  applyFormats(ajv);
  return ajv.compile(rawSchema);
}

const ajvValidateSheet = createAjvSheetValidator();

function atomicWriteJson(targetFile: string, content: string): void {
  fs.mkdirSync(path.dirname(targetFile), { recursive: true });
  const tmpFile = `${targetFile}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tmpFile, content, 'utf8');
    fs.renameSync(tmpFile, targetFile);
  } catch (err) {
    try {
      fs.rmSync(tmpFile, { force: true });
    } catch (cleanupErr) {
      console.error(
        '[SYNC PERSIST] Failed to clean up temp file:',
        cleanupErr instanceof Error ? cleanupErr.message : 'unknown error',
      );
    }
    throw err;
  }
}

function loadPersistedSheets(sheetsStoreFile = SHEETS_STORE_FILE): CanonicalSheet[] {
  try {
    if (!fs.existsSync(sheetsStoreFile)) return [];
    const raw = fs.readFileSync(sheetsStoreFile, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is CanonicalSheet => {
      const check = validateCanonicalSheetPayload(item, ajvValidateSheet);
      return check.ok;
    });
  } catch (err) {
    console.error(
      '[SYNC PERSIST] Failed to load persisted sheets:',
      err instanceof Error ? err.message : 'unknown error',
    );
    return [];
  }
}

function savePersistedSheets(
  sheets: CanonicalSheet[],
  sheetsStoreFile = SHEETS_STORE_FILE,
): void {
  atomicWriteJson(sheetsStoreFile, JSON.stringify(sheets, null, 2));
}

function loadPersistedMirror(roomMirrorFile = ROOM_MIRROR_FILE): WorkspaceMirrorPayload | null {
  try {
    if (!fs.existsSync(roomMirrorFile)) return null;
    const raw = fs.readFileSync(roomMirrorFile, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    const validated = validateWorkspaceMirrorInput(parsed);
    if (!validated.ok) return null;
    return createWorkspaceMirrorPayload(
      validated.workspace,
      validated.updatedAtMillis,
      validated.source,
    );
  } catch (err) {
    console.error(
      '[SYNC PERSIST] Failed to load persisted mirror:',
      err instanceof Error ? err.message : 'unknown error',
    );
    return null;
  }
}

function savePersistedMirror(
  mirror: WorkspaceMirrorPayload,
  roomMirrorFile = ROOM_MIRROR_FILE,
): void {
  atomicWriteJson(roomMirrorFile, JSON.stringify(mirror));
}

export function hasDangerousObjectKeys(payload: unknown): boolean {
  return findDangerousKeyPath(payload) !== null;
}

export function applySecurityHeaders(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction,
): void {
  const reqPath = req.path ?? '';
  const isProd = process.env.NODE_ENV === 'production';
  const spaCsp = `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob:; font-src 'self' data: https://fonts.gstatic.com; worker-src 'self' blob:; connect-src 'self'${isProd ? '' : ' ws: wss:'}; base-uri 'self'; frame-ancestors 'none'; object-src 'none'`;
  res.setHeader(
    'Content-Security-Policy',
    reqPath.startsWith('/api/')
      ? "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"
      : spaCsp,
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  if (
    reqPath.startsWith('/api/sync') ||
    reqPath.startsWith('/api/workspace-sync') ||
    reqPath.startsWith('/api/sheets') ||
    reqPath.startsWith('/api/download-apk')
  ) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
}

export function rejectPrototypePollutionBody(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction,
): void {
  if (req.body !== undefined && hasDangerousObjectKeys(req.body)) {
    res.status(400).json({
      ok: false,
      error: 'INVALID_PAYLOAD',
      message: 'Payload contém chaves proibidas.',
    });
    return;
  }
  next();
}

export function createSyncApp(
  initialSheets?: CanonicalSheet[],
  options?: { dataDir?: string },
) {
  const app = express();
  app.disable('x-powered-by');
  app.use(applySecurityHeaders);
  app.use(cors({ origins: resolveAllowedCorsOrigins() }));
  app.use(express.json({ limit: '1mb' }));

  const dataDir = options?.dataDir ?? ROOM_MIRROR_DIR;
  const roomMirrorFile = path.join(dataDir, 'room-sync-mirror.json');
  const sheetsStoreFile = path.join(dataDir, 'sheets-store.json');

  let currentRoomMirror: WorkspaceMirrorPayload | null = loadPersistedMirror(roomMirrorFile);
  const persistedSheets = initialSheets ? [] : loadPersistedSheets(sheetsStoreFile);
  const seededSheets =
    initialSheets ??
    (persistedSheets.length > 0
      ? persistedSheets
      : currentRoomMirror?.sheet
        ? [currentRoomMirror.sheet]
        : []);
  const sheetStore = new OptimisticSheetStore(seededSheets, ajvValidateSheet);

  const handleSheetSyncHttp = (req: express.Request, res: express.Response) => {
    const method = (req.method.toUpperCase() as 'GET' | 'POST' | 'PUT');
    const sheetIdParam = typeof req.params?.id === 'string' ? req.params.id : undefined;

    if (method === 'GET') {
      const outcome = sheetStore.handleRequest({
        method: 'GET',
        headers: req.headers,
        body: req.body,
        sheetIdParam,
      });
      for (const [hk, hv] of Object.entries(outcome.headers)) {
        res.setHeader(hk, hv);
      }
      res.status(outcome.status).json({
        ...outcome.body,
        mirror: currentRoomMirror,
      });
      return;
    }

    const rawBody = req.body as Record<string, unknown> | null | undefined;
    const isWorkspaceEnvelope = Boolean(
      rawBody &&
        typeof rawBody === 'object' &&
        !Array.isArray(rawBody) &&
        'workspace' in rawBody,
    );

    const prevSheetsById = new Map(sheetStore.getAllSheets().map((s) => [s.id, s]));
    const outcome = sheetStore.handleRequest({
      method,
      headers: {
        'if-match': req.header('if-match') ?? undefined,
        'if-none-match': req.header('if-none-match') ?? undefined,
      },
      body: rawBody,
      sheetIdParam,
    });

    if (outcome.status === 200 || outcome.status === 201) {
      const persistedSheet = outcome.body.sheet as CanonicalSheet;
      let nextRoomMirror: WorkspaceMirrorPayload | null = currentRoomMirror;

      if (isWorkspaceEnvelope) {
        const wsValidation = validateWorkspaceMirrorInput(rawBody);
        if (wsValidation.ok) {
          const activeId = wsValidation.workspace.activeSystemId;
          const prevActive = wsValidation.workspace.sheetsBySystem[activeId];
          const syncedCharSheet = fromCanonicalSheet(persistedSheet, prevActive);
          const nextWorkspace = {
            ...wsValidation.workspace,
            sheetsBySystem: {
              ...wsValidation.workspace.sheetsBySystem,
              [activeId]: {
                ...syncedCharSheet,
                revision: persistedSheet.revision,
              },
            },
          };
          nextRoomMirror = createWorkspaceMirrorPayload(
            nextWorkspace,
            wsValidation.updatedAtMillis,
            wsValidation.source,
          );
        }
      } else {
        const syncedCharSheet = fromCanonicalSheet(persistedSheet);
        const sysId = syncedCharSheet.systemId ?? 'wod';
        nextRoomMirror = createWorkspaceMirrorPayload(
          {
            activeSystemId: sysId,
            sheetsBySystem: {
              ...(currentRoomMirror?.workspace.sheetsBySystem ?? {}),
              [sysId]: syncedCharSheet,
            },
          },
          Date.parse(persistedSheet.updatedAt) || Date.now(),
          'web',
        );
      }

      try {
        savePersistedSheets(sheetStore.getAllSheets(), sheetsStoreFile);
        if (nextRoomMirror) {
          savePersistedMirror(nextRoomMirror, roomMirrorFile);
        }
      } catch (err) {
        const prevSheet = prevSheetsById.get(persistedSheet.id);
        if (prevSheet) {
          sheetStore.setSheet(prevSheet);
        } else {
          sheetStore.deleteSheet(persistedSheet.id);
        }
        console.error(
          '[SYNC PERSIST] Failed to persist sync state:',
          err instanceof Error ? err.message : 'unknown error',
        );
        res.status(500).json({
          ok: false,
          error: 'PERSISTENCE_FAILED',
          message: 'Falha ao persistir estado de sincronização em disco.',
        });
        return;
      }

      currentRoomMirror = nextRoomMirror;
      for (const [hk, hv] of Object.entries(outcome.headers)) {
        res.setHeader(hk, hv);
      }
      res.status(outcome.status).json({
        ok: true,
        sheet: persistedSheet,
        staleIgnored: false,
        mirror: currentRoomMirror,
      });
      return;
    }

    for (const [hk, hv] of Object.entries(outcome.headers)) {
      res.setHeader(hk, hv);
    }
    res.status(outcome.status).json(outcome.body);
  };

  app.use('/api/sync', requireSyncAuth);
  app.use('/api/workspace-sync', requireSyncAuth);
  app.use('/api/sheets', requireSyncAuth);
  app.use('/api/sync', rejectPrototypePollutionBody);
  app.use('/api/workspace-sync', rejectPrototypePollutionBody);
  app.use('/api/sheets', rejectPrototypePollutionBody);
  app.get('/api/sync', handleSheetSyncHttp);
  app.get('/api/sync/:id', handleSheetSyncHttp);
  app.post('/api/sync', handleSheetSyncHttp);
  app.post('/api/sync/:id', handleSheetSyncHttp);
  app.put('/api/sync', handleSheetSyncHttp);
  app.put('/api/sync/:id', handleSheetSyncHttp);

  app.get('/api/workspace-sync', handleSheetSyncHttp);
  app.get('/api/workspace-sync/:id', handleSheetSyncHttp);
  app.post('/api/workspace-sync', handleSheetSyncHttp);
  app.put('/api/workspace-sync', handleSheetSyncHttp);
  app.put('/api/workspace-sync/:id', handleSheetSyncHttp);

  app.get('/api/sheets', handleSheetSyncHttp);
  app.get('/api/sheets/:id', handleSheetSyncHttp);
  app.post('/api/sheets', handleSheetSyncHttp);
  app.post('/api/sheets/:id', handleSheetSyncHttp);
  app.put('/api/sheets', handleSheetSyncHttp);
  app.put('/api/sheets/:id', handleSheetSyncHttp);

  app.get('/api/download-apk', requireSyncAuth, (_req, res) => {
    if (process.env.ALLOW_LAN_SYNC !== 'true') {
      res.status(403).json({
        ok: false,
        error: 'FORBIDDEN',
        message: 'Download de APK desabilitado sem ALLOW_LAN_SYNC=true.',
      });
      return;
    }
    const apkPath = path.resolve(__dirname, 'android/app/build/outputs/apk/debug/app-debug.apk');
    if (!fs.existsSync(apkPath)) {
      res.status(404).json({ ok: false, error: 'APK ainda não compilado.' });
      return;
    }
    res.download(apkPath, 'grid-sheet-debug.apk');
  });

  return { app, sheetStore, toCanonicalSheet };
}

async function startServer() {
  const { app } = createSyncApp();

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const bindHost = resolveBindHost();
  app.listen(PORT, bindHost, () => {
    console.log(`GRID//SHEET server running on http://${bindHost}:${PORT}`);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
