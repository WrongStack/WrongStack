/**
 * A path in ordinary Windows spelling for display: the extended-length prefixes `\\?\D:\…` and
 * `\\?\UNC\server\share` read as `D:\…` and `\\server\share`. The canonical path stays as it is
 * everywhere else (keys, commands, comparisons); only labels and tooltips use this form.
 */
export function displayPath(path: string): string {
  return path.replace(/^\\\\\?\\UNC\\/i, '\\\\').replace(/^\\\\\?\\(?=[a-z]:\\)/i, '');
}
