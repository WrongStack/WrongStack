import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { toCycloneDX, toSpdx } from '../src/sbom.ts';

// Use existing locked workspace tooling, never install a validator at runtime.
const requireProtocol = createRequire(
  new URL('../../webui-protocol/package.json', import.meta.url),
);
const requireMcp = createRequire(new URL('../../mcp/package.json', import.meta.url));
const Ajv = requireProtocol('ajv');
const formats = createRequire(requireMcp.resolve('@modelcontextprotocol/sdk/server/index.js'))(
  'ajv-formats',
);
const ajv = new Ajv({
  strictSchema: false,
  allErrors: true,
  strictTypes: false,
  strictRequired: false,
});
formats(ajv);
// Exported identifiers and mailboxes are ASCII; apply the narrower URI/mailbox validators.
ajv.addFormat('iri-reference', ajv.formats['uri-reference']);
ajv.addFormat('idn-email', ajv.formats.email);
async function schema(url, pin) {
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200);
  const data = await response.arrayBuffer();
  assert.equal(
    createHash('sha256').update(new Uint8Array(data)).digest('hex').toUpperCase(),
    pin,
    url,
  );
  return JSON.parse(new TextDecoder().decode(data));
}
const spdx = await schema(
  'https://raw.githubusercontent.com/spdx/spdx-spec/v2.3/schemas/spdx-schema.json',
  '239208B7AC287B3CF5D9A9AF23F9D69863971102A5E1587A27A398B43490B89B',
);
ajv.addSchema(
  await schema(
    'https://raw.githubusercontent.com/CycloneDX/specification/1.5/schema/spdx.schema.json',
    '4F6E2B05C05D26A4F2DC5879FBC2FCA94B0A28DB46289D0C51345621B71CFBFC',
  ),
);
ajv.addSchema(
  await schema(
    'https://cyclonedx.org/schema/jsf-0.82.schema.json',
    '2FAF5EB3651F2AE5F46091A131770D8D847BBD121139D19C85FC7051BFA58C46',
  ),
);
const cdx = await schema(
  'https://cyclonedx.org/schema/bom-1.5.schema.json',
  'A00FCBA23A44B72179AC1F288BE4C3529B59F6E1B3719709A40685F177516B46',
);
const deps = ['MIT', 'MIT OR Apache-2.0', 'Private license', undefined].map((license, i) => ({
  name: `example-${i}`,
  id: `d${i}`,
  license,
  workspaceId: 'w',
  direct: i === 0,
  scope: 'runtime',
  sourceType: 'registry',
  ecosystem: 'npm',
  locked: '1.0.0',
  purl: `pkg:npm/example-${i}@1.0.0`,
  parentIds: i ? ['d0'] : [],
}));
const mixed = [
  'npm',
  'pypi',
  'cargo',
  'nuget',
  'gem',
  'hex',
  'composer',
  'maven',
  'pub',
  'golang',
].flatMap((ecosystem, i) =>
  ['parent', 'child'].map((name, k) => ({
    ...deps[k],
    name,
    ecosystem,
    workspaceId: `w${i}`,
    id: `${i}:${k}`,
    purl: `pkg:${ecosystem}/${['composer', 'maven', 'golang'].includes(ecosystem) ? 'example/' : ''}${name}@1.0.0`,
    parentIds: k ? [`${i}:0`, `${i}:0`, 'missing', `${i}:1`, `${i - 1}:0`] : [],
  })),
);
for (const [spec, convert, required] of [
  [spdx, toSpdx, 'SPDXID'],
  [cdx, toCycloneDX, 'bomFormat'],
]) {
  const validate = ajv.compile(spec);
  for (const dependencies of [[], deps, mixed]) {
    const output = JSON.parse(
      JSON.stringify(
        convert({
          id: 's',
          projectId: 'test',
          adapterVersion: '1',
          createdAt: '2026-01-01T00:00:00Z',
          dependencies,
        }),
      ),
    );
    assert(validate(output), ajv.errorsText(validate.errors));
    if (dependencies === mixed) {
      const edges =
        spec === spdx
          ? output.relationships.map((r) => [r.spdxElementId, r.relatedSpdxElement])
          : output.dependencies.flatMap((d) => d.dependsOn.map((child) => [d.ref, child]));
      const prefix = spec === spdx ? 'SPDXRef-Package-' : 'component-';
      assert.deepEqual(
        edges,
        Array.from({ length: 10 }, (_, i) => [prefix + 2 * i, prefix + (2 * i + 1)]),
      );
    }
    delete output[required];
    assert(!validate(output));
  }
  console.log(spec.$id, 'passed: empty, linked, 10 mixed edges and negative controls');
}
