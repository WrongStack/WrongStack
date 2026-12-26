import * as fs from 'node:fs/promises';
import { expect, it, vi } from 'vitest';
import {
  importDaemonInstance,
  makeTempRoot,
  sleep,
  waitForMetadataRemoval,
} from '../../core/tests/helpers/project-server-harness.js';
import { mailboxProjectServerMetadataPath } from '../src/mailbox-project-server-endpoint.js';

const permissions = vi.hoisted(() => ({
  entered: false,
  onEnter: undefined as (() => void) | undefined,
  release: undefined as (() => void) | undefined,
  cleaningUp: false,
}));

// The metadata write restricts the file as its last step; hold it there.
vi.mock('../../core/src/utils/atomic-write.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../core/src/utils/atomic-write.js')>();
  return {
    ...actual,
    atomicWrite: async (...args: Parameters<typeof actual.atomicWrite>) => {
      await actual.atomicWrite(...args);
      if (!args[0].endsWith('.mailbox-server.json')) return;
      permissions.entered = true;
      permissions.onEnter?.();
      // A failed startup observation must not strand a later ACL invocation.
      if (permissions.cleaningUp) return;
      await new Promise<void>((resolve) => {
        permissions.release = resolve;
      });
    },
  };
});

it('starts the idle countdown only after metadata permissions are ready', async () => {
  const temp = await makeTempRoot('mailbox-startup-idle');
  const previousIdle = process.env['WRONGSTACK_MAILBOX_SERVER_IDLE_MS'];
  const previousLease = process.env['WRONGSTACK_MAILBOX_SERVER_CLIENT_LEASE_MS'];
  process.env['WRONGSTACK_MAILBOX_SERVER_IDLE_MS'] = '100';
  process.env['WRONGSTACK_MAILBOX_SERVER_CLIENT_LEASE_MS'] = '300';
  const metadataPath = mailboxProjectServerMetadataPath(temp.root);
  try {
    await importDaemonInstance(
      '../../../coordination/src/mailbox-project-server.ts',
      ['--project-dir', temp.root],
      1,
    );
    // Wait for the exact ACL phase, not vi.waitFor's default one-second poll
    // budget. Cold metadata I/O can exceed that budget under full coverage.
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Metadata ACL setup never started')), 15_000);
      const ready = () => {
        clearTimeout(timer);
        resolve();
      };
      permissions.onEnter = ready;
      if (permissions.entered) ready();
    });
    // Multiple lease sweeps and a whole idle window pass during ACL work.
    await sleep(400);
    await expect(fs.access(metadataPath).then(() => true)).resolves.toBe(true);
  } finally {
    permissions.cleaningUp = true;
    permissions.release?.();
    try {
      await waitForMetadataRemoval(metadataPath);
    } finally {
      if (previousIdle === undefined) delete process.env['WRONGSTACK_MAILBOX_SERVER_IDLE_MS'];
      else process.env['WRONGSTACK_MAILBOX_SERVER_IDLE_MS'] = previousIdle;
      if (previousLease === undefined)
        delete process.env['WRONGSTACK_MAILBOX_SERVER_CLIENT_LEASE_MS'];
      else process.env['WRONGSTACK_MAILBOX_SERVER_CLIENT_LEASE_MS'] = previousLease;
      await temp.release();
    }
  }
});
