import { describe, expect, it } from 'vitest';
import { DefaultSecretScrubber } from '../src/secret-scrubber.js';

/**
 * A plain-text API-key REQUEST HEADER line carried a live key verbatim into
 * every sink the scrubber gates (session JSONL/MD, daily summary, root index,
 * HQ broadcast, telemetry).
 *
 * The catalog already treats these header names as credential keys: the JSON
 * spelling is `json_credential_key`, and `redact-command.ts` redacts the same
 * header when it appears in a command. Arbitrary persisted text — a `curl -v`
 * request dump, a proxy/gateway debug line, an error body echoing headers —
 * had no rule, so an Anthropic / Azure / Google key sat after the exact header
 * name the project calls a credential and reached disk unchanged.
 *
 * Values are assembled at runtime so no credential-shaped literal lives here.
 */
const scrubber = new DefaultSecretScrubber();

/** Prefix-less 40-hex credential: no prefix pattern can catch it. */
const TOKEN = Array.from({ length: 40 }, (_, i) => '0123456789abcdef'[(i * 7 + 3) % 16]).join('');
const SHORT = 'not-a-real-key';

const requestHeader = (name: string, value: string) => ['> ', name, ': ', value].join('');
const jsonField = (key: string, value: string) =>
  ['{', '"', key, '": ', '"', value, '"', '}'].join('');

describe('plain-text API-key header lines', () => {
  it.each([
    ['curl -v lowercase', 'x-api-key'],
    ['canonical Title-Case', 'X-Api-Key'],
    ['Azure api-key', 'api-key'],
    ['Google x-goog-api-key', 'X-Goog-Api-Key'],
  ])('redacts a %s header value', (_label, name) => {
    const out = scrubber.scrub(requestHeader(name, TOKEN));
    expect(out).not.toContain(TOKEN);
    expect(out).toContain('[REDACTED:api_key_header]');
  });

  it('redacts a header quoted inside provider error text', () => {
    const text = ['401 from gateway: ', requestHeader('x-api-key', TOKEN), ' (invalid)'].join('');
    expect(scrubber.scrub(text)).not.toContain(TOKEN);
  });

  it('is idempotent', () => {
    const once = scrubber.scrub(requestHeader('x-api-key', TOKEN));
    expect(scrubber.scrub(once)).toBe(once);
  });

  it('still redacts the JSON spelling (control)', () => {
    const out = scrubber.scrub(jsonField('x-api-key', TOKEN));
    expect(out).not.toContain(TOKEN);
    expect(out).toContain('[REDACTED:json_credential_key]');
  });
});

describe('plain-text API-key header false positives', () => {
  it.each([
    ['benign content type', requestHeader('content-type', 'application/json')],
    ['benign request id', requestHeader('x-request-id', 'deadbeefdeadbeefdeadbeefdeadbeef')],
    ['short placeholder value', requestHeader('x-api-key', SHORT)],
    ['prose naming the header', 'the x-api-key header must be configured before use'],
  ])('leaves %s alone', (_label, text) => {
    expect(scrubber.scrub(text)).toBe(text);
  });
});
