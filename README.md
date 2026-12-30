<div align="center">

<a href="https://wrongstack.com"><img src="website/public/og.png" alt="WrongStack: AI coding, under your control" width="820"></a>

# WrongStack

**A free, open-source AI coding agent that remembers your project, works as a team, and checks its own work.**

[![release](https://img.shields.io/github/v/release/WrongStack/WrongStack?style=flat-square&color=fd9f02)](https://github.com/WrongStack/WrongStack/releases/latest)
[![license](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)

[Website](https://wrongstack.com) · [Getting started](docs/getting-started.md) · [Documentation](docs/README.md) · [Releases](https://github.com/WrongStack/WrongStack/releases)

</div>

WrongStack reads your code, edits files, runs commands and tests, and hands
parts of a task to specialist agents. Use it from the terminal, the browser or
a desktop app, with the model you choose: a hosted provider or one running on
your own machine.

It is a complete agent, not a wrapper around another coding tool.

## Install

One executable. No Node.js or other runtime to install first.

**macOS / Linux**

```bash
curl -fsSL https://wrongstack.com/install.sh | sh
```

**Windows**

```powershell
irm https://wrongstack.com/install.ps1 | iex
```

Runs on x64 and arm64, including musl Linux. To pin a version, verify the
download by hand or install elsewhere, see the [install guide](docs/install.md).
Update later with `wstack update`.

## Quick start

```bash
cd your-project
wstack
```

The first run helps you sign in and pick a model. Then describe the result you
want:

> Read the CSV import code, reject files with duplicate headers, and run the
> import tests.

Other ways to start:

```bash
wstack auth                                        # add an API key or subscription
wstack "explain how authentication works here"     # one question, then exit
wstack --resume                                    # continue a saved session
```

**You stay in control.** New profiles ask before running commands or writing
files, and wait for you after each turn. When you want less supervision,
`/yolo on` approves eligible tool calls and `/autonomy auto` lets the agent
take the next step by itself. For code you do not trust, start with
`wstack --restricted`. More in [YOLO mode](docs/yolo-mode.md).

## Why WrongStack

- **It remembers your project.** SAGE stores what it learns in a local database,
  tied to the files, symbols and commits it came from, and checks it again as
  the code changes.
- **It works as a team.** A Director splits work between specialist agents, each
  with its own budget and transcript. They share one mailbox across sessions
  and worktrees.
- **It verifies before it says "done".** `/goal` works toward a fixed contract
  and finishes only when the checks pass. Chimera reviews changed files, and
  `/tribunal` reviews a commit, range or branch.
- **It uses any model.** API keys, subscription sign-in, or local models through
  Ollama, vLLM and LM Studio. Give each role its own model, with fallbacks.
- **It has guardrails.** Secrets are encrypted at rest, and every tool call goes
  through a permission policy.

## Choose your surface

| Surface | Start with | Best for |
|---------|------------|----------|
| **Terminal** | `wstack` | Everyday work; a launch menu lets you pick |
| **TUI** | `wstack --tui` | A full-screen terminal with panels |
| **WebUI** | `wstack --webui` | Chat, diffs, sessions and project tools in the browser |
| **VibeUI** | `wstack --vibeui` | A simpler, focused browser workspace |
| **Desktop** | `wstack desktop install` | A native app for several projects at once |
| **HQ** | `wstack --hq` | Watching and steering agents on many machines |

Guides: [WebUI](docs/webui.md) · [VibeUI](packages/vibeui/README.md) ·
[Desktop](apps/desktop-v2/README.md) · [HQ](docs/hq.md)

## Core capabilities

Everything here works without extra plugins.

| Area | What you get |
|------|--------------|
| **Code** | [Built-in tools and a code index](docs/capabilities.md#tools--code-intelligence) with call-graph navigation, plus a [visual code map](docs/capabilities.md#codemap--visual-views) |
| **Memory** | [SAGE](docs/capabilities.md#sage--persistent-long-term-memory): project memory with code anchors, a knowledge graph and recall on every turn |
| **Agents** | [Fleet and Director](docs/capabilities.md#multi-agent-fleet--director), a shared [mailbox](docs/capabilities.md#inter-agent-mailbox), and [roles that learn](docs/capabilities.md#self-improving-roster-agents) how your project works |
| **Autonomy** | [Goals and scheduled jobs](docs/capabilities.md#autonomy--goals), and reusable [Loom](docs/loom.md) workflows |
| **Planning** | [Tasks and Kanban boards](docs/capabilities.md#tasks--kanban--active-work-tracking), and [spec-driven development](docs/capabilities.md#spec-driven-development-sdd) |
| **Review** | [Chimera](docs/capabilities.md#chimera--automatic-code-review) after a session, [Tribunal](docs/capabilities.md#tribunal--verified-changeset-review) for a set of changes |
| **Models** | [Providers and sign-in](docs/capabilities.md#providers--subscription-sign-in), [routing and fallbacks](docs/capabilities.md#model-routing--fallbacks), and a [token-saving mode](docs/capabilities.md#token-saving-mode) |
| **Extensions** | [Plugins](docs/capabilities.md#plugin-ecosystem), [MCP servers](docs/subcommands/mcp.md), [skills](docs/skills.md) and [hooks](docs/hooks.md) |
| **Security** | [Permissions, encrypted secrets and optional project containment](docs/capabilities.md#security--privacy) |

See [all capabilities in depth](docs/capabilities.md).

## Configuration

WrongStack works after sign-in without a config file. When you want to change
something, these are the main places:

| File | Purpose |
|------|---------|
| `~/.wrongstack/config.json` | Your providers, defaults and feature settings |
| `<project>/AGENTS.md` or `CLAUDE.md` | Instructions for the agent in this project |
| `<dir>/AGENTS.md` or `CLAUDE.md` | Extra instructions for one folder |

API keys in the config are encrypted automatically. See
[Configuration](docs/configuration.md) for every option and environment variable.

## Documentation

| You want to | Read |
|-------------|------|
| Learn the everyday workflow | [Getting started](docs/getting-started.md) |
| Look up a flag or command | [CLI reference](docs/cli-reference.md) · [slash commands](docs/slash/README.md) · [subcommands](docs/subcommands/README.md) |
| Fix a problem | [Troubleshooting](docs/troubleshooting.md) |
| Understand the design | [Architecture](docs/architecture.md) |
| Build an extension | [Plugin](docs/plugin-author-guide.md), [tool](docs/tool-author-guide.md) and [provider](docs/provider-author-guide.md) guides |
| Connect another application | [Client API](docs/client-api.md) |
| See what changed | [Changelog](CHANGELOG.md) |

The [documentation index](docs/README.md) lists everything else.

## Contributing

New to the codebase? Follow the [contributor tour](docs/contributor-tour.md)
to trace a prompt from the terminal to a tool call and find where to make a change.

Issues and pull requests are welcome. To build from source you need
[Bun](https://bun.sh) 1.4.3 or later:

```bash
git clone https://github.com/WrongStack/WrongStack.git
cd WrongStack
bun install
bun run setup:bun
bun run build
bun run start:bun
```

Read [CONTRIBUTING.md](CONTRIBUTING.md) before you open a pull request. Report
security problems as described in [SECURITY.md](SECURITY.md), not in a public
issue.

## License

[MIT](LICENSE) © WrongStack contributors
