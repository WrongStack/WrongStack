# @wrongstack/loom

Loom is WrongStack's managed library of agent pipelines. A pipeline is a graph
of headless agent runs, shell checks and routing, with loops that feed results
back. Each run has a durable journal and can be resumed.

- User guide: [docs/loom.md](../../docs/loom.md)
- Design: [docs/designs/loom-design.md](../../docs/designs/loom-design.md)
- CLI: `wstack loom …` (`packages/cli/src/subcommands/handlers/loom.ts`)

The engine reaches the outside world only through `LoomPorts` (`src/ports.ts`):

| Port | Production implementation |
|---|---|
| agent | `ChildAgentRunner`, a headless `wstack` child that receives its prompt on stdin and writes stream-json to a file |
| shell | `FileShellRunner` |
| process | `defaultProcessControl` |
| skills | the host's skill loader |

Tests replace these ports with fakes (`tests/helpers.ts`).
