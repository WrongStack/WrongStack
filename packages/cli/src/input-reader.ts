import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as readline from 'node:readline';
import type { InputReader, PromptOption, ReadKeyOptions } from '@wrongstack/contracts/types';
import { DefaultSecretScrubber, restrictFilePermissions } from '@wrongstack/core/security';
import {
  resolveWstackPaths,
  setOutputLineGuard,
  setRawMode,
  writeOut,
} from '@wrongstack/core/utils';

import { dropLastGrapheme } from './picker-key-state.js';

interface ReadlineInputReaderOptions {
  historyFile?: string | undefined;
  prompt?: string | undefined;
}

const historyScrubber = new DefaultSecretScrubber();

export class ReadlineInputReader implements InputReader {
  private rl?: readline.Interface | undefined;
  private readonly historyFile: string;
  /** History file already owner-only hardened. F93 (WS-045). */
  private historyHardened = false;
  private history: string[] = [];
  private pending = false;
  private suppressNextHistory = false;
  /** Whether the last read ended with an answer rather than Ctrl-C / Ctrl-D. */
  private lastReadAnswered = false;

  constructor(opts: ReadlineInputReaderOptions = {}) {
    this.historyFile =
      opts.historyFile ?? resolveWstackPaths({ projectRoot: process.cwd() }).historyFile;
  }

  private async loadHistory(): Promise<void> {
    try {
      const raw = await fs.readFile(this.historyFile, 'utf8');
      this.history = raw.split('\n').filter(Boolean).slice(-1000);
    } catch {
      this.history = [];
    }
  }

  private async saveHistory(): Promise<void> {
    try {
      await fs.mkdir(path.dirname(this.historyFile), { recursive: true });
      // A key pasted at the prompt must not reach disk (or CloudSync's
      // `history` push): keep only lines the secret scrubber leaves unchanged,
      // the same policy as the TUI's InputHistoryStore.
      const persisted = this.history
        .slice(-1000)
        .filter((line) => historyScrubber.scrub(line) === line);
      await fs.writeFile(this.historyFile, persisted.join('\n'), { mode: 0o600 });
      // F93 (WS-045): scrubbed prompt history is still user content; the write
      // had NO mode and 0o600 is a Windows no-op. Harden once per reader
      // (best-effort — the surrounding catch keeps history non-fatal).
      if (!this.historyHardened) {
        this.historyHardened = true;
        await restrictFilePermissions(this.historyFile, { label: 'input-history' });
      }
    } catch {
      // ignore
    }
  }

  private shouldPersistHistory(line: string): boolean {
    return !/^\s*\/(?:telegram-setup|tg-setup)\s+\d+:[A-Za-z0-9_-]+(?:\s|$)/i.test(line);
  }

  private ensure(): readline.Interface {
    if (!this.rl) {
      this.rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
        history: this.history,
        terminal: process.stdin.isTTY,
      });
    }
    return this.rl;
  }

  async readLine(
    prompt?: string,
    timeoutOpts?: { timeoutMs: number; defaultAnswer: string } | undefined,
  ): Promise<string> {
    if (this.history.length === 0) await this.loadHistory();
    while (this.pending) {
      // Wait for the current read to settle before accepting another.
      await new Promise<void>((resolve) => setTimeout(resolve, 50));
    }
    this.pending = true;
    try {
      // Tear down any stale interface *and await its full close event*
      // before creating a replacement.  On Windows, readline listeners
      // linger past .close() — if the new interface attaches while the
      // old one is still draining, both fire for every keystroke and the
      // user sees every typed character doubled (5→55, 2→22).
      if (this.rl) {
        const old = this.rl;
        this.rl = undefined;
        await new Promise<void>((resolve) => {
          // If the interface is already closed/closing the 'close' event
          // may fire synchronously or on the next tick — the promise
          // handles both.
          if ((old as never as { closed?: boolean | undefined }).closed) {
            resolve();
          } else {
            old.once('close', resolve);
            old.close();
          }
        });
      }
      const fresh = this.ensure();
      // While this prompt is on screen, bracket every out-of-band write
      // (logger WARN/INFO, async Telegram activity) so it can't strand the
      // half-typed draft in scrollback. Cleared the moment the read settles.
      this.installPromptGuard(fresh);
      // AWAITED, not returned. `finally { this.pending = false }` around a
      // bare `return <promise>` runs when the promise is RETURNED, not when it
      // settles — so the re-entrancy guard cleared itself immediately and a
      // concurrent caller (a permission confirmation firing from an async tool
      // path while the REPL is blocked here) skipped the wait loop, tore down
      // this interface, and its `once('close', …)` resolved THIS read with '',
      // dropping the user's half-typed line.
      const line = await new Promise<string>((resolve) => {
        let settled = false;
        let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

        const settle = (line: string): void => {
          if (settled) return;
          settled = true;
          if (timeoutHandle) clearTimeout(timeoutHandle);
          setOutputLineGuard(null);
          resolve(line);
        };

        // When a timeout is configured, auto-feed the default answer
        // after `timeoutMs` milliseconds.  `fresh.write()` programmatically
        // feeds the readline parser as if the user typed it — the question
        // callback fires naturally and the default text appears on screen
        // so the user sees what happened.
        if (timeoutOpts) {
          timeoutHandle = setTimeout(() => {
            if (!settled) {
              fresh.write(`${timeoutOpts.defaultAnswer}\n`);
            }
          }, timeoutOpts.timeoutMs);
        }

        this.lastReadAnswered = false;
        fresh.question(prompt ?? '> ', (line) => {
          this.lastReadAnswered = true;
          const persistHistory = !this.suppressNextHistory && this.shouldPersistHistory(line);
          this.suppressNextHistory = false;
          if (line.trim() && persistHistory) {
            this.history.push(line);
            // Fire-and-forget: saveHistory logs its own errors; we intentionally
            // don't await or .catch() here — failing to write history must not
            // block the user input path. Using the two-arg .then() form (not
            // .catch()) so TypeScript flags if the Promise type ever changes.
            this.saveHistory().then(undefined, () => {
              /* intentionally empty */
            });
          }
          settle(line);
        });
        // Ctrl+C closes the readline interface — resolve with empty
        // string so callers treat it as cancel instead of crashing with
        // an unhandled EOF error.
        fresh.once('close', () => settle(''));
        // Handle any unexpected throw inside the executor by settling to
        // empty string so callers treat it as cancel rather than crashing.
        fresh.on?.('error', (_e: unknown) => settle(''));
      }).then((result) => {
        // Close the interface so the next readLine call tears it down
        // first (see the guard above).  On Windows / Node ≥ 24 the
        // interface can enter an internally-closed state after
        // question() resolves; reusing it throws ERR_USE_AFTER_CLOSE.
        // Drop our reference before closing as well. Keeping a closed
        // interface reachable made the next terminal owner inherit stale
        // readline state during the boot-prompt -> Ink handoff.
        if (this.rl === fresh) this.rl = undefined;
        fresh.close();
        return result;
      });
      return line;
    } finally {
      this.pending = false;
    }
  }

  /**
   * Install the out-of-band write guard for the active prompt. When a log
   * line or other async output lands while the user is mid-type, the guard
   * clears the draft row, lets the message print, then repaints the prompt
   * and the in-progress draft (cursor preserved) via readline's own
   * refresh. Without it, each async write leaves the half-typed line
   * stranded as a fresh scrollback row.
   *
   * No-op on non-TTY output (piped/redirected) — there's no draft to
   * protect and the ANSI clear/repaint would be noise in a file.
   */
  private installPromptGuard(rl: readline.Interface): void {
    const out = process.stdout;
    if (!out.isTTY) {
      setOutputLineGuard(null);
      return;
    }
    setOutputLineGuard({
      suspend(): void {
        // Carriage-return to column 0 and erase the whole row so the
        // out-of-band line prints onto clean terminal space.
        readline.cursorTo(out, 0);
        readline.clearLine(out, 0);
      },
      resume(): void {
        // `prompt(true)` re-emits the prompt + current line buffer and
        // restores the cursor column, so editing-in-place survives the
        // interruption. Guarded: the interface may have closed between the
        // write being issued and this callback firing.
        try {
          rl.prompt(true);
        } catch {
          // readline closed mid-write — nothing left to repaint.
        }
      },
    });
  }

  async readKey(
    prompt: string,
    options: PromptOption[],
    opts: ReadKeyOptions = {},
  ): Promise<string> {
    // This flow drives stdin directly; no readline prompt to protect.
    setOutputLineGuard(null);
    const signal = opts.signal;
    // Already answered elsewhere before this even printed: say nothing and
    // take no terminal state, rather than flashing a prompt that is dead.
    if (signal?.aborted) return '';
    writeOut(prompt);
    return new Promise<string>((resolve) => {
      const stdin = process.stdin;
      const wasRaw = stdin.isRaw;
      const wasPaused = stdin.isPaused();
      setRawMode(stdin, true);
      stdin.resume();
      const onData = (buf: Buffer) => {
        const key = buf.toString();
        // Ctrl+C — treat as cancel (resolve with empty string).
        if (key === '\x03') {
          cleanup();
          writeOut('\n');
          resolve('');
          return;
        }
        const opt = options.find(
          (o) => o.key.toLowerCase() === key.toLowerCase() || o.value === key,
        );
        if (opt) {
          cleanup();
          writeOut(`${opt.key}\n`);
          resolve(opt.value);
        }
      };
      const onClose = () => {
        cleanup();
        resolve('');
      };
      // The prompt was answered somewhere else (the HQ dashboard). Restoring
      // terminal state is the whole point: without this, stdin stays in raw
      // mode with `onData` attached, and the user's next keystroke is eaten by
      // a question nobody is asking any more.
      const onAbort = () => {
        cleanup();
        writeOut('\n');
        resolve('');
      };
      const cleanup = () => {
        stdin.off('data', onData);
        stdin.off('close', onClose);
        signal?.removeEventListener('abort', onAbort);
        setRawMode(stdin, wasRaw);
        if (wasPaused) stdin.pause();
      };
      stdin.on('data', onData);
      stdin.on('close', onClose);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  /**
   * Like {@link readLine}, but Ctrl-C / Ctrl-D resolve `null`. readLine turns
   * both into `''`, which a prompt with a default reads as Enter: a menu's
   * "Start? [Y/n]" started the run the user was trying to cancel.
   */
  async readLineCancelable(prompt: string): Promise<string | null> {
    const line = await this.readLine(prompt);
    return this.lastReadAnswered ? line : null;
  }

  /**
   * Read a line of input while masking each character with a bullet so the
   * user gets visual confirmation that bytes are arriving (especially on
   * paste, which previously felt like nothing happened). Pasted chunks
   * are echoed as a run of bullets, Backspace/DEL erases one bullet, and
   * Ctrl+U / Ctrl+T are honored. Non-TTY input is read normally — there's
   * nothing to hide when piped, and echoing bullets to a file is noise.
   *
   * Returns the raw entered string (no trim — caller decides).
   */
  async readSecret(prompt: string): Promise<string> {
    const stdin = process.stdin;
    if (!stdin.isTTY) {
      this.suppressNextHistory = true;
      return this.readLine(prompt);
    }
    // Tear down the active readline so we can take over stdin.
    setOutputLineGuard(null);
    this.rl?.close();
    this.rl = undefined;
    writeOut(prompt);
    return new Promise<string>((resolve) => {
      let buf = '';
      const wasRaw = stdin.isRaw;
      const cleanup = () => {
        stdin.off('data', onData);
        stdin.off('end', onClose);
        stdin.off('close', onClose);
        setRawMode(stdin, wasRaw);
        stdin.pause();
      };

      const onClose = () => {
        cleanup();
        resolve('');
      };

      // setRawMode/resume must be inside try-catch so cleanup always
      // runs on setup failure — otherwise stdin stays in raw mode and
      // the terminal becomes unusable.
      try {
        setRawMode(stdin, true);
        stdin.resume();
        stdin.setEncoding('utf8');
      } catch (setupErr) {
        // Restore state before propagating
        setRawMode(stdin, wasRaw);
        stdin.pause();
        throw setupErr;
      }

      const eraseChar = () => {
        // Move cursor back, overwrite with space, move back again.
        writeOut('\b \b');
      };
      // Masking writes one bullet per code point, not per UTF-16 unit.
      const erase = (removed: string) => {
        for (const _ch of removed) eraseChar();
      };

      // Escape-sequence state: dropping only the ESC byte let the rest of
      // every sequence in (arrow `\x1b[D` -> "[D", Delete "[3~", Home "OH",
      // bracketed-paste markers "[200~"/"[201~") and corrupted the secret.
      // 1 = after ESC, 2 = inside CSI (ends on a final byte @..~), 3 = SS3.
      let escState: 0 | 1 | 2 | 3 = 0;
      const onData = (chunk: string) => {
        // Process the whole chunk at once — paste arrives as one event.
        // We walk char-by-char so embedded control bytes (e.g. a stray
        // CR inside a paste) terminate input cleanly.
        for (const ch of chunk) {
          if (escState === 1) {
            escState = ch === '[' ? 2 : ch === 'O' ? 3 : 0; // ESC+key (Alt) is dropped
            continue;
          }
          if (escState === 2) {
            if (ch >= '@' && ch <= '~') escState = 0;
            continue;
          }
          if (escState === 3) {
            escState = 0;
            continue;
          }
          if (ch === '\x1b') {
            escState = 1;
            continue;
          }
          if (ch === '\r' || ch === '\n') {
            cleanup();
            writeOut(`  ${dim(`[${Array.from(buf).length} chars]`)}\n`);
            resolve(buf);
            return;
          }
          if (ch === '') {
            // Ctrl+C — resolve with empty string like readLine/readKey
            // instead of process.exit(130), so the event bus cleanup,
            // session save, and log flush handlers have a chance to run.
            cleanup();
            writeOut('\n');
            resolve('');
            return;
          }
          if (ch === '') {
            // Ctrl+U — clear line
            erase(buf);
            buf = '';
            continue;
          }
          if (ch === '') {
            // Ctrl+W — erase last whitespace-delimited token
            const m = buf.match(/(\S+\s*)$/);
            const drop = m ? m[0].length : buf.length;
            erase(buf.slice(buf.length - drop));
            buf = buf.slice(0, buf.length - drop);
            continue;
          }
          if (ch === '' || ch === '\b') {
            if (buf.length > 0) {
              const next = dropLastGrapheme(buf);
              erase(buf.slice(next.length));
              buf = next;
            }
            continue;
          }
          // Skip other control bytes silently (escape sequences, etc.).
          if (ch < ' ') continue;
          buf += ch;
          writeOut('•');
        }
        // A chunk ending in a bare ESC is the Escape key itself — sequences
        // arrive whole — so the next keystroke is not swallowed as Alt+key.
        if (escState === 1) escState = 0;
      };
      stdin.once('end', onClose);
      stdin.once('close', onClose);
      stdin.on('data', onData);
    });
  }

  async close(): Promise<void> {
    setOutputLineGuard(null);
    await this.saveHistory();
    this.rl?.close();
    this.rl = undefined;
  }
}

// Local ANSI dim — kept inline so this module has no @wrongstack/core
// dependency for its single visual flourish.
function dim(s: string): string {
  if (!process.stdout.isTTY) return s;
  return `[2m${s}[22m`;
}
