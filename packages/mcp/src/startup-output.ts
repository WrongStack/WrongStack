import type { ChildProcess } from 'node:child_process';
import { scrubErrorText } from '@wrongstack/core/security';
import { toErrorMessage } from '@wrongstack/core/utils';

const MAX_TAIL = 4_000;
const MAX_SHOWN = 500;
/** An exited child reports 'close' once its pipes are read, moments later. */
const CLOSE_WAIT_MS = 500;

/**
 * What a stdio server wrote to stderr while it started. A server that ends at
 * once (a missing package, a bad argument, an unset variable) says why only
 * there; the request that was waiting for it knows no more than a closed pipe.
 */
export class StartupOutput {
  private child: ChildProcess | undefined;
  private tail = '';
  private closed: { code: number | null; signal: NodeJS.Signals | null } | undefined;
  private listening = true;

  watch(child: ChildProcess): void {
    this.child = child;
    // The pipe is read for the whole life of the child, or a chatty server
    // would block on it; only the start is kept.
    child.stderr?.on('data', (chunk: Buffer) => {
      if (this.listening) this.tail = (this.tail + chunk.toString('utf8')).slice(-MAX_TAIL);
    });
    child.once('close', (code, signal) => {
      this.closed = { code, signal };
    });
  }

  stop(): void {
    this.listening = false;
    this.tail = '';
  }

  /** The startup error with the reason the server gave, or `err` as it is. */
  async explain(name: string, err: unknown): Promise<unknown> {
    const child = this.child;
    if (!child || child.pid === undefined) return err;
    const timedOut = /timed out after \d+ms/.test(toErrorMessage(err));
    if (!timedOut && !this.closed && this.hasEnded(child)) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, CLOSE_WAIT_MS);
        child.once('close', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    const said = this.lastLines();
    if (this.closed) {
      const how = this.closed.signal ? `signal=${this.closed.signal}` : `code=${this.closed.code}`;
      const message = toErrorMessage(err);
      // A closed pipe says nothing; any other message tells how far it came.
      const what = /stdin not writable|stdin error|child exited/.test(message)
        ? `MCP "${name}" exited during startup`
        : message;
      return new Error(`${what} (${how})${said ? `: ${said}` : ''}`, { cause: err });
    }
    return timedOut && said
      ? new Error(`${toErrorMessage(err)}. Its last output: ${said}`, { cause: err })
      : err;
  }

  private hasEnded(child: ChildProcess): boolean {
    return child.exitCode != null || child.signalCode != null || child.stdin?.writable === false;
  }

  private lastLines(): string {
    const lines = this.tail.split(/\r?\n/).map((line) => line.trim());
    const text = scrubErrorText(lines.filter(Boolean).slice(-6).join(' | '));
    return text.length > MAX_SHOWN ? `…${text.slice(-MAX_SHOWN)}` : text;
  }
}
