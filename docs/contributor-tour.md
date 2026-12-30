# Contributor tour: follow one prompt through WrongStack

The terminal, browser and desktop share an agent engine. The quickest way to
understand it is to follow one request: **“Read package.json and tell me how
this project builds.”** You can trace this example without running a model.

## Five stops for your first 30 minutes

1. **How does the terminal start?** Open [cli-main.ts](../packages/cli/src/cli-main.ts)
   and find `runInteractive`. Follow the calls to `bootCliRuntime`,
   `wireCliOrchestration` and `runCliExecution`. The CLI assembles services
   before it starts accepting prompts. For argument handling, step back to
   [cli-entry-main.ts](../packages/cli/src/cli-entry-main.ts).
2. **Where does a prompt become a run?** Find `opts.agent.run(routed.blocks`
   in [repl.ts](../packages/cli/src/repl.ts), then open `Agent.run` in
   [agent.ts](../packages/core/src/core/agent.ts). One run handles one user
   turn, which can require several calls to the model.
3. **What makes the model run again?** In [agent-loop.ts](../packages/core/src/core/agent-loop.ts),
   find `processResponse` and then `executeTools`. A text answer can end the
   turn. If the model requests `read`, the loop needs the file contents before
   the model can answer from them.
4. **Who decides whether a tool runs?** Follow `executeBatch` from
   [agent-tools.ts](../packages/core/src/core/agent-tools.ts) to
   [ToolExecutor](../packages/core/src/execution/tool-executor.ts). The execution
   path validates arguments, runs hooks and checks permissions. A model request
   alone does not authorize an action.
5. **What actually reads the file?** Find the `read` tool in the
   [built-in tool registry](../packages/tools/src/builtin.ts) and follow its
   import. The result goes back into the conversation. On the next iteration,
   the model can use the `build` script in [package.json](../package.json) to
   explain that `bun run build` invokes `scripts/build.mjs`.

## Where a change belongs

| If you want to change… | Start here |
| --- | --- |
| Terminal commands or rendering | [CLI slash commands](../packages/cli/src/slash-commands/index.ts) or the [terminal UI](../packages/tui/src/) |
| Browser or desktop behavior | [WebUI](../packages/webui/src/) and [desktop](../apps/desktop-v2/) both use the [WebUI server](../packages/webui-server/src/), not the terminal prompt loop. |
| Model-specific request or response formats | [Provider adapters](../packages/providers/src/) translate between the shared engine and model APIs. |
| What the agent knows about a project | The [code index](../packages/codebase/src/) describes source code. [SAGE](../packages/sage/src/) retains project knowledge across sessions. |
| Work shared by agents | [Coordination](../packages/coordination/src/) schedules tasks and handles messages. [Fleet](../packages/fleet/src/) hosts workers. |
| Longer workflows | [Goal](../packages/goal/src/) manages execution phases and budgets. [Kanban](../packages/kanban/src/) tracks board state. |

## Why Core can run a tool without importing it

The host supplies implementations through shared contracts. In the
[contracts kernel](../packages/contracts/src/kernel/), `Container` resolves
services, `Pipeline` lets middleware transform a step, `EventBus` publishes
live updates and `RunController` manages cancellation. For example, an interface
can subscribe to progress without Core importing that interface.

Before adding a dependency, check the [package owners](architecture/package-owners.md)
and [architecture rules](architecture-rules.md). For the broader system map,
see [Architecture](architecture.md).

## Check your first change

Follow the [source setup instructions](../README.md#contributing) from the
repository root. Use `bun run build` so dependencies build before their
consumers. Look for tests in the package you changed. For example, to check
whether a new import respects Core's boundaries, run:

```powershell
bun --bun run vitest run packages/core/tests/architecture/package-boundaries.test.ts
```

For documentation changes, run `bun run docs:check`. See the
[contribution guidelines](../CONTRIBUTING.md) before opening a pull request.
