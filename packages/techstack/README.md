# @wrongstack/techstack

TechStack inventories project dependencies and prepares evidence, reports and explicitly reviewed remediation plans. Analysis never installs packages.

```ts
import {TechStackEngine, TechStackStore, generateUpgradePlan} from '@wrongstack/techstack';

const store = new TechStackStore({projectSlug: 'example', dbPath: ':memory:'});
try {
  const engine = new TechStackEngine(store);
  const {snapshot} = await engine.analyze('example', {
    targetRoot: process.cwd(), depth: 'inventory', includeTransitive: true,
  });
  console.log(engine.generateReport(snapshot, 'md'));
  console.log(generateUpgradePlan(snapshot).summary);
} finally {
  store.close();
}
```

## Evidence and limits

- `inventory` reads local files and project policy. `enrich` also sends eligible registry names and versioned package URLs to public registries and OSV. Use inventory for private projects that must stay offline. `full` (default) adds optional search and model research through the host-supplied researcher. Native audits are separate, explicitly invoked operations.
- npm (package-lock, pnpm, Yarn and Bun), Python (requirements, pyproject, Pipfile, Poetry and uv), Cargo, Go modules, NuGet, Composer and pub have registry support. Maven, Gradle, RubyGems, Swift and Mix are partial. Conan and vcpkg are best-effort inventory. `includeTransitive` depends on the adapter and lockfile. Parent edges are reported only where known, including package-lock v2/v3 installs. No edges does not prove a component has no dependencies.
- `coverage` describes inventory, not whether every online check ran. Use `depth`, `diagnostics`, `registryOutcome`, `advisory`, `policy` and `researchOutcome` for completeness. A primary status is not the complete list of findings. `unchecked` and `failed` are not negative advisory results. Old records can lack these fields. A requested range is not evidence of an installed version.
- Transitive packages are included by default (`includeTransitive: false` turns that off). Workspaces that share a lockfile list only the transitive packages their direct dependencies reach; a locked package no known edge reaches is listed once. Findings about transitive packages cover defects, not newer versions.
- The store keeps the newest 100 snapshots of a project, and those whose report is still to be delivered.
- `analyze` publishes a snapshot, completed job and optional delivery together. A failed or cancelled run does not publish intermediate inventory. A successful inventory-only run is a valid new snapshot. Delivery retries require receiver deduplication by session and report. Idle drains recover claims after five minutes and failed attempts after one minute, up to three attempts.
- Research findings are explanatory, never executable. The host chooses the model and owns research cache use. Findings reference candidate IDs within a research cluster. Legacy package-name responses must be unambiguous.

## Policy and remediation

Place a version 1 JSON rulebook at `.wrongstack/techstack.rulebook.json` under the analysis root. Example:

```json
{"schemaVersion":"1","pinned":[{"selector":{"ecosystem":"npm","name":"example"},"max":"<3","reason":"Runtime support"}]}
```

Use `RULEBOOK_JSON_SCHEMA` for editor assistance and `validateRulebook` for runtime checks. Invalid policy requires review. Bans, pins and active deferrals restrict operations; preferences are informational. A newer release does not establish that it fixes a particular advisory. Missing targets, aliases and transitive dependencies require review. `applyPlan` defaults to dry-run. Real execution requires a host executor and explicit item approval. Items with `executable: false` are never run; Python upgrades are among them, because pip does not edit the project's files. Reanalyze after manifest, lockfile or policy changes.

Reports: `md`, `json`, `spdx` (2.3) and `cyclonedx` (1.5). License metadata is a review signal, not a legal conclusion. The inventory fingerprint format changed to `ts-v2-`; historical records remain readable.

## Relationships, corrections and health

With transitive inventory enabled, explicit parent references are collected from npm package locks, pnpm, Yarn Classic/Berry, Bun text locks, Cargo, Poetry, uv, Composer, RubyGems, NuGet and Hex. A missing edge is not proof of a direct dependency. Transitive plan items name the observed parents for review, not an instruction to install the child. Version-only files such as go.sum and Package.resolved cannot establish a full graph.

Corrective targets require a published candidate, matching package-specific closed OSV intervals for every reported advisory, a supported declaration and a same-major stable release. The built-in catalogs use npm, PyPI, crates.io, Packagist, Go proxy, NuGet, pub.dev, RubyGems, Hex and Maven Central (Maven and Gradle). For Go, NuGet, Hex and JVM packages, the detail pass considers up to eight stable releases from the first fix threshold. Unlisted, unsupported or insufficiently documented versions may leave no recommendation.

Pass exact target versions to `analyze` or `enrich` via `runtimes` (for example `{node: '22.14.0', python: '3.12.2', java: '21'}`). Unknown required runtimes fail closed. NuGet requires matching framework evidence. Without `runtimes`, `analyze` reads the Node version the project declares (`.nvmrc`, `.node-version`, `volta.node`, or the oldest version `engines.node` accepts). The target is not inferred from the host. Hosts can supply trusted `releaseCatalogs` keyed by workspace ID then `ecosystem:name`, containing published versions with `requires`, `frameworks` and dependency declarations. For Swift and C++ source distributions, also supply `sourceAssessments` keyed by dependency ID with the observed version, normalized constraint, fix thresholds and provenance. Those suggestions are never executable. Git basenames and versionless manifests alone cannot identify published releases.

`parentCorrections` records published direct-parent releases with an exact dependency pin to a published, compatible child meeting all known fix thresholds. A permissive range, missing metadata, indirect ancestor or another workspace is not proof. This verifies individual edges, not an entire project solve. Transitive actions remain review-only. Check all paths before accepting a change. Binary bun.lockb and version-only files are not graph sources.

WebUI → TechStack → Trends separates instance checks from open package histories. Gaps are not clearance. Inventory changes compare consecutive full inventories, by package and workspace. Missing license evidence does not establish a license change.

### Optional native verification

`analyze({ verifyWithNpm: true })` does this for npm projects with a `package-lock.json`: it takes Node and npm from the PATH of the host (never from inside the project), reads the needed registry documents, and checks the proposals. Without Node 26 or later, npm or the documents, the proposals stay unverified and the analysis still completes. The WebUI, the desktop app and `/techstack --plan` use it.

For other package managers, or to supply the inputs yourself:

Use `verifyParentUpgrades(snapshot, options, signal)` or pass `nativeResolution: options` and `includeTransitive: true` to `analyze` at enrich/full depth. Only a trusted host supplies these options. Set `nodePath` to an absolute Node 26 executable, `npmRoot` to the absolute npm installation containing `node_modules/@npmcli/arborist`, `scratchRoot` to an existing private directory outside the analyzed project, and `packuments` to a Map of package names to full npm registry documents for releases required by the solve. Never take tool paths from project configuration. Missing offline metadata is not fetched.

Each candidate uses an independent copy of the root manifest and npm v2/v3 lockfile. Arborist builds the ideal tree in memory under Node permissions, without network, writes, scripts, or installation. The result on `parentCorrections[].resolution` is `verified` only when the original edge matches, the proposed parent is selected, all dependency edges resolve and every copy of the affected child matches the proposed fix. An optional peer that is not installed is not a missing edge. `other-versions` is not proof of a remaining advisory; it means another version needs assessment. Missing inputs or failed solves are `unverified`; unsupported layouts and exhausted candidate limits are distinguished. Default limits: four solves and ten seconds per solve (`maxCandidates`, `timeoutMs`; hard caps 16 and 15 seconds). npm workspaces with explicit paths or terminal `*` patterns are enumerated independently of the snapshot. Project configuration and overrides are not modeled. This verifies dependency resolution for the configured runtime, not application compatibility or absence of unrelated advisories. It never grants approval to apply changes.

For pnpm, Yarn Classic/Berry and Bun text locks also supply `sandbox: { dockerPath, image, tools, archives }`. Use a trusted local Docker CLI absolute path, immutable local Linux Node 26 image ID (`sha256:…`, npm under `/usr/local/lib/node_modules`), and absolute paths to trusted Linux manager tarballs under `tools`. Provide `archives` as a Map from `name@version` to package tarball bytes (64 MiB total). Input metadata and archives travel over stdin, not via a project mount. A network-disabled container serves them over internal loopback, replays the frozen lock and materializes an independent candidate tree in tmpfs with lifecycle scripts disabled. The verifier checks resolved dependencies, dev roots, peers, optional edges and every affected copy. Missing edges, unsupported ranges, divergent versions and stale inputs cannot certify a fix. Container timeout: 20s by default, 30s maximum. Results apply to Linux and Yarn Berry node-modules linking, not PnP. No verification grants install permission.

For real integration tests set `TECHSTACK_DOCKER` to the Docker executable, `TECHSTACK_IMAGE` to the local image ID and `TECHSTACK_TOOLS` to a directory of verified npm distribution archives named `pnpm-native.tgz` (@pnpm/exe.linux-x64 12.0.0), `yarn.tgz` (yarn 1.22.22), `berry.tgz` (@yarnpkg/cli-dist 4.19.0), `bun.tgz` (@oven/bun-linux-x64 1.5.0). Run `bun --bun run vitest run tests/native-resolution.test.ts --maxWorkers=1` from this package. The default suite also tests workspace enumeration, stale results and failed clients without Docker.

## Reproducible checks

- `bun run check:sbom` downloads digest-pinned official SPDX 2.3 and CycloneDX 1.5 JSON schemas and validates serialized empty and linked examples and negative controls. Requires network access and existing monorepo development dependencies.
- `bun run benchmark` uses local generated Python requirements, no remote enrichment, a warm-up inventory and three timed samples per size. It reports median milliseconds for parsing, Markdown, both SBOMs together and two-snapshot history, plus snapshot bytes and cumulative process peak RSS. The table is one Windows x64 Bun 1.4.4 run, not a latency guarantee.

| Dependencies | Inventory before (ms) | Indexed inventory (ms) | Markdown (ms) | SBOMs (ms) | History (ms) |
|---:|---:|---:|---:|---:|---:|
| 50 | 1.15 | 0.85 | 0.09 | 0.12 | 0.55 |
| 500 | 26.59 | 2.60 | 0.36 | 1.08 | 1.38 |
| 2,000 | 406.51 | 7.58 | 1.68 | 1.40 | 7.40 |
| 10,000 | 10680.23 | 36.30 | 6.82 | 10.65 | 31.68 |
| 50,000 | stopped | 240.17 | 63.34 | 83.49 | 349.02 |

## Verification

From this directory use `bun run typecheck`, `bun run typecheck:tests`, `bun --bun run vitest run --maxWorkers=2 --coverage` and `bun run build`. Tests use temporary projects and simulated external responses.
