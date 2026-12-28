/** Explicit role IDs still resolve through the catalog, including its lazy prompt,
 * tool allowlist, model routing, project learning and per-role budget. */
export const ESSENTIAL_ROLES = [
  'explore',
  'research',
  'planner',
  'architect',
  'critic',
  'refactor-planner',
  'executor',
  'debugger',
  'test',
  'document',
  'verifier',
  'reviewer',
  'code-reviewer',
  'security-reviewer',
  'bug-hunter',
  'e2e',
  'browser',
  'git',
  'devops',
  'memory-curator',
] as const;

const specialists = {
  search: ['codebase-navigation'],
  investigator: ['research-web'],
  analyst: ['codebase-navigation'],
  'distributed-systems': ['api-design'],
  'fleet-coordinator': ['multi-agent'],
  refactor: ['refactor-planner'],
  simplifier: ['code-quality'],
  migration: ['tech-stack'],
  tracer: ['observability'],
  desktop: ['testing'],
  concurrency: ['testing'],
  'platform-engineer': ['ci-cd'],
  'resilience-engineer': ['observability'],
  performance: ['observability'],
  observability: ['observability'],
  backend: ['api-design'],
  api: ['api-design'],
  database: ['database-development'],
  auth: ['authentication-sessions'],
  data: ['database-development'],
  payments: ['payments-webhooks'],
  messaging: ['queues-jobs'],
  realtime: ['realtime-systems'],
  storage: ['storage-uploads'],
  'search-relevance': ['testing'],
  'ml-engineer': ['testing'],
  'data-governance': ['data-governance'],
  'privacy-engineer': ['data-governance'],
  frontend: ['accessibility'],
  designer: ['interaction-design'],
  i18n: ['i18n-localization'],
  uml: ['codebase-navigation'],
  'threat-modeler': ['discernment-nudge'],
  'secure-coding-coach': ['output-standards'],
  compliance: ['data-governance'],
  'compliance-auditor': ['audit-log'],
  'chaos-engineer': ['observability'],
  chaos: ['testing'],
  'audit-log': ['audit-log'],
  writer: ['doc-coauthoring'],
  translator: ['output-standards'],
  prompt: ['prompt-engineering'],
  'skill-manage': ['skill-creator'],
  release: ['git-flow'],
  dependency: ['tech-stack'],
  'tech-stack': ['tech-stack'],
  'plugin-author': ['plugin-author'],
  'tool-author': ['typescript-strict'],
  'self-improving': ['audit-log'],
  cost: ['audit-log'],
} as const;

/** Explicit only: constrained deliverables, not additional automatic candidates. */
const redesigned = {
  android: ['kotlin-android'],
  ios: ['swift-ios'],
  accessibility: ['accessibility-review'],
  vision: ['design-to-code'],
  context: ['output-standards'],
  'prompt-evaluator': ['prompt-engineering'],
  'benchmark-engineer': ['discernment-nudge'],
  sysadmin: ['incident-response'],
  'security-scanner': ['output-standards'],
} as const;

export const PROFILE_SKILLS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  ...specialists,
  ...redesigned,
});

for (const names of Object.values(PROFILE_SKILLS)) Object.freeze(names);

export function requiredProfileSkills(role?: string): readonly string[] {
  return role && Object.hasOwn(PROFILE_SKILLS, role) ? (PROFILE_SKILLS[role] ?? []) : [];
}

export function rosterPlacement(role: string) {
  if (Object.hasOwn(redesigned, role)) return 'redesigned';
  if (Object.hasOwn(specialists, role)) return 'specialist';
  return ESSENTIAL_ROLES.some((id) => id === role) ? 'essential' : undefined;
}
