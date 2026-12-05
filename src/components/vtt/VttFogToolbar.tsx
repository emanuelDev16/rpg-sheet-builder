import React from 'react';
import type { TranslateFn } from '../../core/i18n';
import type { VttFogOfWarState } from '../../core/vtt/fogOfWar';

export interface VttFogToolbarProps {
  fog: VttFogOfWarState | undefined;
  isFogToolActive: boolean;
  fogMode: 'reveal' | 'hide';
  fogShape: 'rect' | 'circle';
  t: TranslateFn;
  onToggleFog: () => void;
  onSelectMode: (mode: 'reveal' | 'hide') => void;
  onSelectShape: (shape: 'rect' | 'circle') => void;
  onResetFog: () => void;
  onRevealAll: () => void;
}

export const VttFogToolbar: React.FC<VttFogToolbarProps> = ({
  fog, isFogToolActive, fogMode, fogShape, t,
  onToggleFog, onSelectMode, onSelectShape, onResetFog, onRevealAll,
}) => {
  const enabled = Boolean(fog?.enabled);
  const opsCount = fog?.ops.length ?? 0;
  const statusText = !enabled
    ? t('vtt.fog.statusOff')
    : fog?.defaultCovered
      ? t('vtt.fog.statusOn', { ops: opsCount })
      : t('vtt.fog.statusRevealed', { ops: opsCount });

  return (
    <div role="toolbar" aria-label={t('vtt.fog.toolbarAria')} data-testid="vtt-fog-toolbar" className="vtt-fog-toolbar">
      <div className="vtt-fog-group">
        <span className="vtt-fog-title">{t('vtt.fog.label')}</span>
        <span data-testid="vtt-fog-status" className="vtt-pill">{statusText}</span>
        <button
          type="button"
          data-testid="vtt-fog-toggle"
          aria-pressed={enabled}
          className={`vtt-btn ${enabled ? 'vtt-btn--active' : 'vtt-btn--secondary'}`}
          onClick={onToggleFog}
        >
          {enabled ? t('vtt.fog.disable') : t('vtt.fog.enable')}
        </button>
      </div>

      <div className="vtt-fog-group">
        {(['reveal', 'hide'] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            data-testid={`vtt-fog-mode-${mode}`}
            aria-pressed={enabled && isFogToolActive && fogMode === mode}
            aria-disabled={!enabled || undefined}
            className={`vtt-btn ${enabled && isFogToolActive && fogMode === mode ? 'vtt-btn--active' : 'vtt-btn--secondary'}`}
            onClick={() => { if (enabled) onSelectMode(mode); }}
          >
            {t(mode === 'reveal' ? 'vtt.fog.modeReveal' : 'vtt.fog.modeHide')}
          </button>
        ))}
        {(['rect', 'circle'] as const).map((shape) => (
          <button
            key={shape}
            type="button"
            data-testid={`vtt-fog-shape-${shape}`}
            aria-pressed={enabled && isFogToolActive && fogShape === shape}
            aria-disabled={!enabled || undefined}
            className={`vtt-btn ${enabled && isFogToolActive && fogShape === shape ? 'vtt-btn--active' : 'vtt-btn--secondary'}`}
            onClick={() => { if (enabled) onSelectShape(shape); }}
          >
            {t(shape === 'rect' ? 'vtt.fog.shapeRect' : 'vtt.fog.shapeCircle')}
          </button>
        ))}
      </div>

      <div className="vtt-fog-group">
        <button type="button" data-testid="vtt-fog-reset" className="vtt-btn vtt-btn--secondary" onClick={onResetFog}>
          {t('vtt.fog.reset')}
        </button>
        <button type="button" data-testid="vtt-fog-reveal-all" className="vtt-btn vtt-btn--secondary" onClick={onRevealAll}>
          {t('vtt.fog.revealAll')}
        </button>
      </div>
    </div>
  );
};
