import { describe, expect, it } from 'vitest';
import { ServerRequestResponder } from '../src/elicitation.js';

describe('ServerRequestResponder presentUrl abort and dispose regressions', () => {
  it('settles presentUrl with cancel promptly on mid-flight abort', async () => {
    const urls = [
      { mode: 'url' as const, message: 'open', url: 'https://example.com', elicitationId: '1' },
    ];
    const ac = new AbortController();
    const responder = new ServerRequestResponder(() => new Promise(() => {}));
    const p = responder.presentUrl(urls, ac.signal);
    queueMicrotask(() => ac.abort());

    const result = await Promise.race([
      p,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('hung')), 200)),
    ]);
    expect(result).toEqual([{ elicitation: urls[0], action: 'cancel' }]);
  });

  it('settles presentUrl with cancel promptly on dispose()', async () => {
    const urls = [
      { mode: 'url' as const, message: 'open', url: 'https://example.com', elicitationId: '2' },
    ];
    const ac = new AbortController();
    const responder = new ServerRequestResponder(() => new Promise(() => {}));
    const p = responder.presentUrl(urls, ac.signal);
    queueMicrotask(() => responder.dispose());

    const result = await Promise.race([
      p,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('hung')), 200)),
    ]);
    expect(result).toEqual([{ elicitation: urls[0], action: 'cancel' }]);
  });
});
