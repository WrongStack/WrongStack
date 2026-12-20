import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fixture } from './fixture.mjs';

const exec = promisify(execFile);
const repo = 'WrongStack/WrongStack';
const pulls = `repos/${repo}/pulls`;
const fields = 'number,title,state,isDraft,baseRefName,headRefOid,baseRefOid,changedFiles,reviewDecision,mergeable,mergeStateStatus,statusCheckRollup';
const sha = /^[a-f0-9]{40}$/;

async function github(...args) {
  try {
    const { stdout } = await exec('gh', args, {
      env: { ...process.env, GH_HOST: 'github.com', GH_PROMPT_DISABLED: '1' },
      timeout: 9000, maxBuffer: 4 * 1024 * 1024, windowsHide: true,
    });
    return JSON.parse(stdout);
  } catch (error) {
    throw new Error(`gh ${args[0]} failed (${error.code ?? 'invalid response'}). Check gh auth status, permissions and response size.`);
  }
}

function review(pr, files) {
  const issues = new Set();
  if (!files.length || files.length !== pr.changedFiles) issues.add('Incomplete file list');
  for (const file of files) {
    const path = file.filename.slice(0, 160);
    if (!file.patch) {
      issues.add(`${path}: missing patch`);
      continue;
    }
    let added = 0;
    let removed = 0;
    let line = 0;
    for (const row of file.patch.split('\n')) {
      const hunk = /^@@ -[\d,]+ \+(\d+)/.exec(row);
      if (hunk) line = Number(hunk[1]);
      else if (row.startsWith('-')) removed++;
      else if (row.startsWith(' ')) line++;
      else if (row.startsWith('+')) {
        added++;
        if (/^\+\s*(?:<<<<<<<|=======|>>>>>>>)/.test(row)) issues.add(`${path}:${line}: conflict marker`);
        if (/\b(?:it|test|describe)\s*\.\s*only\s*\(/.test(row)) issues.add(`${path}:${line}: focused test`);
        if (/^\+\s*debugger\b/.test(row)) issues.add(`${path}:${line}: debugger statement`);
        line++;
      }
    }
    if (added !== file.additions || removed !== file.deletions) issues.add(`${path}: incomplete patch`);
  }
  if (pr.state !== 'OPEN' || pr.isDraft !== false || pr.baseRefName !== 'main') issues.add('Not open and ready against main');
  if (pr.reviewDecision !== 'APPROVED') issues.add(`Review: ${pr.reviewDecision || 'not approved'}`);
  if (pr.mergeable !== 'MERGEABLE' || pr.mergeStateStatus !== 'CLEAN') issues.add(`Merge: ${pr.mergeStateStatus || 'unknown'}`);
  const checks = pr.statusCheckRollup;
  if (!Array.isArray(checks) || !checks.length || checks.length >= 100 || !checks.every(c =>
    c.__typename === 'CheckRun' ? c.status === 'COMPLETED' && c.conclusion === 'SUCCESS'
      : c.__typename === 'StatusContext' && c.state === 'SUCCESS')) issues.add('Checks missing, incomplete or not green');
  return [...issues].slice(0, 15);
}

async function processPr(gh, number, input) {
  const view = () => gh('pr', 'view', String(number), '--repo', repo, '--json', fields);
  const before = await view();
  const url = `${pulls}/${number}`;
  const files = await gh('api', `${url}/files?per_page=100`);
  const pr = await view();
  const head = pr.headRefOid;
  if (pr.number !== number || before.number !== number || !sha.test(head) || !sha.test(pr.baseRefOid)
    || before.headRefOid !== head || before.baseRefOid !== pr.baseRefOid || before.baseRefName !== pr.baseRefName) {
    return { number, status: 'changed', issues: ['Review again'] };
  }
  const issues = review(pr, files);
  const result = { number, title: pr.title, head, issues, status: issues.length ? 'blocked' : 'eligible' };
  if (input.mode === 'report') return result;
  if (input.head !== head || pr.state !== 'OPEN' || pr.isDraft !== false || pr.baseRefName !== 'main') {
    if (input.head !== head) issues.unshift('Stale head');
    return { ...result, status: 'blocked' };
  }
  if (input.mode === 'merge' && issues.length) return result;
  try {
    if (input.mode === 'merge') {
      const response = await gh('api', `${url}/merge`, '-X', 'PUT', '-f', `sha=${head}`, '-f', 'merge_method=squash');
      return { ...result, status: response.merged === true ? 'merged' : 'not-merged' };
    }
    const response = await gh('api', `${url}/reviews`, '-X', 'POST', '-f', `commit_id=${head}`,
      '-f', 'event=COMMENT', '-f', `body=${input.body}`);
    if (response.state === 'COMMENTED' && response.commit_id === head) return { ...result, status: 'commented' };
  } catch {
    // A transport failure can occur after GitHub has accepted a write. Never replay it.
  }
  return { ...result, status: 'unconfirmed', issues: ['Check GitHub before retrying'] };
}

export async function run({ mode = 'report', limit = 3, page = 1, number, head, body, offline = false }) {
  if (!['report', 'comment', 'merge'].includes(mode) || (number !== undefined && (!Number.isSafeInteger(number) || number < 1))) throw new Error('Invalid mode or PR');
  if (mode !== 'report' && (!number || !sha.test(head))) throw new Error('Writes require one PR number and its full reviewed head');
  if (mode === 'comment' && !body?.trim()) throw new Error('Provide review text');
  const gh = offline ? fixture() : github;
  const queue = number ? [{ number }] : await gh('api', `${pulls}?state=open&sort=created&direction=asc&per_page=${limit}&page=${page}`, '--jq', 'map({number})');
  const results = [];
  for (const item of queue) {
    if (!Number.isSafeInteger(item.number) || item.number < 1) throw new Error('Invalid GitHub PR number');
    try {
      results.push(await processPr(gh, item.number, { mode, head, body }));
    } catch (error) {
      results.push({ number: item.number, status: 'error', issues: [error.message.slice(0, 200)] });
    }
  }
  return { offline, results };
}
