# Current stable technology targets

Checked live on 2026-12-17. Three.js (r188), its types, Fiber and Drei were
rechecked on 2026-12-21. The published types still target r187; verify new
APIs against the runtime. These values are a dated snapshot: query the
same authoritative endpoints before each new install or upgrade.
The [latest npm verification record](stable-registry-check.json) records 21
web, mobile, video and backend package lookups, including timestamps, stable
selection, engine constraints and peer ranges; regenerate it before relying on it. Recommend
latest stable; record compatibility blockers instead of silently downgrading.

| Package | Latest stable | Registry |
|---|---|---|
| next | 16.5.3 | [npm](https://registry.npmjs.org/next/latest) |
| react | 19.3.1 | [npm](https://registry.npmjs.org/react/latest) |
| react-dom | 19.3.1 | [npm](https://registry.npmjs.org/react-dom/latest) |
| typescript | 7.1.2 | [npm](https://registry.npmjs.org/typescript/latest) |
| three | 0.188.0 | [npm](https://registry.npmjs.org/three/latest) |
| @types/three | 0.187.0 | [npm](https://registry.npmjs.org/@types/three/latest) |
| @react-three/fiber | 9.8.2 | [npm](https://registry.npmjs.org/@react-three/fiber/latest) |
| @react-three/drei | 10.7.9 | [npm](https://registry.npmjs.org/@react-three/drei/latest) |
| motion | 15.0.3 | [npm](https://registry.npmjs.org/motion/latest) |
| gsap | 3.15.1 | [npm](https://registry.npmjs.org/gsap/latest) |
| tailwindcss | 4.3.5 | [npm](https://registry.npmjs.org/tailwindcss/latest) |
| vite | 8.4.4 | [npm](https://registry.npmjs.org/vite/latest) |
| vitest | 5.1.2 | [npm](https://registry.npmjs.org/vitest/latest) |
| @playwright/test | 1.66.0 | [npm](https://registry.npmjs.org/@playwright/test/latest) |
| remotion | 4.0.550 | [npm](https://registry.npmjs.org/remotion/latest) |
| @remotion/renderer | 4.0.550 | [npm](https://registry.npmjs.org/@remotion/renderer/latest) |
| docx | 9.17.0 | [npm](https://registry.npmjs.org/docx/latest) |
| exceljs | 4.4.0 | [npm](https://registry.npmjs.org/exceljs/latest) |
| pptxgenjs | 4.0.1 | [npm](https://registry.npmjs.org/pptxgenjs/latest) |
| pdf-lib | 1.17.1 | [npm](https://registry.npmjs.org/pdf-lib/latest) |
| wrangler | 4.176.0 | [npm](https://registry.npmjs.org/wrangler/latest) |
| @cloudflare/workers-types | 5.20261216.1 | [npm](https://registry.npmjs.org/@cloudflare/workers-types/latest) |
| @modelcontextprotocol/sdk | 1.32.3 | [npm](https://registry.npmjs.org/@modelcontextprotocol/sdk/latest) |
| zod | 4.6.7 | [npm](https://registry.npmjs.org/zod/latest) |
| @biomejs/biome | 2.6.11 | [npm](https://registry.npmjs.org/@biomejs/biome/latest) |
| knip | 6.56.2 | [npm](https://registry.npmjs.org/knip/latest) |
| pnpm | 12.29.0 | [npm](https://registry.npmjs.org/pnpm/latest) |
| @elevenlabs/client | 1.44.0 | [npm](https://registry.npmjs.org/@elevenlabs/client/latest) |
| @fal-ai/client | 1.11.0 | [npm](https://registry.npmjs.org/@fal-ai/client/latest) |
| @motion-canvas/core, @motion-canvas/2d, @motion-canvas/vite-plugin, @motion-canvas/ffmpeg | 3.17.2 | [npm plugin](https://registry.npmjs.org/@motion-canvas/vite-plugin/latest) |
| Manim Community | 0.22.1 | [PyPI](https://pypi.org/pypi/manim/json) |
| Node.js | Node.js 26.15.1 newest stable / LTS 26.15.1 (Node 24 in maintenance) | [official releases](https://nodejs.org/dist/index.json) |
| Bun | 1.4.5 | [official releases](https://github.com/oven-sh/bun/releases/latest) |
| FFmpeg | 9.1 | [official releases](https://ffmpeg.org/download.html) |
| Suno | v6.1 / v6.1-wild; v6-mini on free plan | [official model guide](https://help.suno.com/en/articles/13924737) |
| OpenAPI specification | 3.2.1 | [official specification](https://spec.openapis.org/oas/latest.html) |
| MCP specification | 2026-07-28 | [versioned specification](https://modelcontextprotocol.io/specification/2026-07-28) |

## Additional web, mobile, backend and operations targets

Checked 2026-12-17. Runtime/server versions and SDK/client versions are distinct.

| Technology | Checked release/channel | Source |
|---|---|---|
| expo | 58.1.4 | [npm](https://registry.npmjs.org/expo/latest) |
| react-native | 0.89.1 | [npm](https://registry.npmjs.org/react-native/latest) |
| expo-router | 58.1.1 | [npm](https://registry.npmjs.org/expo-router/latest) |
| react | 19.3.1 | [npm](https://registry.npmjs.org/react/latest) |
| next | 16.5.3 | [npm](https://registry.npmjs.org/next/latest) |
| typescript | 7.1.2 | [npm](https://registry.npmjs.org/typescript/latest) |
| vue | 3.5.47 | [npm](https://registry.npmjs.org/vue/latest) |
| nuxt | 4.7.1 | [npm](https://registry.npmjs.org/nuxt/latest) |
| svelte | 5.61.1 | [npm](https://registry.npmjs.org/svelte/latest) |
| @sveltejs/kit | 3.5.3 | [npm](https://registry.npmjs.org/@sveltejs/kit/latest) |
| @angular/core | 22.3.4 | [npm](https://registry.npmjs.org/@angular/core/latest) |
| @angular/cli | 22.3.2 | [npm](https://registry.npmjs.org/@angular/cli/latest) |
| astro | 7.5.2 | [npm](https://registry.npmjs.org/astro/latest) |
| @nestjs/core | 12.7.2 | [npm](https://registry.npmjs.org/@nestjs/core/latest) |
| hono | 5.0.3 | [npm](https://registry.npmjs.org/hono/latest) |
| fastify | 5.12.10 | [npm](https://registry.npmjs.org/fastify/latest) |
| @tanstack/react-query | 5.108.8 | [npm](https://registry.npmjs.org/@tanstack/react-query/latest) |
| @react-navigation/native | 7.5.4 | [npm](https://registry.npmjs.org/@react-navigation/native/latest) |
| react-native-reanimated | 4.8.1 | [npm](https://registry.npmjs.org/react-native-reanimated/latest) |
| @playwright/test | 1.66.0 | [npm](https://registry.npmjs.org/@playwright/test/latest) |
| @storybook/react | 11.0.7 | [npm](https://registry.npmjs.org/@storybook/react/latest) |
| tailwindcss | 4.3.5 | [npm](https://registry.npmjs.org/tailwindcss/latest) |
| motion | 15.0.3 | [npm](https://registry.npmjs.org/motion/latest) |
| vite | 8.4.4 | [npm](https://registry.npmjs.org/vite/latest) |
| vitest | 5.1.2 | [npm](https://registry.npmjs.org/vitest/latest) |
| prisma | 7.10.1 stable (latest tag 8.0.0-rc.45) | [npm](https://registry.npmjs.org/prisma/latest) |
| @prisma/client | 7.10.1 | [npm](https://registry.npmjs.org/@prisma/client/latest) |
| drizzle-orm | 0.45.4 | [npm](https://registry.npmjs.org/drizzle-orm/latest) |
| mongodb | 7.10.1 | [npm](https://registry.npmjs.org/mongodb/latest) |
| redis | 6.4.0 | [npm](https://registry.npmjs.org/redis/latest) |
| bullmq | 6.7.15 | [npm](https://registry.npmjs.org/bullmq/latest) |
| socket.io | 4.8.4 | [npm](https://registry.npmjs.org/socket.io/latest) |
| stripe | 23.4.0 | [npm](https://registry.npmjs.org/stripe/latest) |
| better-auth | 1.7.30 | [npm](https://registry.npmjs.org/better-auth/latest) |
| jose | 6.3.1 | [npm](https://registry.npmjs.org/jose/latest) |
| aws-cdk-lib | 2.279.0 | [npm](https://registry.npmjs.org/aws-cdk-lib/latest) |
| @pulumi/pulumi | 3.281.0 | [npm](https://registry.npmjs.org/@pulumi/pulumi/latest) |
| openai | 7.77.0 | [npm](https://registry.npmjs.org/openai/latest) |
| @anthropic-ai/sdk | 1.22.0 | [npm](https://registry.npmjs.org/@anthropic-ai/sdk/latest) |
| @google/genai | 3.11.1 | [npm](https://registry.npmjs.org/@google/genai/latest) |
| ai (Vercel AI SDK) | 7.1.13 | [npm](https://registry.npmjs.org/ai/latest) |
| Flutter | 3.50.3 stable (bundled Dart 3.14.3) | [official source](https://storage.googleapis.com/flutter_infra_release/releases/releases_linux.json) |
| Go | 1.27.5 stable | [official source](https://go.dev/dl/?mode=json) |
| Rust | 1.100.1 stable | [official source](https://static.rust-lang.org/dist/channel-rust-stable.toml) |
| Python | 3.15.3 stable | [official source](https://www.python.org/downloads/) |
| FastAPI | 0.168.2 | [official source](https://pypi.org/pypi/fastapi/json) |
| Django | 6.1.4 | [official source](https://pypi.org/pypi/django/json) |
| uv | 0.13.17 | [official source](https://pypi.org/pypi/uv/json) |
| .NET | SDK 11.0.101 / runtime 11.0.1 stable (STS); 10 remains LTS | [official source](https://builds.dotnet.microsoft.com/dotnet/release-metadata/releases-index.json) |
| JDK | 27 GA; 28 early access excluded | [official source](https://jdk.java.net/) |
| Spring Boot | 4.2.1 stable | [official source](https://repo1.maven.org/maven2/org/springframework/boot/spring-boot/maven-metadata.xml) |
| PHP | 8.5.13 | [official source](https://www.php.net/downloads.php) |
| Laravel | 13.48.0 | [official source](https://github.com/laravel/framework/releases) |
| Swift | 6.4.4 stable | [official source](https://www.swift.org/api/v1/install/releases.json) |
| Kotlin | 2.5.0 | [official source](https://github.com/JetBrains/kotlin/releases) |
| Gradle | 9.9.4 | [official source](https://services.gradle.org/versions/current) |
| OpenSSH portable | 10.6p2 | [official source](https://www.openssh.com/releasenotes.html) |
| systemd upstream | 263 (use supported distro package) | [official source](https://github.com/systemd/systemd/releases) |
| Docker Engine | 29.10.2 | [official source](https://github.com/moby/moby/releases/latest) |
| Docker Compose | 5.8.1 | [official source](https://github.com/docker/compose/releases) |
| Caddy | 2.11.9 | [official source](https://github.com/caddyserver/caddy/releases) |
| Nginx | stable 1.30.9 / mainline 1.31.11 | [official source](https://nginx.org/en/download.html) |
| Traefik | 3.8.3 | [official source](https://github.com/traefik/traefik/releases) |
| Kubernetes | 1.38.0 | [official source](https://dl.k8s.io/release/stable.txt) |
| Terraform | 1.17.3 | [official source](https://developer.hashicorp.com/terraform/install) |
| OpenTofu | 1.13.12 | [official source](https://github.com/opentofu/opentofu/releases) |
| PostgreSQL | 19.0 stable; plan major upgrades separately | [official source](https://www.postgresql.org/support/versioning/) |
| MongoDB server | 9.0 stable series; resolve patch from provider before deployment | [official source](https://www.mongodb.com/docs/manual/release-notes/) |
| Redis server | 8.12.2 | [official source](https://github.com/redis/redis/releases) |
| GraphQL.js | 17.1.0 | [official source](https://registry.npmjs.org/graphql/latest) |
| AWS S3 SDK | 3.1193.0 | [official source](https://registry.npmjs.org/@aws-sdk/client-s3/latest) |

## Minimums from specialist skills and additional registry checks

These are minimums, not claims of current availability. Check each release channel independently.

| Technology | Version | Source |
|---|---|---|
| @angular/compiler-cli | 22.3.4 | [npm](https://registry.npmjs.org/@angular/compiler-cli/latest) |
| @tailwindcss/browser | 4.3.5 | [npm](https://registry.npmjs.org/@tailwindcss/browser/latest) |
| web-features | 3.51.0 | [npm](https://registry.npmjs.org/web-features/latest) |
| p5 | 2.4.0 | [npm](https://registry.npmjs.org/p5/latest) |
| lucide-react | 1.94.0 | [npm](https://registry.npmjs.org/lucide-react/latest) |
| puppeteer | 26.3.0 | [npm](https://registry.npmjs.org/puppeteer/latest) |
| sharp | 0.35.6 | [npm](https://registry.npmjs.org/sharp/latest) |
| @motion-canvas/player | 3.17.2 | [npm](https://registry.npmjs.org/@motion-canvas/player/latest) |
| @sinclair/typebox | 0.34.52 | [npm](https://registry.npmjs.org/@sinclair/typebox/latest) |
| valibot | 1.6.0 | [npm](https://registry.npmjs.org/valibot/latest) |
| Pillow | 13.0.0 | [PyPI](https://pypi.org/pypi/Pillow/json) |
| python-docx | 1.2.0 | [PyPI](https://pypi.org/pypi/python-docx/json) |
| openpyxl | 3.1.5 | [PyPI](https://pypi.org/pypi/openpyxl/json) |
| python-pptx | 1.0.2 | [PyPI](https://pypi.org/pypi/python-pptx/json) |
| Node Bookworm Slim | 26.15.1 | [Docker Hub](https://hub.docker.com/_/node/tags) |
| Pulumi | 3.281.0 | [CLI](https://github.com/pulumi/pulumi/releases) |
| WCAG | 2.2 | [W3C](https://www.w3.org/TR/WCAG22/) |
| ARIA | 1.2 | [W3C](https://www.w3.org/TR/wai-aria-1.2/) |

## Compatibility blockers found in this expansion

- [Expo 58.1.4](https://unpkg.com/expo@58.1.4/bundledNativeModules.json) specifies `react-native@0.88.2`, `react@19.3.0`, `react-native-reanimated@4.7.1` and `expo-router@~58.1.1`. The table lists independent releases, not a compatible set. Use `npx expo install --check`; confirm Router’s `react-server-dom-webpack` peer range before enabling RSC.
- Angular compiler-cli 22.3.4 declares TypeScript >=6.0 <6.1; TypeScript 7.1.2 is outside the supported peer range.
- SvelteKit 3.5.3 declares `typescript: ^6.0.0 || ^7.1.0` and `@pulumi/pulumi` 3.281.0 declares `typescript: >= 3.8.3 < 7`; TypeScript 7.1.2 satisfies SvelteKit but not Pulumi.
- Prisma latest tag is 8.0.0-rc.45; highest published non-deprecated stable is 7.10.1, matching `@prisma/client` 7.10.1. Exclude milestones and release candidates even when they appear first in upstream indexes.
- Nginx stable (1.30.9) and mainline (1.31.11) are separate published channels.
- MongoDB stable series (9.0) was confirmed; exact server patch and managed provider eligibility remain deployment-time checks.

## Compatibility observations

- Motion Canvas vite-plugin 3.17.2 declares Vite 4.x or 5.x. Latest Vite 8.4.4 is outside that peer range. Keep this blocker visible; do not bypass it with force.
- React DOM 19.3.1 requires React ^19.3.1; upgrade the pair.
- R3F 9.8.2 declares React >=19 <19.4, compatible with the checked 19.3.1.
- Vitest 5.1.2 requires supported Node ranges (`^22.12.0 || ^24.0.0 || >=26.0.0`) and matching 5.1.2 coverage and Playwright browser plugins.
- Wrangler 4.176.0 requires Node >=22.19.0. Generate types for the project’s bindings and compatibility date.
- Node.js 26.15.1 is the newest stable release and the latest patch on the active LTS line; Node 24 is in maintenance. index.json also lists Node 27 alpha builds: never report an alpha as latest stable. Choose latest stable for the requested target and state a deployment runtime restriction when it prevents adoption.

The entrypoint describes cross-ecosystem lookup; this snapshot does not claim
every package or hosted model has been checked. Unavailable sources stay unknown.
