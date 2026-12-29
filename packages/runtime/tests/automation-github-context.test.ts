import { createHmac } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ingestGitHubEvent } from '../src/automation/github.js';
import { AutomationStore } from '../src/automation/store.js';

const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

/** Deliver one signed event to a new job and return the context its run was given. */
async function contextOf(event: string, payload: Record<string, unknown>) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wrongstack-gh-context-'));
  dirs.push(dir);
  const projectRoot = path.join(dir, 'project');
  await mkdir(projectRoot);
  const store = new AutomationStore(path.join(dir, 'state'));
  const job = await store.add({
    name: 'review',
    projectRoot,
    image: 'trusted:1',
    prompt: 'Review changes',
    envNames: [],
    enabled: true,
    yolo: false,
    timeoutMs: 60_000,
    github: { repository: 'org/repo', events: [event], secretEnv: 'HOOK_SECRET' },
  });
  const body = Buffer.from(JSON.stringify({ repository: { full_name: 'org/repo' }, ...payload }));
  const run = await ingestGitHubEvent(
    store,
    job.id,
    body,
    {
      signature: `sha256=${createHmac('sha256', 'secret').update(body).digest('hex')}`,
      delivery: 'delivery-1',
      event: event.split('.')[0],
    },
    { HOOK_SECRET: 'secret' },
  );
  return JSON.parse(run!.context) as Record<string, Record<string, unknown>>;
}

const links = (count: number, base: string) =>
  Object.fromEntries(Array.from({ length: count }, (_, i) => [`link${i}_url`, `${base}/${i}`]));
const api = 'https://api.github.com/repos/org/repo';
const user = (login: string) => ({ login, id: 1, node_id: 'x', type: 'User', ...links(13, api) });
/** GitHub embeds the whole repository, about 5 KB, in both sides of a pull request. */
const side = (ref: string) => ({
  ref,
  sha: 'a'.repeat(40),
  user: user('org'),
  repo: { full_name: 'org/repo', owner: user('org'), ...links(80, api) },
});

describe('GitHub event context', () => {
  it('fits a full-size pull request by dropping links and embedded repositories', async () => {
    const pullRequest = {
      ...links(10, api),
      html_url: 'https://github.com/org/repo/pull/12',
      _links: { self: { href: api } },
      number: 12,
      title: 'Fix the widget',
      body: 'Small fix. '.repeat(100),
      user: user('octocat'),
      author_association: 'MEMBER',
      labels: [{ name: 'bug', url: api }],
      head: side('fix'),
      base: side('main'),
      requested_reviewers: Array.from({ length: 8 }, () => user('hubot')),
    };
    expect(JSON.stringify(pullRequest).length).toBeGreaterThan(16_384);
    const { issue } = await contextOf('pull_request.opened', {
      action: 'opened',
      pull_request: pullRequest,
    });
    expect(issue).toMatchObject({
      html_url: pullRequest.html_url,
      number: 12,
      title: 'Fix the widget',
      body: pullRequest.body,
      user: { login: 'octocat' },
      labels: [{ name: 'bug' }],
      head: { ref: 'fix', sha: 'a'.repeat(40), repo: { full_name: 'org/repo' } },
      base: { ref: 'main' },
    });
    expect(JSON.stringify(issue)).not.toContain('api.github.com');
  });

  it('passes on the review and the check suite that triggered the run', async () => {
    const review = await contextOf('pull_request_review.submitted', {
      action: 'submitted',
      pull_request: { number: 12 },
      review: { state: 'changes_requested', body: 'rename foo', author_association: 'MEMBER' },
    });
    expect(review['review']).toMatchObject({ state: 'changes_requested', body: 'rename foo' });
    const suite = await contextOf('check_suite.completed', {
      action: 'completed',
      check_suite: { conclusion: 'failure', head_branch: 'fix', pull_requests: [{ number: 12 }] },
    });
    expect(suite['check_suite']).toMatchObject({ conclusion: 'failure', head_branch: 'fix' });
    const run = await contextOf('check_run.completed', {
      action: 'completed',
      check_run: {
        url: `${api}/check-runs/1`,
        details_url: 'https://ci.example/build/1',
        conclusion: 'failure',
      },
    });
    expect(run['check_run']).toEqual({
      details_url: 'https://ci.example/build/1',
      conclusion: 'failure',
    });
  });

  it('still refuses text that does not fit', async () => {
    await expect(
      contextOf('issues.opened', {
        action: 'opened',
        issue: { number: 1, body: 'x'.repeat(17_000), author_association: 'OWNER' },
      }),
    ).rejects.toThrow('exceeds 16 KB');
  });
});
