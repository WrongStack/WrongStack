import { defineLazyAgentPrompt } from './agent-prompts.js';
import { type AgentDefinition, LIGHT_BUDGET, TOOLS } from './types.js';

/**
 * Phase 3 · Tech Stack — dependency version watchdog.
 *
 * Intended to be triggered when package manifests (package.json, go.mod, etc.)
 * are created or edited: detect the ecosystem, look up latest versions from
 * registries, and warn the agent that last touched the file (or broadcast if
 * unknown). NOTE: no production host currently wires that trigger and the
 * definition is deliberately outside `ALL_AGENT_DEFINITIONS`, so this role is
 * not dispatcher-reachable. Keep it here as the watchdog brief, not as an
 * available fleet role.
 *
 * Tools: read (manifests), fetch (registry APIs), mailbox (send warnings).
 */
export const TECHSTACK_AGENTS: AgentDefinition[] = [
  {
    // The only definition whose prompt file name differs from its role, and the
    // only phase array `index.ts` does NOT fold into `ALL_AGENT_DEFINITIONS` —
    // so it never passes through `assignSkillsToAgents`, where every catalog
    // role gets its lazy prompt accessor. It installs its own, naming the
    // watchdog brief explicitly: role `tech-stack` is the single-shot validator
    // in the catalog proper, and the two prompts must stay distinct.
    config: defineLazyAgentPrompt(
      {
        id: 'tech-stack',
        name: 'TechStack',
        role: 'tech-stack',
        tools: [...TOOLS.read, 'fetch', 'mailbox'],
      },
      'tech-stack-watchdog',
    ),
    budget: LIGHT_BUDGET,
    capability: {
      phase: 'build',
      summary:
        'Dependency version watchdog: monitors package manifests, looks up latest versions from registries, and warns authors about outdated packages.',
      keywords: [
        'tech-stack',
        'dependency',
        'version',
        'outdated',
        'package.json',
        'go.mod',
        'cargo.toml',
        'registry',
        'npm',
        'pypi',
        'crates',
      ],
    },
  },
];
