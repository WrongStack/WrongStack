import { describe, expect, it } from 'vitest';
import { lintJsonSchema, validateJsonSchema } from '../src/schema/json-schema.js';
import { normalizePipeline, normalizeProfile, parseDocument } from '../src/schema/parse.js';
import { formatIssues, hasErrors, validatePipeline } from '../src/schema/validate.js';

const REVIEW_LOOP = `
loom: 1
id: implement-review
inputs:
  task: { type: object, required: true }
  maxFix: { type: integer, default: 3 }
vars:
  notes: []
nodes:
  implement:
    type: agent
    profile: bundled:implementer
    prompt: "Do {{ inputs.task.title }}. Feedback: {{ vars.notes }}"
  checks:
    type: check
    run: bun run test
  review:
    type: agent
    profile: bundled:reviewer
    prompt: review
    output:
      type: object
      required: [verdict]
      properties:
        verdict: { enum: [pass, fix] }
  collect:
    type: set
    vars:
      notes: "{{ append(vars.notes, review.output.issues) }}"
edges:
  - implement -> checks -> review
  - from: review
    to: end.success
    when: "checks.ok && review.output.verdict == 'pass'"
  - { from: review, to: collect, when: else }
  - from: collect
    to: implement
    loop: { max: "{{ inputs.maxFix }}", onExhausted: end.failure }
`;

function load(text: string) {
  const { pipeline, issues } = normalizePipeline(parseDocument(text, 'test'));
  if (!pipeline) throw new Error(formatIssues(issues));
  return { pipeline, issues: [...issues, ...validatePipeline(pipeline)] };
}

describe('pipeline parsing and validation', () => {
  it('accepts the implement-review loop', () => {
    const { pipeline, issues } = load(REVIEW_LOOP);
    expect(formatIssues(issues)).toBe('');
    expect(pipeline.entry).toBe('implement');
    expect(pipeline.edges).toHaveLength(5);
    expect(pipeline.triggers).toEqual([{ kind: 'manual', config: {} }]);
    expect(pipeline.resume.orphan).toBe('wait');
  });

  it('accepts JSON documents', () => {
    const doc = parseDocument(
      '{"loom":1,"id":"j","nodes":{"a":{"type":"check","run":"x"}}}',
      'json',
    );
    const { pipeline, issues } = normalizePipeline(doc);
    expect(issues).toEqual([]);
    expect(pipeline?.id).toBe('j');
  });

  it('rejects a cycle without a loop bound', () => {
    const text = REVIEW_LOOP.replace(
      'loop: { max: "{{ inputs.maxFix }}", onExhausted: end.failure }',
      'when: "true"',
    );
    const { issues } = load(text);
    expect(formatIssues(issues)).toMatch(/Cycle .*no loop: edge/);
  });

  it('reports unknown names, functions, nodes and types', () => {
    const { issues } = load(`
loom: 1
id: bad
nodes:
  a: { type: check, run: "echo {{ nope.x }} {{ frob(1) }}" }
  b: { type: approval }
  c: { type: agent }
edges:
  - a -> ghost
  - { from: a, to: b, when: "a.ok ==" }
`);
    const text = formatIssues(issues);
    expect(text).toMatch(/Unknown name 'nope'/);
    expect(text).toMatch(/Unknown function 'frob\(\)'/);
    expect(text).toMatch(/Unknown node 'ghost'/);
    expect(text).toMatch(/approval nodes need a message/);
    expect(text).toMatch(/agent nodes need a profile/);
    expect(text).toMatch(/edges\[1\]\.when/);
    expect(text).toMatch(/warn {2}nodes\.c: Unreachable/);
  });

  it('reports shape errors', () => {
    const { pipeline, issues } = normalizePipeline(
      parseDocument(
        `
loom: 2
id: Bad Id
inputs: { x: { type: weird } }
triggers: [{ kanban: {}, cron: {} }, 7]
budget: { maxCostUsd: -1 }
nodes:
  inputs: { type: check, run: x }
  ok: { type: nope }
  e: { type: check, run: x, onError: maybe }
edges:
  - "a ->"
  - { from: 1 }
  - { from: a, to: b, loop: { } }
  - { from: a, to: b, when: "" }
`,
        'shape',
      ),
    );
    expect(pipeline).not.toBeNull();
    const text = formatIssues(issues);
    for (const fragment of [
      'loom:',
      'id:',
      'inputs.x',
      'triggers[0]',
      'triggers[1]',
      'budget.maxCostUsd',
      "'inputs' is reserved",
      'nodes.ok.type',
      'nodes.e.onError',
      'edges[0]',
      'edges[1]',
      'edges[2].loop.max',
      'edges[3].when',
    ]) {
      expect(text).toContain(fragment);
    }
    expect(hasErrors(issues)).toBe(true);
    expect(() => parseDocument('a: [', 'broken')).toThrow(/broken/);
    expect(normalizePipeline([]).pipeline).toBeNull();
  });

  it('warns about edges that can never be taken', () => {
    const { issues } = load(`
loom: 1
id: shadow
nodes:
  a: { type: check, run: x }
edges:
  - a -> end.success
  - { from: a, to: end.failure, when: "a.ok" }
`);
    expect(formatIssues(issues)).toMatch(/Never taken/);
  });

  it('checks input defaults against their type', () => {
    const { issues } = load(`
loom: 1
id: inputs
inputs:
  n: { type: integer, default: 1.5 }
  s: { type: string, default: 3 }
nodes:
  a: { type: check, run: x }
`);
    expect(formatIssues(issues)).toMatch(/inputs\.n\.default/);
    expect(formatIssues(issues)).toMatch(/inputs\.s\.default/);
  });

  it('checks trigger config.inputs templates against the scope each kind renders with', () => {
    const good = load(`
loom: 1
id: triggers-ok
triggers:
  - cron: { schedule: "0 * * * *", inputs: { at: "{{ firedAt }}" } }
  - watch: { paths: ["src/**"], inputs: { at: "{{ changedAt }}" } }
  - webhook: { inputs: { body: "{{ label }} {{ json(payload) }}", kind: "{{ event }}" } }
  - kanban: { inputs: { task: "{{ task.brief }}" } }
  - manual
nodes:
  a: { type: check, run: x }
`);
    expect(formatIssues(good.issues)).toBe('');

    const bad = load(`
loom: 1
id: triggers-bad
triggers:
  - cron: { schedule: "0 * * * *", inputs: { a: "{{ changedAt }}", b: ["{{ toString(firedAt) }}"] } }
  - kanban: { inputs: { t: "{{ inputs.task }}" } }
  - webhook: { inputs: { p: "{{ payload.x ", q: "{{ nope(payload) }}" } }
nodes:
  a: { type: check, run: x }
`);
    const text = formatIssues(bad.issues);
    expect(text).toContain("triggers[0].config.inputs.a: Unknown name 'changedAt'");
    expect(text).toContain("triggers[0].config.inputs.b[0]: Unknown function 'toString()'");
    expect(text).toContain("triggers[1].config.inputs.t: Unknown name 'inputs'");
    expect(text).toContain('triggers[2].config.inputs.p: Unbalanced {{ }}');
    expect(text).toContain("triggers[2].config.inputs.q: Unknown function 'nope()'");
    expect(hasErrors(bad.issues)).toBe(true);
  });
});

describe('profiles', () => {
  it('normalizes a profile', () => {
    const { profile, issues } = normalizeProfile(
      {
        tier: 'strong',
        tools: ['read', ' grep '],
        skills: ['x'],
        budget: { maxIterations: 4 },
        allowSubagents: true,
      },
      'reviewer',
    );
    expect(issues).toEqual([]);
    expect(profile).toEqual({
      id: 'reviewer',
      tier: 'strong',
      tools: ['read', 'grep'],
      skills: ['x'],
      allowSubagents: true,
      budget: { maxIterations: 4 },
    });
  });
  it('reports profile errors', () => {
    const { issues } = normalizeProfile(
      { id: 'X Y', model: 3, tools: 'read', budget: { maxCostUsd: 0 } },
      'p',
    );
    expect(issues.map((i) => i.path)).toEqual(['id', 'model', 'tools', 'budget.maxCostUsd']);
    expect(normalizeProfile('nope', 'p').profile).toBeNull();
  });
});

describe('JSON schema subset', () => {
  const schema = {
    type: 'object',
    required: ['verdict', 'issues'],
    additionalProperties: false,
    properties: {
      verdict: { enum: ['pass', 'fix'] },
      issues: { type: 'array', items: { type: 'string', minLength: 1 }, maxItems: 2 },
      score: { type: 'number', minimum: 0, maximum: 1 },
      code: { type: 'string', pattern: '^[A-Z]+$' },
      kind: { anyOf: [{ const: 'a' }, { type: 'integer' }] },
    },
  };
  it('accepts a valid value', () => {
    expect(
      validateJsonSchema(
        { verdict: 'pass', issues: ['x'], score: 0.5, code: 'AB', kind: 3 },
        schema,
      ),
    ).toEqual([]);
  });
  it('reports every violation with a path', () => {
    const errors = validateJsonSchema(
      { verdict: 'maybe', issues: ['', 'b', 'c'], score: 2, code: 'ab', kind: 'z', extra: 1 },
      schema,
    );
    expect(errors).toEqual([
      '$.verdict: must be one of ["pass","fix"]',
      '$.issues: more than 2 items',
      '$.issues[0]: shorter than 1',
      '$.score: above maximum 1',
      '$.code: does not match /^[A-Z]+$/',
      '$.kind: matches none of anyOf',
      '$.extra: not allowed',
    ]);
    expect(validateJsonSchema({}, schema)).toEqual(['$.verdict: required', '$.issues: required']);
    expect(validateJsonSchema(3, { type: ['string', 'null'] })).toEqual([
      '$: expected string | null, got integer',
    ]);
    expect(validateJsonSchema(3.5, { type: 'number' })).toEqual([]);
  });
  it('lints malformed schemas', () => {
    expect(
      lintJsonSchema({
        type: 'strng',
        required: 'x',
        enum: 1,
        pattern: '(',
        properties: { a: 3 },
        items: {},
      }),
    ).toEqual([
      '$.type: unknown type "strng"',
      '$.required: must be a list',
      '$.enum: must be a list',
      '$.pattern: invalid regular expression',
      '$.properties.a: schema must be an object',
    ]);
  });
  it('rejects a pattern the validator would silently skip instead of enforcing', () => {
    // validateJsonSchema only compiles patterns up to MAX_PATTERN_LENGTH; a
    // longer one was accepted by lint and then never enforced at run time.
    const longPattern = `^${'a'.repeat(300)}$`;
    expect(lintJsonSchema({ type: 'string', pattern: longPattern })).toEqual([
      '$.pattern: longer than 256 characters, so it would never be enforced',
    ]);
    // At the boundary the pattern is still linted (and enforced) normally.
    expect(lintJsonSchema({ type: 'string', pattern: `^${'a'.repeat(254)}$` })).toEqual([]);
    expect(
      validateJsonSchema('b', { type: 'string', pattern: `^${'a'.repeat(254)}$` }),
    ).toHaveLength(1);
  });
});
