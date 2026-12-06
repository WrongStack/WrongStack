// Stand-in for `wstack --output-format stream-json` used by child-runner tests.
// Behaviour is chosen by FAKE_WSTACK_MODE; the argv and stdin it saw are echoed
// back in the result so tests can assert on them.
import { readFileSync } from 'node:fs';

const mode = process.env.FAKE_WSTACK_MODE ?? 'ok';
const stdin = readFileSync(0, 'utf8');
const argv = process.argv.slice(2);
const emit = (obj) => process.stdout.write(`${JSON.stringify(obj)}\n`);

emit({
  type: 'init',
  sessionId: '2026-12-05/sess_FAKE',
  provider: 'fake',
  model: 'fake-1',
  tools: [],
});
if (mode === 'crash') {
  process.stderr.write('boom: provider exploded\n');
  process.exit(3);
}
if (mode === 'hang') {
  setInterval(() => {}, 1000);
} else {
  const schemaIndex = argv.indexOf('--json-schema');
  emit({ type: 'assistant', content: [{ type: 'text', text: 'working' }] });
  emit({
    type: 'result',
    status: mode === 'fail' ? 'error' : 'done',
    sessionId: '2026-12-05/sess_FAKE',
    finalText: `${JSON.stringify({ argv, stdin })}\n\n<nextsteps-complete/>`,
    error: mode === 'fail' ? { message: 'model refused' } : null,
    usage: { input: 10, output: 5, iterations: 1, cost: 0.002, elapsedMs: 12 },
    ...(schemaIndex >= 0
      ? {
          structuredOutput: process.env.FAKE_WSTACK_STRUCTURED
            ? JSON.parse(process.env.FAKE_WSTACK_STRUCTURED)
            : { verdict: 'pass' },
          schemaErrors: null,
        }
      : {}),
  });
}
