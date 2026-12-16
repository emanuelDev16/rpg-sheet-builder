import React, { useState } from 'react';
import type { TranslateFn } from '../../core/i18n';
import type { VttScene, VttToken, VttTokenConditionId } from '../../core/vtt/types';
import { VttSceneRulesControls } from './VttSceneRulesControls';
import { VttTokenConditionsPicker } from './VttTokenConditionsPicker';

export interface VttSidebarPanelProps {
  scene: VttScene;
  sheetName: string;
  selectedToken: VttToken | null;
  bgError: string | null;
  canManageScene?: boolean;
  t: TranslateFn;
  onSpawnFromSheet: () => void;
  onSpawnNpc: (name: string, hpMax?: number) => void;
  onSelectToken: (tokenId: string) => void;
  onUpdateToken: (tokenId: string, patch: Partial<Omit<VttToken, 'id'>>) => void;
  onToggleTokenCondition: (tokenId: string, conditionId: VttTokenConditionId) => void;
  onNudgeToken: (tokenId: string, dxCells: number, dyCells: number) => void;
  onDeleteToken: (tokenId: string) => void;
  onAddInitiative: (name: string, score: number, tokenId?: string) => void;
  onRemoveInitiative: (entryId: string) => void;
  onNextTurn: () => void;
  onUpdateScene?: (patch: Partial<Omit<VttScene, 'id' | 'tokens' | 'initiative' | 'fogOfWar'>>) => void;
  onApplyBackgroundUrl: (url: string) => void;
  onUploadBackgroundFile: (file: File) => void;
  onClearBackground: () => void;
}

const onEnterKey = (fn: () => void) => (e: React.KeyboardEvent<HTMLInputElement>) => {
  if (!e.nativeEvent.isComposing && e.keyCode !== 229 && e.key === 'Enter') fn();
};

export const VttSidebarPanel: React.FC<VttSidebarPanelProps> = ({
  scene, sheetName, selectedToken, bgError, canManageScene = true, t,
  onSpawnFromSheet, onSpawnNpc, onSelectToken, onUpdateToken, onToggleTokenCondition, onNudgeToken, onDeleteToken,
  onAddInitiative, onRemoveInitiative, onNextTurn, onUpdateScene, onApplyBackgroundUrl, onUploadBackgroundFile, onClearBackground,
}) => {
  const [npcName, setNpcName] = useState('');
  const [npcHp, setNpcHp] = useState('10');
  const [initName, setInitName] = useState('');
  const [initScore, setInitScore] = useState('10');
  const [bgUrl, setBgUrl] = useState('');

  const submitNpc = () => {
    const parsedHp = Number.parseInt(npcHp, 10);
    onSpawnNpc(npcName.trim() || t('vtt.defaultNpcName'), Number.isFinite(parsedHp) && parsedHp > 0 ? parsedHp : undefined);
    setNpcName('');
  };
  const submitInit = () => {
    const score = Number.parseFloat(initScore);
    if (!initName.trim() || !Number.isFinite(score)) return;
    onAddInitiative(initName.trim(), score);
    setInitName('');
  };
  const nudges: Array<[string, number, number, 'vtt.nudgeUp' | 'vtt.nudgeLeft' | 'vtt.nudgeDown' | 'vtt.nudgeRight', string]> = [
    ['up', 0, -1, 'vtt.nudgeUp', '↑'], ['left', -1, 0, 'vtt.nudgeLeft', '←'], ['down', 0, 1, 'vtt.nudgeDown', '↓'], ['right', 1, 0, 'vtt.nudgeRight', '→'],
  ];

  return (
    <aside className="vtt-sidebar" aria-label={t('vtt.sidebarAria')}>
      <section className="vtt-section">
        <h2 className="vtt-section-title">{t('vtt.spawnSection')}</h2>
        <button type="button" data-testid="vtt-spawn-sheet-btn" className="vtt-btn vtt-btn--primary w-full" onClick={onSpawnFromSheet}>
          {t('vtt.spawnSheetBtn', { name: sheetName })}
        </button>
        <div className="grid grid-cols-[1fr_76px] gap-1.5">
          <input type="text" className="vtt-input min-w-0" aria-label={t('vtt.npcNameLabel')} placeholder={t('vtt.npcNamePlaceholder')}
            value={npcName} onChange={(e) => setNpcName(e.target.value)} onKeyDown={onEnterKey(submitNpc)} />
          <input type="number" className="vtt-input min-w-0" aria-label={t('vtt.npcHpLabel')} min={1} max={9999}
            value={npcHp} onChange={(e) => setNpcHp(e.target.value)} onKeyDown={onEnterKey(submitNpc)} />
        </div>
        <button type="button" data-testid="vtt-spawn-npc-btn" className="vtt-btn vtt-btn--secondary w-full" onClick={submitNpc}>{t('vtt.spawnNpcBtn')}</button>
        <h3 className="vtt-label mt-1">{t('vtt.tokenListSection', { count: scene.tokens.length })}</h3>
        {scene.tokens.length === 0 ? (
          <p className="font-mono-tech text-xs text-[var(--ink-muted)]">{t('vtt.tokenListEmpty')}</p>
        ) : (
          <ul className="space-y-1">
            {scene.tokens.map((tok) => (
              <li key={tok.id}>
                <button type="button" aria-pressed={tok.id === selectedToken?.id} onClick={() => onSelectToken(tok.id)}
                  className="vtt-token-row w-full text-left">
                  <span className="truncate font-bold">{tok.name}</span>
                  <span className="flex items-center gap-1 text-[11px]">
                    {tok.hpMax !== undefined && <span>{tok.hpCurrent ?? tok.hpMax}/{tok.hpMax}</span>}
                    {tok.isHidden && <span className="vtt-pill">{t('vtt.hiddenBadge')}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="vtt-section">
        <h2 className="vtt-section-title">{t('vtt.inspectorSection')}</h2>
        {!selectedToken ? (
          <p className="font-mono-tech text-xs text-[var(--ink-muted)]">{t('vtt.inspectorEmpty')}</p>
        ) : (
          <div className="space-y-2">
            <label className="vtt-label">{t('vtt.fieldName')}
              <input type="text" className="vtt-input w-full mt-0.5" value={selectedToken.name}
                onChange={(e) => onUpdateToken(selectedToken.id, { name: e.target.value, label: e.target.value.slice(0, 2).toUpperCase() })} />
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              <label className="vtt-label">{t('vtt.fieldHpCurrent')}
                <input type="number" className="vtt-input w-full mt-0.5" value={selectedToken.hpCurrent ?? 0}
                  onChange={(e) => onUpdateToken(selectedToken.id, { hpCurrent: Number(e.target.value) || 0 })} />
              </label>
              <label className="vtt-label">{t('vtt.fieldHpMax')}
                <input type="number" className="vtt-input w-full mt-0.5" min={0} value={selectedToken.hpMax ?? 0}
                  onChange={(e) => onUpdateToken(selectedToken.id, { hpMax: Math.max(0, Number(e.target.value) || 0) })} />
              </label>
              <label className="vtt-label">{t('vtt.fieldSize')}
                <select className="vtt-input w-full mt-0.5" value={selectedToken.sizeCells}
                  onChange={(e) => onUpdateToken(selectedToken.id, { sizeCells: Number(e.target.value) })}>
                  {[1, 2, 3, 4].map((s) => <option key={s} value={s}>{s}x{s}</option>)}
                </select>
              </label>
            </div>
            <button type="button" data-testid="vtt-toggle-hidden-btn" aria-pressed={selectedToken.isHidden}
              className={`vtt-btn w-full ${selectedToken.isHidden ? 'vtt-btn--active' : 'vtt-btn--secondary'}`}
              onClick={() => onUpdateToken(selectedToken.id, { isHidden: !selectedToken.isHidden })}>{t('vtt.hiddenToggle')}</button>
            <VttTokenConditionsPicker activeConditions={selectedToken.conditions} t={t} onToggle={(cid) => onToggleTokenCondition(selectedToken.id, cid)} />
            <p className="vtt-label" data-testid="vtt-token-coords">{t('vtt.nudgeLabel', { x: Math.round(selectedToken.x), y: Math.round(selectedToken.y) })}</p>
            <div className="vtt-nudge-grid">
              <span />
              {nudges.map(([dir, dx, dy, key, arrow], i) => (
                <React.Fragment key={dir}>
                  <button type="button" data-testid={`vtt-nudge-${dir}`} className="vtt-btn vtt-btn--secondary" aria-label={t(key)} onClick={() => onNudgeToken(selectedToken.id, dx, dy)}>{arrow}</button>
                  {i === 0 && <span />}
                </React.Fragment>
              ))}
            </div>
            <button type="button" data-testid="vtt-delete-token-btn" className="vtt-btn vtt-btn--danger w-full" onClick={() => onDeleteToken(selectedToken.id)}>{t('vtt.deleteTokenBtn')}</button>
          </div>
        )}
      </section>
      <section className="vtt-section">
        <div className="flex items-center justify-between gap-2">
          <h2 className="vtt-section-title">{t('vtt.initiativeSection')}</h2>
          <button type="button" data-testid="vtt-next-turn-btn" aria-disabled={scene.initiative.length === 0} className="vtt-btn vtt-btn--primary" onClick={() => { if (scene.initiative.length > 0) onNextTurn(); }}>{t('vtt.initNextTurnBtn')}</button>
        </div>
        <div className="grid grid-cols-[1fr_68px_auto] gap-1.5">
          <input type="text" className="vtt-input min-w-0" aria-label={t('vtt.initActorLabel')} placeholder={t('vtt.initActorPlaceholder')} value={initName} onChange={(e) => setInitName(e.target.value)} onKeyDown={onEnterKey(submitInit)} />
          <input type="number" className="vtt-input min-w-0" aria-label={t('vtt.initRollLabel')} value={initScore} onChange={(e) => setInitScore(e.target.value)} onKeyDown={onEnterKey(submitInit)} />
          <button type="button" data-testid="vtt-init-add-btn" className="vtt-btn vtt-btn--secondary" onClick={submitInit}>{t('vtt.initAddBtn')}</button>
        </div>
        {selectedToken && (
          <button type="button" data-testid="vtt-init-add-selected-btn" className="vtt-btn vtt-btn--secondary w-full" onClick={() => { const n = Number.parseFloat(initScore); onAddInitiative(selectedToken.name, Number.isFinite(n) ? n : 10, selectedToken.id); }}>{t('vtt.initAddSelectedBtn')}</button>
        )}
        {scene.initiative.length === 0 ? (
          <p className="font-mono-tech text-xs text-[var(--ink-muted)]">{t('vtt.initEmpty')}</p>
        ) : (
          <ol className="space-y-1">
            {scene.initiative.map((entry, idx) => (
              <li key={entry.id} data-testid={`vtt-init-row-${idx}`} data-active={idx === scene.activeTurnIndex ? 'true' : 'false'} className="vtt-init-row">
                <span className="truncate font-bold">{entry.initiative} · {entry.name}</span>
                <span className="flex items-center gap-1">
                  {idx === scene.activeTurnIndex && <span className="vtt-pill">{t('vtt.initActiveBadge')}</span>}
                  <button type="button" className="vtt-btn vtt-btn--secondary" aria-label={t('vtt.initRemoveBtn', { name: entry.name })} onClick={() => onRemoveInitiative(entry.id)}>×</button>
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
      {onUpdateScene && <VttSceneRulesControls scene={scene} canEdit={canManageScene} t={t} onUpdateScene={onUpdateScene} />}
      <section className="vtt-section">
        <h2 className="vtt-section-title">{t('vtt.bgSection')}</h2>
        <div className="flex gap-1.5">
          <input type="url" className="vtt-input flex-1 min-w-0" aria-label={t('vtt.bgUrlLabel')} placeholder={t('vtt.bgUrlPlaceholder')} value={bgUrl} onChange={(e) => setBgUrl(e.target.value)} onKeyDown={onEnterKey(() => onApplyBackgroundUrl(bgUrl))} />
          <button type="button" data-testid="vtt-bg-apply-btn" className="vtt-btn vtt-btn--secondary" onClick={() => onApplyBackgroundUrl(bgUrl)}>{t('vtt.bgApplyBtn')}</button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="vtt-btn vtt-btn--secondary cursor-pointer inline-flex items-center">
            <span>{t('vtt.bgUploadLabel')}</span>
            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) onUploadBackgroundFile(f); e.target.value = ''; }} />
          </label>
          <button type="button" data-testid="vtt-bg-clear-btn" className="vtt-btn vtt-btn--secondary" onClick={onClearBackground}>{t('vtt.bgClearBtn')}</button>
        </div>
        {bgError && <p role="alert" data-testid="vtt-bg-error" className="vtt-alert">{bgError}</p>}
      </section>
    </aside>
  );
};
