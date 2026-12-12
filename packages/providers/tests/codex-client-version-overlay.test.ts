import { mergeModelsPayload } from '@wrongstack/core/utils';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyCatalogCodexClientVersion,
  CODEX_CLIENT_VERSION,
  codexClientVersion,
  codexClientVersionFromCatalog,
  followCatalogCodexClientVersion,
} from '../src/oauth/codex-protocol.js';

function bump(version: string, by: number): string {
  const [major, minor, patch] = version.split('.').map(Number);
  return `${major}.${(minor ?? 0) + by}.${patch}`;
}

const newer = bump(CODEX_CLIENT_VERSION, 3);
const older = bump(CODEX_CLIENT_VERSION, -3);

function overlay(codex?: string, chatgpt?: string) {
  return {
    'openai-codex': { id: 'openai-codex', name: 'c', client_version: codex, models: {} },
    'openai-chatgpt': { id: 'openai-chatgpt', name: 'g', client_version: chatgpt, models: {} },
  };
}

afterEach(() => applyCatalogCodexClientVersion(undefined));

describe('Codex client_version carried by the overlay', () => {
  it('raises the pin to the newest valid version of the two account entries', () => {
    const highest = bump(CODEX_CLIENT_VERSION, 5);
    expect(codexClientVersionFromCatalog(overlay(newer, highest))).toBe(highest);
    applyCatalogCodexClientVersion(overlay(newer));
    expect(codexClientVersion({})).toBe(newer);
  });

  it('never lowers the pin and ignores non-semver values', () => {
    for (const value of [older, CODEX_CLIENT_VERSION, 'latest', '1.2', ' ', undefined]) {
      applyCatalogCodexClientVersion(overlay(value));
      expect(codexClientVersion({})).toBe(CODEX_CLIENT_VERSION);
    }
    expect(codexClientVersionFromCatalog(null)).toBeUndefined();
    expect(codexClientVersionFromCatalog({ 'openai-codex': 'x' })).toBeUndefined();
  });

  it('leaves the environment override in charge', () => {
    applyCatalogCodexClientVersion(overlay(newer));
    expect(codexClientVersion({ WRONGSTACK_CODEX_CLIENT_VERSION: '0.150.0' })).toBe('0.150.0');
  });

  it('follows every catalog publish, including one that drops the field', () => {
    let listener: ((payload: never) => void) | undefined;
    const unsubscribe = followCatalogCodexClientVersion({
      onCatalogChanged(l) {
        listener = l as (payload: never) => void;
        return () => {
          listener = undefined;
        };
      },
    });
    listener?.(overlay(newer) as never);
    expect(codexClientVersion({})).toBe(newer);
    listener?.(overlay() as never);
    expect(codexClientVersion({})).toBe(CODEX_CLIENT_VERSION);
    unsubscribe();
    expect(listener).toBeUndefined();
  });

  it('keeps the value where every bundled copy of this module reads it', () => {
    // The build emits codex-protocol into both the main and the /oauth entry:
    // boot writes through one copy and account discovery reads through the other.
    const slot = Symbol.for('wrongstack.providers.codexCatalogClientVersion');
    const host = globalThis as unknown as Record<symbol, { version?: string }>;
    applyCatalogCodexClientVersion(overlay(newer));
    expect(host[slot]?.version).toBe(newer);
    host[slot] = { version: bump(CODEX_CLIENT_VERSION, 7) };
    expect(codexClientVersion({})).toBe(bump(CODEX_CLIENT_VERSION, 7));
  });

  it('survives the catalog merge when models.dev also lists the provider', () => {
    const base = { 'openai-codex': { id: 'openai-codex', name: 'base', models: {} } };
    const merged = mergeModelsPayload(base, overlay(newer));
    expect(merged['openai-codex']?.client_version).toBe(newer);
    // A later runtime overlay without the field keeps it.
    const discovered = { 'openai-codex': { id: 'openai-codex', name: 'live', models: {} } };
    expect(mergeModelsPayload(merged, discovered)['openai-codex']?.client_version).toBe(newer);
  });
});
