import { describe, expect, it } from 'vitest';
import {
  DICE_ANIMATION_STORAGE_KEY,
  persistDiceAnimationPreference,
  prefersReducedMotion,
  readDiceAnimationPreference,
  REDUCED_MOTION_MEDIA_QUERY,
  shouldEnableMotion,
} from './motionPreferences';

describe('motionPreferences', () => {
  it('always disables motion on eink theme even when enabled by user and OS', () => {
    expect(shouldEnableMotion('eink', true, false)).toBe(false);
    expect(shouldEnableMotion('eink', false, false)).toBe(false);
    expect(shouldEnableMotion('eink', true, true)).toBe(false);
  });

  it('disables motion when prefers-reduced-motion or user toggle is off', () => {
    expect(shouldEnableMotion('light', true, true)).toBe(false);
    expect(shouldEnableMotion('dark', true, true)).toBe(false);
    expect(shouldEnableMotion('light', false, false)).toBe(false);
    expect(shouldEnableMotion('dark', false, false)).toBe(false);
    expect(shouldEnableMotion('light', true, false)).toBe(true);
    expect(shouldEnableMotion('dark', true, false)).toBe(true);
  });

  it('detects reduced motion safely when matchMedia is missing, throws, or matches', () => {
    expect(prefersReducedMotion(null)).toBe(false);
    expect(
      prefersReducedMotion(() => {
        throw new Error('unsupported');
      }),
    ).toBe(false);
    expect(
      prefersReducedMotion((query) => ({
        matches: query === REDUCED_MOTION_MEDIA_QUERY,
      })),
    ).toBe(true);
    expect(prefersReducedMotion(() => ({ matches: false }))).toBe(false);
  });

  it('reads and persists gridsheet_dice_animation safely with fallback to true', () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
    };

    expect(DICE_ANIMATION_STORAGE_KEY).toBe('gridsheet_dice_animation');
    expect(readDiceAnimationPreference(storage)).toBe(true);

    persistDiceAnimationPreference(false, storage);
    expect(map.get(DICE_ANIMATION_STORAGE_KEY)).toBe('false');
    expect(readDiceAnimationPreference(storage)).toBe(false);

    persistDiceAnimationPreference(true, storage);
    expect(map.get(DICE_ANIMATION_STORAGE_KEY)).toBe('true');
    expect(readDiceAnimationPreference(storage)).toBe(true);

    map.set(DICE_ANIMATION_STORAGE_KEY, '0');
    expect(readDiceAnimationPreference(storage)).toBe(false);

    map.set(DICE_ANIMATION_STORAGE_KEY, 'garbage');
    expect(readDiceAnimationPreference(storage)).toBe(true);
  });

  it('tolerates null or throwing storage without crashing', () => {
    const brokenStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };

    expect(readDiceAnimationPreference(null)).toBe(true);
    expect(readDiceAnimationPreference(brokenStorage)).toBe(true);
    expect(() => persistDiceAnimationPreference(false, null)).not.toThrow();
    expect(() => persistDiceAnimationPreference(false, brokenStorage)).not.toThrow();
  });
});
