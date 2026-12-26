const CHECK_RE =
  /\b(?:typecheck|tsc|tsgo|lint|biome|eslint|oxlint|ruff|flake8|mypy|pyright|pytest|vitest|jest|mocha|ava|cargo\s+(?:check|clippy|test)|go\s+(?:vet|test)|bun\s+(?:--filter\s+\S+\s+)?(?:run\s+)?(?:typecheck|lint|test|check|build)|npm\s+(?:test|run\s+(?:typecheck|lint|test|check|build))|pnpm\s+(?:test|run\s+(?:typecheck|lint|test|check|build)|typecheck|lint|check)|yarn\s+(?:test|typecheck|lint|check))\b/i;

/** Commands that only name a check: in a message, a search, a path or a package list. */
const ONLY_NAMES_RE =
  /^\s*(?:(?:echo|printf|git|gh|grep|rg|find|cat|less|head|tail|ls|dir|sed|awk|which|where|command|rm|mv|cp|mkdir|touch)\b|(?:npm|pnpm|yarn|bun)\s+(?:i|install|add|remove|uninstall|why|info|view)\b|(?:pip3?|uv\s+pip)\s+install\b)/i;

/**
 * Does this shell command run a check (tests, types, lint, build)? Each part of a
 * chain counts by itself: `cd app && bun test` does, `echo "run vitest"` does not.
 */
export function runsVerification(command: string): boolean {
  return command
    .split(/&&|\|\||[;|\n]/)
    .some((part) => !ONLY_NAMES_RE.test(part) && CHECK_RE.test(part));
}
