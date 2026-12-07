## Synchronization

- Synchronize e2e actions with observable state rather than `waitForTimeout`: after `Enter`, await rendered prompt text; after switching tabs, await session-bound composer state before `fill()`; await `key.operation_result` after `provider.remove` before `provider.add`; derive cross-frame timing assertions from stub timestamps such as `requests[].at` and controlled result-write times, not a fixed delay that the UI loop may outlast.
- Before calling helpers with non-waiting `isVisible()` early-return guards, such as `closeStartupTab` in `e2e/helpers/session-tabs.ts`, await a bounded shell-ready condition such as composer visibility, then retain an authoritative setup assertion such as the expected tab count.

## Portable Selectors

- Prefer stable `data-testid` selectors over platform-derived shortcut labels: `MOD_KEY_LABEL` in `packages/webui/src/lib/platform.ts` produces `⌘` on Apple platforms and `Ctrl` elsewhere; activity-bar test IDs are defined in `packages/webui/src/components/activity-bar/index.tsx`.

## Assertion Review

- Before diagnosing an immediate `getComputedStyle` assertion as a timing flake, inspect the effective CSS transition properties: the unlayered `:focus-visible` rule in `packages/webui/src/index.css` excludes `outline-color` from `transition-property`, overriding Tailwind’s `transition-colors` and making that property’s immediate sample deterministic.