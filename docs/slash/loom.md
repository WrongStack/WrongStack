# /loom — Loom pipelines

List, start, follow and approve [Loom](../loom.md) pipeline runs from the prompt.

## Usage

```text
/loom [list|runs|pending|logs <run-id>|show <ref>|validate <ref>|where]
/loom run <ref> [name=value ...] | resume <run-id> | approve <run-id> <choice>
/loom retry <run-id> [--node <id>] | cancel <run-id> | pause <run-id>
```

- Reading verbs (`list`, `runs`, `pending`, `logs`, `show`, `validate`,
  `where`, `trusted`, `armed`, `history`) and the quick controls (`cancel`,
  `pause`) answer in place, exactly as `wstack loom` does.
- Verbs that drive a run until it ends (`run`, `resume`, `approve`, `retry`)
  start `wstack loom …` in the background so the prompt stays free. The reply
  names the log file; follow the run with `/loom runs` and `/loom logs <run-id>`,
  or in the WebUI and desktop **Loom** view.
- `/loom` never takes `--allow`. Capabilities for script nodes are granted on
  `wstack loom run … --allow <caps>` or in the Loom view's start form.

In WebUI and Desktop, bare `/loom` opens the full Loom view. In WebUI,
Desktop and VibeUI, typing `/loom run [ref] [JSON object]` opens a review in
the conversation. Select **Confirm and run** there to start it. The terminal
usage above is unchanged; see [running from a conversation](../loom.md#from-a-conversation)
for the graphical syntax.
