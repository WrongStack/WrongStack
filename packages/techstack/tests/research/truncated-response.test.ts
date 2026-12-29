import type { Provider } from '@wrongstack/contracts/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createProviderLlm, parseResearchJson } from '../../src/research/llm.js';
import { createResearcher } from '../../src/research/researcher.js';
import type { ResearchLlm, ResearchLlmRequest, TriageCandidate } from '../../src/research/types.js';
import type { DependencyObservation } from '../../src/types.js';

function candidate(name: string, extra: Partial<DependencyObservation> = {}): TriageCandidate {
  return {
    cluster: 'breaking_change',
    priority: 1,
    dependency: {
      id: name,
      workspaceId: 'w',
      ecosystem: 'npm',
      name,
      direct: true,
      scope: 'runtime',
      requested: '^4.0.0',
      locked: '4.0.0',
      latestStable: '5.0.0',
      status: 'update_available_breaking',
      sourceType: 'registry',
      evidence: [],
      ...extra,
    },
  };
}

const finding = (index: number) => ({
  candidateId: `c${index}`,
  package: `p${index}`,
  severity: 'medium',
  action: 'upgrade_major',
  confidence: 0.7,
  rationale: 'Ships "ES modules" only, so {require} has to go.',
  breakingRisk: 'ESM \\ only',
  sources: ['https://a.test/1', 'https://a.test/2'],
});
const answer = JSON.stringify({ findings: [finding(1), finding(2), finding(3)] });

async function research(candidates: TriageCandidate[], llm: ResearchLlm) {
  const onIncomplete = vi.fn();
  const search = vi.fn(async () => []);
  const findings = await createResearcher({ llm, search }).research(candidates, { onIncomplete });
  return { findings, onIncomplete, search };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('a research answer that stops early', () => {
  it('keeps every finished finding wherever the answer was cut', () => {
    const ends = [1, 2].map((index) => {
      const next = answer.indexOf(`{"candidateId":"c${index + 1}"`);
      return answer.lastIndexOf('}', next) + 1;
    });
    for (let cut = ends[0]!; cut < answer.length; cut++) {
      const parsed = parseResearchJson(answer.slice(0, cut)) as { findings?: unknown[] } | null;
      const finished = ends.filter((end) => end <= cut).length;
      expect(parsed?.findings?.slice(0, finished), answer.slice(cut - 20, cut)).toEqual(
        [finding(1), finding(2)].slice(0, finished),
      );
    }
  });

  it('keeps finished members of a flat object', () => {
    expect(parseResearchJson('{"a": 1, "b": tr')).toEqual({ a: 1 });
    expect(parseResearchJson('Sure: {>=1} {"a": [1, 2], "b"')).toEqual({ a: [1, 2] });
  });

  it('finds the answer behind an unclosed brace of the prose', () => {
    expect(parseResearchJson(`Write {foo first.\n${answer}`)).toEqual(JSON.parse(answer));
  });

  // Rescanning from every brace took about a minute on this input.
  it('gives up quickly on a long run of braces', () => {
    expect(parseResearchJson(`${'{'.repeat(200_000)}x`)).toBeNull();
  });

  it.each([
    ['unreadable', 'I am sorry.', 0],
    ['without findings', '{"note":"nothing"}', 0],
    ['cut', answer.slice(0, answer.indexOf('{"candidateId":"c3"')), 2],
  ])('reports an answer that is %s as incomplete', async (_name, text, kept) => {
    const result = await research(
      ['p1', 'p2', 'p3'].map((name) => candidate(name)),
      async () => text,
    );
    expect(result.findings).toHaveLength(kept);
    expect(result.onIncomplete).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['full', answer],
    ['empty', '{"findings":[]}'],
    ['fenced', `Here you go:\n\`\`\`json\n${answer}\n\`\`\``],
  ])('does not report a %s answer as incomplete', async (_name, text) => {
    const result = await research([candidate('p1')], async () => text);
    expect(result.onIncomplete).not.toHaveBeenCalled();
  });
});

describe('the room a research answer gets', () => {
  it('sends no token cap and allows more time for more packages', async () => {
    const requests: ResearchLlmRequest[] = [];
    const llm: ResearchLlm = async (request) => {
      requests.push(request);
      return answer;
    };
    await research([candidate('p1')], llm);
    await research(
      Array.from({ length: 40 }, (_, index) => candidate(`p${index + 1}`)),
      llm,
    );
    expect(requests.map((request) => request.maxTokens)).toEqual([undefined, undefined]);
    expect(requests[0]!.timeoutMs).toBeGreaterThanOrEqual(45_000);
    expect(requests[1]!.timeoutMs).toBeGreaterThan(requests[0]!.timeoutMs! * 3);
  });

  it('applies the time of the request unless the caller fixed one', async () => {
    vi.useFakeTimers();
    const complete = vi.fn(
      (_request: unknown, options: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener('abort', () => reject(options.signal.reason));
        }),
    );
    const provider = { capabilities: {}, complete } as unknown as Provider;
    const request = { system: '', prompt: '', schema: {}, schemaName: 'x', timeoutMs: 90_000 };
    for (const [options, expected] of [
      [{}, 90_000],
      [{ timeoutMs: 10 }, 10],
    ] as const) {
      const outcome = vi.fn();
      const llm = createProviderLlm(() => ({ provider, model: 'm' }), options)!;
      const call = llm(request).catch(outcome);
      await vi.advanceTimersByTimeAsync(expected - 1);
      expect(outcome).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await call;
      expect(outcome).toHaveBeenCalledOnce();
    }
    expect(complete.mock.calls[0]![0]).not.toHaveProperty('maxTokens');
  });
});

it('searches for the installed version when there is no lock', async () => {
  const { search } = await research(
    [candidate('p1', { locked: undefined, installed: '4.17.20' })],
    async () => answer,
  );
  expect(search).toHaveBeenCalledWith(
    'p1 4.17.20 to 5.0.0 migration guide breaking changes',
    expect.anything(),
  );
});
