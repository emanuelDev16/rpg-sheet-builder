import { LazyMotion, MotionConfig } from 'motion/react';
import { useEffect, useState, type ReactNode } from 'react';
import { type ThemeMode } from '../../utils/theme';
import {
  DICE_ANIMATION_STORAGE_KEY,
  prefersReducedMotion,
  readDiceAnimationPreference,
  REDUCED_MOTION_MEDIA_QUERY,
  shouldEnableMotion,
} from '../../utils/motionPreferences';

const loadFeatures = () => import('./motionFeatures').then((m) => m.default);

export interface MotionRootProps {
  theme: ThemeMode;
  userEnabled?: boolean;
  children: ReactNode;
}

/**
 * Provides strict lazy-loaded `domAnimation` features and disables motion
 * automatically on the E-Ink theme, OS reduced-motion, or user opt-out.
 */
export function MotionRoot({ theme, userEnabled, children }: MotionRootProps) {
  const [systemReduced, setSystemReduced] = useState<boolean>(prefersReducedMotion);
  const [storedUserEnabled, setStoredUserEnabled] = useState<boolean>(() =>
    readDiceAnimationPreference(),
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mql = window.matchMedia(REDUCED_MOTION_MEDIA_QUERY);
    if (!mql) return;
    const sync = () => setSystemReduced(Boolean(mql.matches));
    sync();
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', sync);
      return () => mql.removeEventListener('change', sync);
    }
    if (typeof mql.addListener === 'function') {
      mql.addListener(sync);
      return () => mql.removeListener(sync);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleStorage = (event: StorageEvent) => {
      if (event.key === DICE_ANIMATION_STORAGE_KEY || event.key === null) {
        setStoredUserEnabled(readDiceAnimationPreference());
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const enabled = shouldEnableMotion(theme, userEnabled ?? storedUserEnabled, systemReduced);

  return (
    <LazyMotion features={loadFeatures} strict>
      <MotionConfig reducedMotion={enabled ? 'user' : 'always'}>
        {children}
      </MotionConfig>
    </LazyMotion>
  );
}
