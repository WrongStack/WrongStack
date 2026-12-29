import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { delimiter, dirname, isAbsolute, join, relative, sep } from 'node:path';
import { promisify } from 'node:util';

/** The solve runs under Node's permission model, stable since this version. */
const OLDEST_NODE = 26;

/** 0 when the file does not run, or when it is Bun, which puts itself on the PATH as `node`. */
async function nodeMajor(file: string): Promise<number> {
  try {
    const script = 'process.versions.bun ? 0 : process.versions.node';
    const { stdout } = await promisify(execFile)(file, ['-p', script], {
      timeout: 5000,
      windowsHide: true,
    });
    return Number.parseInt(stdout, 10);
  } catch {
    return 0;
  }
}

/** Node and its bundled npm from this machine's PATH, never from inside the analyzed project. */
export async function findNpm(
  projectRoot: string,
  path = process.env['PATH'] ?? '',
  major: (file: string) => Promise<number> = nodeMajor,
): Promise<{ nodePath: string; npmRoot: string } | undefined> {
  const project = await realpath(projectRoot);
  const outside = (file: string) => {
    const route = relative(project, file);
    return isAbsolute(route) || route === '..' || route.startsWith(`..${sep}`);
  };
  for (const entry of path.split(delimiter)) {
    if (!isAbsolute(entry)) continue;
    const found = join(entry, process.platform === 'win32' ? 'node.exe' : 'node');
    if (!existsSync(found)) continue;
    const nodePath = await realpath(found);
    for (const root of ['node_modules/npm', '../lib/node_modules/npm']) {
      const npmRoot = join(dirname(nodePath), root);
      if (!existsSync(join(npmRoot, 'node_modules/@npmcli/arborist/package.json'))) continue;
      if (outside(nodePath) && outside(npmRoot) && (await major(nodePath)) >= OLDEST_NODE)
        return { nodePath, npmRoot };
    }
  }
  return undefined;
}
