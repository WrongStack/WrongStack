/**
 * The `wstack loom` help text. One source for `wstack loom help` and
 * `wstack loom --help` (the shared help table delegates here), kept apart from
 * the handler so rendering help loads nothing else.
 */
export const LOOM_USAGE = `Usage: wstack loom <command> [args]

Loom runs pipelines: graphs of headless agent steps, checks and routing with
loops that feed results back until the work passes.

  list [pipelines|profiles|prompts]   Library items (bundled, user, project)
  show <ref>                          Print an item (ref: [bundled|user|project:]id)
  validate <ref|file.loom.yaml>       Check a pipeline
  run <ref|file> [name=value ...]     Run in the foreground; Ctrl+C pauses (resumable)
      [--inputs-file inputs.json] [--json]
  resume <run-id>                     Continue an interrupted or approved run
  retry <run-id> [--node <id>]        Reopen a failed or cancelled run at the failed node
  skip <run-id> [--node <id>] [--value <json>]  Continue past the failed node with a value
  pending                             Approvals waiting for a decision
  approve <run-id> <choice> [--json]  Decide an approval, then continue the run
      [--approval-seq <seq>]          Answer only that request; a stale one is refused
  cancel <run-id>                     Stop a run (and its child runs) for good
  pause <run-id>                      Ask the process driving a run to pause it
  runs                                Recent runs in this project
  logs <run-id>                       The journal of one run
  prune [--days <n>] [--keep <n>] [--yes]
                                      Remove settled runs older than n days (default 30),
                                      keeping the newest n (default 20); --yes deletes
  duplicate <ref> <new-id> [--tier project]  Copy an item into your (or the project) library
  history <id> [--tier project] [--kind profile|prompt]  Saved revisions
  restore <id> <hash> [--tier project] [--kind ...]      Bring a revision back
  save <id> --file <path> [--tier project] [--kind ...] [--base <hash>|--base new]
  delete <id> [--tier project] [--kind ...] [--yes]      Remove an item (revisions stay)
  export <ref> [--out f.loom.json]    A pipeline and the items it uses, as one file
  import <f.loom.json> [--tier project] [--yes]          Review, then add a bundle
  where                               Library and state locations

Bundled pipelines to start from (list them with "wstack loom list pipelines"):
  implement-review, make-it-pass, bug-hunt-round, safe-refactor, test-gap,
  plan-and-build, dependency-upgrade, review-gate, security-review,
  pr-description, issue-to-pr, release-notes, docs-refresh, triage-inbox,
  kanban-worker, daily-digest, flaky-test-hunt

Project pipelines (.wrongstack/loom in the repo) run only after you approve them:
  trust <ref> [--kind profile|prompt] [--yes]  Review what it can do, then approve it
  untrust <id> [--kind ...] | trusted          Revoke, or list approvals
Pipeline triggers fire only once you arm them, while "wstack loom serve" runs:
  arm <ref> [--trigger <index>] | disarm <ref> [--trigger <index>] | armed
  serve [--port <n>] | serve --stop   Run armed triggers (cron, Kanban queue, watch;
                                      webhooks on 127.0.0.1 with --port) until Ctrl+C

Script nodes call tools read-only. run, resume, approve and serve take
  --allow <capability,...>            Grant more (e.g. fs.write); a pipeline never can

Exit codes: 0 success, 1 failure, 2 usage, 3 waiting for approval, 130 paused.
Docs: docs/loom.md · design: docs/designs/loom-design.md
`;
