import { stripBom } from './parse-utils.js';
import type { LockNode } from './relationships.js';

/** Resolve descriptors, not just package names: two ranges may have different locks. */
export function yarnNodes(text: string, specs: ReadonlyMap<string, string>): LockNode[] {
  const nodes: LockNode[] = [];
  let parent: LockNode | undefined;
  let children = false;
  for (const line of stripBom(text).split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    if (/^\S/.test(line)) {
      parent = undefined;
      children = false;
      const head = /^"?((?:@[^/]+\/)?[^@]+)@([^,]+?)(?:"?,|"?:\s*$)/.exec(line);
      if (!head?.[1] || !head[2]) continue;
      const range = head[2].replace(/^npm:/, '');
      const version = specs.get(`${head[1]}@${range}`);
      if (version) {
        parent = { name: alias(range) ?? head[1], version, children: [] };
        nodes.push(parent);
      }
    } else if (/^ {2}\S/.test(line))
      children = /^ {2}(?:optionalDependencies|dependencies):/.test(line);
    else if (parent && children) {
      const ref = /^ {4}"?([^" :]+)"?:?\s+"?([^"]+?)"?\s*$/.exec(line);
      if (!ref?.[1] || !ref[2]) continue;
      const spec = ref[2].replace(/^npm:/, '');
      const version = specs.get(`${ref[1]}@${spec}`);
      if (version) parent.children.push({ name: alias(spec) ?? ref[1], version });
    }
  }
  return nodes;
}
function alias(spec: string) {
  return /^((?:@[^/]+\/)?[^@]+)@/.exec(spec)?.[1];
}

/** Bun records the closest installed copy, falling back through enclosing package paths. */
export function bunNodes(packages: Record<string, unknown>): LockNode[] {
  const nodes = new Map<string, LockNode>();
  for (const [path, value] of Object.entries(packages)) {
    if (!Array.isArray(value) || typeof value[0] !== 'string') continue;
    const id = /^(.+)@(\d[\w.+-]*)$/.exec(value[0]);
    if (id?.[1] && id[2]) nodes.set(path, { name: id[1], version: id[2], children: [] });
  }
  for (const [path, parent] of nodes) {
    const entry = packages[path];
    const meta = Array.isArray(entry) ? entry[2] : undefined;
    for (const name of Object.keys({ ...meta?.dependencies, ...meta?.optionalDependencies })) {
      let prefix = path;
      for (;;) {
        const key = prefix ? `${prefix}/${name}` : name;
        if (Object.hasOwn(packages, key)) {
          const child = nodes.get(key);
          if (child) parent.children.push({ name: child.name, version: child.version });
          break;
        }
        if (!prefix || prefix.endsWith('/')) break;
        prefix = prefix.replace(/(?:^|\/)(?:@[^/]+\/)?[^/]+$/, '');
      }
    }
  }
  return [...nodes.values()];
}
