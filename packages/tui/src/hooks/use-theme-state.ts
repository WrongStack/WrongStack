import type { ConfigStore } from '@wrongstack/contracts/types';
import { THEME_RANDOM_ID } from '@wrongstack/contracts/types';
import { useEffect } from 'react';
import {
  DEFAULT_THEME_NAME,
  getActiveThemeName,
  RANDOM_THEME_ROTATION_MS,
  setActiveTheme,
  setRandomTheme,
} from '../theme.js';

/**
 * Boot-time theme wiring: applies the configured `themePreset`, or the default
 * palette when none is configured. Only an explicit `random` rotates: it picks
 * a palette at startup and a new one every 15 minutes, until another setting
 * replaces it.
 */
export function useThemeState({ configStore }: { configStore: ConfigStore | undefined }): void {
  useEffect(() => {
    let randomMode = false;
    let rotation: ReturnType<typeof setInterval> | undefined;

    const stopRotation = () => {
      if (rotation !== undefined) {
        clearInterval(rotation);
        rotation = undefined;
      }
    };

    const startRandomMode = () => {
      if (randomMode) return;
      randomMode = true;
      setRandomTheme();
      rotation = setInterval(() => {
        setRandomTheme();
      }, RANDOM_THEME_ROTATION_MS);
    };

    const syncTheme = (preset: string | undefined) => {
      if (preset === THEME_RANDOM_ID) {
        startRandomMode();
        return;
      }

      randomMode = false;
      stopRotation();
      const next = preset || DEFAULT_THEME_NAME;
      if (next !== getActiveThemeName()) {
        setActiveTheme(next);
      }
    };

    // The store is populated before App mounts. An absent store has the same
    // semantics as an unset preset.
    syncTheme(configStore?.get().themePreset);
    const unsubscribe = configStore?.watch((next) => {
      syncTheme(next.themePreset);
    });

    return () => {
      stopRotation();
      unsubscribe?.();
    };
  }, [configStore]);
}
