import { expect } from 'vitest';
import type { LoomPorts, ShellRequest } from '../src/ports.js';
import {
  type AgentScript,
  engineFor,
  FakeAgent,
  fakeShell,
  type Sandbox,
  type ShellScript,
  sandbox,
} from './helpers.js';

/**
 * Runs bundled templates end to end on fake ports: the agent, the shell, HTTP,
 * Kanban and notifications are scripted, so a test proves the wiring (routes,
 * loops, child runs, approvals, rendered prompts and commands), not the
 * quality of a model's work.
 */
export interface Harness {
  box: Sandbox;
  agent: FakeAgent;
  shell: { requests: ShellRequest[] };
  engine: ReturnType<typeof engineFor>;
  notes: string[];
  commands(): string[];
  /** Every agent request's prompt and system text is fully rendered. */
  expectRendered(): void;
  /** Agent requests for one node, in order. */
  prompts(node: string): string[];
}

export const signal = (): AbortSignal => new AbortController().signal;

const skills: NonNullable<LoomPorts['skills']> = {
  load: async (names) => names.map((name) => ({ name, body: `Skill body of ${name}.` })),
};

const made: Sandbox[] = [];

/** Remove every sandbox made so far; call from afterEach. */
export function cleanupHarnesses(): void {
  for (const box of made.splice(0)) box.cleanup();
}

export function harness(
  agentScript: AgentScript,
  shellScript: ShellScript,
  extra: Partial<LoomPorts> = {},
): Harness {
  const box = sandbox();
  made.push(box);
  const agent = new FakeAgent(agentScript);
  const shell = fakeShell(shellScript);
  const notes: string[] = [];
  const engine = engineFor(box, agent, shell.runner, {
    skills,
    notifier: { notify: async (_channel, text) => void notes.push(text) },
    ...extra,
  });
  return {
    box,
    agent,
    shell,
    engine,
    notes,
    commands: () => shell.requests.map((r) => r.command),
    expectRendered() {
      for (const request of agent.requests) {
        expect(request.prompt, `${request.node} prompt`).not.toContain('{{');
        expect(request.systemAppend, `${request.node} system`).not.toContain('{{');
        expect(request.prompt.trim().length).toBeGreaterThan(0);
      }
    },
    prompts: (node) => agent.byNode(node).map((r) => r.prompt),
  };
}

/** Counts calls per command, so a script can fail the first N runs. */
export function counter(): (command: string) => number {
  const seen = new Map<string, number>();
  return (command) => {
    const n = (seen.get(command) ?? 0) + 1;
    seen.set(command, n);
    return n;
  };
}
