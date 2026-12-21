import React from 'react';
import { Minus, Plus } from 'lucide-react';
import type { TranslateFn } from '../../core/i18n';
import {
  adjustNpcWillpower,
  applyNpcHealthDamage,
  applyNpcSimpleHpDelta,
  type StorytellerNpc,
} from '../../core/storytellerNpcs';

export type NpcCombatMode = 'dnd5e' | 'cyberpunk' | 'wod-v20' | 'wod-v5';

export interface NpcSystemCombatBlockProps {
  npc: StorytellerNpc;
  ruleVariant?: string;
  t: TranslateFn;
  onUpdate: (next: StorytellerNpc) => void;
}

const V20_VARIANTS = new Set(['storyteller-v20', 'storyteller_v20', 'wod-v20']);

export function resolveNpcCombatMode(systemId?: string, ruleVariant?: string): NpcCombatMode {
  const sys = typeof systemId === 'string' ? systemId.trim().toLowerCase() : '';
  if (sys === 'dnd5e' || sys === 'cyberpunk' || sys === 'wod-v20' || sys === 'wod-v5') return sys;
  const variant = typeof ruleVariant === 'string' ? ruleVariant.trim().toLowerCase() : '';
  return V20_VARIANTS.has(variant) ? 'wod-v20' : 'wod-v5';
}

const signed = (v: number): string => (v >= 0 ? `+${v}` : `${v}`);

export const NpcSystemCombatBlock: React.FC<NpcSystemCombatBlockProps> = ({ npc, ruleVariant, t, onUpdate }) => {
  const mode = resolveNpcCombatMode(npc.systemId, ruleVariant);

  if (mode === 'dnd5e' || mode === 'cyberpunk') {
    const hpCur = Math.max(0, npc.healthMax - npc.healthAggravated - npc.healthSuperficial);
    const canDecHp = hpCur > 0;
    const canIncHp = hpCur < npc.healthMax;
    const dnd = npc.systemStats?.dnd5e;
    const cp = npc.systemStats?.cyberpunk;

    return (
      <div data-testid={`npc-combat-block-${npc.id}`} data-combat-mode={mode} className="gm-npc-track flex flex-col gap-2 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono-tech text-[11px] font-bold uppercase text-[var(--ink-primary)]">{t('storyteller.npc.hpLabel')}</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              data-testid={`npc-hp-dec-${npc.id}`}
              aria-label={t('storyteller.npc.hpDecAria', { name: npc.name })}
              aria-disabled={!canDecHp}
              onClick={() => { if (canDecHp) onUpdate(applyNpcSimpleHpDelta(npc, -1)); }}
              className="gm-npc-stepper min-h-[36px] min-w-[36px]"
            >
              <Minus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <span data-testid={`npc-hp-val-${npc.id}`} className="font-mono-tech text-xs font-bold tabular-nums min-w-[4ch] text-center">
              {hpCur}/{npc.healthMax}
            </span>
            <button
              type="button"
              data-testid={`npc-hp-inc-${npc.id}`}
              aria-label={t('storyteller.npc.hpIncAria', { name: npc.name })}
              aria-disabled={!canIncHp}
              onClick={() => { if (canIncHp) onUpdate(applyNpcSimpleHpDelta(npc, 1)); }}
              className="gm-npc-stepper min-h-[36px] min-w-[36px]"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--border-subtle)]">
          {mode === 'dnd5e' ? (
            <>
              <span className="gm-npc-pill">{t('storyteller.npc.acLabel')} {dnd?.ac ?? 10}</span>
              {dnd?.cr && <span className="gm-npc-pill">{t('storyteller.npc.crLabel')} {dnd.cr}</span>}
              <span className="gm-npc-pill">{t('storyteller.npc.atkLabel')} {signed(dnd?.attackBonus ?? 0)}</span>
              <span className="gm-npc-pill">{t('storyteller.npc.initLabel')} {signed(dnd?.initBonus ?? 0)}</span>
              <span className="gm-npc-pill">{t('storyteller.npc.dmgLabel')} {dnd?.damageFormula ?? '1d4'}</span>
            </>
          ) : (
            <>
              <span className="gm-npc-pill">{t('vtt.badge.sp')} {cp?.sp ?? 0}</span>
              <span className="gm-npc-pill">{t('storyteller.npc.refLabel')} {cp?.ref ?? 5}</span>
              <span className="gm-npc-pill">{t('storyteller.npc.combatBaseLabel')} {cp?.combatBase ?? 10}</span>
              <span className="gm-npc-pill">{t('storyteller.npc.dmgLabel')} {cp?.damageFormula ?? '2d6'}</span>
            </>
          )}
        </div>
      </div>
    );
  }

  const canDecSup = npc.healthSuperficial > 0;
  const canIncSup = npc.healthAggravated < npc.healthMax;
  const canDecAgg = npc.healthAggravated > 0;
  const canIncAgg = npc.healthAggravated < npc.healthMax;
  const canDecWp = npc.willpowerSuperficial < npc.willpowerMax;
  const canIncWp = npc.willpowerSuperficial > 0;

  return (
    <div data-testid={`npc-combat-block-${npc.id}`} data-combat-mode={mode} className="gm-npc-track flex flex-col gap-2 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono-tech text-[11px] font-bold uppercase text-[var(--ink-primary)]">{t('storyteller.npc.healthLabel')}</span>
        {npc.healthMax > 20 ? (
          <span data-testid={`npc-hp-val-${npc.id}`} className="font-mono-tech text-xs font-bold tabular-nums">
            {Math.max(0, npc.healthMax - npc.healthAggravated - npc.healthSuperficial)}/{npc.healthMax}
          </span>
        ) : (
          <div className="flex items-center gap-1" aria-hidden="true">
            {Array.from({ length: npc.healthMax }, (_, i) => (
              <span key={i} className={`gm-npc-pip ${i < npc.healthAggravated ? 'gm-npc-pip--agg' : i < npc.healthAggravated + npc.healthSuperficial ? 'gm-npc-pip--sup' : 'gm-npc-pip--ok'}`} />
            ))}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <span className="font-mono-tech text-[10px] font-bold text-[var(--ink-secondary)]">{t('storyteller.npc.supShort')}</span>
          <button type="button" data-testid={`npc-hp-sup-dec-${npc.id}`} aria-label={t('storyteller.npc.decSupAria', { name: npc.name })} aria-disabled={!canDecSup}
            onClick={() => { if (canDecSup) onUpdate(applyNpcHealthDamage(npc, 'superficial', -1)); }} className="gm-npc-stepper min-h-[36px] min-w-[36px]"><Minus className="w-3.5 h-3.5" aria-hidden="true" /></button>
          <span data-testid={`npc-hp-sup-val-${npc.id}`} className="font-mono-tech text-xs font-bold tabular-nums min-w-[1.5ch] text-center">{npc.healthSuperficial}</span>
          <button type="button" data-testid={`npc-hp-sup-inc-${npc.id}`} aria-label={t('storyteller.npc.incSupAria', { name: npc.name })} aria-disabled={!canIncSup}
            onClick={() => { if (canIncSup) onUpdate(applyNpcHealthDamage(npc, 'superficial', 1)); }} className="gm-npc-stepper min-h-[36px] min-w-[36px]"><Plus className="w-3.5 h-3.5" aria-hidden="true" /></button>
        </div>
        <div className="flex items-center gap-1">
          <span className="font-mono-tech text-[10px] font-bold text-[var(--accent-danger)]">{t('storyteller.npc.aggShort')}</span>
          <button type="button" data-testid={`npc-hp-agg-dec-${npc.id}`} aria-label={t('storyteller.npc.decAggAria', { name: npc.name })} aria-disabled={!canDecAgg}
            onClick={() => { if (canDecAgg) onUpdate(applyNpcHealthDamage(npc, 'aggravated', -1)); }} className="gm-npc-stepper min-h-[36px] min-w-[36px]"><Minus className="w-3.5 h-3.5" aria-hidden="true" /></button>
          <span data-testid={`npc-hp-agg-val-${npc.id}`} className="font-mono-tech text-xs font-bold tabular-nums min-w-[1.5ch] text-center">{npc.healthAggravated}</span>
          <button type="button" data-testid={`npc-hp-agg-inc-${npc.id}`} aria-label={t('storyteller.npc.incAggAria', { name: npc.name })} aria-disabled={!canIncAgg}
            onClick={() => { if (canIncAgg) onUpdate(applyNpcHealthDamage(npc, 'aggravated', 1)); }} className="gm-npc-stepper min-h-[36px] min-w-[36px]"><Plus className="w-3.5 h-3.5" aria-hidden="true" /></button>
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border-subtle)]">
        <span className="font-mono-tech text-[11px] font-bold uppercase text-[var(--ink-primary)]">{t('storyteller.npc.willpowerLabel')}</span>
        <div className="flex items-center gap-1">
          <button type="button" data-testid={`npc-wp-dec-${npc.id}`} aria-label={t('storyteller.npc.incWpAria', { name: npc.name })} aria-disabled={!canDecWp}
            onClick={() => { if (canDecWp) onUpdate(adjustNpcWillpower(npc, 1)); }} className="gm-npc-stepper min-h-[36px] min-w-[36px]"><Minus className="w-3.5 h-3.5" aria-hidden="true" /></button>
          <span data-testid={`npc-wp-val-${npc.id}`} className="font-mono-tech text-xs font-bold tabular-nums min-w-[3ch] text-center">{npc.willpowerMax - npc.willpowerSuperficial}/{npc.willpowerMax}</span>
          <button type="button" data-testid={`npc-wp-inc-${npc.id}`} aria-label={t('storyteller.npc.decWpAria', { name: npc.name })} aria-disabled={!canIncWp}
            onClick={() => { if (canIncWp) onUpdate(adjustNpcWillpower(npc, -1)); }} className="gm-npc-stepper min-h-[36px] min-w-[36px]"><Plus className="w-3.5 h-3.5" aria-hidden="true" /></button>
        </div>
      </div>
    </div>
  );
};
