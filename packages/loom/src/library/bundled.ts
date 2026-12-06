/**
 * The bundled Loom library. It ships as source text inside the package so the
 * standalone binary carries it too (no files to locate at run time). Users
 * duplicate an item into their own library to change it.
 *
 * Keys are library paths: `pipelines/<id>.loom.yaml`, `profiles/<id>.profile.yaml`,
 * `prompts/<id>.md`.
 */

import { BUNDLED_CODING } from './bundled/coding.js';
import { BUNDLED_DELIVERY } from './bundled/delivery.js';
import { BUNDLED_OPS } from './bundled/ops.js';
import { BUNDLED_PROFILES } from './bundled/profiles.js';
import { BUNDLED_REVIEW } from './bundled/review.js';

const IMPLEMENT_REVIEW = `loom: 1
id: implement-review
title: Implement, check, review, fix
description: >-
  Every task goes through the same loop. An implementer makes the change,
  the project checks run, a reviewer gives a structured verdict, and failures
  go back to the implementer with the feedback until the loop bound is hit.
tags: [coding, quality]

inputs:
  task:
    type: string
    required: true
    description: What to build or fix.
  implementer: { type: profile, default: "bundled:implementer" }
  reviewer: { type: profile, default: "bundled:reviewer" }
  checks:
    type: string
    default: "git status --short"
    description: Command that must exit 0, e.g. "bun run lint && bun run test".
  maxFix: { type: integer, default: 3 }

vars:
  feedback: []

nodes:
  implement:
    type: agent
    title: Implement
    profile: "{{ inputs.implementer }}"
    prompt: prompts/implement
    with:
      task: "{{ inputs.task }}"
      feedback: "{{ vars.feedback }}"

  checks:
    type: check
    title: Project checks
    run: "{{ inputs.checks }}"

  review:
    type: agent
    title: Review
    writes: false
    profile: "{{ inputs.reviewer }}"
    prompt: prompts/review
    with:
      task: "{{ inputs.task }}"
      checks: "{{ checks.output }}"
    output:
      type: object
      required: [verdict, issues]
      properties:
        verdict: { enum: [pass, fix] }
        issues: { type: array, items: { type: string } }
        summary: { type: string }

  collect:
    type: set
    title: Collect feedback
    vars:
      feedback: "{{ append([], review.output.issues, checks.ok ? [] : ['Checks failed:\\n' + tail(checks.output.log, 60)]) }}"

edges:
  - implement -> checks -> review
  - from: review
    to: end.success
    when: "checks.ok && review.output.verdict == 'pass'"
  - from: review
    to: collect
    when: else
  - from: collect
    to: implement
    loop: { max: "{{ inputs.maxFix }}", onExhausted: end.failure, onStall: end.failure }
`;

const IMPLEMENTER = `id: implementer
title: Implementer
tier: strong
system: prompts/implementer-system
tools: [read, write, edit, replace, patch, glob, grep, tree, diff, bash, codebase-search, codebase-context]
`;

const REVIEWER = `id: reviewer
title: Reviewer
tier: strong
system: prompts/reviewer-system
tools: [read, glob, grep, tree, diff, codebase-search, codebase-context, codebase-diff-impact]
`;

const IMPLEMENT_PROMPT = `# Task

{{ with.task }}

{{ len(with.feedback) > 0 ? '# Feedback from the previous round\\n\\nFix every point below before anything else.\\n\\n' + join(with.feedback, '\\n- ') : '' }}

Make the change in the working tree. Keep it focused on the task. When you
are done, reply with a short summary of what you changed.
`;

const REVIEW_PROMPT = `# Review this change

Task the implementer was given:

{{ with.task }}

Project check result: exit code {{ with.checks.exitCode }}.

Inspect the working-tree diff. Decide whether the change fully and correctly
does the task without breaking anything else.

Reply with JSON only:
- verdict: "pass" when it is done and correct, otherwise "fix"
- issues: concrete, actionable problems (empty when passing)
- summary: one sentence
`;

const IMPLEMENTER_SYSTEM = `You are the implementer step of a Loom pipeline. You work alone and
non-interactively: nobody will answer questions, so make reasonable decisions
and state them in your summary. Change only what the task needs.
`;

const REVIEWER_SYSTEM = `You are the reviewer step of a Loom pipeline. You do not edit files. Judge the
working-tree change against the task, and report problems precisely enough
that another agent can fix them without asking you anything.
`;

const CORE: Readonly<Record<string, string>> = {
  'pipelines/implement-review.loom.yaml': IMPLEMENT_REVIEW,
  'profiles/implementer.profile.yaml': IMPLEMENTER,
  'profiles/reviewer.profile.yaml': REVIEWER,
  'prompts/implement.md': IMPLEMENT_PROMPT,
  'prompts/review.md': REVIEW_PROMPT,
  'prompts/implementer-system.md': IMPLEMENTER_SYSTEM,
  'prompts/reviewer-system.md': REVIEWER_SYSTEM,
};

/** Every module's items in one map; two modules naming the same path is a build error. */
function merge(...parts: Readonly<Record<string, string>>[]): Readonly<Record<string, string>> {
  const all: Record<string, string> = {};
  for (const part of parts) {
    for (const [key, text] of Object.entries(part)) {
      if (key in all) throw new Error(`Bundled Loom item ${key} is defined twice`);
      all[key] = text;
    }
  }
  return Object.freeze(all);
}

export const BUNDLED_LIBRARY: Readonly<Record<string, string>> = merge(
  CORE,
  BUNDLED_PROFILES,
  BUNDLED_CODING,
  BUNDLED_REVIEW,
  BUNDLED_DELIVERY,
  BUNDLED_OPS,
);
