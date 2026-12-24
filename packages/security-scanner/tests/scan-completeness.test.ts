import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Request } from '@wrongstack/contracts/types';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SecurityScannerOrchestrator } from '../src/orchestrator.js';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'sec-complete-'));
  await writeFile(join(root, 'package.json'), '{"name":"x","version":"1.0.0"}');
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const finding = (line: number, title = 'eval') =>
  JSON.stringify({ file: 'a.js', line, severity: 'critical', category: 'injection', title });

/** Runs a scan; `answer` is the model's reply to a request that carries files. */
async function scan(answer: (prompt: string) => string, depth?: 'quick' | 'standard' | 'deep') {
  const sent: string[] = [];
  const provider = {
    id: 'fake',
    complete: async (request: Request) => {
      const prompt = String(request.messages[0]?.content);
      const files = prompt.includes('## Files to Analyze:');
      if (files) sent.push(prompt);
      const text = files ? answer(prompt) : 'All good.';
      return { content: [{ type: 'text', text }], stopReason: 'end_turn', usage: {} };
    },
  };
  const result = await new SecurityScannerOrchestrator().run(
    { provider, model: 'm' } as never,
    { projectRoot: root, skipGitignore: true, scanOptions: { depth } } as never,
  );
  return { ...result, sent };
}

describe('a scan does not call code clean that it did not analyse', () => {
  it('sends the code after the first 2000 characters, with its line numbers', async () => {
    await writeFile(join(root, 'a.js'), `${'// pad\n'.repeat(400)}eval(late_hole)\n`);
    const { sent, scanResult } = await scan((p) =>
      p.includes('late_hole') ? `[${finding(401)}]` : '[]',
    );
    expect(sent.join('\n')).toContain('401| eval(late_hole)');
    expect(scanResult.findings).toMatchObject([{ file: 'a.js', line: 401 }]);
    expect(scanResult.errors).toEqual([]);
  });

  it('splits a large file over requests and reads all of it in a deep scan', async () => {
    await writeFile(join(root, 'a.js'), `${`${'x'.repeat(79)}\n`.repeat(1500)}eval(late_hole)\n`);
    const { sent, scanResult } = await scan(() => '[]', 'deep');
    expect(sent.length).toBeGreaterThan(1);
    expect(sent.join('\n')).toContain('1501| eval(late_hole)');
    expect(scanResult.errors).toEqual([]);
    expect(scanResult.scannedFiles).toBe(2);
  });

  it('says which part of a file was left out, in the result and in the report', async () => {
    await writeFile(join(root, 'a.js'), `${'// pad\n'.repeat(400)}eval(late_hole)\n`);
    const { sent, scanResult, synthesizedReport } = await scan(() => '[]', 'quick');
    expect(sent.join('\n')).not.toContain('late_hole');
    expect(scanResult.errors).toEqual([expect.stringMatching(/a\.js.*first 2000 characters/)]);
    expect(synthesizedReport).toMatch(/not fully analysed[\s\S]*a\.js/i);
  });

  it('keeps the findings of an answer that was cut off, and reports the cut', async () => {
    await writeFile(join(root, 'a.js'), 'eval(x)\n');
    const { scanResult } = await scan(() => `[${finding(1)},{"file":"a.js","li`);
    expect(scanResult.findings).toMatchObject([{ file: 'a.js', line: 1, severity: 'critical' }]);
    expect(scanResult.errors).toEqual([expect.stringMatching(/cut off.*|a\.js/)]);
  });

  it('reports an answer without a result list', async () => {
    await writeFile(join(root, 'a.js'), 'eval(x)\n');
    const { scanResult, synthesizedReport } = await scan(() => 'I cannot help with that.');
    expect(scanResult.errors).toEqual([expect.stringContaining('a.js')]);
    expect(synthesizedReport).toContain('a.js');
  });

  it('shows a failed request in the report', async () => {
    await writeFile(join(root, 'a.js'), 'eval(x)\n');
    const { synthesizedReport } = await scan(() => {
      throw new Error('quota used up');
    });
    expect(synthesizedReport).toContain('quota used up');
  });

  it('masks the secrets it reads before they go to the model', async () => {
    const key = `sk-ant-api03-${'aB3dE5fG7h'.repeat(9)}`;
    await writeFile(
      join(root, '.env'),
      `ANTHROPIC_API_KEY=${key}\nDB_PASSWORD=hunter2\nPORT=3000\nEMPTY_TOKEN=\n`,
    );
    const { sent } = await scan(() => '[]');
    expect(sent.join('\n')).toContain('ANTHROPIC_API_KEY');
    expect(sent.join('\n')).not.toContain(key);
    expect(sent.join('\n')).not.toContain('hunter2');
    expect(sent.join('\n')).toContain('3| PORT=3000\n4| EMPTY_TOKEN=\n');
  });
});
