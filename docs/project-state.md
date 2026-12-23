# Project storage and private Git snapshots

Run from the main checkout with the repository's supported **Node** (native `node:sqlite` online backup) and Git. Use a private, local filesystem with restrictive permissions. Do not use shared or network-mounted working directories. `.gitignore` does not provide access control or remove tracked files. Check `git ls-files -- .wrongstack/atlas` before regenerating Atlas: previously tracked projections remain tracked until explicitly removed from the index. The project descriptor, evaluation fixtures and Project Kits are intentional repository assets.

## Upgrades to 1.8.19 and later

Close older clients and daemons before starting the updated runtime. On the first eligible CLI or WebUI startup, each previously registered Git project with legacy data is checked independently, including when releases were skipped. This is not an installer sweep. The shared boot path checks the canonical root and any recorded project ID before refreshing metadata. Linked worktrees share the main checkout's state, so the main checkout's `project.json` decides the ID. A checkout without the file gets the recorded ID back. Releases up to 1.8.21 could record the ID of a linked worktree; the main checkout's ID replaces such a record, and the startup prints both IDs. It serializes competing upgrades, checks that Git ignores the staging and final directories and uses the same snapshot and activation logic as the offline command. The new paths take effect in that launch. Existing activations are not recopied.

If a known daemon remains active, source files change, Git cannot confirm exclusion or a snapshot fails, the migration is deferred. Close the other clients, correct the reported problem and relaunch. A malformed project identity defers migration; a new ID in the main checkout that differs from the one recorded from it stops the startup, and the message names both files and the ways out. `wstack project rekey` updates the recorded ID itself. Do not mix old and updated binaries. The original databases remain in home for rollback, not automatic archival.

## Manual migration and diagnostics

- `node scripts/project-state.mjs status` shows the canonical home project directory, active data root and recognized home databases. `WRONGSTACK_HOME` applies. The status command never activates storage.
- `node scripts/project-state.mjs preview` makes an **inactive**, sensitive `.wrongstack/state-preview-*` copy for inspection. Each SQLite snapshot includes committed WAL data and passes `quick_check`. Different files are not a single transaction. Do not promote previews manually.
- Build the changed runtime (`bun run build`) and replace or retire old clients **before** switching. Close all WrongStack clients and daemons for this project and linked worktrees, including the session running this work. Run in a separate PowerShell outside WrongStack:

```powershell
node scripts/project-state.mjs migrate --offline
node scripts/project-state.mjs status
```

Migration takes a fresh copy. It refuses live owner metadata, observed file changes and existing local state. These checks do not replace stopping all writers. Restart only updated clients. Confirm the active path is `.wrongstack/state`, list existing sessions, inspect decisions and query the symbol index. Never run old binaries against the migrated project: they ignore the marker.

| Location | Ownership |
| --- | --- |
| `.wrongstack/` | SAGE, Kanban, vector memory, knowledge graph, Atlas, local caches and project tooling |
| `.wrongstack/state/` after migration | Mailbox DB, session catalog DB, Chronicle journal and metrics, decisions, TechStack, per-checkout indexes, memory document, plan, specs, task graphs, SDD boards, autophase and requirement intakes |
| `~/.wrongstack/projects/<slug>/` | Session transcripts, machine trust, local config, history, daemon discovery, logs, review/browser artifacts, activation marker and original rollback copies |

The home marker `local-state-v1.json` is private to this installation. Back up the entire state directory before cleaning ignored files. Before any new writes, rollback offline by moving the marker aside and preserving the local directory separately. If local writes have occurred, do **not** switch back to stale originals; reconcile the two offline first. After verifying the cutover, archive the original databases and historical index backups outside home with the owners stopped. No automatic deletion or cleanup of old data or previews. Never split SQLite databases from their WAL during manual archival.

## Opt-in automation: record sync and encrypted review inbox

`exchange` is separate from manual database backups and profile Cloud Sync. It never copies raw databases or grants local authority. Each machine publishes signed, encrypted packets to an append-only single-parent commit chain in a dedicated private repository. Offline edits are journaled inside the owning store's transaction; missing rows or files never delete records, and no permission, agent dispatch or prompt injection is imported.

### Record-level synchronization (SAGE and Kanban)

SAGE and Kanban domains use the owner journal (`syncRecords`) instead of whole snapshots. On enrollment the owner installs capture triggers and seeds already-allowed rows once; later writes enqueue changes in `ps_changes` in the same owner transaction. A cycle collects pending `RecordOp` records (`schema`, `projectId`, `domain`, `entityId`, `opId`, `replicaId`, monotonic `seq`, observed `parents`, `kind`, `payload`) from each record domain, packs them into an encrypted signed packet (`records`) and pushes one append-only commit. Pulling delivers incoming ops through the same `syncRecords` operation inside that owner's write transaction, and the cursor advances only after they were durably applied or parked. Outgoing record batches are bounded (at most 100 ops / 512 KiB per owner call). A redelivered own packet confirms publication idempotently.

Merge is causal, not last-writer-wins: the common ancestor comes from recorded `parents`, independent fields merge three-way, SAGE tags union, and Kanban notes merge by unique id while local ordinals stay local. Conflicting or reviewed entities keep their previously applied value; competing content remains in the journal until an explicit resolution op naming the current heads is accepted (a stale resolution is rejected). Deletes are explicit tombstones; delete versus edit conflicts preserve content. Redelivery is idempotent. Missing parents wait and are promoted when their ancestors arrive; unknown schema stops; forked producer sequences or divergent op ids are quarantined or rejected.

Portable SAGE records are memory id, project/file/symbol scope, text, tags and portable relations; status, counters, embeddings, FTS and audit stay local, and private-scope, user or session memories are never exported. Incoming text from another replica is **review-gated**: the adapter parks a merged text change as `review` and keeps the local applied text, while independent tag/anchor merges write through; only an explicit owner resolution writes the new text, and nothing is auto-injected into prompts before that local review. Kanban syncs only project-kind boards as board scaffolding plus `boardId::taskId` task records; leases, tokens, `companionEpoch`, local ordinals, completion evidence and dispatch/approval authority are never transferred.

### Snapshot review inbox (ADR and Atlas)

The remaining snapshot domains (`adr`, `atlas`) keep the inert review inbox: each machine publishes only changed, nonempty domains as whole filtered projections and receives other machines' signed packets under `.wrongstack/state/sync/` for manual review. Concurrent ADR/Atlas changes stay separate and nothing in those packets is applied to live stores. There is no automatic merge, permission import, agent dispatch or prompt injection for this inbox.

### One-time setup

1. Use a trusted build (`bun run build`) and supported Node. Verify `status` reports the canonical `.wrongstack/state/` on every machine. Use one runner per checkout, including its linked worktrees. Never run a scheduler with credentials against code that untrusted branches can replace; use an absolute path to the script in a separate trusted build, with the working directory set to the project. Do not put credentials in the checkout, `.env`, job arguments, shell history or the binding.
2. Use a dedicated **private GitHub.com** repository initialized with only `README.md`. Create a protected branch `ws-<channel>` from that commit. Disallow force pushes and deletion, allow the enrolled accounts to make fast-forward updates via the Git Data API. Verify the numeric account and repository IDs, base SHA, branch head and administrator public key out of band. Pin `trustedHead` at enrollment (initially `base`); keep it fixed. Do not point at the source repo.
3. Provision a separate Ed25519 administrator key and unique Ed25519 keys per device in a secret manager. Use SPKI DER public and PKCS#8 DER private bytes in base64. Generate a fresh random 32-byte project key per epoch. Distribute to enrolled devices via the vault, never Git. Use unique random 16-byte lowercase hex strings for the channel and each replica ID. `keyHash` is lowercase SHA-256 of the **raw** project key bytes. Store the following JSON structure in a private non-repository directory (owner-only ACL; mode 0600 on POSIX). Set `WRONGSTACK_EXCHANGE` to its absolute path. Replace example values; IDs are numbers, not logins.

```json
{
  "enabled": true,
  "root": "D:\\Codebox\\PROJECTS\\WrongStack",
  "accountId": 123,
  "replicaId": "<this device's 32 hex characters>",
  "admin": "<administrator public key>",
  "signature": "",
  "trustedHead": "<verified 40-hex commit>",
  "policy": {
    "version": 1,
    "projectId": "<proj_... from project.json>",
    "repository": "owner/private-state",
    "repositoryId": 456,
    "channel": "<32 hex characters>",
    "epoch": 1,
    "base": "<README-only commit SHA>",
    "keyHash": "<64 hex characters>",
    "domains": ["sage", "kanban", "adr", "atlas"],
    "devices": {
      "<device A replica ID>": {"accountId": 123, "publicKey": "<device A public key>"},
      "<device B replica ID>": {"accountId": 123, "publicKey": "<device B public key>"}
    }
  }
}
```

4. Only on the trusted administrator host, inspect the policy, supply `WRONGSTACK_EXCHANGE_ADMIN` from the vault for `node scripts/project-state.mjs exchange authorize` and copy the returned **signature** into each binding. Share exactly the same policy including key order. Never give the runner the admin private key. Set each machine's own root, replica ID and account. Enroll all devices before starting. This version pins a static membership epoch: for revocation, stop runners, revoke access, preserve the old encrypted inbox and cursor separately, provision new keys, channel, membership and binding. Do not reuse a replica after a restored cursor. Historical packets cannot be recalled.
5. Inject `WRONGSTACK_EXCHANGE_SIGNING` (device private key), `WRONGSTACK_EXCHANGE_KEY` (64 hex digits) and, for network runs only, `WRONGSTACK_EXCHANGE_GITHUB` (fine-grained account token scoped to the private repository with contents read/write) from the OS vault into **only** the trusted process. No secret is needed in the binding.

### Operation

```powershell
node scripts/project-state.mjs exchange preview  # local counts, no upload
node scripts/project-state.mjs exchange once     # pull, apply/deliver records, publish and confirm
node scripts/project-state.mjs exchange inbox    # pending snapshot names and counts
```

A cycle pulls new commits, applies SAGE/Kanban record ops through their owners, queues ADR/Atlas snapshot packets for review, and publishes pending record ops plus changed snapshot domains as one signed encrypted packet. It pushes only a fast-forward single-child commit. A lost push response is reconciled against the remote chain before another write (the remote packet confirms pending ops). The local outbox persists a signed encrypted intent, and retry re-reads current allowlisted data rather than uploading a stale copy. Transient network/server failures get up to three delayed retries in `watch`; authentication, data, membership, history and schema errors stop the process. Correct the cause and restart.

Manual `watch` still requires explicit `"intervalMinutes": 15` at the binding's top level (5–1440) and `node scripts/project-state.mjs exchange watch`. Startup scheduling is opt-in separately, below.

`exchange review PACKET.bin` explicitly creates a **plaintext** `review-PACKET.bin.json` next to the binding without overwriting an existing file for a pending snapshot packet. Treat it as untrusted data; ADRs must enter as proposals for local approval. `exchange ack PACKET.bin` only clears its pending snapshot flag; neither command modifies live domain stores. SAGE/Kanban conflicts and review verdicts stay in the owner journal, not in snapshot review files; an explicit resolution must name the current heads and is published as a new record op. Protect and retire review files separately.

### Project Sync settings and the scheduling opt-in

Desktop Settings → **Project Sync** shows either enrollment guidance or the non-secret binding summary: private repository, this device's replica ID, account, interval (`Manual only` or minutes), and runner state (`Running` with PID, or `Stopped`). It offers one toggle, **Sync on startup** / **Disable startup sync**. The screen has no secret fields: keys stay in the OS vault, and a repository connection is created only through the out-of-band binding file above. The section remounts when the project changes so a late reply cannot land on the next project.

The toggle writes only the top-level `autoStart` boolean (plus optional `intervalMinutes`) in the trusted binding outside the checkout, through the loopback route `POST /api/project-sync/schedule`; `GET /api/project-sync/status` returns the same status. That toggle is the explicit scheduling approval required by the ADR and never touches policy, membership or signatures. Scheduling is off by default.

When, and only when, the binding has `enabled: true` and `autoStart: true` for the matching project root, CLI and Desktop/WebUI startup call the shared coordinator (`startProjectSyncRunner`) and spawn one managed `exchange watch` child. Ownership is a lock at `.wrongstack/state/sync/runner.lock` (a stale dead-PID lock is taken over), with `runner-status.json` and a bounded `runner.log` beside it; a second live runner is refused. Stopping the host releases the child and lock. No auto-start happens without that explicit opt-in, and `autoStart` can be turned off from the same screen.

Scope: active project/file/symbol SAGE memories with portable relations and project-kind Kanban boards/tasks/notes travel as record ops. Portable ADR proposals and clean-tree Atlas data with a manifest remain whole filtered snapshots for the inert review inbox. Excludes user/session memories, session mirrors, leases, approvals, dispatch authority, raw databases and executable projections. Sensitive text screening is heuristic, not a guarantee; select only domains safe to share. A dirty Atlas source or suspicious text (payloads for record ops, whole projections for snapshots) blocks publication; inspect locally rather than disabling protection. AES-256-GCM and device signatures protect content, not Git timing, account or sizes. Limits: record batches at most 100 ops / 512 KiB per owner call, 24 MiB encrypted packet, 64 MiB projected snapshot JSON, 256 commits per catch-up, 8000 tree entries. Preserve the inbox and plan a new enrollment before exceeding limits. No live database backup or full replication is implied.

## Private snapshot exchange

Use a dedicated **private** remote, not a branch or worktree of the source repo. Confirm its visibility and access list with the host. Clone outside the project. Opt in locally; the flag is your assertion, not a remote privacy check. Supply `WRONGSTACK_STATE_KEY` from a password manager as 64 hex digits representing 32 random bytes. Keep a recoverable copy outside both repositories. Use the same key on the receiving machine. Never pass it on the command line.

```powershell
$private = 'D:\Private\WrongStack-state'
git -C $private config --local wrongstack.privateState true
node scripts/project-state.mjs export $private
```

The command prints the new snapshot directory. It does not stage, commit, push or contact a remote. Review and publish **only** that directory in the private clone. With the printed directory name in `$snapshotName`:

```powershell
git -C $private add -- $snapshotName
git -C $private diff --cached --stat
git -C $private commit -m 'Save encrypted project state' -- $snapshotName
git -C $private push
```

On the receiver, fetch the selected revision, verify its provenance, then restore to a **new**, private directory outside the clone:

```powershell
git -C $private pull --ff-only
node scripts/project-state.mjs restore (Join-Path $private $snapshotName) 'D:\Private\Restored-state'
```

Snapshots contain the available SAGE, Kanban and vector SQLite databases, board history, knowledge graph, memory/plan documents and named Atlas outputs. Databases can contain private text and machine identifiers. The exporter excludes mailbox, raw sessions, trust, server metadata, settings, backups, logs, caches and path-specific indexes. Each snapshot uses compressed 16 MiB chunks and an encrypted manifest with AES-256-GCM authentication. Restore checks authentication, chunk checksums and SQLite integrity. Compare record counts and read a known board or memory before using recovered data. Never copy over live stores or reuse stale WAL files. This is snapshot transfer, not automatic conflict resolution or cross-machine identity remapping. Each export is a full copy; Git history grows accordingly. Recovery is limited to the last successfully published snapshot; no scheduled or immutable backup is implied.
