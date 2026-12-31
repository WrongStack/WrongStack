import { describe, expect, it } from 'vitest';
import { stripCodeFences } from '../src/safe-json.js';

const body = '{"ok":true}';

describe('Markdown fence delimiter length', () => {
  it.each([3, 4, 5])('unwraps a whole payload fenced with %i backticks', (length) => {
    const fence = '`'.repeat(length);
    expect(stripCodeFences(`${fence}json\n${body}\n${fence}`)).toBe(body);
  });

  it.each([3, 4, 5])('unwraps an embedded payload fenced with %i backticks', (length) => {
    const fence = '`'.repeat(length);
    expect(stripCodeFences(`Result:\n${fence}json\n${body}\n${fence}\nDone.`)).toBe(body);
  });

  it('allows whitespace before the language label on a multiline fence', () => {
    const block = '``` json\n' + body + '\n```';
    expect(stripCodeFences(block)).toBe(body);
  });

  it('allows whitespace before an embedded multiline language label', () => {
    const block = 'Result:\n``` json\n' + body + '\n```\nDone.';
    expect(stripCodeFences(block)).toBe(body);
  });

  it('keeps an unlabelled inline JSON scalar as the payload', () => {
    expect(stripCodeFences('``` true ```')).toBe('true');
    expect(stripCodeFences('Result: ``` true ```')).toBe('true');
  });

  it('supports longer fences with Windows line endings', () => {
    expect(stripCodeFences(`\`\`\`\`json\r\n${body}\r\n\`\`\`\``)).toBe(body);
  });

  it('keeps the existing whole-payload single-line extension for longer fences', () => {
    expect(stripCodeFences(`\`\`\`\`json ${body} \`\`\`\``)).toBe(body);
  });

  it('keeps the existing embedded single-line extension for longer fences', () => {
    expect(stripCodeFences(`Result: \`\`\`\`json ${body} \`\`\`\` Done.`)).toBe(body);
  });

  it('stops a leading inline fence before trailing prose', () => {
    const inner = '{"path":"a.ts"}';
    const block = '```json ' + inner + ' ```';
    expect(stripCodeFences(block)).toBe(inner);
    expect(stripCodeFences('Here: ' + block + ' Done.')).toBe(inner);
    expect(stripCodeFences(block + ' Done.')).toBe(inner);
    expect(stripCodeFences('````json ' + inner + ' ````` Done.')).toBe(inner);
  });

  it('stops at the first unquoted closer when inline blocks start the response', () => {
    const inner = JSON.stringify({ path: 'first.ts', text: 'Use "quoted" ``` runs' });
    const blocks = '```json ' + inner + ' ``` Example: ```json {} ```';
    expect(stripCodeFences('Result: ' + blocks)).toBe(inner);
    expect(stripCodeFences(blocks)).toBe(inner);
    expect(stripCodeFences('````json ' + inner + ' ````` Example: ' + blocks)).toBe(inner);
    expect(stripCodeFences('```json ' + inner)).toBe(inner);
  });

  it('preserves literal backticks inside a complete inline JSON payload', () => {
    const inner = '{"text":"Use ``` for code"}';
    expect(stripCodeFences('```json ' + inner + ' ```')).toBe(inner);
    expect(stripCodeFences('```json ' + inner + ' ``` Done.')).toBe(inner);
  });

  it('still requires a standalone closer for a multiline block', () => {
    const inner = 'before\n``` not a closer\nafter';
    expect(stripCodeFences('```text\n' + inner + '\n```')).toBe(inner);
  });

  it('requires a standalone closer for an embedded multiline block', () => {
    const inner = 'before\r\n  ```` not a closer\r\nafter';
    const input = 'Result:\r\n```text\r\n' + inner;
    expect(stripCodeFences(input)).toBeNull();
    expect(stripCodeFences(input + '\r\n  ```` \t\r\nDone.')).toBe(inner);
  });

  it('preserves inline code in the first single-line block embedded in prose', () => {
    const inner = '{"text":"Use `bun`"}';
    const input = 'Result: ```json ' + inner + ' ``` Done.';
    expect(stripCodeFences(input)).toBe(inner);
    expect(stripCodeFences(input + ' ```json {} ```')).toBe(inner);
    expect(stripCodeFences('Result: ```json ' + inner + ' `` Done.')).toBeNull();
  });

  it.each(['Use ``` for code', 'A "quoted" example: ```` and ```'])(
    'preserves quoted fence runs in the first embedded inline payload: %s',
    (content) => {
      const inner = JSON.stringify({ content, path: 'notes.md' });
      const input = 'Result: ```json ' + inner + ' ``` Done.';
      expect(stripCodeFences(input)).toBe(inner);
      expect(stripCodeFences(input + ' ```json {} ```')).toBe(inner);
    },
  );

  it('does not count a quoted run as the only closer in embedded inline JSON', () => {
    expect(stripCodeFences('Result: ```json {"text":"Use ``` for code"}')).toBeNull();
  });

  it('keeps a run one backtick shorter than the embedded single-line fence', () => {
    const inner = '{"text":"Use ``` for code"}';
    expect(stripCodeFences('Result: ````json ' + inner + ' ````` Done.')).toBe(inner);
  });

  it('unwraps a truncated longer fence without requiring a closer', () => {
    expect(stripCodeFences(`\`\`\`\`json\n${body}`)).toBe(body);
  });

  it('accepts a closing fence longer than its opening fence', () => {
    expect(stripCodeFences(`\`\`\`json\n${body}\n\`\`\`\``)).toBe(body);
  });

  it('does not treat shorter backtick runs inside a payload as its closer', () => {
    const inner = 'before\n```\nafter';
    expect(stripCodeFences('````text\n' + inner + '\n````')).toBe(inner);
  });

  it('does not end an embedded longer fence at a shorter run inside its payload', () => {
    const inner = 'before\n```\nafter';
    expect(stripCodeFences('Result:\n````text\n' + inner + '\n````\nDone.')).toBe(inner);
  });

  it('requires a complete matching-length fence when embedded in prose', () => {
    expect(stripCodeFences('Result:\n````json\n' + body + '\n```\nDone.')).toBeNull();
  });

  it('does not unwrap a two-backtick inline span', () => {
    expect(stripCodeFences('``json ' + body + '``')).toBeNull();
  });
});
