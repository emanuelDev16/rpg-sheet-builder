import React, { useId } from 'react';
import type { TranslateFn } from '../../core/i18n';
import type { VttScene, VttUnitLabel } from '../../core/vtt/types';
import {
  getVttSystemProfile, isValidVttDistanceMetric, isValidVttSceneSystemId,
  VTT_DISTANCE_METRICS, VTT_SCENE_SYSTEM_IDS, VTT_UNIT_LABELS,
} from '../../core/vtt/vttSystemRules';

export interface VttSceneRulesControlsProps {
  scene: VttScene;
  canEdit?: boolean;
  t: TranslateFn;
  onUpdateScene: (patch: Partial<Omit<VttScene, 'id' | 'tokens' | 'initiative' | 'fogOfWar'>>) => void;
}

export const VttSceneRulesControls: React.FC<VttSceneRulesControlsProps> = ({
  scene, canEdit = true, t, onUpdateScene,
}) => {
  const sysFieldId = useId();
  const metricFieldId = useId();
  const unitFieldId = useId();
  const activeSystem = scene.systemId ?? 'generic';
  const activeMetric = scene.distanceMetric ?? getVttSystemProfile(scene.systemId).defaultMetric;
  const hasKnownUnit = (VTT_UNIT_LABELS as readonly string[]).includes(scene.unitLabel);

  if (!canEdit) {
    return (
      <section className="vtt-section" data-testid="vtt-scene-rules-readonly">
        <h2 className="vtt-section-title">{t('vtt.rules.section')}</h2>
        <div className="flex flex-wrap gap-1.5">
          <span className="vtt-pill">{t(`vtt.rules.system.${activeSystem}`)}</span>
          <span className="vtt-pill">{t(`vtt.rules.metric.${activeMetric}`)}</span>
          <span className="vtt-pill">{scene.unitsPerCell} {scene.unitLabel}</span>
        </div>
      </section>
    );
  }

  return (
    <section className="vtt-section" data-testid="vtt-scene-rules-controls">
      <h2 className="vtt-section-title">{t('vtt.rules.section')}</h2>
      <div className="space-y-1.5">
        <div>
          <label htmlFor={sysFieldId} className="vtt-label mb-0.5">{t('vtt.rules.systemLabel')}</label>
          <select id={sysFieldId} data-testid="vtt-scene-system-select" className="vtt-input w-full" value={activeSystem}
            onChange={(e) => {
              const nextSystem = e.target.value;
              if (!isValidVttSceneSystemId(nextSystem)) return;
              const profile = getVttSystemProfile(nextSystem);
              onUpdateScene({
                systemId: nextSystem,
                distanceMetric: profile.defaultMetric,
                unitsPerCell: profile.defaultUnitsPerCell,
                unitLabel: profile.defaultUnitLabel,
              });
            }}>
            {VTT_SCENE_SYSTEM_IDS.map((id) => (
              <option key={id} value={id}>{t(`vtt.rules.system.${id}`)}</option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <div>
            <label htmlFor={metricFieldId} className="vtt-label mb-0.5">{t('vtt.rules.metricLabel')}</label>
            <select id={metricFieldId} data-testid="vtt-scene-metric-select" className="vtt-input w-full" value={activeMetric}
              onChange={(e) => {
                const nextMetric = e.target.value;
                if (isValidVttDistanceMetric(nextMetric)) onUpdateScene({ distanceMetric: nextMetric });
              }}>
              {VTT_DISTANCE_METRICS.map((m) => (
                <option key={m} value={m}>{t(`vtt.rules.metric.${m}`)}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={unitFieldId} className="vtt-label mb-0.5">{t('vtt.rules.unitLabel')}</label>
            <select id={unitFieldId} data-testid="vtt-scene-unit-select" className="vtt-input w-full" value={scene.unitLabel}
              onChange={(e) => {
                const nextUnit = e.target.value as VttUnitLabel;
                if ((VTT_UNIT_LABELS as readonly string[]).includes(nextUnit)) onUpdateScene({ unitLabel: nextUnit });
              }}>
              {!hasKnownUnit && <option value={scene.unitLabel}>{scene.unitLabel}</option>}
              {VTT_UNIT_LABELS.map((u) => (
                <option key={u} value={u}>{t(`vtt.rules.unit.${u}`)}</option>
              ))}
            </select>
          </div>
        </div>
      </div>
    </section>
  );
};
