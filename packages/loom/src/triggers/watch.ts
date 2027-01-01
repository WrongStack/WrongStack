import { type FSWatcher, watch } from 'node:fs';

/** `**` any depth, `*` within a segment, `?` one character. Paths use `/`. */
export function globToRegExp(glob: string): RegExp {
  let out = '';
  for (let i = 0; i < glob.length; i += 1) {
    const ch = glob.charAt(i);
    if (ch === '*' && glob.charAt(i + 1) === '*') {
      // As a whole segment, `**/` is zero or more folders: `**/x.ts` is not `my-x.ts`.
      const segment = i === 0 || glob.charAt(i - 1) === '/';
      i += 1;
      if (glob.charAt(i + 1) === '/') {
        i += 1;
        out += segment ? '(?:.*/)?' : '.*/';
      } else out += '.*';
    } else if (ch === '*') out += '[^/]*';
    else if (ch === '?') out += '[^/]';
    else out += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${out}$`);
}

/** Tool directories at any depth: a workspace package has its own node_modules. */
const IGNORED = /(?:^|\/)(\.git|\.wrongstack|node_modules|\.temp_files)(\/|$)/;

/**
 * One recursive watcher on the project root, shared by every armed watch
 * trigger. It records the last time a matching path changed; the scheduler
 * decides when that becomes a run (debounce, and never while Loom's own runs
 * are editing the tree).
 */
export class ProjectWatcher {
  private watcher: FSWatcher | null = null;
  private patterns = new Map<string, RegExp[]>();
  /** Trigger key → time of the last matching change. */
  readonly changedAt = new Map<string, number>();

  constructor(
    private readonly root: string,
    private readonly now: () => number = Date.now,
  ) {}

  setTriggers(triggers: ReadonlyMap<string, readonly string[]>): void {
    this.patterns = new Map([...triggers].map(([key, globs]) => [key, globs.map(globToRegExp)]));
    for (const key of [...this.changedAt.keys()]) {
      if (!this.patterns.has(key)) this.changedAt.delete(key);
    }
    if (this.patterns.size > 0 && !this.watcher) {
      this.watcher = watch(this.root, { recursive: true }, (_event, file) => {
        if (file) this.record(String(file));
      });
      this.watcher.on('error', () => undefined);
    } else if (this.patterns.size === 0) this.close();
  }

  /** Exposed for tests and for platforms that deliver events another way. */
  record(file: string): void {
    const rel = file.replace(/\\/g, '/');
    if (IGNORED.test(rel)) return;
    for (const [key, regexes] of this.patterns) {
      if (regexes.some((r) => r.test(rel))) this.changedAt.set(key, this.now());
    }
  }

  close(): void {
    this.watcher?.close();
    this.watcher = null;
    this.changedAt.clear();
  }
}
