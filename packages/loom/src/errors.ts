import { toErrorMessage } from '@wrongstack/primitives';
import type { ValidationIssue } from './types.js';

export type LoomErrorKind =
  | 'parse'
  | 'validation'
  | 'expression'
  | 'not-found'
  | 'no-route'
  | 'loop-exhausted'
  | 'stalled'
  | 'budget'
  | 'node-failed'
  | 'output-schema'
  | 'lease-busy'
  | 'stale-approval'
  | 'cancelled'
  | 'unsupported'
  | 'waiting'
  | 'untrusted'
  | 'child-failed';

export class LoomError extends Error {
  readonly kind: LoomErrorKind;
  readonly issues: ValidationIssue[];
  constructor(kind: LoomErrorKind, message: string, issues: ValidationIssue[] = []) {
    super(message);
    this.name = 'LoomError';
    this.kind = kind;
    this.issues = issues;
  }
}

export function errorMessage(err: unknown): string {
  return toErrorMessage(err);
}
