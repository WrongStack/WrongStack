import { describe, expect, it } from 'vitest';
import { resolveSendType } from '../src/mailbox-message-codec.js';
import { checkMailboxSendType, normalizeRecipient } from '../src/mailbox-predicates.js';

// Session ids are case-sensitive (ULID-shaped). Only the `@session:` alias
// prefix is case-insensitive — like the `all` and bare `@session` aliases the
// canonicalizer already folds — because every reader of the canonical address
// (`checkMailboxSendType`, `resolveSendType`'s broadcast default, recipient
// resolution) matches the prefix case-sensitively.
const SESSION_ID = '01J8ZK4M2Q7X9V3T5B6N8C0D1E';
const CANONICAL = `@session:${SESSION_ID}`;
const MIXED_CASE = `@Session:${SESSION_ID}`;
const UPPER_CASE = `@SESSION:${SESSION_ID}`;

describe('recipient canonicalization', () => {
  it.each([MIXED_CASE, UPPER_CASE])('folds the session alias prefix of %j', (input) => {
    expect(normalizeRecipient(input, 'sender-session')).toBe(CANONICAL);
  });

  it('keeps the session id spelling, which is case-sensitive', () => {
    // Only the prefix is an alias; lowercasing the id would address a
    // different session (production ids are upper-case ULIDs).
    expect(normalizeRecipient('@Session:Mixed-Case-Id', 'sender-session')).toBe(
      '@session:Mixed-Case-Id',
    );
  });

  it('trims surrounding whitespace around a session address', () => {
    expect(normalizeRecipient(`  ${MIXED_CASE}  `, 'sender-session')).toBe(CANONICAL);
  });

  it('leaves the other aliases, plain recipients and empty ids as before', () => {
    expect(normalizeRecipient('ALL')).toBe('*');
    expect(normalizeRecipient(' all ')).toBe('*');
    expect(normalizeRecipient('@Session', 'sender-session')).toBe('@session:sender-session');
    expect(normalizeRecipient('leader')).toBe('leader');
    expect(normalizeRecipient('Leader@a1b2c3d4')).toBe('Leader@a1b2c3d4');
    // An address with no id is still the prefix form, not a broadcast alias.
    expect(normalizeRecipient('@Session:', 'sender-session')).toBe('@session:');
  });
});

describe('send-type guard over the canonical session address', () => {
  it.each(['assign', 'steer'] as const)('rejects %s to a case variant of a session address', (type) => {
    expect(checkMailboxSendType(type, normalizeRecipient(MIXED_CASE, 'sender-session')).ok).toBe(
      false,
    );
    expect(() => resolveSendType(type, normalizeRecipient(MIXED_CASE, 'sender-session'))).toThrow(
      TypeError,
    );
    // Control: the canonical spelling is rejected for the same reason.
    expect(checkMailboxSendType(type, normalizeRecipient(CANONICAL, 'sender-session')).ok).toBe(
      false,
    );
  });

  it('still accepts a non-ambiguous type to the same address', () => {
    expect(checkMailboxSendType('note', normalizeRecipient(MIXED_CASE, 'sender-session')).ok).toBe(
      true,
    );
  });

  it('defaults an untyped send to broadcast, matching the canonical spelling', () => {
    expect(resolveSendType(undefined, normalizeRecipient(MIXED_CASE, 'sender-session'))).toBe(
      'broadcast',
    );
    expect(resolveSendType(undefined, normalizeRecipient(CANONICAL, 'sender-session'))).toBe(
      'broadcast',
    );
    // Control: a plain agent recipient still defaults to `note`.
    expect(resolveSendType(undefined, 'leader')).toBe('note');
  });
});
