import type { RoleKnowledgeManifest } from './project-agent-identity-types.js';

export const BUILT_IN_KNOWLEDGE_MANIFESTS: Record<string, RoleKnowledgeManifest> = {
  android: {
    role: 'android',
    // Only machine-readable JSON registries belong in liveQueries. Android
    // release/API data has no JSON registry endpoint, so those checks stay as
    // checklist prose below.
    liveQueries: {
      kotlin: {
        registry: 'https://registry.npmjs.org/kotlin/latest',
        key: 'version',
        description: 'Kotlin latest stable',
      },
    },
    checklist: [
      'Current Android Gradle Plugin version (8.x+)',
      'Current Kotlin version (2.x+)',
      'Current compileSdk / targetSdk (≥ 34, check Play Store policy)',
      'Current Jetpack Compose stable version',
      'All third-party dependencies are at latest compatible minor',
    ],
    verifyThreshold: 0.5,
  },
  frontend: {
    role: 'frontend',
    liveQueries: {
      react: {
        registry: 'https://registry.npmjs.org/react/latest',
        key: 'version',
        description: 'React latest stable',
      },
      nextjs: {
        registry: 'https://registry.npmjs.org/next/latest',
        key: 'version',
        description: 'Next.js latest stable',
      },
    },
    checklist: [
      'Current React version (pinned in package.json)',
      'Current Next.js / Vite / framework version',
      'Node.js runtime version (project .nvmrc or engines)',
      'All devDependencies are at latest compatible versions',
      'Browser compatibility targets from browserslist',
    ],
    verifyThreshold: 0.5,
  },
  executor: {
    role: 'executor',
    liveQueries: {
      node: {
        registry: 'https://registry.npmjs.org/node/latest',
        key: 'version',
        description: 'Node.js latest release',
      },
    },
    checklist: [
      'Node.js version from .nvmrc or package.engines',
      'TypeScript version from package.json',
      'Package manager (Bun from .bun-version / bun.lock, or packageManager in package.json)',
      'Current toolchain: esbuild, vitest, etc.',
    ],
    verifyThreshold: 0.6,
  },
  'tech-stack': {
    role: 'tech-stack',
    liveQueries: {
      typescript: {
        registry: 'https://registry.npmjs.org/typescript/latest',
        key: 'version',
        description: 'TypeScript latest stable',
      },
      bun: {
        registry: 'https://registry.npmjs.org/bun/latest',
        key: 'version',
        description: 'Bun latest stable release',
      },
    },
    checklist: [
      'TypeScript version from package.json (and whether a newer major line is stable)',
      'Package manager version (.bun-version / bun.lock / packageManager field)',
      'Node.js runtime version from .nvmrc or package.engines',
      'Framework and build-tool majors in play (react, vite, esbuild, vitest)',
      'Recommendations match the declared engines ranges of the project',
    ],
    verifyThreshold: 0.5,
  },
  dependency: {
    role: 'dependency',
    // The artifact under review varies per task, so there is no fixed registry
    // endpoint — per the android doctrine above, only fixed machine-readable
    // endpoints belong in liveQueries. Verification here is procedural.
    liveQueries: {},
    checklist: [
      'Requested versions satisfy the declared package.engines ranges',
      'Latest published minor/patch of each touched dependency (query the live registry for that specific package)',
      'Lockfile stays consistent with the manifest after edits',
      'Peer-dependency conflicts for the added or upgraded package',
      'Known CVEs on the touched versions (npm audit / OSV)',
    ],
    verifyThreshold: 0.5,
  },
  backend: {
    role: 'backend',
    liveQueries: {
      node: {
        registry: 'https://registry.npmjs.org/node/latest',
        key: 'version',
        description: 'Node.js latest release',
      },
    },
    checklist: [
      'Runtime version from .nvmrc or package.engines (and whether it matches production)',
      'Framework majors in play (fastify, hono, nestjs, express) against their current stable',
      'Database migration tool state — pending migrations, schema drift',
      'Queue/cache infrastructure client versions (redis, rabbitmq, kafka)',
      'API contracts stay backward-compatible for in-flight consumers',
    ],
    verifyThreshold: 0.6,
  },
};
