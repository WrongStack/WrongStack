import { readFileSync } from 'node:fs';
import { measureFunctions } from './lib/function-complexity.js';

// Deliberately bounded: these are the two orchestration paths under review.
const targets = [
  'packages/core/src/core/agent-loop.ts',
  'packages/core/src/core/turn-completion.ts',
  'packages/cli/src/cli-main.ts',
  'packages/cli/src/wiring/cli-execute-builder.ts',
];
const rows = targets.flatMap((file) => {
  const text = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  const measurements = measureFunctions(file, text);
  if (!measurements.length) throw new Error('No functions measured in ' + file);
  return measurements;
});
rows.sort((a, b) => b.complexity - a.complexity || b.lines - a.lines);
console.log(JSON.stringify(rows, null, 2));
