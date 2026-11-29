import { applyLazyPrompts } from './agent-prompts.js';
import { type AgentDefinition, LIGHT_BUDGET, MEDIUM_BUDGET, TOOLS } from './types.js';

/** Phase 1 · Discovery — map the territory before any work begins. */
export const DISCOVERY_AGENTS: AgentDefinition[] = [
  {
    config: {
      id: 'explore',
      name: 'Explore',
      role: 'explore',
      tools: [...TOOLS.read, ...TOOLS.index],
    },
    budget: MEDIUM_BUDGET,
    capability: {
      phase: 'discovery',
      summary:
        'Maps unfamiliar codebases: entry points, structure, architecture, feature flow (read-only).',
      keywords: [
        'explore',
        'map',
        'understand',
        'where is',
        'how does',
        'codebase',
        'architecture',
        'structure',
        'overview',
        'find file',
        'entry point',
        'orient',
      ],
    },
  },
  {
    config: {
      id: 'search',
      name: 'Search',
      role: 'search',
      tools: [...TOOLS.read, ...TOOLS.index],
    },
    budget: MEDIUM_BUDGET,
    capability: {
      phase: 'discovery',
      summary:
        'Semantic + lexical code search across repos; finds definitions, references, duplicates, ranks by relevance.',
      keywords: [
        'search',
        'find all',
        'references',
        'usages',
        'call sites',
        'grep',
        'locate symbol',
        'duplicate',
        'where used',
        'occurrences',
        'cross-repo',
      ],
    },
  },
  {
    config: {
      id: 'research',
      name: 'Research',
      role: 'research',
      tools: [...TOOLS.research],
    },
    budget: LIGHT_BUDGET,
    capability: {
      phase: 'discovery',
      summary:
        'Technical research and feasibility: compares libraries/approaches, recommends a path with evidence and tradeoffs.',
      keywords: [
        'research',
        'feasibility',
        'compare libraries',
        'which library',
        'best practice',
        'tradeoff',
        'investigate',
        'evaluate approach',
        'should we use',
        'pros and cons',
      ],
    },
  },
  {
    config: {
      id: 'investigator',
      name: 'Investigator',
      role: 'investigator',
      // `fetch` is already in TOOLS.research; the deprecated standalone
      // `read_url_content` tool is not registered (it is an alias of fetch).
      tools: [...TOOLS.research],
    },
    budget: MEDIUM_BUDGET,
    capability: {
      phase: 'discovery',
      summary:
        'General desk research on any non-technical topic: products, prices, markets, rules, events — sourced and dated.',
      keywords: [
        'investigator',
        'desk research',
        'look up',
        'find out',
        'fact-check',
        'fact check',
        'market research',
        'compare prices',
        'price comparison',
        'product comparison',
        'regulations',
        'current events',
      ],
    },
  },
];

/**
 * Resolve each role brief from disk on first read rather than at module load.
 * These arrays are exported in their own right, so the accessor belongs on the
 * raw definitions — `assignSkillsToAgents` copies it by descriptor.
 */
applyLazyPrompts(DISCOVERY_AGENTS);
