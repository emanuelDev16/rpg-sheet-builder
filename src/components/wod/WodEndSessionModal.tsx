import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Minus, Moon, Plus, X } from 'lucide-react';
import type { TranslateFn } from '../../core/i18n';
import type { CharacterSheetState } from '../../core/sheetModel';
import { buildEndOfSessionPlan, type EndOfSessionOptions } from '../../core/wodSessionEnd';
import { useFocusTrap } from '../../utils/useFocusTrap';

export interface WodEndSessionModalProps {
  isOpen: boolean;
  sheet: CharacterSheetState;
  t: TranslateFn;
  onClose: () => void;
  onConfirm: (options: EndOfSessionOptions) => void;
}

export const WodEndSessionModal: React.FC<WodEndSessionModalProps> = ({ isOpen, sheet, t, onClose, onConfirm }) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const confirmBtnRef = useRef<HTMLButtonElement>(null);
  const overlayPointerRef = useRef(false);
  const titleId = useId();
  const remorseId = useId();
  const wpId = useId();
  const noteId = useId();

  const plan = useMemo(() => buildEndOfSessionPlan(sheet), [sheet]);
  const isV5 = plan.rulePreset === 'vampire-v5';
  const [runRemorse, setRunRemorse] = useState(plan.hasPendingRemorse);
  const [clearWillpower, setClearWillpower] = useState(plan.superficialWillpowerToHeal > 0);
  const [xpAward, setXpAward] = useState<number>(plan.suggestedXp);
  const [xpReason, setXpReason] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setRunRemorse(plan.hasPendingRemorse);
    setClearWillpower(plan.superficialWillpowerToHeal > 0);
    setXpAward(plan.suggestedXp);
    setXpReason('');
  }, [isOpen, sheet.id, plan.rulePreset, plan.hasPendingRemorse, plan.superficialWillpowerToHeal, plan.suggestedXp]);

  useFocusTrap(isOpen, dialogRef, onClose, confirmBtnRef);
  if (!isOpen) return null;

  const submitConfirm = () => {
    const cleanNote = xpReason.trim();
    onConfirm({
      runRemorse: Boolean(isV5 && plan.hasPendingRemorse && runRemorse),
      clearSuperficialWillpower: Boolean(isV5 && plan.superficialWillpowerToHeal > 0 && clearWillpower),
      xpAward,
      ...(cleanNote ? { xpReason: cleanNote } : {}),
    });
  };

  return createPortal(
    <div
      className="no-print print:hidden mobile-modal-overlay fixed inset-0 z-[var(--z-modal)] flex items-center justify-center p-3 bg-[var(--overlay-backdrop)]"
      role="presentation"
      onPointerDown={(e) => { overlayPointerRef.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (overlayPointerRef.current && e.target === e.currentTarget) onClose(); overlayPointerRef.current = false; }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="wod-end-session-dialog"
        className="bento-card mobile-modal-dialog wod-end-session-dialog w-full max-w-md bg-[var(--bg-card)] shadow-[var(--shadow-modal)] flex flex-col"
      >
        <header className="bento-card-header modal-dialog-header">
          <div className="bento-card-header-title flex items-center gap-2 min-w-0">
            <Moon className="w-4 h-4 text-[var(--accent-wine)] shrink-0" aria-hidden="true" />
            <span className="font-mono-tech text-xs font-bold text-[var(--accent-wine)] shrink-0">{t('wod.endSession.tag')}</span>
            <h2 id={titleId} className="font-display text-lg font-extrabold uppercase truncate">{t('wod.endSession.title')}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('wod.endSession.closeAria')}
            className="cyber-btn-outline mobile-touch-stepper min-h-[36px] min-w-[36px] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </header>

        <div className="modal-dialog-body wod-end-session-body p-4 flex flex-col gap-3 overflow-y-auto">
          {isV5 && (
            <div className="flex flex-col gap-2">
              {plan.hasPendingRemorse ? (
                <label htmlFor={remorseId} className="wod-end-session-row flex items-center gap-2.5 p-2.5 cursor-pointer">
                  <input id={remorseId} type="checkbox" data-testid="end-session-remorse-check" checked={runRemorse}
                    onChange={(e) => setRunRemorse(e.target.checked)} className="w-4 h-4 accent-[var(--accent-wine)] shrink-0" />
                  <span className="font-mono-tech text-xs font-bold text-[var(--ink-primary)]">
                    {t('wod.endSession.remorseLabel', { pool: plan.remorseDicePool })}
                  </span>
                </label>
              ) : (
                <p data-testid="end-session-remorse-none" className="wod-end-session-row p-2.5 font-mono-tech text-xs text-[var(--ink-secondary)]">
                  {t('wod.endSession.remorseNone')}
                </p>
              )}
              <div className="wod-end-session-row flex flex-col gap-1 p-2.5">
                <label htmlFor={wpId} className="flex items-center gap-2.5 cursor-pointer">
                  <input id={wpId} type="checkbox" data-testid="end-session-wp-check" disabled={plan.superficialWillpowerToHeal === 0}
                    checked={plan.superficialWillpowerToHeal > 0 && clearWillpower} onChange={(e) => setClearWillpower(e.target.checked)}
                    className="w-4 h-4 accent-[var(--accent-wine)] shrink-0" />
                  <span className="font-mono-tech text-xs font-bold text-[var(--ink-primary)]">
                    {t('wod.endSession.clearWpLabel', { count: plan.superficialWillpowerToHeal })}
                  </span>
                </label>
                <span className="font-mono-tech text-[10px] text-[var(--ink-muted)] pl-6">{t('wod.endSession.clearWpHint')}</span>
              </div>
            </div>
          )}

          <div className="wod-end-session-row flex items-center justify-between gap-2 p-2.5">
            <span className="font-mono-tech text-xs font-bold uppercase text-[var(--ink-primary)]">{t('wod.endSession.xpLabel')}</span>
            <div className="flex items-center gap-1 border border-[var(--border-color)] rounded-[var(--radius-pill)] bg-[var(--bg-card)] px-1">
              <button type="button" data-testid="end-session-xp-dec" aria-label={t('wod.endSession.xpDecAria')} aria-disabled={xpAward <= 0}
                onClick={() => { if (xpAward > 0) setXpAward((v) => Math.max(0, v - 1)); }}
                className="wod-composer-stepper-btn min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-[var(--ink-primary)] cursor-pointer aria-[disabled=true]:opacity-35">
                <Minus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <span data-testid="end-session-xp-value" className="font-mono-tech text-sm font-extrabold tabular-nums min-w-[2ch] text-center">{xpAward}</span>
              <button type="button" data-testid="end-session-xp-inc" aria-label={t('wod.endSession.xpIncAria')} aria-disabled={xpAward >= 10}
                onClick={() => { if (xpAward < 10) setXpAward((v) => Math.min(10, v + 1)); }}
                className="wod-composer-stepper-btn min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-[var(--ink-primary)] cursor-pointer aria-[disabled=true]:opacity-35">
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor={noteId} className="font-mono-tech text-[10px] font-bold uppercase text-[var(--ink-secondary)]">{t('wod.endSession.noteLabel')}</label>
            <input id={noteId} type="text" maxLength={120} data-testid="end-session-note-input" value={xpReason}
              placeholder={t('wod.endSession.notePlaceholder')} onChange={(e) => setXpReason(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === 'Enter') { e.preventDefault(); submitConfirm(); }
              }}
              className="cyber-input mobile-touch-input w-full min-h-[36px] px-2.5 py-1.5 text-xs" />
          </div>
        </div>

        <footer className="p-3.5 border-t border-[var(--border-subtle)] flex items-center justify-end gap-2 bg-[var(--bg-strip)]">
          <button type="button" onClick={onClose} className="cyber-btn-outline min-h-[36px] px-3 py-1.5 text-xs font-bold uppercase cursor-pointer">
            {t('wod.endSession.cancelBtn')}
          </button>
          <button ref={confirmBtnRef} type="button" data-testid="end-session-confirm-btn" onClick={submitConfirm}
            className="cyber-roll-btn min-h-[36px] px-3.5 py-1.5 text-xs font-extrabold uppercase tracking-wider cursor-pointer">
            {t('wod.endSession.confirmBtn')}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
};
