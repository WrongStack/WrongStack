# Managing WrongStack settings from chat

The CLI and standalone WebUI register four settings tools alongside the existing model, provider, fallback and routing tools. They use the host's active profile, not a path supplied by chat.

1. `config_describe {}` lists domains. Search with `{"query":"quorum"}` or request a full schema with `{"domain":"brain"}`.
2. `config_get {"domain":"chimera"}` returns supported fields from the live configuration. Missing fields are omitted; a plugin may supply defaults when it starts.
3. `config_preview` validates a batch and returns a diff and revision without writing. Example input:

   ```json
   {
     "changes": {
       "brain": { "strategy": "round-robin", "council": { "deliberationRounds": 2 } },
       "chimera": { "fallbackProfile": "strong", "maxFiles": 30, "cascadeOn": "critical" }
     }
   }
   ```

4. After reviewing the diff, pass the same `changes` and returned `revision` to `config_apply`. This is a confirmation-gated profile write. If the preview is stale, inspect and preview again. Verify with `config_get`. Restart for settings read at startup, including existing Brain and plugin instances.

Supported domains: `brain`, `chimera`, `autoReview`, `refiner`, `routing`, `fleet`, `context`, `sage`, `preferences`, `runtime`. Objects merge by field. Arrays replace the whole list. Only fields whose schema explicitly accepts `null` support removing an override. The preview represents absent values as `null`.

Use `favorite_manage` and `fallback_profile_manage` before referencing a new model or profile. `agent_model_assign` still owns role routing. Chimera explicit fallbacks precede its named profile; `autoReview` is a separate mid-session reviewer. Use `system_config_view` with `section: "doctor"` for model configuration diagnostics.

There is no arbitrary path editor. Credentials, commands, hooks, unrelated plugin settings and raw configuration documents are not exposed by these four tools. Use the existing dedicated credential flow instead of including secrets in chat.
