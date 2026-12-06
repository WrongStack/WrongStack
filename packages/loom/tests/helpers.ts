import { mkdtempSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { LoomEngine } from '../src/engine/runner.js';
import type { LoomEvent } from '../src/journal/events.js';
import { RunStore } from '../src/journal/run-store.js';
import { LoomLibrary } from '../src/library/library.js';
import type {
  AgentRequest,
  AgentResult,
  AgentRunner,
  LoomPorts,
  ShellRequest,
  ShellResult,
} from '../src/ports.js';

export interface Sandbox {
  root: string;
  projectRoot: string;
  library: LoomLibrary;
  runs: RunStore;
  stateRoot: string;
  cleanup(): void;
}

export function sandbox(): Sandbox {
  const root = mkdtempSync(path.join(os.tmpdir(), 'loom-test-'));
  const projectRoot = path.join(root, 'project');
  const library = new LoomLibrary({
    userRoot: path.join(root, 'home', 'loom'),
    projectRoot: path.join(projectRoot, '.wrongstack', 'loom'),
    revisionsRoot: {
      user: path.join(root, 'home', 'loom-revisions'),
      project: path.join(root, 'state', 'revisions'),
    },
  });
  const stateRoot = path.join(root, 'state');
  return {
    root,
    projectRoot,
    library,
    runs: new RunStore(path.join(stateRoot, 'runs')),
    stateRoot,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

export type AgentScript = (request: AgentRequest) => AgentResult | Promise<AgentResult>;

export class FakeAgent implements AgentRunner {
  readonly requests: AgentRequest[] = [];
  collected = new Map<string, AgentResult>();
  constructor(private readonly script: AgentScript) {}
  async run(request: AgentRequest): Promise<AgentResult> {
    this.requests.push(request);
    return this.script(request);
  }
  async collect(outputFile: string): Promise<AgentResult | null> {
    return this.collected.get(outputFile) ?? null;
  }
  async sessionIdFrom(): Promise<string | undefined> {
    return 'sess-from-file';
  }
  byNode(node: string): AgentRequest[] {
    return this.requests.filter((r) => r.node === node);
  }
}

export type ShellScript = (request: ShellRequest) => ShellResult | Promise<ShellResult>;

export function fakeShell(script: ShellScript) {
  const requests: ShellRequest[] = [];
  return {
    requests,
    runner: {
      run: async (request: ShellRequest) => {
        requests.push(request);
        return script(request);
      },
    },
  };
}

export function done(text: string, structuredOutput?: unknown, costUsd = 0.01): AgentResult {
  return {
    status: 'done',
    finalText: text,
    sessionId: 'sess-1',
    ...(structuredOutput !== undefined ? { structuredOutput } : {}),
    usage: { costUsd, iterations: 1 },
  };
}

export function exit(code: number, log = ''): ShellResult {
  return { exitCode: code, timedOut: false, cancelled: false, log };
}

export function engineFor(
  box: Sandbox,
  agent: AgentRunner,
  shell: LoomPorts['shell'],
  extra: Partial<LoomPorts> = {},
  events: LoomEvent[] = [],
): LoomEngine {
  return new LoomEngine({
    library: box.library,
    runs: box.runs,
    projectRoot: box.projectRoot,
    stateRoot: box.stateRoot,
    ownerId: 'test',
    pollMs: 10,
    ports: {
      agent,
      shell,
      process: { isAlive: () => false, kill: async () => undefined },
      treeFingerprint: async () => '',
      ...extra,
    },
    onEvent: (_runId, event) => events.push(event),
  });
}
