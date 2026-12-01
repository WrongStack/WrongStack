import type { ChimeraFinding } from '@wrongstack/builtin-plugins';
import type { TribunalRunResult } from './execution-tribunal.js';

const TIER_LABEL = { proven: 'PROVEN', confirmed: 'CONFIRMED', plausible: 'PLAUSIBLE' } as const;

function money(usd: number): string {
  return usd > 0 ? ` · $${usd.toFixed(usd < 0.1 ? 4 : 2)}` : '';
}

function findingBlock(f: ChimeraFinding, index: number): string[] {
  const tier = f.evidence ? TIER_LABEL[f.evidence.tier] : 'UNVERIFIED';
  const where = f.location
    ? `${f.location.file}${f.location.line ? `:${f.location.line}` : ''}`
    : '';
  const lines = [
    `### ${index + 1}. [${tier}] ${f.severity} · ${f.category ?? 'other'} — ${f.title}`,
    where ? `\`${where}\`` : '',
    '',
    `**Failure:** ${f.evidence?.failureScenario ?? f.description}`,
  ];
  if (f.evidence?.verdictReason) lines.push(`**Verifier:** ${f.evidence.verdictReason}`);
  if (f.suggestedFix) lines.push(`**Fix:** ${f.suggestedFix}`);
  lines.push('');
  return lines.filter((l, i) => l !== '' || i > 1);
}

/** Markdown summary of a Tribunal run, for the slash command and the stored report. */
export function renderTribunalReport(
  result: TribunalRunResult,
  visible: readonly ChimeraFinding[],
  options: { showPlausible: boolean },
): string {
  const { verdicts } = result;
  const seconds = Math.max(1, Math.round(result.durationMs / 1000));
  const tokens = result.inputTokens + result.outputTokens;
  const out: string[] = [`## ⚖️ Tribunal — ${result.targetLabel}`, ''];

  if (result.status === 'empty') {
    out.push('Nothing to review: the target changes no reviewable files.');
    if (result.filesSkipped > 0)
      out.push(`(${result.filesSkipped} file(s) skipped as noise, generated or binary.)`);
    return out.join('\n');
  }
  if (result.status === 'aborted') {
    out.push('Review cancelled.');
    return out.join('\n');
  }

  out.push(
    `${result.filesReviewed} file(s) reviewed${result.filesSkipped ? `, ${result.filesSkipped} skipped` : ''} · ${seconds}s · ${tokens.toLocaleString('en-US')} tokens${money(result.costUsd)}`,
  );
  const models = [
    result.reviewerModel ? `reviewer ${result.reviewerModel}` : '',
    result.verifierModel ? `verifier ${result.verifierModel}` : '',
  ].filter(Boolean);
  if (models.length > 0) out.push(models.join(' · '));
  out.push('');

  if (result.status === 'failed') {
    out.push(`**Review failed:** ${result.failureReason ?? 'unknown error'}`, '');
    out.push('No claims were judged, so this is not a clean bill of health.');
    return out.join('\n');
  }

  if (result.candidates > 0 || result.rejectedCandidates > 0) {
    out.push(
      `Claims: ${result.candidates} filed → ${verdicts.confirmed} confirmed, ${verdicts.plausible} plausible, ${verdicts.refuted} refuted${verdicts.unjudged ? `, ${verdicts.unjudged} unjudged` : ''}${result.rejectedCandidates ? ` · ${result.rejectedCandidates} rejected without a failure scenario` : ''}${result.anchorFailures ? ` · ${result.anchorFailures} cited code that is not there` : ''}`,
      '',
    );
  }

  if (result.status === 'unverified') {
    out.push(
      `**Not verified:** ${result.failureReason ?? 'no verifier judged the claims'}`,
      '',
      'The reviewer filed the claims below, but no verifier judged them. This is neither a clean review nor a list of confirmed defects:',
      '',
    );
  } else if (visible.length === 0) {
    const hidden = result.findings.length;
    out.push(
      hidden > 0
        ? `No confirmed defects. ${hidden} plausible claim(s) hidden — rerun with \`--plausible\` to list them.`
        : result.unjudged.length > 0
          ? 'No judged claim survived verification; the unjudged ones are listed below.'
          : 'No defects survived verification.',
    );
  } else {
    for (const [i, f] of visible.entries()) out.push(...findingBlock(f, i));
    const rest = result.findings.length - visible.length;
    if (rest > 0) {
      out.push(
        options.showPlausible
          ? `…and ${rest} more in the stored report.`
          : `…and ${rest} more (plausible or over the limit) in the stored report.`,
      );
    }
  }
  if (result.unjudged.length > 0) {
    out.push('', `#### Unjudged claims (${result.unjudged.length})`);
    for (const c of result.unjudged) {
      out.push(
        `- [UNVERIFIED] ${c.severity} — ${c.title} \`${c.file}${c.line ? `:${c.line}` : ''}\`: ${c.failureScenario}`,
      );
    }
  }
  for (const warning of result.warnings) out.push('', `⚠ ${warning}`);
  return out.join('\n');
}
