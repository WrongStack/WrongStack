/**
 * i18next bootstrap for the WrongStack WebUI.
 *
 * DISPLAY-ONLY: this layer only translates the WebUI chrome (buttons, labels,
 * headings, toasts, …). It never touches the agent, system prompts, skills,
 * the prompt library, slash commands, or model output.
 *
 * The active locale (`uiLocale`) lives in the prefs store for instant local
 * rendering and is also synced through the prefs WebSocket path to shared
 * `Config.uiLocale`, so desktop, CLI WebUI, and standalone WebUI agree.
 *
 * Importing this module (side-effect import in main.tsx) initializes i18next
 * and wires locale reactivity. The English catalog is bundled inline so the
 * default + fallback language renders without a flash; every other locale is
 * lazy-loaded as its own Vite chunk via `resourcesToBackend`.
 */
import { toErrorMessage } from '@wrongstack/core/utils/error';
import i18n from 'i18next';
import resourcesToBackend from 'i18next-resources-to-backend';
import { initReactI18next } from 'react-i18next';

import { useLocalPrefs } from '@/stores/local-prefs';
import { FALLBACK_LNG, normalizeLocale, SUPPORTED_LNGS } from './languages';
import chat_en from './locales/en/chat.json';
import commandPalette_en from './locales/en/commandPalette.json';
// English is the source of truth + universal fallback → bundle the SMALL
// namespaces inline so fallback strings are available on the very first paint
// with no network/chunk. The two largest namespaces (activity 148 KB,
// settings 52 KB) ship as their own Vite chunks and load right after init
// via `loadNamespaces` below — see B-13 in docs/audit/webui-full-review.
import common_en from './locales/en/common.json';
import setup_en from './locales/en/setup.json';
import toasts_en from './locales/en/toasts.json';

const NAMESPACES = [
  'common',
  'activity',
  'chat',
  'commandPalette',
  'settings',
  'setup',
  'toasts',
] as const;

function readInitialLocale(): string {
  // The persist middleware hydrates synchronously from localStorage at store
  // creation, so this is available before React mounts.
  try {
    return normalizeLocale(useLocalPrefs.getState().uiLocale);
  } catch {
    return FALLBACK_LNG;
  }
}

void i18n
  .use(initReactI18next)
  .use(
    resourcesToBackend((lng: string, ns: string) => {
      // The dynamic import template literal is required so Vite emits one
      // chunk per (lng, ns) pair. Locales live under src/, so they are NOT
      // folded into the vendor chunk (manualChunks only buckets node_modules).
      return import(`./locales/${lng}/${ns}.json`);
    }),
  )
  .init({
    lng: readInitialLocale(),
    fallbackLng: FALLBACK_LNG,
    supportedLngs: [...SUPPORTED_LNGS],
    ns: [...NAMESPACES],
    defaultNS: 'common',
    // We bundle only English inline. Every other language must still be loaded
    // through the backend when changeLanguage() runs.
    partialBundledLanguages: true,
    // English inline → immediate fallback for every locale, no suspense/flash.
    // NOTE: `activity` and `settings` are NOT inlined here — they are lazy
    // chunks pulled by `loadNamespaces` below.
    resources: {
      en: {
        common: common_en,
        chat: chat_en,
        commandPalette: commandPalette_en,
        setup: setup_en,
        toasts: toasts_en,
      },
    },
    interpolation: { escapeValue: false }, // React escapes by itself.
    // No <Suspense> boundary above <App/>; render fallback keys until a locale
    // chunk resolves, then re-render (never throws/suspends).
    react: { useSuspense: false },
    returnNull: false,
  });

// Keep <html lang="…"> in sync for a11y / SEO.
function syncHtmlLang(lng: string): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lng;
  }
}
syncHtmlLang(i18n.language || FALLBACK_LNG);

// Pre-fetch the two biggest namespaces as their own chunks (B-13). Called
// right after init so the work starts on the same tick as `init` resolves;
// by the time a user clicks into Settings or Activity the chunks are already
// in the module graph and `useAppTranslation` resolves to the translated
// string on the first render.
const DEFERRED_NAMESPACES = ['activity', 'settings'] as const;
void i18n.loadNamespaces(DEFERRED_NAMESPACES).catch((error: unknown) => {
  // Surfacing in the console rather than throwing — a transient chunk failure
  // (offline, CDN blip) should not take down the entire UI. i18next is
  // configured with `returnNull: false`, so components will fall back to the
  // key string until the next refresh re-loads the namespace.
  console.warn(
    JSON.stringify({
      level: 'warn',
      event: 'i18n_deferred_namespace_prefetch_failed',
      namespaces: DEFERRED_NAMESPACES,
      error: toErrorMessage(error),
      timestamp: new Date().toISOString(),
    }),
  );
});

// Locale reactivity: any change to the stored uiLocale (picker, reset(), or a
// cross-tab localStorage rehydrate) drives i18next + <html lang> from one place.
let latestLocaleRequest: string | undefined;
useLocalPrefs.subscribe((state, prev) => {
  if (state.uiLocale && state.uiLocale !== prev.uiLocale) {
    const next = normalizeLocale(state.uiLocale);
    // Sync <html lang> even when i18next already reports the requested
    // language: the attribute can lag behind i18n.language when an earlier
    // switch completes out of order, and a deduped changeLanguage emits no
    // languageChanged to correct it. Only the LATEST request may write the
    // attribute — a slow earlier completion must not overwrite a newer one.
    latestLocaleRequest = next;
    void i18n.changeLanguage(next).then(() => {
      if (latestLocaleRequest === next) syncHtmlLang(next);
    });
  }
});

// Re-export straight from the module (not the local default-import binding)
// so the dts bundler can drop the chain without leaving a dangling import.
export { default as i18n } from 'i18next';
export { useTranslation as useAppTranslation } from 'react-i18next';
export type { AppLocaleCode } from './languages';
export {
  detectLocale,
  FALLBACK_LNG,
  LANGUAGES,
  normalizeLocale,
  SUPPORTED_LNGS,
} from './languages';
