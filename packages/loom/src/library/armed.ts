import * as path from 'node:path';
import { LoomError } from '../errors.js';
import { readTextOrNull, updateFileExclusive, writeFileAtomic } from '../fs-util.js';
import type { LibraryItem } from './library.js';
import { formatRef } from './library.js';

/**
 * A `triggers:` block in a pipeline file never starts anything by itself
 * (design §6). The user arms a trigger with `wstack loom arm`, which records
 * it here, in the user's own state, pinned to the pipeline's content hash: an
 * edited pipeline stays disarmed until it is armed again.
 */

export interface ArmedTrigger {
  projectRoot: string;
  /** `tier:id` of the pipeline. */
  ref: string;
  /** Index into the pipeline's `triggers:` list. */
  trigger: number;
  hash: string;
  armedAt: string;
}

interface ArmedFile {
  version: 1;
  entries: ArmedTrigger[];
}

function sameProject(a: string, b: string): boolean {
  const norm = (p: string) => {
    const r = path.resolve(p);
    return process.platform === 'win32' ? r.toLowerCase() : r;
  };
  return norm(a) === norm(b);
}

export class ArmedStore {
  constructor(private readonly file: string) {}

  private async read(): Promise<ArmedFile> {
    const text = await readTextOrNull(this.file);
    if (!text) return { version: 1, entries: [] };
    try {
      const parsed = JSON.parse(text) as ArmedFile;
      return Array.isArray(parsed.entries) ? parsed : { version: 1, entries: [] };
    } catch {
      throw new LoomError(
        'parse',
        `Armed-trigger file ${this.file} is not valid JSON; fix or remove it`,
      );
    }
  }

  arm(projectRoot: string, item: LibraryItem, trigger: number): Promise<ArmedTrigger> {
    return updateFileExclusive(this.file, () => this.armNow(projectRoot, item, trigger));
  }

  private async armNow(
    projectRoot: string,
    item: LibraryItem,
    trigger: number,
  ): Promise<ArmedTrigger> {
    const data = await this.read();
    const ref = formatRef(item.ref);
    const entry: ArmedTrigger = {
      projectRoot: path.resolve(projectRoot),
      ref,
      trigger,
      hash: item.hash,
      armedAt: new Date().toISOString(),
    };
    data.entries = data.entries.filter(
      (e) => !(sameProject(e.projectRoot, projectRoot) && e.ref === ref && e.trigger === trigger),
    );
    data.entries.push(entry);
    await writeFileAtomic(this.file, `${JSON.stringify(data, null, 2)}\n`);
    return entry;
  }

  /** Disarm one trigger, or every trigger of the pipeline when `trigger` is omitted. */
  disarm(projectRoot: string, ref: string, trigger?: number): Promise<number> {
    return updateFileExclusive(this.file, () => this.disarmNow(projectRoot, ref, trigger));
  }

  private async disarmNow(projectRoot: string, ref: string, trigger?: number): Promise<number> {
    const data = await this.read();
    const before = data.entries.length;
    data.entries = data.entries.filter(
      (e) =>
        !(
          sameProject(e.projectRoot, projectRoot) &&
          e.ref === ref &&
          (trigger === undefined || e.trigger === trigger)
        ),
    );
    await writeFileAtomic(this.file, `${JSON.stringify(data, null, 2)}\n`);
    return before - data.entries.length;
  }

  async list(projectRoot: string): Promise<ArmedTrigger[]> {
    return (await this.read()).entries.filter((e) => sameProject(e.projectRoot, projectRoot));
  }
}
