import React from 'react';
import type { TranslateFn } from '../../core/i18n';
import { isValidTokenConditionId, VTT_MAX_TOKEN_CONDITIONS, VTT_TOKEN_CONDITIONS } from '../../core/vtt/tokenConditions';
import type { VttTokenConditionId } from '../../core/vtt/types';

export interface VttTokenConditionsPickerProps {
  activeConditions?: readonly VttTokenConditionId[];
  t: TranslateFn;
  onToggle: (conditionId: VttTokenConditionId) => void;
}

export const VttTokenConditionsPicker: React.FC<VttTokenConditionsPickerProps> = ({
  activeConditions = [],
  t,
  onToggle,
}) => {
  const activeSet = new Set(activeConditions.filter(isValidTokenConditionId));
  const atMax = activeSet.size >= VTT_MAX_TOKEN_CONDITIONS;

  return (
    <div className="vtt-cond-section">
      <p className="vtt-label" data-testid="vtt-cond-counter">
        {t('vtt.conditions.section', { count: activeSet.size, max: VTT_MAX_TOKEN_CONDITIONS })}
      </p>
      <div role="group" aria-label={t('vtt.conditions.groupAria')} className="vtt-cond-grid">
        {VTT_TOKEN_CONDITIONS.map((cond) => {
          const pressed = activeSet.has(cond.id);
          const blocked = !pressed && atMax;
          return (
            <button
              key={cond.id}
              type="button"
              data-testid={`vtt-cond-btn-${cond.id}`}
              data-tone={cond.tone}
              aria-pressed={pressed}
              aria-disabled={blocked || undefined}
              className={`vtt-cond-btn ${pressed ? 'vtt-cond-btn--active' : ''}`}
              onClick={() => {
                if (!blocked) onToggle(cond.id);
              }}
            >
              <span className="vtt-cond-glyph" aria-hidden="true">{cond.glyph}</span>
              <span className="truncate">{t(cond.i18nKey)}</span>
            </button>
          );
        })}
      </div>
      {atMax && (
        <p className="vtt-cond-hint" role="status" data-testid="vtt-cond-limit-hint">
          {t('vtt.conditions.limitHint', { max: VTT_MAX_TOKEN_CONDITIONS })}
        </p>
      )}
    </div>
  );
};
