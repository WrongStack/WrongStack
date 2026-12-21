// GitHub Git Data API only: no worktree, remote config, hook, filter or index.
import { ExchangeError, requireSafe } from './exchange-data.mjs';

export const maxPacket = 24 * 1024 * 1024;
export const oid = (s) => typeof s === 'string' && /^[a-f0-9]{40}$/.test(s);
export const packetName = (s) => typeof s === 'string' && /^[a-f0-9]{32}\.bin$/.test(s);

export function github(binding, signal) {
  const { repository, repositoryId, channel } = binding.policy;
  const branch = `ws-${channel}`;
  const { WRONGSTACK_EXCHANGE_GITHUB: credential } = process.env;
  requireSafe(credential, 'Missing private repository token');
  const prefix = `/repos/${repository}`;
  async function request(route, method = 'GET', body, max = 2 * 1024 * 1024) {
    const response = await fetch(`https://api.github.com${route}`, {
      method,
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
      headers: {
        Authorization: `Bearer ${credential}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'WrongStack-snapshot-exchange',
      },
      body: body && JSON.stringify(body),
    }).catch(() => {
      signal.throwIfAborted();
      throw Object.assign(new ExchangeError('Exchange transport unavailable'), { retryable: true });
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw Object.assign(
        new ExchangeError(`GitHub ${method} failed (${response.status}); exchange stopped`),
        { retryable: response.status >= 500 || response.status === 408 },
      );
    }
    const chunks = [];
    let length = 0;
    for await (const chunk of response.body) {
      length += chunk.length;
      requireSafe(length <= max, 'GitHub response exceeds limit');
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }
  const git = (route, ...args) => request(`${prefix}/git/${route}`, ...args);
  async function head() {
    const user = await request('/user');
    const repo = await request(prefix);
    requireSafe(
      user.id === binding.accountId &&
        repo.id === repositoryId &&
        repo.full_name === repository &&
        repo.private === true &&
        repo.visibility === 'private' &&
        repo.permissions?.push === true &&
        !repo.archived,
      'Private repository identity, visibility or authorization mismatch',
    );
    const ref = await request(`${prefix}/branches/${branch}`);
    requireSafe(
      ref.name === branch && ref.protected === true && oid(ref.commit?.sha),
      'Expected protected exchange branch',
    );
    return ref.commit.sha;
  }
  async function revision(sha) {
    requireSafe(oid(sha), 'Invalid revision');
    const commit = await git(`commits/${sha}`);
    requireSafe(
      commit.sha === sha && oid(commit.tree?.sha) && Array.isArray(commit.parents),
      'Invalid Git commit',
    );
    const tree = await git(`trees/${commit.tree.sha}`);
    requireSafe(
      tree.sha === commit.tree.sha && tree.truncated === false && tree.tree.length <= 8000,
      'Incomplete or oversized Git tree',
    );
    const files = new Map();
    for (const item of tree.tree) {
      requireSafe(
        item.mode === '100644' &&
          item.type === 'blob' &&
          (packetName(item.path) || item.path === 'README.md') &&
          !files.has(item.path) &&
          oid(item.sha) &&
          Number.isSafeInteger(item.size) &&
          item.size > 0 &&
          item.size <= maxPacket,
        'Unexpected Git tree entry',
      );
      files.set(item.path, item.sha);
    }
    return { sha, files, tree: tree.sha, parents: commit.parents.map((p) => p.sha) };
  }
  async function read(sha) {
    requireSafe(oid(sha), 'Invalid blob');
    const blob = await git(`blobs/${sha}`, 'GET', undefined, 2 * maxPacket);
    requireSafe(
      blob.sha === sha && blob.encoding === 'base64' && blob.size <= maxPacket,
      'Invalid Git blob',
    );
    const bytes = Buffer.from(blob.content, 'base64');
    requireSafe(bytes.length === blob.size, 'Truncated Git blob');
    return bytes;
  }
  async function append(base, name, bytes) {
    requireSafe(
      bytes.length <= maxPacket && packetName(name) && !base.files.has(name),
      'Invalid outgoing snapshot',
    );
    requireSafe(base.files.size < 8000, 'Exchange channel full; re-enroll before publishing');
    if ((await head()) !== base.sha) return false;
    const blob = await git('blobs', 'POST', {
      encoding: 'base64',
      content: bytes.toString('base64'),
    });
    requireSafe(oid(blob.sha), 'Invalid new blob');
    const tree = await git('trees', 'POST', {
      base_tree: base.tree,
      tree: [{ path: name, mode: '100644', type: 'blob', sha: blob.sha }],
    });
    requireSafe(oid(tree.sha), 'Invalid new tree');
    const commit = await git('commits', 'POST', {
      message: 'Encrypted snapshot',
      parents: [base.sha],
      tree: tree.sha,
    });
    requireSafe(oid(commit.sha), 'Invalid new commit');
    try {
      await git(`refs/heads/${branch}`, 'PATCH', { sha: commit.sha, force: false });
    } catch (error) {
      if (
        error instanceof ExchangeError &&
        /\((409|422)\)/.test(error.message) &&
        (await head()) !== base.sha
      )
        return false;
      throw error;
    }
    return true;
  }
  return { head, revision, read, append };
}
