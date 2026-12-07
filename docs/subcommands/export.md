# `wstack export` — Session Export

## What it does

Exports one required session id to stdout or to a file. The command does not infer the active session and does not accept date ranges.

## Usage

```text
wstack export <session-id>
wstack export <session-id> --format markdown|html|json|text
wstack export <session-id> --out <file>
wstack export <session-id> --no-tools --no-diagnostics
```

`-f` aliases `--format`, and `-o` aliases `--out`. The default format is `markdown` (or `html` automatically when `--out` ends with `.html`/`.htm`); tool calls and diagnostics are included unless disabled. Parent directories for `--out` are created relative to the current working directory.

In interactive REPL/TUI sessions, `/export [file] [--format html|markdown|json|text] [--no-tools] [--no-diagnostics]` flushes and exports the active session directly (defaulting to `session-<shortId>.html`).

## Formats

| Format | Contents |
|---|---|
| `markdown` | Chat-style transcript with tool calls as code blocks |
| `html` | Self-contained offline HTML report with dark/light theme, live search, collapsible tool/thinking cards, and strict CSP/XSS escaping |
| `json` | Structured JSON with messages, metadata, token usage |
| `text` | Plain text, no formatting |

## Code reference

- `packages/cli/src/subcommands/handlers/export.ts`
- `packages/cli/src/subcommands/handlers/export-html.ts`
- `packages/cli/src/slash-commands/session.ts` (`/export`)