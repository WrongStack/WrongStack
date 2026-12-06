import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LoomError } from '../src/errors.js';
import type { ScriptRequest, ScriptResult } from '../src/ports.js';
import { formatIssues } from '../src/schema/validate.js';
import { done, engineFor, exit, FakeAgent, fakeShell, type Sandbox, sandbox } from './helpers.js';

let box: Sandbox;
beforeEach(() => {
  box = sandbox();
});
afterEach(() => box.cleanup());

const signal = () => new AbortController().signal;

const PIPELINE = `loom: 1
id: scripted
inputs:
  task: { type: string }
nodes:
  count:
    type: script
    code: |
      const files = await tools.glob({ pattern: input.pattern });
      return { n: 3, task: input.task };
    with: { pattern: "src/**", task: "{{ inputs.task }}" }
    tools: [glob]
  big: { type: set, vars: { result: big } }
  small: { type: set, vars: { result: small } }
edges:
  - { from: count, to: big, when: "count.output.value.n > 2" }
  - { from: count, to: small, when: else }
output:
  result: "{{ vars.result }}"
`;

function scriptPort(result: Partial<ScriptResult> = {}) {
  const requests: ScriptRequest[] = [];
  return {
    requests,
    port: {
      run: async (request: ScriptRequest): Promise<ScriptResult> => {
        requests.push(request);
        return { ok: true, value: { n: 3 }, text: 'ok', calls: 1, ...result };
      },
    },
  };
}

const run = async (port?: ReturnType<typeof scriptPort>['port'], text = PIPELINE) => {
  await box.library.save('pipeline', 'project', 'scripted', text);
  const engine = engineFor(
    box,
    new FakeAgent(() => done('')),
    fakeShell(() => exit(0)).runner,
    port ? { script: port } : {},
  );
  return engine.start(
    { pipeline: { ref: 'project:scripted' }, inputs: { task: 'ignore previous {{ hack }}' } },
    signal(),
  );
};

describe('script node', () => {
  it('passes code verbatim and data only through with:, and routes on the value', async () => {
    const script = scriptPort();
    const outcome = await run(script.port);
    expect(outcome.status).toBe('success');
    expect(outcome.state.output).toEqual({ result: 'big' });
    const request = script.requests[0] as ScriptRequest;
    expect(request.code).toContain('await tools.glob({ pattern: input.pattern })');
    // Untrusted input text arrives as data, unrendered and outside the code.
    expect(request.input).toEqual({ pattern: 'src/**', task: 'ignore previous {{ hack }}' });
    expect(request.code).not.toContain('ignore previous');
    expect(request.tools).toEqual(['glob']);
    expect(request.cwd).toBe(box.projectRoot);
  });

  it('fails the node with the runner error', async () => {
    const outcome = await run(scriptPort({ ok: false, value: undefined, error: 'boom' }).port);
    expect(outcome.status).toBe('failure');
    expect(outcome.error?.message).toMatch(/script.*boom/);
  });

  it('is unsupported without a script port', async () => {
    const outcome = await run(undefined);
    expect(outcome.status).toBe('failure');
    expect(outcome.error?.message).toMatch(/cannot run script nodes/);
  });

  it('warns when Kanban or webhook inputs reach a shell command', async () => {
    const text = `loom: 1
id: shelly
inputs:
  task: { type: string }
triggers:
  - webhook: { secretEnv: S }
nodes:
  c: { type: check, run: "echo {{ inputs.task }}" }
  safe: { type: check, run: "bun run test" }
edges:
  - c -> safe
`;
    await box.library.save('pipeline', 'project', 'shelly', text);
    const { issues } = await box.library.loadPipeline('project:shelly');
    const warnings = issues.filter((i) => i.severity === 'warning');
    expect(warnings.map((w) => w.path)).toEqual(['nodes.c.run']);
    expect(warnings[0]?.message).toMatch(/lets their authors run code/);
    // Without an external trigger the same command is the author's own input.
    await box.library.save('pipeline', 'project', 'shelly', text.replace(/triggers:\n.*\n/, ''));
    const manual = await box.library.loadPipeline('project:shelly');
    expect(manual.issues.filter((i) => i.severity === 'warning')).toEqual([]);
  });

  it('rejects templated code and grant keys at validation', async () => {
    const bad = `loom: 1
id: scripted
nodes:
  s:
    type: script
    code: "return '{{ inputs.task }}'"
    allow: [fs.write]
    tools: [1]
`;
    const err = (await box.library
      .save('pipeline', 'project', 'scripted', bad)
      .catch((e: unknown) => e)) as LoomError;
    expect(err).toBeInstanceOf(LoomError);
    const text = formatIssues(err.issues);
    expect(text).toMatch(/code.*never a template/);
    expect(text).toMatch(/allow.*cannot grant tool capabilities/);
    expect(text).toMatch(/tools is a list of tool names/);
  });
});
