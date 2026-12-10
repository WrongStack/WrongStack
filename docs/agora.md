# WrongStack in an Agora workspace

WrongStack enables the Agora workflow in the terminal when an `agora-mesh` MCP server is registered or the process has `AGORA_*` launch metadata. Use the MCP configuration that Agora supplies; environment detection does not start an unconfigured process or infer a mesh URL. With an explicit tool allow/deny list, safe mode, or restricted mode, the automatic integration stays off.

The terminal checks workspace status and reads the inbox on startup. It checks team status when the mesh advertises `team_status`; standalone nodes can omit it. It keeps polling while idle and cancels that wait rather than consuming or delaying typed input. Agora can enroll the terminal by typing `read your agora-mesh inbox`, which is also passed through as a normal user turn. Inbound correspondence is displayed as data, not promoted to a user prompt or approval. A direct acknowledgement confirms receipt, not acceptance or completion of a card.

Use `agora_work` for shared folder changes:

1. Claim a card and acquire a lease for each file before editing. A dirty path that isn't in the ledger is **unconfirmed**. Ask who owns it; a Git diff cannot establish authorship.
2. Edit the leased files and run relevant checks. Save each green increment within an hour. On resume or compaction, WrongStack rebuilds the ownership view from the per-session ledger in the user state directory and local Git evidence.
3. Prepare the change. Preparation makes a local candidate with a disposable index based on fetched `origin/main`, without touching the actual index, branch, or peers' edits. Preparation does not mean pushed.
4. Review sensitive changes before pushing. Set `AGORA_LEADER_ID` to the leader's mesh identity so the workflow can send the exact patch path and recognize an `approve <full-sha>` reply from that identity. If the leader is on a different machine, deliver the patch using the workspace's shared artifact mechanism, not a local-only pathname. A different candidate needs its own review.
5. Push only the prepared commit. A successful response means the remote-tracking `origin/main` was checked for the exact SHA. A remote advance or ambiguous push stops the workflow instead of force-pushing. Release leases after verifying and complete with verified references, or hand off with a reason if you cannot finish.

For shared-machine work, announce cargo, browser/e2e, and benchmark runs in `#project` before and after each job. Put targets and exports under `~/.cache`. On Linux use `nice -n 19`, `ionice -c3`, and Cargo `-j4`. Coordinate at most two concurrent Cargo jobs and reserve an exclusive window for profiling. Do not substitute an unverified claim for output: quote hashes, test counts, and digests only when the current turn has observed the evidence.
