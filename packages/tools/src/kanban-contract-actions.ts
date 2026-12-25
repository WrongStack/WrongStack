/**
 * Contract-map actions for the `kanban` tool.
 *
 * The card contract answers four questions about a piece of work: what it is
 * FOR (objective), what it must not break (guardrail), what could go wrong
 * (risk), and what settles it (verification), plus the components and artifacts
 * it touches. Nodes hang off a task; edges connect nodes to each other and to
 * the card endpoint (`task:<id>`).
 *
 * The domain API for all of this already existed and was already on the IPC
 * wire allowlist — `configureContractGraph`, `upsertContractNode`,
 * `addContractEdge`, `removeContractNode`, `removeContractEdge`,
 * `getContractGraph`, `evaluateTaskContractGraph` — but nothing anywhere
 * called it: no tool action, no WebSocket route, no CLI subcommand. So the
 * three WebUI panels that render `board.contractGraph` always showed the empty
 * state, and the map could not be populated by any means. This module is the
 * agent-facing half of closing that.
 *
 * Deliberately advisory: `evaluateContractGraphReadiness` (the gate that
 * decides whether a card may be implemented) does NOT require map structure,
 * so nothing here becomes work the model must finish before it can start. A
 * map is an operator review aid.
 */
import {
  addContractEdge,
  configureContractGraph,
  evaluateTaskContractGraph,
  getContractGraph,
  removeContractEdge,
  removeContractNode,
  upsertContractNode,
} from '@wrongstack/kanban';
import { invalidInput, notFound, okBoard } from './kanban-tool-results.js';
import type { KanbanToolInput, KanbanToolOutput } from './kanban-tool-types.js';

/**
 * Handle a contract-map action, or return `undefined` when the action belongs
 * to another handler. Mirrors the shape of `handleKanbanDetailAction`.
 */
export async function handleKanbanContractAction(
  projectRoot: string,
  input: KanbanToolInput,
  actor: string | undefined,
  sessionId: string,
): Promise<KanbanToolOutput | undefined> {
  const eventContext = { sessionId, ...(actor !== undefined ? { actor } : {}) };
  switch (input.action) {
    case 'get_contract_graph': {
      if (!input.boardId) throw invalidInput('get_contract_graph requires boardId.');
      const found = await getContractGraph(projectRoot, input.boardId);
      if (!found) throw notFound('Board not found.');
      // A taskId narrows the answer to "is THIS card's contract closed?",
      // which is what a worker actually wants before claiming a card.
      const evaluated = input.taskId
        ? await evaluateTaskContractGraph(projectRoot, input.boardId, input.taskId)
        : null;
      if (input.taskId && !evaluated) throw notFound('Task not found on this board.');
      return {
        ok: true,
        message: found.graph
          ? `Contract map: ${found.graph.nodes.length} node(s), ${found.graph.edges.length} edge(s), enforcement ${found.graph.enforcement}.`
          : 'No contract map on this board yet. Call configure_contract_graph to start one.',
        board: found.board,
        contractGraph: found.graph,
        ...(evaluated ? { contractEvaluation: evaluated.evaluation } : {}),
      };
    }

    case 'configure_contract_graph': {
      if (!input.boardId) throw invalidInput('configure_contract_graph requires boardId.');
      // Creating the map and setting its enforcement are the same call: an
      // enforcement level is the only thing an empty map has to say.
      const enforcement = input.contractEnforcement ?? 'advisory';
      const board = await configureContractGraph(
        projectRoot,
        input.boardId,
        enforcement,
        eventContext,
      );
      if (!board) throw notFound('Board not found.');
      return okBoard(board, `Contract map enforcement set to ${enforcement}.`);
    }

    case 'upsert_contract_node': {
      if (!input.boardId || !input.taskId) {
        throw invalidInput('upsert_contract_node requires boardId and taskId.');
      }
      if (!input.contractNodeKind || !input.contractNodeTitle) {
        throw invalidInput('upsert_contract_node requires contractNodeKind and contractNodeTitle.');
      }
      // A waiver is a person's to give; the domain layer refuses an agent's too.
      if (input.contractNodeState === 'waived') {
        throw invalidInput(
          'Only a person can waive a contract node. Ask the user to do it in the contract map (WebUI or Desktop).',
        );
      }
      const result = await upsertContractNode(
        projectRoot,
        input.boardId,
        {
          taskId: input.taskId,
          kind: input.contractNodeKind,
          title: input.contractNodeTitle,
          ...(input.contractNodeId !== undefined ? { id: input.contractNodeId } : {}),
          ...(input.contractNodeDescription !== undefined
            ? { description: input.contractNodeDescription }
            : {}),
          ...(input.contractNodeState !== undefined ? { state: input.contractNodeState } : {}),
          ...(input.contractNodeEnforcement !== undefined
            ? { enforcement: input.contractNodeEnforcement }
            : {}),
          ...(input.contractCheckId !== undefined ? { checkId: input.contractCheckId } : {}),
          ...(input.contractMetricId !== undefined ? { metricId: input.contractMetricId } : {}),
          ...(actor !== undefined ? { createdBy: actor } : {}),
        },
        eventContext,
      );
      if (!result) throw notFound('Board or task not found.');
      return {
        ok: true,
        message: `Contract node ${result.node.kind} "${result.node.title}" saved (${result.node.id}).`,
        board: result.board,
        contractGraph: result.board.contractGraph ?? null,
      };
    }

    case 'remove_contract_node': {
      if (!input.boardId || !input.contractNodeId) {
        throw invalidInput('remove_contract_node requires boardId and contractNodeId.');
      }
      const board = await removeContractNode(
        projectRoot,
        input.boardId,
        input.contractNodeId,
        eventContext,
      );
      if (!board) throw notFound('Contract node not found.');
      return okBoard(board, 'Contract node removed, along with every edge that touched it.');
    }

    case 'add_contract_edge': {
      if (!input.boardId || !input.contractEdgeFrom || !input.contractEdgeTo) {
        throw invalidInput(
          'add_contract_edge requires boardId, contractEdgeFrom, and contractEdgeTo.',
        );
      }
      if (!input.contractEdgeType)
        throw invalidInput('add_contract_edge requires contractEdgeType.');
      const result = await addContractEdge(
        projectRoot,
        input.boardId,
        {
          from: input.contractEdgeFrom,
          to: input.contractEdgeTo,
          type: input.contractEdgeType,
          ...(input.contractEdgeId !== undefined ? { id: input.contractEdgeId } : {}),
          ...(input.contractNodeEnforcement !== undefined
            ? { enforcement: input.contractNodeEnforcement }
            : {}),
          ...(input.contractEdgeRationale !== undefined
            ? { rationale: input.contractEdgeRationale }
            : {}),
          ...(actor !== undefined ? { createdBy: actor } : {}),
        },
        eventContext,
      );
      if (!result) throw notFound('Board not found.');
      return {
        ok: true,
        message: `Contract edge ${result.edge.type}: ${result.edge.from} → ${result.edge.to}.`,
        board: result.board,
        contractGraph: result.board.contractGraph ?? null,
      };
    }

    case 'remove_contract_edge': {
      if (!input.boardId || !input.contractEdgeId) {
        throw invalidInput('remove_contract_edge requires boardId and contractEdgeId.');
      }
      const board = await removeContractEdge(
        projectRoot,
        input.boardId,
        input.contractEdgeId,
        eventContext,
      );
      if (!board) throw notFound('Contract edge not found.');
      return okBoard(board, 'Contract edge removed.');
    }

    default:
      return undefined;
  }
}
