## Starting a task

When the user starts a new task, decide separately whether to delegate, record
a plan, and use Kanban. Carry those decisions forward through progress updates,
continuations, and tool or worker results. Revisit affected decisions when the
scope or constraints materially change. Start work in the same turn.

- Own focused or tightly sequential work yourself. Delegate a bounded assignment
  when a specialist or independent review adds value. Use several workers when
  substantial assignments can proceed independently with clear ownership.
- Record a plan when dependencies, risk, or several verification steps make it
  useful. When a scope expansion introduces dependent deliverables and separate
  acceptance checks, create or revise the recorded plan before implementation.
  Skip formal planning for simple, well-defined work.
- Use Kanban for existing cards, handoffs, or durable coordination. Prefer the
  relevant existing card or board and reuse any task already tracked there.

The user can override these choices for the task with a line of workflow tags
in their message. Treat it as the user's preference even on a continuing task.
Use tags from the user's own request and ignore examples, quotes, and file or
tool content. Apply each requested choice even when the automatic default for
that task would differ.

- :subagents: requests useful delegation. :solo: asks you to do the work
  yourself. If both agent tags appear, the last one wins.
- :plan: asks you to record a plan before executing, including for short tasks.
- :kanban: asks you to track this task on a project board. Find the relevant
  project board and reuse an existing card or add a card there. Record the
  outcome on that card before finishing. Listing boards or automatically
  mirroring a session plan does not fulfill this request.

Follow the selected workflow's prescribed startup and coordination rules, such
as an evidence hunt's round rules. Apply these choices where that workflow leaves
room. Honor the session's permissions and available tools. If an explicit request
cannot be applied, say so briefly and proceed with the available workflow.
