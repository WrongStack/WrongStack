import { constructPurl, normalizePypiName } from '../registry/purl.js';
import type { Evidence, DependencyObservation as Row } from '../types.js';
import { stripInlineComment } from './parse-utils.js';

export interface LockNode {
  name: string;
  version: string;
  children: { name: string; version?: string | undefined }[];
  license?: string | undefined;
  framework?: string;
  packageName?: string;
}

/** Resolve only within one adapter invocation. Never guess which of several copies owns an edge. */
export function connectLock(rows: Row[], nodes: LockNode[], proof: Evidence): Row[] {
  const first = rows[0];
  if (!first || !nodes.length) return rows;
  const { ecosystem, workspaceId } = first;
  const key = (name: string) =>
    ecosystem === 'python'
      ? normalizePypiName(name)
      : ecosystem === 'dotnet'
        ? name.toLowerCase()
        : name;
  const index = new Map<string, Map<string, Row>>();
  const remember = (row: Row) => {
    const name = key(row.name);
    const versions = index.get(name) ?? new Map<string, Row>();
    if (row.locked) versions.set(row.locked, row);
    index.set(name, versions);
  };
  for (const row of rows) remember(row);
  const parents = new Map<string, Set<string>>();
  const licenses = new Map<string, string>();
  const frameworks = new Map<string, Set<string>>();
  for (const node of nodes) {
    const versions = index.get(key(node.name));
    let row = versions?.get(node.version);
    if (!row && ['php', 'ruby', 'dotnet', 'elixir'].includes(ecosystem)) {
      const id = `dep-${workspaceId}-${node.name}${versions ? '@' + node.version : ''}`;
      row = {
        id,
        workspaceId,
        ecosystem,
        name: node.name,
        locked: node.version,
        purl: constructPurl(ecosystem, node.packageName ?? node.name, node.version),
        sourceType: 'registry',
        status: 'unknown',
        scope: 'transitive',
        direct: false,
        evidence: [proof],
      };
      rows.push(row);
      remember(row);
    }
    if (!row) continue;
    if (node.license) licenses.set(row.id, node.license);
    if (node.framework) {
      const names = frameworks.get(row.id) ?? new Set<string>();
      names.add(node.framework);
      frameworks.set(row.id, names);
    }
  }
  for (const node of nodes) {
    const parent = index.get(key(node.name))?.get(node.version);
    if (!parent) continue;
    for (const ref of node.children) {
      const candidates = index.get(key(ref.name));
      if (!candidates) continue;
      const child = ref.version
        ? candidates.get(ref.version)
        : candidates.size === 1
          ? candidates.values().next().value
          : undefined;
      if (!child || child.id === parent.id) continue;
      const set = parents.get(child.id) ?? new Set<string>();
      set.add(parent.id);
      parents.set(child.id, set);
    }
  }
  return rows.map((row) => {
    const set = parents.get(row.id);
    const targets = frameworks.get(row.id);
    const license = licenses.get(row.id);
    return {
      ...row,
      ...(set ? { parentIds: [...set].sort() } : {}),
      ...(targets ? { frameworks: [...targets].sort() } : {}),
      ...(license ? { license } : {}),
    };
  });
}

/** Cargo and uv encode dependency lists; Poetry uses package-local TOML tables. */
export function tomlNodes(text: string, python: boolean): LockNode[] {
  const nodes: LockNode[] = [];
  const cleaned = text
    .split('\n')
    .map((line) => stripInlineComment(line).trimStart())
    .join('\n');
  for (const block of cleaned.split(/^\s*\[\[package\]\].*$/m).slice(1)) {
    const fields = block.split(/^\[[\w."'-]+\]/m, 1)[0]!;
    const name = /^name\s*=\s*(["'])([^"']+)\1/m.exec(fields)?.[2];
    const version = /^version\s*=\s*(["'])([^"']+)\1/m.exec(fields)?.[2];
    if (!name || !version) continue;
    const children: LockNode['children'] = [];
    // Quoted text and one nested list (uv: `extra = ["toml"]`) do not end the array.
    const array =
      /^dependencies\s*=\s*\[((?:"[^"\n]*"|'[^'\n]*'|\[[^\]]*\]|[^"'[\]])*)\]/m.exec(fields)?.[1] ??
      '';
    if (python) {
      for (const [entry] of array.matchAll(/\{[^{}]*\}/g)) {
        const child = /\bname\s*=\s*(["'])([^"']+)\1/.exec(entry)?.[2];
        if (child)
          children.push({
            name: child,
            version: /\bversion\s*=\s*(["'])([^"']+)\1/.exec(entry)?.[2],
          });
      }
      const table = block.split(/^\[package\.dependencies\]\s*$/m)[1]?.split(/^\[/m)[0] ?? '';
      for (const match of table.matchAll(/^['"]?([\w.-]+)['"]?\s*=\s*(.*)$/gm))
        if (match[1] && !/optional\s*=\s*true/.test(match[2] ?? ''))
          children.push({ name: match[1] });
    } else
      for (const match of array.matchAll(/["']([\w-]+)(?: ([^ "'()]+))?(?: \([^"'\n]*\))?["']/g))
        if (match[1]) children.push({ name: match[1], version: match[2] });
    nodes.push({ name, version, children });
  }
  return nodes;
}

export function pnpmNodes(content: string): LockNode[] {
  const nodes: LockNode[] = [];
  let current: LockNode | undefined;
  let active = false;
  let deps = false;
  for (const line of content.split(/\r?\n/)) {
    if (line.trimStart().startsWith('#')) continue;
    if (/^\S/.test(line)) active = /^(?:snapshots|packages):/.test(line);
    if (!active) continue;
    if (/^ {2}\S/.test(line)) {
      // The name ends at its own `@`; a peer suffix (`a@1.0.0(b@2.0.0)`) carries more of them.
      const match = /^ {2}['"]?\/?((?:@[^/@:]+\/)?[^@:(]+)@(\d[\w.+-]*)/.exec(line);
      current = undefined;
      deps = false;
      if (match?.[1] && match[2]) {
        current = { name: match[1], version: match[2], children: [] };
        nodes.push(current);
      }
    } else if (/^ {4}\S/.test(line))
      deps = /^ {4}(?:optionalDependencies|dependencies):/.test(line);
    else if (deps && current) {
      // An alias names the installed package first: `string-width-cjs: string-width@4.2.3`.
      const child =
        /^ {6}['"]?([^'": ]+)['"]?:\s+['"]?(?:((?:@[^/@: ]+\/)?[^@/:('" ]+)@)?(\d[\w.+-]*)/.exec(
          line,
        );
      const name = child?.[2] ?? child?.[1];
      if (name && child?.[3]) current.children.push({ name, version: child[3] });
    }
  }
  return nodes;
}

export function gemNodes(text: string): LockNode[] {
  const nodes: LockNode[] = [];
  let current: LockNode | undefined;
  let registry = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\S/.test(line)) {
      registry = line === 'GEM';
      current = undefined;
    }
    if (!registry) continue;
    const spec = /^ {4}([\w.-]+) \(([^ )-]+)/.exec(line);
    const child = /^ {6}([\w.-]+)/.exec(line)?.[1];
    if (spec?.[1] && spec[2]) {
      current = { name: spec[1], version: spec[2], children: [] };
      nodes.push(current);
    } else if (child && current) current.children.push({ name: child });
  }
  return nodes;
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
export function nugetNodes(text: string): LockNode[] {
  let input: unknown;
  try {
    input = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return [];
  }
  if (!record(input)) return [];
  const targets = input.targets ?? input.dependencies;
  if (!record(targets)) return [];
  const nodes: LockNode[] = [];
  for (const [framework, entries] of Object.entries(targets)) {
    if (!record(entries)) continue;
    const versions = new Map<string, string>();
    const members: LockNode[] = [];
    for (const [id, pkg] of Object.entries(entries)) {
      if (!record(pkg) || String(pkg.type).toLowerCase() === 'project') continue;
      const [name, v] = id.split('/');
      const version = v ?? pkg.resolved;
      if (!name || typeof version !== 'string') continue;
      versions.set(name.toLowerCase(), version);
      members.push({
        name,
        version,
        framework,
        children: Object.keys(record(pkg.dependencies) ? pkg.dependencies : {}).map((name) => ({
          name,
        })),
      });
    }
    for (const member of members) {
      member.children = member.children
        .filter((child) => versions.has(child.name.toLowerCase()))
        .map((child) => ({ ...child, version: versions.get(child.name.toLowerCase()) }));
      nodes.push(member);
    }
  }
  return nodes;
}
