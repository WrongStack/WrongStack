# /project — Project picker & registry

Switch between known projects or manage the project registry. Projects are
registered in `~/.wrongstack/projects.json`; each entry has a user-friendly
name, a root path, and an auto-generated slug used for per-project data
storage under `~/.wrongstack/projects/<slug>/`.

Alias: `/projects`.

## Subcommands

| Command | Effect |
|---|---|
| `/project` | Open the interactive picker (arrow keys, Enter to confirm; falls back to `list` without a TTY). |
| `/project ls` / `list` | List all known projects with last-seen age. |
| `/project id` | Show the committed repository identity used by HQ. |
| `/project init` | Create `.wrongstack/project.json` when it is missing. |
| `/project rekey [--yes]` | Give a fork a new identity so it becomes an independent HQ/Kanban project. |
| `/project add <path> [name]` | Register a project. |
| `/project rename <slug> <name>` | Rename a project. |
| `/project remove <slug>` | Remove a project from the registry (files untouched). |
| `/project switch <dir> [--name <n>]` | Open the target directory in this terminal. |
| `/project switch --interactive` / `-i` | Open the picker explicitly. |

## What "switch" does

In the TUI, switching to another project closes the current session and opens
a **fresh wstack session** in the selected directory, in the same terminal.
The F1 project picker does the same. The new session starts with the settings,
permission rules, hooks, MCP servers, memory and skills of its own project.
Launch flags that narrow a run (`--no-yolo`, `--no-autonomy`, `--restricted`,
`--safe-mode`, `--no-hooks`, `--only-tools`, `--disallowed-tools`,
`--strict-mcp-config`, `--mcp-config`) apply there too; flags that widen it, such
as `--yolo` and `--allowed-tools`, do not. A terminal started by Agora stays in
its project: start a new agent there from Agora instead.

While subagents or an autonomy engine run, the command asks to stop them first.
While the agent itself works, the switch is refused. The process of the first
session stays idle behind the others until you exit, then the shell returns.
However often you switch, only that one waits.

Resuming a session of another git worktree with `/resume` moves there the same
way and continues the session. It is refused while another process has the
session open. If the other project does not open, the command that
takes you back to your session is printed.

## Examples

```
/project
/project id
/project init
/project add D:\Codebox\PROJECTS\MyApp "My App"
/project rename my-app "My App v2"
/project switch ../other-repo --name other
```

## Notes

- `remove` only edits the registry — nothing is deleted on disk; per-project
  data stays under `~/.wrongstack/projects/<slug>/`.
- Commit `.wrongstack/project.json` so every clone, worktree, and machine uses
  the same HQ project and Kanban state. Rekey only after a fork becomes an
  independent project, then restart the running WrongStack session.
- The picker is also on F1 in the TUI.

See also: `/working_dir` (move within the current project), F1 project
switcher panel.
