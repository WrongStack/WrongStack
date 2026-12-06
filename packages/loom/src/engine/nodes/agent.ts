import { LoomError } from '../../errors.js';
import { renderDeep, renderText } from '../../expr/template.js';
import type { AgentResult } from '../../ports.js';
import { validateJsonSchema } from '../../schema/json-schema.js';
import type { AgentNodeDef, JsonSchema, LlmNodeDef, ProfileDef } from '../../types.js';
import type { NodeContext, NodeOutcome } from './context.js';

const RESUME_NOTE =
  'Note: an earlier attempt at this step was interrupted. The working tree may already contain part of its changes; check the current state before continuing.\n\n';

function minDefined(...values: (number | undefined)[]): number | undefined {
  const defined = values.filter((v): v is number => typeof v === 'number');
  return defined.length ? Math.min(...defined) : undefined;
}

async function systemText(
  ctx: NodeContext,
  profile: ProfileDef | null,
  extra: string | undefined,
): Promise<string> {
  const parts: string[] = [];
  const tier = ctx.meta.tier;
  if (profile?.system)
    parts.push(
      renderText(
        await ctx.library.resolvePrompt(profile.system, tier, { forRun: true }),
        ctx.scope,
      ),
    );
  if (extra)
    parts.push(
      renderText(await ctx.library.resolvePrompt(extra, tier, { forRun: true }), ctx.scope),
    );
  if (profile?.skills?.length) {
    if (!ctx.ports.skills)
      throw new LoomError(
        'unsupported',
        `Profile ${profile.id} needs skills but no skill source is wired`,
      );
    const loaded = await ctx.ports.skills.load(profile.skills);
    const missing = profile.skills.filter((name) => !loaded.some((s) => s.name === name));
    if (missing.length)
      throw new LoomError(
        'not-found',
        `Unknown skill(s) for profile ${profile.id}: ${missing.join(', ')}`,
      );
    for (const skill of loaded) parts.push(`## Skill: ${skill.name}\n\n${skill.body.trim()}`);
  }
  return parts.join('\n\n');
}

/** Map a child result to a node outcome; shared with orphan collection on resume. */
export function agentOutcome(result: AgentResult, schema: JsonSchema | undefined): NodeOutcome {
  const base = {
    ...(result.usage ? { usage: result.usage } : {}),
    ...(result.sessionId ? { sessionId: result.sessionId } : {}),
  };
  if (result.status === 'cancelled') throw new LoomError('cancelled', 'Cancelled');
  if (result.status !== 'done') {
    return {
      ok: false,
      output: { text: result.finalText },
      error: {
        kind: result.status === 'timeout' ? 'timeout' : 'agent',
        message: result.error ?? 'agent failed',
      },
      ...base,
    };
  }
  if (!schema) return { ok: true, output: { text: result.finalText }, ...base };
  const value = result.structuredOutput;
  const errors = result.schemaErrors?.length
    ? result.schemaErrors
    : value === undefined
      ? ['the agent returned no structured output']
      : validateJsonSchema(value, schema);
  if (errors.length) {
    return {
      ok: false,
      output: { text: result.finalText },
      error: { kind: 'output-schema', message: errors.join('; ') },
      ...base,
    };
  }
  return { ok: true, output: value, ...base };
}

export async function runAgentNode(ctx: NodeContext): Promise<NodeOutcome> {
  const node = ctx.node as AgentNodeDef | LlmNodeDef;
  const tier = ctx.meta.tier;
  let profile: ProfileDef | null = null;
  if (node.profile) {
    const ref = renderText(node.profile, ctx.scope);
    profile = (await ctx.library.loadProfile(ref, tier, { forRun: true })).profile;
  }
  const withValues = renderDeep(node.with ?? {}, ctx.scope) as Record<string, unknown>;
  const promptScope = { ...ctx.scope, with: withValues };
  const promptBody = renderText(
    await ctx.library.resolvePrompt(node.prompt, tier, { forRun: true }),
    promptScope,
  );
  const prompt = ctx.resume ? `${RESUME_NOTE}${promptBody}` : promptBody;
  const isLlm = node.type === 'llm';
  const system = await systemText(ctx, profile, isLlm ? (node as LlmNodeDef).system : undefined);
  const nodeBudget = node.type === 'agent' ? node.budget : undefined;
  const files = {
    output: ctx.file('out.jsonl'),
    system: ctx.file('system.md'),
    schema: ctx.file('schema.json'),
  };
  const maxCostUsd = minDefined(
    nodeBudget?.maxCostUsd,
    profile?.budget?.maxCostUsd,
    ctx.remainingBudgetUsd,
  );
  const maxIterations = minDefined(nodeBudget?.maxIterations, profile?.budget?.maxIterations);
  const timeoutMs = node.timeoutMs ?? profile?.budget?.timeoutMs;
  const provider = (isLlm ? (node as LlmNodeDef).provider : undefined) ?? profile?.provider;
  const model = (isLlm ? (node as LlmNodeDef).model : undefined) ?? profile?.model;

  const result = await ctx.ports.agent.run({
    runId: ctx.meta.runId,
    node: ctx.id,
    attempt: ctx.attempt,
    cwd: ctx.meta.projectRoot,
    prompt,
    systemAppend: system,
    ...(provider ? { provider } : {}),
    ...(model ? { model } : {}),
    // llm nodes get no tools; agent nodes get the profile allowlist (unset = the user's defaults).
    ...(isLlm ? { tools: [] } : profile?.tools ? { tools: profile.tools } : {}),
    ...(node.output ? { outputSchema: node.output } : {}),
    ...(maxCostUsd !== undefined ? { maxCostUsd } : {}),
    ...(maxIterations !== undefined ? { maxIterations } : {}),
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    allowSubagents: !isLlm && profile?.allowSubagents === true,
    ...(ctx.resume?.sessionId ? { resumeSessionId: ctx.resume.sessionId } : {}),
    files,
    signal: ctx.signal,
    onSpawn: (pid) => ctx.spawned(pid, files.output),
    onSession: (id) => ctx.session(id),
    ...(ctx.progress ? { onEvent: ctx.progress } : {}),
  });
  return agentOutcome(result, node.output);
}
