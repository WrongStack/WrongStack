import fs from 'node:fs';
import path from 'node:path';
import { buildReplacementPairs } from './version-prose.mjs';

// Expected channels must not be inferred from successful lookups. Each pattern
// selects one release in the version column, never a source URL or peer range.
const primary = /^v?(\d+(?:\.\d+){1,2})(?=\s|$|[;,])/i;
const channels = new Map([
  [
    'node.js',
    [
      ['nodeCurrent', /^(?:Node\.js\s+)?v?(\d+\.\d+\.\d+)/i],
      ['nodeLts', /LTS\s+v?(\d+\.\d+\.\d+)/i],
    ],
  ],
  [
    'flutter',
    [
      ['flutter', primary],
      ['dart', /bundled Dart(?: SDK)?\s+(\d+\.\d+\.\d+)/i],
    ],
  ],
  [
    '.net',
    [
      ['dotnetSdk', /SDK\s+(\d+\.\d+\.\d+)/i],
      ['dotnetRuntime', /runtime\s+(\d+\.\d+\.\d+)/i],
    ],
  ],
  [
    'nginx',
    [
      ['nginxStable', /\bstable\s+(\d+\.\d+\.\d+)/i],
      ['nginxMainline', /mainline\s+(\d+\.\d+\.\d+)/i],
    ],
  ],
  ['systemd upstream', [['systemd', /^(\d+(?:\.\d+)?)(?=\s|$)/]]],
]);
for (const [label, key] of Object.entries({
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

const aliases = new Map([
  ['manim community', 'manim'],
  ['ai (vercel ai sdk)', 'ai'],
  ['graphql.js', 'graphql'],
  ['aws s3 sdk', '@aws-sdk/client-s3'],
  ['next.js', 'next'],
  ['react native', 'react-native'],
]);

function checkSnapshot(file, names, npmMap, report) {
  const location = path.basename(file);
  let entries;
  try {
    entries = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    report.unavailable(location, error.code ?? 'invalid JSON');
    return;
  }
  if (!Array.isArray(entries)) {
    report.unavailable(location, 'expected array');
    return;
  }
  const seen = new Set();
  for (const entry of entries) {
    const name = entry?.package;
    if (!names.includes(name)) {
      report.drift(location, `${name ?? 'invalid record'}: unexpected`);
      continue;
    }
    if (seen.has(name)) report.drift(location, `${name}: duplicate`);
    seen.add(name);
    const live = npmMap[name];
    if (!live?.version) continue;
    report.compare(location, name, entry.version, live.version);
    // A stable tag tracking the version is one change, not two. Preserve
    // independent tag drift (for example, an RC moving between checks).
    if (entry.latestTag !== entry.version || live.latestTag !== live.version) {
      report.compare(location, `${name} latest tag`, entry.latestTag, live.latestTag);
    }
  }
  for (const name of names) if (!seen.has(name)) report.drift(location, `${name}: missing`);
}

function checkRow(location, labels, cell, sources, report) {
  for (const label of labels.split(',')) {
    const lower = label.trim().toLowerCase();
    const key = aliases.get(lower) ?? lower;
    const runtime = channels.get(key);
    if (runtime) {
      for (const [name, pattern] of runtime) {
        report.compare(location, name, cell.match(pattern)?.[1], sources.eco[name]);
      }
      continue;
    }
    const pkg = sources.packages.get(key);
    if (!pkg) {
      report.manual(location, label.trim());
      continue;
    }
    report.compare(location, pkg.name, cell.match(primary)?.[1], pkg.version);
    const latest = cell.match(/latest tag\s+([^\s)]+)/i)?.[1];
    if (latest) report.compare(location, `${pkg.name} latest tag`, latest, pkg.latestTag);
  }
}

function checkMarkdown(file, text, sources, report) {
  let table = false;
  let rows = 0;
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    const location = `${file}:${index + 1}`;
    if (line.includes('|')) {
      const [labels, cell] = line
        .trim()
        .replace(/^\|/, '')
        .split('|', 2)
        .map((part) => part.replace(/[`*]/g, '').trim());
      if (
        /^(package|technology)$/i.test(labels) &&
        /^(latest stable|checked release\/channel|version)$/i.test(cell)
      ) {
        table = true;
        continue;
      }
      if (table && cell !== undefined) {
        if (!/^:?-+:?$/.test(labels)) {
          rows++;
          checkRow(location, labels, cell, sources, report);
        }
        continue;
      }
    }
    table = false;
    // Prose matching mirrors supported sync patterns, without date rewrites.
    // Only print the matched reference, not the surrounding document.
    for (const [pattern, replacement] of sources.pairs) {
      for (const match of line.matchAll(pattern)) {
        const from = match[0];
        const to = from.replace(pattern, replacement);
        if (from !== to) report.drift(location, `${from} -> ${to}`);
      }
    }
  }
  return rows;
}

/** Read-only: never use the stored value in lieu of an unavailable lookup. */
export function reportVersionDrift({
  skillsRoot,
  registryCheckPath,
  currentVersionsPath,
  mdFiles,
  snapshotPackages,
  npmMap,
  pypiMap,
  eco,
}) {
  const unavailable = [];
  const drift = [];
  const manual = [];
  const report = {
    unavailable(source, reason) {
      unavailable.push(`Unavailable ${source}: ${reason ?? 'no valid stable release'}`);
    },
    drift(location, message) {
      drift.push(`${location}: ${message}`);
    },
    manual(location, name) {
      manual.push(`${location}: Manual review: ${name}`);
    },
    compare(location, name, from, to) {
      if (!to) return;
      if (from !== to)
        report.drift(location, `${name}: ${from ?? 'missing or unrecognized'} -> ${to}`);
    },
  };
  const packages = new Map();
  for (const [name, result] of Object.entries(npmMap)) {
    if (!result.version) report.unavailable(`npm:${name}`, result.error);
    packages.set(name, { name, ...result });
  }
  for (const [name, version] of Object.entries(pypiMap)) {
    if (!version) report.unavailable(`PyPI:${name}`);
    packages.set(name.toLowerCase(), { name, version });
  }
  for (const group of channels.values()) {
    for (const [name] of group) if (!eco[name]) report.unavailable(`ecosystem:${name}`);
  }
  // The Dockerfile examples are prose-only, with no row in the runtime table.
  if (!eco.nodeBookwormSlim) report.unavailable('ecosystem:nodeBookwormSlim');
  checkSnapshot(registryCheckPath, snapshotPackages, npmMap, report);
  const registryCount = drift.length;
  const sources = { packages, eco, pairs: buildReplacementPairs(npmMap, pypiMap, eco) };
  let rows = 0;
  let bodies = 0;
  let compact = 0;
  let resources = 0;
  if (!mdFiles.includes(currentVersionsPath))
    report.unavailable(path.basename(currentVersionsPath), 'missing file');
  for (const file of mdFiles.sort()) {
    const relative = path.relative(skillsRoot, file).split(path.sep).join('/');
    const before = drift.length;
    const count = checkMarkdown(relative, fs.readFileSync(file, 'utf8'), sources, report);
    if (file === currentVersionsPath && !count)
      report.unavailable(relative, 'no version table rows');
    rows += count;
    if (drift.length === before) continue;
    if (relative.endsWith('/SKILL.md')) bodies++;
    else if (relative.endsWith('/SKILL.save.md')) compact++;
    else resources++;
  }
  for (const message of [...unavailable, ...manual, ...drift]) console.log(message);
  console.log(
    `Scanned ${mdFiles.length} Markdown files, ${rows} version rows; ${manual.length} manual review, ${unavailable.length} unavailable.`,
  );
  if (drift.length) {
    console.log(
      `Drift: ${registryCount} registry findings; ${drift.length - registryCount} Markdown differences across ${bodies} skills (SKILL.md), ${compact} compact files and ${resources} resources.`,
    );
  } else if (!unavailable.length) console.log('No drift in checked references.');
  if (unavailable.length) {
    console.log('Incomplete verification; no files written.');
    return 2;
  }
  return drift.length ? 1 : 0;
}
