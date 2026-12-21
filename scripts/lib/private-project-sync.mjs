import { execFileSync } from 'node:child_process';
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { checkDatabase, digest, inspect, snapshot, sqlite } from './project-snapshot.mjs';

// No globbing: never export daemon metadata, trust, raw sessions, or the mailbox.
const allowed = new Set([
  'memories/sage.db',
  'kanbans/_kanban.sqlite',
  'kanbans/_board_history.jsonl',
  'vector-memory/vector-memory.db',
  'knowledge-graph.json',
  'memory.md',
  'state/memory.md',
  'state/plan.json',
  'atlas/atlas.json',
  'atlas/ATLAS.md',
  'atlas/manifest.json',
  'atlas/flows.json',
  'atlas/FLOWS.md',
  'atlas/ONBOARDING.md',
  'atlas/diff-overlay.json',
]);
const chunkSize = 16 * 1024 * 1024;
const write = { flag: 'wx', mode: 0o600 };
function syncKey() {
  const value = process.env.WRONGSTACK_STATE_KEY;
  if (!value || !/^[0-9a-f]{64}$/i.test(value))
    throw new Error('Set WRONGSTACK_STATE_KEY to a separate random 32-byte key (hex)');
  return Buffer.from(value, 'hex');
}
function seal(key, label, bytes) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(label));
  return Buffer.concat([iv, cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
}
function open(key, dir, name, label) {
  const file = inspect(dir, name);
  if (!file || fs.statSync(file).size > chunkSize * 2)
    throw new Error('Missing or oversized snapshot component');
  const data = fs.readFileSync(file);
  const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
  decipher.setAAD(Buffer.from(label));
  decipher.setAuthTag(data.subarray(-16));
  return Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()]);
}
function contains(parent, child) {
  const rel = path.relative(parent, child);
  return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${path.sep}`);
}
function privateCheckout(root, checkout) {
  const repo = fs.realpathSync.native(checkout);
  const source = fs.realpathSync.native(root);
  if (
    contains(source, repo) ||
    contains(repo, source) ||
    !fs.lstatSync(path.join(repo, '.git')).isDirectory()
  )
    throw new Error('Use a separate private Git clone');
  const env = { ...process.env };
  delete env.WRONGSTACK_STATE_KEY;
  const git = (...args) =>
    execFileSync('git', args, { cwd: repo, env, encoding: 'utf8', timeout: 10000 }).trim();
  if (
    fs.realpathSync.native(git('rev-parse', '--show-toplevel')) !== repo ||
    git('config', '--local', '--get', 'wrongstack.privateState') !== 'true'
  )
    throw new Error('Private checkout not opted in');
  return repo;
}

export async function exportState(root, checkout) {
  const key = syncKey();
  const repo = privateCheckout(root, checkout);
  const local = inspect(root, '.wrongstack');
  if (!local) throw new Error('No project state');
  const inputs = [...allowed].filter((name) => inspect(local, name));
  if (!inputs.length) throw new Error('Nothing to export');
  const id = randomUUID();
  const target = path.join(repo, `snapshot-${id}`);
  const work = fs.mkdtempSync(path.join(local, 'state-preview-'));
  try {
    const output = fs.mkdtempSync(path.join(repo, '.incomplete-'));
    try {
      const files = [];
      for (const name of inputs) {
        const source = await snapshot(local, name, work);
        const chunks = [];
        for await (const data of fs.createReadStream(source, { highWaterMark: chunkSize })) {
          const part = `${files.length}-${chunks.length}.bin`;
          fs.writeFileSync(
            path.join(output, part),
            seal(key, `${id}:${name}:${part}`, gzipSync(data, { level: 1 })),
            write,
          );
          chunks.push(digest(data));
        }
        files.push({ name, chunks });
      }
      fs.writeFileSync(
        path.join(output, 'manifest.bin'),
        seal(key, 'wrongstack:v1', Buffer.from(JSON.stringify({ id, files }))),
        write,
      );
      fs.writeFileSync(path.join(output, '.gitattributes'), '*.bin binary\n', write);
      fs.renameSync(output, target);
      return target;
    } catch (error) {
      fs.rmSync(output, { recursive: true, force: true });
      throw error;
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

export function restoreState(snapshotDir, destination) {
  const dir = fs.realpathSync.native(snapshotDir);
  const key = syncKey();
  const { id, files } = JSON.parse(
    open(key, dir, 'manifest.bin', 'wrongstack:v1').toString('utf8'),
  );
  if (
    !Array.isArray(files) ||
    !files.length ||
    files.length > allowed.size ||
    path.basename(dir) !== `snapshot-${id}`
  )
    throw new Error('Invalid snapshot manifest');
  // Refuse existing directories, even if apparently empty. Never merge live DBs.
  fs.mkdirSync(destination, { mode: 0o700 });
  try {
    for (const [i, { name, chunks }] of files.entries()) {
      if (!allowed.has(name) || !Array.isArray(chunks)) throw new Error('Invalid manifest entry');
      const file = path.join(destination, name);
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      const fd = fs.openSync(file, 'wx', 0o600);
      try {
        for (const [j, hash] of chunks.entries()) {
          const part = `${i}-${j}.bin`;
          const data = gunzipSync(open(key, dir, part, `${id}:${name}:${part}`), {
            maxOutputLength: chunkSize,
          });
          if (digest(data) !== hash) throw new Error('Snapshot checksum mismatch');
          fs.writeFileSync(fd, data);
        }
      } finally {
        fs.closeSync(fd);
      }
      if (sqlite(name)) checkDatabase(file);
    }
    return `Restored ${files.length} files in ${destination}`;
  } catch (error) {
    fs.rmSync(destination, { recursive: true, force: true });
    throw error;
  }
}
