import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Context } from '@wrongstack/core/agent';
import type { SkillRegistryAdapter } from '@wrongstack/core/skills';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ChimeraFinding } from '../src/review-finding-types.js';
import { verifyFindingsAgainstDisk } from '../src/review-finding-verification.js';
import { buildSkillSearchCommand } from '../src/skills-plugin-registry.js';
import { parseTribunalCandidates } from '../src/tribunal/claims.js';

/** A lone half of a surrogate pair: ill-formed UTF-16 that strict JSON parsers reject. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

let dir: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'builtin-surrogate-'));
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

function finding(overrides: Partial<ChimeraFinding>): ChimeraFinding {
  return {
    id: 'f-1',
    fingerprint: 'fp',
    severity: 'high',
    title: 'Null dereference in getUser()',
    description: 'user may be undefined when the session is expired',
    createdAt: new Date().toISOString(),
    status: 'active',
    source: 'chimera',
    originReport: {
      reportId: 'r-1',
      sessionId: 's-1',
      agentId: 'chimera-review',
      reviewerModel: 'test-model',
    },
    ...overrides,
  };
}

describe('review finding evidence trimming', () => {
  it('never cuts the 200-char evidence line through an emoji', async () => {
    // trimEvidence used `slice(0, 197)` + "...": the emoji's high half sits at index 196. The line
    // carries `getUser` so the finding's title anchor is found on it.
    await fs.writeFile(path.join(dir, 'a.ts'), `${'a'.repeat(196)}😀${'b'.repeat(80)} getUser\n`);
    const [verified] = await verifyFindingsAgainstDisk(
      [finding({ location: { file: 'a.ts', line: 1 } })],
      { cwd: dir },
    );
    expect(verified?.verification?.status).toBe('verified');
    const evidence = verified?.verification?.evidence ?? '';
    expect(evidence.length).toBeGreaterThan(0);
    expect(evidence).not.toMatch(LONE_SURROGATE);
    expect(evidence.endsWith('...')).toBe(true);
  });
});

describe('tribunal candidate field caps', () => {
  it('never cuts a 200-char title through an emoji', () => {
    const scenario = 'divide(1, 0) returns Infinity instead of throwing the documented zero error';
    const text = JSON.stringify({
      candidates: [
        {
          title: `${'t'.repeat(199)}😀 and more title`,
          file: 'src/a.ts',
          failure_scenario: scenario,
        },
      ],
    });
    const { candidates } = parseTribunalCandidates(text);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.title).not.toMatch(LONE_SURROGATE);
    expect(candidates[0]?.title).toBe('t'.repeat(199));
  });

  it('never cuts a 4000-char failure scenario through an emoji', () => {
    const text = JSON.stringify({
      candidates: [
        {
          title: 'a real defect',
          file: 'src/a.ts',
          failure_scenario: `${'s'.repeat(3999)}😀 and the rest of the scenario`,
        },
      ],
    });
    const { candidates } = parseTribunalCandidates(text);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.failureScenario).not.toMatch(LONE_SURROGATE);
  });
});

describe('skill search result description', () => {
  it('never cuts a 90-char description through an emoji', async () => {
    const adapter: SkillRegistryAdapter = {
      id: 'stub-reg',
      displayName: 'Stub registry',
      async search() {
        return {
          adapterId: 'stub-reg',
          hasMore: false,
          results: [
            {
              name: 'demo',
              installRef: 'stub/demo',
              description: `${'d'.repeat(88)}😀 and the rest of the description`,
            },
          ],
        } as never;
      },
      resolveInstallRef(id: string) {
        return id;
      },
    };
    const cmd = buildSkillSearchCommand(undefined, [adapter]);
    const res = await cmd.run('demo', { projectRoot: dir } as unknown as Context);
    const message = res?.message ?? '';
    expect(message).toContain('d'.repeat(88));
    expect(message).not.toMatch(LONE_SURROGATE);
  });
});
