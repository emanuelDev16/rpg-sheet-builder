import React from 'react';
import type { TranslateFn } from '../../core/i18n';
import {
  getTokenConditionDef,
  getTokenConditionsForSystem,
  isValidTokenConditionId,
  VTT_MAX_TOKEN_CONDITIONS,
} from '../../core/vtt/tokenConditions';
import type { VttSceneSystemId, VttTokenConditionId } from '../../core/vtt/types';
import { getVttSystemProfile } from '../../core/vtt/vttSystemRules';

export interface VttTokenConditionsPickerProps {
  activeConditions?: readonly VttTokenConditionId[];
  systemId?: VttSceneSystemId;
  t: TranslateFn;
  onToggle: (conditionId: VttTokenConditionId) => void;
}

export const VttTokenConditionsPicker: React.FC<VttTokenConditionsPickerProps> = ({
  activeConditions = [],
  systemId,
  t,
  onToggle,
}) => {
  const scope = getVttSystemProfile(systemId).conditionScope;
  const scopedConditions = getTokenConditionsForSystem(scope);
  const scopedIds = new Set(scopedConditions.map((c) => c.id));
  const activeSet = new Set(activeConditions.filter(isValidTokenConditionId));
  const legacyActive = [...activeSet].filter((id) => !scopedIds.has(id)).map(getTokenConditionDef);
  const visibleConditions = [...scopedConditions, ...legacyActive];
  const atMax = activeSet.size >= VTT_MAX_TOKEN_CONDITIONS;

  return (
    <div className="vtt-cond-section">
      <p className="vtt-label" data-testid="vtt-cond-counter">
        {t('vtt.conditions.section', { count: activeSet.size, max: VTT_MAX_TOKEN_CONDITIONS })}
      </p>
      <div role="group" aria-label={t('vtt.conditions.groupAria')} className="vtt-cond-grid">
        {visibleConditions.map((cond) => {
          const pressed = activeSet.has(cond.id);
          const blocked = !pressed && atMax;
          return (
            <button
              key={cond.id}
              type="button"
              data-testid={`vtt-cond-btn-${cond.id}`}
              data-tone={cond.tone}
              data-legacy-scope={!scopedIds.has(cond.id) ? 'true' : undefined}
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
