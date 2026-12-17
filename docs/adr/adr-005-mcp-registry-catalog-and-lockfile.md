# Architecture Decision Record — 005: MCP Registry Catalog and Lockfile

| Field | Value |
|---|---|
| **Date** | 2026-12-16 |
| **Status** | Proposed |
| **Deciders** | Owner decision needed on the open items below |
| **Supersedes** | — |
| **Superseded by** | — |

## Context

The bundled MCP presets (`packages/core/src/infrastructure/mcp-servers.ts`) are the only
catalog today. `wstack mcp search` (read-only, bundled presets only) now reports how each
server's executable is pinned. Of 33 bundled presets:

- **9 unpinned** — `block`, `brave-search`, `everart`, `github`, `gitlab`, `google-maps`,
  `postgres`, `puppeteer`, `slack`. Every one points at a package that is deprecated or
  archived on npm ("Archived and unmaintained; no security guarantees" or "no longer
  supported"), so there is no maintained version to pin.
- **14 pinned** — `playwright`, `zai-vision`, `brave-search-official`, and (since 2026-12-17) `aws`, `docker`, `fetch`,
  `filesystem`, `git`, `memory`, `minimax-vision`, `sentry` (now `@sentry/mcp-server`), `sequential-thinking`, `sqlite`,
  `ssh`, each fixed to the version `latest` resolved to on that date, so behavior did not
  change.
- **6 remote** — HTTP endpoints (`context7`, `github-official`, `gitlab-official`, `sentinel`,
  `zai-web-search`, `zai-web-reader`); the server operator controls the code.
- **4 local** — WrongStack's own `wstack mcp serve …` servers.

`packages/mcp/tests/preset-pin-ratchet.test.ts` fails if a preset becomes unpinned or a new
unpinned preset is added; the known-unpinned list there may only shrink.

The roadmap plan (`competitive-roadmap-2026-2027/11-mcp-registry-and-installation`) requires
that a catalog entry cannot silently change the installed executable. The bundled presets do
not meet that bar today.

## Decision (proposed)

1. **Catalog entries pin an immutable artifact.** An entry names a package and an exact
   version; an installable entry also carries an integrity digest. A range, a dist-tag or
   `latest` is not installable.
2. **Installation writes a lockfile**, never executable configuration derived from a project
   file. The lockfile is user-global (or project-local private) config, stripped from
   in-project config like other executable settings, and records `{ name, source, spec,
   digest, installedAt }`.
3. **Install is `addMcp` plus a lock entry.** It reuses `packages/mcp/src/manage.ts`; the CLI,
   slash command and WebUI share it. No surface gets its own installer.
4. **Catalog text is data.** Names and descriptions are bounded, rendered as text, and never
   reach a prompt or a config field. Remote catalogs are fetched through the existing fetch
   guard with page and size caps, as `collectCatalogPages` does for MCP resources.
5. **Offline start uses the lock** and the cached manifests; it does not consult the registry.
6. **Search stays read-only.** It writes nothing and uses no network unless the user
   configures a catalog source.

## Delivered so far

- `wstack mcp search [query]` over the bundled presets, with the pin column
  (`packages/mcp/src/preset-search.ts`).
- The 9 deprecated presets say "Deprecated package" in their description, naming the
  successor preset where one exists (`github-official`, `gitlab-official`,
  `brave-search-official`, `playwright`); `mcp-servers.test.ts` keeps the label in place.

## Open owner decisions

- **Replace or remove the 9 deprecated presets.** Pinning an archived package only freezes
  unmaintained code. `github` now has a first-party alternative, the `github-official` preset
  (GitHub's hosted server at `api.githubcopilot.com/mcp/`, PAT sent as a bearer token; not
  available for GitHub Enterprise Server). It is additive: `github` keeps running the
  archived package so no existing config changes behavior or sends its token somewhere new.
  Open: whether to retire `github` and how to migrate configs. The same additive pattern now
  covers `gitlab` and `brave-search` (2026-12-17): `gitlab-official` is GitLab's own server at
  `gitlab.com/api/v4/mcp` (GA on every tier; it rejects legacy personal, project and group
  tokens, so it reads a fine-grained token from its own `GITLAB_MCP_TOKEN`, sent as a bearer
  token; MCP access must be allowed for the top-level group on gitlab.com or for the
  instance), and
  `brave-search-official` runs Brave's `@brave/brave-search-mcp-server@2.2.0`, which reads
  `BRAVE_API_KEY` rather than the old preset's `BRAVE_SEARCH_API_KEY`. Swapping the old
  presets in place would have left existing configs without a usable token, because stored
  entries are merged over the preset on every start. `postgres`/`block` and `sqlite` need an
  owner choice; `everart`, `google-maps`, `puppeteer` and `slack` have no maintained
  successor evaluated yet (`playwright` already covers browser use).
- **`sentry` ran an unverified package — replaced (2026-12-17).** The preset ran
  `sentry-mcp@0.0.1`, published by one individual with no repository, and handed it a Sentry
  token. It now runs Sentry's own `@sentry/mcp-server@4.8.0` (maintained by `sentry-bot`),
  a stdio server that takes the same `SENTRY_AUTH_TOKEN`. Tool names may differ from the old
  package; self-hosted Sentry needs `SENTRY_HOST`/`SENTRY_URL`, which the preset does not yet
  pass through.
- **Single-maintainer packages.** `docker-mcp` (one individual) and `mcp-ssh-manager` (one
  individual) are pinned but not vetted; `aws` (`@yawlabs/aws-mcp`) is a company package last
  published the day before it was pinned.
- **Catalog source.** Default is no remote source; a user-supplied catalog file or URL is
  opt-in. Whether a first-party hosted catalog exists is undecided.
- **Digest scheme.** npm `integrity` (sha512) and PyPI hashes differ; pick one
  representation for the lockfile.
- **Signing.** Signed catalog metadata versus checksum-pinned only.
- **Revocation.** What happens to a locked server whose version is withdrawn.

## Consequences

Pinning makes updates explicit and reviewable at the cost of maintenance on the preset list.
Nothing here changes behavior for existing configs until an install command ships.
