import React, { useState } from 'react';
import { ChevronDown, Dices, MapPin, Minus, Pencil, Plus, Trash2 } from 'lucide-react';
import type { TranslateFn, TranslationKey } from '../../core/i18n';
import { nowIsoUtc } from '../../core/sheetTypes';
import {
  adjustNpcWillpower, applyNpcHealthDamage, maxHealthForSystem, STORYTELLER_NPC_MAX_NOTES, STORYTELLER_NPC_MAX_POWERS, STORYTELLER_NPC_TEMPLATES, type StorytellerNpc,
} from '../../core/storytellerNpcs';

export type NpcPoolKind = 'physical' | 'social' | 'mental';

export interface NpcStatblockCardProps {
  npc: StorytellerNpc;
  t: TranslateFn;
  onUpdate: (next: StorytellerNpc) => void;
  onDelete: (id: string) => void;
  onRollPool: (npc: StorytellerNpc, kind: NpcPoolKind) => void;
  onSendToVtt: (npc: StorytellerNpc) => void;
  sendingVtt?: boolean;
}

const EDIT_NUM_FIELDS = [
  ['physicalPool', 'storyteller.npc.fieldPhysical', 1, 15], ['socialPool', 'storyteller.npc.fieldSocial', 1, 15],
  ['mentalPool', 'storyteller.npc.fieldMental', 1, 15], ['difficulty', 'storyteller.npc.fieldDiff', 1, 10],
  ['healthMax', 'storyteller.npc.fieldHealthMax', 1, 20], ['willpowerMax', 'storyteller.npc.fieldWpMax', 1, 15],
] as const;

const clamp = (v: number, min: number, max: number) => (Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : min);
const makeDraft = (n: StorytellerNpc) => ({
  name: n.name, physicalPool: n.physicalPool, socialPool: n.socialPool, mentalPool: n.mentalPool,
  difficulty: n.difficulty, healthMax: n.healthMax, willpowerMax: n.willpowerMax, powers: n.powers.join(', '), notes: n.notes,
});

export const NpcStatblockCard: React.FC<NpcStatblockCardProps> = ({ npc, t, onUpdate, onDelete, onRollPool, onSendToVtt, sendingVtt = false }) => {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => makeDraft(npc));
  const maxHpCap = maxHealthForSystem(npc.systemId);
  const archetypeLabelKey = STORYTELLER_NPC_TEMPLATES.find((tpl) => tpl.archetype === npc.archetype)?.labelKey ?? 'storyteller.npc.archetype.custom';

  const commitEdit = () => {
    const healthMax = clamp(draft.healthMax, 1, maxHpCap), healthAggravated = Math.min(npc.healthAggravated, healthMax);
    const willpowerMax = clamp(draft.willpowerMax, 1, 15);
    onUpdate({
      ...npc,
      name: draft.name.trim().slice(0, 80) || npc.name,
      physicalPool: clamp(draft.physicalPool, 1, 15), socialPool: clamp(draft.socialPool, 1, 15),
      mentalPool: clamp(draft.mentalPool, 1, 15), difficulty: clamp(draft.difficulty, 1, 10),
      healthMax, healthAggravated, healthSuperficial: Math.min(npc.healthSuperficial, healthMax - healthAggravated),
      willpowerMax, willpowerSuperficial: Math.min(npc.willpowerSuperficial, willpowerMax),
      powers: draft.powers.split(',').map((s) => s.trim().slice(0, 80)).filter(Boolean).slice(0, STORYTELLER_NPC_MAX_POWERS),
      notes: draft.notes.slice(0, STORYTELLER_NPC_MAX_NOTES), updatedAt: nowIsoUtc(),
    });
    setEditing(false);
  };

  const onEditKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter') { e.preventDefault(); commitEdit(); }
  };

  const pools: Array<{ kind: NpcPoolKind; label: string }> = [
    { kind: 'physical', label: t('storyteller.npc.rollPhysical', { pool: npc.physicalPool }) },
    { kind: 'social', label: t('storyteller.npc.rollSocial', { pool: npc.socialPool }) },
    { kind: 'mental', label: t('storyteller.npc.rollMental', { pool: npc.mentalPool }) },
  ];
  const canDecSup = npc.healthSuperficial > 0, canIncSup = npc.healthAggravated < npc.healthMax;
  const canDecAgg = npc.healthAggravated > 0, canIncAgg = npc.healthAggravated < npc.healthMax;
  const canDecWp = npc.willpowerSuperficial < npc.willpowerMax, canIncWp = npc.willpowerSuperficial > 0;

  return (
    <article data-testid={`npc-card-${npc.id}`} className="gm-npc-card flex flex-col gap-3 p-3.5">
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 mb-1">
            <span className="gm-npc-pill">{t(archetypeLabelKey as TranslationKey)}</span>
            <span className="gm-npc-pill">{t('storyteller.npc.diffBadge', { diff: npc.difficulty })}</span>
          </div>
          <h3 className="font-display text-base font-extrabold uppercase tracking-wide text-[var(--ink-primary)] break-words">{npc.name}</h3>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button type="button" data-testid={`npc-edit-${npc.id}`} onClick={() => { if (!editing) setDraft(makeDraft(npc)); setEditing((v) => !v); }}
            aria-label={`${t('storyteller.npc.editBtn')} ${npc.name}`} className="gm-npc-btn gm-npc-btn--secondary min-h-[36px] px-2"><Pencil className="w-3.5 h-3.5" aria-hidden="true" /></button>
          <button type="button" data-testid={`npc-delete-${npc.id}`} onClick={() => onDelete(npc.id)}
            aria-label={`${t('storyteller.npc.deleteBtn')} ${npc.name}`} className="gm-npc-btn gm-npc-btn--danger min-h-[36px] px-2"><Trash2 className="w-3.5 h-3.5" aria-hidden="true" /></button>
        </div>
      </header>
      {editing ? (
        <div className="gm-npc-edit-panel flex flex-col gap-2 p-2.5">
          <label className="gm-npc-field-label">{t('storyteller.npc.fieldName')}
            <input type="text" maxLength={80} value={draft.name} onKeyDown={onEditKeyDown} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} className="gm-npc-input mobile-touch-input w-full min-h-[36px]" /></label>
          <div className="grid grid-cols-3 gap-1.5">
            {EDIT_NUM_FIELDS.map(([key, labelKey, min, max]) => (
              <label key={key} className="gm-npc-field-label">{t(labelKey)}
                <input type="number" min={min} max={key === 'healthMax' ? maxHpCap : max} value={draft[key]} onKeyDown={onEditKeyDown} onChange={(e) => setDraft((d) => ({ ...d, [key]: Number(e.target.value) }))} className="gm-npc-input mobile-touch-input w-full min-h-[36px]" /></label>
            ))}
          </div>
          <label className="gm-npc-field-label">{t('storyteller.npc.fieldPowers')}
            <input type="text" value={draft.powers} onKeyDown={onEditKeyDown} onChange={(e) => setDraft((d) => ({ ...d, powers: e.target.value }))} className="gm-npc-input mobile-touch-input w-full min-h-[36px]" /></label>
          <label className="gm-npc-field-label">{t('storyteller.npc.fieldNotes')}
            <textarea rows={2} maxLength={STORYTELLER_NPC_MAX_NOTES} value={draft.notes} onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))} className="gm-npc-textarea mobile-touch-input w-full" /></label>
          <div className="flex justify-end gap-1.5">
            <button type="button" onClick={() => setEditing(false)} className="gm-npc-btn gm-npc-btn--secondary min-h-[36px] px-3">{t('storyteller.npc.cancelBtn')}</button>
            <button type="button" data-testid={`npc-save-${npc.id}`} onClick={commitEdit} className="gm-npc-btn gm-npc-btn--active min-h-[36px] px-3">{t('storyteller.npc.saveBtn')}</button>
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-1.5">
            {pools.map((p) => (
              <button key={p.kind} type="button" data-testid={`npc-roll-${p.kind}-${npc.id}`} aria-label={t('storyteller.npc.rollAria', { label: p.label, name: npc.name })}
                onClick={() => onRollPool(npc, p.kind)} className="gm-npc-btn gm-npc-btn--roll min-h-[36px] px-1.5 flex items-center justify-center gap-1">
                <Dices className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{p.label}</span>
              </button>
            ))}
          </div>
          <div className="gm-npc-track flex flex-col gap-2 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-tech text-[11px] font-bold uppercase text-[var(--ink-primary)]">{t('storyteller.npc.healthLabel')}</span>
              {npc.healthMax > 20 ? (
                <span data-testid={`npc-hp-val-${npc.id}`} className="font-mono-tech text-xs font-bold tabular-nums">{Math.max(0, npc.healthMax - npc.healthAggravated - npc.healthSuperficial)}/{npc.healthMax}</span>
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
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" data-testid={`npc-details-toggle-${npc.id}`} aria-expanded={detailsOpen} onClick={() => setDetailsOpen((v) => !v)}
              className="gm-npc-btn gm-npc-btn--secondary min-h-[36px] px-2.5 flex items-center gap-1">
              <span>{t('storyteller.npc.detailsToggle')}</span><ChevronDown className={`w-3.5 h-3.5 ${detailsOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
            <button type="button" data-testid={`npc-send-vtt-${npc.id}`} aria-disabled={sendingVtt} onClick={() => { if (!sendingVtt) onSendToVtt(npc); }}
              className="gm-npc-btn gm-npc-btn--active min-h-[36px] px-2.5 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5" aria-hidden="true" /><span>{t('storyteller.npc.sendVttBtn')}</span>
            </button>
          </div>
          {detailsOpen && (
            <div data-testid={`npc-details-${npc.id}`} className="gm-npc-details flex flex-col gap-1.5 p-2.5">
              <div className="flex flex-wrap gap-1">
                {npc.powers.length > 0 ? npc.powers.map((pow, idx) => <span key={`${pow}-${idx}`} className="gm-npc-pill">{pow}</span>)
                  : <span className="font-mono-tech text-[11px] text-[var(--ink-muted)]">{t('storyteller.npc.noPowers')}</span>}
              </div>
              {npc.notes.trim().length > 0 && <p className="text-xs text-[var(--ink-secondary)] whitespace-pre-wrap break-words">{npc.notes}</p>}
            </div>
          )}
        </>
      )}
    </article>
  );
};
