# WrongStack Reference

Condensed reference for the pieces that are too long to live in the README.
Use this as a map; the deep docs it links to are authoritative.

- [CLI flags, subcommands, and `wstack update`](cli-reference.md)
- [Slash commands](slash/)
- [Subcommands](subcommands/)
- [Configuration](configuration.md)
- [OAuth subscription sign-in](oauth-signin.md)
- [Architecture](architecture.md)
- [Skills](skills.md)
- [Agents / roster](agents.md)
- [First session](getting-started.md)
- [Tool workflows](tools/README.md)
- [Typed client API](client-api.md)

---

## Built-in tools

The [source-derived catalog](current-catalog.md#built-in-tools) lists the
current built-in registrations from `packages/tools/src/builtin.ts`. They fall
into these families:

| Family | Examples |
|--------|----------|
| Filesystem | `read`, `write`, `edit`, `patch`, `replace`, `glob`, `grep`, `tree`, `diff`, `json` |
| Code quality | `lint`, `format`, `typecheck`, `test`, `codebase-targeted-test`, `security-ast-scan` |
| Language ops | `language_info`, `language`, `language_package` |
| Execution | `bash`, `exec`, `pwsh` |
| Search & web | `search`, `fetch`, `read_url_content` |
| Project insight | `codebase-index` (SQLite/FTS5 symbol index), `codebase-search`, `codebase-skeleton`, `codebase-repo-map`, `codebase-impact-analysis`, `codebase-incoming-calls`, `codebase-outgoing-calls`, `codebase-stats`, `codebase-context` |
| Planning | `todo`, `plan`, `task`, `kanban` |
| Git | `git` |
| Packages | `install`, `audit`, `outdated`, `logs` |
| Generation | `design` |
| Browser / E2E | `browser_open`, `browser_navigate`, `browser_click`, `browser_screenshot`, `browser_evaluate`, `e2e_plan`, … |
| Meta & tooling | `clarify`, `tool_search`, `tool_use`, `tool_script`, `present_artifact`, `project_kit`, `project_kit_run` |
| Structured edits | `codebase-ast-replace`, `codebase-invariant-check` |

Related surfaces that are **not** built-in tools: `git_autocommit` /
`semver_bump` / `semver_changelog` come from the `git-autocommit` and
`semver-bump` plugins; `remember` / `memory_search` come from SAGE;
`pin_add` comes from the `context-pins` plugin; `delegate` /
`spawn_subagent` / `assign_task` / `await_tasks` are the runtime agent
layer.

Every built-in registration is available to the registry; enabled tools still
depend on session policy and configuration. How many are *described* to the
model per request depends on `features.tokenSavingMode`: the default withholds
the specialized schemas and the model reaches them through `tool_search` (find
it) and `tool_use` (call it), which is why that pair is always present. Set the
mode to `off` to describe the whole catalog directly.

Run `wstack tools` for the live, version-specific list. The
[tool workflow index](tools/README.md) explains detection/planning/execution,
context retrieval and web evidence with schema examples.

---

## Providers (~140)

The catalog is fetched from [models.dev](https://models.dev) at boot and cached.
It covers four API-key wire families plus subscription sign-in:

- **API-key families:** Anthropic, OpenAI, Google, and ~125 OpenAI-compatible endpoints.
- **Subscription sign-in (OAuth):** ChatGPT (Codex) and GitHub Copilot — usable *alongside* API keys. Claude uses an API key (Max/Team plans include monthly API credits).

Browse with `wstack models` (paginated) or switch at runtime with `/model` in a
session. See [OAuth sign-in](oauth-signin.md) for subscription auth.

---

## Slash commands

Typed inside a running session (REPL / TUI / WebUI). Highlights:

- **Goal & autonomy:** `/goal`, `/sdd`
- **Git:** `/commit`, `/push`, `/sync`, `/gitcheck`
- **Quality:** `/security`, `/chimera`, `/metrics`, `/health`
- **Skills:** `/skill`, `/skill-gen`, `/skill-search`, `/skill-install`, `/skill-import`, `/skill-update`, `/skill-uninstall`
- **Prompts:** `/prompts`, `/prompt`, `/prompt-gen`
- **Runtime:** `/model`, `/plan`, `/context`, `/memory`

See [`docs/slash/`](slash/) for the complete reference for every command.

---

## Modes (20 personas)

WrongStack ships twenty interaction modes (personas) that reshape tone,
verbosity, and defaults — e.g. Teach, Brief, Code Reviewer, plus token-saving
"*-lite" variants of review, audit, plan, debug, test, refactor, and research,
and "*-Deep" variants of review, audit, architecture, debug, test, devops,
refactor, ui-design, teach, learn, and research. Switch modes at runtime; an active
mode prompt overrides conflicting baseline defaults.

---

## Bundled skills (116)

Skills are auto-activating capability packs matched on their trigger sentence.
The bundle covers debugging, code review, codebase navigation, verification
before done, API design, testing, security scanning, refactor planning, git
flow, TypeScript strict mode, modern Node/React, and more. See
[skills](skills.md) for the catalog and [skill authoring](skills.md#writing-effective-skills)
via the `skill-creator` skill.
