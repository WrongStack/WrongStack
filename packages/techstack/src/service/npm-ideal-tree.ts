// Static worker source so bundled and source consumers run the same code. No project
// values are interpolated. Only npm's own modules are loaded, never project code.
export const npmIdealTree = String.raw`
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const npm = process.argv[1];
assert(Number(process.versions.node.split('.')[0]) >= 26);
for (const scope of ['net', 'fs.write', 'child', 'worker']) assert(!process.permission.has(scope));
const Arborist = require(npm + '/node_modules/@npmcli/arborist');
const semver = require(npm + '/node_modules/semver');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const input = read('candidate.json');
const { parent, child, version, expected, original, affected, metadata } = input;
const root = read('package.json');
const projects=new Map([['',root], ...input.paths.map(dir=>[dir,read(dir+'/package.json')])]);
const manifest=projects.get(input.target);
const lock = read('package-lock.json');
assert([2,3].includes(lock.lockfileVersion) && lock.packages['']);
for(const [dir,manifest] of projects){assert((!dir||!manifest.workspaces) && !manifest.overrides && !manifest.devEngines);
assert(!manifest.packageManager || /^npm@/.test(manifest.packageManager));
for (const section of ['dependencies','devDependencies','optionalDependencies','peerDependencies']) {
  assert.deepEqual(manifest[section] || {}, lock.packages[dir][section] || {});
}
}
const specs = [manifest.dependencies, manifest.devDependencies].filter(group => group && Object.hasOwn(group,parent));
assert.equal(specs.length,1);
assert.equal(specs[0][parent],input.requested);
assert(semver.satisfies(version,input.requested) && semver.gt(version,original));
assert(semver.gt(expected,affected));
for (const [location, pkg] of Object.entries(lock.packages)) {
  if(projects.has(location))continue;
  if(pkg.link){assert(pkg.resolved && projects.has(pkg.resolved) && location==='node_modules/'+projects.get(pkg.resolved).name);continue}
  assert(!pkg.inBundle);
  if (location) assert(/^(?:node_modules\/(?:@[\w.-]+\/)?[\w-][\w.-]*\/?)+$/.test(location));
}
const packumentCache = new Map();
for (const [name, doc] of metadata) {
  assert.equal(doc.name,name);
  const url = 'https://registry.npmjs.org/' + name.replace('/', '%2f');
  packumentCache.set('full:' + url,doc);
  packumentCache.set('corgi:' + url,doc);
}
const opts = { path:process.cwd(), cache:process.cwd(), offline:true, ignoreScripts:true,
  strictPeerDeps:true, engineStrict:true, audit:false, allowGit:false, allowFile:false,
  allowRemote:false, allowDirectory:false, packumentCache, ...(input.nodeVersion?{nodeVersion:input.nodeVersion}:{}) };
async function solve() {
  const before = await new Arborist(opts).loadVirtual();
  const old = before.inventory.get(input.target).edgesOut.get(parent);
  assert(old?.valid && old.to.version === original);
  const edge = old.to.edgesOut.get(child);
  assert(edge?.valid && edge.to.version === affected);
  const tree = await new Arborist({...opts,workspaces:input.target?[manifest.name]:[]}).buildIdealTree({workspaces:input.target?[manifest.name]:[],add:[parent+'@'+version]});
  const candidate = tree.inventory.get(input.target).edgesOut.get(parent)?.to;
  assert(candidate?.version === version && candidate.edgesOut.get(child)?.to?.version === expected);
  for(const dir of projects.keys())for(const name of before.inventory.get(dir).edgesOut.keys())assert(tree.inventory.get(dir).edgesOut.has(name));
  const seen = new Set([tree]);
  const copies = [];
  for (const node of seen) {
    if(node.isLink){assert(projects.has(node.target.location));seen.add(node.target);continue}
    assert( !node.inBundle && !node.errors.length && !node.package.bundleDependencies);
    if (!projects.has(node.location)) {
      assert(node.name === node.package.name && semver.valid(node.version));
      if (node.name === child) copies.push(node.version);
    }
    for (const link of node.edgesOut.values()) {
      // An optional peer nobody installed is a valid tree, not a missing edge.
      if(link.type==='peerOptional' && link.valid && !link.to)continue;
      assert(link.valid && link.to && !link.overridden && (link.type==='workspace'?link.to.isLink:semver.validRange(link.spec)));
      seen.add(link.to);
    }
  }
  for(const dir of projects.keys())assert(seen.has(tree.inventory.get(dir)));
  assert(seen.size === tree.inventory.size && copies.length);
  return {state:copies.every(v => v === expected) ? 'verified' : 'other-versions',
    packages:[...seen].filter(n=>!n.isLink&&!projects.has(n.location)).length, copies, node:process.versions.node, npm:require(npm+'/package.json').version};
}
solve().then(result => process.stdout.write(JSON.stringify(result)));
`;
