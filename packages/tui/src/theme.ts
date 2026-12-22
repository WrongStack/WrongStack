import { themePresets } from './theme-presets.js';
import type { SyntaxPalette, SyntaxRole, Theme, ThemeListener, ThemeName } from './theme-types.js';
import {
  isLightTheme,
  mixHexColors,
  readableOnTheme,
  resolveSyntaxColor as resolveSyntaxColorFn,
  resolveSyntaxPalette as resolveSyntaxPaletteFn,
  softColorWithTheme,
} from './theme-utils.js';

export { baseTheme, THEME_OPTIONS, themePresets } from './theme-presets.js';
export type {
  SyntaxPalette,
  SyntaxRole,
  Theme,
  ThemeName,
  ThemePickerOption,
} from './theme-types.js';
export { catppuccin, detectSupportsBackground, pastel, SYNTAX_TOKEN } from './theme-utils.js';

export const theme: Theme = { ...themePresets.catppuccin };

/** Bold top edge / leading-rail color for sidebar cards. The accent at
 *  full saturation draws the eye down the rail and doubles as a "live
 *  state" signal — a green rail = healthy, red = alerting, etc. */
export const sidebarCardEdge = (current: Theme = theme): string => current.accent;

/** Hairline color used between body rows inside a card. Tinted toward
 *  `borderActive` (the "live" border color) so dividers feel alive
 *  instead of dead. */
export const sidebarCardHairline = (current: Theme = theme): string =>
  mixHexColors(current.borderActive, current.surface, 0.55);

/** Palette used until the user picks one. */
export const DEFAULT_THEME_NAME: ThemeName = 'catppuccin';

let currentPresetName: ThemeName = DEFAULT_THEME_NAME;

/** Time between automatic palette changes while `themePreset` is `random`. */
export const RANDOM_THEME_ROTATION_MS = 15 * 60 * 1_000;

export function resolveSyntaxColor(role: SyntaxRole, palette: Theme = theme): string {
  return resolveSyntaxColorFn(role, palette);
}

export function resolveSyntaxPalette(palette: Theme = theme): SyntaxPalette {
  return resolveSyntaxPaletteFn(palette);
}

export function softColor(color?: string): string | undefined {
  return softColorWithTheme(color, theme);
}

/** {@link readableOnTheme} against the active palette. */
export function readable(color: string): string {
  return readableOnTheme(color, theme);
}

export function getActiveTheme(): Theme {
  return theme;
}

function isThemeName(name: string): name is ThemeName {
  return Object.hasOwn(themePresets, name);
}

/**
 * Choose a preset at random, optionally excluding the current preset so
 * automatic rotation always results in a visible palette change. Light presets
 * are never drawn: on a dark terminal their text would be unreadable.
 */
export function setRandomTheme(exclude: ThemeName | undefined = currentPresetName): ThemeName {
  const available = (Object.keys(themePresets) as ThemeName[]).filter(
    (name) => name !== exclude && !isLightTheme(themePresets[name]),
  );
  const index = Math.min(available.length - 1, Math.floor(Math.random() * available.length));
  return setActiveTheme(available[index]);
}

export function setActiveTheme(name: string | undefined): ThemeName {
  if (name === undefined || !isThemeName(name)) {
    // Unknown or absent preset: keep the current palette untouched and
    // report what is actually active so callers can persist a valid name.
    return currentPresetName;
  }
  const preset = themePresets[name];
  // Drop keys the new preset does not define (e.g. an optional `syntax`
  // override left behind by the previous preset), then copy the preset
  // into the shared mutable `theme` so every module-level reader picks up
  // the new palette without re-importing.
  const mutable = theme as Partial<Record<keyof Theme, unknown>>;
  for (const key of Object.keys(theme) as (keyof Theme)[]) {
    if (!(key in preset)) delete mutable[key];
  }
  Object.assign(theme, preset);
  currentPresetName = name;
  for (const cb of themeSubscribers) {
    try {
      cb(name);
    } catch {
      // A throwing subscriber must never break the theme swap for the rest.
    }
  }
  return name;
}

const themeSubscribers = new Set<ThemeListener>();

export function subscribeToTheme(cb: ThemeListener): () => void {
  themeSubscribers.add(cb);
  return () => {
    themeSubscribers.delete(cb);
  };
}

export function getActiveThemeName(): ThemeName {
  return currentPresetName;
}
