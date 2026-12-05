import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * On Windows, Node.js `spawn()` without a shell does NOT resolve .cmd/.bat
 * extensions through PATHEXT — it only auto-resolves .exe. Most Node.js CLI
 * tools (npx, pnpm, biome, tsc, vitest, etc.) ship as .cmd wrappers on
 * Windows. This function resolves the command name to its full path so spawn
 * can find it without relying on shell-mode argument concatenation.
 *
 * On non-Windows, returns the command unchanged.
 */
export function resolveWin32Command(cmd: string): string {
  if (process.platform !== 'win32') return cmd;

  const pathext = (process.env['PATHEXT'] ?? '.COM;.EXE;.BAT;.CMD;.VBS;.JS;.WS;.MSC')
    .toLowerCase()
    .split(';');

  // A path or a PATHEXT-qualified name is already the file to execute. A dot
  // that is merely part of the BASE name (`mytool.1`, `python3.12`) is not an
  // extension: treating every `path.extname` as "already resolved" returned
  // `mytool.1` unchanged when `mytool.1.cmd` was on PATH, so the caller never
  // built the cmd.exe shim and spawn failed with ENOENT. Windows itself only
  // appends `.exe` when the name has no extension, and never appends a PATHEXT
  // suffix to a dotted name, so such a command has to be resolved here.
  const extension = path.extname(cmd.replace(/\//g, '\\')).toLowerCase();
  if (
    cmd.includes('/') ||
    cmd.includes('\\') ||
    (extension !== '' && pathext.includes(extension))
  ) {
    return cmd;
  }

  const pathDirs = (process.env['PATH'] ?? '').split(path.delimiter);

  for (const rawDir of pathDirs) {
    // cmd.exe and libuv both accept a quoted entry (`"C:\Program Files\x"`);
    // joined verbatim it named no real file, so the shim there was never
    // found and the bare name failed ENOENT. An entry that is empty once
    // unquoted would resolve against the process cwd — skip it.
    const dir = rawDir.trim().replace(/^"|"$/g, '');
    if (!dir) continue;
    const base = path.join(dir, cmd);
    // Check extensions in PATHEXT order. .EXE should win first because
    // it's typically listed first, and .exe doesn't need shell: true.
    for (const ext of pathext) {
      const full = `${base}${ext}`;
      try {
        // X_OK alone also accepts directories, which cannot be launched.
        if (!fs.statSync(full).isFile()) continue;
        fs.accessSync(full, fs.constants.X_OK);
        return full;
      } catch {
        // No accessible executable with this extension — try next.
      }
    }
  }

  // Not found — return original; let spawn report ENOENT with the
  // expected error message so tools can surface it properly.
  return cmd;
}
