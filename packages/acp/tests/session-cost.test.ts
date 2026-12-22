import { EventBus } from '@wrongstack/contracts/kernel/events';
import type { Agent } from '@wrongstack/core/agent';
import { describe, expect, it } from 'vitest';
import { makeACPServerAgentTurn } from '../src/agent/server-agent-turn.js';

type Update = { sessionUpdate: string; cost?: { amount: number; currency: string } };

/** One response per price; `undefined` is a model without a known price. */
function setup() {
  const events = new EventBus();
  let prices: Array<number | undefined> = [];
  const account = (total: number | undefined) =>
    events.emit('token.accounted', {
      usage: { input: 0, output: 0 },
      deltaUsage: { input: 10, output: 5 },
      ...(total === undefined ? {} : { deltaCost: { input: total, output: 0, total } }),
      cost: { input: 0, output: 0, total: 0 },
    });
  /** Subagents count on their own bus; the fleet repeats it here under this name. */
  const accountSubagent = (total: number | undefined) =>
    events.emit('subagent.token_accounted', {
      subagentId: 'worker-1',
      usage: { input: 0, output: 0 },
      deltaUsage: { input: 10, output: 5 },
      ...(total === undefined ? {} : { deltaCost: { input: total, output: 0, total } }),
      cost: { input: 0, output: 0, total: 0 },
    });
  const agent = {
    ctx: { provider: { capabilities: { maxContext: 1_000 } } },
    events,
    run: async () => {
      for (const price of prices) {
        events.emit('provider.response', { usage: { input: 10, output: 5 } } as never);
        // Priced after the response event, as the real token counter does.
        account(price);
      }
      return { finalText: 'ok' };
    },
  };
  const turn = makeACPServerAgentTurn({ agentFor: async () => agent as never as Agent });
  const prompt = async (...next: Array<number | undefined>) => {
    prices = next;
    const updates: Update[] = [];
    await turn(
      {
        sessionId: 's1',
        prompt: [{ type: 'text', text: 'hi' }],
        signal: new AbortController().signal,
      },
      (u) => updates.push(u as Update),
    );
    return updates.filter((u) => u.sessionUpdate === 'usage_update').map((u) => u.cost);
  };
  return { accountSubagent, prompt, turn };
}

const usd = (amount: number) => ({ amount, currency: 'USD' });

describe('ACP session cost', () => {
  it('sends the running session total, subagents between turns included', async () => {
    const { accountSubagent, prompt } = setup();
    expect(await prompt(0.1, 0.2)).toEqual([undefined, usd(0.1), usd(0.3)]);
    accountSubagent(0.5);
    expect(await prompt(0.2)).toEqual([usd(0.8), usd(1)]);
  });

  it('leaves the cost out for good once a call has no known price', async () => {
    const { prompt } = setup();
    expect(await prompt(0.1, undefined)).toEqual([undefined, usd(0.1)]);
    expect(await prompt(0.1)).toEqual([undefined]);
  });

  it('leaves the cost out once a subagent call has no known price', async () => {
    const { accountSubagent, prompt } = setup();
    await prompt(0.1);
    accountSubagent(undefined);
    expect(await prompt(0.1)).toEqual([undefined]);
  });

  it('leaves the cost out for a restored session, whose earlier turns are uncounted', async () => {
    const { prompt, turn } = setup();
    turn.seed('s1', [
      { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'x' } },
    ]);
    expect(await prompt(0.1)).toEqual([undefined]);
  });

  it('stops counting when the session is disposed', async () => {
    const { prompt, turn } = setup();
    await prompt(0.4);
    turn.dispose('s1');
    expect(await prompt(0.1)).toEqual([undefined, usd(0.1)]);
  });
});
