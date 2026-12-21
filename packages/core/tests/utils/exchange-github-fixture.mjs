// Preload only in the isolated Node CLI under test. Never delegate to real fetch.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import path from 'node:path';

const dir = process.env.EXCHANGE_TEST_BARE;
const db = path.join(dir, 'mock.json');
const sha = (value) => createHash('sha1').update(JSON.stringify(value)).digest('hex');
const git = (input, ...args) => execFileSync('git', args, { cwd: dir, input, timeout: 5000 });
const fault = process.env.EXCHANGE_TEST_FAULT;
let waits = 0;
const base = '1'.repeat(40);
const tree = '2'.repeat(40);
const initial = {
  tip: base,
  commits: { [base]: { sha: base, tree: { sha: tree }, parents: [] } },
  trees: {
    [tree]: [{ path: 'README.md', type: 'blob', mode: '100644', size: 10, sha: '3'.repeat(40) }],
  },
};
globalThis.fetch = async (url, options) => {
  const { pathname, origin } = new URL(url);
  if (
    origin !== 'https://api.github.com' ||
    options.redirect !== 'error' ||
    options.headers.Authorization !== `Bearer ${process.env.WRONGSTACK_EXCHANGE_GITHUB}`
  )
    throw new Error('Unexpected request');
  if (fault === 'watch' && !waits) return Response.json({}, { status: 503 });
  const store = fs.existsSync(db) ? JSON.parse(fs.readFileSync(db, 'utf8')) : initial;
  const body = options.body && JSON.parse(options.body);
  const save = (data) => {
    fs.writeFileSync(db, JSON.stringify(store));
    return Response.json(data);
  };
  const route = pathname.replace(/^\/repos\/team\/private\/?/, '');
  const key = route.split('/').at(-1);
  if (route === '/user') return Response.json({ id: fault === 'account' ? 11 : 10 });
  if (!route)
    return Response.json({
      id: 42,
      full_name: 'team/private',
      private: true,
      visibility: fault === 'public' ? 'public' : 'private',
      permissions: { push: true },
    });
  if (route.startsWith('branches/ws-'))
    return Response.json({
      name: key,
      protected: true,
      commit: { sha: fault === 'rewind' ? base : store.tip },
    });
  if (route.startsWith('git/commits/')) return Response.json(store.commits[key]);
  if (route.startsWith('git/trees/'))
    return Response.json({ sha: key, truncated: false, tree: store.trees[key] });
  if (route === 'git/blobs') {
    if (fault === 'offline') throw new TypeError('Offline');
    const bytes = Buffer.from(body.content, 'base64');
    const id = git(bytes, 'hash-object', '-w', '--stdin').toString().trim();
    return Response.json({ sha: id });
  }
  if (route.startsWith('git/blobs/')) {
    const data = git(undefined, 'cat-file', 'blob', key);
    if (fault === 'tamper') data[0] ^= 1;
    return Response.json({
      sha: key,
      size: data.length,
      encoding: 'base64',
      content: data.toString('base64'),
    });
  }
  if (route === 'git/trees') {
    const [item] = body.tree;
    item.size = Number(git(undefined, 'cat-file', '-s', item.sha));
    const id = sha(body);
    store.trees[id] = [...store.trees[body.base_tree], item];
    return save({ sha: id });
  }
  if (route === 'git/commits') {
    const id = sha(body);
    store.commits[id] = {
      sha: id,
      parents: body.parents.map((parent) => ({ sha: parent })),
      tree: { sha: body.tree },
    };
    return save({ sha: id });
  }
  if (
    route.startsWith('git/refs/heads/ws-') &&
    options.method === 'PATCH' &&
    body.force === false
  ) {
    if (store.commits[body.sha].parents[0].sha !== store.tip)
      return Response.json({}, { status: 409 });
    store.tip = body.sha;
    const result = save({});
    if (fault === 'lost') throw new TypeError('response lost');
    return result;
  }
  throw new Error('Unexpected route');
};

if (fault === 'watch') {
  const { exchangeCommand } = await import('../../../../scripts/lib/project-exchange.mjs');
  const sleep = async (ms) => {
    if (++waits === 1 && ms >= 10000 && ms <= 12000) return;
    if (waits === 2 && ms === 300000) {
      process.emit('SIGTERM');
      throw new Error('test shutdown');
    }
    throw new Error('Unexpected schedule');
  };
  const result = await exchangeCommand(
    { root: process.cwd(), home: process.env.EXCHANGE_TEST_HOME },
    'watch',
    undefined,
    sleep,
  );
  if (result.status !== 'stopped' || waits !== 2) throw new Error('Runner did not shut down');
}
