/**
 * Bundled coding pipelines: hunting one proven bug, making a command pass,
 * refactoring, closing test gaps, building a plan step by step and upgrading
 * a dependency. Several reuse `implement-review` as a child pipeline.
 */

const FEEDBACK = `{{ len(with.feedback) > 0 ? '# Feedback from the previous round\\n\\nFix every point below before anything else.\\n\\n- ' + join(with.feedback, '\\n- ') : '' }}`;

const BUG_HUNT_ROUND = `loom: 1
id: bug-hunt-round
title: Bug hunt round
description: >-
  One proven bug per round. A hunter finds a bug it can tie to a contract, a
  test writer adds a proof that must fail on the current code, and an
  implementer fixes the code until the same proof passes and the project
  checks stay green. The proof stays as the regression test.
tags: [coding, quality, bugs]

inputs:
  scope:
    type: string
    required: true
    description: Where to hunt, e.g. "packages/parser" or "the CSV import".
  proofFile:
    type: string
    default: tests/loom-proof.test.ts
    description: Where the proof test is written. It stays as the regression test.
  proofCommand:
    type: string
    required: true
    description: Runs only the proof, e.g. "bun x vitest run tests/loom-proof.test.ts".
  checks:
    type: string
    default: "git diff --check"
    description: Project checks that must pass after the fix, e.g. "bun run test".
  maxFix: { type: integer, default: 3 }

vars:
  feedback: []
  proofFeedback: []

nodes:
  discover:
    type: agent
    title: Find one bug
    writes: false
    profile: "bundled:bug-hunter"
    prompt: prompts/bug-discover
    with:
      scope: "{{ inputs.scope }}"
    output:
      type: object
      required: [found]
      properties:
        found: { type: boolean }
        title: { type: string }
        contract: { type: string }
        location: { type: string }
        trigger: { type: string }

  reproduce:
    type: agent
    title: Write the proof
    profile: "bundled:test-writer"
    prompt: prompts/bug-reproduce
    with:
      bug: "{{ discover.output }}"
      proofFile: "{{ inputs.proofFile }}"
      feedback: "{{ vars.proofFeedback }}"

  red:
    type: check
    title: Proof fails before the fix
    run: "{{ inputs.proofCommand }}"

  proofPassed:
    type: set
    title: The proof did not fail
    vars:
      proofFeedback: "{{ ['The proof passed on the unfixed code, so it does not show the bug. Make it fail for the reason the bug describes.\\n' + tail(red.output.log, 40)] }}"

  fix:
    type: agent
    title: Fix the bug
    profile: "bundled:implementer"
    prompt: prompts/bug-fix
    with:
      bug: "{{ discover.output }}"
      proofFile: "{{ inputs.proofFile }}"
      feedback: "{{ vars.feedback }}"

  green:
    type: check
    title: Proof passes after the fix
    run: "{{ inputs.proofCommand }}"

  checks:
    type: check
    title: Project checks
    run: "{{ inputs.checks }}"

  collect:
    type: set
    title: Collect feedback
    vars:
      feedback: "{{ green.ok ? ['The project checks failed:\\n' + tail(checks.output.log, 60)] : ['The proof still fails:\\n' + tail(green.output.log, 60)] }}"

edges:
  - { from: discover, to: reproduce, when: "discover.output.found == true" }
  - { from: discover, to: end.success, when: else }
  - reproduce -> red
  - { from: red, to: fix, when: "!red.ok" }
  - { from: red, to: proofPassed, when: else }
  - from: proofPassed
    to: reproduce
    loop: { max: 2, onExhausted: end.failure }
  - fix -> green
  - { from: green, to: checks, when: "green.ok" }
  - { from: green, to: collect, when: else }
  - { from: checks, to: end.success, when: "checks.ok" }
  - { from: checks, to: collect, when: else }
  - from: collect
    to: fix
    loop: { max: "{{ inputs.maxFix }}", onExhausted: end.failure, onStall: end.failure }

output:
  found: "{{ discover.output.found }}"
  bug: "{{ discover.output }}"
  proofFile: "{{ inputs.proofFile }}"
`;

const BUG_DISCOVER = `# Find one bug

Area: {{ with.scope }}

Read the code in this area and find one bug you can prove. It counts only
when you can name the contract it breaks (a test, a type, a documented
behaviour or an obvious invariant) and an input or sequence that breaks it.
Do not edit anything.

Reply with JSON only:
- found: true only for a bug that meets the bar above
- title: one line
- contract: what it breaks, and where that contract is written
- location: file and line
- trigger: the input or sequence that shows it
`;

const BUG_REPRODUCE = `# Write a failing proof

The bug:

{{ json(with.bug) }}

Write one test file at {{ with.proofFile }} with the project's test runner. It
must fail on the current code because of this bug and pass once the bug is
fixed. Add a control case with valid input that passes now. Do not change
production code.

${FEEDBACK}
`;

const BUG_FIX = `# Fix this bug

{{ json(with.bug) }}

The proof test at {{ with.proofFile }} fails because of it. Fix the production
code so the proof passes. Do not edit, skip or weaken the proof. Keep the fix
as small as the bug allows, and reply with a short summary.

${FEEDBACK}
`;

const MAKE_IT_PASS = `loom: 1
id: make-it-pass
title: Make a command pass
description: >-
  Runs a command (lint, type check, tests, a build). While it fails, an agent
  fixes what the output points at and the command runs again, up to a bound.
  No model runs when the command already passes.
tags: [coding, ci]

inputs:
  command:
    type: string
    required: true
    description: The command that must exit 0, e.g. "bun run lint".
  rules:
    type: string
    default: ""
    description: Limits for the fixer, e.g. "fix the code, never the tests".
  fixer: { type: profile, default: "bundled:implementer" }
  maxFix: { type: integer, default: 4 }

nodes:
  command:
    type: check
    title: Run the command
    run: "{{ inputs.command }}"

  fix:
    type: agent
    title: Fix the failure
    profile: "{{ inputs.fixer }}"
    prompt: prompts/make-it-pass
    with:
      command: "{{ inputs.command }}"
      rules: "{{ inputs.rules }}"
      log: "{{ tail(command.output.log, 120) }}"

edges:
  - { from: command, to: end.success, when: "command.ok" }
  - { from: command, to: fix, when: else }
  - from: fix
    to: command
    loop: { max: "{{ inputs.maxFix }}", onExhausted: end.failure, onStall: end.failure }
`;

const MAKE_IT_PASS_PROMPT = `# Make this command pass

\`{{ with.command }}\` exits with an error. The end of its output:

\`\`\`
{{ with.log }}
\`\`\`

Fix the causes in the working tree so the command exits 0. Fix the real
problem; never silence a check, delete a test or add an ignore comment to get
past it.{{ with.rules ? '\\n\\nRules for this run: ' + with.rules : '' }}

Reply with a short summary of what you changed.
`;

const SAFE_REFACTOR = `loom: 1
id: safe-refactor
title: Refactor without changing behaviour
description: >-
  Runs the project checks first and stops when they already fail, so a red
  baseline is never blamed on the refactor. Then implement-review makes the
  change, with a task that forbids any change in behaviour.
tags: [coding, refactor]

inputs:
  goal:
    type: string
    required: true
    description: The refactor, e.g. "split parser.ts by responsibility".
  checks:
    type: string
    required: true
    description: Checks that must pass before and after, e.g. "bun run test".
  maxFix: { type: integer, default: 3 }

nodes:
  baseline:
    type: check
    title: Checks before the change
    run: "{{ inputs.checks }}"

  redBaseline:
    type: notify
    title: Baseline is red
    text: |-
      The checks fail before any change, so the refactor did not start.
      {{ tail(baseline.output.log, 40) }}

  refactor:
    type: pipeline
    title: Implement and review
    ref: "bundled:implement-review"
    with:
      task: |-
        Refactor: {{ inputs.goal }}

        The observable behaviour must not change: the same public API, outputs
        and errors. Tests may move, but must not be weakened or removed.
      checks: "{{ inputs.checks }}"
      maxFix: "{{ inputs.maxFix }}"

edges:
  - { from: baseline, to: refactor, when: "baseline.ok" }
  - { from: baseline, to: redBaseline, when: else }
  - redBaseline -> end.failure
`;

const TEST_GAP = `loom: 1
id: test-gap
title: Close a test gap
description: >-
  Finds behaviour in an area that no test pins, then a test writer adds the
  missing tests through implement-review. A test that exposes a real bug is
  kept, skipped with a note naming the bug, instead of bending the test.
tags: [coding, testing]

inputs:
  scope:
    type: string
    required: true
    description: The area to cover, e.g. "packages/parser/src/csv.ts".
  checks:
    type: string
    required: true
    description: The test command, e.g. "bun run test".
  maxGaps: { type: integer, default: 5 }
  maxFix: { type: integer, default: 3 }

nodes:
  find:
    type: agent
    title: Find untested behaviour
    writes: false
    profile: "bundled:reviewer"
    prompt: prompts/test-gap-find
    with:
      scope: "{{ inputs.scope }}"
      maxGaps: "{{ inputs.maxGaps }}"
    output:
      type: object
      required: [gaps]
      properties:
        gaps:
          type: array
          items:
            type: object
            required: [behaviour, where]
            properties:
              behaviour: { type: string }
              where: { type: string }
              cases: { type: array, items: { type: string } }

  write:
    type: pipeline
    title: Write the tests
    ref: "bundled:implement-review"
    with:
      task: |-
        Add tests that pin this behaviour. Change only test files. If a test
        shows that the code is wrong, keep it, mark it skipped, and name the
        bug in a comment.

        {{ json(slice(find.output.gaps, 0, inputs.maxGaps)) }}
      implementer: "bundled:test-writer"
      checks: "{{ inputs.checks }}"
      maxFix: "{{ inputs.maxFix }}"

edges:
  - { from: find, to: write, when: "len(find.output.gaps) > 0" }
  - { from: find, to: end.success, when: else }
`;

const TEST_GAP_FIND = `# Find untested behaviour

Area: {{ with.scope }}

Read the code and its tests. List up to {{ with.maxGaps }} behaviours that
matter to callers and that no test checks: branches, error paths, edge
inputs. Skip trivial getters and anything already covered. Do not edit
anything.

Reply with JSON only: gaps, each with behaviour (what should happen), where
(file and function) and cases (inputs worth testing).
`;

const PLAN_AND_BUILD = `loom: 1
id: plan-and-build
title: Plan, then build step by step
description: >-
  A planner splits a larger goal into steps. After you approve the plan, each
  step runs through implement-review in order, and the project checks run
  once more at the end. A step that fails does not stop the later ones; the
  run fails at the end.
tags: [coding, planning]

inputs:
  goal:
    type: string
    required: true
    description: What to build.
  checks:
    type: string
    required: true
    description: Checks every step must pass, e.g. "bun run lint && bun run test".
  maxSteps: { type: integer, default: 6 }
  maxFix: { type: integer, default: 3 }

nodes:
  plan:
    type: agent
    title: Plan
    writes: false
    profile: "bundled:planner"
    prompt: prompts/plan-steps
    with:
      goal: "{{ inputs.goal }}"
      maxSteps: "{{ inputs.maxSteps }}"
    output:
      type: object
      required: [summary, steps]
      properties:
        summary: { type: string }
        steps:
          type: array
          items:
            type: object
            required: [title, task]
            properties:
              title: { type: string }
              task: { type: string }

  approve:
    type: approval
    title: Approve the plan
    message: |-
      Build this plan for: {{ inputs.goal }}

      {{ plan.output.summary }}

      {{ json(slice(plan.output.steps, 0, inputs.maxSteps)) }}
    options: [build, stop]

  build:
    type: map
    title: Build each step
    items: "{{ slice(plan.output.steps, 0, inputs.maxSteps) }}"
    pipeline: "bundled:implement-review"
    concurrency: 1
    with:
      task: |-
        Step {{ index + 1 }} of a larger plan: {{ item.title }}

        {{ item.task }}
      checks: "{{ inputs.checks }}"
      maxFix: "{{ inputs.maxFix }}"

  final:
    type: check
    title: Checks after every step
    run: "{{ inputs.checks }}"

edges:
  - plan -> approve
  - { from: approve, to: build, when: "approve.output.choice == 'build'" }
  - { from: approve, to: end.failure, when: else }
  - build -> final
  - { from: final, to: end.success, when: "final.ok" }
  - { from: final, to: end.failure, when: else }
`;

const PLAN_STEPS = `# Plan this goal

{{ with.goal }}

Read the code it touches. Split it into at most {{ with.maxSteps }} steps, in
build order, where every step leaves the project working and can be checked
on its own. Do not edit anything.

Reply with JSON only:
- summary: two or three sentences on the approach
- steps: each with title (one line) and task (everything an implementer who
  has not seen this plan needs: files, behaviour, how to tell it is done)
`;

const DEPENDENCY_UPGRADE = `loom: 1
id: dependency-upgrade
title: Upgrade a dependency
description: >-
  Bumps one dependency, reads its release notes for breaking changes and
  adapts the code, then loops until the install and the project checks pass
  and a reviewer accepts the change.
tags: [coding, dependencies]

inputs:
  package:
    type: string
    required: true
    description: The dependency, e.g. "zod".
  version:
    type: string
    default: latest
    description: Target version, or "latest" for the newest stable release.
  install:
    type: string
    default: "bun install"
    description: Installs after the manifest changed.
  checks:
    type: string
    required: true
    description: Checks that must pass, e.g. "bun run test".
  maxFix: { type: integer, default: 3 }

vars:
  feedback: []

nodes:
  upgrade:
    type: agent
    title: Upgrade and adapt
    profile: "bundled:implementer"
    prompt: prompts/dependency-upgrade
    with:
      package: "{{ inputs.package }}"
      version: "{{ inputs.version }}"
      feedback: "{{ vars.feedback }}"

  install:
    type: check
    title: Install
    run: "{{ inputs.install }}"

  checks:
    type: check
    title: Project checks
    run: "{{ inputs.checks }}"

  review:
    type: agent
    title: Review
    writes: false
    profile: "bundled:reviewer"
    prompt: prompts/review
    with:
      task: "Upgrade {{ inputs.package }} to {{ inputs.version }} and adapt the code to its breaking changes."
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
      feedback: "{{ !install.ok ? ['The install failed:\\n' + tail(install.output.log, 60)] : !checks.ok ? ['The checks failed:\\n' + tail(checks.output.log, 60)] : review.output.issues }}"

edges:
  - upgrade -> install
  - { from: install, to: checks, when: "install.ok" }
  - { from: install, to: collect, when: else }
  - { from: checks, to: review, when: "checks.ok" }
  - { from: checks, to: collect, when: else }
  - { from: review, to: end.success, when: "review.output.verdict == 'pass'" }
  - { from: review, to: collect, when: else }
  - from: collect
    to: upgrade
    loop: { max: "{{ inputs.maxFix }}", onExhausted: end.failure, onStall: end.failure }
`;

const DEPENDENCY_UPGRADE_PROMPT = `# Upgrade {{ with.package }} to {{ with.version }}

Change the dependency in the project's manifest (when the version is
"latest", use the newest stable release, not a beta or release candidate).
Read its changelog or release notes between the current and the target
version, and adapt every use of it in the code to the breaking changes. Do
not upgrade anything else.

${FEEDBACK}

Reply with the old and new version and what you adapted.
`;

export const BUNDLED_CODING: Readonly<Record<string, string>> = {
  'pipelines/bug-hunt-round.loom.yaml': BUG_HUNT_ROUND,
  'pipelines/make-it-pass.loom.yaml': MAKE_IT_PASS,
  'pipelines/safe-refactor.loom.yaml': SAFE_REFACTOR,
  'pipelines/test-gap.loom.yaml': TEST_GAP,
  'pipelines/plan-and-build.loom.yaml': PLAN_AND_BUILD,
  'pipelines/dependency-upgrade.loom.yaml': DEPENDENCY_UPGRADE,
  'prompts/bug-discover.md': BUG_DISCOVER,
  'prompts/bug-reproduce.md': BUG_REPRODUCE,
  'prompts/bug-fix.md': BUG_FIX,
  'prompts/make-it-pass.md': MAKE_IT_PASS_PROMPT,
  'prompts/test-gap-find.md': TEST_GAP_FIND,
  'prompts/plan-steps.md': PLAN_STEPS,
  'prompts/dependency-upgrade.md': DEPENDENCY_UPGRADE_PROMPT,
};
