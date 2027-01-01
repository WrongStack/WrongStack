/** Windows kill-command parsing for the bash kill guard (taskkill, tskill, Stop-Process, WMIC). */

import {
  type KillCommand,
  parsePosixKillTargets,
  parseTaskkillPidFilters,
  SCRIPT_KILL_RE,
  stripPowerShellLauncherHead,
} from './bash-kill-detect.js';

/** Parse a Windows (or Git Bash / WSL `kill`) command; null when it names no target. */
/**
 * taskkill with IO redirections removed. Redirection does not change which
 * process is killed — `> nul`, `2>nul`, `>> log`, `2>&1` and `< nul` all leave
 * the same target — but the `<`/`>` characters made `isSimpleTaskkill` reject
 * the line, so no target was parsed and the guard allowed a kill that the same
 * line without redirection blocked. `|` and `&` stay in place: those sequence
 * commands and remain on the conservative path.
 */
function withoutRedirections(normalized: string): string {
  return normalized
    .replace(/\d?>&\d/g, ' ') // 2>&1, >&2
    .replace(/&>>?\s*[^\s|&]+/g, ' ') // &>log, &>>log
    .replace(/\d?>>?\s*[^\s|&]+/g, ' ') // >nul, 2>nul, >>log
    .replace(/<\s*[^\s|&]+/g, ' ') // <in
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseWindowsKillCommand(command: string, input: string): KillCommand | null {
  let normalized = input;
  // PowerShell binds the first positional argument as -Command (documented
  // default), so `powershell Stop-Process -Id 123` hides the verb behind
  // the launcher head. Rebind to the effective command for every
  // verb-anchored branch below; null means opaque/no inner command.
  const strippedLauncher = stripPowerShellLauncherHead(normalized);
  if (strippedLauncher !== null) normalized = strippedLauncher;
  const hasTaskkillForce = /(?:^|\s)\/F(?=\s|$)/i.test(normalized);
  // Redirections are not command separators, so they must not stop the target
  // from being read; the gate below still rejects `|` and `&`.
  const taskkillText = withoutRedirections(normalized);

  // ── taskkill /PID 1234 or taskkill /F /PID 1234 ──────────────────
  // Locate the target independently of flag order/arguments (`/T`, `/FI ...`).
  // Shell control operators stay unparsed so the conservative pipeline path runs.
  const isSimpleTaskkill =
    /^(?:(?:[a-z]:)?[^\s"']*[\\/])?taskkill(?:\.exe)?\s+/i.test(taskkillText) &&
    !/[|&]/.test(taskkillText);
  // `/PID:1234` (colon-attached) binds identically to `/PID 1234`.
  // taskkill accepts `/PID` more than once and kills every one; reading only
  // the first let `taskkill /PID <other> /PID <protected>` through.
  // `/FI "PID eq <n>"` is the filter spelling of the same kill (live-verified:
  // "SUCCESS: The process with PID <n> has been terminated"), so it names a PID
  // exactly like `/PID <n>` and must reach the same protected-PID check.
  // `/FI "PID <ne|gt|ge|lt|le> <n>"` selects a PID SET instead, so it is carried
  // as `pidFilters` for the guard's protected-PID evaluation.
  const taskkillPidFilters = isSimpleTaskkill ? parseTaskkillPidFilters(taskkillText) : [];
  const taskkillPidFlags = isSimpleTaskkill
    ? [...taskkillText.matchAll(/(?:^|\s)\/PID(?::(\d+)|\s+(\d+))(?=\s|$)/gi)].map((m) =>
        parseInt(m[1] ?? m[2] ?? '', 10),
      )
    : [];
  const taskkillPids = [
    ...taskkillPidFlags,
    ...taskkillPidFilters.filter((filter) => filter.op === 'eq').map((filter) => filter.value),
  ];
  const taskkillRangeFilters = taskkillPidFilters.filter((filter) => filter.op !== 'eq');
  const firstTaskkillPid = taskkillPids[0];
  if (firstTaskkillPid !== undefined || taskkillRangeFilters.length > 0) {
    return {
      ...(firstTaskkillPid !== undefined
        ? {
            pid: firstTaskkillPid,
            ...(taskkillPids.length > 1 ? { pids: taskkillPids } : {}),
          }
        : {}),
      ...(taskkillRangeFilters.length > 0 ? { pidFilters: taskkillRangeFilters } : {}),
      signal: hasTaskkillForce ? 'FORCE' : 'TERM',
      isGroupKill: false,
      isAllKill: false,
      originalCommand: command,
    };
  }

  // ── taskkill /F /IM node.exe (image-name-based broad kill) ──────
  // taskkill also binds the colon-attached value form `/IM:node.exe`
  // (live-verified: exit 128 "process not found" — syntax accepted, image
  // lookup performed), so both spellings are extracted, mirroring the
  // Stop-Process -Id:<pid> handling below.
  const taskkillImMatch = isSimpleTaskkill
    ? taskkillText.match(/(?:^|\s)\/IM(?::([^\s/]+)|\s+([^\s/]+))(?=\s|$)/i)
    : null;
  const taskkillImName = taskkillImMatch?.[1] ?? taskkillImMatch?.[2];
  if (taskkillImName) {
    return {
      name: taskkillImName,
      signal: hasTaskkillForce ? 'FORCE' : 'TERM',
      isGroupKill: false,
      isAllKill: false,
      originalCommand: command,
    };
  }

  // ── taskkill /FI "IMAGENAME eq node.exe" (filter-based name kill) ──
  // /FI uses a quoted filter string instead of /IM. Extract the process
  // name after the `IMAGENAME eq` clause — the most common taskkill filter.
  const taskkillFiMatch = isSimpleTaskkill
    ? taskkillText.match(/(?:^|\s)\/FI\s+"IMAGENAME\s+eq\s+([^"]+)"(?=\s|$)/i)
    : null;
  if (taskkillFiMatch?.[1]) {
    return {
      name: taskkillFiMatch[1],
      signal: hasTaskkillForce ? 'FORCE' : 'TERM',
      isGroupKill: false,
      isAllKill: false,
      originalCommand: command,
    };
  }

  // ── tskill PID ──────────────────────────────────────────────────
  const tskillMatch = normalized.match(/^tskill\s+(\d+)/i);
  if (tskillMatch?.[1]) {
    return {
      pid: parseInt(tskillMatch[1], 10),
      signal: 'TERM',
      isGroupKill: false,
      isAllKill: false,
      originalCommand: command,
    };
  }

  // ── tskill <process name> ────────────────────────────────────────
  // tskill also accepts an image name and kills every process that has it
  // (live-verified); `/A` and `/V` are switches that may sit on either side.
  // Only the numeric form above was parsed, so a name target had no entry in
  // the guard at all. `tskill /?` and a bare `tskill` name no target.
  const tskillNameMatch = /^tskill(?:\.exe)?\s+(.+)$/i.exec(normalized);
  if (tskillNameMatch?.[1]) {
    const nameToken = tskillNameMatch[1]
      .split(' ')
      .find((token) => token !== '' && !token.startsWith('/'));
    if (nameToken) {
      return {
        name: nameToken.replace(/^['"]|['"]$/g, ''),
        signal: 'TERM',
        isGroupKill: false,
        isAllKill: false,
        originalCommand: command,
      };
    }
  }

  // ── PowerShell Stop-Process -Id 1234 / kill -Id 1234 ─────────────
  // This must precede the POSIX signal form so `kill -Id` is not mistaken
  // for a signal named ID. PowerShell also binds the colon-attached value
  // form `-Id:1234` identically (live-verified kill, round
  // r-20260922-exec-killguard-colon-attached), so both the shape and the
  // value extraction accept `:<digits>` as well as the space form.
  // A quoted value binds identically too (`-Id:'1234'`, `-Id "1234"` are
  // live-verified kills): PowerShell converts the string to Int32, so the
  // quote pair is part of the value, not of the parameter.
  const isStopProcIdCommand =
    /^(?:stop-process|kill|spps)(?:\s+-(?:id|pid)(?:\s+['"]?\d+['"]?|:\s*['"]?\d+['"]?)|\s+-[a-zA-Z]+(?::[^\s]+)?)+$/i.test(
      normalized,
    );
  const stopProcIdMatch = normalized.match(
    /(?:^|\s)-(?:id|pid)(?::\s*['"]?(\d+)['"]?|\s+['"]?(\d+)['"]?)(?=\s|$)/i,
  );
  const stopProcId = stopProcIdMatch?.[1] ?? stopProcIdMatch?.[2];
  if (isStopProcIdCommand && stopProcId) {
    return {
      pid: parseInt(stopProcId, 10),
      signal: 'FORCE',
      isGroupKill: false,
      isAllKill: false,
      originalCommand: command,
    };
  }

  // ── Stop-Process 1234 / spps 1234,5678 -Force ─────────────────────
  // -Id is Stop-Process's first positional parameter, so a bare number (or a
  // comma list) is a PID list. `kill <n>` stays with the POSIX branch below.
  const stopProcPositional = normalized.match(
    /^(?:stop-process|spps)\s+(\d+(?:\s*,\s*\d+)*)(?:\s+-[a-zA-Z]+(?::\S+)?)*$/i,
  );
  const positionalPids =
    stopProcPositional?.[1]?.split(/\s*,\s*/).map((v) => parseInt(v, 10)) ?? [];
  const firstPositionalPid = positionalPids[0];
  if (firstPositionalPid !== undefined) {
    const pids = positionalPids;
    return {
      pid: firstPositionalPid,
      ...(pids.length > 1 ? { pids } : {}),
      signal: 'FORCE',
      isGroupKill: false,
      isAllKill: false,
      originalCommand: command,
    };
  }

  // ── Git Bash / WSL: kill [-9|-TERM|-s SIG] [--] 12345 [67890 ...] ──
  // This branch must precede name parsing so a numeric target stays a PID.
  const gitBashKill = parsePosixKillTargets(normalized, command);
  if (gitBashKill) return gitBashKill;

  // ── PowerShell Stop-Process -Name "node" (multi-char name) ─────────
  // Uses greedier capture with end anchor to grab the full name. Also
  // accepts the colon-attached form `-Name:node` and a quoted value after
  // the colon (`-Name:'node'`, `-Name:"node"`), which PowerShell binds
  // identically to the space form, and allows preceding PowerShell flags
  // such as `-Force` or `-ErrorAction SilentlyContinue` (without crossing
  // shell separators `;`, `|`, `&`).
  // `*`, `?`, `[`/`]` are PowerShell wildcards (`-Name nod*`); excluding
  // them left a wildcard kill unparsed and therefore unblocked.
  const stopProcNameMatch = normalized.match(
    /^(?:stop-process|kill|spps)\s+(?:[^;|&]*?\s)?-(?:name|nam|na|n)(?::\s*['"]?([a-zA-Z0-9_.*?[\]-]+)['"]?|\s+(?:['"]([a-zA-Z0-9_.*?[\]-]+)['"]|([a-zA-Z0-9_.*?[\]-]+)))(?:\s|$)/i,
  );
  const stopProcName = stopProcNameMatch?.[1] ?? stopProcNameMatch?.[2] ?? stopProcNameMatch?.[3];
  if (stopProcName) {
    return {
      name: stopProcName,
      signal: 'FORCE',
      isGroupKill: false,
      isAllKill: false,
      originalCommand: command,
    };
  }

  // ── Bare name via PowerShell alias: kill node, stop-process node ──
  const stopProcStandalone = normalized.match(
    /^(?:stop-process|kill|spps)\s+['"]?([a-zA-Z][a-zA-Z0-9_.*?[\]-]+|[*?[][a-zA-Z0-9_.*?[\]-]*)['"]?$/i,
  );
  if (stopProcStandalone?.[1]) {
    return {
      name: stopProcStandalone[1],
      signal: 'FORCE',
      isGroupKill: false,
      isAllKill: false,
      originalCommand: command,
    };
  }

  // ── WMIC process where "name='node.exe'" delete ────────────────────
  // Quote-stripping: capture everything between name=' and the next quote
  const wmicMatch = normalized.match(
    /^wmic\s+process\s+where\s+['"]?(?:name\s*=\s*['"]?)([a-zA-Z0-9_.-]+)/i,
  );
  if (wmicMatch?.[1]) {
    return {
      name: wmicMatch[1],
      signal: 'FORCE',
      isGroupKill: false,
      isAllKill: false,
      originalCommand: command,
    };
  }

  // ── WMIC process where "ProcessId=1234" delete ─────────────────────
  // Issue #360: the name= branch above misses PID-targeted wmic deletes;
  // extract the ProcessId so it flows through the same protected-PID check
  // (isKillProtected -> registry.shouldBlockKill) as taskkill /PID.
  const wmicPidMatch = normalized.match(
    /^wmic\s+process\s+where\s+['"]?processid\s*=\s*['"]?(\d+)/i,
  );
  if (wmicPidMatch?.[1]) {
    return {
      pid: parseInt(wmicPidMatch[1], 10),
      signal: 'FORCE',
      isGroupKill: false,
      isAllKill: false,
      originalCommand: command,
    };
  }

  // ── Scripts named kill*.ps1, kill*.bat, kill*.cmd, kill*.sh ──────
  // Blocked conservatively — we can't inspect script contents. Uses
  // SCRIPT_KILL_RE which ends with (?:\s|$) so zero-arg scripts match.
  // Signal is FORCE (matching other name-based windows branches) since
  // isKillProtected always returns true for the "kill-script" sentinel.
  const killScriptMatch = normalized.match(SCRIPT_KILL_RE);
  if (killScriptMatch) {
    return {
      name: 'kill-script', // sentinel — isKillProtected always blocks "kill-script"
      signal: 'FORCE',
      isGroupKill: false,
      isAllKill: false,
      originalCommand: command,
    };
  }

  return null;
}
