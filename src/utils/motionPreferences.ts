import type { ThemeMode } from './theme';

export const DICE_ANIMATION_STORAGE_KEY = 'gridsheet_dice_animation';
export const DEFAULT_DICE_ANIMATION_ENABLED = true;
export const REDUCED_MOTION_MEDIA_QUERY = '(prefers-reduced-motion: reduce)';

type MatchMediaFn = (query: string) => { matches: boolean } | null | undefined;

function getDefaultStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Reads the user's dice animation toggle from storage, defaulting to true. */
export function readDiceAnimationPreference(
  storage?: Pick<Storage, 'getItem'> | null,
): boolean {
  const resolved = storage === undefined ? getDefaultStorage() : storage;
  if (!resolved) return DEFAULT_DICE_ANIMATION_ENABLED;
  try {
    const raw = resolved.getItem(DICE_ANIMATION_STORAGE_KEY);
    if (typeof raw !== 'string') return DEFAULT_DICE_ANIMATION_ENABLED;
    const normalized = raw.trim().toLowerCase();
    if (normalized === 'false' || normalized === '0') return false;
    if (normalized === 'true' || normalized === '1') return true;
    return DEFAULT_DICE_ANIMATION_ENABLED;
  } catch {
    return DEFAULT_DICE_ANIMATION_ENABLED;
  }
}

/** Persists the user's dice animation preference safely. */
export function persistDiceAnimationPreference(
  enabled: boolean,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  const resolved = storage === undefined ? getDefaultStorage() : storage;
  if (!resolved) return;
  try {
    resolved.setItem(DICE_ANIMATION_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage write failures (e.g. private browsing restrictions)
  }
}

/** Checks OS/browser reduced-motion preference safely across SSR and JSDOM. */
export function prefersReducedMotion(
  matchMediaFn?: MatchMediaFn | null,
): boolean {
  const resolved =
    matchMediaFn === undefined
      ? typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia.bind(window)
        : null
      : matchMediaFn;
  if (!resolved) return false;
  try {
    return Boolean(resolved(REDUCED_MOTION_MEDIA_QUERY)?.matches);
  } catch {
    return false;
  }
}

/** Determines whether motion is active given theme, user toggle, and OS reduced motion. */
export function shouldEnableMotion(
  theme: ThemeMode,
  userEnabled: boolean,
  systemReduced: boolean = prefersReducedMotion(),
): boolean {
  if (theme === 'eink') return false;
  if (!userEnabled) return false;
  if (systemReduced) return false;
  return true;
}
