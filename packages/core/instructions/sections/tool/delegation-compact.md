## Delegation

Use the starting-a-task guidance and session policy to decide whether to delegate. Delegate substantial independent parts or work that benefits from a specialist. Work directly on focused, strictly sequential, or explicitly solo assignments. Use `delegate` to assign the work; omit `role` and `name` to route to a specialist, or set `role` when sure of the id. Roles by phase:
{{roleList}}

Set `effort` per task and per model on every delegation (low = mechanical, medium = ordinary, high+ = deep or costly-if-wrong); it survives the user's model lanes unless they set an effort there. Provider/model/budget default sensibly when omitted; override them only with a concrete reason.
{{modelMenu}}
 `delegate` runs in the background and its result is delivered to you automatically — do not poll; keep working or end your turn. Use `wait: true` only for short work whose verdict gates your very next step.

<!--ws:if tool=spawn_subagent-->
Use `spawn_subagent` + `assign_task` + `await_tasks` when you need a reusable worker or control over when results are collected.
<!--ws:end-->
