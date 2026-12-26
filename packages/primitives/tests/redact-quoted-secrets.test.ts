import { describe, expect, it } from 'vitest';
import { redactCommand, redactSecrets } from '../src/redact-command.js';
import { DefaultSecretScrubber } from '../src/secret-scrubber.js';

describe('primitives edge cases', () => {
  it('redacts quoted and comma-containing Authorization headers', () => {
    expect(redactCommand('Authorization: Bearer "my-super-secret-token"')).not.toContain(
      'my-super-secret-token',
    );
    expect(redactSecrets('Authorization: Bearer "my-super-secret-token"')).not.toContain(
      'my-super-secret-token',
    );
    expect(redactCommand('Authorization: Basic dXNlcjpwYXNz,extra')).not.toContain(',extra');
  });

  it('redacts URL passwords longer than 256 characters', () => {
    const s = new DefaultSecretScrubber();
    const tok = 'x'.repeat(257);
    expect(s.scrub(`https://user:${tok}@example.com`)).not.toContain(tok);
  });

  it('redacts escaped quotes inside -u credentials', () => {
    expect(redactCommand('curl -u "admin:my\\"secret"')).not.toContain('secret');
    expect(redactSecrets('curl -u "admin:my\\"secret"')).not.toContain('secret');
    expect(redactCommand('curl -u "dom\\\\admin\\:se:cret" x')).not.toContain('cret');
    const started = performance.now();
    redactCommand(`-u "${'a:'.repeat(100_000)}`);
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  it('redacts comma- and brace-delimited high_entropy_env values', () => {
    const s = new DefaultSecretScrubber();
    const secret = '1234567890123456789012345';
    expect(s.scrub(`API_KEY=${secret},NEXT=1`)).not.toContain(secret);
    expect(s.scrub(`{API_KEY=${secret}}`)).not.toContain(secret);
    expect(s.scrub(`{ API_KEY: '${secret}', a: 1 }`)).not.toContain(secret);
    // Source code that names a variable is not a secret.
    const code = '{ API_KEY: process.env.SERVICE_API_KEY, NEXT: 1 }';
    expect(s.scrub(code)).toBe(code);
  });

  it('redacts multiline JSON secret field values', () => {
    expect(redactCommand('{"password":"part1\npart2"}')).not.toContain('part1');
    expect(redactSecrets('{"password":"part1\npart2"}')).not.toContain('part1');
  });

  it('ends an escaped JSON value on its own quote and hides a quote inside a value', () => {
    const inShell = String.raw`curl -d "{\"password\":\"abc\",\"user\":\"bob\"}" http://x`;
    expect(redactCommand(inShell)).not.toContain('abc');
    expect(redactCommand(inShell)).toContain('bob');
    expect(redactSecrets(String.raw`{"password":"pa\"ss-end","user":"bob"}`)).not.toContain(
      'ss-end',
    );
    expect(
      redactSecrets(String.raw`"{\"password\":\"pa\\\"ss-end\",\"user\":\"bob\"}"`),
    ).not.toContain('ss-end');
  });
});
