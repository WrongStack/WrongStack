import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
  checkDatabase as check,
  snapshot as copy,
  inspect,
  sqlite,
} from '../../packages/core/src/project-state-migration.ts';

export { inspect, sqlite };
export function digest(data) {
  return createHash('sha256').update(data).digest('hex');
}

export const checkDatabase = (file) => check(file, DatabaseSync);
export const snapshot = (base, relative, directory) =>
  copy(base, relative, directory, DatabaseSync);
