/**
 * Regression FIX24 (webui half): GET /api/sessions/:id/events must name the
 * session-catalog failures it swallowed instead of answering a bare
 * "Session not found".
 *
 * `ProjectSessionRegistry.list()`/`get()` catch every per-project metadata or
 * probe error and answer as if that project were empty, so `get()` returns
 * `undefined` both when the session is gone and when a project's catalog could
 * not be read. The other session routes collect those failures through
 * `registryFailureSink` and attach them to the reply; this route did not, so a
 * transient catalog read failure was indistinguishable from a deleted
 * conversation — the WebUI / Fleet HQ poller had no signal that the read had
 * failed. The status stays 404: a catalog scan cannot attribute a failure to the
 * requested id (an idle host reports failures for every project whose daemon is
 * not running), so "not found" remains the answer and the diagnostics make it
 * unambiguous.
 *
 * These cases drive the real handler against a real global root; only the
 * filesystem layout is a fixture, so the registry, its swallowing and the
 * handler are all production code.
 */
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleApiSessionEvents } from '../src/server/http-server/api-session-events-handler.js';

interface Captured {
  status: number;
  body: Record<string, unknown>;
}

function fakeRes(): { res: never; captured: Captured } {
  const captured: Captured = { status: 0, body: {} };
  const res = {
    writeHead: (status: number) => {
      captured.status = status;
      return res;
    },
    end: (body?: string) => {
      captured.body = body ? (JSON.parse(body) as Record<string, unknown>) : {};
      return res;
    },
    setHeader: () => res,
    headersSent: false,
    writableEnded: false,
  };
  return { res: res as never, captured };
}

describe('sessions events API registry failure visibility', () => {
  let globalRoot: string;

  beforeEach(async () => {
    globalRoot = await mkdtemp(path.join(tmpdir(), 'ws-events-registry-'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(globalRoot, { recursive: true, force: true });
  });

  it('names a swallowed catalog read failure in the 404 body and the warn log', async () => {
    // A project directory whose catalog metadata file is absent: the transient
    // metadata failure the registry swallows.
    await mkdir(path.join(globalRoot, 'projects', 'cold-start'), { recursive: true });

    const { res, captured } = fakeRes();
    await handleApiSessionEvents(res, globalRoot, 'ses_unreadable_catalog', 50);

    expect(captured.status).toBe(404);
    expect(captured.body['error']).toBe('Session not found');
    expect(captured.body['sessionId']).toBe('ses_unreadable_catalog');
    // The reply names the mechanism instead of guessing.
    expect(captured.body['registryFailures']).toEqual(['cold-start/metadata/ENOENT']);
    expect(
      (console.warn as unknown as { mock: { calls: unknown[][] } }).mock.calls.some((call) =>
        String(call[0]).includes('webui.session_registry_unavailable'),
      ),
    ).toBe(true);
  });

  it('answers a plain 404 for a session that genuinely does not exist', async () => {
    // A readable, empty catalog: nothing failed, the id simply is not there.
    await mkdir(path.join(globalRoot, 'projects'), { recursive: true });

    const { res, captured } = fakeRes();
    await handleApiSessionEvents(res, globalRoot, 'ses_absent', 50);

    expect(captured.status).toBe(404);
    expect(captured.body['error']).toBe('Session not found');
    expect(captured.body['registryFailures']).toBeUndefined();
  });
});
