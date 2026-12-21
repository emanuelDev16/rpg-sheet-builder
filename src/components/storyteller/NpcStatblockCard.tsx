import React, { useState } from 'react';
import { ChevronDown, Dices, MapPin, Pencil, Trash2 } from 'lucide-react';
import type { TranslateFn, TranslationKey } from '../../core/i18n';
import { nowIsoUtc } from '../../core/sheetTypes';
import { isValidDamageFormula } from '../../core/storytellerNpcRolls';
import {
  maxHealthForSystem, STORYTELLER_NPC_MAX_NOTES, STORYTELLER_NPC_MAX_POWERS, STORYTELLER_NPC_TEMPLATES, type StorytellerNpc,
} from '../../core/storytellerNpcs';
import { NpcSystemCombatBlock, resolveNpcCombatMode } from './NpcSystemCombatBlock';

export type NpcPoolKind = 'physical' | 'social' | 'mental';

export interface NpcStatblockCardProps {
  npc: StorytellerNpc; ruleVariant?: string; t: TranslateFn;
  onUpdate: (next: StorytellerNpc) => void; onDelete: (id: string) => void;
  onRollPool: (npc: StorytellerNpc, kind: NpcPoolKind) => void;
  onSendToVtt: (npc: StorytellerNpc) => void; sendingVtt?: boolean;
}

const WOD_FIELDS = [
  ['physicalPool', 'storyteller.npc.fieldPhysical', 1, 15], ['socialPool', 'storyteller.npc.fieldSocial', 1, 15],
  ['mentalPool', 'storyteller.npc.fieldMental', 1, 15], ['difficulty', 'storyteller.npc.fieldDiff', 1, 10],
  ['healthMax', 'storyteller.npc.fieldHealthMax', 1, 20], ['willpowerMax', 'storyteller.npc.fieldWpMax', 1, 15],
] as const;
const clamp = (v: number, min: number, max: number) => (Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : min);
const makeDraft = (n: StorytellerNpc) => ({
  name: n.name, physicalPool: n.physicalPool, socialPool: n.socialPool, mentalPool: n.mentalPool,
  difficulty: n.difficulty, healthMax: n.healthMax, willpowerMax: n.willpowerMax,
  ac: n.systemStats?.dnd5e?.ac ?? 10, cr: n.systemStats?.dnd5e?.cr ?? '',
  initBonus: n.systemStats?.dnd5e?.initBonus ?? 0, attackBonus: n.systemStats?.dnd5e?.attackBonus ?? 0,
  sp: n.systemStats?.cyberpunk?.sp ?? 0, ref: n.systemStats?.cyberpunk?.ref ?? 5, combatBase: n.systemStats?.cyberpunk?.combatBase ?? 10,
  damageFormula: n.systemId === 'dnd5e' ? (n.systemStats?.dnd5e?.damageFormula ?? '') : (n.systemStats?.cyberpunk?.damageFormula ?? ''),
  powers: n.powers.join(', '), notes: n.notes,
});
type DraftNumKey = 'physicalPool' | 'socialPool' | 'mentalPool' | 'difficulty' | 'healthMax' | 'willpowerMax' | 'ac' | 'initBonus' | 'attackBonus' | 'sp' | 'ref' | 'combatBase';
const getRollButtons = (npc: StorytellerNpc, isCombat: boolean, t: TranslateFn): Array<{ kind: NpcPoolKind; label: string }> => (
  isCombat
    ? [{ kind: 'physical', label: t('storyteller.npc.rollAttack') }, { kind: 'social', label: t('storyteller.npc.rollInitiative') }, { kind: 'mental', label: t('storyteller.npc.rollDamage') }]
    : [{ kind: 'physical', label: t('storyteller.npc.rollPhysical', { pool: npc.physicalPool }) }, { kind: 'social', label: t('storyteller.npc.rollSocial', { pool: npc.socialPool }) }, { kind: 'mental', label: t('storyteller.npc.rollMental', { pool: npc.mentalPool }) }]
);

export const NpcStatblockCard: React.FC<NpcStatblockCardProps> = ({ npc, ruleVariant, t, onUpdate, onDelete, onRollPool, onSendToVtt, sendingVtt = false }) => {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => makeDraft(npc));
  const mode = resolveNpcCombatMode(npc.systemId, ruleVariant);
  const isCombat = mode === 'dnd5e' || mode === 'cyberpunk';
  const maxHpCap = maxHealthForSystem(npc.systemId);
  const archetypeLabelKey = STORYTELLER_NPC_TEMPLATES.find((tpl) => tpl.archetype === npc.archetype)?.labelKey ?? 'storyteller.npc.archetype.custom';

  const commitEdit = () => {
    const healthMax = clamp(draft.healthMax, 1, maxHpCap), healthAggravated = Math.min(npc.healthAggravated, healthMax);
    const rawDmg = draft.damageFormula.trim();
    const prevDmg = mode === 'dnd5e' ? npc.systemStats?.dnd5e?.damageFormula : npc.systemStats?.cyberpunk?.damageFormula;
    const validDmg = isValidDamageFormula(rawDmg) ? rawDmg : (rawDmg && isValidDamageFormula(prevDmg) ? prevDmg : undefined);
    const systemStats = mode === 'dnd5e'
      ? { ...npc.systemStats, dnd5e: { ac: clamp(draft.ac, 1, 30), ...(draft.cr.trim() ? { cr: draft.cr.trim().slice(0, 8) } : {}), initBonus: clamp(draft.initBonus, -10, 20), attackBonus: clamp(draft.attackBonus, -5, 20), ...(validDmg ? { damageFormula: validDmg } : {}) } }
      : mode === 'cyberpunk'
        ? { ...npc.systemStats, cyberpunk: { ref: clamp(draft.ref, 1, 10), sp: clamp(draft.sp, 0, 30), combatBase: clamp(draft.combatBase, 1, 25), ...(validDmg ? { damageFormula: validDmg } : {}) } }
        : npc.systemStats;
    const willpowerMax = clamp(draft.willpowerMax, 1, 15);
    onUpdate({
      ...npc, name: draft.name.trim().slice(0, 80) || npc.name,
      physicalPool: clamp(draft.physicalPool, 1, 15), socialPool: clamp(draft.socialPool, 1, 15),
      mentalPool: clamp(draft.mentalPool, 1, 15), difficulty: clamp(draft.difficulty, 1, 10),
      healthMax, healthAggravated, healthSuperficial: Math.min(npc.healthSuperficial, healthMax - healthAggravated),
      willpowerMax, willpowerSuperficial: Math.min(npc.willpowerSuperficial, willpowerMax),
      powers: draft.powers.split(',').map((s) => s.trim().slice(0, 80)).filter(Boolean).slice(0, STORYTELLER_NPC_MAX_POWERS),
      notes: draft.notes.slice(0, STORYTELLER_NPC_MAX_NOTES), ...(systemStats ? { systemStats } : {}), updatedAt: nowIsoUtc(),
    });
    setEditing(false);
  };

  const onEditKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter') { e.preventDefault(); commitEdit(); }
  };
  const numInput = (key: DraftNumKey, label: string, min: number, max: number) => (
    <div key={key} className="flex flex-col gap-0.5">
      <label htmlFor={`npc-${key}-${npc.id}`} className="gm-npc-field-label">{label}</label>
      <input id={`npc-${key}-${npc.id}`} type="number" min={min} max={max} value={draft[key]} onKeyDown={onEditKeyDown}
        onChange={(e) => setDraft((d) => ({ ...d, [key]: Number(e.target.value) }))} className="gm-npc-input mobile-touch-input w-full min-h-[36px]" />
    </div>
  );
  const txtInput = (id: string, key: 'name' | 'cr' | 'damageFormula' | 'powers', label: string, maxLength?: number) => (
    <div className="flex flex-col gap-0.5">
      <label htmlFor={id} className="gm-npc-field-label">{label}</label>
      <input id={id} type="text" maxLength={maxLength} value={draft[key]} onKeyDown={onEditKeyDown}
        onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))} className="gm-npc-input mobile-touch-input w-full min-h-[36px]" />
    </div>
  );
  const pools = getRollButtons(npc, isCombat, t);

  return (
    <article data-testid={`npc-card-${npc.id}`} className="gm-npc-card flex flex-col gap-3 p-3.5">
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 mb-1">
            <span className="gm-npc-pill">{t(archetypeLabelKey as TranslationKey)}</span>
            <span className="gm-npc-pill">{t((npc.systemId === 'generic' ? 'vtt.rules.system.generic' : `vtt.rules.system.${mode}`) as TranslationKey)}</span>
            {!isCombat && <span className="gm-npc-pill">{t('storyteller.npc.diffBadge', { diff: npc.difficulty })}</span>}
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
          {txtInput(`npc-name-${npc.id}`, 'name', t('storyteller.npc.fieldName'), 80)}
          <div className="grid grid-cols-3 gap-1.5">
            {isCombat ? (
              <>
                {numInput('healthMax', t('storyteller.npc.hpLabel'), 1, maxHpCap)}
                {mode === 'dnd5e' ? (
                  <>
                    {numInput('ac', t('storyteller.npc.acLabel'), 1, 30)}
                    {txtInput(`npc-cr-${npc.id}`, 'cr', t('storyteller.npc.crLabel'), 8)}
                    {numInput('attackBonus', t('storyteller.npc.atkLabel'), -5, 20)}
                    {numInput('initBonus', t('storyteller.npc.initLabel'), -10, 20)}
                  </>
                ) : (
                  <>{numInput('sp', t('vtt.badge.sp'), 0, 30)}{numInput('ref', t('storyteller.npc.refLabel'), 1, 10)}{numInput('combatBase', t('storyteller.npc.combatBaseLabel'), 1, 25)}</>
                )}
                {txtInput(`npc-dmg-${npc.id}`, 'damageFormula', t('storyteller.npc.dmgLabel'), 24)}
              </>
            ) : WOD_FIELDS.map(([key, labelKey, min, max]) => numInput(key, t(labelKey), min, key === 'healthMax' ? maxHpCap : max))}
          </div>
          {txtInput(`npc-powers-${npc.id}`, 'powers', t('storyteller.npc.fieldPowers'))}
          <div className="flex flex-col gap-0.5">
            <label htmlFor={`npc-notes-${npc.id}`} className="gm-npc-field-label">{t('storyteller.npc.fieldNotes')}</label>
            <textarea id={`npc-notes-${npc.id}`} rows={2} maxLength={STORYTELLER_NPC_MAX_NOTES} value={draft.notes}
              onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))} className="gm-npc-textarea mobile-touch-input w-full" />
          </div>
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
          <NpcSystemCombatBlock npc={npc} ruleVariant={ruleVariant} t={t} onUpdate={onUpdate} />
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
