# `wstack projects` — Project Registry

## What it does

Lists the projects WrongStack was started in, most recently used first, from
`~/.wrongstack/projects.json`.

```text
wstack projects
  acme-web-1a2b3c    2026-05-20T09:12:44.100Z  /home/user/acme-web
  api-server-4d5e6f  2026-05-18T16:03:10.512Z  /home/user/api-server
```

Each row shows the project's slug, when it was last opened, and its root.
`--json` prints `{ "projects": [...] }`.

## Code reference

- `packages/cli/src/subcommands/handlers/projects.ts`