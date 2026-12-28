import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { AgentRosterWSHandler } from '../src/server/agent-roster-handlers.js';

it('keeps the full registry and exposes non-removable methods independently of ranking', async () => {
  const root = mkdtempSync(join(tmpdir(), 'roster-contract-'));
  try {
    const handler = new AgentRosterWSHandler({ projectRoot: () => root });
    const ws = {} as WebSocket;
    const list = await handler.handleMessage(ws, 'agent-roster.list', {});
    const payload = list?.payload;
    if (!payload || typeof payload !== 'object' || !('catalog' in payload))
      throw Error('missing reply');
    const rows = payload.catalog;
    if (!Array.isArray(rows)) throw Error('catalog missing');
    expect(new Set(rows.map((r) => r.role)).size).toBe(83);
    expect(rows.filter((r) => r.dispatchMode === 'automatic')).toHaveLength(20);
    expect(rows.filter((r) => r.dispatchMode === 'explicit')).toHaveLength(59);
    expect(rows.filter((r) => r.placement === 'system')).toHaveLength(4);
    expect(rows.find((r) => r.role === 'android')).toMatchObject({
      placement: 'redesigned',
      requiredSkills: ['kotlin-android'],
    });
    const skills = await handler.handleMessage(ws, 'agent-roster.skills', { role: 'android' });
    expect(skills?.payload).toMatchObject({
      skills: expect.arrayContaining([
        expect.objectContaining({ skill: 'kotlin-android', required: true, eager: false }),
      ]),
    });
    const pin = await handler.handleMessage(ws, 'agent-roster.pin-skill', {
      role: 'android',
      skill: 'kotlin-android',
      pinned: false,
    });
    expect(pin?.payload).toMatchObject({ error: expect.stringMatching(/required/i) });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
