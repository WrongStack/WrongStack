import * as fs from 'node:fs/promises';
import * as path from 'node:path';

/** Real paths of the files to upload; refuses anything outside the project root. */
export async function resolveUploadFiles(projectRoot: string, files: string[]): Promise<string[]> {
  const root = path.resolve(projectRoot);
  const realRoot = await fs.realpath(root);
  const resolved: string[] = [];
  for (const file of files) {
    const absolute = path.resolve(root, file);
    const relative = path.relative(root, absolute);
    // Canonical escape test (same predicate as paths.ts escapesRoot /
    // _util.ts isInsideAny): a legal in-root first segment like `..uploads`
    // yields a relative path that a bare startsWith('..') misreads as a
    // parent traversal and wrongly rejects.
    if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      throw new Error('browser: upload files must stay inside the project root');
    }
    let realFile: string;
    try {
      realFile = await fs.realpath(absolute);
    } catch (error) {
      // A raw ENOENT here surfaced as an opaque errno; report it in the
      // tool's own error style like the other upload validations.
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
        throw new Error(`browser: upload file not found: ${file}`);
      }
      throw error;
    }
    const realRelative = path.relative(realRoot, realFile);
    // Same canonical escape test as the lexical check above, applied to the
    // symlink-resolved real path: an in-root real target under a
    // ..-prefixed directory is legal, not an escape.
    if (
      realRelative === '..' ||
      realRelative.startsWith(`..${path.sep}`) ||
      path.isAbsolute(realRelative)
    ) {
      throw new Error('browser: upload files must not escape the project root through a symlink');
    }
    const stat = await fs.stat(realFile);
    if (!stat.isFile()) throw new Error(`browser: upload target is not a file: ${file}`);
    resolved.push(realFile);
  }
  return resolved;
}
