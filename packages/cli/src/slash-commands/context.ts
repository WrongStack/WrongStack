import type { Config, ContextWindowPolicy, SlashCommand } from '@wrongstack/contracts/types';
import {
  CONTEXT_WINDOW_MODE_PINNED_META_KEY,
  formatContextWindowModeList,
  getContextWindowMode,
  resolveContextWindowPolicy,
} from '@wrongstack/contracts/types';
import type { Context, SystemBlockSource } from '@wrongstack/core/agent';
import {
  type ContextBreakdown,
  getContextBreakdown,
  keepsOwnContext,
  readAgentContext,
} from '@wrongstack/core/agent';
import { describePriceCliffForContext } from '@wrongstack/core/execution';
import { noOpVault } from '@wrongstack/core/security';
import {
  color,
  priceCliffRouteForContext,
  readPriceCliffForRoute,
  repairToolUseAdjacency,
} from '@wrongstack/core/utils';
import { activeProfileConfigPath } from '../profile-config-path.js';
import { persistConfigSetting } from '../settings-menu.js';
import type { SlashCommandContext } from './command-context.js';
import { renderResidencyReport, renderResidencySummary } from './context-residency.js';
import { countToolResults, countToolUses, countTurnPairs, estimateTokens } from './helpers.js';

export function buildContextCommand(opts: SlashCommandContext): SlashCommand {
  return {
    name: 'context',
    category: 'Inspect',
    aliases: ['ctx'],
    description: 'Show context window summary.',
    help: [
      'Usage:',
      '  /context           Show counts: messages, est. tokens, tool calls, todos, read files.',
      '  /context detail    As above, plus model, cwd, projectRoot, and the file list.',
      '  /context repair    Repair orphan tool_use/tool_result blocks after manual compaction.',
      '  /context limit     Show effective context window for this session.',
      '  /context limit <tokens> Set effective context window for this session (e.g. 220k).',
      '  /context limit <tokens> --persist Persist as the FALLBACK window for models',
      '                     whose window nothing published. The models.dev per-model',
      '                     window still wins when it exists — to cap one provider on',
      '                     purpose set providers.<id>.capabilities.maxContext.',
      '  /context thresholds <warn> <soft> <hard> Set compaction thresholds (percent or decimal).',
      '  /context thresholds <warn> <soft> <hard> --persist Persist thresholds to config.',
      '  /context mode      List context-window modes.',
      '  /context mode <id> Switch context-window mode for this session.',
      '  /context cache     Prompt-cache report: hit ratio, $ saved, per-provider, and each provider’s cache mechanism.',
      '  /context cliff     Long-context price cliff: the published boundary, the capped',
      '                     compaction trigger it forces, and the tokens left before it fires.',
      '  /context residency What the last request held, which part was cached / written / never cached,',
      '                     what broke the cache, and what the next compaction keeps.',
    ].join('\n'),
    async run(args, ctx) {
      if (!ctx) {
        opts.renderer.writeWarning('No agent context available.');
        return { message: 'No agent context available.' };
      }
      const trimmed = args.trim();

      if (trimmed === 'mode' || trimmed === 'modes') {
        const active = readPolicy(ctx)?.id ?? 'balanced';
        const msg = `${color.bold('Context Window Modes')}\n${formatContextWindowModeList(active)}`;
        opts.renderer.write(`${msg}\n`);
        return { message: msg };
      }

      if (trimmed === 'repair') {
        const before = ctx.messages.length;
        const repaired = repairToolUseAdjacency(ctx.messages);
        if (repaired.report.changed) {
          ctx.state.replaceMessages(repaired.messages);
        }
        const msg = repaired.report.changed
          ? [
              `${color.green('Context repaired')}`,
              `  messages:     ${before} -> ${ctx.messages.length}`,
              `  tool_use:     removed ${repaired.report.removedToolUses.length}`,
              `  tool_result:  removed ${repaired.report.removedToolResults.length}`,
              `  empty msgs:   removed ${repaired.report.removedMessages}`,
            ].join('\n')
          : 'Context repair: no orphan tool_use/tool_result blocks found.';
        opts.renderer.write(`${msg}\n`);
        return { message: msg };
      }

      if (trimmed === 'limit') {
        const limit = readEffectiveLimit(ctx, opts);
        const msg =
          limit > 0
            ? `Effective context window: ${limit.toLocaleString()} tokens`
            : 'Effective context window: unknown (auto-compaction may be disabled).';
        opts.renderer.write(`${msg}\n`);
        return { message: msg };
      }

      if (trimmed.startsWith('limit ')) {
        const persist = hasPersistFlag(trimmed);
        const raw = stripPersistFlag(trimmed.slice('limit '.length)).trim();
        const limit = parseTokenCount(raw);
        if (!limit) {
          const msg = `Invalid context limit "${raw}". Use a positive token count, e.g. 220k or 220000.`;
          opts.renderer.write(`${color.red(msg)}\n`);
          return { message: msg };
        }
        ctx.meta['effectiveMaxContext'] = limit;
        const effective = opts.onContextLimit?.(limit) ?? limit;
        if (persist) {
          const error = await persistContextConfig(opts, { effectiveMaxContext: limit });
          if (error) {
            opts.renderer.write(`${color.red(error)}\n`);
            return { message: error };
          }
        }
        const msg = `${color.green('Effective context window set:')} ${effective.toLocaleString()} tokens${persist ? ' (persisted)' : ''}`;
        opts.renderer.write(`${msg}\n`);
        return { message: msg };
      }

      if (trimmed.startsWith('thresholds ')) {
        const persist = hasPersistFlag(trimmed);
        const thresholdArgs = stripPersistFlag(trimmed.slice('thresholds '.length)).trim();
        const parts = thresholdArgs.split(/\s+/).filter(Boolean);
        if (parts.length !== 3) {
          const msg =
            'Usage: /context thresholds <warn> <soft> <hard> (examples: 60% 75% 90% or 0.6 0.75 0.9)';
          opts.renderer.write(`${color.red(msg)}\n`);
          return { message: msg };
        }
        const thresholds = parts.map(parseThreshold);
        if (thresholds.some((v): v is null => v === null)) {
          const msg = 'Invalid thresholds. Use percentages (60%) or decimals between 0 and 1.';
          opts.renderer.write(`${color.red(msg)}\n`);
          return { message: msg };
        }
        const [warn, soft, hard] = thresholds as [number, number, number];
        if (!(warn < soft && soft < hard)) {
          const msg = 'Invalid thresholds: require warn < soft < hard.';
          opts.renderer.write(`${color.red(msg)}\n`);
          return { message: msg };
        }
        const base = readPolicy(ctx) ?? resolveContextWindowPolicy({});
        const policy = { ...base, thresholds: { warn, soft, hard } };
        ctx.meta['contextWindowMode'] = policy.id;
        ctx.meta['contextWindowPolicy'] = policy;
        // The user tuned thresholds for this session — later window changes
        // (model switch) must not overwrite them.
        ctx.meta[CONTEXT_WINDOW_MODE_PINNED_META_KEY] = true;
        if (persist) {
          const error = await persistContextConfig(opts, {
            warnThreshold: warn,
            softThreshold: soft,
            hardThreshold: hard,
          });
          if (error) {
            opts.renderer.write(`${color.red(error)}\n`);
            return { message: error };
          }
        }
        const msg = `${color.green('Context thresholds set:')} warn ${pct(warn)}, soft ${pct(soft)}, hard ${pct(hard)}${persist ? ' (persisted)' : ''}`;
        opts.renderer.write(`${msg}\n`);
        return { message: msg };
      }

      if (trimmed.startsWith('mode ')) {
        const id = trimmed.slice('mode '.length).trim();
        const mode = getContextWindowMode(id);
        if (!mode) {
          const msg = `Unknown context mode "${id}". Use /context mode to list modes.`;
          opts.renderer.write(`${color.red(msg)}\n`);
          return { message: msg };
        }
        const policy = resolveContextWindowPolicy({}, mode.id, readEffectiveLimit(ctx, opts));
        ctx.meta['contextWindowMode'] = policy.id;
        ctx.meta['contextWindowPolicy'] = policy;
        // The user picked this mode for the session — later window changes
        // (model switch) must not overwrite it.
        ctx.meta[CONTEXT_WINDOW_MODE_PINNED_META_KEY] = true;
        const msg = [
          `${color.green('Context mode set:')} ${policy.id} (${policy.name})`,
          `  thresholds: warn ${pct(policy.thresholds.warn)}, soft ${pct(policy.thresholds.soft)}, hard ${pct(policy.thresholds.hard)}`,
          `  preserve:   last ${policy.preserveK} user/assistant messages`,
          `  elide:      old tool results >= ${policy.eliseThreshold.toLocaleString()} tokens`,
        ].join('\n');
        opts.renderer.write(`${msg}\n`);
        return { message: msg };
      }

      if (trimmed === 'cliff') {
        const msg = renderCliffReport(ctx);
        opts.renderer.write(`${msg}\n`);
        return { message: msg };
      }

      if (trimmed === 'residency') {
        const msg = renderResidencyReport(ctx);
        opts.renderer.write(`${msg}\n`);
        return { message: msg };
      }

      if (trimmed === 'cache') {
        const msg = renderCacheReport(ctx);
        opts.renderer.write(`${msg}\n`);
        return { message: msg };
      }

      if (keepsOwnContext(ctx.provider)) {
        const usage = readAgentContext(ctx);
        const msg = [
          color.bold('Context Window'),
          '  This agent manages its own system prompt and tools. Composition is unavailable.',
          usage
            ? `  agent-reported usage: ${K(usage.used)}${usage.size > 0 ? ` / ${K(usage.size)}` : ''} tokens`
            : '  Waiting for agent-reported context usage.',
        ].join('\n');
        opts.renderer.write(`${msg}\n`);
        return { message: msg };
      }

      const messages = ctx.messages;
      const detailed = trimmed === 'detail';
      const policy = readPolicy(ctx);
      const breakdown = safeBreakdown(ctx);
      const caps = ctx.provider?.capabilities;
      const realUsage = ctx.lastRealInputTokens;
      const lines = [
        `${color.bold('Context Window')}`,
        `  messages:    ${messages.length} total (${countTurnPairs(messages)} user+assistant pairs)`,
        `  tokens (est): ${estimateTokens(messages).toLocaleString()} (≈ chars/3.5)`,
        // The provider's authoritative prompt-token count from the last
        // response — a REAL number, not an estimate. Absent before the first call.
        ...(typeof realUsage === 'number' && realUsage > 0
          ? [`  tokens (real): ${realUsage.toLocaleString()} (provider-reported, last request)`]
          : []),
        // The RESOLVED window, not raw models.dev: session wiring writes the
        // resolved value back onto provider.capabilities, so labelling this
        // "(models.dev)" misattributed config/family fallbacks to the catalog.
        `  window:      ${(caps?.maxContext ?? 0).toLocaleString()} ctx${
          caps?.maxOutput ? ` / ${caps.maxOutput.toLocaleString()} output` : ''
        } (resolved)`,
        `  mode:        ${policy ? `${policy.id} (${policy.name})` : 'balanced'}`,
        `  limit:       ${formatLimit(readEffectiveLimit(ctx, opts))}`,
        `  system prompt: ${ctx.systemPrompt.length} block${ctx.systemPrompt.length !== 1 ? 's' : ''}`,
        `  tools:       ${countToolUses(messages)} calls made, ${countToolResults(messages)} results in history`,
        `  read files:  ${ctx.readFiles.size} files`,
        `  todos:       ${ctx.todos.filter((t) => t.status === 'in_progress').length} in_progress / ${ctx.todos.filter((t) => t.status === 'pending').length} pending / ${ctx.todos.filter((t) => t.status === 'completed').length} completed`,
      ];
      if (breakdown) {
        lines.push('', ...renderBreakdown(breakdown, detailed));
      } else if (messages.length > 0 || (ctx.tools?.length ?? 0) > 0) {
        lines.push('', `  ${color.dim('breakdown: unavailable (see logs)')}`);
      }
      const cache = ctx.tokenCounter?.cacheStats();
      if (cache && (cache.readTokens > 0 || cache.writeTokens > 0)) {
        const saved = cache.savedUsd > 0 ? `  ·  saved ~$${cache.savedUsd.toFixed(2)}` : '';
        // The last request answers "is the cache working right now". The
        // cumulative figure permanently carries the cold first request, so it
        // reads low early and lags every change — it is the secondary line.
        if (cache.last) {
          const prompt = cache.last.input + cache.last.cacheRead + cache.last.cacheWrite;
          lines.push(
            `  cache-hit: ${(cache.last.hitRatio * 100).toFixed(1)}% last request  ·  ${prompt.toLocaleString('en-US')} prompt tokens`,
          );
        }
        lines.push(
          `  ${cache.last ? 'session:  ' : 'cache-hit:'} ${(cache.hitRatio * 100).toFixed(1)}%  ·  read ${cache.readTokens.toLocaleString('en-US')}, write ${cache.writeTokens.toLocaleString('en-US')}${saved} (session cumulative)`,
        );
        const perProvider = readProviderCacheLedger(ctx);
        // Per-provider split — only meaningful once the session spanned >1 provider.
        if (perProvider.length > 1) {
          for (const p of perProvider) {
            const last =
              p.lastHitRatio !== undefined ? `, last ${(p.lastHitRatio * 100).toFixed(1)}%` : '';
            lines.push(
              `    ${p.provider.padEnd(16)} ${(p.hitRatio * 100).toFixed(1)}% hit${last}  ·  read ${p.cacheRead.toLocaleString('en-US')}, write ${p.cacheWrite.toLocaleString('en-US')}`,
            );
          }
        }
      }
      lines.push(...renderResidencySummary(ctx));
      if (detailed) {
        lines.push(
          `  thresholds:  warn ${pct(policy?.thresholds.warn ?? 0.6)}, soft ${pct(policy?.thresholds.soft ?? 0.75)}, hard ${pct(policy?.thresholds.hard ?? 0.9)}`,
          `  model:       ${ctx.model}`,
          `  cwd:         ${ctx.cwd}`,
          `  projectRoot: ${ctx.projectRoot}`,
          `  file mtimes: ${ctx.fileMtimes.size} tracked`,
        );
        if (ctx.readFiles.size > 0) lines.push(`  file list:   ${[...ctx.readFiles].join(', ')}`);
      }
      const msg = lines.join('\n');
      opts.renderer.write(`${msg}\n`);
      return { message: msg };
    },
  };
}

function readPolicy(ctx: Context): ContextWindowPolicy | null {
  const policy = ctx.meta?.['contextWindowPolicy'];
  return policy && typeof policy === 'object' ? (policy as ContextWindowPolicy) : null;
}

interface ProviderCacheRow {
  provider: string;
  cacheRead: number;
  cacheWrite: number;
  /** Session-cumulative ratio — always includes the un-hittable first turn. */
  hitRatio: number;
  /** Most recent request only. Absent until one request has been accounted. */
  lastHitRatio?: number | undefined;
  lastPromptTokens?: number | undefined;
  /** Recent per-request ratios, oldest first — the trend, not a point. */
  recentHitRatios?: number[] | undefined;
}

/** Read the per-provider cache ledger attached to ctx.meta by session wiring. */
function readProviderCacheLedger(ctx: Context): ProviderCacheRow[] {
  const ledger = ctx.meta?.['providerCacheLedger'] as
    | { perProvider?: () => ProviderCacheRow[] }
    | undefined;
  try {
    return ledger?.perProvider?.() ?? [];
  } catch {
    return [];
  }
}

/** Human label for how a provider does prompt caching, from its capabilities. */
function cacheMechanismLabel(providerId: string, cacheControl: string | undefined): string {
  const id = providerId.toLowerCase();
  if (cacheControl === 'native') return 'native cache_control breakpoints (ttl-tunable)';
  if (id.includes('google') || id.includes('gemini')) {
    return 'implicit (auto) + explicit cachedContents (opt-in)';
  }
  // AI Gateway caches with its own `caching: "auto"` request flag and picks the
  // mechanism per routed upstream — it never sends a prompt_cache_key.
  if (id.includes('gateway')) return 'automatic (Gateway-managed, per routed upstream)';
  if (cacheControl === 'auto') return 'automatic + prompt_cache_key routing';
  return 'none / provider-managed';
}

/** `/context cache` — consolidated prompt-cache report. */
function renderCacheReport(ctx: Context): string {
  const lines: string[] = [`${color.bold('Prompt Cache Report')}`];
  const cache = ctx.tokenCounter?.cacheStats();
  if (cache && (cache.readTokens > 0 || cache.writeTokens > 0)) {
    if (cache.last) {
      lines.push(`  last req:  ${(cache.last.hitRatio * 100).toFixed(1)}% hit`);
    }
    lines.push(
      `  session:   ${(cache.hitRatio * 100).toFixed(1)}% hit ${color.dim('(cumulative)')}`,
      `  tokens:    read ${K(cache.readTokens)}, write ${K(cache.writeTokens)}`,
    );
    if (cache.savedUsd > 0) {
      lines.push(`  saved:     ~$${cache.savedUsd.toFixed(2)} vs the full input rate`);
    }
  } else {
    lines.push('  No cached tokens yet this session.');
  }

  const providerId =
    typeof ctx.provider === 'object'
      ? ((ctx.provider as { id?: string }).id ?? 'provider')
      : String(ctx.provider);
  const caps = (ctx.provider as { capabilities?: { cacheControl?: string } } | undefined)
    ?.capabilities;
  lines.push(
    `  ${color.dim('active:')} ${providerId} — ${cacheMechanismLabel(providerId, caps?.cacheControl)}`,
  );

  const perProvider = readProviderCacheLedger(ctx);
  // The trend, ahead of the per-provider split: on a prefix-cached wire the
  // shape of the last few requests is the diagnosis, and the cumulative number
  // above cannot show it (it carries the unavoidable first-turn miss forever).
  const trendOf = perProvider.find((p) => (p.recentHitRatios?.length ?? 0) > 0);
  if (trendOf?.recentHitRatios) {
    const recent = trendOf.recentHitRatios;
    lines.push(
      `  recent:    ${recent.map((r) => `${(r * 100).toFixed(0)}%`).join(' → ')} ${color.dim('(oldest → newest, per request)')}`,
      `  ${color.dim('verdict:')}   ${cacheTrendVerdict(recent)}`,
    );
  }
  if (perProvider.length > 0) {
    lines.push(`  ${color.dim('by provider:')}`);
    for (const p of perProvider) {
      const last =
        p.lastHitRatio !== undefined ? `, last ${(p.lastHitRatio * 100).toFixed(1)}%` : '';
      lines.push(
        `    ${p.provider.padEnd(16)} ${(p.hitRatio * 100).toFixed(1)}% hit${last}  ·  read ${K(p.cacheRead)}, write ${K(p.cacheWrite)}`,
      );
    }
  }
  const residency = renderResidencySummary(ctx);
  if (residency.length > 0) {
    lines.push(...residency, `  ${color.dim('/context residency for the per-segment map')}`);
  }
  return lines.join('\n');
}

/**
 * One line naming what the recent per-request ratios mean.
 *
 * Deliberately reports a SHAPE, not a threshold. "40%" is a healthy young
 * session and a broken old one; what separates them is whether the number is
 * climbing as the conversation grows. The first request of a session can never
 * hit, so it is excluded from the judgement rather than allowed to drag the
 * verdict down.
 */
export function cacheTrendVerdict(recent: readonly number[]): string {
  const judged = recent.length > 1 ? recent.slice(1) : recent;
  if (judged.length === 0) return 'not enough requests yet';
  const latest = judged[judged.length - 1] ?? 0;
  if (judged.length === 1) {
    return latest >= 0.5
      ? 'caching; one more turn will show the trend'
      : 'one request so far — not yet a signal';
  }
  const first = judged[0] ?? 0;
  const rising = latest > first + 0.05;
  const falling = latest < first - 0.05;
  if (latest >= 0.8 && !falling) return 'healthy — the prefix is being reused';
  if (rising) return 'climbing — normal as the cached prefix grows';
  if (latest < 0.2) {
    return 'missing on every request — either the prefix changes each turn or the entry expires between turns (WRONGSTACK_CACHE_PROBE=1 says which)';
  }
  if (falling) {
    return 'falling — something near the front of the prompt is changing each turn (WRONGSTACK_CACHE_PROBE=1 names it)';
  }
  return 'flat — expected to climb as history grows; see WRONGSTACK_CACHE_PROBE=1';
}

function safeBreakdown(ctx: Context): ContextBreakdown | null {
  try {
    return getContextBreakdown(ctx);
  } catch (err) {
    if (process.env['DEBUG_WS']) {
      console.warn(
        JSON.stringify({
          level: 'warn',
          event: 'context.breakdown_failed',
          message: String(err),
          timestamp: Date.now(),
        }),
      );
    }
    return null;
  }
}

const K = (n: number): string => n.toLocaleString('en-US');
const PCT = (n: number, total: number): string =>
  total > 0 ? `${((n / total) * 100).toFixed(1)}%` : '0.0%';

const SOURCE_LABELS: Record<SystemBlockSource | 'other', string> = {
  identity: 'identity (system.md)',
  'tool-usage': 'tool-usage prose',
  environment: 'environment',
  'user-instructions': 'user instructions (~/.wrongstack/AGENTS.md)',
  'project-instructions': 'project instructions (AGENTS.md)',
  skills: 'skills',
  mode: 'mode',
  plan: 'plan',
  'leader-after-task': 'leader-after-task (post-tool summary)',
  contributor: 'contributor',
  ledger: 'completed-work ledger',
  glossary: 'project jargon dictionary',
  peers: 'fleet peer awareness',
  nextsteps: 'next-steps gate',
  other: 'other (untagged)',
};

/**
 * Real per-category token breakdown for `/context`. Replaces the old fabricated
 * fixed-percentage split — every number is measured from the assembled request.
 */
function renderBreakdown(bd: ContextBreakdown, detailed: boolean): string[] {
  const limit = bd.effectiveMaxContext;
  const overBy = Math.max(0, bd.total - limit);
  const headerSuffix =
    overBy > 0
      ? `exceeds ${K(limit)}-token limit by ${K(overBy)}`
      : `est. tokens · % of ${K(limit)} limit`;
  const out = [
    `${color.bold('Breakdown')} (${headerSuffix})`,
    `  system:   ${K(bd.system.total)} (${PCT(bd.system.total, limit)})`,
    `  tools:    ${K(bd.tools.total)} (${PCT(bd.tools.total, limit)})  ·  builtin ${K(bd.tools.builtin)}, mcp ${K(bd.tools.mcp)} across ${bd.tools.count} defs`,
    `  history:  ${K(bd.history.total)} (${PCT(bd.history.total, limit)})  ·  text ${K(bd.history.text)}, tool inputs ${K(bd.history.toolInputs ?? 0)}, results ${K(bd.history.toolResults)}, thinking ${K(bd.history.thinking ?? 0)}`,
    `  volatile: ${K(bd.volatile.total)} (${PCT(bd.volatile.total, limit)})  ·  ledger ${K(bd.volatile.ledger)}, nextsteps ${K(bd.volatile.nextsteps)}, continuity ${K(bd.volatile.continuity ?? 0)}, memory ${K(bd.volatile.memoryEvidence ?? 0)}`,
    `  ${color.bold('total')}:    ${K(bd.total)}${overBy > 0 ? '' : ` (${PCT(bd.total, limit)})`}`,
  ];
  if (overBy > 0) {
    out.push(
      `  ${color.dim('!')} exceeds limit by ${K(overBy)}; increase the context limit or switch to a token-saving tier to fit.`,
    );
  }

  // Static-bloat audit: which system sections cost the most (report only).
  const sources = Object.entries(bd.system.bySource)
    .filter(([, tokens]) => tokens > 0)
    .sort((a, b) => b[1] - a[1]);
  if (sources.length > 0) {
    const top = detailed ? sources : sources.slice(0, 3);
    out.push(
      `  ${color.dim('heaviest static:')} ${top
        .map(
          ([src, tokens]) =>
            `${SOURCE_LABELS[src as keyof typeof SOURCE_LABELS] ?? src} ${K(tokens)}`,
        )
        .join(', ')}`,
    );
    if (detailed && bd.tools.total > 0 && (bd.system.bySource['tool-usage'] ?? 0) > 0) {
      out.push(
        `  ${color.dim('tool overhead:')} ~${K(bd.tools.total)} tokens in direct schemas and ~${K(bd.system.bySource['tool-usage'])} in system prompt usage guidance.`,
      );
    }
  }
  return out;
}

function hasPersistFlag(input: string): boolean {
  return /(?:^|\s)--persist(?:\s|$)/.test(input);
}

function stripPersistFlag(input: string): string {
  return input.replace(/(?:^|\s)--persist(?:\s|$)/g, ' ').trim();
}

async function persistContextConfig(
  opts: SlashCommandContext,
  patch: Partial<Config['context']>,
): Promise<string | null> {
  if (!opts.configStore || !opts.paths)
    return 'Cannot persist context settings: config store not available.';

  const configPath = activeProfileConfigPath(opts.paths, opts.configStore.get());
  let context: Config['context'] = opts.configStore.get().context;
  try {
    await persistConfigSetting(
      {
        configStore: opts.configStore,
        profileConfigPath: configPath,
        inProjectConfigPath: opts.paths.inProjectConfig,
        vault: opts.vault ?? noOpVault,
        forceGlobal: true,
      },
      (config) => {
        context = {
          ...opts.configStore!.get().context,
          ...((config.context as Partial<Config['context']> | undefined) ?? {}),
          ...patch,
        };
        config.context = context;
      },
    );
  } catch (err) {
    return `Could not persist context settings to ${configPath}: ${(err as Error).message}`;
  }
  return null;
}

/**
 * `/context cliff` — the price-cliff half of the Context Window Report.
 *
 * Reads the same published meta the compaction ladder reads, so the numbers on
 * screen are the numbers that decide compaction, not a second calculation.
 * Three states are distinguished because they mean different things to the
 * user: no tier published, a tier that the window-relative ladder already
 * beats (nothing to cap), and a tier that is actively pulling the trigger in.
 */
function renderCliffReport(ctx: Context): string {
  const route = priceCliffRouteForContext(ctx);
  const policy = readPolicy(ctx);
  const published = readPriceCliffForRoute(ctx.meta, route);
  const summary = describePriceCliffForContext(
    ctx,
    typeof ctx.lastRealInputTokens === 'number' ? ctx.lastRealInputTokens : 0,
    ctx.provider?.capabilities?.maxContext ?? 0,
    policy?.thresholds,
    policy?.targetLoad,
  );

  if (!published) {
    return [
      `${color.bold('Context price cliff')} — none published for ${route}`,
      '  The models.dev catalog lists no context step-up tier for this model, so',
      '  compaction stays window-relative. Toggle: context.priceCliff (default: on).',
    ].join('\n');
  }

  const rate =
    typeof published.multiplier === 'number' && published.multiplier > 1
      ? `  ·  ${published.multiplier.toFixed(2)}x ${published.field ?? 'input'} ($${published.baseRate ?? 0} → $${published.cliffRate ?? 0}/M)`
      : '';

  // `describePriceCliffForContext` declines for two different reasons — no
  // known window to measure against, or a window-relative rung that already
  // fires before the boundary. They need opposite advice, so tell them apart
  // here with the same denominator the ladder resolves: the session meta
  // override first, then the provider window.
  const metaLimit = ctx.meta?.['effectiveMaxContext'];
  const windowTokens =
    typeof metaLimit === 'number' && Number.isFinite(metaLimit) && metaLimit > 0
      ? metaLimit
      : (ctx.provider?.capabilities?.maxContext ?? 0);

  if (!summary) {
    if (windowTokens <= 0) {
      return [
        `${color.bold('Context price cliff')} — ${K(published.cliffTokens)} tokens${rate}`,
        '  Cannot be applied: this session has no known context window, so there',
        '  is no budget to cap. Set one with `/context limit <tokens>` (auto-',
        '  compaction needs a window too).',
      ].join('\n');
    }
    return [
      `${color.bold('Context price cliff')} — ${K(published.cliffTokens)} tokens${rate}`,
      `  Not in force: the window-relative soft rung already fires first inside the ${K(
        windowTokens,
      )}`,
      '  token window, so no cap is applied — you are compacting before the',
      '  boundary regardless. A frugal mode moves that rung even earlier.',
    ].join('\n');
  }

  const saved = summary.uncappedTriggerTokens - summary.triggerTokens;
  const lines = [
    `${color.bold('Context price cliff')} — IN FORCE for ${route}`,
    `  boundary:    ${K(summary.cliffTokens)} tokens${rate}`,
    `  fires at:    ${K(summary.triggerTokens)} (min(threshold x window, cliff))`,
    `  would fire:  ${K(summary.uncappedTriggerTokens)} by window alone → capped ${K(saved)} earlier`,
    `  compacts to: ${K(summary.targetTokens)} (lands under the boundary, not just under the rung)`,
    `  budget:      ${K(summary.availableInputTokens)} input tokens available`,
  ];
  if (summary.inputTokens > 0) {
    lines.push(
      summary.tokensToTrigger > 0
        ? `  headroom:    ${K(summary.tokensToTrigger)} tokens before the cliff triggers compaction`
        : `  crossed:     ${K(-summary.tokensToTrigger)} tokens past the trigger — compacting next pass`,
    );
  }
  lines.push(
    `  ${color.dim('turn protection off: context.priceCliff = false (window-relative only)')}`,
  );
  return lines.join('\n');
}

function readEffectiveLimit(ctx: Context, opts: SlashCommandContext): number {
  const live = opts.onContextLimit?.();
  if (typeof live === 'number' && Number.isFinite(live) && live > 0) return live;
  const metaLimit = ctx.meta?.['effectiveMaxContext'];
  if (typeof metaLimit === 'number' && Number.isFinite(metaLimit) && metaLimit > 0)
    return metaLimit;
  const providerLimit = ctx.provider?.capabilities?.maxContext;
  return typeof providerLimit === 'number' && Number.isFinite(providerLimit) && providerLimit > 0
    ? providerLimit
    : 0;
}

function parseTokenCount(raw: string): number | null {
  const normalized = raw.trim().toLowerCase().replace(/,/g, '').replace(/_/g, '');
  const match = /^(\d+(?:\.\d+)?)([km])?$/.exec(normalized);
  if (!match) return null;
  const value = Number(match[1]);
  const unit = match[2];
  const scaled = unit === 'm' ? value * 1_000_000 : unit === 'k' ? value * 1_000 : value;
  const rounded = Math.floor(scaled);
  return Number.isFinite(rounded) && rounded > 0 ? rounded : null;
}

function parseThreshold(raw: string): number | null {
  const s = raw.trim();
  const percent = s.endsWith('%');
  const n = Number((percent ? s.slice(0, -1) : s).trim());
  if (!Number.isFinite(n)) return null;
  const value = percent ? n / 100 : n;
  return value > 0 && value < 1 ? value : null;
}

function formatLimit(limit: number): string {
  return limit > 0 ? `${limit.toLocaleString()} tokens` : 'unknown';
}

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}
