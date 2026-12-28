import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { gradleAdapter } from '../src/adapters/gradle.js';
import { mavenAdapter } from '../src/adapters/maven.js';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

async function inventory(
  adapter: typeof gradleAdapter | typeof mavenAdapter,
  manifest: string,
  files: Record<string, string>,
) {
  const root = await mkdtemp(join(tmpdir(), 'techstack-jvm-'));
  roots.push(root);
  for (const [name, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, name)), { recursive: true });
    await writeFile(join(root, name), text);
  }
  return adapter.inventory(
    { id: 'w', root, manifests: [manifest], lockfiles: [] } as never,
    { projectRoot: root } as never,
  );
}

describe('Maven artifactId properties (F3707)', () => {
  it('resolves them in dependencies and in dependencyManagement', async () => {
    const deps = await inventory(mavenAdapter, 'pom.xml', {
      'pom.xml': `<project>
        <properties><scala.binary.version>2.13</scala.binary.version></properties>
        <dependencyManagement><dependencies><dependency>
          <groupId>org.apache.spark</groupId><artifactId>spark-sql_\${scala.binary.version}</artifactId><version>3.5.1</version>
        </dependency></dependencies></dependencyManagement>
        <dependencies>
          <dependency><groupId>org.apache.spark</groupId><artifactId>spark-core_\${scala.binary.version}</artifactId><version>3.5.0</version></dependency>
          <dependency><groupId>org.apache.spark</groupId><artifactId>spark-sql_2.13</artifactId></dependency>
        </dependencies></project>`,
    });
    expect(deps.map((dep) => dep.purl)).toEqual([
      'pkg:maven/org.apache.spark/spark-core_2.13@3.5.0',
      'pkg:maven/org.apache.spark/spark-sql_2.13@3.5.1',
    ]);
  });
});

describe('Gradle versions', () => {
  const okhttp = 'pkg:maven/com.squareup.okhttp3/okhttp';

  it.each([
    '$okhttpVersion',
    '${versions.okhttp}',
    '4.+',
    '+',
    '[4.0,5.0)',
    ']4.0,5.0[',
    'latest.release',
  ])('keeps the constraint %s out of the purl (F3708)', async (version) => {
    const files = {
      'build.gradle': `dependencies { implementation "com.squareup.okhttp3:okhttp:${version}" }`,
    };
    const [dep] = await inventory(gradleAdapter, 'build.gradle', files);
    expect(dep).toMatchObject({ purl: okhttp, requested: version });
    const [locked] = await inventory(gradleAdapter, 'build.gradle', {
      ...files,
      'gradle.lockfile': 'com.squareup.okhttp3:okhttp:4.12.0=runtimeClasspath\n',
    });
    expect(locked).toMatchObject({ purl: `${okhttp}@4.12.0`, locked: '4.12.0' });
  });

  it('resolves version.ref when [libraries] comes before [versions] (F3709)', async () => {
    const [dep] = await inventory(gradleAdapter, 'build.gradle.kts', {
      'build.gradle.kts': 'dependencies { implementation(libs.okhttp) }',
      'settings.gradle.kts': '',
      'gradle/libs.versions.toml':
        '[libraries]\nokhttp = { module = "com.squareup.okhttp3:okhttp", version.ref = "okhttp" }\n[versions]\nokhttp = "4.12.0"\n',
    });
    expect(dep).toMatchObject({ purl: `${okhttp}@4.12.0`, requested: '4.12.0' });
  });
});
