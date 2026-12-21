import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { inspectPackage } from '../../skills/tech-stack/scripts/check-versions.mjs';
import { REGISTRY_SNAPSHOT_PACKAGES } from '../../skills/tech-stack/scripts/sync-versions.mjs';

// Run the actual CLI with only fixture files in its repository and no network.
const preload = `
const version = '1.2.3';
const mode = process.env.FIXTURE;
globalThis.fetch = async (url) => {
  const {hostname, pathname} = new URL(url);
  if (mode === 'old-three' && pathname === '/three/latest') return Response.json({version:'0.187.0'});
  if (mode === 'prose' && pathname === '/next/latest') return Response.json({version:'16.0.2'});
  if (mode === 'partial') {
    if (pathname === '/next/latest') return new Response(null, {status:503});
    if (pathname === '/vite/latest') throw new Error('offline');
    if (pathname.includes('Django')) return Response.json({info:{version, yanked:true}});
    if (pathname.includes('fastapi')) return Response.json({info:{version:'2.0.0rc1'}});
    if (hostname === 'nodejs.org') return Response.json([{version:'v1.2.3',lts:false}]);
    if (hostname === 'storage.googleapis.com') return Response.json({releases:{}});
    if (hostname === 'api.github.com' && pathname.includes('bun')) return Response.json({tag_name:'v2.0.0-beta.1'});
  }
  if (pathname.endsWith('/releases-index.json')) {
    const channels = mode === 'dotnet' ? [
      ['10.0', 'active', '10.0.405', '10.0.16'],
      ['13.0', 'preview', '13.0.100-preview.1', '13.0.0-preview.1'],
      ['11.0', 'active', '11.0.101', '11.0.1'],
      ['12.0', 'active', '12.0.100-preview.1', '12.0.0'],
    ] : mode === 'empty' ? [] : [['1.2', 'active', version, version]];
    return Response.json({'releases-index':channels.map(([channel,phase,sdk,runtime]) => ({
      'channel-version':channel,'support-phase':phase,'latest-sdk':sdk,'latest-runtime':runtime,
    }))});
  }
  if (hostname === 'hub.docker.com') {
    if (mode === 'images-offline') return new Response(null, {status:503});
    const results = ['26.9.9-bookworm-slim','26.15.0-bookworm-slim','27.0.0-bookworm-slim',
      '26.15.1-alpine','26.15.1-rc.1-bookworm-slim'].map(name => ({name,tag_status:'active'}));
    results.push({name:'26.15.1-bookworm-slim',tag_status:'inactive'});
    return Response.json({results,next:null});
  }
  if (hostname === 'nodejs.org' && mode === 'image-lag') return Response.json([{version:'v26.15.1',lts:'Example'}]);
  if (hostname === 'nodejs.org') return Response.json([{version:'v1.2.3',lts:'Example'}]);
  if (hostname === 'go.dev') return Response.json([{version:'go1.2.3'}]);
  if (hostname === 'static.rust-lang.org') return new Response('[pkg.rust] version = "1.2.3"');
  if (hostname === 'repo1.maven.org') return new Response('<version>1.2.3</version>');
  if (hostname === 'www.python.org') return new Response('Download Python 1.2.3');
  if (hostname === 'dl.k8s.io') return new Response('v1.2.3');
  if (hostname === 'nginx.org') return new Response('Mainline version nginx-1.2.3 Stable version nginx-1.2.3');
  if (pathname === '/prisma/latest') return Response.json({version:'2.0.0-rc.2'});
  if (pathname === '/prisma') return Response.json({versions:{[version]:{version}}});
  return Response.json({version, info:{version}, tag_name:'v1.2.3',current_version:version,
    'latest-sdk':version,'latest-runtime':version,current_release:{stable:'hash'},
    releases:[{hash:'hash',version,dart_sdk_version:version}]});
};`;

const header = '| Package | Latest stable | Source |\r\n|---|---|---|\r\n';
function check(rows: string, mode = 'normal', files: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'skill versions-'));
  try {
    const skills = join(root, 'packages/core/skills');
    const scripts = join(skills, 'tech-stack/scripts');
    cpSync(join(__dirname, '../../skills/tech-stack/scripts'), scripts, { recursive: true });
    writeFileSync(join(root, 'preload.mjs'), preload);
    const snapshot = REGISTRY_SNAPSHOT_PACKAGES.map((name) => ({
      package: name,
      version: name === 'three' && mode === 'old-three' ? '0.188.0' : '1.2.3',
      latestTag: '1.2.3',
    }));
    if (mode === 'snapshot') {
      snapshot.shift();
      snapshot.push({ package: 'extra', version: '1.2.3', latestTag: '1.2.3' });
      snapshot.push({ package: 'react', version: '1.2.3', latestTag: '1.2.3' });
    }
    const inputs: Record<string, string> = {
      'tech-stack/references/stable-registry-check.json': JSON.stringify(snapshot),
      'tech-stack/references/current-versions.md': header + rows,
      ...files,
    };
    for (const [file, text] of Object.entries(inputs)) {
      mkdirSync(dirname(join(skills, file)), { recursive: true });
      writeFileSync(join(skills, file), text);
    }
    const child = spawnSync(
      'node',
      [
        '--import',
        './preload.mjs',
        join(scripts, 'sync-versions.mjs'),
        mode === 'regression' ? '--write' : '--check',
      ],
      {
        cwd: root,
        encoding: 'utf8',
        env: { ...process.env, FIXTURE: mode },
        timeout: 10000,
      },
    );
    expect(child.error).toBeUndefined();
    for (const [file, text] of Object.entries(inputs)) {
      expect(readFileSync(join(skills, file), 'utf8')).toBe(text);
    }
    return { status: child.status, output: child.stdout + child.stderr };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('Three.js runtime minimum', () => {
  it('blocks stale registry data before sync can lower the runtime target', () => {
    const result = check('| three | 0.188.0 | npm |', 'old-three');
    expect(result.output).toContain('Unavailable npm:three');
    expect(result.output).toContain('0.188.0');
    expect(result.status).toBe(2);
  });

  it.each([
    ['--three-new', ['0.187.9'], 1],
    ['--three-new', ['0.188.0-rc.1'], 1],
    ['--three-new', ['latest'], 1],
    ['--three-new', ['0.188.0', '0.187.0'], 1],
    ['--three-new', ['0.188.0', '0.188.0'], 0],
    ['--three-update', ['0.186.0', '0.187.0'], 1],
    ['--three-update', ['0.189.0', '0.188.0'], 1],
    ['--three-update', ['0.188.10', '0.188.9'], 1],
    ['--three-update', ['0.187.0', '0.188.0', '0.187.0'], 1],
    ['--three-update', ['0.187.0', '0.188.0', '0.188.0'], 0],
    ['--three-update', ['0.189.0', '0.189.0'], 0],
    ['--three-update', ['0.188.0'], 1],
  ] as const)('checks %s %j', (mode, versions, expected) => {
    const script = join(__dirname, '../../skills/tech-stack/scripts/check-versions.mjs');
    const child = spawnSync('node', [script, mode, ...versions], {
      encoding: 'utf8',
      timeout: 5000,
    });
    expect(child.error).toBeUndefined();
    expect(child.status).toBe(expected);
    expect(child.stdout + child.stderr).toContain(expected ? 'REJECTED' : 'PASS');
  });
});

describe('bundled version minimums', () => {
  it('does not impose Docker Engine or PyPI versions on unrelated npm names', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ version: '0.1.0' }));
    try {
      for (const name of ['docker', 'django']) {
        expect(await inspectPackage(name)).toMatchObject({ package: name, version: '0.1.0' });
      }
      expect(await inspectPackage('react')).toMatchObject({
        error: expect.stringContaining('19.3.1'),
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('cannot lower a specialist release newer than the shared table', () => {
    const result = check('| next | 1.2.3 | npm |', 'regression', {
      'demo/SKILL.md': 'Next.js 16.5.4',
    });
    expect(result.status).toBe(2);
    expect(result.output).toContain('16.5.4');
  });

  it.each([
    ['--new', ['react', '19.3.0'], 1],
    ['--new', ['react', '19.3.1', '19.3.1'], 0],
    ['--new', ['@motion-canvas/2d', '3.17.1'], 1],
    ['--new', ['@types/three', '0.187.0'], 0],
    ['--new', ['python-docx', '1.1.0'], 1],
    ['--new', ['nodeLts', '26.15.0'], 1],
    ['--new', ['nginxStable', '1.30.9'], 0],
    ['--new', ['nginxMainline', '1.30.9'], 1],
    ['--new', ['Prisma', '8.0.0-rc.45'], 1],
    ['--new', ['unknown-name', '9.9.9'], 1],
    ['--new', ['express', '5.2.0'], 1],
    ['--new', ['MCP specification', '2026-07-27'], 1],
    ['--new', ['OpenSSH portable', '10.6p2'], 0],
    ['--update', ['Python', '3.15.10', '3.15.9'], 1],
    ['--update', ['react', '19.2.0', '19.3.0'], 1],
    ['--update', ['react', '19.3.1', '19.3.2', '19.3.1'], 1],
    ['--update', ['react', '19.2.0', '19.3.1', '19.3.1'], 0],
  ] as const)('checks %s %j', (mode, versions, expected) => {
    const script = join(__dirname, '../../skills/tech-stack/scripts/check-versions.mjs');
    const child = spawnSync('node', [script, mode, ...versions], {
      encoding: 'utf8',
      timeout: 5000,
    });
    expect(child.error).toBeUndefined();
    expect(child.status).toBe(expected);
    expect(child.stdout + child.stderr).toContain(expected ? 'REJECTED' : 'PASS');
  });

  it.each([
    ['react', 'npm:react'],
    ['@playwright/test', 'npm:@playwright/test'],
    ['FastAPI', 'PyPI:fastapi'],
    ['Python', 'ecosystem:python'],
    ['Node.js', 'ecosystem:nodeLts'],
  ])('blocks a stale %s registry result before writing', (name, source) => {
    const floor = name === 'Node.js' ? 'Node.js 1.2.3 / LTS 1.2.4' : '1.2.4';
    const result = check('| ' + name + ' | ' + floor + ' | upstream |', 'regression');
    expect(result.status).toBe(2);
    expect(result.output).toContain('Unavailable ' + source);
    expect(result.output).toContain('1.2.4');
  });
});

describe('read-only skill version CLI', () => {
  it('checks repeated, scoped and grouped rows independently, including tag-only drift', () => {
    const result = check(
      [
        '| next | 1.0.0 | npm |',
        '| `next` | `1.1.0` | npm |',
        '| @motion-canvas/core, @motion-canvas/2d | 1.2.0 | npm |',
        '| prisma | 1.2.3 stable (latest tag 2.0.0-rc.1) | npm |',
      ].join('\r\n'),
    );
    expect(result.output).toContain('current-versions.md:3: next: 1.0.0 -> 1.2.3');
    expect(result.output).toContain('current-versions.md:4: next: 1.1.0 -> 1.2.3');
    for (const name of ['core', '2d'])
      expect(result.output).toContain(`@motion-canvas/${name}: 1.2.0 -> 1.2.3`);
    expect(result.output).toContain('prisma latest tag: 2.0.0-rc.1 -> 2.0.0-rc.2');
    expect(result.status).toBe(1);
  });

  it('compares PyPI, aliases and independent runtime channels, not excluded previews', () => {
    const result = check(
      [
        '| Technology | Checked release/channel | Source |',
        '|---|---|---|',
        '| FastAPI | 1.0.0 | PyPI |',
        '| ai (Vercel AI SDK) | 1.0.0 | npm |',
        '| Flutter | 1.2.3 stable (bundled Dart 1.0.0) | stable |',
        '| .NET | SDK 1.2.3 / runtime 1.0.0 stable; 2 RC excluded | stable |',
        '| Nginx | stable 1.0.0 / mainline 1.2.3 | upstream |',
        '| Spring Boot | 1.2.3 stable; 2.0.0-RC1 excluded | upstream |',
      ].join('\n'),
    );
    for (const name of ['fastapi', 'ai', 'dart', 'dotnetRuntime', 'nginxStable']) {
      expect(result.output).toContain(`${name}: 1.0.0 -> 1.2.3`);
    }
    expect(result.output).not.toContain('2.0.0-RC1 ->');
    expect(result.status).toBe(1);
  });

  it('takes the newest supported stable .NET SDK and runtime from the same channel', () => {
    const result = check('| .NET | SDK 10.0.405 / runtime 10.0.16 | upstream |', 'dotnet');
    expect(result.output).toContain('dotnetSdk: 10.0.405 -> 11.0.101');
    expect(result.output).toContain('dotnetRuntime: 10.0.16 -> 11.0.1');
    expect(result.status).toBe(1);
  });

  it('reports an empty .NET release index as incomplete', () => {
    const result = check('| next | 1.2.3 | npm |', 'empty');
    expect(result.output).toContain('Unavailable ecosystem:dotnetSdk');
    expect(result.output).toContain('Unavailable ecosystem:dotnetRuntime');
    expect(result.status).toBe(2);
  });

  it('tracks published Bookworm images separately from Node releases', () => {
    const result = check('| next | 1.2.3 | npm |', 'image-lag', {
      'demo/SKILL.md': 'Node.js 26.15.0\nFROM node:26.14.0-bookworm-slim AS build',
      'demo/SKILL.save.md': '`node:26.15.0-bookworm-slim`',
    });
    expect(result.output).toContain('Node.js 26.15.0 -> Node.js 26.15.1');
    expect(result.output).toContain(
      'FROM node:26.14.0-bookworm-slim -> FROM node:26.15.0-bookworm-slim',
    );
    expect(result.output).not.toContain('26.15.1-bookworm-slim');
    expect(result.status).toBe(1);
  });

  it('reports Docker Hub outages instead of inferring an image from the runtime', () => {
    const result = check('| next | 1.2.3 | npm |', 'images-offline', {
      'demo/SKILL.md': 'FROM node:26.15.0-bookworm-slim',
    });
    expect(result.output).toContain('Unavailable ecosystem:nodeBookwormSlim');
    expect(result.output).not.toContain('FROM node:');
    expect(result.status).toBe(2);
  });

  it('reports body, compact and resource drift separately from the registry', () => {
    const result = check('| next | 1.2.3 | npm |', 'prose', {
      'demo/SKILL.md': 'Checked 2026-01-01: Next.js 16.0.1',
      'demo/SKILL.save.md': 'Next.js 16.0.1',
      'demo/references/guide.md': header + '| next | 1.2.0 | npm |',
    });
    for (const file of ['SKILL.md', 'SKILL.save.md', 'references/guide.md']) {
      expect(result.output).toContain(`demo/${file}:`);
    }
    expect(result.status).toBe(1);
  });

  it('reports incomplete sources even alongside known drift; never counts fallback as live', () => {
    const result = check('| next | 1.0.0 | npm |\n| react | 1.0.0 | npm |', 'partial');
    for (const name of [
      'npm:next',
      'npm:vite',
      'PyPI:Django',
      'PyPI:fastapi',
      'ecosystem:nodeLts',
      'ecosystem:flutter',
      'ecosystem:dart',
      'ecosystem:bun',
    ]) {
      expect(result.output).toContain(`Unavailable ${name}`);
    }
    expect(result.output).not.toContain('next: 1.0.0 ->');
    expect(result.output).toContain('react: 1.0.0 -> 1.2.3');
    expect(result.status).toBe(2);
  });

  it('cannot report clean on outages alone', () => {
    const result = check('| next | 1.2.3 | npm |', 'partial');
    expect(result.output).not.toContain('match latest stable');
    expect(result.output).toContain('Unavailable npm:next');
    expect(result.status).toBe(2);
  });

  it('counts an ordinary registry bump once but reports independent tag drift', () => {
    const result = check('| next | 1.2.3 | npm |', 'normal', {
      'tech-stack/references/stable-registry-check.json': JSON.stringify(
        REGISTRY_SNAPSHOT_PACKAGES.map((name) => ({
          package: name,
          version: name === 'next' ? '1.0.0' : '1.2.3',
          latestTag: name === 'next' ? '1.0.0' : name === 'react' ? '2.0.0-rc.1' : '1.2.3',
        })),
      ),
    });
    expect(result.output).toContain('next: 1.0.0 -> 1.2.3');
    expect(result.output).toContain('react latest tag: 2.0.0-rc.1 -> 1.2.3');
    expect(result.output).toContain('Drift: 2 registry findings');
    expect(result.status).toBe(1);
  });

  it('flags missing, duplicate and unexpected registry records', () => {
    const result = check('| next | 1.2.3 | npm |', 'snapshot');
    expect(result.output).toContain('next: missing');
    expect(result.output).toContain('react: duplicate');
    expect(result.output).toContain('extra: unexpected');
    expect(result.status).toBe(1);
  });

  it('keeps unsupported rows visible and ignores dates, source links and excluded versions', () => {
    const result = check(
      '| next | 1.2.3 | [Next.js 16.1.0](url) |\n| JDK | 27 GA | upstream |\n\nChecked 2026-01-01.',
    );
    expect(result.output).toContain('Manual review: JDK');
    expect(result.output).toContain('No drift in checked references');
    expect(result.status).toBe(0);
  });
});
