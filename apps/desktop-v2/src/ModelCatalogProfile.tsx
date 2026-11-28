import { useCallback, useEffect, useState } from 'react';
import { useDesktopText } from './desktop-i18n';
import type { EngineCommand } from './engine-operations';
import { record } from './engine-values';

export interface ModelProfileIdentity {
  id: string;
  name: string;
}
export function readModelProfile(value: unknown): ModelProfileIdentity {
  const profile = record(value);
  if (
    typeof profile['id'] !== 'string' ||
    !/^[a-f0-9]{64}$/.test(profile['id']) ||
    typeof profile['name'] !== 'string' ||
    !profile['name'].trim() ||
    profile['name'].length > 256
  )
    throw Error(
      'The profile engine did not report a verified profile identity. Update or reconnect its runtime before editing model definitions.',
    );
  return { id: profile['id'], name: profile['name'] };
}
export async function verifyModelProfile(command: EngineCommand, expected?: ModelProfileIdentity) {
  const reply = await command('prefs.get', {}, ['prefs.updated', 'key.operation_result']);
  const profile = readModelProfile(reply['profileIdentity']);
  if (expected && profile.id !== expected.id)
    throw Error(
      'The profile runtime changed. Your draft remains with its original profile. Reopen model settings before applying it.',
    );
  return profile;
}
export function useModelProfile(command: EngineCommand) {
  const [profile, setProfile] = useState<ModelProfileIdentity | null>(null),
    [error, setError] = useState(''),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setProfile(null);
    setError('');
    void verifyModelProfile(command)
      .then((value) => {
        if (active) setProfile(value);
      })
      .catch((error) => {
        // The message alone: String(error) read "Error: The profile engine did not report…".
        if (active) setError(error instanceof Error ? error.message : String(error));
      });
    return () => {
      active = false;
    };
  }, [command, attempt]);
  return { profile, error, retry: useCallback(() => setAttempt((value) => value + 1), []) };
}

/** The catalog page's heading, the same before the profile is identified as after. */
export function ModelCatalogHeading() {
  const { t } = useDesktopText();
  return (
    <header className="settings-section-heading">
      <div>
        <span className="eyebrow">{t('modelCatalog.eyebrow')}</span>
        <h2>{t('modelCatalog.title')}</h2>
        <p>{t('modelCatalog.intro')}</p>
      </div>
    </header>
  );
}
