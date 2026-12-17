import { m } from 'motion/react';
import type { TranslateFn, TranslationKey } from '../../core/i18n';
import type { DiceVisualBadge, DiceVisualEvent } from '../../core/diceVisualEvent';

export interface DiceRollVerdictCardProps {
  event: DiceVisualEvent;
  motionEnabled: boolean;
  t: TranslateFn;
  onDismiss: () => void;
}

const BADGE_KEYS: Record<DiceVisualBadge, TranslationKey> = {
  MESSY_CRITICAL: 'diceOverlay.badge.messyCritical',
  BESTIAL_FAILURE: 'diceOverlay.badge.bestialFailure',
  BOTCH: 'diceOverlay.badge.botch',
  CRIT_EXPLOSION: 'diceOverlay.badge.critExplosion',
  FUMBLE_EXPLOSION: 'diceOverlay.badge.fumbleExplosion',
  NAT_20: 'diceOverlay.badge.nat20',
  NAT_1: 'diceOverlay.badge.nat1',
};

const SYSTEM_SHORT_KEYS = new Map<string, TranslationKey>([
  ['wod', 'system.wod.short'],
  ['dnd5e', 'system.dnd5e.short'],
  ['cyberpunk', 'system.cyberpunk.short'],
  ['default', 'system.default.short'],
  ['blank', 'system.blank.short'],
]);

const CRIT_FAIL_BADGES = new Set<DiceVisualBadge>([
  'BESTIAL_FAILURE',
  'BOTCH',
  'FUMBLE_EXPLOSION',
  'NAT_1',
]);

/** Compact verdict card rendered once dice settle, using GPU-only motion primitives. */
export function DiceRollVerdictCard({
  event,
  motionEnabled,
  t,
  onDismiss,
}: DiceRollVerdictCardProps) {
  const isCritFail = event.badge ? CRIT_FAIL_BADGES.has(event.badge) : false;
  const tone = event.isCritical ? 'critical' : event.isFumble ? 'fumble' : 'neutral';
  const badgeLabel = event.badge ? t(BADGE_KEYS[event.badge]) : null;
  const sysKey = SYSTEM_SHORT_KEYS.get(event.systemId);
  const systemLabel = sysKey ? t(sysKey) : event.systemId.toUpperCase();

  const initial = motionEnabled ? { opacity: 0, y: 8, x: 0 } : false;
  const animate = !motionEnabled
    ? { opacity: 1, y: 0, x: 0 }
    : isCritFail
      ? { opacity: 1, y: 0, x: [-4, 4, -2, 0] }
      : { opacity: 1, y: 0, x: 0 };
  const transition = !motionEnabled
    ? { duration: 0 }
    : { duration: isCritFail ? 0.2 : 0.18, ease: 'easeOut' as const };

  return (
    <m.div
      key={event.id}
      data-testid="dice-verdict-card"
      data-tone={tone}
      className="dice-overlay-card"
      initial={initial}
      animate={animate}
      transition={transition}
    >
      <div className="dice-overlay-card__header">
        <div className="dice-overlay-card__meta">
          <span className="dice-overlay-system">{systemLabel}</span>
          {badgeLabel && (
            <span className="dice-overlay-badge" data-tone={tone}>
              {badgeLabel}
            </span>
          )}
        </div>
        <button
          type="button"
          className="dice-overlay-close"
          aria-label={t('diceOverlay.dismissAria')}
          onClick={(e) => {
            e.stopPropagation();
            onDismiss();
          }}
        >
          ×
        </button>
      </div>
      <div className="dice-overlay-card__label">
        {event.label || t('diceOverlay.defaultLabel')}
      </div>
      {event.summaryText && (
        <div className="dice-overlay-card__summary">{event.summaryText}</div>
      )}
      <div className="dice-overlay-card__hint">{t('diceOverlay.dismissHint')}</div>
    </m.div>
  );
}
