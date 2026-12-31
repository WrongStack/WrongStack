import { displayPath } from './display-path';

/** A file path as the project shows it: relative to its root when inside it. */
export function projectPath(file: string, projectRoot: string): string {
  const normalized = displayPath(file).replaceAll('\\', '/');
  const root = displayPath(projectRoot).replaceAll('\\', '/').replace(/\/+$/, '');
  // Check the boundary on the original spelling. Lowercasing can expand a character.
  if (normalized[root.length] !== '/') return normalized;
  const prefix = normalized.slice(0, root.length);
  const windows = /^[a-z]:/i.test(root) || root.startsWith('//');
  return prefix === root || (windows && prefix.toLowerCase() === root.toLowerCase())
    ? normalized.slice(root.length + 1)
    : normalized;
}
