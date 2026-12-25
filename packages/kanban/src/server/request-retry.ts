import type { KanbanDomainOperation } from '../domain-operations.js';
import type { KanbanServerMethod, KanbanServerOperations } from './protocol.js';

/** The daemon went away. `sent` says whether it may have received the request. */
export class KanbanConnectionLostError extends Error {
  override readonly name = 'KanbanConnectionLostError';

  constructor(
    message: string,
    readonly sent: boolean,
  ) {
    super(message);
  }
}

const READ_METHODS: ReadonlySet<KanbanServerMethod> = new Set<KanbanServerMethod>([
  'storageListBoardIds',
  'storageReadBoard',
  'storageReadEvents',
  'storageReadBoardHistory',
  'storageReadMetadata',
  'workflowReadState',
  'workflowListStates',
]);

/** Operations that change nothing. Add one only after reading what it calls. */
const READ_OPERATIONS: ReadonlySet<unknown> = new Set<KanbanDomainOperation>([
  'listBoards',
  'getBoard',
  'getBoardWithLivePresence',
  'listBoardHistory',
  'getTask',
  'listKanbanEvents',
  'listTaskActivity',
  'getKanbanOrchestrationSnapshot',
  'getKanbanQueueHealth',
  'getKanbanWorkbench',
  'getTaskChain',
  'getContractGraph',
  'listReadyTasks',
  'exportBoardToTaskGraph',
  'searchKanban',
  'exportBoardMarkdown',
  'getKanbanCompanionEnabled',
]);

function isRead(method: KanbanServerMethod, params: unknown): boolean {
  if (method !== 'domainCall') return READ_METHODS.has(method);
  return READ_OPERATIONS.has((params as { operation?: unknown }).operation);
}

interface RequestConnection {
  request<M extends KanbanServerMethod>(
    method: M,
    params: KanbanServerOperations[M]['args'],
  ): Promise<KanbanServerOperations[M]['result']>;
}

const RECONNECT_ATTEMPTS = 5;
const RECONNECT_DELAY_MS = 50;

/**
 * The endpoint of a daemon that just died can accept a connection for a moment
 * and drop it. Nothing was sent then, so trying again is safe.
 */
async function reconnect(connect: () => Promise<RequestConnection>): Promise<RequestConnection> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await connect();
    } catch (error) {
      if (!(error instanceof KanbanConnectionLostError) || attempt === RECONNECT_ATTEMPTS) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, RECONNECT_DELAY_MS * attempt));
    }
  }
}

/**
 * Sends a request, and once more on a new connection when the daemon went away
 * (idle stop, update, crash). A change that may have reached the daemon is
 * never sent again: it can be stored although the answer was lost.
 */
export async function requestWithReconnect<M extends KanbanServerMethod>(
  connect: () => Promise<RequestConnection>,
  method: M,
  params: KanbanServerOperations[M]['args'],
): Promise<KanbanServerOperations[M]['result']> {
  let connection: RequestConnection | undefined;
  try {
    connection = await connect();
    return await connection.request(method, params);
  } catch (error) {
    if (!(error instanceof KanbanConnectionLostError)) throw error;
    if (connection && error.sent && !isRead(method, params)) throw error;
  }
  return (await reconnect(connect)).request(method, params);
}
