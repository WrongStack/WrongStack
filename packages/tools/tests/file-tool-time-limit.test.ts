import { expect, it } from 'vitest';
import { editTool } from '../src/edit.js';
import { patchTool } from '../src/patch.js';
import { readTool } from '../src/read.js';
import { writeTool } from '../src/write.js';

it('gives the tools that change or read a file the same time', () => {
  // Five seconds ended a write on a busy disk while it was being made, and
  // left the agent not knowing whether the file had changed.
  for (const tool of [readTool, writeTool, editTool]) {
    expect(tool.timeoutMs, tool.name).toBe(patchTool.timeoutMs);
  }
});
