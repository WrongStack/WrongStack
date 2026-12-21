import { readFileSync } from 'node:fs';

// Expected channels must not be inferred from successful lookups. Each pattern
// selects one release in the version column, never a source URL or peer range.
export const primary = /^v?(\d+(?:\.\d+){1,2})(?=\s|$|[;,])/i;
export const channels = new Map([
  [
    'node.js',
    [
      ['nodeCurrent', /^(?:Node\.js\s+)?v?(\d+\.\d+\.\d+)(?=\s|$|[;,)])/i],
      ['nodeLts', /LTS\s+v?(\d+\.\d+\.\d+)(?=\s|$|[;,)])/i],
    ],
  ],
  [
    'flutter',
    [
      ['flutter', primary],
      ['dart', /bundled Dart(?: SDK)?\s+(\d+\.\d+\.\d+)(?=\s|$|[;,)])/i],
    ],
  ],
  [
    '.net',
    [
      ['dotnetSdk', /SDK\s+(\d+\.\d+\.\d+)(?=\s|$|[;,)])/i],
      ['dotnetRuntime', /runtime\s+(\d+\.\d+\.\d+)(?=\s|$|[;,)])/i],
    ],
  ],
  [
    'nginx',
    [
      ['nginxStable', /\bstable\s+(\d+\.\d+\.\d+)(?=\s|$|[;,)])/i],
      ['nginxMainline', /mainline\s+(\d+\.\d+\.\d+)(?=\s|$|[;,)])/i],
    ],
  ],
  ['systemd upstream', [['systemd', /^(\d+(?:\.\d+)?)(?=\s|$)/]]],
]);
for (const [label, key] of Object.entries({
  'node bookworm slim': 'nodeBookwormSlim',
  bun: 'bun',
  go: 'go',
  rust: 'rust',
  python: 'python',
  'spring boot': 'springBoot',
  php: 'php',
  laravel: 'laravel',
  swift: 'swift',
  kotlin: 'kotlin',
  gradle: 'gradle',
  'docker engine': 'docker',
  'docker compose': 'compose',
  caddy: 'caddy',
  traefik: 'traefik',
  kubernetes: 'kubernetes',
  terraform: 'terraform',
  opentofu: 'opentofu',
  pulumi: 'pulumi',
  'redis server': 'redisServer',
}))
  channels.set(label, [[key, primary]]);

export const aliases = new Map([
  ['manim community', 'manim'],
  ['ai (vercel ai sdk)', 'ai'],
  ['graphql.js', 'graphql'],
  ['aws s3 sdk', '@aws-sdk/client-s3'],
  ['next.js', 'next'],
  ['react native', 'react-native'],
]);

/** Parse a stable npm semver core; release candidates/betas are intentionally excluded. */
export function stableVersionParts(version) {
  if (typeof version !== 'string') return undefined;
  const match =
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(
      version,
    );
  if (!match) return undefined;
  const parts = match.slice(1, 4).map(Number);
  return parts.every(Number.isSafeInteger) ? parts : undefined;
}

export function compareParts(a, b) {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

// Compare like channels only. Short release identifiers are valid for some
// upstream projects (JDK, systemd, PostgreSQL), never an npm range or tag.
function parts(version, minimum) {
  if (typeof version !== 'string') return;
  if (/^\d+\.\d+p\d+$/.test(minimum)) {
    if (!/^\d+\.\d+p\d+$/.test(version)) return;
    return stableVersionParts(version.replace('p', '.'));
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(minimum)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(version)) return;
    const date = new Date(version);
    if (Number.isFinite(date.getTime()) && date.toISOString().startsWith(version))
      return version.split('-').map(Number);
    return;
  }
  const count = minimum.split('+')[0].split('.').length;
  if (count < 3 && /^\d+(?:\.\d+)?$/.test(version)) {
    const size = version.split('.').length;
    if (size >= count) version += '.0'.repeat(3 - size);
  }
  return stableVersionParts(version);
}

export function checkTarget(name, minimum, target, previous, resolved = []) {
  if (!minimum) throw new Error('No bundled minimum for ' + name);
  const candidate = parts(target, minimum);
  const floor = parts(minimum, minimum);
  if (!floor || !candidate || compareParts(candidate, floor) < 0) {
    throw new Error(name + ' requires an exact stable release >= ' + minimum + '; got ' + target);
  }
  if (previous !== undefined) {
    const baseline = parts(previous, minimum);
    if (!baseline) throw new Error('Expected previous exact release for ' + name);
    if (compareParts(candidate, baseline) < 0)
      throw new Error(name + ' downgrade from ' + previous + ' to ' + target);
  }
  for (const version of resolved) {
    if (version !== target)
      throw new Error('Expected all ' + name + ' resolutions to match ' + target);
  }
}

// Only the checked release column and selected snapshot versions are floors.
// Never infer one from peer ranges, latest tags, migration notes or metadata.
export function loadMinimums({ npmOnly = false } = {}) {
  const read = (file) => readFileSync(new URL('../references/' + file, import.meta.url), 'utf8');
  const floors = new Map();
  function record(name, version) {
    if (typeof name !== 'string' || !name || typeof version !== 'string')
      throw new Error('Invalid minimum for ' + name);
    const key = name.toLowerCase();
    const prior = floors.get(key);
    const parsed = parts(version, version);
    if (!parsed) throw new Error('Invalid minimum for ' + key + ': ' + version);
    if (!prior || compareParts(parsed, parts(prior, prior)) > 0) floors.set(key, version);
  }
  for (const entry of JSON.parse(read('stable-registry-check.json'))) {
    if (!stableVersionParts(entry.version))
      throw new Error('Invalid snapshot version for ' + entry.package);
    record(entry.package, entry.version);
  }
  for (const line of read('current-versions.md').split(/\r?\n/)) {
    if (!line.startsWith('|')) continue;
    // Toolchains and other registries can have unrelated namesakes on npm.
    if (npmOnly && !line.includes('https://registry.npmjs.org/')) continue;
    const [, labels, cell] = line
      .replace(/[`*]/g, '')
      .split('|')
      .map((s) => s.trim());
    if (/^(package|technology|:?-+)$/i.test(labels)) continue;
    for (const label of labels.split(',')) {
      const lower = label.trim().toLowerCase();
      const key = aliases.get(lower) ?? lower;
      const group = channels.get(key);
      if (group) {
        for (const [channel, pattern] of group) record(channel, cell.match(pattern)?.[1]);
      } else {
        record(
          key,
          cell.match(/^v?(\d{4}-\d{2}-\d{2}|\d+(?:\.\d+){0,2}(?:p\d+)?)(?=\s|$|[;,])/i)?.[1],
        );
      }
    }
  }
  return floors;
}

export function minimumFor(floors, name) {
  const lower = name.toLowerCase();
  const key = aliases.get(lower) ?? lower;
  return floors.get(channels.get(key)?.[0][0].toLowerCase() ?? key);
}
