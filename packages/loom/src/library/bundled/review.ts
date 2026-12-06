/**
 * Bundled review pipelines: a multi-reviewer gate over a branch, one focused
 * review (the gate's building block), a security review and a pull request
 * description. None of them edits files.
 */

const REVIEW_GATE = `loom: 1
id: review-gate
title: Review gate
description: >-
  Several reviewers look at the branch one after another, each with its own
  focus (correctness, security, tests by default), and one answer merges
  their findings into a pass or block verdict. The run fails on block, so it
  can gate a merge.
tags: [review, quality]

inputs:
  base:
    type: string
    default: main
    description: The branch or commit the change is compared with.
  reviewers:
    type: array
    description: One review per entry, each with a profile and a focus.
    default:
      - { profile: "bundled:reviewer", focus: "correctness: does it do what it claims, without breaking callers" }
      - { profile: "bundled:security-reviewer", focus: "security: injection, authorization, secrets, unsafe input" }
      - { profile: "bundled:reviewer", focus: "tests: is the new behaviour covered, and do the tests check the right thing" }

nodes:
  stat:
    type: check
    title: What changed
    run: "git diff --stat {{ inputs.base }}...HEAD"

  reviews:
    type: map
    title: Reviews
    items: "{{ inputs.reviewers }}"
    pipeline: "bundled:review-one"
    concurrency: 1
    with:
      profile: "{{ item.profile }}"
      focus: "{{ item.focus }}"
      base: "{{ inputs.base }}"

  merge:
    type: llm
    title: Merge the findings
    profile: "bundled:classifier"
    prompt: prompts/review-merge
    with:
      stat: "{{ tail(stat.output.log, 60) }}"
      reviews: "{{ reviews.output }}"
    output:
      type: object
      required: [verdict, blocking, summary]
      properties:
        verdict: { enum: [pass, block] }
        blocking: { type: array, items: { type: string } }
        notes: { type: array, items: { type: string } }
        summary: { type: string }

edges:
  - { from: stat, to: reviews, when: "stat.ok" }
  - { from: stat, to: end.failure, when: else }
  - reviews -> merge
  - { from: merge, to: end.success, when: "merge.output.verdict == 'pass'" }
  - { from: merge, to: end.failure, when: else }

output:
  verdict: "{{ merge.output.verdict }}"
  blocking: "{{ merge.output.blocking }}"
  summary: "{{ merge.output.summary }}"
`;

const REVIEW_ONE = `loom: 1
id: review-one
title: One focused review
description: >-
  A building block: one reviewer reads the change against a base with a
  single focus and returns a verdict with its issues. review-gate runs it
  once per reviewer.
tags: [review, building-block]

inputs:
  profile: { type: profile, default: "bundled:reviewer" }
  focus:
    type: string
    default: correctness
    description: What this review looks for.
  base: { type: string, default: main }

nodes:
  review:
    type: agent
    title: Review
    writes: false
    profile: "{{ inputs.profile }}"
    prompt: prompts/review-focus
    with:
      focus: "{{ inputs.focus }}"
      base: "{{ inputs.base }}"
    output:
      type: object
      required: [verdict, issues]
      properties:
        verdict: { enum: [pass, fix] }
        issues: { type: array, items: { type: string } }

output:
  focus: "{{ inputs.focus }}"
  verdict: "{{ review.output.verdict }}"
  issues: "{{ review.output.issues }}"
`;

const REVIEW_FOCUS = `# Review the change: {{ with.focus }}

Compare the current branch with {{ with.base }} (the diff of
\`{{ with.base }}...HEAD\` plus any uncommitted change). Review it only for
this focus: {{ with.focus }}. Other reviewers cover the rest. Do not edit
anything.

Reply with JSON only:
- verdict: "pass" when nothing in your focus must change, otherwise "fix"
- issues: each one concrete: file, line, what is wrong, what to do
`;

const REVIEW_MERGE = `# Merge these reviews

Files changed:

{{ with.stat }}

Reviews, one per focus, as JSON (each has output.focus, output.verdict and
output.issues):

{{ json(with.reviews) }}

Decide whether the change can merge. Put an issue under blocking only when it
is a real defect that must be fixed first; everything else goes under notes.
Drop duplicates. Reply with JSON only: verdict ("pass" or "block"),
blocking, notes, summary (two sentences).
`;

const SECURITY_REVIEW = `loom: 1
id: security-review
title: Security review
description: >-
  A security reviewer reads an area or the current branch and reports
  exploitable problems with their severity. High or critical findings park
  the run for a person to accept the risk or block it.
tags: [review, security]

inputs:
  scope:
    type: string
    default: the change on this branch
    description: What to review, e.g. "packages/api" or "the change on this branch".

nodes:
  review:
    type: agent
    title: Security review
    writes: false
    profile: "bundled:security-reviewer"
    prompt: prompts/security-review
    with:
      scope: "{{ inputs.scope }}"
    output:
      type: object
      required: [highest, findings, summary]
      properties:
        highest: { enum: [none, low, medium, high, critical] }
        summary: { type: string }
        findings:
          type: array
          items:
            type: object
            required: [severity, title, location]
            properties:
              severity: { enum: [low, medium, high, critical] }
              title: { type: string }
              location: { type: string }
              detail: { type: string }

  decide:
    type: approval
    title: Accept the risk?
    message: |-
      The security review of {{ inputs.scope }} found a {{ review.output.highest }} problem.

      {{ review.output.summary }}

      {{ json(review.output.findings) }}
    options: [block, accept]

  report:
    type: notify
    title: Report
    text: "Security review of {{ inputs.scope }}: highest severity {{ review.output.highest }}. {{ review.output.summary }}"

edges:
  - { from: review, to: decide, when: "contains(['high', 'critical'], review.output.highest)" }
  - { from: review, to: report, when: else }
  - { from: decide, to: end.success, when: "decide.output.choice == 'accept'" }
  - { from: decide, to: end.failure, when: else }

output:
  highest: "{{ review.output.highest }}"
  findings: "{{ review.output.findings }}"
`;

const SECURITY_REVIEW_PROMPT = `# Security review

Scope: {{ with.scope }}

Look for problems an attacker can reach: injection (shell, SQL, path,
template), missing authorization, secrets in code or logs, unsafe
deserialization, server-side requests to user-chosen hosts, and input that is
trusted without checks. Follow each one from where the input enters to where
it does harm. Do not edit anything.

Reply with JSON only:
- highest: the highest severity found, or "none"
- findings: each with severity, title, location (file and line) and detail
  (how it is reached and what an attacker gains)
- summary: two sentences
`;

const PR_DESCRIPTION = `loom: 1
id: pr-description
title: Pull request description
description: >-
  Reads the commits and the diff against a base and writes a title and a
  description for the pull request into the run log. Nothing is changed or
  sent.
tags: [review, git]

inputs:
  base:
    type: string
    default: main
    description: The branch the pull request goes into.

nodes:
  commits:
    type: check
    title: Commits
    run: "git log --oneline {{ inputs.base }}..HEAD"

  diff:
    type: check
    title: Diff
    run: "git diff {{ inputs.base }}...HEAD"

  write:
    type: llm
    title: Write the description
    profile: "bundled:classifier"
    prompt: prompts/pr-description
    with:
      commits: "{{ tail(commits.output.log, 80) }}"
      diff: "{{ head(diff.output.log, 600) }}"
    output:
      type: object
      required: [title, body]
      properties:
        title: { type: string }
        body: { type: string }

  show:
    type: notify
    title: Show it
    text: |-
      {{ write.output.title }}

      {{ write.output.body }}

edges:
  - { from: commits, to: diff, when: "commits.ok" }
  - { from: commits, to: end.failure, when: else }
  - { from: diff, to: write, when: "diff.ok" }
  - { from: diff, to: end.failure, when: else }
  - write -> show

output:
  title: "{{ write.output.title }}"
  body: "{{ write.output.body }}"
`;

const PR_DESCRIPTION_PROMPT = `# Describe this pull request

Commits:

{{ with.commits }}

Diff (may be cut):

{{ with.diff }}

Write a pull request title (under 70 characters, imperative) and a body in
Markdown: what changes and why, anything a reviewer should look at first, and
how it was tested if the diff shows it. Do not invent what the diff does not
show. Reply with JSON only: title, body.
`;

export const BUNDLED_REVIEW: Readonly<Record<string, string>> = {
  'pipelines/review-gate.loom.yaml': REVIEW_GATE,
  'pipelines/review-one.loom.yaml': REVIEW_ONE,
  'pipelines/security-review.loom.yaml': SECURITY_REVIEW,
  'pipelines/pr-description.loom.yaml': PR_DESCRIPTION,
  'prompts/review-focus.md': REVIEW_FOCUS,
  'prompts/review-merge.md': REVIEW_MERGE,
  'prompts/security-review.md': SECURITY_REVIEW_PROMPT,
  'prompts/pr-description.md': PR_DESCRIPTION_PROMPT,
};
