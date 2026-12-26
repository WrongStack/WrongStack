import { toCycloneDX, toSpdx } from '../sbom.js';
import type { Snapshot } from '../types.js';

export type ReportFormat = 'md' | 'json' | 'spdx' | 'cyclonedx';

function cell(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').replace(/[\\|`*[\]<>]/g, '\\$&');
}

export function generateReport(snapshot: Snapshot, format: ReportFormat = 'md'): string {
  if (format === 'json') return JSON.stringify(snapshot, null, 2);
  if (format === 'spdx') return JSON.stringify(toSpdx(snapshot), null, 2);
  if (format === 'cyclonedx') return JSON.stringify(toCycloneDX(snapshot), null, 2);
  const counts = new Map<string, number>();
  const byId = new Map(snapshot.dependencies.map((dep) => [dep.id, dep]));
  let registry = 0,
    checked = 0,
    resolved = 0,
    licensed = 0;
  for (const dep of snapshot.dependencies) {
    counts.set(dep.workspaceId, (counts.get(dep.workspaceId) ?? 0) + 1);
    if (dep.registryOutcome === 'available') registry++;
    if (dep.advisory === 'clear' || dep.advisory === 'affected') checked++;
    if (dep.locked || dep.installed) resolved++;
    if (dep.license?.trim()) licensed++;
  }
  const lines = [
    '# TechStack Report',
    '',
    `**Generated:** ${snapshot.createdAt}`,
    `**Target:** ${snapshot.targetRoot}`,
    `**Fingerprint:** ${snapshot.fingerprint}`,
    `**Workspaces:** ${snapshot.workspaces.length}`,
    `**Dependencies:** ${snapshot.dependencies.length}`,
    `**Findings:** ${snapshot.findings.length}`,
    `**Coverage:** ${snapshot.coverage}`,
    `**Depth:** ${snapshot.depth ?? 'not recorded'} · Policy: ${snapshot.policy?.state ?? 'not recorded'} · Research: ${snapshot.researchOutcome ?? 'not run'}`,
    `Resolved: ${resolved} · Registry: ${registry} · Licenses: ${licensed} · OSV checked: ${checked} · Unchecked: ${snapshot.dependencies.length - checked}`,
    ...(snapshot.diagnostics ?? []).map((d) => `- ${cell(d)}`),
    '',
  ];
  if (snapshot.workspaces.length > 0) {
    lines.push(
      '## Workspaces',
      '',
      '| Workspace | Ecosystem | Coverage | Deps |',
      '|---|---|---|---|',
    );
    for (const workspace of snapshot.workspaces) {
      const count = counts.get(workspace.id) ?? 0;
      lines.push(
        `| ${cell(workspace.relativeRoot)} | ${workspace.ecosystem} | ${workspace.coverage} | ${count} |`,
      );
    }
    lines.push('');
  }
  if (snapshot.findings.length > 0) {
    lines.push('## Findings', '');
    const bySeverity = new Map<string, Snapshot['findings'][number][]>();
    for (const finding of snapshot.findings) {
      const bucket = bySeverity.get(finding.severity);
      if (bucket) bucket.push(finding);
      else bySeverity.set(finding.severity, [finding]);
    }
    for (const severity of ['critical', 'high', 'medium', 'low', 'info']) {
      const findings = bySeverity.get(severity);
      if (!findings?.length) continue;
      lines.push(
        `### ${severity.charAt(0).toUpperCase() + severity.slice(1)} (${findings.length})`,
        '',
      );
      for (const finding of findings) {
        const dependency = byId.get(finding.dependencyId);
        lines.push(
          `- **${cell(dependency?.name ?? finding.dependencyId)}** — ${finding.type} — ${cell(finding.rationale)} (${finding.origin ?? 'analysis'}, ${Math.round(finding.confidence * 100)}%)`,
        );
      }
      lines.push('');
    }
  }
  if (snapshot.dependencies.length > 0) {
    lines.push(
      '## Dependencies',
      '',
      '| Name | Ecosystem | Status | Locked | Latest |',
      '|---|---|---|---|---|',
    );
    for (const dependency of snapshot.dependencies) {
      lines.push(
        `| ${cell(dependency.name)} | ${dependency.ecosystem} | ${dependency.status} | ${cell(dependency.locked ?? dependency.installed ?? '—')} | ${cell(dependency.latestStable ?? '—')} |`,
      );
    }
  }
  return lines.join('\n');
}
