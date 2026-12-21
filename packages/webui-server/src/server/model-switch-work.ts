import type { Context } from '@wrongstack/core/agent';

// A profile default is shared, but building providers and activating them are
// per conversation. Order only writes, not the work leading up to them. A slow
// build may still go live in its tab, but must not undo a later successful pick.
interface DefaultWrites {
  issued: number;
  committed: number;
  tail: Promise<void>;
}
const writes = new WeakMap<object, DefaultWrites>();

export function reserveModelDefault(owner: object) {
  let state = writes.get(owner);
  if (!state) {
    state = { issued: 0, committed: 0, tail: Promise.resolve() };
    writes.set(owner, state);
  }
  const lane = state;
  const ticket = ++lane.issued;
  return (persist: () => Promise<void>) => {
    const result = lane.tail.then(async () => {
      if (ticket < lane.committed) return;
      await persist();
      lane.committed = ticket;
    });
    lane.tail = result.catch(() => undefined);
    return result;
  };
}

/** A snapshot enriches a confirmed switch. It cannot fail it or hold up a request. */
export async function publishSwitchSnapshot<T>(
  ctx: Context,
  build: () => Promise<T>,
  publish: (payload: T) => void,
  warn: (error: unknown) => void,
): Promise<void> {
  const { provider, model } = ctx;
  const sessionId = ctx.session?.id;
  try {
    const payload = await build();
    if (ctx.provider === provider && ctx.model === model && ctx.session?.id === sessionId) {
      publish(payload);
    }
  } catch (error) {
    warn(error);
  }
}
