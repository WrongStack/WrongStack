import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { promisify } from 'node:util';
import { buildChildEnv } from '@wrongstack/core/utils';
import { managerWorker } from './manager-worker.js';

export interface ManagerSandbox {
  readonly dockerPath: string;
  /** Trusted local Linux Node image, by immutable ID. */
  readonly image: string;
  /** Absolute paths to trusted Linux manager distributions, never from project files. */
  readonly tools: Partial<Record<'pnpm' | 'yarn' | 'berry' | 'bun', string>>;
  /** Full package tarballs keyed by name@version. */
  readonly archives: ReadonlyMap<string, Uint8Array>;
}
const run = promisify(execFile);
export async function sandbox(
  config: ManagerSandbox,
  tool: keyof ManagerSandbox['tools'],
  data: object,
  inside: (file: string) => boolean,
  timeout: number,
  signal?: AbortSignal,
): Promise<string> {
  const archive = config.tools[tool];
  assert(
    archive &&
      isAbsolute(archive) &&
      isAbsolute(config.dockerPath) &&
      /^sha256:[a-f0-9]{64}$/.test(config.image),
  );
  const docker = await realpath(config.dockerPath),
    file = await realpath(archive);
  assert(!inside(docker) && !inside(file) && !/[,"]/.test(file) && (await lstat(file)).isFile());
  let size = 0;
  const archives = [];
  for (const [key, bytes] of config.archives) {
    size += bytes.byteLength;
    assert(size <= 64 * 1024 * 1024);
    archives.push([key, Buffer.from(bytes).toString('base64')]);
  }
  const body = JSON.stringify({ ...data, tool, archives });
  const name = 'techstack-' + randomUUID();
  const args = [
    'run',
    '--rm',
    '--name',
    name,
    '--pull=never',
    '-i',
    '--network=none',
    '--read-only',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
    '--user=1000:1000',
    '--cpus=1',
    '--memory=768m',
    '--pids-limit=64',
    '--tmpfs',
    '/tmp:rw,exec,nosuid,nodev,size=384m,mode=1777',
    '--mount',
    `type=bind,src=${file},target=/tool.tgz,readonly`,
    '--entrypoint=node',
    config.image,
    '--input-type=commonjs',
    '-e',
    managerWorker,
  ];
  // Pin the local daemon; do not inherit a remote Docker context or use the project as cwd.
  const endpoint =
    process.platform === 'win32' ? 'npipe:////./pipe/docker_engine' : 'unix:///var/run/docker.sock';
  const opts = {
    cwd: process.platform === 'win32' ? process.env.SystemRoot : '/tmp',
    // The Docker client needs no provider key of the host.
    env: buildChildEnv(),
    windowsHide: true,
    maxBuffer: 256 * 1024,
  };
  signal?.throwIfAborted();
  const task = run(docker, ['--host', endpoint, ...args], {
    ...opts,
    timeout,
    signal,
    killSignal: 'SIGKILL',
    encoding: 'utf8',
  });
  task.child.stdin?.on('error', task.child.kill.bind(task.child, 'SIGKILL')).end(body);
  try {
    return (await task).stdout;
  } catch (error) {
    // Killing the client alone need not stop an attached container.
    await run(docker, ['--host', endpoint, 'rm', '-f', name], { ...opts, timeout: 5000 }).catch(
      Boolean,
    );
    throw error;
  }
}
