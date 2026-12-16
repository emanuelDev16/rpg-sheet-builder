import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { TranslateFn } from '../../core/i18n';
import type { CampaignRole } from '../../core/online/types';
import { sanitizeUrl } from '../../core/pureHtmlExporter';
import { evaluateSheet } from '../../core/sheetModel';
import { detectSystemId, type CharacterSheetState } from '../../core/sheetTypes';
import { createDefaultCamera, snapWorldToGrid, zoomCameraAtPoint } from '../../core/vtt/camera';
import { resetFogOfWar, revealAllFog } from '../../core/vtt/fogOfWar';
import type { VttRulerSnapMode, VttToken } from '../../core/vtt/types';
import { sanitizeVttBackgroundUrl } from '../../core/vtt/vttSceneModel';
import { makeVttUuid, useVttSync, type VttSyncState } from '../../hooks/useVttSync';
import type { ThemeMode } from '../../utils/theme';
import { isPointCoveredByFog, VttCanvasStage, type VttTool } from './VttCanvasStage';
import { VttFogToolbar } from './VttFogToolbar';
import { VttSceneSelector } from './VttSceneSelector';
import { VttSidebarPanel } from './VttSidebarPanel';

export interface VttBoardViewProps {
  activeSheet: CharacterSheetState;
  theme: ThemeMode;
  t: TranslateFn;
  onBackToSheet: () => void;
  onFlash?: (msg: string) => void;
  activeCampaignId?: string | null;
  campaignRole?: CampaignRole | null;
}

const SYNC_LABEL_KEYS: Record<VttSyncState, 'vtt.syncOffline' | 'vtt.syncLive' | 'vtt.syncSaving' | 'vtt.syncError'> = {
  offline: 'vtt.syncOffline', synced: 'vtt.syncLive', syncing: 'vtt.syncSaving', error: 'vtt.syncError',
};

const MAX_LOCAL_BG_BYTES = 2 * 1024 * 1024;
const ALLOWED_MIME = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const HP_KEYS = new Set(['hp', 'pv', 'health', 'hit_points', 'vida']);

function extractSheetHp(sheet: CharacterSheetState): { current?: number; max?: number } {
  for (const card of sheet.cards) {
    for (const f of card.fields) {
      if (f.kind === 'resource' && HP_KEYS.has(f.key.toLowerCase())) {
        const cur = typeof f.value === 'number' && Number.isFinite(f.value) ? f.value : undefined;
        const max = typeof f.max === 'number' && Number.isFinite(f.max) ? f.max : cur;
        return { current: cur, max };
      }
    }
  }
  return {};
}

function extractSheetDefense(sheet: CharacterSheetState): { ac?: number; sp?: number } {
  const sys = detectSystemId(sheet);
  const fields = sheet.cards.flatMap((c) => c.fields);
  if (sys === 'dnd5e') {
    const ev = evaluateSheet(sheet);
    const acField = fields.find((f) => f.id === 'f_ac' || f.key.trim().toLowerCase() === 'armor_class' || f.key.trim().toLowerCase() === 'ac');
    const calc = acField?.kind === 'calculated' ? ev.computedByFieldId[acField.id] : undefined;
    const raw = acField?.kind === 'calculated'
      ? (calc?.ok ? calc.value : undefined)
      : (typeof acField?.value === 'number' ? acField.value : ev.variables.armor_class);
    return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw <= 999 ? { ac: Math.round(raw) } : {};
  }
  if (sys === 'cyberpunk') {
    const bodySp = sheet.cyberpunkState?.armor?.body?.sp;
    const spField = fields.find((f) => f.key.trim().toLowerCase() === 'armor_sp' || f.key.trim().toLowerCase() === 'sp');
    const raw = typeof bodySp === 'number' ? bodySp : (typeof spField?.value === 'number' ? spField.value : undefined);
    return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw <= 999 ? { sp: Math.round(raw) } : {};
  }
  return {};
}

const makeId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export const VttBoardView: React.FC<VttBoardViewProps> = ({
  activeSheet, theme, t, onBackToSheet, onFlash, activeCampaignId = null, campaignRole = null,
}) => {
  const {
    scene, scenes, activeSceneId, syncState, syncNotice, activePings, flushLocal,
    moveToken, addToken, updateToken, removeToken, toggleCondition, updateScene, upsertInitiative, removeInitiative, advanceTurn,
    switchScene, createScene, renameScene, duplicateScene, deleteScene, sendPing, updateFogOfWar, applyFogOp,
  } = useVttSync({ activeCampaignId, campaignRole, t, onFlash });
  const canManageFog = !activeCampaignId || campaignRole === 'gm';
  const [camera, setCamera] = useState(() => createDefaultCamera());
  const [tool, setTool] = useState<VttTool>('select');
  const [rulerSnapMode, setRulerSnapMode] = useState<VttRulerSnapMode>('center');
  const [clearRulerSignal, setClearRulerSignal] = useState(0);
  const [fogMode, setFogMode] = useState<'reveal' | 'hide'>('reveal');
  const [fogShape, setFogShape] = useState<'rect' | 'circle'>('rect');
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);
  const [localBgDataUrl, setLocalBgDataUrl] = useState<string | undefined>(undefined);
  const [bgError, setBgError] = useState<string | null>(null);
  const bgRequestIdRef = useRef(0);

  useEffect(() => {
    if (!canManageFog && tool === 'fog') setTool('select');
  }, [canManageFog, tool]);
  useEffect(() => {
    bgRequestIdRef.current += 1;
    setSelectedTokenId(null); setLocalBgDataUrl(undefined); setBgError(null);
  }, [scene.id]);
  useEffect(() => {
    const isEditable = (el: EventTarget | null): boolean => {
      const node = (el instanceof HTMLElement ? el : document.activeElement) as HTMLElement | null;
      return Boolean(node && (node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' || node.tagName === 'SELECT' || node.isContentEditable || node.getAttribute('contenteditable') === 'true'));
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey || isEditable(e.target)) return;
      if (e.key === 'Escape') {
        setClearRulerSignal((n) => n + 1);
        setTool('select');
        return;
      }
      if (e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'v') setTool('select');
      else if (k === 'h') setTool('pan');
      else if (k === 'r' || k === 'm') setTool('ruler');
      else if (k === 'p') setTool('ping');
      else if (k === 'g') setSnapToGrid((v) => !v);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const sidebarScene = useMemo(() => {
    if (canManageFog || !scene.fogOfWar?.enabled) return scene;
    return { ...scene, tokens: scene.tokens.filter((tok) => !isPointCoveredByFog(scene.fogOfWar, tok.x, tok.y)) };
  }, [canManageFog, scene]);

  const selectedToken = useMemo(
    () => sidebarScene.tokens.find((tok) => tok.id === selectedTokenId) ?? null,
    [sidebarScene.tokens, selectedTokenId],
  );

  const spawnToken = (
    name: string, color: string, hpCurrent?: number, hpMax?: number, sheetId?: string, defense?: { ac?: number; sp?: number },
  ) => {
    const cleanName = name.trim().slice(0, 120) || t('vtt.defaultNpcName');
    const step = (scene.tokens.length % 5) * scene.gridSize;
    const pos = snapWorldToGrid(camera.x + scene.gridSize * 2 + step, camera.y + scene.gridSize * 2, scene.gridSize, 1);
    const id = makeVttUuid();
    const tok: VttToken = {
      id, name: cleanName, x: pos.x, y: pos.y, sizeCells: 1, color,
      label: cleanName.slice(0, 2).toUpperCase(), isHidden: false,
      ...(sheetId ? { sheetId } : {}),
      ...(hpMax !== undefined ? { hpCurrent: hpCurrent ?? hpMax, hpMax } : {}),
      ...(defense?.ac !== undefined ? { ac: defense.ac } : {}),
      ...(defense?.sp !== undefined ? { sp: defense.sp } : {}),
    };
    addToken(tok);
    setSelectedTokenId(id);
  };

  const handleApplyBackgroundUrl = (rawUrl: string) => {
    bgRequestIdRef.current += 1;
    const trimmed = rawUrl.trim();
    const cleaned = sanitizeUrl(trimmed);
    const valid = cleaned ? sanitizeVttBackgroundUrl(cleaned) : null;
    if (!valid || !valid.startsWith('https://')) {
      setBgError(t('vtt.bgInvalidUrl'));
      return;
    }
    setBgError(null);
    setLocalBgDataUrl(undefined);
    updateScene({ backgroundUrl: valid });
  };

  const handleUploadBackgroundFile = (file: File) => {
    const reqId = ++bgRequestIdRef.current;
    if (!ALLOWED_MIME.has(file.type)) { setBgError(t('vtt.bgFileInvalid')); return; }
    if (file.size > MAX_LOCAL_BG_BYTES) { setBgError(t('vtt.bgFileTooLarge')); return; }
    const reader = new FileReader();
    reader.onload = () => {
      if (reqId !== bgRequestIdRef.current) return;
      const raw = typeof reader.result === 'string' ? reader.result : '';
      const cleaned = sanitizeUrl(raw);
      if (!cleaned || !DATA_IMAGE_RE.test(cleaned)) { setBgError(t('vtt.bgFileInvalid')); return; }
      setBgError(null);
      const sceneUrl = sanitizeVttBackgroundUrl(cleaned);
      if (sceneUrl) {
        setLocalBgDataUrl(undefined);
        updateScene({ backgroundUrl: sceneUrl });
      } else {
        setLocalBgDataUrl(cleaned);
        updateScene({ backgroundUrl: undefined });
      }
    };
    reader.onerror = () => { if (reqId === bgRequestIdRef.current) setBgError(t('vtt.bgFileInvalid')); };
    reader.readAsDataURL(file);
  };

  const sheetName = activeSheet.characterName?.trim() || 'PC';
  const zoomPct = Math.round(camera.zoom * 100);

  return (
    <main className="vtt-shell" data-testid="vtt-board-view">
      <div role="toolbar" aria-label={t('vtt.toolbarAria')} className="vtt-toolbar">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-mono-tech text-sm sm:text-base font-bold uppercase tracking-wider text-[var(--ink-primary)] mr-2">
            {t('vtt.heading')}
          </h1>
          <span role="status" data-testid="vtt-sync-badge" className="vtt-pill">
            {t(SYNC_LABEL_KEYS[syncState])}
          </span>
          <VttSceneSelector
            scenes={scenes} activeSceneId={activeSceneId} activeSceneName={scene.name}
            canManageScenes={canManageFog} t={t}
            onSelectScene={switchScene} onCreateScene={createScene}
            onRenameScene={renameScene} onDuplicateScene={duplicateScene} onDeleteScene={deleteScene}
          />
          {([
            ['select', 'V', 'vtt.toolSelect'],
            ['pan', 'H', 'vtt.toolPan'],
            ['ruler', 'R', 'vtt.toolRuler'],
            ['ping', 'P', 'vtt.ping.tool'],
          ] as const).map(([id, kbd, key]) => (
            <button key={id} type="button" data-testid={`vtt-tool-${id}`} aria-pressed={tool === id}
              title={id === 'ping' ? t('vtt.ping.hint') : undefined}
              className={`vtt-btn ${tool === id ? 'vtt-btn--active' : 'vtt-btn--secondary'}`} onClick={() => setTool(id)}>
              {t(key)} <kbd aria-hidden="true" className="vtt-shortcut-kbd">{kbd}</kbd>
            </button>
          ))}
          {tool === 'ruler' && (
            <div role="group" aria-label={t('vtt.ruler.snapAria')} data-testid="vtt-ruler-snap-group" className="vtt-shortcut-group">
              {([
                ['free', 'vtt.ruler.snapFree'],
                ['center', 'vtt.ruler.snapCenter'],
                ['corner', 'vtt.ruler.snapCorner'],
              ] as const).map(([mode, key]) => (
                <button key={mode} type="button" data-testid={`vtt-ruler-snap-${mode}`}
                  aria-pressed={rulerSnapMode === mode}
                  className={`vtt-btn ${rulerSnapMode === mode ? 'vtt-btn--active' : 'vtt-btn--secondary'}`}
                  onClick={() => setRulerSnapMode(mode)}>
                  {t(key)}
                </button>
              ))}
              <span className="vtt-shortcut-hint">{t('vtt.ruler.waypointHint')}</span>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" data-testid="vtt-zoom-out" className="vtt-btn vtt-btn--secondary"
            onClick={() => setCamera((c) => zoomCameraAtPoint(c, 400, 300, c.zoom / 1.25))}>{t('vtt.zoomOut')}</button>
          <button type="button" data-testid="vtt-zoom-reset" className="vtt-btn vtt-btn--secondary"
            onClick={() => setCamera(createDefaultCamera())}>{t('vtt.zoomReset', { pct: zoomPct })}</button>
          <button type="button" data-testid="vtt-zoom-in" className="vtt-btn vtt-btn--secondary"
            onClick={() => setCamera((c) => zoomCameraAtPoint(c, 400, 300, c.zoom * 1.25))}>{t('vtt.zoomIn')}</button>
          <button type="button" data-testid="vtt-grid-toggle" aria-pressed={scene.gridVisible}
            className={`vtt-btn ${scene.gridVisible ? 'vtt-btn--active' : 'vtt-btn--secondary'}`}
            onClick={() => updateScene({ gridVisible: !scene.gridVisible })}>{t('vtt.gridToggle')}</button>
          <button type="button" data-testid="vtt-snap-toggle" aria-pressed={snapToGrid}
            className={`vtt-btn ${snapToGrid ? 'vtt-btn--active' : 'vtt-btn--secondary'}`}
            onClick={() => setSnapToGrid((v) => !v)}>
            {t('vtt.snapToggle')} <kbd aria-hidden="true" className="vtt-shortcut-kbd">G</kbd>
          </button>
          <button type="button" data-testid="vtt-back-btn" className="vtt-btn vtt-btn--secondary"
            onClick={() => { flushLocal(); onBackToSheet(); }}>
            {t('vtt.backToSheet')}
          </button>
        </div>
      </div>
      {canManageFog && (
        <VttFogToolbar
          fog={scene.fogOfWar}
          isFogToolActive={tool === 'fog'}
          fogMode={fogMode}
          fogShape={fogShape}
          t={t}
          onToggleFog={() => {
            const nextEnabled = !scene.fogOfWar?.enabled;
            updateFogOfWar((prev) => ({ ...prev, enabled: nextEnabled }));
            if (nextEnabled) setTool('fog');
            else if (tool === 'fog') setTool('select');
          }}
          onSelectMode={(mode) => { setFogMode(mode); setTool('fog'); }}
          onSelectShape={(shape) => { setFogShape(shape); setTool('fog'); }}
          onResetFog={() => { updateFogOfWar(resetFogOfWar); setTool('fog'); }}
          onRevealAll={() => updateFogOfWar(revealAllFog)}
        />
      )}
      {syncNotice && <p role="alert" data-testid="vtt-sync-notice" className="vtt-alert px-3 py-1">{syncNotice}</p>}

      <div className="vtt-workspace">
        <VttCanvasStage
          scene={scene} backgroundUrl={localBgDataUrl ?? scene.backgroundUrl} camera={camera}
          tool={tool} snapToGrid={snapToGrid} rulerSnapMode={rulerSnapMode} clearRulerSignal={clearRulerSignal}
          selectedTokenId={selectedTokenId} theme={theme} t={t}
          isGmView={canManageFog} fogMode={fogMode} fogShape={fogShape} pings={activePings}
          onCameraChange={setCamera} onSelectToken={setSelectedTokenId}
          onMoveToken={(id, x, y) => moveToken(id, x, y, snapToGrid)}
          onCommitFogOp={applyFogOp}
          onPing={(x, y) => sendPing(x, y, sheetName)}
        />
        <VttSidebarPanel
          scene={sidebarScene} sheetName={sheetName} selectedToken={selectedToken} bgError={bgError} canManageScene={canManageFog} t={t}
          onSpawnFromSheet={() => {
            const hp = extractSheetHp(activeSheet);
            spawnToken(sheetName, '#5B0F18', hp.current, hp.max, activeSheet.id, extractSheetDefense(activeSheet));
            onFlash?.(`${sheetName} → VTT`);
          }}
          onSpawnNpc={(name, hpMax) => spawnToken(name, '#1D4ED8', hpMax, hpMax)}
          onSelectToken={(id) => setSelectedTokenId(id)}
          onUpdateToken={(id, patch) => updateToken(id, patch)}
          onToggleTokenCondition={toggleCondition}
          onNudgeToken={(id, dx, dy) => {
            const tok = scene.tokens.find((item) => item.id === id);
            if (tok) moveToken(id, tok.x + dx * scene.gridSize, tok.y + dy * scene.gridSize, snapToGrid);
          }}
          onDeleteToken={(id) => { removeToken(id); if (selectedTokenId === id) setSelectedTokenId(null); }}
          onAddInitiative={(name, score, tokenId) => upsertInitiative({
            id: makeId('init'), name, initiative: score, ...(tokenId ? { tokenId } : {}),
          })}
          onRemoveInitiative={(id) => removeInitiative(id)}
          onNextTurn={() => advanceTurn(1)}
          onUpdateScene={updateScene}
          onApplyBackgroundUrl={handleApplyBackgroundUrl}
          onUploadBackgroundFile={handleUploadBackgroundFile}
          onClearBackground={() => { bgRequestIdRef.current += 1; setBgError(null); setLocalBgDataUrl(undefined); updateScene({ backgroundUrl: undefined }); }}
        />
      </div>
    </main>
  );
};

export default VttBoardView;
