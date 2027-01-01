import { afterEach, describe, expect, it } from 'vitest';
import {
  connectionStates,
  latestConnectionState,
  publishConnectionState,
} from '../src/project-server-client-state.js';
import { connections, ProjectServerConnection } from '../src/project-server-frames-support.js';

describe('ProjectServerConnection — stale connection state isolation', () => {
  const endpoint = 'test-stale-conn-isolation-endpoint';

  afterEach(() => {
    connections.delete(endpoint);
    connectionStates.delete(endpoint);
  });

  it('does not clobber a replacement connection state when a stale connection closes', () => {
    const root = '/tmp/stale-conn-project';
    const oldConn = new ProjectServerConnection(root, undefined, endpoint);
    const newConn = new ProjectServerConnection(root, undefined, endpoint);
    connections.set(endpoint, newConn);
    publishConnectionState(endpoint, {
      status: 'connected',
      connected: true,
      projectRoot: root,
      endpoint,
      pid: 222,
    });

    oldConn.close();

    expect(connectionStates.get(endpoint)).toMatchObject({
      status: 'connected',
      connected: true,
      pid: 222,
    });
    expect(latestConnectionState).toMatchObject({
      status: 'connected',
      connected: true,
      pid: 222,
    });

    newConn.close();
    expect(connectionStates.get(endpoint)?.status).toBe('offline');
  });
});
