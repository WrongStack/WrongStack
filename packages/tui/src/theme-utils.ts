import type { SyntaxPalette, SyntaxRole, Theme } from './theme-types.js';

export const pastel = Object.freeze({
  black: '#11111b',
  red: '#f38ba8',
  green: '#a6e3a1',
  yellow: '#f9e2af',
  blue: '#89b4fa',
  magenta: '#cba6f7',
  cyan: '#94e2d5',
  white: '#cdd6f4',
  gray: '#7f849c',
  grey: '#7f849c',
  grayBright: '#a6adc8',
  greyBright: '#a6adc8',
  blackBright: '#585b70',
  redBright: '#eba0ac',
  greenBright: '#b8e8b0',
  yellowBright: '#f5e6b8',
  blueBright: '#89dceb',
  magentaBright: '#b4befe',
  cyanBright: '#99e6da',
  whiteBright: '#ffffff',
  peach: '#fab387',
  pink: '#f5c2e7',
  surface0: '#313244',
  surface1: '#45475a',
  subtext0: '#a6adc8',
  flamingo: '#f2cdcd',
} as const);

export const catppuccin = pastel;

export const SYNTAX_TOKEN: Readonly<Record<SyntaxRole, keyof Theme>> = Object.freeze({
  keyword: 'brand',
  string: 'success',
  comment: 'textMuted',
  commentOnWash: 'textSecondary',
  number: 'warn',
  literal: 'warn',
  property: 'accent',
  variable: 'accent',
  command: 'accent',
  flag: 'warn',
  decorator: 'brand',
  diffAdd: 'success',
  diffDel: 'error',
  diffMeta: 'accent',
});

const SYNTAX_PREFIX = 'syntax.';

const ANSI_TOKEN: Readonly<Record<string, keyof Theme>> = Object.freeze({
  cyan: 'accent',
  yellow: 'warn',
  green: 'success',
  red: 'error',
  magenta: 'brand',
  white: 'textPrimary',
  blue: 'brandPrimary',
  gray: 'textMuted',
  grey: 'textMuted',
  black: 'surface',
  blackBright: 'borderDefault',
  grayBright: 'textSecondary',
  greyBright: 'textSecondary',
  whiteBright: 'textPrimary',
  redBright: 'error',
  greenBright: 'success',
  yellowBright: 'warn',
  blueBright: 'accent',
  cyanBright: 'accent',
  magentaBright: 'brand',
});

export function resolveSyntaxColor(role: SyntaxRole, palette: Theme): string {
  return palette.syntax?.[role] ?? (palette[SYNTAX_TOKEN[role]] as string);
}

export function resolveSyntaxPalette(palette: Theme): SyntaxPalette {
  const out = {} as SyntaxPalette;
  for (const role of Object.keys(SYNTAX_TOKEN) as SyntaxRole[]) {
    out[role] = resolveSyntaxColor(role, palette);
  }
  return out;
}

export function softColorWithTheme(
  color: string | undefined,
  currentTheme: Theme,
): string | undefined {
  if (!color) return color;
  if (color.startsWith(SYNTAX_PREFIX)) {
    const role = color.slice(SYNTAX_PREFIX.length) as SyntaxRole;
    return Object.hasOwn(SYNTAX_TOKEN, role) ? resolveSyntaxColor(role, currentTheme) : color;
  }
  const token = Object.hasOwn(ANSI_TOKEN, color) ? ANSI_TOKEN[color] : undefined;
  if (token !== undefined) {
    const resolved = currentTheme[token];
    if (typeof resolved === 'string') return resolved;
  }
  return Object.hasOwn(pastel, color) ? (pastel as Record<string, string>)[color] : color;
}

/**
 * Mix two hex colors in encoded sRGB. `weight` is the fraction of
 * `colorA` (0..1) — at 0 the result is `colorB`, at 1 it is `colorA`. Used
 * by the sidebar's card tints to derive per-card "raised" surfaces from
 * the theme's accent + surface tokens, so each panel feels color-coded
 * without bloating the theme with extra named tokens.
 */
export function mixHexColors(colorA: string, colorB: string, weight: number): string {
  const a = parseHexColor(colorA);
  const b = parseHexColor(colorB);
  if (!a || !b) return colorA;
  const t = Number.isFinite(weight) ? Math.max(0, Math.min(1, weight)) : 0.5;
  const r = Math.round(a[0] * t + b[0] * (1 - t));
  const g = Math.round(a[1] * t + b[1] * (1 - t));
  const bl = Math.round(a[2] * t + b[2] * (1 - t));
  return `#${[r, g, bl].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/** Parse a `#rrggbb` or `#rgb` color into [r, g, b] bytes, or `null` on bad input. */
function parseHexColor(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const raw = m[1]!;
  if (raw.length === 3) {
    const r = Number.parseInt(raw[0]! + raw[0]!, 16);
    const g = Number.parseInt(raw[1]! + raw[1]!, 16);
    const b = Number.parseInt(raw[2]! + raw[2]!, 16);
    return [r, g, b];
  }
  const n = Number.parseInt(raw, 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

/** WCAG 2.x relative luminance of a hex colour, or `null` if unparseable. */
export function relativeLuminance(hex: string): number | null {
  const rgb = parseHexColor(hex);
  if (!rgb) return null;
  // WCAG linearises each channel before weighting: sRGB is not linear, and
  // skipping this step understates contrast for mid-tones.
  const [r, g, b] = rgb.map((channel) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * WCAG 2.x contrast ratio between two hex colours, rounded to one decimal.
 *
 * Returns 1 (the ratio of a colour with itself) when either colour cannot be
 * parsed, so an unparseable token reads as "no measurable separation" rather
 * than as a passing score. Callers that need to distinguish "bad colour" from
 * "bad contrast" should use {@link relativeLuminance} directly.
 */
export function contrastRatio(foreground: string, background: string): number {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  if (a === null || b === null) return 1;
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 10) / 10;
}

/** True for palettes meant for a terminal with a light background. */
export function isLightTheme(palette: Pick<Theme, 'surface'>): boolean {
  return (relativeLuminance(palette.surface) ?? 0) > 0.5;
}

/**
 * Keep a fixed pastel readable on a light palette: darken it toward the text
 * colour until it reaches 3:1 on `surface`. Dark palettes get it unchanged.
 */
export function readableOnTheme(color: string, palette: Theme): string {
  if (!isLightTheme(palette)) return color;
  for (let step = 0; step < 20; step++) {
    const mixed = mixHexColors(palette.textPrimary, color, step / 20);
    if (contrastRatio(mixed, palette.surface) >= 3) return mixed;
  }
  return palette.textPrimary;
}

export function detectSupportsBackground(
  env: NodeJS.ProcessEnv = process.env,
  isTTY: boolean = process.stdout.isTTY ?? false,
): boolean {
  if (!isTTY) return false;
  if (typeof env['NO_COLOR'] === 'string' && env['NO_COLOR'] !== '') return false;
  const colorterm = env['COLORTERM'] ?? '';
  if (/^(truecolor|24bit)$/i.test(colorterm)) return true;
  const term = env['TERM'] ?? '';
  if (/truecolor|24bit/i.test(term)) return true;
  if (/256(color)?/i.test(term)) return true;
  if (colorterm !== '' && colorterm !== 'false') return true;
  return true;
}
