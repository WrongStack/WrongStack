import { describe, expect, it } from 'vitest';
import { parseLoomChatCommand } from '../src/loom/loom-chat-command';

describe('parseLoomChatCommand', () => {
  it.each(['/loom', '/loom runs', '/loom runner', 'Please run Loom', 'Try /loom run'])(
    'leaves ordinary prompts and other commands alone: %s',
    (text) => expect(parseLoomChatCommand(text)).toBeNull(),
  );

  it('prepares an empty picker or a pipeline with verbatim argument text', () => {
    expect(parseLoomChatCommand(' /LOOM run ')).toEqual({});
    expect(parseLoomChatCommand('/loom run bundled:review')).toEqual({ ref: 'bundled:review' });
    expect(parseLoomChatCommand('/loom run review {\n  "task": "Review the diff"\n}')).toEqual({
      ref: 'review',
      inputsText: '{\n  "task": "Review the diff"\n}',
    });
  });

  it('handles invalid refs as local errors, not chat prompts or launches', () => {
    expect(parseLoomChatCommand('/loom run --allow fs.write')).toEqual({
      error: expect.any(String),
    });
    expect(parseLoomChatCommand('/loom run ../review.yaml')).toEqual({ error: expect.any(String) });
  });
});
