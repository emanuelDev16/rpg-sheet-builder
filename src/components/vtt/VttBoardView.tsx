import React, { useMemo, useRef, useState } from 'react';
import type { TranslateFn } from '../../core/i18n';
import { sanitizeUrl } from '../../core/pureHtmlExporter';
import type { CharacterSheetState } from '../../core/sheetTypes';
import { createDefaultCamera, snapWorldToGrid, zoomCameraAtPoint } from '../../core/vtt/camera';
import type { VttScene, VttToken } from '../../core/vtt/types';
import {
  addToken, advanceTurn, createVttScene, moveToken, removeInitiativeEntry, removeToken,
  sanitizeVttBackgroundUrl, updateToken, updateVttScene, upsertInitiativeEntry,
} from '../../core/vtt/vttSceneModel';
import type { ThemeMode } from '../../utils/theme';
import { VttCanvasStage, type VttTool } from './VttCanvasStage';
import { VttSidebarPanel } from './VttSidebarPanel';

export interface VttBoardViewProps {
  activeSheet: CharacterSheetState;
  theme: ThemeMode;
  t: TranslateFn;
  onBackToSheet: () => void;
  onFlash?: (msg: string) => void;
}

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

const makeId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export const VttBoardView: React.FC<VttBoardViewProps> = ({ activeSheet, theme, t, onBackToSheet, onFlash }) => {
  const [scene, setScene] = useState<VttScene>(() => createVttScene());
  const [camera, setCamera] = useState(() => createDefaultCamera());
  const [tool, setTool] = useState<VttTool>('select');
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);
  const [localBgDataUrl, setLocalBgDataUrl] = useState<string | undefined>(undefined);
  const [bgError, setBgError] = useState<string | null>(null);
  const bgRequestIdRef = useRef(0);

  const selectedToken = useMemo(
    () => scene.tokens.find((tok) => tok.id === selectedTokenId) ?? null,
    [scene.tokens, selectedTokenId],
  );

  const spawnToken = (name: string, color: string, hpCurrent?: number, hpMax?: number, sheetId?: string) => {
    const cleanName = name.trim().slice(0, 120) || t('vtt.defaultNpcName');
    const step = (scene.tokens.length % 5) * scene.gridSize;
    const pos = snapWorldToGrid(camera.x + scene.gridSize * 2 + step, camera.y + scene.gridSize * 2, scene.gridSize, 1);
    const id = makeId('tok');
    const tok: VttToken = {
      id, name: cleanName, x: pos.x, y: pos.y, sizeCells: 1, color,
      label: cleanName.slice(0, 2).toUpperCase(), isHidden: false,
      ...(sheetId ? { sheetId } : {}),
      ...(hpMax !== undefined ? { hpCurrent: hpCurrent ?? hpMax, hpMax } : {}),
    };
    setScene((prev) => addToken(prev, tok));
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
    setScene((prev) => updateVttScene(prev, { backgroundUrl: valid }));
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
        setScene((prev) => updateVttScene(prev, { backgroundUrl: sceneUrl }));
      } else {
        setLocalBgDataUrl(cleaned);
        setScene((prev) => updateVttScene(prev, { backgroundUrl: undefined }));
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
          {(['select', 'pan', 'ruler'] as const).map((id) => (
            <button key={id} type="button" data-testid={`vtt-tool-${id}`} aria-pressed={tool === id}
              className={`vtt-btn ${tool === id ? 'vtt-btn--active' : 'vtt-btn--secondary'}`} onClick={() => setTool(id)}>
              {t(`vtt.tool${id[0].toUpperCase()}${id.slice(1)}` as 'vtt.toolSelect' | 'vtt.toolPan' | 'vtt.toolRuler')}
            </button>
          ))}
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
            onClick={() => setScene((p) => updateVttScene(p, { gridVisible: !p.gridVisible }))}>{t('vtt.gridToggle')}</button>
          <button type="button" data-testid="vtt-snap-toggle" aria-pressed={snapToGrid}
            className={`vtt-btn ${snapToGrid ? 'vtt-btn--active' : 'vtt-btn--secondary'}`}
            onClick={() => setSnapToGrid((v) => !v)}>{t('vtt.snapToggle')}</button>
          <button type="button" data-testid="vtt-back-btn" className="vtt-btn vtt-btn--secondary" onClick={onBackToSheet}>
            {t('vtt.backToSheet')}
          </button>
        </div>
      </div>

      <div className="vtt-workspace">
        <VttCanvasStage
          scene={scene} backgroundUrl={localBgDataUrl ?? scene.backgroundUrl} camera={camera}
          tool={tool} snapToGrid={snapToGrid} selectedTokenId={selectedTokenId} theme={theme} t={t}
          onCameraChange={setCamera} onSelectToken={setSelectedTokenId}
          onMoveToken={(id, x, y) => setScene((p) => moveToken(p, id, x, y, snapToGrid))}
        />
        <VttSidebarPanel
          scene={scene} sheetName={sheetName} selectedToken={selectedToken} bgError={bgError} t={t}
          onSpawnFromSheet={() => {
            const hp = extractSheetHp(activeSheet);
            spawnToken(sheetName, '#5B0F18', hp.current, hp.max, activeSheet.id);
            onFlash?.(`${sheetName} → VTT`);
          }}
          onSpawnNpc={(name, hpMax) => spawnToken(name, '#1D4ED8', hpMax, hpMax)}
          onSelectToken={(id) => setSelectedTokenId(id)}
          onUpdateToken={(id, patch) => setScene((p) => updateToken(p, id, patch))}
          onNudgeToken={(id, dx, dy) => setScene((p) => {
            const tok = p.tokens.find((item) => item.id === id);
            return tok ? moveToken(p, id, tok.x + dx * p.gridSize, tok.y + dy * p.gridSize, snapToGrid) : p;
          })}
          onDeleteToken={(id) => { setScene((p) => removeToken(p, id)); if (selectedTokenId === id) setSelectedTokenId(null); }}
          onAddInitiative={(name, score, tokenId) => setScene((p) => upsertInitiativeEntry(p, {
            id: makeId('init'), name, initiative: score, ...(tokenId ? { tokenId } : {}),
          }))}
          onRemoveInitiative={(id) => setScene((p) => removeInitiativeEntry(p, id))}
          onNextTurn={() => setScene((p) => advanceTurn(p, 1))}
          onApplyBackgroundUrl={handleApplyBackgroundUrl}
          onUploadBackgroundFile={handleUploadBackgroundFile}
          onClearBackground={() => { bgRequestIdRef.current += 1; setBgError(null); setLocalBgDataUrl(undefined); setScene((p) => updateVttScene(p, { backgroundUrl: undefined })); }}
        />
      </div>
    </main>
  );
};

export default VttBoardView;
