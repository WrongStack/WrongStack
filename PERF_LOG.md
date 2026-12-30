# Performance log

## 2026-10-07 - subscription replay invariants baseline (second cache audit)

Workload: deterministic two-request reasoning/tool replay on Codex and public ChatGPT; two short distinct opaque session ids; same tool array before/after adding a definition. Command: `pnpm exec vitest run --config .temp_files/openai-cache-audit-round2/proof.config.ts .temp_files/prove_F2026100704_reasoning_summary.test.ts .temp_files/prove_F2026100705_affinity_collision.test.ts .temp_files/prove_F2026100706_tool_array_cache.test.ts --reporter=verbose`. Windows x64 / Node v24.13.0 / pnpm 12.3.4; shared base HEAD 7d48d6df186182f4a3a5d3caa424e77e587ae345 plus first cache round and concurrent unrelated changes.
Baseline: nonempty reasoning summary replays as empty; two distinct ids produce one identity and share turn state; a two-tool mutable list replays as one tool. Unaffected empty-summary, safe-id and new-array controls pass. These are correctness/ownership invariants, not timing or live cache-hit/allowance measurements.
After: the unchanged proofs retain both routes' server summaries, isolate original opaque IDs and turn state, and send current tool membership/nested schema content. `node .temp_files/verify_F2026100704_subscription_replay.mjs` passed 22 checks on three consecutive runs. Existing default wire-description budgets and stable memo hits are preserved; mutable tool definitions now require a content fingerprint, which adds host work to establish correctness. No host-latency improvement is claimed.
Separate bounded live transport measurement: `pnpm exec tsx .temp_files/openai-cache-audit-round2/live-cache-probe.ts --run`; exactly 3 HTTP requests per saved subscription route on gpt-6.1-sol, with no retry/prewarm/credential renewal. Both report prompt/read/fresh respectively 1401/0/1401, 1418/1280/138, 1435/1280/155; warm hit shares 90.27% and 89.20%, output=5 each. Combined 8508 prompt / 3388 fresh / 5120 cached / 30 output. This small stable synthetic reference is a current-backend cache measurement, not old/new-code A/B or a subscription-quota saving claim.

## 2026-10-07 - ChatGPT public Responses cache prefix baseline

HEAD: 7d48d6df186182f4a3a5d3caa424e77e587ae345; Windows x64 / Node v24.13.0 / pnpm 12.3.4.
Workload: two requests, fixed 19,000-character instructions, 20 unchanged history items, one marked volatile block changing from live A to live B. Command: `pnpm exec vitest run --config .temp_files/openai-cache-audit/proof.config.ts .temp_files/prove_F2026100701_chatgpt_prefix.test.ts --reporter=verbose`.
Baseline measured: ChatGPT stable instructions=false; Codex control=true; history overlap=20/20 and latest state delivered on both. This is a cache-prefix correctness defect, not a wall-clock or live quota benchmark. Each repair will be independently verified. No cache-hit percentage or subscription saving inferred from JSON equality.
After, unchanged proof: stable instructions=true on both routes; history overlap remains 20/20 and latest state is delivered. Three consecutive runs of `node .temp_files/verify_F2026100701_chatgpt_cache.mjs` each passed 15 checks, including empty history, sibling identity, missing/long keys, aliased subscription integration and gated out-of-order diagnostic correlation. The existing stable instruction prefix is no longer rewritten by the marked live block. Backend cache-hit/quota savings remain unmeasured.

## 2026-09-30 — core: pruneSessionFiles retention sweep pipelining (perf-ratchet round session-store-prune-conc-2026-09-30)

commit: 85916462541c50748be6efa2e5c77e8a7ca297ca (shared working tree; this round's change is confined to `packages/core/src/storage/session-store/prune-helpers.ts` plus one regression test. The tree carries unrelated in-flight work from other sessions, so this id identifies the base, not the change.)
machine: AMD Ryzen 9 9950X3D / 135 GB RAM / Windows x64 / Node v24.13.0
workload: `pruneSessionFiles(storeDir, 30, deleteSession, undefined)` — the file-mode retention sweep behind `DefaultSessionStore.prune()` (the no-catalog-daemon path). Fixed synthetic store: 1200 expired transcripts across 6 date shards, each backdated 90 days past the cutoff. The injected `deleteSession` is a single `rm` so the measurement isolates the sweep's own I/O scheduling rather than the store's per-session tombstone work.
command: `pnpm exec tsx .temp_files/prove_F2_prune_sequential_io.ts` and `pnpm exec tsx .temp_files/verify_F2_prune_sequential_io.ts` — 3 reps each, a freshly built temp store per rep, so every sample is a complete sweep. Gate verdict re-derived from those same samples with `pnpm exec tsx .temp_files/decide_F2_perf_gate.ts`.
metric: wall milliseconds to complete one full sweep of 1200 expired sessions
baseline: 582 ms median for one full sweep of 1200 expired sessions (per-rep 558 / 613 / 582, min 558, max 613, spread 9.5%, 0.485 ms/session) — sequential: one awaited `fsp.stat` per candidate, then one awaited `deleteSession`, never overlapped. Deleted 1200 in every rep.
change (one variable): collect the candidate set during the `readdir` walk, then drain it through a fixed-width worker pool over a shared cursor. `pruneFile` (stat → `isSessionInUse` veto → `deleteSession`) is unchanged in behaviour; only its scheduling changed. `PRUNE_CONCURRENCY = 16` is a module constant, not configuration. The per-shard `readdir` walk stays sequential — that is O(shards), not O(sessions).
after (measured, same commands, 3 reps each): per-rep 114 / 102 / 95 ms → median 102 ms, min 95, max 114, spread 18.6% (0.085 ms/session). An independent re-run of the prove script gave 87 / 82 / 96 → median 87 ms. Deleted 1200 in every rep. The bands do not overlap: before 558–613 vs after 82–114, and worst-after against best-before is still 4.89×.
gate (`decide()` from `@wrongstack/core/performance`, per the AGENTS.md performance contract): verdict IMPROVED, keep=true, delta 82.5% against an 18.6% noise threshold; 85.1% against 16.1% on the re-run pair. Clears both the empirical repeat spread and the 5% absolute floor, so this is not noise.
- [KEPT] bounded-worker pipelining in the prune sweep → 582 → 102 ms median (-82.5%) on a 1200-expired-session sweep; reaches the pipelined ceiling rather than exceeding it
bounded rather than unbounded (measured; this changed the original reasoning): an unbounded `Promise.all` over the identical 1200 stat+unlink pairs measured 131 ms median — 22.1% slower than the 16-wide pool. The bound was originally justified only as insurance against exhausting file handles on a store with tens of thousands of expired sessions. It is also simply faster on this host, so the bound is load-bearing rather than merely defensive. Mechanism inferred (libuv threadpool saturation), not independently profiled.
correctness: `tsc -p packages/core/tsconfig.json --noEmit` clean; biome lint + format clean on all 4 touched files; `pnpm exec vitest run packages/core/tests/storage packages/core/tests/hq` → 145 files, 1965 passed, 1 skipped. Added a behaviour-preservation test — `prunes exactly the aged set when the sweep spans several worker generations`: 40 aged sessions over 2 shards (more than one 16-wide pool generation, which is what makes a cursor or refcount mistake surface) plus a young session interleaved per shard; asserts the exact deleted count, every aged transcript gone, every young one intact. It passes pre-change as well, by design: this round is a scheduling change with no behavioural bug, so the test guards the restructuring rather than a defect. No wall-clock assertion was added on purpose — a timing threshold inside a unit test is flaky on CI, so the numbers live in this log and behind `pnpm perf:guard`.
current: 102 ms median (-82.5% vs baseline) for a 1200-session sweep; after-samples 82-114 ms against before-samples 558-613 ms, so the bands do not overlap
not measured (stated plainly): Linux/macOS and network filesystems — every number here is Windows x64 with a warm page cache; any real user store — the workload is synthetic and uniform, so real shard distribution, per-session sidecar count and the store's actual `deleteSession` cost are all absent, and the injected single-`rm` delete understates the work a real store does per session; cold OS page cache; concurrent prune from two processes (their `writeTombstone` calls would serialise on `withFileLock` regardless of this change).
label check: the millisecond figures, the spreads and the `decide()` verdict are measured; the libuv-saturation explanation is read in the code; portability beyond Windows and warm cache is speculative.

## 2026-09-27 — Codex expired continuation recovery baseline

Workload: fake WebSocket provider with one explicit expired-state rejection between valid turns. Command: `pnpm exec vitest run packages/providers/tests/codex-websocket.test.ts -t 'recovers.*fresh socket'`. Baseline: both missing-response and connection-limit cases fall back to HTTP and fail the transport-continuity expectations (2 failing regressions). Shared HEAD 63a918164b7c081a924d6f60a7f17071d2d2893f; Windows x64 / AMD Ryzen 9 9950X3D / Node v24.13.0. This measures protocol recovery, not live cache-hit or quota savings.
After: both fixtures use two sockets and zero HTTP calls, resend full input once without the expired ID, then resume delta requests on the recovered connection. Recovery is bounded to one reconnect and disabled after partial output/cancellation; error-message text alone cannot trigger it. A successful generated response marks a recovery connection warm so the next turn avoids a redundant generate=false request. Final provider + relevant CLI run: 1307 passed, 1 skipped. This is a correctness/transport result, not a token-price or latency benchmark.

## 2026-09-26 — techstack: end-to-end inventory-phase bank of both kept changes (perf-ratchet round techstack-inventory-bank-2026-09-26, measurement only)

commit: 63a918164b7c081a924d6f60a7f17071d2d2893f (shared working tree with the two kept changes: npm.ts lockfile memo + detect.ts concurrent readdir prefetch; no code change this round — suites green at this exact tree state this session: tools exit 0 23:22, techstack exit 0 23:24)
machine: AMD Ryzen 9 9950X3D / 126 GB RAM / Windows x64 / Node v24.13.0 (other sessions active)
workload / command: identical to round techstack-inventory-2026-09-26 — `pnpm exec tsx .temp_files/perf-ratchet/techstack-inventory-bank-2026-09-26/bench.mts phase` (1 warmup + 7 in-process runs per process, 5 processes), runInventoryPhase over this repo, no-op store, includeTransitive true
measured (banked): in-process medians 55.4 / 61.7 / 58.0 / 58.8 / 58.1 ms (min 51.8, max 65.6); **median-of-medians 58.1 ms**; dependencies 212 in every one of the 35 runs, workspaces 24 — output invariant held throughout.
series across today's rounds (same command family, same machine, noise varying): 90.5 ms (original baseline) → 68.6 ms (after npm.ts lockfile memo, [KEPT] round 1) → **58.1 ms** (after detect.ts concurrent readdir, [KEPT] round 3) = **-35.8% combined**. The readdir change's end-to-end contribution on this phase: 68.6 → 58.1 = -10.5 ms (-15.3%) — the previously unmeasured knock-on is now banked.
attribution (single-shot, no warmup — comparable to round 1's attr which also ran without warmup): discovery 55.9 ms (was 65.7), inventory 19.2 ms (was 43.3 pre-memo, 20.1 post-memo — the lockfile memo is still fully effective; inventory is now the smaller share). Caveat stated: the warm standalone detection walk measured 27.7 ms in its own bench; the attr-mode discovery figure includes cold JIT/fs-cache for that process and the techstack mapping wrapper, matching round 1's attr-vs-phase inflation pattern.
not measured: cold-cache (OS page cache empty) behavior; enrich (network) and research (LLM) phases remain out of scope by design. No new correctness gates this round — no code changed.

## 2026-09-26 — tools: order-preserving concurrent readdir in detectLanguageWorkspaces (perf-ratchet round tools-discovery-conc-2026-09-26)

commit: 63a918164b7c081a924d6f60a7f17071d2d2893f (shared working tree; pre-change state = HEAD detect.ts, gates green this session at 23:04/23:11/23:18)
machine: AMD Ryzen 9 9950X3D / 126 GB RAM / Windows x64 / Node v24.13.0 (other sessions active — noise floor higher than the prior round)
workload: `detectLanguageWorkspaces({ projectRoot: <this repo> })`, default limits — identical bench to round tools-discovery-2026-09-26
command: `pnpm exec tsx .temp_files/perf-ratchet/tools-discovery-conc-2026-09-26/bench.mts phase` (1 warmup + 7 in-process runs per process, 5 processes)
metric: wall milliseconds of the detection walk
baseline (measured): in-process medians 47.6 / 51.3 / 50.3 / 56.3 / 51.4 ms across 5 processes (min 44.4, max 62.8); median-of-medians 51.3 ms. Spread of medians ≈ 8.7 ms — the machine is noisier than the prior round (whose band was 2.8 ms); verdict band = max(spread, 5%) reported alongside the requested ~2.8 ms. Output byte-stable every run: 37 workspaces, scannedEntries 5000, truncated true.
hypothesis H2 (from round tools-discovery-2026-09-26's attribution): the walk is readdir-syscall-bound — ~51% of runtime in 386 sequential `readdir(withFileTypes)` calls. Issue each directory's immediate-children readdirs concurrently (libuv threadpool, 4 workers on this setup) as data prefetch, while awaiting and PROCESSING entries in the identical sequence — recursion stays at its exact loop position so entry accounting, evidence order, and the maxEntries=5000 truncation set stay byte-identical. Expect roughly a 3-4× effective readdir pipeline → −8-15 ms on the median.
change (one variable): `packages/tools/src/languages/detect.ts` `scanDirectory` — new optional `prefetched` parameter (a `Promise<Dirent[] | undefined>`); before the counting loop each directory issues `fs.readdir` for every immediate subdirectory that passes the ignore/depth filters into a `Map<childPath, promise>` (`.then(ok, () => undefined)` — a failed read resolves undefined and is skipped exactly like the sequential `catch`; no unhandled rejections; unreached children simply drop their result); the recursion passes `childReads.get(fullPath)` so the child awaits the in-flight read instead of issuing its own. Entry counting, evidence push order, and recursion positions are untouched — processing stays strictly sequential.
after (measured, same command, 5 processes): in-process medians 27.7 / 29.6 / 28.5 / 27.4 / 27.0 ms (min 24.2, max 35.7); median-of-medians 27.7 ms vs baseline 51.3 ms = **-23.6 ms (-46.0%)**. Every after-median sits ~18 ms below every before-median — non-overlapping, far outside both the requested ~2.8 ms band and this round's wider ~8.7 ms repeat spread. Variance also fell (after max 35.7 vs baseline max 62.8). Output byte-stable every run: 37 workspaces, scannedEntries 5000, truncated true. Against the quieter prior-round baseline (45.8 ms) the win would still be -18.1 ms. Prediction check: predicted -8-15 ms, measured -23.6 ms — the overlap eliminated essentially the entire serialized readdir share (attribution said 23.4 ms), better than the conservative 3-4× threadpool estimate.
correctness: `tsc --noEmit` clean; biome clean (1 auto-format of the new lines); focused languages-detect 8/8; FULL `pnpm --filter @wrongstack/tools test` exit 0; consumer `pnpm --filter @wrongstack/techstack test` exit 0; output-equivalence harness vs HEAD (full DetectionResult deepStrictEqual on this repo + determinism re-run): identical true, deterministic true (37 workspaces / scannedEntries 5000 / truncated true on both sides).
- [KEPT] order-preserving concurrent readdir prefetch in `scanDirectory`: 51.3 → 27.7 ms median-of-medians (-46.0%) on the real-repo walk; output proven byte-identical vs HEAD. The detection walk — ~75% of techstack's inventory phase after round techstack-inventory-2026-09-26 — is no longer syscall-serialized.
not measured (stated plainly): the knock-on effect on techstack's full inventory phase (its bench was removed with round techstack-inventory-2026-09-26); expected to be large (discovery was ~61-66 ms of that phase) but unmeasured — no claim made. Cold-cache behavior unmeasured (all runs warm). Assumption: concurrent readdirs return the same per-directory listings as sequential ones (holds for an unmutated tree; the equivalence harness ran on a quiet tree).

## 2026-09-26 — tools: detectLanguageWorkspaces directory walk (perf-ratchet round tools-discovery-2026-09-26)

commit: 63a918164b7c081a924d6f60a7f17071d2d2893f (shared working tree)
machine: AMD Ryzen 9 9950X3D / 126 GB RAM / Windows x64 / Node v24.13.0 (other sessions active)
workload: `detectLanguageWorkspaces({ projectRoot: <this repo> })` — the exact call techstack's `discoverWorkspaces` makes (default limits: maxDepth 6, maxEntries 5000; 16 language profiles); the deterministic directory walk behind every techstack inventory and `language_info`/`plan` call
command: `pnpm exec tsx .temp_files/perf-ratchet/tools-discovery-2026-09-26/bench.mts phase` (1 warmup + 7 in-process runs per process, 5 processes); attribution via `... bench.mts attr` (walk replication priced piecewise)
metric: wall milliseconds of the detection walk
baseline (measured): in-process medians 45.2 / 46.6 / 45.8 / 46.6 / 43.8 ms across 5 processes (min 41.6, max 60.2); median-of-medians 45.8 ms; noise band ≈ 2.8 ms (repeat-run spread > 5%). Identical output every run: 37 workspaces (18 typescript + 18 javascript + 1 shell), scannedEntries 5000, truncated true — the walk hits the entry cap, so entry processing ORDER is observable output (which 5000 entries get counted) and must not change.
attribution (measured by faithful replication, warm cache): readdir+sort over 386 visited directories ≈ 23.4 ms (~51% — 386 `readdir(withFileTypes)` syscalls plus per-directory `localeCompare` sorts); per-file × per-profile detector loop ≈ 13.1 ms (~29% — 4,561 files × 16 profiles = ~73k iterations, each running `detectors.find` with a fresh `rule.filename.toLowerCase()` allocation per rule plus `extensions.includes` linear scan); package.json reads ~3 ms per unique root (detectPackageManager re-reads the same root once per TS/JS candidate — each root appears as 2 candidates); residual (canonicalize realpath+stat, source fallbacks, finalize hashing/sorting, Promise.all) ≈ 5-8 ms.
hypothesis H1: precompute per-profile match structures (filename→rule Map with FIRST-rule-wins tie-break, lowercased suffix array in rule order, extensions Set) once per detect call — read in the code: profiles are caller-suppliable so the index must be per-call, not module-level. Removes ~73k find-closure iterations and their per-rule toLowerCase allocations. Expect the detector loop 13.1 → ~5-7 ms and phase median 45.8 → ~39-41 ms (-11-15%); output must stay byte-identical (37 workspaces, scannedEntries 5000, truncated true, same evidence order — iteration order unchanged, find's first-match semantics preserved by construction).
change (one variable): `packages/tools/src/languages/detect.ts` — `buildProfileMatchers()` prepared per-profile ordered rule arrays (filename/suffix lowercased once; ordered, not bucketed, to preserve `find`'s cross-kind first-match semantics), threaded through `scanDirectory` → `collectFileEvidence`, plain first-match loop replacing `detectors.find` + per-rule toLowerCase. Extensions kept as-is.
after (measured, same command, 5 processes): in-process medians 45.0 / 46.7 / 40.2 / 44.9 / 36.0 ms (min 33.0, max 64.6); median-of-medians 44.9 ms vs baseline 45.8 ms = **-0.9 ms (-2.0%)** — INSIDE the ~2.8 ms / 5% noise band. Output identical every run (37 workspaces, scannedEntries 5000, truncated true). After-distribution noisier than baseline (other sessions active; runs 33.0-64.6), but even taking best-case runs the median comparison does not clear the band.
- [REVERTED] H1 precompute: measured -0.9 ms median, inside noise → reverted (`git checkout -- packages/tools/src/languages/detect.ts`; diff-vs-HEAD verified to contain only this round's hunks first; restored state re-verified: focused languages-detect tests 8/8). Why the hypothesis was wrong: predicted -6-8 ms from eliminating ~73k find-closure iterations with per-rule toLowerCase allocations, but the walk is readdir-syscall-bound (attribution: 23.4 ms of 45.8 ms = ~51% across 386 `readdir(withFileTypes)` calls) and V8's ASCII `toLowerCase` fast path + closure inlining evidently made the old loop near-free already. The replication-priced 13.1 ms detector loop overstated the in-situ share — do not retry per-rule precompute; the CPU matching layer is not the bottleneck.
correctness of the attempted change (for the record, all green before the revert): `tsc --noEmit` clean, biome clean, focused languages-detect 8/8, FULL `pnpm --filter @wrongstack/tools test` exit 0, consumer `pnpm --filter @wrongstack/techstack test` exit 0, output-equivalence harness vs HEAD (full DetectionResult deepStrictEqual on this repo + determinism re-run): identical true, deterministic true.
remaining hypotheses (NOT run): the only >few% lever left is overlapping the 386 readdir syscalls — an order-preserving concurrent prefetch (issue sibling-directory readdirs concurrently, await and PROCESS in the identical sequence so entry accounting/evidence order stay byte-identical; truncated=true makes the 5000-entry set observable, so processing order must not move). Package.json read dedup per root ≈ 2-3 ms — sub-noise, not worth a round. Replacing `localeCompare` entry sorts would change collation order and therefore which entries the cap counts — NOT output-equivalent while truncated.

## 2026-09-26 — techstack: inventory-phase wall time on a real pnpm monorepo (perf-ratchet round techstack-inventory-2026-09-26)

commit: 63a918164b7c081a924d6f60a7f17071d2d2893f (shared working tree)
machine: AMD Ryzen 9 9950X3D / 126 GB RAM / Windows x64 / Node v24.13.0 (other sessions active)
workload: `runInventoryPhase` over this repository itself (35-package pnpm monorepo, 368 KB / 8,675-line pnpm-lock.yaml, 24 discovered npm workspaces — each root twice via typescript+javascript profiles — 212 dependency observations); no-op store stub so the measurement isolates discovery + manifest/lockfile parsing; `includeTransitive: true`
command: `pnpm exec tsx .temp_files/perf-ratchet/techstack-inventory-2026-09-26/bench.mts phase` (1 warmup + 7 in-process runs per process, 5 processes) and `... bench.mts attr` for attribution
metric: wall milliseconds of the inventory phase — the deterministic stage of `analyze()` the user feels on every run; enrich (network) and research (LLM) are excluded because they are not deterministically measurable
baseline (measured): in-process medians 94.3 / 90.2 / 87.3 / 97.2 / 90.5 ms across 5 processes (min 82.0, max 107.2); median-of-medians 90.5 ms; workspaces 24, dependencies 212 (identical every run)
attribution (measured, 1 process): discovery 65.7 ms (~60%), adapter inventory 43.3 ms (~40%) — flat ~2.0-2.3 ms per npm workspace regardless of dependency count (a 0-dep workspace still costs 2.1 ms). Read in the code: every workspace's `NpmAdapter.inventory()` re-reads the 368 KB lockfile and line-scans all 8,675 lines twice (`parsePnpmImporterVersions` + `parsePnpmAllVersions`, each doing its own `split(/\r?\n/)`), 24× per run; discovery's directory walk (`@wrongstack/tools/languages`) is out of this round's scope, as is the per-root workspace duplication (dedup would change observable snapshot output).
hypothesis H1: parse the pnpm lockfile once per (path, mtimeMs, size) instead of 24× — expect inventory-attributed time 43.3 ms → ≤10 ms and phase median 90.5 → ~60-70 ms (-25-35%); dependencies must stay exactly 212.
change (one variable): `packages/techstack/src/adapters/npm.ts` — generalized `parsePnpmImporterVersions(content, path)` into `parsePnpmImporters(content)` collecting every importer in one pass (same loop, same field transitions), added `loadPnpmLockParse(path)`: module-level memo keyed by lockfile path, validated by stat (mtimeMs, size), LRU-capped at 4 entries; `inventory()`'s pnpm branch now looks up its importer in the shared parse. `parsePnpmAllVersions`/`parseNpmLockVersions` and the transitive pass untouched.
after (measured, same command, 5 processes): in-process medians 61.2 / 68.6 / 60.8 / 83.1 / 68.8 ms (min 59.5, max 102.5); median-of-medians 68.6 ms vs baseline 90.5 ms = **-24.2%**; workspaces 24, dependencies 212 (identical every run). Every after-median is below every before-median (worst after 83.1 < best before 87.3) — non-overlapping, far outside the ~10 ms spread band. Attribution after: discovery 61.5 ms (unchanged), inventory 43.3 → 20.1 ms (-54%).
sub-prediction miss (honest): inventory landed at 20.1 ms, not the predicted ≤10 ms — per-workspace fixed costs remain (one package.json read + `detectLockfile` ancestor walk + a ~1000-entry allVersions map copy per workspace). Phase delta (-21.9 ms) matches the inventory delta (-23.2 ms); discovery noise explains the rest.
correctness: `tsc --noEmit` exit 0; focused vitest (npm-adapter, transitive-inventory, parser-edge-cases, 100-coverage) 89 tests exit 0; FULL suite `pnpm --filter @wrongstack/techstack test` exit 0 pre- and post-change (40 files, 703 tests pre; identical file set post); output-equivalence harness (HEAD adapter vs cached adapter over all 24 real workspaces, includeTransitive true+false, cold+warm cache, retrievedAt-normalized deepStrictEqual): 212 = 212 observations, identical: true.
- [KEPT] pnpm lockfile parsed+read once per (path, mtimeMs, size) instead of 24× per inventory run; importer scan collects all importers in the single pass. Phase median 90.5 → 68.6 ms (-24.2%) on the real-monorepo workload; identical observable output proven against HEAD.
remaining in-scope hypotheses (NOT run — each bounded at ~3-7 ms on a ~68 ms total, at or below the ~10 ms noise band, so not worth a round): guard the per-workspace allVersions copy behind `includeTransitive` (default runs never consume it); memoize `detectLockfile` ancestor walks. The phase is now ~75% discovery (`@wrongstack/tools/languages` walk) — out of this round's packages/techstack scope; that is where the next real win lives.

## 2026-09-26 — Codex interrupted replay and prewarm correctness

Baseline command: `pnpm exec vitest run packages/providers/tests/codex-replay-edge-cases.test.ts packages/providers/tests/codex-websocket.test.ts`; shared working tree / Windows x64 / AMD Ryzen 9 9950X3D / Node v24.13.0. Measured: 7 failing regressions, 18 passing tests. Trailing reasoning was replayed without a following output; a mutated tool input retained its old serialized JSON (with and without raw metadata); incomplete/failed `response.done` warmups admitted a second inference frame; cancellation at warmup completion also admitted a second frame. Correctness evidence only, no live token or latency claim.
Additional measured baseline: `pnpm exec vitest run packages/providers/tests/codex-websocket.test.ts -t 'starts the inference watchdog'` fails with a synthetic 100 ms warmup and 10 ms inference watchdog. The inference queue timed out before inference began, causing a false WebSocket fallback. Fake timers isolate the ordering; no live latency measurement.
After: all 28 focused replay/WebSocket tests pass; final provider + relevant CLI run passes 1301 tests (1 skip). Failed/incomplete/cancelled prewarm and cancellation-at-completion send only the warmup frame, never the second inference frame. The 100 ms warmup / 10 ms watchdog fixture succeeds without fallback. Canonical tool input is serialized from current values; the unsafe identity-only serialization cache is removed for correctness, with no CPU-speed claim. Source HEAD remains 63a918164b7c081a924d6f60a7f17071d2d2893f plus shared working-tree changes.

## 2026-09-26 — Codex fallback isolation follow-up

Correctness baseline, shared working tree at 63a918164b7c081a924d6f60a7f17071d2d2893f; Windows x64 / AMD Ryzen 9 9950X3D / Node v24.13.0. Command: `pnpm exec vitest run packages/providers/tests/codex-websocket.test.ts packages/cli/tests/webui-server/setup-events.test.ts`. A failed thread forced its healthy sibling to SSE: 1 failing regression / 17 passing tests. No live token or latency claim; this verifies transport isolation.
After: the failing thread stays on SSE and the sibling gets its own WebSocket (2 socket creations, 3 HTTP requests across failure + repeat + sibling + original-thread repeat). Included in final 1289-test provider/CLI run. Reasoning output is now separately visible in opt-in probe records without adding it to total output twice. Pure request-body extraction resolves Codex's architecture hotspot growth; no execution-speed claim.

## 2026-09-26 — Codex replay and repeated context baseline

commit: 63a918164b7c081a924d6f60a7f17071d2d2893f (shared working tree)
machine: AMD Ryzen 9 9950X3D / Windows x64 / Node v24.13.0
workload: real Agent / system prompt builder / Responses conversion, three user turns and nine requests, fake WebSocket; two fixture tools, no live inference
command: `pnpm exec vitest run --config .temp_files/codex-cache-audit/audit.config.ts .temp_files/codex-cache-audit/audit.test.ts --silent=false --reporter=verbose`
metric (measured): delta requests out of eight continuation opportunities; repeated live-tail characters
baseline: current live tail 0/8; diagnostic no-tail control 8/8; no-tail control with server-formatted JSON arguments 2/8. Live-tail sizes 562, 562, 562, 598, 598, 598, 634, 634, 634 characters. These deterministic fixtures measure transport eligibility and text size, not backend token/quota savings or wall-time speed.
Correctness defects measured separately: probe reports 700 prompt tokens / 86% instead of 1000 / 60% for input=100/read=600/write=300; cross-model fingerprint reports 100% matching characters without isolating model identity.
after (measured): live-tail sizes 265, 265, 265, 301, 301, 301, 337, 337, 337 characters, identical in three consecutive audit runs. Repeated tail total 5382 -> 2709 characters (49.7%); 297 characters/request moved out of the changing suffix. Stable instruction text is still sent/cached; this is not a 49.7% total-token or quota claim. The initial relocation introduced extra fixed prose and exposed a tiny-prompt accounting fixture threshold; the prose was shortened while retaining the interpretation rules, and that regression passed without changing accounting thresholds.
Final shortened-prefix measurement (`after-final.log`): instructions 18809 -> 19102 (+293 characters); tail -297, combined text -4 per request. Character relocation improves the cacheable share; backend token savings remain unmeasured.
- [KEPT] Stable interpretation rules in system prefix; current state remains at the tail. No old live snapshots accumulated and no unsafe response-id continuation.
- [CORRECTNESS] Exact server tool-argument replay survives aggregate + JSON persistence; regression command: `pnpm exec vitest run packages/providers/tests/codex-cache-regressions.test.ts`. A server-formatted function call now permits the next tool-result-only delta. Stale/malformed metadata uses canonical arguments.
- [CORRECTNESS] Probe write-token denominator, account/model/thread isolation, request correlation, and local-character-vs-token naming repaired. No live backend cost claim.

## 2026-09-24 — codebase index: import-aware ref binding cost

commit: 1f4435905 (working tree)
machine: AMD Ryzen 9 9950X3D / 126 GB RAM / Windows / Node v24.13.0
workload: consistent copy (`VACUUM INTO`) of the live WrongStack index (9.7k files, 332k refs, built before this change); one upgrade full run, then a whole-index rebind, a full run over the unchanged checkout, and one-file edit runs (content stamp forced stale, same bytes) of `codebase-index/indexer.ts` (27 importers), `core/src/utils/index.ts` (barrel, 642 importers) and `core/src/types/index.ts` (barrel, 1196 importers)
command: `npx tsx .temp_files/bind/bench.mts snap.db` and `npx tsx .temp_files/bind/edit-prof.mts snap.db <files>`; binding time read from wrapped store methods
metric: wall milliseconds; edit figures are the third of three runs per file
baseline: first implementation (rebinds every ref of every file holding a ref into the changed file): utils barrel edit 409 ms (binding 291 ms over 45571 refs), types barrel edit 624 ms (binding 507 ms over 73093 refs), indexer.ts edit 161 ms (binding 16 ms)
after: utils barrel edit 149 ms (binding 40 ms over 2703 refs), types barrel edit 216 ms (binding 125 ms over 7056 refs), indexer.ts edit 144 ms (binding 4 ms); full no-op run 516 to 702 ms across runs (no binding work); whole-index rebind 1.25 to 1.45 s; one-time upgrade run 13.3 s (re-parses the 978 symbol-less files, rebinds everything)
- [KEPT] Memoised export lookup with per-file forward maps (re-exports by name, wildcard targets) instead of scanning a barrel's hundreds of re-export refs per ref: types barrel binding 507 ms to 302 ms before the next item.
- [KEPT] Rebind (file, name) pairs rather than whole files: every ref of a re-parsed file, elsewhere only refs named like one that pointed into the changed file; owner declarations narrowed to those names and owner imports taken from the loaded refs. Refs loaded 94% (utils) and 90% (types) fewer; binding 86% and 59% lower.
- [KEPT] Upgrade check found a latent Git-trust bug: a row with no content hash has an empty stamp, `gitBlobStamp(blob, '')` is empty too, and equality trusted it forever; trust now needs a non-empty stamp (test pins it).
- [REVERTED] Exempt bound edges from the rank pass's homonym and visibility penalties: `codebase-context` on four reference queries got worse. At full weight a TUI test file topped "daemon idle shutdown" (1.00 against 0.39 for the next file); exempting only visibility moved `archiveManagedTask` from first to fourth on "kanban task archive tombstone". Binding alone kept or improved all four.
scope: index-server operations in-process; the binding pass is a correctness change (37.9k refs bound to modules outside the index instead of a project homonym, 92k calls bound through imports, 952 symbol-less files now owning 23k refs); these figures are its cost

## 2026-09-24 — codebase index: change-proportional runs and graph reads

commit: 1f4435905 (working tree)
machine: AMD Ryzen 9 9950X3D / 126 GB RAM / Windows / Node v24.13.0
workload: copy of the live WrongStack index (9.6k files, 74k symbols, 270k refs); per process: warm full run, then a full run over the unchanged checkout, four one-file edit runs (first discarded: TypeScript compiler load), the watcher echo of that edit, package graph, `@wrongstack/core` file graph, `codebase-context` cold and warm, rank pass
command: `npx tsx .temp_files/idxbench/ab.mts <baseline|current> live.db`, three fresh processes per variant, alternating; baseline = HEAD copy of `packages/tools/src`
metric: wall milliseconds per operation; median of three processes (other sessions were active on the machine, so spreads are wide)
baseline: full no-op 4912/5359/5437 (median 5359); edit 420/528 (two valid runs, see correction below); echo 335/455 (same);  package graph 855/906/1187 (906); core file graph 1149/1358/1458 (1358); context cold 1109/1242/2002 (1242); rank pass 1222/1373/2028 (1373)
after: full no-op 681/718/2001 (median 718); edit 86/92/92 (92); echo 2/2/2 (2); package graph 341/389/418 (389); core file graph 660/687/697 (687); context cold 478/542/556 (542); rank pass 534/599/614 (599)
- [KEPT] Relation pass proportional to the run's changes (rewritten/added/deleted), label writes as a diff, structure cached behind `relation_epoch`: edit about 80% and echo 99% lower, far outside the run spread.
- [KEPT] Rank refresh on accumulated drift (25 files) instead of every full run; full no-op run 87% lower median together with the next two items.
- [KEPT] Per-file Git trust (`files.git_blob`) and one `git ls-files -t -s -m -d -o` process replacing three, end-of-run re-listing only when a stamp is written.
- [KEPT] xxHash64 on 32-bit halves instead of BigInt: 4.4x throughput on 2000×10 KB buffers (572 ms before, 130 ms after), output bit-identical (KAT + BigInt cross-check test).
- [KEPT] Package graph folded to package pairs in one array-mode scan instead of a file-pair GROUP BY: 57% lower median, output identical (51 nodes, 920 edges compared field by field).
- [KEPT] `+call_type` planner hints on the drill-down import query and the scoped resolution writes: core file graph 49% lower median.
- [KEPT] Wiring-graph inputs from one narrow symbol scan and array-mode reads, per-file memoised visibility: context cold 56%, rank pass 56% lower median; homonym counts equal to the SQL form on all 33,847 ids.
scope: index-server operations in-process; excludes IPC framing, WebUI rendering and the TUI
correction: the first baseline edit/echo figures (322/333/342 and 313/329/335 ms) were taken from a baseline copy whose `@typescript/typescript6` link did not resolve, so its edit runs failed to parse and did less work than a real edit. Re-measured with the link fixed: edit 420/528 ms, echo 335/455 ms against 85/86/103 ms and 2 ms after; one of three baseline processes aborted with IndexSourceChangedError because other sessions were editing the tree during its 5–15 s full run.

## 2026-09-24 — codebase index: cold full index

commit: 1f4435905 (working tree)
machine: AMD Ryzen 9 9950X3D / 126 GB RAM / Windows / Node v24.13.0
workload: `force: true` full index of this repository into an empty index directory (9.7k files: 8607 parsed, 1059 empty, 74193 symbols), inline parsing (source run, no worker pool)
command: `npx tsx .temp_files/idxbench/cold.mts <baseline|current>`, two fresh processes per variant, alternating; baseline = HEAD copy of `packages/tools/src`
metric: wall milliseconds of `runIndexerWithStore`; identical file outcomes and symbol counts in every run
baseline: 81676, 81797 ms
after: 47257, 45236 ms
- [KEPT] Defer per-batch ref resolution to one pass after the batch loop (whole-table when the run resolves globally anyway): the per-batch `to_name IN (…)` updates rescanned a growing refs table and were 26 s of self time in the baseline profile.
- [KEPT] TypeScript signatures sliced from source up to the body/members instead of printing the whole node with the TS printer (every function body and class member re-emitted, then cut to 500 chars): ~11 s inclusive in the baseline profile; signatures are now the declaration header only.
- [KEPT] Bulk-insert a cleared rebuild without the symbols/refs secondary indexes (rebuilt once after the batch loop) and skip its pointless delete/invalidate lookups: three alternating pairs against the same tree without the index drop, wall 30209/28594/28299 ms (median 28594) to 28212/25768/26368 ms (median 26368), process CPU 33938/32047/31110 ms to 30313/28797/29531 ms; each pair improved, 7.8% lower median, just above the 7% spread of this machine. A test pins that every index is rebuilt.
- [KEPT] Project server (frugal profile) rebuilding into an empty index uses a private 2-worker parser pool and the balanced batch width, shut down when the run ends; incremental and full runs stay single-threaded. Through the built daemon, bun 23204/21108 ms and node 22272/21828 ms, against about 40 s before (bun 40447/40554, node 43147/43582 ms).
scope: cold indexing only; the daemon's worker pool parallelises parsing on top of this. Through the built daemon (frugal profile, no parser pool): about 40 s on both node and bun once the machine was quiet; in-process with the parser pool, 23.7 s (node) and 29.4 s (bun)

## 2026-09-23 — default plugin factory imports

commit: 708c42baf
machine: AMD Ryzen 9 9950X3D / 126 GB RAM / Windows / Node v24.13.0
workload: import and instantiate the 90 official plugin factories in a fresh Node process, compared with importing only the five default-active official factories
command: `1..3 | ForEach-Object { node .temp_files/plugin-import-bench.mjs all }` (and `selected`)
metric: elapsed milliseconds after the factory module is loaded; three fresh processes per variant
baseline: all 90 = 258.023, 223.395, 219.958 ms (median 223.395 ms); 5 selected = 93.370, 98.325, 103.094 ms (median 98.325 ms)
after: selected default factories = 109.884, 101.719, 83.483 ms (median 101.719 ms)
- [KEPT] Decide enablement before factory import: 90 imports to 5 for the default official set; 54.5% lower median than the old 90-import path, above the 26.0% run-spread threshold. The unchanged selected-only control was 98.325 ms median before the edit.
scope: microbenchmark of factory imports and instantiation; excludes CLI startup, host setup, provider calls, and tool prompts

## 2026-09-23 — injection-shield bounded output extraction

commit: 708c42baf
machine: AMD Ryzen 9 9950X3D / 126 GB RAM / Windows / Node v24.13.0
workload: extract the first 262144 characters from 1000 content blocks of 20000 characters, repeated 30 times in one process
command: `1..3 | ForEach-Object { node .temp_files/injection-extract-bench.mjs }`
metric: extraction elapsed milliseconds, three fresh processes
baseline: 111.305, 100.218, 93.723 ms (median 100.218 ms)
after: 2.688, 2.487, 2.404 ms (median 2.487 ms)
- [KEPT] Stop joining content blocks at the configured scan limit: 97.5% lower median extraction time, outside the 17.5% run-spread threshold. All runs extracted the same 7864320-character total across 30 iterations.
scope: extraction only; does not measure regex scanning, full hook latency or end-to-end task time

## 2026-09-24 — HQ event-log recent-read baseline; STOP (noise)

commit: 1f4435905aa6fb0e752c960e3ab35fb2c7ae3a9f (shared working tree)
machine: Windows x64 / Node v24.13.0; concurrent activity including a root test run
workload: `HqEventLog.recent(50)` over a 31,158,580-byte HQ-format JSONL log of 2,200 14 KB-payload events; 20 warmups and 400 verified reads per process
metric: wall milliseconds per read, five fresh processes
command: `for /L %i in (1,1,5) do @pnpm exec tsx .temp_files\perf-ratchet\hq-event-log-20260924\bench.mts`
baseline: 4.495, 3.869, 4.993, 4.445, 5.183 ms/read (min 3.869, median 4.495, max 5.183); repeat-run spread 1.315 ms / 29.3% of median
- [STOP; NO CHANGE] Candidate: avoid `Buffer.concat` for one-piece lines in the 64 KiB tail scan, predicted <10% benefit. Baseline spread (29.3%) exceeds the predicted win. No source change was attempted, hence no keep/revert verdict or after number. A root `pnpm test` baseline was started and canceled when the noisy baseline triggered the stop rule; it did not finish or establish correctness. No post-change tests were run. The benchmark is representative of the read code path, not an actual server request.

## 2026-09-24 — HQ event-log recent-read retry; deferred before baseline

commit: 1f4435905aa6fb0e752c960e3ab35fb2c7ae3a9f (shared working tree)
machine: Windows x64 / Node v24.13.0, 32 logical CPUs
quiet gate: `node .temp_files\perf-ratchet\hq-recent-20260924-r2\quiet.mjs` sampled total CPU time over three independent 3-second intervals: 78.6%, 81.4%, 63.7% busy (the round-owned probe was removed afterward).
- [DEFERRED; NO ATTEMPT] Machine load failed the quiet prerequisite. No benchmark baseline, hypothesis change, correctness-suite completion, re-measurement, or keep/revert verdict occurred. HQ source was untouched; the earlier noisy baseline was not reused.

## 2026-10-16 — packages/core warm per-turn system-prompt build; skill-body fragment memoization

commit: shared working tree, branch main (change confined to packages/core/src/core/system-prompt-skill-bodies.ts, system-prompt-memory-skills.ts, system-prompt-builder-core.ts + packages/core/tests/core/system-prompt-skill-bodies.test.ts; tree carries unrelated in-flight peer work)
machine: AMD Ryzen 9 9950X3D / Windows x64 / Bun 1.4.3 (runtime the CLI runs under); CPU load sampled beside every run
workload: `DefaultSystemPromptBuilder.buildRegions()` warm — the per-turn system-prompt assembly every CLI/WebUI chat turn pays before the provider request. Real skill corpus (153 skills, 895,228 chars: project `.wrongstack/skills` + foreign agent dirs + bundled `packages/core/skills`), real repo AGENTS.md files, deterministic memory-store stub, 60-tool catalog, tier off, subagent false.
metric: wall ms per warm build; 60 in-process builds per fresh `bun` process, per-process median, median-of-medians across processes
command: `for 1..5 { (Get-CimInstance Win32_Processor load sample); bun .temp_files/perf-ratchet/core-r1/bench.mjs }` (round workspace, since removed)
baseline: 8.7967, 8.5538, 9.1266, 8.058, 9.1249 ms (load 8–25%) → median-of-medians 8.7967; repeat-run spread ~12.2% (the keep band). Attribution: `buildFullSkillBodiesText` ≈ 5.9 ms of it; Promise.all readBody round-trips 1.35 ms; remainder = sequential-await latency + regex tool-reference scan + strip/fence/assembly over ~895 KB.
hypothesis: memoize per-skill rendered fragments keyed by the raw body string reference — the loader's `mtime:size` stamp re-reads an edited body as a NEW string, so reference equality is an exact, allocation-free content check preserving the per-turn freshness stat. Predicted section 5.9 → 1.5–2.0 ms, warm build 8.80 → 4.5–5.5 ms.
change: `buildFullSkillBodiesTextCached` (fragment cache taken/handed back, house pattern) + `skillFragments` field on the builder; string-returning `buildFullSkillBodiesText` kept as a wrapper (all existing callers/tests untouched). Per-turn `readBody` freshness stats unchanged; compact/progressive paths untouched.
correctness: `typecheck` packages/core clean; biome lint + format clean on all 4 files; targeted 69/69 across 5 prompt/skill suites incl. 4 new fragment-cache tests (uncached-equivalence, freshness contract, per-turn tool-reference gating, catalog-admission changes — that test needed a canonical manifest tool name: `missingRequiredRuntimeTools` rejects non-manifest names even when listed as available); grouped gates tests/core 1009/1009 and tests/execution+skills 1806/1806.
after pass 1 (runs at 82%/65% load excluded as contaminated): 7.5468, 6.753, 7.7796 (load 20–31%) → median 7.5468
after pass 2 (load 14–34%): 6.7225, 7.8122, 7.4253, 5.9564, 9.7758 — run5 shows a 29.4 ms in-run max (transient contention) → median-of-medians 7.4253; 7.07 excluding the contended run
within-process A/B (paired interleaved, 3 processes, same loader — machine-load variance eliminated): uncached 7.83–7.92 ms vs cached 5.19–5.44 ms → −31–34% of the section
- [KEPT] warm build median-of-medians 8.7967 → 7.4253 (−15.6%; −19.6% excluding the contended after-run) against the 12.2% baseline repeat-spread band; the paired A/B isolates the cause at −31–34% of the section. Honest caveats: (1) end-to-end gain is smaller than the section A/B alone predicts (dist-bundle path + box-load variance between passes); (2) observed promptChars shifted 70179 → 70180 between the baseline and after dist builds on this shared tree — the unit equivalence test proves the fragment diff is byte-neutral on identical inputs, so the ±1 is attributed to concurrent peer edits in the same tree, not verified further. Next lever is measured, not speculative: ~3.5–4 ms of the remaining section cost is the 153 sequential `readBody` awaits (parallel round-trips: 1.43 ms) — batching them is a separate round; `buildRegions`' per-entry `catalogTools?.map` recompute loop is also untouched.

## 2026-10-16 — packages/core warm per-turn build, round 2 (core-r2); concurrent body prefetch

commit: shared working tree, branch main (change confined to packages/core/src/core/system-prompt-skill-bodies.ts + packages/core/tests/core/system-prompt-skill-bodies.test.ts)
machine: AMD Ryzen 9 9950X3D / Windows x64 / Bun 1.4.3; CPU load sampled beside every run
workload/metric/command: identical to the round-1 entry above (`buildRegions()` warm, real 153-skill/895 KB corpus; 60 builds per fresh `bun` process, per-process median, median-of-medians over 5 load-gated runs); the rebuilt bench additionally probes the persistent-cache section and a plain parallel `readBody` round as attribution anchors.
baseline: 8.4855, 7.3445 (load 53%), 7.9557, 8.1039, 7.1914 (load 14–53%) → median-of-medians 7.9557; repeat spread ~16.3% (the keep band). Sections: persistent-cache section 3.70–5.43 ms; parallel `readBody` round 1.20–1.50 ms — the ~3.5–4 ms gap is the 153 sequential awaits.
hypothesis: issue all gated candidates' `readBody` calls concurrently — prefetch promises, await each at its ORIGINAL loop position (the `scanDirectory` readdir idiom) — collapsing the section toward the parallel round-trip cost; predicted warm build 7.96 → ~5.0–5.5 ms.
change: candidates filter mirrors the original gating order; `pending` Map of `readBody` promises with rejections mapped to `undefined` (exactly where the sequential catch used to skip); loop awaits `pending.get(s.name)` at the original position. Every skill still gets its own per-read freshness stat; compact/progressive paths untouched. +1 regression test: a rejecting `readBody` skips that skill and renders the rest.
correctness: `typecheck` clean; biome format + lint clean; targeted 70/70 across the 5 prompt/skill suites (new rejection test included); tests/core 1010/1010; tests/execution+skills 1808/1808; dist rebuilt with declaration mtime postdating the edit.
after: 3.4882, 3.6319, 3.4711, 3.1088, 3.4324 (load 8–23%) → median-of-medians 3.4711; section 0.85–1.32 ms (median 1.0265) vs parallel round 0.92–1.38 ms — the section now sits AT the parallel round-trip cost, confirming attribution.
- [KEPT] warm build 7.9557 → 3.4711 (−56.4% against the 16.3% band; the −30–37% prediction was conservative — the sequential share was larger than the round-1 attribution split suggested). promptChars byte-stable (70180) across every r2 baseline and after run. Cross-round total on the identical workload: 8.7967 → 7.4253 (round 1) → 3.4711 (round 2) = −60.5%. Remaining untouched (each measured or read, not speculative): compact/progressive skill paths still rebuild per turn (compact bodies are ~450 chars — expected well under noise), and `buildRegions`' per-entry `catalogTools?.map` recompute loop.

## 2026-10-16 — packages/core warm per-turn build, round 3 (core-r3); profile-first attribution, then leader-render cache

profile (recorded BEFORE any source change, per round mandate): instrumented in-process section timing — wrapped the builder's top-level prototype methods and the two instance instruction caches with inclusive accumulators, leader-after-task render timed directly (an inline call in `buildRegions`, not a method); 60 builds per fresh `bun` process, 5 processes, load 6–21%. Instrumented buildRegions median-of-medians 3.3546 ms. Non-overlapping per-build split: **leader-after-task render 2.05–2.22 ms (median-of-medians 2.0974) ≈ 60% of the remaining cost** — inline `renderInstructionLayer(leaderAfterTask, tplCtx)` re-executed EVERY turn with no cache, although its output is fully determined by (instruction bundle, tool set, tier, subagent); `buildMemoryAndSkills` 1.11–1.20 ms (fragment cache + concurrent readBody per round 2); user+root instruction loads 0.12–0.15 ms (mtime stats); skill-list loop + tagBlock/assembly remainder 0.05–0.19 ms; every memoized layer ≤0.02 ms (cache hits). Probe: `.temp_files/perf-ratchet/core-r3/profile.mjs` (round workspace).
baseline (bare bench, same protocol as rounds 1–2; NOTE the tree drifted between rounds — peers active, promptChars 70180 → 69987 — so this baseline is scoped to the current tree): 3.5309 (16%), 3.8536 (26%), 5.3048 (39%), 3.6493 (49%), 4.5118 (40%) → median-of-medians 3.8536; the ≤26%-load regime reads 3.53–3.85; repeat spread is inflated by box load, so the keep band is taken from matched-load runs at verdict time.
hypothesis: memoize the rendered leader-after-task text keyed exactly like `_identityCache` — (instruction bundle ref, tools ref, tier, subagent) — a deterministic render becomes a once-per-session cost; predicted warm build 3.85 → ~1.8–2.1 ms (−45–55%).
change: `_leaderCache` on `SystemPromptBuilderCore`, keyed by (instruction bundle ref, `ctx.tools` ref, `tplCtx.tier`, `tplCtx.subagent`) — the identical key shape `_identityCache` uses; `buildRegions` serves the cached block on a key hit and re-renders+stores on a miss. Both the fenced project/file branch and the plain render funnel through the same cache (the final text is what's stored). +1 invalidation regression test: same builder instance, changed tool set → the `nextsteps` tool-gate text re-renders.
correctness: `typecheck` clean; biome format + lint clean; targeted 92/92 across 8 prompt/leader/skill suites (new invalidation test included); tests/core 1011/1011; tests/execution+skills 1808/1808; dist rebuilt with declaration mtime postdating the edit. Three LSP-flagged `MemoryStore.withTraceId` fixture errors at untouched test lines (423/464/481) are pre-existing tree drift — src typecheck clean; test-file tsc is a documented non-gate.
after: 1.4841, 1.8205, 1.8608, 1.6901, 1.8809 (load 23–42% — HIGHER than the baseline's clean runs at 16–26%) → median-of-medians 1.8205; promptChars byte-stable (69987) across every r3 baseline and after run. Post-change profile: the leader render no longer runs inside the build (the probe's direct leader loop still measures the function in isolation; its `rest` subtraction assumed an inline per-turn render and reads negative post-change — a diagnostic artifact of the probe, noted, not a source issue).
- [KEPT] warm build 3.8536 → 1.8205 (−52.8%); even the most-loaded after-run (1.8608 at 42% load) beats the least-loaded baseline run (3.5309 at 16%), so the verdict is insensitive to the baseline's load skew. Cross-round on the drifted tree: 8.7967 → 7.4253 (r1) → 3.4711 (r2) → 1.8205 (r3) = −79.3%. **RATCHET STOP for this workload**: the remaining per-turn cost is `buildMemoryAndSkills` ≈1.2–1.4 ms — at the per-read freshness-stat floor (collapsing it further means dropping the stat-per-read contract, a behavior change, not an optimization) — plus ≤0.3 ms of instruction stats and assembly. No remaining hypothesis clears the 5% floor without breaking observable behavior.

## 2026-11-20 — WebUI Goal board broadcast (`goal-broadcast-20261120`)

- **Read in code:** A long-lived WebSocket server projects and serializes the goal state before the browser can receive an update. Metric: server-side wall time per full `goal.state` broadcast for the repository’s 10,000-task, one-client workload. Network and browser rendering are out of scope.
- Baseline checkout: `78b5ed0d431858a40f33abae552a434bbdf3cb0a`, with unrelated working-tree changes. Machine: Windows x64 10.0.26300, AMD Ryzen 9 9950X3D (32 logical CPUs), 126 GiB reported RAM, Bun 1.4.5 (explicit pinned binary), Vitest 5.1.0.
- **Measured setup attempt:** `& "$env:USERPROFILE\.bun\bin\bun.exe" run bench packages/webui-server/tests/perf/goal-broadcast.bench.ts --maxWorkers=1 -t '^broadcastState — 10K tasks / 1 client$'` exited 1 before collecting any tests: `packages/coordination/dist/index.js` could not resolve `@wrongstack/core/agent`. No timing sample from this attempt.
- **Measured setup retry:** `& "$env:USERPROFILE\.bun\bin\bun.exe" run --filter '@wrongstack/core...' --sequential build` exited 0. `& "$env:USERPROFILE\.bun\bin\bun.exe" --bun run vitest run --config vitest.bench.config.ts packages/webui-server/tests/perf/goal-broadcast.bench.ts --maxWorkers=1 -t '10K tasks / 1 client'` still exited 1 at the same import, before collecting tests. Direct Bun loaded the real `GoalWebSocketHandler`, so the fallback reused the repository benchmark’s graph and socket fixture outside Vitest, with a capturing socket instead of the no-op `send`.
- **Measured baseline:** `1..5 | ForEach-Object { & "$env:USERPROFILE\.bun\bin\bun.exe" '.temp_files/perf-ratchet/goal-broadcast-20261120/measure.ts'; if ($LASTEXITCODE) { exit $LASTEXITCODE } }`. Five fresh sequential processes, 200 warmups each, then the median of 51 batches of 30 full broadcasts. Per-process medians: **2.3441, 2.2271, 3.0719, 2.4849, 2.7255 ms/broadcast**. Min/median/max: **2.2271 / 2.4849 / 3.0719 ms**; `(max − min) / median = 34.0%`. All five sent a 1,777,785-byte frame with SHA-256 `c35df8ecfc56a10499fa9b061e17867b1a6b02b198e6b5f6c5d61dd4aeb44340`; the harness checked send count, frame type and task totals. A preflight Windows CPU-load sample was 57%; this does not establish the cause of the spread.
- **Measured section probe:** `& "$env:USERPROFILE\.bun\bin\bun.exe" '.temp_files/perf-ratchet/goal-broadcast-20261120/measure.ts' --sections`. One separate, instrumented process: mean projection **1.6884 ms**, mean serialization and dispatch **1.3718 ms**, full mean **3.1792 ms**. The probe did not isolate the duplicate task scans from the rest of projection.
- **Read in code / speculative:** `buildGoalState` counts completed tasks globally and again per phase and separately walks every phase’s tasks to count failures. Accumulating counts during each phase’s task projection would avoid those extra traversals. Prediction: **10–15%** lower full-broadcast median (2.4849 ms → roughly 2.11–2.24 ms); not tested.
- **Verdict: STOP before editing.** The 34.0% baseline spread exceeds the predicted 10–15% win. No production change was attempted, kept, or reverted; no after timing or performance improvement is claimed. The full test suite was not run because the round stopped at the baseline noise gate. The benchmark excludes actual network transfer, browser rendering, and other board sizes. Retained `.temp_files/perf-ratchet/goal-broadcast-20261120/` because the standard Vitest benchmark failed to verify; it contains the direct-Bun fallback and its extracted fixture.

## 2026-12-30 — TUI session resume (`resume-20261230-1415`)

- **Read in code:** The interactive CLI waits for session replay with progress (`packages/cli/src/boot/tui-session-resume.ts`). Time the full `DefaultSessionStore.load` with a fresh store, not TUI rendering, provider setup or an in-memory cache hit. The repository session hot-path benchmark does not exercise this load.
- **Measured:** `02f880d6649a4abdf5876d6c17397942370de894` (shared dirty checkout, loader clean); Windows 11 Pro x64 10.0.26300, Ryzen 9 9950X3D, ~126 GiB RAM, PowerShell 7.7.1, Bun 1.4.5 from the explicit path below. CPU load sampled at 79% before fixture setup; cause of variance not established.
- **Measured baseline:** 1,200 scripted multilingual tool turns, 11,208,554 bytes of uncompressed JSONL. Five sequential processes, two warmups and seven timed loads each. Process medians in order: 111.5773, 123.6170, 123.2024, 94.4430, 121.0790 ms. Min / median / max **94.4430 / 121.0790 / 123.6170 ms**. Spread `(max - min) / median` = **24.10%**. All 45 loads passed progress and count checks (4,801 events, 4,800 messages); serialized result SHA-256 `369672a4378f66168892f0acecb3b7dc527fcde36fcfa83f8db99178e922f8b2` throughout.
- **Read in code:** `storage/session-store/load-session-data.ts:140,171` counts UTF-8 bytes for progress and again for retention on valid uncompressed lines.
- **SPECULATIVE:** Reusing that count could reduce the full load median by 6% (121.0790 → ~113.81 ms). This is a prediction, not an after measurement.
- **Measured decision: STOP** — 24.10% spread exceeds the 6% prediction. No production edit, keep, revert or measured improvement. No profiling, full suite or after runs; the noise gate stopped the round before a change. The hypothesis remains untested.

**Measured commands** (PowerShell, project root; recreate `load.ts` below in a fresh directory at the indicated path before replay):

```powershell
& "$env:USERPROFILE\.bun\bin\bun.exe" .temp_files/perf-ratchet/resume-20261230-1415/load.ts --setup; if ($LASTEXITCODE) { exit $LASTEXITCODE }
1..5 | ForEach-Object { & "$env:USERPROFILE\.bun\bin\bun.exe" .temp_files/perf-ratchet/resume-20261230-1415/load.ts; if ($LASTEXITCODE) { exit $LASTEXITCODE } }
```

<details>
<summary>Reproduction: load.ts</summary>

```ts
import { DefaultSessionStore } from '../../../packages/core/src/storage/session-store.ts';
import { writeFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
const dir = import.meta.dir, id = 'resume_bench', file = `${dir}/${id}.jsonl`;
if (process.argv.includes('--setup')) {
  const lines: string[] = [];
  const add = (type: string, fields: object) => lines.push(JSON.stringify({type, ts: new Date(1767225600000 + lines.length * 1000).toISOString(), ...fields}));
  add('session_start', {id, model:'m', provider:'p'});
  for (let i=0; i<1200; i++) {
    const path = `src/module-${i}.ts`, key = `read-${i}`;
    add('user_input', {content:`Review ${path} for missing translations.`});
    add('llm_response', {content:[{type:'tool_use', name:'read', id:key, input:{path}}], usage:{input:400,output:60}});
    add('tool_result', {id:key, isError:false, content:Array.from({length:160}, (_,j)=>`${j}: label${j}: 'Dosya seçin — 文件を開く ${i}',`).join('\n')});
    add('llm_response', {content:[{type:'text', text:`Checked ${path}: all 160 entries have labels.`}], usage:{input:3400,output:40}});
  }
  writeFileSync(file, lines.join('\n')+'\n', {flag:'wx'});
  console.log(lines.length, statSync(file).size);
} else {
  const bytes = statSync(file).size, times: number[] = [];
  let digest = '';
  for (let i=-2; i<7; i++) {
    const store = new DefaultSessionStore({dir});
    let last = -1;
    const start = performance.now();
    const result = await store.load(id, p => {
      if (p.loadedBytes < last || p.totalBytes !== bytes) throw Error('progress');
      last = p.loadedBytes;
    });
    const ms = performance.now()-start;
    if (result.events.length!==4801 || result.messages.length!==4800 || last!==bytes) throw Error(`invalid replay ${result.events.length}/${result.messages.length}/${last}`);
    const hash = createHash('sha256').update(JSON.stringify(result)).digest('hex');
    if (digest && digest!==hash) throw Error('replay changed');
    digest = hash;
    if (i>=0) times.push(ms);
  }
  console.log(JSON.stringify({median:times.sort((a,b)=>a-b)[3],digest,bytes}));
}
```

</details>
