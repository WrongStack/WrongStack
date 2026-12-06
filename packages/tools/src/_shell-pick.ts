/**
 * Shell picker for the `bash` tool on Windows.
 *
 * Historically the bash tool always fell back to `cmd.exe` on Windows — a
 * reasonable default for the small set of POSIX-style commands the tool was
 * built around (`echo`, `dir`, `cd`, `set`, etc.). That breaks when the
 * caller emits PowerShell-style commands (e.g. Codex on Windows routinely
 * emits `Get-Content`, `Get-ChildItem`, `Set-Location`, …), which `cmd.exe`
 * rejects with "'Get-Content' is not recognized as an internal or external
 * command, operable program or batch file." This module decides — purely from
 * the command string and a few well-known env vars — which shell should run
 * the command. It returns a tagged value; bash.ts does the actual spawn.
 *
 * The picker never spawns anything itself, so it is safe to unit-test in
 * isolation. Shell *resolution* (finding the actual binary on PATH) lives in
 * `_win32-resolve.ts` and runs at spawn time.
 * @see {@link ../../docs/configuration.md#windows-shell-selection-wrongstackshell} for user-facing documentation of the WRONGSTACK_SHELL env var and auto-detection behavior.
 *
 * Selection precedence (Windows only):
 *   1. `WRONGSTACK_SHELL` env var, if it names a known shell (cmd | powershell
 *      | pwsh). This is the override for users who want a fixed shell.
 *   2. Auto-detect: if the command "looks like" PowerShell — i.e. uses cmdlet
 *      verb-noun syntax, $-variables, subexpressions, here-strings, etc. —
 *      route to PowerShell. Prefers `pwsh` (PowerShell 7+) and falls back to
 *      `powershell` (Windows PowerShell 5.1) at spawn time.
 *   3. Default: `cmd.exe` (preserves legacy behavior).
 *
 * On non-Windows the picker is a no-op — bash.ts already routes through
 * `/bin/bash -c`. We return `'cmd'` as a sentinel value that means "the
 * platform default"; bash.ts maps it to the right binary.
 *
 * See docs/configuration.md § "Windows shell selection (WRONGSTACK_SHELL)" for
 * user-facing documentation of the env var and auto-detection behaviour.
 */

export type BashShell = 'cmd' | 'powershell' | 'pwsh' | 'bash';

/** Sentinel returned on POSIX — bash.ts maps this to `/bin/bash -c`. */
export const POSIX_DEFAULT: BashShell = 'cmd';

interface PickShellEnv {
  /** Read-only env view. Tests pass `{ get: (k) => process.env[k] }`. */
  get(key: string): string | undefined;
}

/**
 * Decide which shell should execute `command` on `platform`. Pure function —
 * no I/O, no side effects, no exceptions (invalid input returns the default).
 */
export function pickShell(
  platform: NodeJS.Platform,
  command: string,
  env: PickShellEnv,
): BashShell {
  if (platform !== 'win32') return POSIX_DEFAULT;

  // 1. Explicit override. Unknown values are ignored (the override is a
  //    safety hatch, not a free-form field — silently ignoring typos is
  //    friendlier than throwing on a config typo).
  const override = env.get('WRONGSTACK_SHELL')?.trim().toLowerCase();
  if (override === 'cmd' || override === 'cmd.exe') return 'cmd';
  if (override === 'powershell' || override === 'powershell.exe') return 'powershell';
  if (override === 'pwsh' || override === 'pwsh.exe') return 'pwsh';
  if (override === 'bash' || override === 'bash.exe' || override === 'git-bash') return 'bash';

  // 2. Auto-detect: command looks like PowerShell.
  if (looksLikePowerShell(command)) return 'pwsh';

  // 3. Legacy default.
  return 'cmd';
}

/**
 * Heuristic PowerShell detector. Conservative on purpose — false positives
 * route `cmd.exe` work into PowerShell (different parsing rules, different
 * exit-code semantics, sometimes very different stdout), which is more
 * disruptive than a single "command not recognized" error. We only return
 * true for patterns that are unambiguously PowerShell.
 *
 * Detected patterns:
 *   - cmdlet verb-noun syntax (`Get-`, `Set-`, `New-`, `Remove-`, `Add-`,
 *     `Clear-`, `Copy-`, `Move-`, `Rename-`, `Test-`, `Update-`, `Write-`,
 *     `Read-`, `Push-`, `Pop-`, `Invoke-`, `Start-`, `Stop-`, `Wait-`,
 *     `Out-`, `Format-`, `Group-`, `Measure-`, `Compare-`, `Resolve-`,
 *     `ConvertTo-`, `ConvertFrom-`, `Import-`, `Export-`, `Select-`,
 *     `Where-`, `ForEach-`, `Sort-`, `Tee-`, `Split-`, `Join-`, `Limit-`,
 *     `Skip-`, `Step-`, `Trace-`, `Debug-`, `Register-`, `Unregister-`,
 *     `Enable-`, `Disable-`, `Restart-`, `Suspend-`, `Resume-`, `Save-`,
 *     `Open-`, `Close-`, `Lock-`, `Unlock-`, `Mount-`, `Dismount-`,
 *     `Enter-`, `Exit-`, `Use-`, `Show-`, `Hide-`, `Find-`, `Search-`,
 *     `Watch-`, `Initialize-`, `Optimize-`, `Compress-`, `Expand-`,
 *     `Convert-`, `Merge-`, `Checkpoint-`, `Undo-`, `Redo-`, `Approve-`,
 *     `Deny-`, `Block-`, `Grant-`, `Revoke-`, `Assert-`, `Confirm-`,
 *     `Resolve-`, `Wait-`, `Receive-`, `Send-`, `Connect-`, `Disconnect-`,
 *     `Read-`, `Write-`).
 *   - $-prefixed variables (`$env:`, `$foo`, `$script:bar`, `$_`).
 *   - Subexpressions (`$(...)`).
 *   - Here-strings (`@"…"@`, `@'…'@`).
 *   - Splatting (`@(...)` at start of argument, `@{}` hash table).
 *   - PowerShell-comparison operators (`-eq`, `-ne`, `-lt`, `-gt`, `-le`,
 *     `-ge`, `-like`, `-notlike`, `-match`, `-notmatch`, `-contains`,
 *     `-in`, `-and`, `-or`, `-not`, `-band`, `-bor`, `-bxor`,
 *     `-replace`, `-split`, `-join`, `-is`, `-as`, `-f`).
 *   - `.ps1` extension mentioned in the command.
 *   - `&` call operator followed by a `$`-variable (`& $cmd ...`).
 *   - PowerShell-only aliases: `gci`, `gi`, `gp`, `gcm`, `gps`. Unix-style
 *     names (`ls`, `cat`, `cp`, `mv`, `rm`, `sl`) are deliberately NOT
 *     treated as PowerShell tells — they are Git-Bash/MSYS-normal on
 *     Windows and their PS alias semantics differ (`rm -rf` fails in PS).
 *   - `#requires` directive at start of script.
 *   - `param()` block at start of script.
 *
 *    The Windows-style path `C:\` alone is not a PowerShell tell — both
 *    shells accept it. We only flip on PS-specific syntax.
 *
 * The function is case-insensitive and tolerates leading whitespace.
 */
export function looksLikePowerShell(command: string): boolean {
  if (!command) return false;
  const trimmed = command.trimStart();

  // .ps1 file in the command → almost certainly PowerShell.
  if (/\.ps1\b/i.test(trimmed)) return true;

  // #requires directive — only PowerShell has this.
  if (/^\s*#requires\s/i.test(trimmed)) return true;

  // param() block at start of script — PowerShell parameter declaration.
  if (/^\s*param\s*\(/i.test(trimmed)) return true;

  // Variable reference / subexpression / here-string / splatting.
  // These four are unambiguous PowerShell syntax — no false positives in
  // any common cmd.exe or POSIX shell.
  if (/\$[\w:{]/i.test(trimmed)) return true; // $foo, $env:PATH, $script:x, $_
  if (/\$\(/.test(trimmed)) return true; // $(...)
  if (/@\s*['"]/.test(trimmed)) return true; // @'...'@ or @"..."@
  if (/&\s+\$/.test(trimmed)) return true; // & $cmd args
  if (/(^|\s)@\s*\(/.test(trimmed)) return true; // @(...) splat
  if (/(^|\s)@\{/.test(trimmed)) return true; // @{} hash table / splatting

  // PowerShell comparison / logical operators. The leading dash + letter
  // pattern is rare in cmd.exe scripts (cmd.exe flags are usually `/x`),
  // so `-eq`, `-like`, etc. are reliable tells. We require a word boundary
  // on each side to avoid matching inside paths like `C:\foo-eq\bar`.
  // Note: -f is excluded here because it is a universal CLI flag (`rm -f`,
  // `git checkout -f`); the PowerShell string format operator is detected below.
  // The split family is `-split` plus its case variants `-isplit` / `-csplit`
  // (`-osplit` is not a PowerShell operator). The plain `-split` used to be
  // missing, so `'a,b' -split ','` — no `$variable` and no cmdlet to catch it —
  // stayed unrecognised and was routed to cmd.exe, which answers
  // "'-split' is not recognized…".
  if (
    /(?:^|[\s[({,;])(?:-eq|-ne|-lt|-gt|-le|-ge|-like|-notlike|-match|-notmatch|-contains|-notcontains|-in|-notin|-and|-or|-not|-band|-bor|-bxor|-replace|-split|-isplit|-csplit|-join|-is|-as)(?:$|[\s\])},;])/i.test(
      trimmed,
    )
  ) {
    return true;
  }

  // PowerShell string format operator: `"{0}..." -f <args>`. Requires the
  // preceding format string so CLI flags like `git checkout -f` or `rm -f`
  // are never misclassified as PowerShell format operations.
  if (/(?:'[^']*\{\d+\}[^']*'|"[^"]*\{\d+\}[^"]*")\s+-f(?:$|[\s\])},;])/i.test(trimmed)) {
    return true;
  }

  // Cmdlet verb-noun: `<Verb>-<Noun>` where Verb is one of the canonical
  // PowerShell verbs (unambiguous list above). The Verb must be followed
  // by `-` and at least one more hyphen-separated token. This avoids
  // matching unix-style single-dash flags (`-rf`, `-la`) and double-dash
  // flags (`--foo`).
  if (PS_VERB_RE.test(trimmed)) return true;

  // Common PowerShell aliases that have no cmd.exe equivalent.
  // `\b<alias>\b` at the start of a token; preceded by start-of-string or a
  // command separator so we don't fire on substrings inside longer tokens.
  //
  // Excluded aliases (too ambiguous with cmd.exe builtins / common unix
  // tools that resolve through PATHEXT on Windows):
  //   - `where` (cmd.exe `where` finds executables on PATH; PS `where` is
  //      Where-Object, a pipeline filter — totally different semantics).
  //   - `select` (cmd.exe has no `select`, but PS `select` is `Select-Object`
  //      and we don't want a stray match in scripts that pipe `dir` into
  //      something else).
  //   - `ps` (single-letter collision with too many tokens; gcm/gps cover
  //      the common Get-Process / Get-Command cases more precisely).
  //   - `rm`/`cat`/`cp`/`mv`/`sl` (formerly matched): these are everyday
  //      Git-Bash/MSYS/GnuWin commands on Windows dev machines. Routing
  //      `rm -rf node_modules` into PowerShell breaks it (PS `rm` is
  //      Remove-Item, which rejects `-rf`), so they are NOT PowerShell
  //      tells. Only aliases that exist nowhere else (gci, gi, gp, gcm,
  //      gps) remain.
  if (/(?:^|[\s;&|])(gci|gi|gp|gcm|gps)\b/i.test(trimmed)) {
    return true;
  }

  // Second-pass: additional unambiguous PowerShell patterns.
  if (looksLikePowerShellExtended(command)) return true;

  return false;
}

/**
 * Extended PowerShell detection — patterns that are unambiguous but less
 * common than the verb-noun cmdlets caught by the first pass.
 *
 * Covers: -WhatIf / -Confirm / -ErrorAction flags, trailing `2>&1` in
 * combination with other PS signals, `[type]` casts, Where/ForEach/
 * Select-Object pipeline, PS comment blocks, Write-* output cmdlets,
 * registry paths (HKLM:/HKCU:), -AsPlainText, -PipelineVariable.
 */
export function looksLikePowerShellExtended(command: string): boolean {
  if (!command) return false;
  const trimmed = command.trimStart();

  // -WhatIf / -Confirm / -ErrorAction — cmdlet-specific flags.
  // Use \s before flag (not \b) because \b after word chars like `t` in
  // `foo.txt` doesn't match the space before `-WhatIf`.
  if (/(?:^|\s)[-/](?:WhatIf|Confirm|ErrorAction)(?::[^\s]+|\s|=|$)/i.test(trimmed)) {
    return true;
  }

  // Pipeline cmdlets that only exist in PowerShell.
  if (
    /(?:^|[\s;&|])(Where-Object|ForEach-Object|Select-Object|Sort-Object|Group-Object|Measure-Object|Compare-Object|Tee-Object)(?:\s|$)/i.test(
      trimmed,
    )
  ) {
    return true;
  }

  // Write-* output cmdlets (Write-Host, Write-Output, Write-Error, etc.)
  if (/\bWrite-(?:Host|Output|Error|Warning|Verbose|Debug|Information)(?:\s|$)/i.test(trimmed)) {
    return true;
  }

  // Registry provider paths: HKLM:\ HKCU:\ HKCR:\ — only PowerShell.
  if (/HK(?:LM|CU|CR|U|CC|DD|PD):\\/i.test(trimmed)) return true;

  // [type] casts: [string], [int], [xml], [System.IO.File] etc.
  if (/\[(?:string|int|bool|xml|double|float|decimal|char|byte|long|System\.)/i.test(trimmed)) {
    return true;
  }

  // PS comment block start <# ... #>
  if (/^\s*<#|#>\s*$/m.test(trimmed)) return true;

  // Common PS-only parameters: -AsPlainText, -PipelineVariable,
  // -FilterHashtable, -OutVariable.
  //
  // The bare short aliases `-pv`/`-ov` were removed: `-pv` is the canonical
  // GNU flag for `tar`/`cp`/`rsync` (verbose + preserve), so `tar -pv a.tar`
  // is everyday POSIX usage that cmd.exe runs natively. Matching it here sent
  // working cmd.exe work into PowerShell, which is exactly the disruption the
  // conservative contract above exists to prevent. The unambiguous long
  // parameters stay; this mirrors the base detector's exclusion of `-f`
  // ("a universal CLI flag", `rm -f` / `git checkout -f`).
  if (
    /(?:^|\s)[-//](?:AsPlainText|PipelineVariable|FilterHashtable|OutVariable)(?:\s|=|$)/i.test(
      trimmed,
    )
  ) {
    return true;
  }

  return false;
}

/**
 * Wrap a user command for execution via `pwsh -Command -` (stdin pipe).
 *
 * The wrapper addresses four reliability gaps in Windows PowerShell:
 *
 * 1. **Console output encoding**: PS 5.1 outputs in the system codepage
 *    (often Windows-1252) which mojibakes non-ASCII. Setting
 *    `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8` at the
 *    top of the script ensures UTF-8 output in both editions.
 *
 * 2. **Exit-code propagation**: Native commands (dotnet, npm, node, etc.)
 *    set `$LASTEXITCODE`. Without explicit propagation, `pwsh -Command -`
 *    exits 0 even when the native command failed. Running the command body
 *    and then exiting with `$LASTEXITCODE` when it is numeric preserves native
 *    exit codes without swallowing PowerShell output.
 *
 * 3. **Confirmation suppression**: `$ConfirmPreference='None'` suppresses
 *    interactive confirmation prompts (e.g. `-Confirm` cmdlets) so scripts
 *    don't block waiting for user input. `$WhatIfPreference=$false` ensures
 *    commands actually RUN (not just print what they would do).
 *
 * The caller encodes this script as UTF-16LE Base64 for `-EncodedCommand`.
 * Do not prefix it with a BOM: the encoded command is already decoded using
 * PowerShell's required UTF-16LE representation.
 */
export function wrapPowerShellScript(command: string): string {
  const bootstrap =
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8;' +
    "$ConfirmPreference='None';$WhatIfPreference=$false";
  return (
    bootstrap +
    "\n$ErrorActionPreference='Stop'\n" +
    command +
    '\nif ($LASTEXITCODE -is [int]) { exit $LASTEXITCODE }'
  );
}

/**
 * The canonical PowerShell verbs (and their common variants). Used only by
 * `looksLikePowerShell` to detect `<Verb>-<Noun>` cmdlet syntax. The full
 * list is long; we cover every verb in the PowerShell 7 SDK's
 * `VerbsCommon`, `VerbsData`, `VerbsDiagnostic`, `VerbsLifecycle`,
 * `VerbsOther`, `VerbsSecurity`, and `VerbsCommunications` modules, plus the
 * most-used verbs from `VerbsApproved`.
 *
 * We list them in the regex below rather than as a Set because matching is
 * done in a single regex pass over the command string — building a Set and
 * scanning every token would be slower and harder to read.
 */
const PS_VERB_RE = new RegExp(
  // Boundaries: start-of-string, whitespace, `;`, `&`, `|`, `(`, `{`, `,`.
  '(?:^|[\\s;&|\\(\\{,])' +
    // The verb itself, followed by `-`.
    '(?:' +
    'Get|Set|New|Remove|Add|Clear|Copy|Move|Rename|Test|Update|Write|Read|Push|Pop|Invoke|Start|Stop|Wait|' +
    'Out|Format|Group|Measure|Compare|Resolve|ConvertTo|ConvertFrom|Convert|Import|Export|Select|Where|ForEach|Sort|' +
    'Tee|Split|Join|Limit|Skip|Step|Trace|Debug|Register|Unregister|Enable|Disable|Restart|Suspend|Resume|Save|' +
    'Open|Close|Lock|Unlock|Mount|Dismount|Enter|Exit|Use|Show|Hide|Find|Search|Watch|Initialize|Optimize|' +
    'Compress|Expand|Merge|Checkpoint|Undo|Redo|Approve|Deny|Block|Grant|Revoke|Assert|Confirm|Receive|Send|' +
    'Connect|Disconnect|Reset|Backup|Restore|Publish|Unpublish|Install|Uninstall|Build|Rebuild|Deploy|' +
    'Submit|Process|Complete|Approve|Revoke|Pay|Refund|Decline|Receive|Send' +
    ')-' +
    // Noun: at least one non-space, non-quote character. We require a `-`
    // after the verb, so the matched token is at minimum `Verb-X` — already
    // cmdlet-shaped. Noun chars are `[A-Za-z0-9]`; PowerShell noun tokens
    // never contain spaces or punctuation.
    '[A-Za-z][A-Za-z0-9]+(?:[\\-\\+][A-Za-z][A-Za-z0-9]+)*' +
    // Optional: followed by whitespace, end-of-string, `-` (continuation),
    // or a flag. This avoids matching only the *prefix* of a longer token
    // (e.g. `Get-Content` shouldn't fire if the next char is itself a
    // letter forming part of a longer path — but paths can't follow a
    // cmdlet verb without a space, so a trailing non-letter is sufficient).
    '(?:$|[\\s\\-\\;\\&\\|\\(\\)\\{\\},])',
  'i',
);

/**
 * Return the argv prefix for a given shell. The bash tool passes a single
 * command string and expects the shell to interpret it. cmd.exe uses
 * `/c <cmd>`; PowerShell uses `-EncodedCommand <base64>`. The encoded payload
 * avoids quoting bugs for multi-line, quoted, and dollar-sign-laden scripts.
 */
export function shellArgs(shell: BashShell): string[] {
  // The caller appends a UTF-16LE Base64 payload for PowerShell.
  if (shell === 'powershell' || shell === 'pwsh') {
    return ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand'];
  }
  if (shell === 'bash') {
    return ['-c'];
  }
  return ['/c'];
}

/**
 * Post-failure diagnosis: when a Windows shell command exits non-zero, scan it
 * for bash/POSIX idioms the shell does not accept and return a short, targeted
 * hint (with the right replacement) so the model self-corrects on the next turn.
 *
 * Deliberately **failure-coupled** — the bash tool only calls this on a
 * non-zero exit. That keeps it noise-free (PowerShell aliases `ls`/`cat`/`rm`
 * succeed, so they never reach here) and side-steps shell-version nuance: `&&`
 * works in PowerShell 7 and cmd.exe (so those commands succeed and are never
 * flagged) but breaks in Windows PowerShell 5.1 (where the command fails and is
 * flagged). Never mutates or blocks — advisory only.
 *
 * Returns `undefined` when nothing actionable is found (including any POSIX
 * call — bash idioms are correct there).
 */
export function diagnoseBashism(command: string, shell: BashShell): string | undefined {
  if (!command || shell === 'bash') return undefined;
  const isCmd = shell === 'cmd';
  const hints: string[] = [];
  const add = (h: string) => {
    if (!hints.includes(h)) hints.push(h);
  };

  if (/\/dev\/null/.test(command)) {
    add(
      isCmd
        ? 'use `nul` instead of `/dev/null` (e.g. `2>nul`)'
        : 'use `$null` instead of `/dev/null` (e.g. `2>$null`)',
    );
  }
  if (/(^|[;&|]\s*)export\s+[A-Za-z_]\w*=/.test(command)) {
    add(
      isCmd
        ? 'set env vars with `set NAME=value`, not `export`'
        : "set env vars with `$env:NAME = 'value'`, not `export`",
    );
  }
  if (/<<-?\s*['"]?[A-Za-z_]\w*/.test(command)) {
    add(
      isCmd
        ? 'cmd has no heredocs — write the content to a file or use multiple `echo` lines'
        : "PowerShell has no heredocs — use a single-quoted here-string `@'…'@` (closing `'@` at column 0)",
    );
  }
  // && / || only break in Windows PowerShell 5.1; pwsh 7 and cmd.exe accept them
  // (and those commands therefore succeed and never reach this diagnosis).
  if (shell === 'powershell' && /(&&|\|\|)/.test(command)) {
    add(
      'Windows PowerShell 5.1 has no `&&`/`||` — separate commands with `;` (check `$LASTEXITCODE`)',
    );
  }
  if (/\brm\s+-[A-Za-z]*[rf]/.test(command)) {
    add(
      isCmd
        ? '`rm` is not a cmd builtin — use `del` (files) or `rmdir /s /q` (dirs)'
        : "use `Remove-Item -Recurse -Force` — the `rm -rf` bash flags don't exist in PowerShell",
    );
  }
  if (/\bwhich\s+\S/.test(command)) {
    add(
      isCmd ? 'use `where <cmd>` instead of `which`' : 'use `Get-Command <cmd>` instead of `which`',
    );
  }
  // Text filters at a command position, mostly the tail of a pipe: a bench run
  // (2026-10-28) failed 286 `… | tail -15` calls in PowerShell with no hint.
  if (/(^|[;&|]\s*)(head|tail)\b/.test(command)) {
    add(
      isCmd
        ? 'cmd has no `head`/`tail` — use `more` or drop the filter'
        : 'use `Select-Object -First N` / `-Last N` instead of `head`/`tail`',
    );
  }
  if (/(^|[;&|]\s*)(grep|sed)\b/.test(command)) {
    add(
      isCmd
        ? 'cmd has no `grep`/`sed` — use `findstr`, or the grep tool'
        : 'use `Select-String` (or the grep tool) instead of `grep`; `sed` has no builtin — use `-replace`',
    );
  }

  if (hints.length === 0) return undefined;
  const label = isCmd ? 'cmd.exe' : shell === 'pwsh' ? 'PowerShell 7' : 'Windows PowerShell';
  return `[wrongstack] This command failed and contains bash/POSIX syntax that ${label} does not accept — ${hints.join('; ')}. Rewrite it in ${isCmd ? 'cmd' : 'PowerShell'} syntax and retry.`;
}
