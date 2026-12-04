/**
 * A made-up project office for previews: three live sessions, a handful of agents doing
 * plausible work, and a trickle of mailbox traffic. Pure and clock-driven (`now` picks the
 * current tool, status and newest mail), so the same instant always yields the same office.
 * The campus offers it only behind an explicit "sample agents" toggle, badged as such.
 */

import type {
  LiveAgent,
  LiveSession,
  MailboxAgent,
  MailboxMessage,
  SubagentView,
  VizEvent,
} from '../types';

export interface SampleOffice {
  sessions: LiveSession[];
  fleet: ReadonlyMap<string, SubagentView>;
  mailboxMessages: MailboxMessage[];
  mailboxAgents: MailboxAgent[];
  events: VizEvent[];
}

const TOOLS = [
  'read_file',
  'grep',
  'edit_file',
  'bash',
  'web_search',
  'write_file',
  'codebase_search',
  'memory_search',
  'kanban_read',
  'github_list_issues',
];

interface SampleAgentSpec {
  id: string;
  name: string;
  model: string;
  /** Seconds per cycle, long enough for a walk and a break before returning to work. */
  period: number;
  offset: number;
  canFail?: boolean;
  task: string;
}

interface SampleSessionSpec {
  sessionId: string;
  clientType: 'tui' | 'webui' | 'repl';
  pid: number;
  branch: string;
  dir: string;
  agents: SampleAgentSpec[];
}

const SESSIONS: SampleSessionSpec[] = [
  {
    sessionId: 'sample-tui-7f3a',
    clientType: 'tui',
    pid: 41_220,
    branch: 'main',
    dir: 'D:/work/acme-shop',
    agents: [
      {
        id: 'leader',
        name: 'Leader',
        model: 'claude-opus-5-5',
        period: 152,
        offset: 48,
        task: 'Ship checkout v2',
      },
      {
        id: 'sample-ada',
        name: 'Ada',
        model: 'claude-sonnet-5-5',
        period: 180,
        offset: 106,
        task: 'Refactor cart reducer',
      },
      {
        id: 'sample-turing',
        name: 'Turing',
        model: 'gpt-5.4',
        period: 166,
        offset: 36,
        canFail: true,
        task: 'Fix flaky payment test',
      },
      {
        id: 'sample-lovelace',
        name: 'Lovelace',
        model: 'claude-haiku-5-5',
        period: 138,
        offset: 71,
        task: 'Write migration notes',
      },
    ],
  },
  {
    sessionId: 'sample-webui-c19e',
    clientType: 'webui',
    pid: 38_904,
    branch: 'feat/campus',
    dir: 'D:/work/acme-shop',
    agents: [
      {
        id: 'leader',
        name: 'Leader',
        model: 'claude-sonnet-5-5',
        period: 162,
        offset: 51,
        task: 'Build 3D campus view',
      },
      {
        id: 'sample-hopper',
        name: 'Hopper',
        model: 'claude-sonnet-5-5',
        period: 136,
        offset: 60,
        task: 'Model the kitchen',
      },
      {
        id: 'sample-knuth',
        name: 'Knuth',
        model: 'gemini-3-pro',
        period: 158,
        offset: 115,
        canFail: true,
        task: 'Profile frame budget',
      },
    ],
  },
  {
    sessionId: 'sample-repl-02bd',
    clientType: 'repl',
    pid: 40_118,
    branch: 'chore/deps',
    dir: 'D:/work/acme-api',
    agents: [
      {
        id: 'leader',
        name: 'Leader',
        model: 'gpt-5.4-mini',
        period: 172,
        offset: 68,
        task: 'Bump dependencies',
      },
      {
        id: 'sample-dijkstra',
        name: 'Dijkstra',
        model: 'gpt-5.4-mini',
        period: 146,
        offset: 28,
        task: 'Audit lockfile drift',
      },
    ],
  },
];

type SampleStatus = 'running' | 'idle' | 'failed' | 'completed';

function phase(spec: SampleAgentSpec, seconds: number): { status: SampleStatus; tick: number } {
  const t = seconds + spec.offset;
  const cycle = Math.floor(t / spec.period) % 40;
  const within = (t % spec.period) / spec.period;
  if (spec.canFail && cycle % 4 === 3)
    return { status: within < 0.5 ? 'failed' : 'running', tick: cycle };
  // Leaders anchor their session: idle between turns, never reaped.
  return {
    status: within < 0.62 ? 'running' : spec.id === 'leader' ? 'idle' : 'completed',
    tick: cycle,
  };
}

const MAIL_SUBJECTS = [
  ['Ada', 'Leader', 'Cart reducer split into three slices'],
  ['Leader', 'Turing', 'Please rerun payment suite with seed 42'],
  ['Hopper', 'Knuth', 'Kitchen mesh ready — check draw calls'],
  ['Knuth', 'Leader', 'Frame budget: 6.1 ms on the campus'],
  ['Dijkstra', 'Leader', 'Lockfile drift: 3 packages moved'],
  ['Lovelace', 'Ada', 'Migration notes need your cart section'],
  ['Turing', 'Leader', 'Flake traced to a shared clock'],
] as const;

/** The sample office at `now` (ms). */
export function sampleOffice(now: number, playbackStart = 0): SampleOffice {
  const seconds = Math.floor(Math.max(0, now - playbackStart) / 1000);
  const fleet = new Map<string, SubagentView>();
  const startedAt = new Date(now - 47 * 60_000).toISOString();

  const sessions: LiveSession[] = SESSIONS.map((session) => {
    const agents: LiveAgent[] = session.agents.map((spec, index) => {
      const phaseState = phase(spec, seconds);
      const beat = seconds % 30;
      const checkoutIncident =
        spec.id === 'sample-turing' && phaseState.status === 'running' && beat >= 10 && beat < 14;
      const status = checkoutIncident ? 'failed' : phaseState.status;
      const { tick } = phaseState;
      const tool = TOOLS[(tick + index + Math.floor(seconds / 6)) % TOOLS.length];
      const toolCalls = 12 + tick * 7 + index * 3;
      const completedAt =
        playbackStart +
        Math.floor((now - playbackStart - index * 700) / 8_000) * 8_000 +
        index * 700;
      const receiptTool =
        TOOLS[(Math.floor(completedAt / 6_000) + index) % TOOLS.length] ?? 'read_file';
      const input = receiptTool.endsWith('_file')
        ? { path: `src/${session.clientType}/workspace.ts`, line: 12 + index }
        : undefined;
      const provider = spec.model.startsWith('claude')
        ? 'anthropic'
        : spec.model.startsWith('gemini')
          ? 'google'
          : 'openai';
      const agent: LiveAgent = {
        id: spec.id,
        name: spec.name,
        status,
        currentTool: status === 'running' ? tool : undefined,
        currentTask: spec.task,
        iterations: 3 + tick,
        toolCalls,
        costUsd: Number((0.04 * toolCalls).toFixed(2)),
        tokensIn: toolCalls * 2_400,
        tokensOut: toolCalls * 310,
        ctxPct: Math.min(96, 18 + ((tick * 13 + index * 9) % 70)),
        model: spec.model,
        provider,
        recentTools:
          status === 'running' && spec.id === 'sample-dijkstra'
            ? [
                {
                  id: `sample-tool-${completedAt}`,
                  name: receiptTool,
                  input,
                  startedAt: completedAt - 180,
                  completedAt,
                  durationMs: 180,
                  ok: true,
                },
              ]
            : [],
        lastActivityAt: new Date(now - (status === 'running' ? 2_000 : 40_000)).toISOString(),
      };
      if (spec.id !== 'leader') {
        const fleetId = `${session.sessionId}:${spec.id}`;
        fleet.set(fleetId, {
          id: fleetId,
          sessionId: session.sessionId,
          name: spec.name,
          status: status === 'idle' ? 'completed' : status,
          provider,
          model: spec.model,
          description: spec.task,
          iteration: agent.iterations ?? 0,
          toolCalls,
          costUsd: agent.costUsd ?? 0,
          currentTool: agent.currentTool,
          ctxPct: agent.ctxPct ?? 0,
          ctxTokens: 0,
          maxContext: 200_000,
          extensions: 0,
          startedAt: now - 30 * 60_000,
          toolLog: [],
          sparklineBins: [],
        });
        // The registry row and the fleet entry share an id in real feeds.
        agent.id = fleetId;
      }
      return agent;
    });
    return {
      sessionId: session.sessionId,
      pid: session.pid,
      clientType: session.clientType,
      projectName: 'acme-shop',
      projectSlug: 'acme-shop',
      gitBranch: session.branch,
      status: 'active',
      startedAt,
      lastHeartbeatAt: new Date(now - 1_000).toISOString(),
      workingDir: session.dir,
      agentCount: agents.length,
      agents,
    };
  });

  // One new message every 9 s; keep the latest six.
  const mailTick = Math.floor(seconds / 9);
  const mailboxMessages: MailboxMessage[] = [];
  for (let i = 0; i < 6; i++) {
    const n = mailTick - i;
    const [from, to, subject] =
      MAIL_SUBJECTS[((n % MAIL_SUBJECTS.length) + MAIL_SUBJECTS.length) % MAIL_SUBJECTS.length] ??
      MAIL_SUBJECTS[0];
    mailboxMessages.push({
      id: `sample-mail-${n}`,
      from,
      to,
      type: 'status',
      subject,
      body: subject,
      priority: 'normal',
      readBy: i > 1 ? { [to]: new Date(now).toISOString() } : {},
      readByCount: i > 1 ? 1 : 0,
      completed: false,
      timestamp: new Date(playbackStart + n * 9_000).toISOString(),
    });
  }

  const mailboxAgents: MailboxAgent[] = SESSIONS.flatMap((session) =>
    session.agents.map((spec) => ({
      agentId:
        spec.id === 'leader' ? `${session.sessionId}:leader` : `${session.sessionId}:${spec.id}`,
      name: spec.name,
      sessionId: session.sessionId,
      status: 'online',
      lastSeenAt: new Date(now).toISOString(),
      online: true,
    })),
  );

  const briefing: Array<{
    offset: number;
    kind: VizEvent['kind'];
    agentIndex: number;
    label: string;
    data?: Record<string, unknown>;
  }> = [
    { offset: 1_000, kind: 'provider:call', agentIndex: 1, label: 'Planning checkout migration' },
    { offset: 3_900, kind: 'provider:response', agentIndex: 1, label: '2,840 in / 320 out' },
    { offset: 6_200, kind: 'memory:event', agentIndex: 2, label: 'checkout invariants retrieved' },
    {
      offset: 9_400,
      kind: 'tool:executed',
      agentIndex: 2,
      label: 'edit',
      data: { ok: false, blockedByHook: true, input: { path: 'src/checkout/payment.ts' } },
    },
    {
      offset: 13_600,
      kind: 'tool:executed',
      agentIndex: 1,
      label: 'read',
      data: { ok: true, input: { path: 'src/checkout/fixtures.ts' } },
    },
    {
      offset: 15_200,
      kind: 'tool:executed',
      agentIndex: 2,
      label: 'edit',
      data: { ok: true, input: { path: 'src/checkout/fixtures.ts' } },
    },
    {
      offset: 17_200,
      kind: 'tool:executed',
      agentIndex: 3,
      label: 'kanban_task_update',
      data: { ok: true },
    },
    {
      offset: 22_100,
      kind: 'tool:executed',
      agentIndex: 2,
      label: 'github_pull_request_read',
      data: { ok: true },
    },
    { offset: 25_500, kind: 'provider:response', agentIndex: 3, label: '1,105 in / 154 out' },
  ];
  const cycleMs = 30_000;
  const cycleStart = playbackStart + Math.floor((now - playbackStart) / cycleMs) * cycleMs;
  const team = sessions[0];
  const events: VizEvent[] = team
    ? [cycleStart, cycleStart - cycleMs]
        .flatMap((start) =>
          briefing.flatMap((beat) => {
            const timestamp = start + beat.offset;
            const agentId = team.agents[beat.agentIndex]?.id;
            if (!agentId || timestamp > now || timestamp < playbackStart) return [];
            const id = `sample-beat:${timestamp}`;
            return [
              {
                id,
                kind: beat.kind,
                timestamp,
                source: beat.label,
                label: beat.label,
                data: { id, agentId, sessionId: team.sessionId, name: beat.label, ...beat.data },
              },
            ];
          }),
        )
        .sort((a, b) => b.timestamp - a.timestamp)
    : [];
  return { sessions, fleet, mailboxMessages, mailboxAgents, events };
}
