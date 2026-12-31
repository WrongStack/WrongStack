import { spawn } from 'node:child_process';
import { closeSync, promises as fsp, openSync } from 'node:fs';
import * as path from 'node:path';
import type { AgentRequest, AgentResult, AgentRunner } from '../ports.js';
import { killTree, reportSpawn } from '../shell/process-control.js';
import { buildAgentArgs, resolveWstackCommand, type WstackCommand } from './argv.js';
import { parseLines, resultFrom, sessionIdOf } from './stream-json.js';

const isWin = process.platform === 'win32';
const POLL_MS = 500;

async function readText(file: string): Promise<string> {
  return fsp.readFile(file, 'utf8').catch(() => '');
}

/**
 * Runs each agent node as a headless `wstack` child. stdin is the prompt file,
 * stdout (stream-json) goes to a file in the run directory, so a child that
 * outlives a crashed engine can still be collected on resume.
 */
export class ChildAgentRunner implements AgentRunner {
  constructor(
    private readonly wstack: WstackCommand = resolveWstackCommand(),
    private readonly env: NodeJS.ProcessEnv = process.env,
  ) {}

  async run(request: AgentRequest): Promise<AgentResult> {
    const { files } = request;
    await fsp.mkdir(path.dirname(files.output), { recursive: true });
    const hasSystem = request.systemAppend.trim().length > 0;
    if (hasSystem) await fsp.writeFile(files.system, request.systemAppend, 'utf8');
    if (request.outputSchema)
      await fsp.writeFile(files.schema, JSON.stringify(request.outputSchema, null, 2), 'utf8');
    const promptFile = `${files.output}.prompt.md`;
    await fsp.writeFile(promptFile, request.prompt, 'utf8');

    const args = [
      ...this.wstack.prefix,
      ...buildAgentArgs(request, hasSystem, request.outputSchema !== undefined),
    ];
    // The abort listener is attached only after spawn: an abort that landed while
    // the files above were written would be missed and the agent would run to the end.
    if (request.signal.aborted) return { status: 'cancelled', finalText: '', error: 'Cancelled' };
    const stdin = openSync(promptFile, 'r');
    const stdout = openSync(files.output, 'w');
    const stderr = openSync(`${files.output}.stderr`, 'w');
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(this.wstack.command, args, {
        cwd: request.cwd,
        env: {
          ...this.env,
          WRONGSTACK_LOOM_NODE: `${request.runId}/${request.node}.${request.attempt}`,
        },
        stdio: [stdin, stdout, stderr],
        windowsHide: true,
        detached: !isWin,
      });
    } catch (err) {
      return {
        status: 'error',
        finalText: '',
        error: `Could not start ${this.wstack.command}: ${String(err)}`,
      };
    } finally {
      closeSync(stdin);
      closeSync(stdout);
      closeSync(stderr);
    }

    let timedOut = false;
    let cancelled = false;
    const kill = (): void => {
      if (child.pid) void killTree(child.pid);
    };
    const timer =
      request.timeoutMs !== undefined && Number.isFinite(request.timeoutMs) && request.timeoutMs > 0
        ? setTimeout(
            () => {
              timedOut = true;
              kill();
            },
            Math.min(2_147_483_647, Math.floor(request.timeoutMs)),
          )
        : null;
    const onAbort = (): void => {
      cancelled = true;
      kill();
    };
    const exitPromise = new Promise<{ code: number | null; spawnError?: string }>((resolve) => {
      child.once('error', (err) => resolve({ code: null, spawnError: err.message }));
      child.once('close', (code) => resolve({ code }));
    });
    request.signal.addEventListener('abort', onAbort, { once: true });
    let poller: ReturnType<typeof setInterval> | undefined;
    let exit: { code: number | null; spawnError?: string };
    // Follow the output file: announce the session id once, forward events.
    let seen = 0;
    let sessionAnnounced = false;
    const follow = async (): Promise<void> => {
      const lines = parseLines(await readText(files.output));
      if (!sessionAnnounced) {
        const id = sessionIdOf(lines);
        if (id) {
          sessionAnnounced = true;
          await request.onSession?.(id);
        }
      }
      for (const line of lines.slice(seen)) request.onEvent?.(line);
      // A pass suspended in onSession may resume after a later pass forwarded
      // more lines; its shorter read must not move the cursor back.
      seen = Math.max(seen, lines.length);
    };
    try {
      if (child.pid) await reportSpawn(child.pid, request.onSpawn, exitPromise);
      poller = setInterval(() => void follow(), POLL_MS);
      exit = await exitPromise;
    } finally {
      if (poller) clearInterval(poller);
      if (timer) clearTimeout(timer);
      request.signal.removeEventListener('abort', onAbort);
    }
    await follow();

    const lines = parseLines(await readText(files.output));
    const result = resultFrom(lines);
    const sessionId = sessionIdOf(lines);
    if (cancelled)
      return {
        status: 'cancelled',
        finalText: '',
        error: 'Cancelled',
        ...(sessionId ? { sessionId } : {}),
      };
    if (timedOut) {
      return {
        status: 'timeout',
        finalText: '',
        error: `Timed out after ${request.timeoutMs} ms`,
        ...(sessionId ? { sessionId } : {}),
      };
    }
    if (result) return result;
    const stderrTail = (await readText(`${files.output}.stderr`))
      .trim()
      .split('\n')
      .slice(-15)
      .join('\n');
    return {
      status: 'error',
      finalText: '',
      ...(sessionId ? { sessionId } : {}),
      error: exit.spawnError
        ? `Could not start ${this.wstack.command}: ${exit.spawnError}`
        : `wstack exited with code ${exit.code} without a result${stderrTail ? `:\n${stderrTail}` : ''}`,
    };
  }

  async collect(outputFile: string): Promise<AgentResult | null> {
    return resultFrom(parseLines(await readText(outputFile)));
  }

  async sessionIdFrom(outputFile: string): Promise<string | undefined> {
    return sessionIdOf(parseLines(await readText(outputFile)));
  }
}
