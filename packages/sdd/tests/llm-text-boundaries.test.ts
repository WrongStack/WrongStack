import { describe, expect, it } from 'vitest';
import { makeLlmConflictResolver } from '../src/conflict-resolver.js';
import { extractJSONArrayFromText, extractJSONFromText } from '../src/spec-builder-parsing.js';

describe('JSON whose text holds a code fence', () => {
  const content = 'Use:\n```ts\ncall({ a: 1 });\n```\ndone';

  it('is read whole from a ```json block', () => {
    const spec = { title: 'T', sections: [{ title: 'API', content }] };
    const reply = `Here:\n\`\`\`json\n${JSON.stringify(spec, null, 2)}\n\`\`\`\nBye {now}`;
    expect(JSON.parse(extractJSONFromText(reply) ?? '')).toEqual(spec);
  });

  it('is read whole from a block without a language and from a bare reply', () => {
    const spec = { title: 'T', overview: content };
    const json = JSON.stringify(spec);
    expect(JSON.parse(extractJSONFromText(`\`\`\`\n${json}\n\`\`\``) ?? '')).toEqual(spec);
    expect(JSON.parse(extractJSONFromText(json) ?? '')).toEqual(spec);
  });

  it('is read whole as a task list', () => {
    const tasks = [{ title: 'a', description: 'run ```x``` now' }];
    const reply = `\`\`\`json\n${JSON.stringify(tasks)}\n\`\`\``;
    expect(JSON.parse(extractJSONArrayFromText(reply) ?? '')).toEqual(tasks);
  });

  it('still returns a broken block, so the caller can say what is wrong with it', () => {
    expect(extractJSONFromText('```json\n{"title": }\n```')).toBe('{"title": }');
  });
});

describe('the final newline of a file the model resolved', () => {
  const resolve = async (tail: string, reply: string) => {
    let written = '';
    const ok = await makeLlmConflictResolver({
      run: async () => reply,
      io: {
        read: async () => `a\n<<<<<<< HEAD\nb\n=======\nc\n>>>>>>> x\nd${tail}`,
        write: async (_path, text) => {
          written = text;
        },
      },
    })({ task: {} as never, conflictFiles: ['f.ts'], cwd: '/x' });
    expect(ok).toBe(true);
    return written;
  };

  it.each([
    ['bare reply', 'a\nb\nc\nd\n'],
    ['fenced reply', '```ts\na\nb\nc\nd\n```'],
  ])('is kept (%s)', async (_name, reply) => {
    expect(await resolve('\n', reply)).toBe('a\nb\nc\nd\n');
  });

  it('is not added to a file that had none', async () => {
    expect(await resolve('', 'a\nb\nc\nd\n')).toBe('a\nb\nc\nd');
  });
});
