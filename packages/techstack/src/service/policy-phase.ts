import { createHash } from 'node:crypto';
import { parseRange, resolveDependencies, satisfiesRange } from '../policy/resolver.js';
import { loadRulebook, type Rulebook } from '../policy/rulebook.js';
import type { Finding, Snapshot } from '../types.js';

function within(version: string, range: string): boolean {
  try {
    return satisfiesRange(version, parseRange(range));
  } catch {
    return false;
  }
}

/** Apply identity rules even offline. Never substitute a registry release for an observed version. */
export async function applyProjectPolicy(snapshot: Snapshot): Promise<Snapshot> {
  const loaded = await loadRulebook(snapshot.targetRoot);
  if (loaded.kind === 'absent') return { ...snapshot, policy: { state: 'absent' } };
  if (loaded.kind === 'malformed')
    return {
      ...snapshot,
      policy: { state: 'malformed', source: loaded.source },
      coverage: 'partial',
      diagnostics: [...(snapshot.diagnostics ?? []), ...loaded.errors.map((e) => `Rulebook: ${e}`)],
    };
  const now = new Date();
  const resolutions = resolveDependencies(snapshot.dependencies, loaded.rulebook, now);
  const findings: Finding[] = [...snapshot.findings];
  const dependencies = snapshot.dependencies.map((dep, i) => {
    const resolution = resolutions[i];
    if (!resolution || dep.sourceType !== 'registry') return dep;
    const { banned, pinned, deferred, preferred } = resolution.selectorHits;
    const constraints: string[] = [];
    const notices: string[] = [];
    const active = banned.filter((ban) => !ban.since || Date.parse(ban.since) <= now.getTime());
    for (const ban of banned)
      if (!active.includes(ban)) notices.push(`Banned from ${ban.since}: ${ban.reason}`);
    for (const ban of active)
      constraints.push(
        `Banned: ${ban.reason}${ban.replacement ? `; review ${ban.replacement.ecosystem}:${ban.replacement.name}` : ''}`,
      );
    const current = dep.locked ?? dep.installed;
    const target = dep.correctiveVersion ?? dep.resolvable ?? dep.wanted ?? dep.latestStable;
    for (const pin of pinned) {
      const message = `Pin ${pin.max}: ${pin.reason}`;
      if (!current || !within(current, pin.max) || (target && !within(target, pin.max)))
        constraints.push(message);
      else notices.push(message);
    }
    for (const defer of deferred)
      if (Date.parse(defer.until) > now.getTime())
        constraints.push(`Deferred until ${defer.until}: ${defer.reason}`);
      else notices.push(`Deferral ended ${defer.until}: ${defer.reason}`);
    for (const prefer of preferred) notices.push(`Preferred: ${prefer.context}`);
    if (!constraints.length && !notices.length) return dep;
    const rationale = [...constraints, ...notices].join('; ');
    findings.push({
      origin: 'policy',
      id: `policy-${dep.id}`,
      dependencyId: dep.id,
      type: 'investigate',
      severity: active.length ? 'high' : constraints.length ? 'medium' : 'info',
      action: constraints.length ? 'investigate' : 'none',
      confidence: 1,
      rationale,
      evidence: [
        {
          kind: 'manifest',
          source: loaded.source,
          retrievedAt: now.toISOString(),
          detail: rationale,
        },
      ],
    });
    return constraints.length ? { ...dep, policyBlock: constraints.join('; ') } : dep;
  });
  return {
    ...snapshot,
    dependencies,
    findings,
    policy: {
      state: 'loaded',
      source: loaded.source,
      digest: policyDigest(loaded.rulebook),
    },
  };
}

export function policyDigest(rulebook: Rulebook): string {
  return createHash('sha256').update(JSON.stringify(rulebook)).digest('hex');
}
