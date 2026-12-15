import type { LoomEvent, LoomLibrary, PipelineDef, RunMeta, RunStore } from '@wrongstack/loom';
import type { LoomCheckAttempt } from '@wrongstack/webui-protocol';

/** The history report needs all attempts, not just the tail displayed in chat. */
export function checkAttempts(
  pipeline: PipelineDef,
  events: readonly LoomEvent[],
): LoomCheckAttempt[] {
  const checks: LoomCheckAttempt[] = [];
  for (const event of events) {
    if (event.type !== 'node.finished' && event.type !== 'run.skipped') continue;
    if (pipeline.nodes[event.node]?.type !== 'check') continue;
    const output = event.result.output;
    const exitCode =
      output && typeof output === 'object' && 'exitCode' in output ? output.exitCode : undefined;
    checks.push({
      step: event.node,
      attempt: event.result.attempt,
      outcome: event.type === 'run.skipped' ? 'skipped' : event.result.ok ? 'passed' : 'failed',
      ...(typeof exitCode === 'number' && Number.isSafeInteger(exitCode) ? { exitCode } : {}),
    });
  }
  return checks;
}

/** Interpret attempts against the run's pinned definition, not today's library. */
export async function readLoomChecks(
  { library, runs }: { library: LoomLibrary; runs: RunStore },
  meta: RunMeta,
) {
  const { pipeline } = library.parsePipelineText(meta.pipelineText, meta.pipelineId);
  const checks = Object.values(pipeline.nodes).some((node) => node.type === 'check')
    ? checkAttempts(pipeline, await runs.events(meta.runId))
    : [];
  return { checks: checks.slice(-20), earlierChecks: Math.max(0, checks.length - 20) };
}
