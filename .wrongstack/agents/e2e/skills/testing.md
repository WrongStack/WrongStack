## Timing and synchronization

- In `e2e/four-tab-live-runs.spec.ts`, derive `firstResult > lastSend` from stub timestamps (`requests[].at` versus controlled result-write), or set the stub delay above the worst-case send loop. `STUB_DELAY_MS=4000` has no slack when settle/poll costs ~1s per tab.
- Replace post-action `waitForTimeout` with same-surface synchronization: after `Enter`, await rendered prompt text as in `e2e/four-tab-no-mixing.spec.ts`; after switching tabs, await session-bound composer state before `fill()` so a pending reset cannot erase the draft.
- Await `key.operation_result` for `provider.remove` before sending `provider.add`; sleeping can produce duplicate-refusal failures.
- Before calling `closeStartupTab` in `e2e/helpers/session-tabs.ts`, await a bounded composer `waitFor`: its non-waiting `isVisible()` guard can silently skip cleanup. Retain an authoritative downstream tab-count assertion.
- For multi-file feedback tests, account for the shared `deadline` AbortController in `packages/plug-lsp/src/post-edit-feedback.ts`: `waitMs = min(diagnosticsWaitMs, 5000)` spans all files per call. Give each call its own runtime rather than reusing one fixed `deadlineAt`; avoid timing-dependent per-file `Verified file(s): N` expectations.

## Selectors and visual assertions

- Before flagging immediate `getComputedStyle` sampling as flaky, inspect `packages/webui/src/index.css`: the unlayered `:focus-visible` rule overrides Tailwind’s `transition-colors` with `transition-property` excluding `outline-color`, making focus-ring sampling deterministic.
- Prefer `data-testid` selectors such as `activity-bar-*` in `packages/webui/src/components/activity-bar/index.tsx` over `/\(Ctrl/` aria-label matches. `MOD_KEY_LABEL` in `packages/webui/src/lib/platform.ts` renders `⌘` on Apple and `Ctrl` elsewhere.
- For terminal identity across container moves, tag `.xterm` with a dataset probe and assert `.xterm-rows` textContent persistence. Do not compare outerHTML: FitAddon legitimately rebuilds row markup during resizing.

## Desktop terminal fixture

- Open `tests/desktop-ui-browser.mjs` terminal sessions with `?terminal`; drive output through `window.terminalStreams[i].channel.onmessage(new TextEncoder().encode('...').buffer)`. Assert against `window.terminalStreams`, `window.terminalStops`, and `window.terminalAcks`; use the fixture’s `host_request` stubs for `session.resize` and `session.write`.
