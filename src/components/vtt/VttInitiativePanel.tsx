import React, { useId, useState } from 'react';
import type { TranslateFn } from '../../core/i18n';
import type { VttScene, VttToken } from '../../core/vtt/types';
import { getVttSystemProfile } from '../../core/vtt/vttSystemRules';

export type RollableInitSystemId = 'dnd5e' | 'cyberpunk' | 'wod-v20';

export interface ContextualInitRoll {
  sides: 10 | 20;
  die: number;
  modifier: number;
  total: number;
}

/** Rolls a single non-exploding initiative die (1d20 for D&D 5e; 1d10 for Cyberpunk RED / WoD V20). */
export function rollContextualInitiative(
  systemId: RollableInitSystemId,
  modifier: number,
  rng: () => number = Math.random,
): ContextualInitRoll {
  const sides = systemId === 'dnd5e' ? 20 : 10;
  const safeMod = Number.isFinite(modifier) ? Math.trunc(modifier) : 0;
  const raw = rng();
  const clamped = Number.isFinite(raw) ? Math.min(0.999999999999, Math.max(0, raw)) : 0;
  const die = Math.floor(clamped * sides) + 1;
  return { sides, die, modifier: safeMod, total: die + safeMod };
}

export interface VttInitiativePanelProps {
  scene: VttScene;
  selectedToken: VttToken | null;
  t: TranslateFn;
  onAddInitiative: (name: string, score: number, tokenId?: string) => void;
  onRemoveInitiative: (entryId: string) => void;
  onNextTurn: () => void;
}

const ROLL_META: Record<RollableInitSystemId, {
  modKey: 'vtt.init.modDnd5e' | 'vtt.init.modCyberpunk' | 'vtt.init.modWodV20';
  btnKey: 'vtt.init.rollDnd5e' | 'vtt.init.rollCyberpunk' | 'vtt.init.rollWodV20';
}> = {
  dnd5e: { modKey: 'vtt.init.modDnd5e', btnKey: 'vtt.init.rollDnd5e' },
  cyberpunk: { modKey: 'vtt.init.modCyberpunk', btnKey: 'vtt.init.rollCyberpunk' },
  'wod-v20': { modKey: 'vtt.init.modWodV20', btnKey: 'vtt.init.rollWodV20' },
};

const onEnterKey = (fn: () => void) => (e: React.KeyboardEvent<HTMLInputElement>) => {
  if (!e.nativeEvent.isComposing && e.keyCode !== 229 && e.key === 'Enter') fn();
};

export const VttInitiativePanel: React.FC<VttInitiativePanelProps> = ({
  scene, selectedToken, t, onAddInitiative, onRemoveInitiative, onNextTurn,
}) => {
  const [initName, setInitName] = useState('');
  const [initScore, setInitScore] = useState('10');
  const [initMod, setInitMod] = useState('0');
  const [lastRoll, setLastRoll] = useState<(ContextualInitRoll & { sceneId: string; systemId: RollableInitSystemId }) | null>(null);
  const actorId = useId();
  const scoreId = useId();
  const modId = useId();

  const profile = getVttSystemProfile(scene.systemId);
  const rollSystem: RollableInitSystemId | null =
    scene.systemId === 'dnd5e' || scene.systemId === 'cyberpunk' || scene.systemId === 'wod-v20'
      ? scene.systemId
      : null;

  const submitInit = () => {
    const score = Number.parseFloat(initScore);
    if (!initName.trim() || !Number.isFinite(score)) return;
    onAddInitiative(initName.trim(), score);
    setInitName('');
  };

  const handleQuickRoll = (sys: RollableInitSystemId) => {
    const rawMod = initMod.trim() === '' ? 0 : Number(initMod);
    const res = rollContextualInitiative(sys, Number.isFinite(rawMod) ? Math.trunc(rawMod) : 0);
    setInitScore(String(res.total));
    setLastRoll({ ...res, sceneId: scene.id, systemId: sys });
    const typed = initName.trim();
    if (typed) {
      onAddInitiative(typed, res.total);
      setInitName('');
    } else if (selectedToken) {
      onAddInitiative(selectedToken.name, res.total, selectedToken.id);
    }
  };

  return (
    <section className="vtt-section">
      <div className="flex items-center justify-between gap-2">
        <h2 className="vtt-section-title">{t('vtt.initiativeSection')}</h2>
        <button type="button" data-testid="vtt-next-turn-btn" aria-disabled={scene.initiative.length === 0}
          className="vtt-btn vtt-btn--primary"
          onClick={() => { if (scene.initiative.length > 0) onNextTurn(); }}>
          {t('vtt.initNextTurnBtn')}
        </button>
      </div>

      {profile.initiativeMode === 'narrative' && (
        <div role="note" data-testid="vtt-init-v5-notice"
          className="border border-[var(--border-color)] rounded-[var(--radius-card)] bg-[var(--bg-card)] p-2 space-y-0.5">
          <p className="vtt-label text-[var(--accent-wine)]">{t('vtt.init.v5NoticeTitle')}</p>
          <p className="font-mono-tech text-[11px] text-[var(--ink-muted)]">{t('vtt.init.v5NoticeBody')}</p>
        </div>
      )}

      {rollSystem && (
        <div data-testid="vtt-init-quick-roll" className="space-y-1">
          <div className="grid grid-cols-[minmax(96px,112px)_minmax(0,1fr)] gap-1.5 items-end">
            <div className="min-w-0">
              <label htmlFor={modId} className="vtt-label mb-0.5 truncate">{t(ROLL_META[rollSystem].modKey)}</label>
              <input id={modId} type="number" data-testid="vtt-init-mod-input" className="vtt-input w-full min-w-0"
                value={initMod} onChange={(e) => setInitMod(e.target.value)} onKeyDown={onEnterKey(() => handleQuickRoll(rollSystem))} />
            </div>
            <button type="button" data-testid="vtt-init-roll-btn" className="vtt-btn vtt-btn--secondary w-full"
              onClick={() => handleQuickRoll(rollSystem)}>
              {t(ROLL_META[rollSystem].btnKey)}
            </button>
          </div>
          {rollSystem === 'cyberpunk' && (
            <p data-testid="vtt-init-rule-hint" className="font-mono-tech text-[11px] text-[var(--ink-muted)]">
              {t('vtt.init.cyberpunkNoExplodeHint')}
            </p>
          )}
          {lastRoll && lastRoll.sceneId === scene.id && lastRoll.systemId === rollSystem && (
            <p role="status" data-testid="vtt-init-roll-result" className="font-mono-tech text-[11px] text-[var(--text-primary)]">
              {t('vtt.init.rollResult', {
                sides: lastRoll.sides,
                die: lastRoll.die,
                signedMod: lastRoll.modifier >= 0 ? `+ ${lastRoll.modifier}` : `- ${Math.abs(lastRoll.modifier)}`,
                total: lastRoll.total,
              })}
            </p>
          )}
        </div>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)_72px_auto] gap-1.5 items-end">
        <div className="min-w-0">
          <label htmlFor={actorId} className="vtt-label mb-0.5 truncate">{t('vtt.initActorLabel')}</label>
          <input id={actorId} type="text" maxLength={120} className="vtt-input w-full min-w-0" placeholder={t('vtt.initActorPlaceholder')}
            value={initName} onChange={(e) => setInitName(e.target.value)} onKeyDown={onEnterKey(submitInit)} />
        </div>
        <div className="min-w-0">
          <label htmlFor={scoreId} className="vtt-label mb-0.5 truncate">{t('vtt.initRollLabel')}</label>
          <input id={scoreId} type="number" className="vtt-input w-full min-w-0"
            value={initScore} onChange={(e) => setInitScore(e.target.value)} onKeyDown={onEnterKey(submitInit)} />
        </div>
        <button type="button" data-testid="vtt-init-add-btn" className="vtt-btn vtt-btn--secondary" onClick={submitInit}>
          {t('vtt.initAddBtn')}
        </button>
      </div>

      {selectedToken && (
        <button type="button" data-testid="vtt-init-add-selected-btn" className="vtt-btn vtt-btn--secondary w-full"
          onClick={() => {
            const n = Number.parseFloat(initScore);
            onAddInitiative(selectedToken.name, Number.isFinite(n) ? n : 10, selectedToken.id);
          }}>
          {t('vtt.initAddSelectedBtn')}
        </button>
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
                <button type="button" className="vtt-btn vtt-btn--secondary" aria-label={t('vtt.initRemoveBtn', { name: entry.name })}
                  onClick={() => onRemoveInitiative(entry.id)}>×</button>
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
};
