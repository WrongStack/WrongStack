#!/usr/bin/env bun
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

export const MAX_AGENT_INSTRUCTION_BYTES = 512;

const LEGACY_COMMAND_RE =
  /(?:^|[\s`(])(?:pnpm|npx)\s+|(?:^|[\s`(])node\s+(?:scripts\/|node_modules\/)/;
const DRIFTING_COUNT_RE = /\b\d+\s+(?:Bundled Skills|Workspace Extensions)\b/i;

export function checkInstructionText(relPath, content, maxBytes = MAX_AGENT_INSTRUCTION_BYTES) {
  const errors = [];
  const bytes = Buffer.byteLength(content, 'utf8');
  if (maxBytes !== null && bytes > maxBytes) {
    errors.push(`${relPath}: exceeds byte budget (${bytes} > ${maxBytes} bytes)`);
  }
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (LEGACY_COMMAND_RE.test(line)) {
      errors.push(
        `${relPath}:${i + 1}: legacy pnpm/npx/node command in instructions: ${line.trim()}`,
      );
    }
    if (DRIFTING_COUNT_RE.test(line)) {
      errors.push(`${relPath}:${i + 1}: hardcoded drifting skill/extension count: ${line.trim()}`);
    }
  }
  return errors;
}

export function checkTrackedWrongstackPaths(trackedFiles) {
  const errors = [];
  const allowed = [
    /^\.wrongstack\/project\.json$/,
    /^\.wrongstack\/atlas\//,
    /^\.wrongstack\/skill-suggest-eval(?:-tr)?\.jsonl$/,
    /^\.wrongstack\/project-kit\//,
  ];
  for (const file of trackedFiles) {
    if (!file.startsWith('.wrongstack/')) continue;
    if (!allowed.some((re) => re.test(file))) {
      errors.push(
        `${file}: untracked-by-policy agent prose/state under .wrongstack/ must not be committed to git`,
      );
    }
  }
  return errors;
}

export function runAgentInstructionChecks(repoRoot = root) {
  const errors = [];

  const budgetedFiles = ['AGENTS.md', '.wrongstack/AGENTS.md'];
  for (const rel of budgetedFiles) {
    const abs = path.join(repoRoot, rel);
    if (!existsSync(abs)) continue;
    errors.push(
      ...checkInstructionText(rel, readFileSync(abs, 'utf8'), MAX_AGENT_INSTRUCTION_BYTES),
    );
  }

  const commandCheckedDocs = ['architecture/README.md', 'CONTRIBUTING.md'];
  for (const rel of commandCheckedDocs) {
    const abs = path.join(repoRoot, rel);
    if (!existsSync(abs)) continue;
    errors.push(...checkInstructionText(rel, readFileSync(abs, 'utf8'), null));
  }

  try {
    const tracked = execFileSync('git', ['ls-files', '.wrongstack/'], {
      cwd: repoRoot,
      encoding: 'utf8',
    })
      .split(/\r?\n/)
      .filter(Boolean);
    errors.push(...checkTrackedWrongstackPaths(tracked));
  } catch {
    // Non-git scratch directories in unit tests skip tracked-file check.
  }

  return errors;
}

if (import.meta.main) {
  const errors = runAgentInstructionChecks(root);
  if (errors.length > 0) {
    console.error(`[agent-instructions] ${errors.length} violation(s):`);
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }
  const present = ['AGENTS.md', '.wrongstack/AGENTS.md']
    .map((rel) => {
      const abs = path.join(root, rel);
      return existsSync(abs) ? `${rel}=${statSync(abs).size}B` : null;
    })
    .filter(Boolean);
  console.log(
    `[agent-instructions] PASS (${present.length ? present.join(', ') : 'no root instruction files'}, budget <= ${MAX_AGENT_INSTRUCTION_BYTES}B).`,
  );
}
