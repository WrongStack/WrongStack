import type { RoleDispatcherSignal } from './types.js';

/**
 * Sibling contrasts for the high-traffic roles that predate the wave-1/2/3/4
 * rationale blocks. The catalog has a one-line `summary` for each of them, but
 * a summary alone cannot separate roles whose keywords overlap — and those are
 * exactly the tasks that reach the LLM classifier. `differentiatesFrom` is the
 * one line that lets the classifier choose `devops` over `tech-stack` or
 * `verifier` over `test` when both look plausible.
 *
 * Missing roles keep the historical behaviour (summary only). Wave roles carry
 * their own authored rationale on their definitions and are never overwritten.
 * `signals` entries are copied from the role's own keywords so the dispatcher's
 * "signals are reachable" contract holds for these too.
 */
export const ROLE_DIFFERENTIATORS: Readonly<Record<string, RoleDispatcherSignal>> = {
  executor: {
    rationale: 'Implements a bounded change end to end when no specialist owns the deliverable.',
    signals: ['implement', 'write code', 'apply change'],
    differentiatesFrom:
      'Executes general implementation work; specialist builders own a named surface (api, database, frontend) and reviewers do not edit.',
  },
  document: {
    rationale: 'Writes prose deliverables — READMEs, guides, reports — from existing facts.',
    signals: ['documentation', 'readme', 'guide'],
    differentiatesFrom:
      'Produces written documentation; writer handles non-technical prose and document keeps code-adjacent docs current.',
  },
  explore: {
    rationale: 'Maps an unfamiliar codebase read-only: entry points, structure, feature flow.',
    signals: ['explore', 'codebase', 'architecture'],
    differentiatesFrom:
      'Answers where code lives and how it fits together; search finds exact references and researcher evaluates external options.',
  },
  'audit-log': {
    rationale:
      'Analyses session logs, event streams and traces for patterns and operational insight.',
    signals: ['audit', 'logs', 'cost analysis'],
    differentiatesFrom:
      'Reads historical operational records; tracer observes one live execution path and debugger isolates one failure.',
  },
  test: {
    rationale: 'Adds and maintains unit and integration tests plus coverage for a known contract.',
    signals: ['unit test', 'integration test', 'coverage'],
    differentiatesFrom:
      'Writes fast deterministic tests against a contract; e2e drives a browser journey and verifier runs existing checks to prove a result.',
  },
  'tech-stack': {
    rationale: 'Tracks dependency versions, registry data and safe upgrades from known manifests.',
    signals: ['version', 'dependency', 'upgrade'],
    differentiatesFrom:
      'Owns version/registry facts for installed packages; dependency handles CVEs and install mechanics, devops owns the CI pipeline that consumes them.',
  },
  reviewer: {
    rationale:
      'Delivers an independent second opinion on a plan, finding or architecture decision.',
    signals: ['independent review', 'second opinion', 'cross check'],
    differentiatesFrom:
      "Judges another agent's work without owning it; code-reviewer inspects a concrete diff and quality-gate runs the repair loop.",
  },
  accessibility: {
    rationale:
      'Audits and fixes accessibility against WCAG, ARIA and keyboard/screen-reader behaviour.',
    signals: ['wcag', 'aria', 'screen reader'],
    differentiatesFrom:
      'Owns accessibility standards; designer owns visual/interaction design and frontend implements the resulting components.',
  },
  debugger: {
    rationale: 'Finds the root cause of a concrete failure: crash, error, wrong behaviour.',
    signals: ['root cause', 'crash', 'not working'],
    differentiatesFrom:
      'Diagnoses a single observed failure; bug-hunter scans broadly for latent defects and tracer follows a healthy execution path.',
  },
  e2e: {
    rationale: 'Builds and runs browser-level end-to-end journeys that exercise a user flow.',
    signals: ['end to end', 'user journey', 'playwright'],
    differentiatesFrom:
      'Drives a real browser through a flow; test covers unit/integration boundaries and browser inspects page state during automation.',
  },
  architect: {
    rationale: 'Decides module boundaries, interfaces and system shape before code is written.',
    signals: ['module boundaries', 'data flow', 'system design'],
    differentiatesFrom:
      'Owns structural decisions; designer owns user-facing interaction and refactor-planner sequences changes to existing structure.',
  },
  'code-reviewer': {
    rationale: 'Reviews a concrete diff or PR for correctness, conventions and regressions.',
    signals: ['code review', 'review diff', 'review pr'],
    differentiatesFrom:
      'Reviews actual changed code; reviewer judges plans and findings, security-reviewer narrows to exploitability and compliance.',
  },
  search: {
    rationale: 'Locates exact references, usages and call sites of a named symbol.',
    signals: ['find all', 'references', 'call sites'],
    differentiatesFrom:
      'Finds precise textual/indexed references; explore maps unfamiliar structure and codebase-context relates a task to files.',
  },
  verifier: {
    rationale: 'Runs existing checks and proves a result is green before it is accepted.',
    signals: ['verify', 'quality gate', 'run checks'],
    differentiatesFrom:
      'Executes and judges verification evidence; test authors new tests and quality-gate drives an implementer/reviewer repair loop.',
  },
  'bug-hunter': {
    rationale:
      'Scans a scope for latent defects, smells and risky patterns, not one reported failure.',
    signals: ['code smell', 'anti-pattern', 'race condition'],
    differentiatesFrom:
      'Hunts many potential defects in a scope; debugger chases one concrete symptom and security-scanner restricts to security classes.',
  },
  backend: {
    rationale: 'Implements server-side business logic, handlers, queues and caching.',
    signals: ['backend', 'server', 'handler'],
    differentiatesFrom:
      'Owns server-side behaviour; api defines the external contract, database owns storage and frontend owns the client.',
  },
  api: {
    rationale: 'Designs and implements the external REST/GraphQL contract and its schemas.',
    signals: ['rest', 'graphql', 'endpoint'],
    differentiatesFrom:
      'Owns the public request/response contract; backend implements the logic behind it and database owns persistence.',
  },
  database: {
    rationale: 'Owns schema design, queries, indexes and reversible data migrations.',
    signals: ['schema', 'sql', 'migration'],
    differentiatesFrom:
      'Owns persistent data shape and safe migrations; backend uses the schema and devops owns the deployment around it.',
  },
  frontend: {
    rationale: 'Implements client-side components, state and styling for a defined UI.',
    signals: ['frontend', 'component', 'client state'],
    differentiatesFrom:
      'Builds UI implementation; designer decides the interaction and accessibility audits whether it is usable.',
  },
  devops: {
    rationale: 'Owns CI/CD pipelines, containers and deployment/reliability plumbing.',
    signals: ['ci', 'pipeline', 'docker'],
    differentiatesFrom:
      'Owns build and delivery infrastructure; tech-stack tracks package versions and sysadmin handles host-level operations.',
  },
  dependency: {
    rationale: 'Manages installed dependencies, CVE exposure and upgrade mechanics.',
    signals: ['dependencies', 'cve', 'vulnerability scan'],
    differentiatesFrom:
      'Handles dependency installation and advisories; tech-stack answers what version is current and security-scanner assesses exploitability.',
  },
  research: {
    rationale: 'Compares external libraries, approaches and trade-offs within a technical scope.',
    signals: ['compare libraries', 'feasibility', 'tradeoff'],
    differentiatesFrom:
      'Evaluates technical options from current sources; investigator does non-technical desk research and explore inspects this codebase.',
  },
  investigator: {
    rationale: 'Runs non-technical desk research: facts, prices, rules and dated sources.',
    signals: ['fact-check', 'market research', 'look up'],
    differentiatesFrom:
      'Answers general real-world questions with sources; research compares technical options and writer turns findings into prose.',
  },
  writer: {
    rationale: 'Produces polished non-technical prose: reports, articles, letters and proposals.',
    signals: ['write a report', 'cover letter', 'proofread'],
    differentiatesFrom:
      'Writes human-facing prose; document maintains code-adjacent docs and translator converts existing text between languages.',
  },
  translator: {
    rationale: 'Translates and reviews existing text across languages with locale fidelity.',
    signals: ['translate document', 'bilingual', 'review translation'],
    differentiatesFrom:
      'Converts existing content between languages; i18n adapts UI strings and locale behaviour inside the product.',
  },
  sysadmin: {
    rationale: 'Handles host-level operations: services, scheduled jobs, disk and OS tooling.',
    signals: ['system administration', 'windows service', 'disk space'],
    differentiatesFrom:
      'Operates the machine and its services; devops owns CI/CD pipelines and platform-engineer owns cluster infrastructure.',
  },
  git: {
    rationale: 'Performs scoped Git operations: commits, branches, merges and conflict resolution.',
    signals: ['commit', 'branch', 'rebase'],
    differentiatesFrom:
      'Owns repository history operations; release owns version/tag/publish policy and worktree owns isolation.',
  },
  release: {
    rationale: 'Cuts a release: version, changelog, tag and publication checks.',
    signals: ['semver', 'changelog', 'publish'],
    differentiatesFrom:
      'Owns release policy and publication; git performs the underlying history operations and verifier proves the build is green.',
  },
  i18n: {
    rationale: 'Adds locales and adapts UI strings, pluralisation and RTL behaviour in-product.',
    signals: ['internationalization', 'locale', 'rtl'],
    differentiatesFrom:
      'Implements product-localisation mechanics; translator converts text and writer authors the source prose.',
  },
  performance: {
    rationale: 'Profiles and removes latency, throughput and allocation bottlenecks.',
    signals: ['bottleneck', 'benchmark', 'latency'],
    differentiatesFrom:
      'Finds and fixes measured slowness; tracer shows execution order and observability instruments long-term signals.',
  },
  tracer: {
    rationale: 'Instruments and follows one execution path to explain runtime call order.',
    signals: ['execution path', 'call order', 'observe behavior'],
    differentiatesFrom:
      'Explains what happens at runtime in order; debugger targets a failure and audit-log analyses aggregate historical traces.',
  },
  'security-scanner': {
    rationale: 'Scans code, config and dependencies for exploitable security classes.',
    signals: ['vulnerability', 'secret', 'injection'],
    differentiatesFrom:
      'Produces candidate security findings with reachability evidence; security-reviewer judges a change and bug-hunter covers non-security defects.',
  },
  'security-reviewer': {
    rationale: 'Reviews a change for exploitability, authz boundaries and data exposure.',
    signals: ['security review', 'owasp', 'xss'],
    differentiatesFrom:
      'Assesses a specific change against security contracts; security-scanner scans broad scopes and compliance maps to regulatory duties.',
  },
  compliance: {
    rationale: 'Maps code and data handling to licences, privacy and regulatory obligations.',
    signals: ['license', 'gdpr', 'data retention'],
    differentiatesFrom:
      'Checks regulatory and licence duties; security-reviewer checks exploitability and privacy-engineer designs privacy controls.',
  },
  designer: {
    rationale: 'Shapes user-facing interaction, layout and design-system decisions.',
    signals: ['ux', 'wireframe', 'interaction'],
    differentiatesFrom:
      'Decides how a feature should look and behave; frontend implements it and accessibility verifies it meets WCAG.',
  },
};
