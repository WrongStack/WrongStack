import { createHash, randomBytes } from 'node:crypto';
import type { SlashCommand } from '@wrongstack/contracts/types';
import { sanitizeTerminalText } from '@wrongstack/core/utils';
import { addTask, getBoard, type KanbanBoard } from '@wrongstack/kanban';
import { requireSessionId } from '@wrongstack/primitives';

const usage =
  'Usage: /linear <issue-id> | /linear import <issue-id> <board-id> | /linear confirm <code> | /linear cancel';
const query = 'query Issue($id: String!) { issue(id: $id) { identifier title state { name } } }';
const importQuery =
  'query ImportIssue($id: String!) { issue(id: $id) { id identifier title description url state { name } } }';
const unavailable = 'Linear issue unavailable. Check the ID and access.';
const duplicate = 'This Linear issue is already on the board.';
const clean = (text: string) => sanitizeTerminalText(text).replace(/\s+/gu, ' ').trim();

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseIssue(body: unknown, id: string) {
  if (!record(body) || !record(body.data)) return;
  if (body.errors !== undefined && (!Array.isArray(body.errors) || body.errors.length)) return;
  const issue = body.data.issue;
  if (
    !record(issue) ||
    issue.identifier !== id ||
    typeof issue.title !== 'string' ||
    !record(issue.state) ||
    typeof issue.state.name !== 'string'
  )
    return;
  const title = clean(issue.title).slice(0, 512);
  const status = clean(issue.state.name).slice(0, 80);
  if (!title || !status) return;
  return { title, status, issue };
}

function importCard(
  id: string,
  parsed: NonNullable<ReturnType<typeof parseIssue>>,
  boardId: string,
) {
  const { issue, title, status } = parsed;
  if (
    typeof issue.id !== 'string' ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(issue.id) ||
    typeof issue.url !== 'string' ||
    issue.url.length > 2048 ||
    (issue.description != null && typeof issue.description !== 'string')
  )
    return;
  const url = URL.parse(issue.url);
  if (
    url?.origin !== 'https://linear.app' ||
    url.username ||
    url.password ||
    url.pathname.split('/')[2] !== 'issue' ||
    url.pathname.split('/')[3] !== id
  )
    return;
  const uuid = issue.id.toLowerCase();
  const body = sanitizeTerminalText(issue.description ?? '').trim();
  const details = body.length > 4000 ? `${body.slice(0, 4000)}… [truncated]` : body;
  return {
    // addTask checks this ID inside the owner's board mutation, even across CLI processes.
    id: `linear-${createHash('sha256').update(`${boardId}:${uuid}`).digest('hex').slice(0, 32)}`,
    title: `[${id}] ${title}`,
    description: `Source: Linear ${id} [${status}]\n${url.origin}${url.pathname}${details ? `\n\n${details}` : ''}`,
    origin: { system: 'linear', taskId: uuid },
  };
}

type Card = NonNullable<ReturnType<typeof importCard>>;
function exists(board: KanbanBoard, card: Card) {
  return board.tasks.some(
    (t) =>
      t.id === card.id || (t.origin?.system === 'linear' && t.origin.taskId === card.origin.taskId),
  );
}
function destination(board: KanbanBoard | null) {
  if (
    !board ||
    board.completedAt ||
    (board.kind && board.kind !== 'project' && board.kind !== 'import')
  )
    return;
  return board.lifecycle?.mode === 'managed'
    ? board.lifecycle.columns.backlog
    : board.columns[0]?.id;
}

interface Preview {
  code: string;
  expires: number;
  sessionId: string;
  boardId: string;
  columnId: string;
  id: string;
  card: Card;
}

async function commit(root: string, p: Preview) {
  const board = await getBoard(root, p.boardId);
  if (!board || board.id !== p.boardId || destination(board) !== p.columnId)
    return 'Board changed. Preview the import again.';
  if (exists(board, p.card)) return duplicate;
  try {
    const result = await addTask(
      root,
      board.id,
      { ...p.card, columnId: p.columnId, status: 'pending' },
      { sessionId: requireSessionId(p.sessionId, 'Linear import'), actor: 'cli-operator' },
    );
    if (result) return `Imported ${p.id} as ${result.task.id} on board ${board.id}.`;
  } catch {
    // A competing confirmation can win after our read. Verify before reporting a duplicate.
    const current = await getBoard(root, p.boardId);
    if (current && exists(current, p.card)) return duplicate;
  }
  return 'Kanban import failed. Check the board and preview again.';
}

export function buildLinearCommand(
  opts: {
    projectRoot?: string;
    context?: { projectRoot?: string; eventSessionId(): string } | undefined;
  } = {},
): SlashCommand {
  const root = opts.projectRoot;
  // Slot identity also fences late responses after cancellation or replacement.
  const slots = new Map<string, { expires: number; preview?: Preview }>();
  return {
    name: 'linear',
    category: 'Inspect',
    argsHint: '<issue-id> | import <issue-id> <board-id>',
    description: 'Look up a Linear issue or preview a confirmed Kanban import',
    help: `${usage}\nSet LINEAR_API_KEY in the environment. Never paste the key into chat.\nUse /kanban to find a board. Imports require the preview code within five minutes.`,
    async run(args, ctx) {
      const parts = args.trim().split(/\s+/);
      const [action, arg, ref] = parts;
      const importing = action === 'import';
      const scoped = importing || action === 'confirm' || action === 'cancel';
      const active = ctx ?? opts.context;
      if (scoped && active?.projectRoot !== undefined && active.projectRoot !== root) {
        return {
          message: 'Active project changed. Return to the original project to manage this import.',
        };
      }
      const sessionId = scoped ? active?.eventSessionId() : undefined;
      const now = Date.now();
      for (const [owner, slot] of slots) {
        if (slot.expires <= now) slots.delete(owner);
      }
      if (action === 'cancel' && parts.length === 1) {
        if (sessionId) slots.delete(sessionId);
        return { message: 'Linear import cancelled.' };
      }
      if (action === 'confirm') {
        const p = sessionId ? slots.get(sessionId)?.preview : undefined;
        if (
          !root ||
          !p ||
          parts.length !== 2 ||
          arg !== p.code ||
          sessionId !== p.sessionId ||
          Date.now() >= p.expires
        )
          return { message: 'Invalid or expired confirmation. Preview the import again.' };
        slots.delete(p.sessionId);
        try {
          return { message: await commit(root, p) };
        } catch {
          return { message: 'Cannot verify Kanban import. Check the board before retrying.' };
        }
      }
      const input = importing ? arg : action;
      if (
        !input ||
        !/^[a-z][a-z0-9]{0,31}-[1-9]\d{0,14}$/i.test(input) ||
        (importing
          ? parts.length !== 3 || !ref || !/^[a-z0-9_-]{1,128}$/i.test(ref)
          : parts.length !== 1)
      )
        return { message: usage };
      if (importing && (!root || !sessionId))
        return { message: 'Open a project session before importing.' };
      const slot: { expires: number; preview?: Preview } = { expires: now + 300_000 };
      if (importing && sessionId) slots.set(sessionId, slot);
      const id = input.toUpperCase();
      const key = process.env.LINEAR_API_KEY?.trim();
      if (!key)
        return { message: 'Set LINEAR_API_KEY in the environment before starting WrongStack.' };
      let parsed;
      try {
        const response = await fetch('https://api.linear.app/graphql', {
          method: 'POST',
          headers: { Authorization: key, 'Content-Type': 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(10_000),
          body: JSON.stringify({ query: importing ? importQuery : query, variables: { id } }),
        });
        if (!response.ok) {
          await response.body?.cancel();
          return { message: `Linear lookup failed (HTTP ${response.status}).` };
        }
        parsed = parseIssue(await response.json(), id);
      } catch {
        return { message: 'Linear request failed. Try again later.' };
      }
      if (!parsed) return { message: unavailable };
      if (!importing) return { message: `${id} [${parsed.status}] ${parsed.title}` };
      if (!root || !sessionId || !ref) return { message: usage };
      try {
        const board = await getBoard(root, ref);
        const columnId = destination(board);
        if (!board || !columnId) return { message: 'Choose an open project board from /kanban.' };
        const card = importCard(id, parsed, board.id);
        if (!card) return { message: unavailable };
        if (exists(board, card)) return { message: duplicate };
        if (slots.get(sessionId) !== slot) return { message: 'Preview superseded.' };
        const code = randomBytes(8).toString('hex');
        slot.expires = Date.now() + 300_000;
        slot.preview = {
          code,
          expires: slot.expires,
          sessionId,
          boardId: board.id,
          columnId,
          id,
          card,
        };
        return {
          message: `Preview: add one pending card to ${clean(board.title)} (${board.id})\n${card.title}\n${card.description}\n\nConfirm within five minutes: /linear confirm ${code}\nDiscard: /linear cancel`,
        };
      } catch {
        return { message: 'Unable to read the Kanban board.' };
      }
    },
  };
}
