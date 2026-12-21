import React from 'react';
import { Minus, Plus } from 'lucide-react';
import type { TranslateFn } from '../../core/i18n';
import {
  adjustNpcWillpower, applyNpcHealthDamage, applyNpcSimpleHpDelta, type StorytellerNpc,
} from '../../core/storytellerNpcs';

export interface NpcSystemCombatBlockProps {
  npc: StorytellerNpc;
  t: TranslateFn;
  onUpdate: (next: StorytellerNpc) => void;
}

const fmtMod = (n: number | undefined): string => {
  const v = typeof n === 'number' && Number.isFinite(n) ? Math.trunc(n) : 0;
  return v >= 0 ? `+${v}` : String(v);
};

export const NpcSystemCombatBlock: React.FC<NpcSystemCombatBlockProps> = ({ npc, t, onUpdate }) => {
  if (npc.systemId === 'dnd5e' || npc.systemId === 'cyberpunk') {
    const curHp = Math.max(0, npc.healthMax - npc.healthAggravated - npc.healthSuperficial);
    const canDecHp = curHp > 0;
    const canIncHp = curHp < npc.healthMax;
    const dnd = npc.systemStats?.dnd5e;
    const cp = npc.systemStats?.cyberpunk;

    return (
      <div className="gm-npc-track flex flex-col gap-2 p-2.5" data-testid={`npc-combat-${npc.systemId}-${npc.id}`}>
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono-tech text-[11px] font-bold uppercase text-[var(--ink-primary)]">{t('storyteller.npc.hpLabel')}</span>
          <div className="flex items-center gap-1">
            <button type="button" data-testid={`npc-hp-dec-${npc.id}`} aria-label={t('storyteller.npc.hpDecAria', { name: npc.name })} aria-disabled={!canDecHp}
              onClick={() => { if (canDecHp) onUpdate(applyNpcSimpleHpDelta(npc, -1)); }} className="gm-npc-stepper min-h-[36px] min-w-[36px]">
              <Minus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <span data-testid={`npc-hp-val-${npc.id}`} className="font-mono-tech text-xs font-bold tabular-nums min-w-[4.5ch] text-center">
              {curHp}/{npc.healthMax}
            </span>
            <button type="button" data-testid={`npc-hp-inc-${npc.id}`} aria-label={t('storyteller.npc.hpIncAria', { name: npc.name })} aria-disabled={!canIncHp}
              onClick={() => { if (canIncHp) onUpdate(applyNpcSimpleHpDelta(npc, 1)); }} className="gm-npc-stepper min-h-[36px] min-w-[36px]">
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--border-subtle)] font-mono-tech text-[10px] font-bold uppercase">
          {npc.systemId === 'dnd5e' ? (
            <>
              <span className="gm-npc-pill">{t('storyteller.npc.acLabel')} {dnd?.ac ?? 10}</span>
              {dnd?.cr && <span className="gm-npc-pill">{t('storyteller.npc.crLabel')} {dnd.cr}</span>}
              <span className="gm-npc-pill">{t('storyteller.npc.initLabel')} {fmtMod(dnd?.initBonus)}</span>
              <span className="gm-npc-pill">{t('storyteller.npc.atkLabel')} {fmtMod(dnd?.attackBonus)}</span>
              {dnd?.damageFormula && <span className="gm-npc-pill">{t('storyteller.npc.dmgLabel')} {dnd.damageFormula}</span>}
            </>
          ) : (
            <>
              <span className="gm-npc-pill">{t('storyteller.npc.spLabel')} {cp?.sp ?? 0}</span>
              <span className="gm-npc-pill">{t('storyteller.npc.refLabel')} {cp?.ref ?? 0}</span>
              <span className="gm-npc-pill">{t('storyteller.npc.combatBaseLabel')} {fmtMod(cp?.combatBase)}</span>
              {cp?.damageFormula && <span className="gm-npc-pill">{t('storyteller.npc.dmgLabel')} {cp.damageFormula}</span>}
            </>
          )}
        </div>
      </div>
    );
  }

  const canDecSup = npc.healthSuperficial > 0, canIncSup = npc.healthAggravated < npc.healthMax;
  const canDecAgg = npc.healthAggravated > 0, canIncAgg = npc.healthAggravated < npc.healthMax;
  const canDecWp = npc.willpowerSuperficial < npc.willpowerMax, canIncWp = npc.willpowerSuperficial > 0;

  return (
    <div className="gm-npc-track flex flex-col gap-2 p-2.5" data-testid={`npc-combat-wod-${npc.id}`}>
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
          <span data-testid={`npc-wp-val-${npc.id}`} className="font-mono-tech text-xs font-bold tabular-nums min-w-[3ch] text-center">
            {npc.willpowerMax - npc.willpowerSuperficial}/{npc.willpowerMax}
          </span>
          <button type="button" data-testid={`npc-wp-inc-${npc.id}`} aria-label={t('storyteller.npc.decWpAria', { name: npc.name })} aria-disabled={!canIncWp}
            onClick={() => { if (canIncWp) onUpdate(adjustNpcWillpower(npc, -1)); }} className="gm-npc-stepper min-h-[36px] min-w-[36px]"><Plus className="w-3.5 h-3.5" aria-hidden="true" /></button>
        </div>
      </div>
    </div>
  );
};
