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
server's executable is pinned. Of 30 bundled presets:

- **16 unpinned** — a package runner (`npx -y`, `uvx`) with no exact version. The code that
  runs can change between two starts with no change to the preset or to the user's config.
- **6 pinned** — `playwright`, `zai-vision`, and (since 2026-12-17) `filesystem`, `memory`,
  `git`, `sqlite`, each fixed to the version that `latest` resolved to on that date, so their
  behavior did not change.
- **4 remote** — HTTP endpoints; the server operator controls the code.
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

## Open owner decisions

- **Pin the 16 remaining unpinned presets.** Each needs a verified version and a decision on
  who bumps it. Until then they re-resolve on every start.
- **`github` preset targets an archived package.** `@modelcontextprotocol/server-github` is
  marked deprecated on npm ("Archived and unmaintained; no security guarantees"), so pinning
  it does not help. Replace it (for example with GitHub's own MCP server) or remove it. The
  same applies to `mcp-server-sqlite`, whose last release is 2025-04-25; it is pinned to that
  release but is not receiving updates.
- **Catalog source.** Default is no remote source; a user-supplied catalog file or URL is
  opt-in. Whether a first-party hosted catalog exists is undecided.
- **Digest scheme.** npm `integrity` (sha512) and PyPI hashes differ; pick one
  representation for the lockfile.
- **Signing.** Signed catalog metadata versus checksum-pinned only.
- **Revocation.** What happens to a locked server whose version is withdrawn.

## Consequences

Pinning makes updates explicit and reviewable at the cost of maintenance on the preset list.
Nothing here changes behavior for existing configs until an install command ships.
