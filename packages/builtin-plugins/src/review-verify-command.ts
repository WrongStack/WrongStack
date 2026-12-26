const CHECK =
  /^(?:typecheck|tsc|tsgo|lint|biome|eslint|oxlint|ruff|flake8|mypy|pyright|pytest|vitest|jest|mocha|ava)$/i;
const SCRIPT = /^(?:typecheck|lint|test|check|build)(?::[\w.-]+)*$/i;
/** A script file named after its check: `scripts/bun-typecheck.mjs`, `vitest.mjs`. */
const CHECK_FILE =
  /(?:^|[\\/_.-])(?:typecheck|tsc|lint|biome|eslint|vitest|jest|mocha|ava)\.[cm]?[jt]s$/i;
/** Words that only run, time or guard the command after them. */
const PREFIX = /^(?:time|nohup|sudo|cross-env|if|then|else|elif|do|while|until|!)$/;

/** Inspect only command positions; never search an unknown program's arguments. */
function isCheck(words: string[]): boolean {
  let i = 0;
  while (i < words.length) {
    const word = words[i++] ?? '';
    if (/^[A-Za-z_]\w*=/.test(word)) continue;
    const exe =
      word
        .split(/[\\/]/)
        .pop()
        ?.replace(/\.(?:cmd|exe)$/i, '')
        .toLowerCase() ?? '';
    if (exe === 'command' || exe === 'env') {
      if (words[i] === '--') i++;
      continue;
    }
    if (PREFIX.test(exe)) continue;
    if (exe === 'timeout' && /^\d+(?:\.\d+)?[smhd]?$/.test(words[i] ?? '')) {
      i++;
      continue;
    }
    if (/^python3?$/.test(exe)) return words[i] === '-m' && CHECK.test(words[i + 1] ?? '');
    if (/^(?:bash|sh|zsh|pwsh|powershell)$/.test(exe)) {
      const flag = words.findIndex((w, at) => at >= i && /^-(?:[a-z]*c|Command)$/i.test(w));
      return flag >= 0 && runsVerification(words[flag + 1] ?? '');
    }
    if (/^(?:uv|poetry|pipenv|pdm|hatch|rye)$/.test(exe)) {
      if (words[i] !== 'run') return false;
      i++;
      continue;
    }
    if (exe === 'uvx' || exe === 'pipx') continue;
    if (exe === 'node') return CHECK_FILE.test(words[i] ?? '');
    if (exe === 'deno') return /^(?:test|lint|check)$/.test(words[i] ?? '');
    if (exe === 'cargo') return /^(check|clippy|test)$/.test(words[i] ?? '');
    if (exe === 'go') return /^(vet|test)$/.test(words[i] ?? '');
    if (!/^(bun|npm|pnpm|yarn|npx|bunx)$/.test(exe)) return CHECK.test(exe);

    const skipFlags = (): void => {
      while (i < words.length) {
        const flag = words[i] ?? '';
        if (/^(--filter|-F|--workspace|-w|--cwd|-C|--prefix)$/.test(flag)) i += 2;
        else if (
          /^(--bun|--silent|-s|--yes|-y|--no-install|-r|--recursive|--[\w-]+=.+)$/.test(flag)
        )
          i++;
        else break;
      }
    };
    skipFlags();
    if (exe === 'npx' || exe === 'bunx') continue;
    const action = words[i++] ?? '';
    if (action === 'exec' || action === 'x' || action === 'dlx') {
      if (words[i] === '--') i++;
      continue;
    }
    if (action === 'run' || action === 'run-script') {
      skipFlags();
      const script = words[i] ?? '';
      return SCRIPT.test(script) || CHECK.test(script) || CHECK_FILE.test(script);
    }
    if (exe === 'npm') return action === 'test' || action === 't';
    return SCRIPT.test(action) || CHECK.test(action) || (exe === 'bun' && CHECK_FILE.test(action));
  }
  return false;
}

/** Recognize simple shell chains without evaluating strings or expanding variables. */
export function runsVerification(command: string): boolean {
  const words: string[] = [];
  let word: string | undefined;
  let quote = '';
  for (let i = 0; i < command.length; i++) {
    const ch = command.charAt(i);
    const next = command.charAt(i + 1);
    if (quote !== "'" && (ch === '\\' || ch === '`') && /[\s'"\\`;|&#]/.test(next)) {
      if (next !== '\n') word = (word ?? '') + next;
      i++;
    } else if (quote) {
      if (ch === quote) quote = '';
      else word = (word ?? '') + ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      word ??= '';
    } else if (ch === '#' && word === undefined) {
      while (i + 1 < command.length && command[i + 1] !== '\n') i++;
    } else if (/[\s;|(){}]/.test(ch) || (ch === '&' && next === '&')) {
      if (word !== undefined) words.push(word);
      word = undefined;
      if (/[\n;|&(){}]/.test(ch)) {
        if (isCheck(words)) return true;
        words.length = 0;
        if (ch === '&' || (ch === '|' && next === '|')) i++;
      }
    } else word = (word ?? '') + ch;
  }
  if (word !== undefined) words.push(word);
  return !quote && isCheck(words);
}
