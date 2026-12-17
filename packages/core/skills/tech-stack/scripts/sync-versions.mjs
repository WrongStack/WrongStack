#!/usr/bin/env bun
/**
 * WrongStack Skill & Registry Version Synchronizer
 *
 * Queries live upstream registries (npm, PyPI, Node.js, Go, Rust, .NET, Flutter,
 * Gradle, Maven Central, HashiCorp Checkpoint, Kubernetes, PHP, Python, Nginx,
 * and GitHub Releases), detects version drift against `stable-registry-check.json`
 * and `current-versions.md`, and optionally updates all bundled/workspace skills
 * and runs `check-bundle.ts`.
 *
 * Usage:
 *   bun run skill:check-versions
 *   bun run skill:sync-versions
 *   bun packages/core/skills/tech-stack/scripts/sync-versions.mjs --help
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectPackage, selectStableVersion, stableVersionParts } from './check-versions.mjs';

import { reportVersionDrift } from './version-audit.mjs';
import { buildReplacementPairs } from './version-prose.mjs';

export { buildReplacementPairs };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../../../..');
const skillsRoot = path.join(repoRoot, 'packages/core/skills');
const registryCheckPath = path.join(skillsRoot, 'tech-stack/references/stable-registry-check.json');
const currentVersionsPath = path.join(skillsRoot, 'tech-stack/references/current-versions.md');

export const REGISTRY_SNAPSHOT_PACKAGES = [
  'next',
  'react',
  'motion',
  'three',
  'remotion',
  '@motion-canvas/core',
  '@motion-canvas/2d',
  '@motion-canvas/vite-plugin',
  '@motion-canvas/ffmpeg',
  'expo',
  'react-native',
  'vue',
  'nuxt',
  'svelte',
  '@sveltejs/kit',
  '@angular/core',
  'astro',
  'fastify',
  'express',
  '@modelcontextprotocol/sdk',
  'wrangler',
];

export const EXTENDED_NPM_PACKAGES = [
  'react-dom',
  'typescript',
  '@types/three',
  '@react-three/fiber',
  '@react-three/drei',
  'gsap',
  'tailwindcss',
  '@tailwindcss/browser',
  '@remotion/renderer',
  '@motion-canvas/player',
  '@elevenlabs/client',
  '@fal-ai/client',
  'docx',
  'exceljs',
  'pptxgenjs',
  'vite',
  'vitest',
  '@playwright/test',
  'puppeteer',
  '@angular/compiler-cli',
  '@angular/cli',
  '@tanstack/react-query',
  '@storybook/react',
  'web-features',
  'p5',
  'lucide-react',
  'expo-router',
  'react-native-reanimated',
  '@react-navigation/native',
  'sharp',
  'pdf-lib',
  'pnpm',
  '@biomejs/biome',
  'knip',
  'zod',
  'valibot',
  '@sinclair/typebox',
  'openai',
  '@anthropic-ai/sdk',
  '@google/genai',
  'ai',
  'hono',
  '@nestjs/core',
  'prisma',
  '@prisma/client',
  'drizzle-orm',
  'mongodb',
  'redis',
  'bullmq',
  'socket.io',
  'stripe',
  'better-auth',
  'jose',
  'graphql',
  '@aws-sdk/client-s3',
  '@cloudflare/workers-types',
  'aws-cdk-lib',
  '@pulumi/pulumi',
];

export const PYPI_PACKAGES = [
  'manim',
  'Pillow',
  'python-docx',
  'openpyxl',
  'python-pptx',
  'fastapi',
  'Django',
  'uv',
];

async function fetchJsonSafe(url, timeoutMs = 15_000) {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Accept: 'application/json',
        'User-Agent': 'WrongStack-Skill-Version-Sync/1.0',
      },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchTextSafe(url, timeoutMs = 15_000) {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'User-Agent': 'WrongStack-Skill-Version-Sync/1.0' },
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

async function fetchPyPIVersion(pkg) {
  const data = await fetchJsonSafe(`https://pypi.org/pypi/${pkg}/json`);
  const version = data?.info?.version;
  if (typeof version !== 'string' || !/^\d+(?:\.\d+)+$/.test(version) || data.info.yanked)
    return null;
  if (Array.isArray(data.urls) && !data.urls.some((file) => file && !file.yanked)) return null;
  return version;
}

async function fetchGitHubReleaseTag(repo) {
  const data = await fetchJsonSafe(`https://api.github.com/repos/${repo}/releases/latest`);
  if (data?.draft || data?.prerelease || typeof data?.tag_name !== 'string') return null;
  return data.tag_name.replace(/^(?:bun-v|docker-v|swift-|v)/i, '').replace(/-RELEASE$/i, '');
}

/**
 * Newest stable and newest LTS release from nodejs.org/dist/index.json.
 * The index lists prerelease channels too — Node.js 27 opened an alpha line
 * (`v27.0.0-alpha.…`) ahead of its stable release — so the first entry is not
 * necessarily a stable release and must never be written as one.
 */
export function selectNodeReleases(list) {
  const stable = (Array.isArray(list) ? list : []).filter((item) =>
    /^v\d+\.\d+\.\d+$/.test(String(item?.version ?? '')),
  );
  const current = stable[0];
  const lts = stable.find((item) => item.lts);
  return {
    current: current ? String(current.version).slice(1) : undefined,
    lts: lts ? String(lts.version).slice(1) : undefined,
  };
}

// Runtime releases can precede their images. Only use active, fully versioned
// tags for the example's major and variant. Never follow registry-supplied URLs.
async function nodeBookwormSlimVersion() {
  const tags = 'https://hub.docker.com/v2/namespaces/library/repositories/node/tags';
  const versions = {};
  for (let page = 1; page <= 10; page++) {
    const data = await fetchJsonSafe(`${tags}?name=26.&page_size=100&page=${page}`);
    if (!Array.isArray(data?.results)) return undefined;
    for (const tag of data.results) {
      if (tag?.tag_status !== 'active' || typeof tag.name !== 'string') continue;
      const match = /^(26\.\d+\.\d+)-bookworm-slim$/.exec(tag.name);
      if (match) versions[match[1]] = {};
    }
    if (!data.next) return selectStableVersion(versions);
  }
  return undefined;
}

export async function collectEcosystemVersions() {
  const ecosystem = {};

  await Promise.all([
    (async () => {
      const { current, lts } = selectNodeReleases(
        await fetchJsonSafe('https://nodejs.org/dist/index.json'),
      );
      if (current) ecosystem.nodeCurrent = current;
      if (lts) ecosystem.nodeLts = lts;
    })(),
    (async () => {
      ecosystem.nodeBookwormSlim = await nodeBookwormSlimVersion();
    })(),
    (async () => {
      const list = await fetchJsonSafe('https://go.dev/dl/?mode=json');
      const stable =
        Array.isArray(list) &&
        list.find((r) => r?.stable !== false && /^go\d+\.\d+(?:\.\d+)?$/.test(r?.version));
      if (stable) ecosystem.go = stable.version.slice(2);
    })(),
    (async () => {
      const toml = await fetchTextSafe(
        'https://static.rust-lang.org/dist/channel-rust-stable.toml',
      );
      const m = toml?.match(/\[pkg\.rust\]\s+version\s*=\s*"([0-9]+\.[0-9]+\.[0-9]+)/);
      if (m) ecosystem.rust = m[1];
    })(),
    (async () => {
      const data = await fetchJsonSafe(
        'https://builds.dotnet.microsoft.com/dotnet/release-metadata/releases-index.json',
      );
      const channels = data?.['releases-index'];
      if (!Array.isArray(channels)) return;
      // Compare stable channels numerically. Never mix an SDK and runtime
      // from different release lines or treat a preview as the latest stable.
      let best;
      for (const row of channels) {
        if (!['active', 'maintenance'].includes(row?.['support-phase'])) continue;
        const sdk = row['latest-sdk'];
        const runtime = row['latest-runtime'];
        if (typeof sdk !== 'string' || typeof runtime !== 'string') continue;
        const parts = stableVersionParts(runtime);
        if (!parts || !stableVersionParts(sdk)) continue;
        const [major, minor] = parts;
        const channel = `${major}.${minor}`;
        if (row['channel-version'] !== channel || !sdk.startsWith(`${channel}.`)) continue;
        if (!best || major > best.major || (major === best.major && minor > best.minor)) {
          best = { major, minor, sdk, runtime };
        }
      }
      if (best) {
        ecosystem.dotnetSdk = best.sdk;
        ecosystem.dotnetRuntime = best.runtime;
      }
    })(),
    (async () => {
      const data = await fetchJsonSafe(
        'https://storage.googleapis.com/flutter_infra_release/releases/releases_linux.json',
      );
      const stableHash = data?.current_release?.stable;
      const release =
        stableHash && Array.isArray(data?.releases)
          ? data.releases.find((r) => r?.hash === stableHash)
          : undefined;
      if (release?.version) ecosystem.flutter = release.version;
      if (release?.dart_sdk_version) ecosystem.dart = release.dart_sdk_version;
    })(),
    (async () => {
      const data = await fetchJsonSafe('https://services.gradle.org/versions/current');
      if (data?.version) ecosystem.gradle = data.version;
    })(),
    (async () => {
      const xml = await fetchTextSafe(
        'https://repo1.maven.org/maven2/org/springframework/boot/spring-boot/maven-metadata.xml',
      );
      if (xml) {
        const versions = [...xml.matchAll(/<version>([^<]+)<\/version>/g)].map((m) => m[1]);
        const stables = versions.filter((v) => stableVersionParts(v));
        if (stables.length > 0) ecosystem.springBoot = stables.at(-1);
      }
    })(),
    (async () => {
      const data = await fetchJsonSafe('https://www.php.net/releases/index.php?json&version=8.5');
      if (data?.version) ecosystem.php = data.version;
    })(),
    (async () => {
      const html = await fetchTextSafe('https://www.python.org/downloads/');
      const m = html?.match(/Download Python ([0-9]+\.[0-9]+\.[0-9]+)/);
      if (m) ecosystem.python = m[1];
    })(),
    (async () => {
      const txt = await fetchTextSafe('https://dl.k8s.io/release/stable.txt');
      if (txt) ecosystem.kubernetes = txt.trim().replace(/^v/, '');
    })(),
    (async () => {
      const data = await fetchJsonSafe('https://checkpoint-api.hashicorp.com/v1/check/terraform');
      if (data?.current_version) ecosystem.terraform = data.current_version;
    })(),
    (async () => {
      const html = await fetchTextSafe('https://nginx.org/en/download.html');
      if (html) {
        const mainline = html.match(/Mainline version[\s\S]*?nginx-([0-9]+\.[0-9]+\.[0-9]+)/i)?.[1];
        const stable = html.match(/Stable version[\s\S]*?nginx-([0-9]+\.[0-9]+\.[0-9]+)/i)?.[1];
        if (mainline) ecosystem.nginxMainline = mainline;
        if (stable) ecosystem.nginxStable = stable;
      }
    })(),
    (async () => {
      const [
        bun,
        laravel,
        kotlin,
        systemd,
        docker,
        compose,
        caddy,
        traefik,
        opentofu,
        pulumi,
        redisServer,
        swift,
      ] = await Promise.all([
        fetchGitHubReleaseTag('oven-sh/bun'),
        fetchGitHubReleaseTag('laravel/framework'),
        fetchGitHubReleaseTag('JetBrains/kotlin'),
        fetchGitHubReleaseTag('systemd/systemd'),
        fetchGitHubReleaseTag('moby/moby'),
        fetchGitHubReleaseTag('docker/compose'),
        fetchGitHubReleaseTag('caddyserver/caddy'),
        fetchGitHubReleaseTag('traefik/traefik'),
        fetchGitHubReleaseTag('opentofu/opentofu'),
        fetchGitHubReleaseTag('pulumi/pulumi'),
        fetchGitHubReleaseTag('redis/redis'),
        fetchGitHubReleaseTag('swiftlang/swift'),
      ]);
      if (bun) ecosystem.bun = bun;
      if (laravel) ecosystem.laravel = laravel;
      if (kotlin) ecosystem.kotlin = kotlin;
      if (systemd) ecosystem.systemd = systemd;
      if (docker) ecosystem.docker = docker;
      if (compose) ecosystem.compose = compose;
      if (caddy) ecosystem.caddy = caddy;
      if (traefik) ecosystem.traefik = traefik;
      if (opentofu) ecosystem.opentofu = opentofu;
      if (pulumi) ecosystem.pulumi = pulumi;
      if (redisServer) ecosystem.redisServer = redisServer;
      if (swift) ecosystem.swift = swift;
    })(),
  ]);

  for (const [key, version] of Object.entries(ecosystem)) {
    if (typeof version !== 'string' || !/^\d+(?:\.\d+){0,2}$/.test(version)) delete ecosystem[key];
  }
  return ecosystem;
}

export function bumpPatchVersion(versionStr) {
  const parts = versionStr.trim().split('.').map(Number);
  if (parts.length === 3 && parts.every((n) => !Number.isNaN(n))) {
    parts[2] += 1;
    return parts.join('.');
  }
  return versionStr;
}

function writeLf(filePath, content) {
  fs.writeFileSync(filePath, content.replace(/\r\n/g, '\n'), 'utf8');
}

function walkMarkdownFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkMarkdownFiles(full, out);
    else if (entry.isFile() && entry.name.endsWith('.md')) out.push(full);
  }
  return out;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  if (args.has('--help') || args.has('-h')) {
    console.log(`Usage: bun packages/core/skills/tech-stack/scripts/sync-versions.mjs [--check | --write]

Options:
  --check   Query live registries and report version drift without modifying files (default).
  --write   Update stable-registry-check.json, current-versions.md, AGENTS.md, and skill files,
            then verify bundle integrity with check-bundle.ts.
  --help    Show this help message.

Check exits: 0 no detected drift, 1 drift, 2 incomplete (takes precedence).
Only supported references are checked. Manual review items are not verified.`);
    return;
  }

  const writeMode = args.has('--write');
  if (writeMode && args.has('--check')) throw new Error('Choose --check or --write, not both');
  const todayIso = new Date().toISOString().slice(0, 10);

  console.log(`🔍 Querying live registries (${todayIso})...`);

  const allNpmNames = [...new Set([...REGISTRY_SNAPSHOT_PACKAGES, ...EXTENDED_NPM_PACKAGES])];
  const npmResults = [];
  for (let i = 0; i < allNpmNames.length; i += 6) {
    const batch = allNpmNames.slice(i, i + 6);
    npmResults.push(...(await Promise.all(batch.map(inspectPackage))));
  }

  const npmMap = Object.fromEntries(npmResults.map((r) => [r.package, r]));
  const pypiEntries = await Promise.all(
    PYPI_PACKAGES.map(async (pkg) => [pkg, await fetchPyPIVersion(pkg)]),
  );
  const pypiMap = Object.fromEntries(pypiEntries);
  const eco = await collectEcosystemVersions();

  const mdFiles = walkMarkdownFiles(skillsRoot);
  const status = reportVersionDrift({
    skillsRoot,
    registryCheckPath,
    currentVersionsPath,
    mdFiles,
    snapshotPackages: REGISTRY_SNAPSHOT_PACKAGES,
    npmMap,
    pypiMap,
    eco,
  });
  if (!writeMode || status === 2) {
    process.exitCode = status;
    return;
  }
  const newRegistrySnapshot = REGISTRY_SNAPSHOT_PACKAGES.map((name) => npmMap[name]);

  // Write updated stable-registry-check.json
  writeLf(registryCheckPath, `${JSON.stringify(newRegistrySnapshot, null, 2)}\n`);
  console.log(`✍️  Updated ${path.relative(repoRoot, registryCheckPath)}`);

  // Registry lookups cannot attest to manual reviews or unrelated verification dates.
  const pairs = buildReplacementPairs(npmMap, pypiMap, eco);
  const modifiedSkills = new Set();
  let updatedFilesCount = 0;

  for (const filePath of mdFiles) {
    const original = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');
    let next = original;
    for (const [pattern, replacement] of pairs) {
      next = next.replace(pattern, replacement);
    }
    if (next !== original) {
      writeLf(filePath, next);
      updatedFilesCount++;
      const rel = path.relative(skillsRoot, filePath);
      if (!rel.startsWith('..')) {
        const skillDir = rel.split(path.sep)[0];
        if (skillDir) modifiedSkills.add(skillDir);
      }
    }
  }

  // Bump patch version on modified SKILL.md and keep SKILL.save.md source-version aligned
  for (const skillDir of modifiedSkills) {
    const skillMd = path.join(skillsRoot, skillDir, 'SKILL.md');
    const saveMd = path.join(skillsRoot, skillDir, 'SKILL.save.md');
    if (!fs.existsSync(skillMd)) continue;
    let skillText = fs.readFileSync(skillMd, 'utf8').replace(/\r\n/g, '\n');
    let bumpedVersion = null;
    skillText = skillText.replace(
      /^(version:\s*)([0-9]+\.[0-9]+\.[0-9]+)\s*$/m,
      (_, prefix, ver) => {
        bumpedVersion = bumpPatchVersion(ver);
        return `${prefix}${bumpedVersion}`;
      },
    );
    writeLf(skillMd, skillText);
    if (bumpedVersion && fs.existsSync(saveMd)) {
      const saveText = fs
        .readFileSync(saveMd, 'utf8')
        .replace(/\r\n/g, '\n')
        .replace(
          /<!--\s*source-version:\s*[^\s]+\s*-->/,
          `<!-- source-version: ${bumpedVersion} -->`,
        );
      writeLf(saveMd, saveText);
    }
  }

  console.log(
    `✍️  Propagated version updates across ${updatedFilesCount} bundled skill markdown file(s) (${modifiedSkills.size} skill(s) bumped).`,
  );

  // The repository's AGENTS.md carries the same dated "Latest Tech Specs" list
  // the usage text promises to refresh; it has no skill version to bump.
  const agentsPath = path.join(repoRoot, 'AGENTS.md');
  if (fs.existsSync(agentsPath)) {
    const original = fs.readFileSync(agentsPath, 'utf8').replace(/\r\n/g, '\n');
    let next = original;
    for (const [pattern, replacement] of pairs) {
      next = next.replace(pattern, replacement);
    }
    if (next !== original) {
      writeLf(agentsPath, next);
      console.log(`✍️  Updated ${path.relative(repoRoot, agentsPath)}`);
    }
  }

  // Run check-bundle.ts gate
  const checkBundleScript = path.join(skillsRoot, 'skill-creator/scripts/check-bundle.ts');
  const checkResult = spawnSync(process.execPath, ['run', checkBundleScript], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  if (checkResult.stdout) process.stdout.write(checkResult.stdout);
  if (checkResult.stderr) process.stderr.write(checkResult.stderr);
  if (checkResult.status !== 0) {
    process.exitCode = checkResult.status ?? 1;
  }
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
const current = fileURLToPath(import.meta.url);
if (
  process.platform === 'win32' ? entry.toLowerCase() === current.toLowerCase() : entry === current
) {
  await main();
}
