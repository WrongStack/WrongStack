/**
 * Locale-switching reactivity test ("dil değiştirme ve anında işlemesi").
 *
 * Verifies the display-only i18n chain so a language change applies INSTANTLY
 * (no reload):
 *   1. `i18n.changeLanguage()` re-renders any component using `useAppTranslation`
 *      (react-i18next reactivity),
 *   2. the prefs store (`useLocalPrefs.set({ uiLocale })` — the path the
 *      SettingsPanel picker takes) drives `i18n.changeLanguage` via the
 *      `useLocalPrefs.subscribe` in i18n/index.ts,
 *   3. `<html lang>` follows the locale (a11y/SEO), and
 *   4. namespace-prefixed keys (the defaultNS='common' gotcha) swap too.
 *
 * Resource bundles for every locale are registered synchronously in `beforeAll`
 * (via `addResourceBundle`). This isolates the REACTIVITY test from Vite's
 * `resourcesToBackend` lazy-chunk loader, which has different load timing under
 * vitest/jsdom (the backend CAN load — see the `reloadResources` test below —
 * but its changeLanguage auto-load doesn't deterministically resolve in the test
 * runner). The lazy-load is a Vite/browser runtime concern verified separately
 * by the 42 locale chunks emitted into dist.
 */
import { act, cleanup, configure, render, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { handlePrefsUpdated } from '../../src/hooks/ws-handlers/misc-handlers';
import { i18n, useAppTranslation } from '../../src/i18n';
import common_de from '../../src/i18n/locales/de/common.json';
import settings_de from '../../src/i18n/locales/de/settings.json';
import common_en from '../../src/i18n/locales/en/common.json';
import settings_en from '../../src/i18n/locales/en/settings.json';
import settings_fr from '../../src/i18n/locales/fr/settings.json';
import settings_it from '../../src/i18n/locales/it/settings.json';
import settings_ptBR from '../../src/i18n/locales/pt-BR/settings.json';
import common_tr from '../../src/i18n/locales/tr/common.json';
import settings_tr from '../../src/i18n/locales/tr/settings.json';
import { useLocalPrefs } from '../../src/stores/local-prefs';

// The i18n chain (store subscribe → changeLanguage → languageChanged → React
// re-render) is async end to end; under a fully parallel suite run the default
// 1s waitFor budget has expired before a completion lands. 5s keeps the wait
// bound to the REAL completion signal, not to an idle-machine constant.
configure({ asyncUtilTimeout: 5_000 });

/** Renders `settings:title` — differs across every locale. */
function SettingsProbe() {
  const { t } = useAppTranslation();
  return <div data-testid="settings-probe">{t('settings:title')}</div>;
}

/** Renders a namespace-prefixed key (`common:action.cancel`). */
function CancelProbe() {
  const { t } = useAppTranslation();
  return <div data-testid="cancel-probe">{t('common:action.cancel')}</div>;
}

// Register every locale's bundles synchronously so the reactivity test is
// deterministic (decoupled from the Vite lazy-chunk backend timing).
beforeAll(() => {
  const settings: Record<string, Record<string, unknown>> = {
    en: settings_en,
    tr: settings_tr,
    de: settings_de,
    fr: settings_fr,
    it: settings_it,
    // Deliberately do NOT pre-register `es/settings`: tests below verify that
    // changeLanguage('es') loads it through resourcesToBackend.
    'pt-BR': settings_ptBR,
  };
  const common: Record<string, Record<string, unknown>> = {
    en: common_en,
    tr: common_tr,
    de: common_de,
  };
  for (const [lng, bundle] of Object.entries(settings)) {
    i18n.addResourceBundle(lng, 'settings', bundle, true, true);
  }
  for (const [lng, bundle] of Object.entries(common)) {
    i18n.addResourceBundle(lng, 'common', bundle, true, true);
  }
});

afterAll(() => {
  useLocalPrefs.getState().set({ uiLocale: 'en' });
  void i18n.changeLanguage('en');
});

describe('locale switching applies instantly', () => {
  beforeEach(async () => {
    useLocalPrefs.getState().set({ uiLocale: 'en' });
    await i18n.changeLanguage('en');
  });

  afterEach(() => {
    cleanup();
  });

  it('renders the EN string by default', () => {
    render(<SettingsProbe />);
    expect(screen.getByTestId('settings-probe').textContent).toBe('Settings');
  });

  it('re-renders instantly when i18n.changeLanguage swaps the locale', async () => {
    render(<SettingsProbe />);
    expect(screen.getByTestId('settings-probe').textContent).toBe('Settings');

    await act(async () => {
      await i18n.changeLanguage('tr');
    });
    await waitFor(() => expect(screen.getByTestId('settings-probe').textContent).toBe('Ayarlar'));

    await act(async () => {
      await i18n.changeLanguage('de');
    });
    await waitFor(() =>
      expect(screen.getByTestId('settings-probe').textContent).toBe('Einstellungen'),
    );
  });

  it('the prefs store drives i18n via subscribe (the picker path) + syncs <html lang>', async () => {
    render(<SettingsProbe />);
    expect(screen.getByTestId('settings-probe').textContent).toBe('Settings');

    // Exactly what SettingsPanel's setUiLocale does: mutate the store; the
    // useLocalPrefs.subscribe in i18n/index.ts calls i18n.changeLanguage.
    act(() => {
      useLocalPrefs.getState().set({ uiLocale: 'fr' });
    });

    await waitFor(() =>
      expect(screen.getByTestId('settings-probe').textContent).toBe('Paramètres'),
    );
    await waitFor(() => expect(document.documentElement.lang).toBe('fr'));
    expect(i18n.language).toBe('fr');
  });

  it('syncs <html lang> even when i18next already reports the requested language', async () => {
    // An earlier switch completing OUT OF ORDER can leave the attribute stale
    // while i18n.language already matches — the captured full-run flake was
    // exactly this: lang 'fr' vs language 'en'. Setting uiLocale to the
    // already-active language dedupes inside i18next (no languageChanged
    // fires), so the store path must still correct the stale attribute.
    await i18n.changeLanguage('en');
    act(() => {
      useLocalPrefs.getState().set({ uiLocale: 'fr' });
    });
    await waitFor(() => expect(document.documentElement.lang).toBe('fr'));

    // Simulate the out-of-order completion: language is already back to 'en'
    // while the attribute still says 'fr' (the late fr-completion overwrote
    // the attribute after the en switch completed).
    await i18n.changeLanguage('en');
    document.documentElement.lang = 'fr';

    act(() => {
      useLocalPrefs.getState().set({ uiLocale: 'en' });
    });
    await waitFor(() => expect(document.documentElement.lang).toBe('en'));
    expect(i18n.language).toBe('en');
  });

  it('changeLanguage lazy-loads a non-English locale bundle through the backend', async () => {
    expect(i18n.hasResourceBundle('es', 'settings')).toBe(false);

    render(<SettingsProbe />);
    await act(async () => {
      await i18n.changeLanguage('es');
    });

    await waitFor(() => expect(i18n.hasResourceBundle('es', 'settings')).toBe(true));
    await waitFor(() => expect(screen.getByTestId('settings-probe').textContent).toBe('Ajustes'));
    expect(i18n.resolvedLanguage).toBe('es');
  });

  it.each([
    ['zh-Hans-SG', 'zh-CN', '设置'],
    ['zh-Hant-HK', 'zh-TW', '設定'],
  ])('lazy-loads %s from a live preference update', async (uiLocale, locale, title) => {
    expect(i18n.hasResourceBundle(locale, 'settings')).toBe(false);
    render(<SettingsProbe />);

    act(() => {
      handlePrefsUpdated({ type: 'prefs.updated', payload: { uiLocale } });
    });

    await waitFor(() => expect(screen.getByTestId('settings-probe').textContent).toBe(title));
    expect(i18n.hasResourceBundle(locale, 'settings')).toBe(true);
    expect(i18n.resolvedLanguage).toBe(locale);
    expect(document.documentElement.lang).toBe(locale);
  });

  it('cycles the original locales — each switch re-renders with the right label', async () => {
    render(<SettingsProbe />);
    const expected: Record<string, string> = {
      en: 'Settings',
      tr: 'Ayarlar',
      de: 'Einstellungen',
      fr: 'Paramètres',
      it: 'Impostazioni',
      es: 'Ajustes',
      'pt-BR': 'Configurações',
    };
    for (const [code, label] of Object.entries(expected)) {
      act(() => {
        useLocalPrefs.getState().set({ uiLocale: code });
      });
      // eslint-disable-next-line no-await-in-loop
      await waitFor(() => expect(screen.getByTestId('settings-probe').textContent).toBe(label));
      expect(document.documentElement.lang).toBe(code);
    }
  });

  it('namespace-prefixed keys swap with the locale (defaultNS gotcha guard)', async () => {
    render(<CancelProbe />);
    expect(screen.getByTestId('cancel-probe').textContent).toBe('Cancel');

    act(() => {
      useLocalPrefs.getState().set({ uiLocale: 'tr' });
    });
    await waitFor(() => expect(screen.getByTestId('cancel-probe').textContent).toBe('İptal'));

    act(() => {
      useLocalPrefs.getState().set({ uiLocale: 'de' });
    });
    await waitFor(() => expect(screen.getByTestId('cancel-probe').textContent).toBe('Abbrechen'));
  });

  it('a prefs.updated broadcast carrying uiLocale swaps the locale (live cross-instance path)', async () => {
    // When another webui instance changes the language, the
    // server broadcasts prefs.updated; the client reconciles via
    // handlePrefsUpdated → useLocalPrefs → the i18n subscribe. This exercises
    // that exact path (the same-server live propagation, no restart).
    render(<SettingsProbe />);
    expect(screen.getByTestId('settings-probe').textContent).toBe('Settings');

    act(() => {
      handlePrefsUpdated({ type: 'prefs.updated', payload: { uiLocale: 'es' } });
    });
    await waitFor(() => expect(screen.getByTestId('settings-probe').textContent).toBe('Ajustes'));
    expect(useLocalPrefs.getState().uiLocale).toBe('es');
  });

  it('the resourcesToBackend lazy loader CAN fetch a locale bundle (reloadResources)', async () => {
    // Separate smoke for explicit reloadResources: the test above covers the
    // normal changeLanguage auto-load path, while this verifies the backend
    // resolver itself still works when called directly.
    await i18n.reloadResources(['es'], ['chat']);
    expect(i18n.hasResourceBundle('es', 'chat')).toBe(true);
  });
});
