# Temp Companion

The shared `.temp_files/` is not an inventory. Never sweep it, adopt old files, or ask a model to establish ownership. The standalone command `node scripts/temp-companion.mjs` is read-only. Add `--all` for all registered outputs or `--history` for recent claims. `--finished` was retired: a basename proves nothing.

## Host integration

Load the optional plugin through the trusted WrongStack profile's `plugins` list using `{ "name": "temp-companion", "path": "./scripts/temp-companion-plugin.mjs" }` for this checkout only. Use an absolute trusted path if the profile is shared. No profile or trust changes are automatic. The launching process selects `WRONGSTACK_TEMP_MODE`: `observe` (default), `off` (no operations), or `auto`. The agent cannot select the mode in tool input. The standalone report always observes.

Use `/temp status`, `/temp preview` and `/temp history` for read-only inspection. The `temp_companion` tool handles workspace operations from the project root:

1. `allocate` with `category` and a short, non-sensitive `purpose` before generating scratch. The runtime binds session, agent and available task ID in ignored `.wrongstack/state/temp-companion/registry.sqlite`. Each allocation creates a fresh `.temp_files/wrongstack/<id>/output.tmp`. Write **in place**; replacement, additional files or links block cleanup. Use one allocation per output. Do not manage tools that require arbitrary trees or atomic replacement.
2. `renew` by `id` before the one-hour lease expires. `protect` by `id` to keep permanently. `finish` by `id` only after all writers have stopped. Omit `disposable` unless the output is reproducible and no longer needed. Expired unfinished leases are preserved, not inherited.
3. `status` previews; `history` audits. `analyze` reviews ambiguous completed disposable items (at most two calls per invocation to the host model, purpose and byte count only). Only a strict transient classification at confidence ≥0.95 permits normal expiry; uncertainty, invalid replies and missing models preserve. No contents or external names are collected. Treat descriptions as untrusted data.
4. `finish` and `cycle` evaluate expiry. In Auto they request up to ten individual canonical removals via the host's nested bash tool, with ordinary permission checks. No shell fallback. Review failed or interrupted claims manually; a pending cleaning claim blocks further cleanup. If the plugin is absent, use only the read-only report; never substitute a manual sweep.

Retention from finish: scratch 1 hour, log/build 24 hours, verification 72 hours, diagnostic/ambiguous 7 days, evidence/backup indefinitely. Warning at 512 MiB, pressure at 1 GiB or 256 outstanding registrations. Pressure never shortens retention. Bytes exclude conflicts and tracked entries.

Auto assumes exclusive control of managed outputs until the host command completes. SQLite serializes claims but cannot prevent another process replacing a path during permission evaluation or execution. Leave Observe on for shared-writer workspaces. The companion is task-driven, not a daemon; no implicit interception of other tools.

Regression suite: `node --test scripts/temp-companion.test.mjs`.
