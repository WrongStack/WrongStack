import type { AgentPhase } from '@wrongstack/agent-catalog';
import {
  AGENTS_BY_PHASE,
  getAgentDefinition,
  listProjectAgentRoles,
  requiredProfileSkills,
  rosterPlacement,
  summarizeDispatchLog,
} from '@wrongstack/agent-catalog';
import type { SlashCommand } from '@wrongstack/contracts/types';
import { dispatchAgent, FLEET_ROSTER } from '@wrongstack/coordination';
import { sandboxTierForAgent } from '@wrongstack/core/sandbox';
import { color, toErrorMessage } from '@wrongstack/core/utils';
import { formatFleetBudgetLines } from '@wrongstack/fleet';
import type { SlashCommandContext } from './command-context.js';

const PHASE_ORDER: { phase: AgentPhase; label: string }[] = [
  { phase: 'discovery', label: '1 · Discovery' },
  { phase: 'planning', label: '2 · Planning' },
  { phase: 'build', label: '3 · Build' },
  { phase: 'verify', label: '4 · Verify' },
  { phase: 'review', label: '5 · Review' },
  { phase: 'domain', label: '6 · Domain' },
  { phase: 'knowledge', label: '7 · Knowledge' },
  { phase: 'delivery', label: '8 · Delivery & Ops' },
  { phase: 'meta', label: '9 · Meta' },
];

/**
 * /fleet — live fleet observability and control.
 *
 * Requires a FleetManager or Director instance to be wired into SlashCommandContext.
 * Works during /autonomy parallel mode (when the engine is running) and for
 * any standalone director session.
 *
 * Usage:
 *   /fleet              — status table: subagent id / name / role / status / current task
 *   /fleet status       — same as /fleet (verbose)
 *   /fleet spawn <role> [count]  — spawn N subagents of a given role (default 1)
 *   /fleet terminate <subagentId>  — stop a specific subagent
 *   /fleet kill         — stop all running subagents
 *   /fleet usage        — token and cost breakdown across the fleet
 *   /fleet journal      — show recent journal entries from goal.json
 */
export function buildFleetCommand(opts: SlashCommandContext): SlashCommand {
  return {
    name: 'fleet',
    category: 'Agent',
    description: 'Inspect and control the agent fleet (subagents, parallel slots).',
    help: [
      'Usage:',
      '  /fleet              Open the fleet monitor (TUI) or show fleet status',
      '  /fleet status       Show fleet status as text',
      '  /fleet list         List the agent roster grouped by phase',
      '  /fleet dispatch <task>  Route a task to the best agent and spawn it',
      '  /fleet routing      How past spawns chose their role (roster coverage)',
      '  /fleet spawn <role> [count]  Spawn N subagents of a role (default 1)',
      '  /fleet terminate <subagentId>  Stop a specific subagent by id',
      '  /fleet kill         Stop all running subagents',
      '  /fleet usage        Token and cost breakdown across the fleet',
      '  /fleet concurrency [n]  Show or set the concurrent-subagent ceiling',
      '  /fleet journal      Show recent journal entries from /goal journal',
      '  /fleet retry [taskId]  Re-run interrupted task(s) (director mode only)',
      '',
      'In the TUI, press Ctrl+F to open the graphical fleet monitor.',
      'Works during /autonomy parallel mode and standalone director sessions.',
    ].join('\n'),
    async run(args) {
      const parts = args.trim().split(/\s+/);
      const cmd = parts[0]?.toLowerCase() ?? '';
      const subargs = parts.slice(1);

      switch (cmd) {
        // ── /fleet (default / status / manifest) ────────────────────────────
        case '':
          // The TUI has a live fleet monitor (F2); `/fleet status` keeps the text.
          if (opts.onPanelOpen?.current?.('toggleMonitor')) return { message: '' };
          return await handleStatus(opts, cmd);
        case 'status':
        case 'info':
        case 'manifest':
          return await handleStatus(opts, cmd);

        // ── /fleet usage ────────────────────────────────────────────────────
        case 'usage':
        case 'cost':
        case 'tokens':
          return await handleUsage(opts);

        // ── /fleet retry ─────────────────────────────────────────────────────
        case 'retry':
          return await handleRetry(opts, subargs);

        // ── /fleet journal / log ─────────────────────────────────────────────
        case 'journal':
        case 'log':
          return await handleJournal(opts, subargs);

        // ── /fleet kill ──────────────────────────────────────────────────────
        case 'kill':
        case 'stop-all':
          return await handleKill(opts, subargs);

        // ── /fleet terminate <subagentId> ────────────────────────────────────
        case 'terminate':
        case 'stop':
          return await handleTerminate(opts, subargs);

        // ── /fleet spawn <role> [count] ──────────────────────────────────────
        case 'spawn':
        case 'add':
          return await handleSpawn(opts, subargs);

        // ── /fleet list ──────────────────────────────────────────────────────
        case 'list':
        case 'roster':
        case 'agents':
          return handleList();

        // ── /fleet dispatch <task> ───────────────────────────────────────────
        case 'dispatch':
        case 'route':
          return await handleDispatch(opts, subargs);

        // ── /fleet routing ───────────────────────────────────────────────────
        case 'routing':
        case 'coverage':
          return handleRouting(opts, subargs);

        // ── /fleet concurrency [n] ───────────────────────────────────────────
        case 'concurrency':
        case 'slots':
        case 'parallel':
          return await handleConcurrency(opts, subargs);

        // ── /fleet help ──────────────────────────────────────────────────────
        case 'help':
        case '?':
          return handleFleetHelp(opts);

        // ── Unknown command ──────────────────────────────────────────────────
        default: {
          const valid = [
            'status',
            'list',
            'dispatch',
            'routing',
            'usage',
            'spawn',
            'terminate',
            'kill',
            'retry',
            'concurrency',
            'journal',
          ];
          const msg = `Unknown subcommand "${cmd}". Valid subcommands: ${valid.join(', ')}. Run /fleet with no args to see status, or /fleet help for usage.`;
          opts.renderer.writeWarning(msg);
          return { message: msg };
        }
      }
    },
  };
}

// ── Fleet subcommand handlers ───────────────────────────────────────────────

async function handleStatus(opts: SlashCommandContext, cmd: string): Promise<{ message: string }> {
  if (opts.onFleetStatus) {
    const status = opts.onFleetStatus();
    if (!status) {
      const msg = `${color.amber('⚠ No fleet active.')} Try spawning a task first.`;
      opts.renderer.write(msg);
      return { message: msg };
    }
    const lines: string[] = [];
    lines.push(`${color.bold('Fleet Status')}`);
    lines.push(
      color.dim(
        `  coordinator: ${status.coordinatorId}  ·  pending: ${status.pendingTasks}  ·  done: ${status.completedTasks}`,
      ),
    );
    if (status.subagents.length === 0) {
      lines.push(color.dim('  No active subagents.'));
    } else {
      lines.push('');
      lines.push(
        `  ${color.bold('ID').padEnd(36)} ${color.bold('NAME').padEnd(16)} ${color.bold('STATUS').padEnd(10)} ${color.bold('TIER').padEnd(9)} ${color.bold('TASK')}`,
      );
      lines.push(color.dim('  ' + '─'.repeat(80)));
      for (const sa of status.subagents) {
        const id = sa.id?.padEnd(36) ?? ''.padEnd(36);
        const name = (sa.name ?? 'worker').padEnd(16);
        const statusColor =
          sa.status === 'running'
            ? color.green(sa.status.padEnd(10))
            : sa.status === 'idle'
              ? color.dim(sa.status.padEnd(10))
              : color.dim(sa.status.padEnd(10));
        const ext =
          sa.extensions && sa.extensions > 0 ? `${color.yellow(`⚡×${sa.extensions}`)} ` : '';
        const tier = color.dim(
          sandboxTierForAgent(sa.id).replace('workspace-write', 'rw').padEnd(9),
        );
        const task = sa.currentTask ?? color.dim('—');
        lines.push(`  ${id} ${name} ${statusColor} ${tier} ${ext}${task}`);
      }
    }
    const budget = opts.onFleetBudget?.();
    if (budget) {
      lines.push(
        '',
        ...formatFleetBudgetLines(budget, {
          bold: color.bold,
          dim: color.dim,
          amber: color.amber,
        }),
      );
    }
    const msg = lines.join('\n');
    opts.renderer.write(msg);
    return { message: msg };
  }
  if (opts.onFleet) {
    const msg = await opts.onFleet(
      (cmd || 'status') as
        | 'status'
        | 'usage'
        | 'kill'
        | 'manifest'
        | 'concurrency'
        | 'retry'
        | 'log',
      undefined,
    );
    return { message: msg };
  }
  const msg = `${color.amber('⚠ No fleet active.')} Try spawning a task first.`;
  opts.renderer.write(msg);
  return { message: msg };
}

async function handleUsage(opts: SlashCommandContext): Promise<{ message: string }> {
  if (opts.onFleetUsage) {
    const usage = opts.onFleetUsage();
    if (!usage) {
      const msg = `${color.amber('⚠ No fleet usage data.')} Start /autonomy parallel first.`;
      opts.renderer.write(msg);
      return { message: msg };
    }
    const totalCost = usage.total?.cost ?? 0;
    const totalIn = usage.total?.input ?? 0;
    const totalOut = usage.total?.output ?? 0;
    const lines: string[] = [];
    lines.push(`${color.bold('Fleet Usage')}`);
    lines.push(
      `  ${color.dim('Total:')} ${color.green(`${totalCost.toFixed(4)}`)} · ${color.cyan(totalIn.toLocaleString())} in · ${color.cyan(totalOut.toLocaleString())} out`,
    );
    const subagents = Object.values(usage.perSubagent);
    if (subagents.length > 0) {
      lines.push('');
      for (const sa of subagents) {
        const name = (sa.subagentId ?? '?').padEnd(20);
        const cost = `${(sa.cost ?? 0).toFixed(4)}`.padStart(10);
        const tokens = `${sa.input ?? 0} in / ${sa.output ?? 0} out`.padEnd(30);
        lines.push(`  ${color.dim(name)} ${color.cyan(cost)} ${color.dim(tokens)}`);
      }
    }
    // Retired subagents stay in `total` but lose their per-agent row, so
    // without this line the itemized rows visibly fail to add up to the total.
    const retired = usage.retired;
    if (retired && retired.subagents > 0) {
      if (subagents.length === 0) lines.push('');
      const retiredLabel = `retired (${retired.subagents})`.padEnd(20);
      const retiredCost = `${retired.cost.toFixed(4)}`.padStart(10);
      const retiredTokens = `${retired.input} in / ${retired.output} out`.padEnd(30);
      lines.push(
        `  ${color.dim(retiredLabel)} ${color.cyan(retiredCost)} ${color.dim(retiredTokens)}`,
      );
    }
    const msg = lines.join('\n');
    opts.renderer.write(msg);
    return { message: msg };
  }
  if (opts.onFleet) {
    const msg = await opts.onFleet('usage', undefined);
    return { message: msg };
  }
  const msg = `${color.amber('⚠ No fleet usage data.')} Start /autonomy parallel first.`;
  opts.renderer.write(msg);
  return { message: msg };
}

async function handleRetry(
  opts: SlashCommandContext,
  subargs: string[],
): Promise<{ message: string }> {
  if (opts.onFleetRetry) {
    const targetId = subargs[0];
    const msg = await opts.onFleetRetry(targetId);
    return { message: msg };
  }
  if (opts.onFleet) {
    const msg = await opts.onFleet('retry', subargs[0]);
    return { message: msg };
  }
  const msg = `Retry is only available when director mode is active.`;
  opts.renderer.writeWarning(msg);
  return { message: msg };
}

async function handleJournal(
  opts: SlashCommandContext,
  subargs: string[],
): Promise<{ message: string }> {
  if (opts.onFleetLog) {
    const subagentId = subargs[0];
    const mode = subargs[1] === 'raw' ? 'raw' : 'summary';
    const msg = await opts.onFleetLog(subagentId, mode);
    return { message: msg };
  }
  if (opts.onFleet) {
    const msg = await opts.onFleet('log', subargs[0]);
    return { message: msg };
  }
  const msg = `${color.dim('No journal entries yet.')}`;
  opts.renderer.write(msg);
  return { message: msg };
}

async function handleKill(
  opts: SlashCommandContext,
  subargs: string[],
): Promise<{ message: string }> {
  const targetId = subargs[0];
  if (targetId) {
    if (opts.onFleet) {
      const msg = await opts.onFleet('kill', targetId);
      return { message: msg };
    }
    const msg = `${color.amber('⚠ /fleet kill <id> is not wired in this session.')}`;
    opts.renderer.writeWarning(msg);
    return { message: msg };
  }
  if (opts.onFleetKill) {
    const killed = await opts.onFleetKill();
    const msg = `${color.red('✗ Killed')} ${killed} subagent(s).`;
    opts.renderer.write(msg);
    return { message: msg };
  }
  const msg = `${color.amber('⚠ /fleet kill is not wired in this session.')}`;
  opts.renderer.writeWarning(msg);
  return { message: msg };
}

async function handleTerminate(
  opts: SlashCommandContext,
  subargs: string[],
): Promise<{ message: string }> {
  const targetId = subargs[0];
  if (!targetId) {
    const msg = `${color.amber('⚠ /fleet terminate requires a subagentId.')} Use /fleet to see active ids.`;
    opts.renderer.writeWarning(msg);
    return { message: msg };
  }
  if (!opts.onFleetTerminate) {
    const msg = `${color.amber('⚠ /fleet terminate is not wired in this session.')}`;
    opts.renderer.writeWarning(msg);
    return { message: msg };
  }
  const ok = await opts.onFleetTerminate(targetId);
  if (ok) {
    const msg = `${color.green('✓ Terminated')} subagent ${color.bold(targetId)}.`;
    opts.renderer.write(msg);
    return { message: msg };
  }
  const msg = `${color.red('✗ Failed')} to terminate ${color.bold(targetId)}. Subagent may already be stopped.`;
  opts.renderer.writeWarning(msg);
  return { message: msg };
}

async function handleSpawn(
  opts: SlashCommandContext,
  subargs: string[],
): Promise<{ message: string }> {
  const role = subargs[0] ?? 'worker';
  const rawCount = subargs[1] ?? '1';
  if (!/^-?\d+$/.test(rawCount)) {
    const msg = `Invalid spawn count "${rawCount}". Use an integer between 1 and 16.`;
    opts.renderer.writeWarning(msg);
    return { message: msg };
  }
  const count = Math.min(16, Math.max(1, Number.parseInt(rawCount, 10) || 1));
  if (!opts.onFleetSpawn) {
    const msg = `${color.amber('⚠ /fleet spawn is not wired in this session.')}`;
    opts.renderer.writeWarning(msg);
    return { message: msg };
  }
  const spawned: string[] = [];
  for (let i = 0; i < count; i++) {
    try {
      const id = await opts.onFleetSpawn(role);
      spawned.push(id);
    } catch (err) {
      const warnMsg = `${color.red('✗ Spawn failed')} for slot ${i + 1}: ${toErrorMessage(err)}`;
      opts.renderer.writeWarning(warnMsg);
    }
  }
  if (spawned.length === count) {
    const msg = `${color.green('✓ Spawned')} ${count} subagent(s) of role ${color.bold(role)}.`;
    opts.renderer.write(msg);
    return { message: msg };
  }
  const msg = `${color.amber('⚠ Spawned')} ${spawned.length}/${count} subagent(s). Check /fleet for details.`;
  opts.renderer.writeWarning(msg);
  return { message: msg };
}

function handleList(): { message: string } {
  const lines: string[] = [
    `${color.bold('Agent Roster')} ${color.dim('(spawn with /fleet spawn <role>)')}`,
  ];
  for (const { phase, label } of PHASE_ORDER) {
    const defs = AGENTS_BY_PHASE[phase];
    if (!defs || defs.length === 0) continue;
    lines.push('');
    lines.push(color.cyan(`  Phase ${label}`));
    for (const def of defs) {
      const role = (def.config.role ?? '').padEnd(18);
      const id = def.config.role ?? '';
      const mode =
        rosterPlacement(id) === 'essential'
          ? '[auto]'
          : '[explicit] requires: ' + requiredProfileSkills(id).join(', ');
      lines.push(`    ${color.bold(role)} ${mode} — ${color.dim(def.capability.summary)}`);
    }
  }
  return { message: lines.join('\n') };
}

/**
 * `/fleet routing` — what the roster is actually being used for.
 *
 * Reads `.wrongstack/agents/dispatch-log.jsonl`. The three numbers that matter
 * are not the per-role counts (those were already visible from `learning.json`)
 * but the totals: `explicit-role` versus `description` says whether the
 * dispatcher is ever consulted, `fallback` says how often it gave up and
 * shipped the generalist, and `runner-up` names the roles that keep losing ties
 * they were scored for. A role with runner-up hits and no spawns needs sharper
 * keywords; a role with neither is one nothing in this project ever asks for.
 */
function handleRouting(opts: SlashCommandContext, subargs: string[]): { message: string } {
  const summary = summarizeDispatchLog(opts.projectRoot);
  if (summary.entries === 0) {
    const msg =
      'No spawn routing recorded yet. Every `spawn_subagent` appends one line to ' +
      '.wrongstack/agents/dispatch-log.jsonl; the log starts empty on a fresh checkout.';
    opts.renderer.writeInfo?.(msg);
    return { message: msg };
  }

  const { bySource, byMethod, rosterMisses } = summary.totals;
  const window =
    summary.since && summary.until
      ? `${summary.since.slice(0, 10)} → ${summary.until.slice(0, 10)}`
      : 'unknown window';
  const lines: string[] = [
    `${color.bold('Spawn routing')} ${color.dim(`(${summary.entries} spawns, ${window})`)}`,
    '',
    `  ${color.cyan('addressed by')}  description ${bySource.description}  ·  explicit role ${bySource['explicit-role']}  ·  name only ${bySource['name-only']}`,
    `  ${color.cyan('decided by  ')}  heuristic ${byMethod.heuristic}  ·  classifier ${byMethod.llm}  ·  ${color.bold(`fallback ${byMethod.fallback}`)}`,
    `  ${color.cyan('roster miss ')}  ${rosterMisses} ${color.dim('(dispatched to a catalog role with no roster entry)')}`,
  ];
  // Whether a pick DELIVERED, by how it was made. Recorded since 2026-10-20;
  // older spawns have no outcome lines and simply do not count here.
  if (summary.totals.outcomes > 0) {
    const { outcomesBySource, outcomesByMethod } = summary.totals;
    lines.push(
      `  ${color.cyan('delivered   ')}  description ${successRate(outcomesBySource.description)}  ·  explicit role ${successRate(outcomesBySource['explicit-role'])}  ·  name only ${successRate(outcomesBySource['name-only'])}`,
      `  ${color.cyan('            ')}  heuristic ${successRate(outcomesByMethod.heuristic)}  ·  classifier ${successRate(outcomesByMethod.llm)}  ·  fallback ${successRate(outcomesByMethod.fallback)}`,
    );
  }
  lines.push('');

  const showAll = subargs.includes('--all');
  const spawned = summary.roles.filter((row) => row.spawns > 0);
  const shown = showAll ? spawned : spawned.slice(0, 15);
  lines.push(color.cyan('  Roles spawned'));
  for (const row of shown) {
    const confidence = row.avgConfidence === null ? '   —' : row.avgConfidence.toFixed(2);
    const rate = successRate(row.outcomes);
    const delivered =
      rate !== '—' ? `  ok ${rate}${row.costUsd > 0 ? `  $${row.costUsd.toFixed(2)}` : ''}` : '';
    lines.push(
      `    ${color.bold(row.role.padEnd(20))} ${String(row.spawns).padStart(5)}  ` +
        `${color.dim(`conf ${confidence}  last ${row.lastAt?.slice(0, 10) ?? '—'}${delivered}`)}`,
    );
  }
  if (!showAll && spawned.length > shown.length) {
    lines.push(color.dim(`    …and ${spawned.length - shown.length} more (/fleet routing --all)`));
  }

  // The interesting half: roles the dispatcher weighed and passed over.
  const nearMisses = summary.roles
    .filter((row) => row.spawns === 0 && row.runnerUp > 0)
    .slice(0, 15);
  if (nearMisses.length > 0) {
    lines.push('');
    lines.push(color.cyan('  Considered but never chosen'));
    for (const row of nearMisses) {
      lines.push(
        `    ${color.bold(row.role.padEnd(20))} ${String(row.runnerUp).padStart(5)} ${color.dim('runner-up')}`,
      );
    }
  }

  // Frequently considered, never chosen. The log records runner-up
  // appearances, not score gaps, so this is a shortlist for investigation —
  // shared vocabulary with the winners is the common cause, not a diagnosis.
  const losingTies = summary.roles
    .filter((row) => row.spawns === 0 && row.runnerUp >= 3)
    .sort((a, b) => b.runnerUp - a.runnerUp)
    .slice(0, 10);
  if (losingTies.length > 0) {
    lines.push('');
    lines.push(color.cyan('  Repeatedly considered, never chosen (3+ runner-up finishes)'));
    for (const row of losingTies) {
      lines.push(
        `    ${color.bold(row.role.padEnd(20))} ${String(row.runnerUp).padStart(5)} ${color.dim('runner-up finishes')}`,
      );
    }
    lines.push(
      color.dim('    Possible cause: keywords or dispatch.summary overlap with the winners. Check'),
    );
    lines.push(
      color.dim(
        '    .wrongstack/agents/<role>/config.json and capability.rationale.differentiatesFrom.',
      ),
    );
  }

  // Ad-hoc specialists: session-scoped names (define_subagent or a free-form
  // spawn name) that keep delivering graded work. They die with the session;
  // a repeated pattern is worth a durable role. The report only proposes —
  // creation stays on the confirm-gated `create_specialist` path.
  const projectRoles = listProjectAgentRoles(opts.projectRoot);
  const promotionCandidates = summary.roles
    .filter((row) => {
      if (Object.hasOwn(FLEET_ROSTER, row.role)) return false;
      // Defense in depth against catalog/roster drift: today every catalog
      // role is in FLEET_ROSTER, but the log's `rosterMiss` field exists
      // exactly because that can stop holding. A catalog-defined role is a
      // durable built-in regardless, and `create_specialist` refuses it.
      if (getAgentDefinition(row.role)) return false;
      if (projectRoles.includes(row.role)) return false;
      const ended = row.outcomes.success + row.outcomes.failed + row.outcomes.timeout;
      return ended >= 3 && row.outcomes.success >= 2;
    })
    .sort((a, b) => b.outcomes.success - a.outcomes.success)
    .slice(0, 8);
  if (promotionCandidates.length > 0) {
    lines.push('');
    lines.push(color.cyan('  Ad-hoc specialists worth promoting'));
    for (const row of promotionCandidates) {
      const ended = row.outcomes.success + row.outcomes.failed + row.outcomes.timeout;
      lines.push(
        `    ${color.bold(row.role.padEnd(20))} ${String(row.outcomes.success).padStart(5)}/${ended} ${color.dim('ended OK')}`,
      );
    }
    lines.push(color.dim('    Session-scoped names delivering repeatedly — persist one with the'));
    lines.push(
      color.dim('    confirm-gated `create_specialist` tool so it learns across sessions.'),
    );
  }
  return { message: lines.join('\n') };
}

/**
 * "7/9" — successful tasks over those that ran to an end, or "—" when none
 * did. A `stopped` task was called off by the leader or user, not failed by
 * the worker, so it is left out of both sides.
 */
function successRate(counts: Record<string, number>): string {
  const ended = (counts['success'] ?? 0) + (counts['failed'] ?? 0) + (counts['timeout'] ?? 0);
  return ended > 0 ? `${counts['success'] ?? 0}/${ended}` : '—';
}

async function handleDispatch(
  opts: SlashCommandContext,
  subargs: string[],
): Promise<{ message: string }> {
  const skipConfirm = subargs.includes('--yes') || subargs.includes('-y');
  const task = subargs
    .filter((t) => t !== '--yes' && t !== '-y')
    .join(' ')
    .trim();
  if (!task) {
    const msg = `Usage: /fleet dispatch <task description> — routes the task to the best agent.`;
    opts.renderer.writeWarning(msg);
    return { message: msg };
  }
  const decision = await dispatchAgent(task, { classifier: opts.onDispatchClassify });
  const pct = Math.round(decision.confidence * 100);
  const lines: string[] = [];
  lines.push(
    `${color.bold('→ ' + decision.role)} ${color.dim(`(${decision.method}, ${pct}% confidence)`)}`,
  );
  lines.push(`  ${color.dim(decision.definition.capability.summary)}`);
  lines.push(`  ${color.dim('why:')} ${decision.reason}`);
  if (decision.alternatives.length > 0) {
    const alts = decision.alternatives
      .slice(0, 3)
      .map((a) => a.role)
      .join(', ');
    lines.push(`  ${color.dim('alternatives:')} ${alts}`);
  }
  if (opts.onFleetSpawn) {
    // Low-confidence routing is easy to get wrong — confirm before spawning
    // unless the user passed --yes or there's no interactive prompt available.
    const LOW_CONFIDENCE = 60;
    if (pct < LOW_CONFIDENCE && opts.confirm && !skipConfirm) {
      opts.renderer.write(lines.join('\n'));
      const ok = await opts.confirm(
        `Low confidence (${pct}%). Spawn ${decision.role} anyway?`,
        false,
      );
      if (ok !== true) {
        const msg = `${color.dim('Dispatch cancelled — re-run with a clearer task or /fleet spawn <role> to choose.')}`;
        opts.renderer.write(msg);
        return { message: `${lines.join('\n')}\n${msg}` };
      }
    }
    try {
      const id = await opts.onFleetSpawn(decision.role);
      lines.push(`  ${color.green('✓ spawned')} ${color.bold(decision.role)} as ${color.dim(id)}`);
    } catch (err) {
      lines.push(`  ${color.amber('⚠ spawn failed:')} ${toErrorMessage(err)}`);
    }
  } else {
    lines.push(`  ${color.dim('(no fleet active — try spawning a task)')}`);
  }
  const msg = lines.join('\n');
  opts.renderer.write(msg);
  return { message: msg };
}

async function handleConcurrency(
  opts: SlashCommandContext,
  subargs: string[],
): Promise<{ message: string }> {
  if (opts.onFleet) {
    const n = subargs[0];
    const msg = await opts.onFleet('concurrency', n || undefined);
    return { message: msg };
  }
  const msg = `${color.amber('⚠ /fleet concurrency is not wired in this session.')}`;
  opts.renderer.writeWarning(msg);
  return { message: msg };
}

function handleFleetHelp(opts: SlashCommandContext): { message: string } {
  const msg = [
    `${color.bold('Fleet Commands')}`,
    `  ${color.dim('/fleet')}              Show fleet status (default)`,
    `  ${color.dim('/fleet status')}       Same as /fleet (verbose status)`,
    `  ${color.dim('/fleet list')}         List the agent roster grouped by phase`,
    `  ${color.dim('/fleet dispatch <task>')}  Route a task to the best agent and spawn it`,
    `  ${color.dim('/fleet spawn <role> [count]')}  Spawn N subagents of a role (default 1)`,
    `  ${color.dim('/fleet terminate <subagentId>')}  Stop a specific subagent by id`,
    `  ${color.dim('/fleet kill')}         Stop all running subagents`,
    `  ${color.dim('/fleet usage')}        Token and cost breakdown across the fleet`,
    `  ${color.dim('/fleet concurrency [n]')}  Show or set the concurrent-subagent ceiling`,
    `  ${color.dim('/fleet journal')}      Show recent journal entries from /goal journal`,
    `  ${color.dim('/fleet retry [taskId]')}  Re-run interrupted task(s) (director mode only)`,
  ].join('\n');
  opts.renderer.write(msg);
  return { message: msg };
}
