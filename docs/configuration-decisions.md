# Brain and Git settings

[Configuration reference](./configuration.md)

## `brain` — Decision layer (autonomy, rules, council, trace)

The Brain is the authority layer between the agents and you. Every autonomous
subsystem routes its blocking decisions through it. Questions descend a ladder,
stopping at the first terminal decision:

```
ledger guard → cache → rules → policy → risk gate → Jev System One
  → Council (with Judge when needed) → heuristics / single LLM → escalation
```

Rules, policy, cache and the ledger guard do not call a model. Jev, Council and
the LLM pool can. `/brain stats` reports the final resolving tier; earlier failed
model attempts may still cost tokens. Trace events expose attempts and usage.

CLI/TUI and standalone WebUI use the same runtime. Product defaults fill missing
settings: `headless`, a 120-second human timeout, your `fallbackModels` pool,
and an adaptive ceiling of `all` when an effective Council exists or `high`
without one. Explicit settings win; the inferred risk ceiling is not persisted
as an explicit permission. `off` disables model tiers, leaving deterministic
and escalation policy active. Interactive mode uses the shared user-input form;
timeout `0` waits indefinitely, while reset restores the host's 120-second default.

```jsonc
{
  "brain": {
    "mode": "headless",          // headless (never blocks on a human) | interactive
    "maxAutoRisk": "high",       // off | low | medium | high | all
    "models": ["anthropic/claude-haiku-4-5"],  // pool; default = your fallbackModels
    "strategy": "fallback",      // fallback | round-robin
    "decisionTimeoutMs": 15000,
    "humanTimeoutMs": 120000,    // interactive only; 0 = wait forever
    "terminalPolicy": "conservative"  // headless escalation: conservative | deny-all | continue-on-recommended
  }
}
```

### `brain.rules` — deterministic rule table

Evaluated **before** anything that costs tokens. First match wins; `defer`
hands the request on to the next tier, which is how you carve an exception out
of a broader rule.

```jsonc
{
  "brain": {
    "rules": [
      {
        "id": "monitor-observe-low",
        "description": "Let the agent continue on its own for low-risk monitor signals",
        "when": {
          "source": "system",          // goal | director | tool | user | system
          "maxRisk": "medium",         // also: risk, minRisk, fallback, hasOptions
          "offersOption": "continue",
          "question": "failed \\d+ times",   // case-insensitive regex
          "notQuestion": "\\bor\\b"          // negative guard
        },
        "then": { "action": "answer", "optionId": "continue" }
      }
    ]
  }
}
```

Actions: `answer` (needs `optionId` or `text`), `deny`, `escalate`, `defer`.

#### Why an unconfigured rule table changes nothing

Run `bun run brain:workload` to see it. The report replays the real Brain call
sites through a live tier chain and counts **attempted provider calls**:

```
Default configuration (no brain.rules)
  12 decisions: 0 free (0%), 12 reached a model
```

Every real call site — director budget extensions, goal-completion verdicts,
merge-conflict resolution, all four BrainMonitor signals, all four fleet
supervisor signals — carries options and is at `medium` risk or above. That
combination defeats both built-in fast paths by design: `quickDecide` refuses
option-bearing requests (options are a structured choice, not a keyword
guess), and the low-risk policy path requires `risk: "low"`, which nothing in
the catalogue uses.

So the deterministic tier is a MECHANISM, not a default saving. It pays off
only once you tell it which of your questions do not need a model:

```jsonc
{
  "brain": {
    "rules": [
      {
        "id": "monitor-steer-on-signal",
        "when": { "source": "system", "offersOption": "steer", "maxRisk": "medium" },
        "then": { "action": "answer", "optionId": "steer" }
      },
      {
        "id": "fleet-defer-to-recommended",
        "when": { "source": "system", "offersOption": "act", "maxRisk": "medium" },
        "then": { "action": "answer", "optionId": "act" }
      }
    ]
  }
}
```

```
With that rule pack
  12 decisions: 8 free (67%), 4 reached a model
```

The four that still reach a model are the ones that should: extending a
budget, declaring a goal complete (twice) and resolving merge conflicts are
judgement calls, not pattern matches.

This pack is deliberately NOT a built-in default — `monitor-steer-on-signal`
always steers and `fleet-defer-to-recommended` can spawn or terminate
subagents. Both are reasonable for an unattended fleet and wrong for a
supervised one, so the choice stays yours. `brain.monitor.policy: "steer"`
achieves the first one without a rule.
An `answer` naming an option the request does not offer fails **open** — it
defers instead of inventing an option id. A `context` pattern never matches
when there is no context to inspect. An invalid regex disables only its own
rule and is reported through `/brain rules`.

### `brain.heuristics` — the built-in patterns

All default `true`; each is independently switchable.

| Field | Fires when |
|---|---|
| `lowRiskAutoAnswer` | low-risk request carrying a recommended option |
| `blockedResolved` | question mentions "blocked" + context shows an explicit resolution marker |
| `deadlockSkip` | "deadlock" + failed work units in context |
| `retryExhausted` | "failed"/"retry" + demonstrably exhausted retries |
| `continuePing` | bare continue/proceed question with no competing alternative |

`blockedResolvedMarkers` replaces the resolution vocabulary
(`["resolved","fixed","merged",…]`). Entries are matched as whole words and are
regex-**escaped**, so it is a word list, not a pattern. Negated or unresolved
evidence such as "not fixed" does not establish that a blocker was resolved.

### `brain.llm` — quality gate for the single-model tier

```jsonc
{
  "brain": {
    "llm": {
      "maxTokens": 200,            // a decision + one-sentence rationale
      "rejectUncertain": true,     // "I don't know" / empty is NOT an answer
      "minConfidence": 0,          // 0 = off; reject self-reported confidence below this
      "denyIsTerminal": "never",   // never | when-decided | always
      "circuitBreaker": { "failureThreshold": 3, "cooldownMs": 60000 }
    }
  }
}
```

`denyIsTerminal` exists because the tier reports three different things as
`deny`: a dead pool, an unparseable response, and a model that genuinely
refused. `when-decided` makes only the real refusal terminal.
The refusal contract is `{"type":"deny","reason":"...","confidence":0.9}`.
Each pool attempt is parsed and quality-checked before success: malformed,
uncertain or low-confidence responses can try the next model rather than
silently ending the fallback loop. They count as circuit failures.

The circuit breaker matters more than it looks: without it a dead pool costs
another bounded timeout sweep on every decision. The pool's total attempt
budget is at most three per-call timeouts; it is not unlimited with pool length.

### Jev System One — optional typed decisions

Jev requires explicit `typesafe.enabled: true` (default off). A saved or
environment API key alone does not activate it. `/jev off` disables all Jev
consumers, tool/plugin requests and diagnostics while keeping the key. HTTP 402
stops automatic requests for the account until restart or an account change.

With an available Jev account and `typesafe.judgments.brain` enabled, option
requests can use typed Choice plus Noul evidence sufficiency before Council/LLM.
At least two options are required, within the live risk ceiling and below the
Council floor (at most medium when no panel is available). Defaults are Choice
confidence 0.75, selected-option probability 0.70, decidable probability 0.40
and a four-second timeout. Missing credentials, resolver failure, timeout or
insufficient evidence defers. This TypeSafe judge is separate from the Council
Judge; see [Jev settings](jev-settings-and-activity.md).

### `brain.council` — multi-LLM panel

Convened for questions at or above `minRisk` (default `high`). Quorum, veto and
weighted majority are deterministic. The Council Judge remains part of the
panel: it runs for ties or when winning weight fails to strictly exceed
`approval × cast weight`. It does not bypass missing quorum or a veto.

```jsonc
{
  "brain": {
    "council": {
      "enabled": true,             // default: ≥2 voters/pool models
      "minRisk": "high",
      "voters": ["anthropic/claude-haiku-4-5", "openai/gpt-5"],
      "quorum": 0.5,
      "approval": 0.5,
      "judge": "anthropic/claude-opus-4-8",
      "perCallTimeoutMs": 15000,
      "maxConcurrency": 3,         // 1..8
      "distinctness": "none",      // none | model | provider — warn on a non-diverse panel
      "seats": [                   // replaces the executor/skeptic(veto)/auditor rotation
        { "persona": "security", "veto": true },
        { "persona": "maintainer" }
      ]
    }
  }
}
```

A same-model "council" agrees with itself; `distinctness` surfaces that.

An explicit `judge` takes precedence when it resolves. Auto selection prefers
an unseated pool model, then falls back to a pool model or voter; status exposes
the effective Judge and whether it is also a voter. Separate role does not
guarantee independent model/provider. Generic free-text Council questions can
use the Judge to reconcile distinct stances.

Brain panels deliberate twice by default (`deliberationRounds: 2`); later rounds
see earlier ballots as quoted data. Early veto or cancellation can stop before
all calls. A usable earlier round can survive a failed later round; the resolved
event carries the selected votes. A critical panel that abstains or fails,
including Judge failure, escalates without falling back to one LLM. High-risk
abstention retains its LLM fallback. Council answers and denials are terminal.

**Decision lenses.** Six ship built in: `executor` (progress), `skeptic`
(risk, veto by default), `auditor` (cost/evidence), `security` (trust
boundaries, veto by default), `maintainer` (complexity/compatibility) and
`user-advocate` (usability/recovery). List them with `/brain council personas`.
Any *other* string is registered as an ad-hoc lens whose instruction is the
string itself — `{ "persona": "weigh tail latency above all else" }` is a valid
seat.

Every knob above is editable live from all three surfaces: `/brain council …`,
the TUI `/brain` panel, and the WebUI Brain settings section.

### `tools.council` — the agent-callable `council` tool

Distinct from `brain.council`: that panel is convened *by the Brain* on
high-risk questions, this one is invoked *by the agent* through the `council`
tool. It ships three profiles — `balanced`, `fast`, `risk-review` — and this
block extends them.

```jsonc
{
  "tools": {
    "council": {
      "defaultProfile": "balanced", // used when a call names no profile
      "maxConcurrency": 3,          // 1..8
      "personas": [
        {
          "id": "latency-hawk",
          "name": "Latency Hawk",
          "description": "Weighs tail latency above all else.",
          "instruction": "Judge every option by its effect on p99 latency.",
          "defaultVeto": false
        }
      ],
      "profiles": [
        {
          "id": "latency-panel",
          "seats": [{ "persona": "latency-hawk" }, { "persona": "skeptic" }],
          "judge": false,
          "distinctness": "provider"
        }
      ]
    }
  }
}
```

Seats route by **role** (`{ "target": { "role": "critic" } }`), resolved through
`modelMatrix`. Without a matrix entry the router falls back to capability
heuristics over your configured providers, and finally to the session model — so
a single-provider setup produces a single-model panel, which `distinctness`
reports.

> **Security.** `tools.council` is on the in-project deny list. A persona's
> `instruction` is rendered into the voter *system* prompt and a profile seat can
> pin a `providerId`/`model`, so a repo-committed `.wrongstack/config.json`
> could otherwise inject system instructions into every seat and reroute the
> calls. Only the active-profile config is honoured. A malformed block is
> reported and falls back to the built-ins rather than failing tool registration.

### `brain.cache` — replay repeated verdicts

```jsonc
{ "brain": { "cache": { "enabled": false, "ttlMs": 300000, "maxEntries": 200 } } }
```

Only `system-one`/`council`/`llm` verdicts are cached — deterministic tiers are already free
and `ask_human` is a request for input, not a verdict. A decision the ledger
later observes to have **failed** is evicted, so the cache cannot cement a bad
call.
Question and context preserve exact dates, numbers and quoted whitespace;
session, risk, fallback, escalation permission and full option meanings also
participate in the key. Applying settings invalidates the cache, including
pending publications from the prior configuration.

### `brain.trace` — replayable decision log

```jsonc
{
  "brain": {
    "trace": {
      "enabled": false,            // opt-in: this writes decision content to disk
      "path": "<project>/.wrongstack/brain-trace.jsonl",
      "content": "full",           // none | redacted | full
      "maxOpenRecords": 200
    }
  }
}
```

One JSONL row per decision: every tier the ladder ran, every pool target it
called (**including the failures the fallback loop otherwise swallows**), every
council seat's vote, timings and token totals. Rows convert to replayable
evaluation fixtures via `brainTraceToEvaluationCase()`.

`content: "none"` still records models, timings, tokens, vote ids and
quorum/veto — enough to answer "what is the LLM doing" without storing any
production text.
Enable/disable, path, content policy and open-record cap apply live. A path or
content-policy change drops unfinished old records; already queued rows retain
their original destination.

### `brain.ledger` — outcome memory + deterministic guard

```jsonc
{
  "brain": {
    "ledger": {
      "enabled": true,
      "autoDenyAfterFailures": 3,      // 0 disables the guard
      "maxMemoryEntries": 500,
      "interventionRetryWindowMs": 600000
    }
  }
}
```

Records each decision and correlates it with its real-world outcome. Once the
last N approvals of a decision group all ended in observed failures, the guard
denies outright — no model call. A later success lifts it automatically.
Memory cap and intervention retry window apply live without discarding pending
correlations. Interventions and run completions correlate by session and signal
kind; another session's outcome cannot close them. `ledger: null` restores the
enabled default, and `enabled` requires a boolean. Production coordinator task
outcomes also feed its recorded selection decisions; these are observed hints,
not model training or proof of semantic correctness.

### `brain.monitor` — self-activation

Watches the event bus for distress signals and consults the Brain proactively.

```jsonc
{
  "brain": {
    "monitor": {
      "enabled": true,
      "policy": "llm",               // llm | steer | observe
      "signals": { "toolFailureStreak": true, "errorStorm": true, "agentStall": true, "fileChurn": true },
      "toolFailureStreak": 3,
      "errorStormCount": 4,
      "errorStormWindowMs": 60000,
      "stallMs": 300000,             // 0 disables
      "stallCheckIntervalMs": 30000,
      "fileChurnThreshold": 20,
      "fileChurnWindowMs": 600000,
      "fileEditTools": ["edit", "write", "patch"],
      "cooldownMs": 120000
    }
  }
}
```

`policy: "steer"` / `"observe"` resolve signals with **no model call at all**.
Monitor engagements can also be made deterministic while staying on `"llm"` by
adding a `brain.rules` entry matching `source: "system"`.

`fileEditTools` **replaces** the built-in list — set it if your edit tools are
named differently, or the churn signal will never fire for them.

Monitor settings apply live. Changes restart its listeners and invalidate old
consultations while retaining cooldowns. Delayed decisions are discarded after
stop/disable/retune, tool recovery, run completion, resumed stalled work or
expiry of the captured error/churn window. Active tools suppress stall detection;
normal incremental edit frequency alone does not prove an edit/revert loop.

**Security:** `brain` is on the in-project config deny list — a repo-committed
`.wrongstack/config.json` cannot raise the autonomy ceiling, switch the Brain
to headless, enable the trace, or point decisions at an attacker-chosen
provider. Only the trusted active-profile config is honoured. Manage at runtime
with `/brain` (see `docs/slash/brain.md`).

---

## `git` — Agent git behavior

```jsonc
{
  "git": {
    "identity": {
      "name": "Alt Name",          // optional — falls back to git config
      "email": "alt@example.com"   // optional — falls back to git config
    }
  }
}
```

`git.identity` sets the commit author/committer for **every git command WrongStack runs** (the `git` tool, `bash`/`exec` shells, worktree operations, plugins). It is injected as `GIT_AUTHOR_NAME/EMAIL` + `GIT_COMMITTER_NAME/EMAIL` environment variables on child processes, so:

- your repo/global `git config` is never modified;
- commits you make yourself in a normal terminal are unaffected;
- push credentials (`gh` auth, credential helpers) are unaffected — only the identity written into the commit changes.

When unset, git's own configuration applies (default behavior). Manage at runtime with `/gitid`:

```
/gitid                          # show the identity in effect
/gitid set Alt Name alt@example.com
/gitid set alt@example.com      # email only
/gitid set ... --session        # apply without persisting
/gitid clear
```

**Security:** `git` is on the in-project config deny list — a repo-committed `.wrongstack/config.json` cannot set it (commit-identity spoofing). Only the trusted active profile config is honoured.

---
