// Executed inside a networkless Linux container. No host paths or project code are loaded.
export const managerWorker = String.raw`
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {promisify}=require('node:util');
const exec=promisify(require('node:child_process').execFile);
const modules='/usr/local/lib/node_modules/npm/node_modules/';
const semver=require(modules+'semver');
const input=JSON.parse(fs.readFileSync(0,'utf8'));
const {tool,target,parent,child,requested,original,affected,version,expected,lockName,workspaceFile}=input;
const dirs=new Map(Object.entries(input.projects).map(([dir,text])=>[dir,JSON.parse(text)]));
const registry='http://127.0.0.1:4821';
const server=require('node:http').createServer((req,res)=>{
  const data=routes.get(decodeURIComponent(req.url.slice(1)));
  if(!data){res.writeHead(404);res.end('{}');return}
  res.writeHead(200,{'content-type':Buffer.isBuffer(data)?'application/octet-stream':'application/json','content-length':Buffer.byteLength(data)});
  res.end(data);
});
const routes=new Map();
const archives=new Map(input.archives);
for(const [name,doc] of input.metadata){
  assert(doc.name===name);
  for(const [v,pkg] of Object.entries(doc.versions)){
    const key=name+'@'+v;
    if(!archives.has(key))continue;
    const bytes=Buffer.from(archives.get(key),'base64');
    const url=name+'/-/'+path.basename(name)+'-'+v+'.tgz';
    const integrity='sha512-'+require('node:crypto').createHash('sha512').update(bytes).digest('base64');
    assert(!pkg.dist?.integrity||pkg.dist.integrity===integrity);
    routes.set(url,bytes);
    pkg.dist={tarball:registry+'/'+url,integrity,shasum:require('node:crypto').createHash('sha1').update(bytes).digest('hex')};
  }
  routes.set(name,JSON.stringify(doc));
}
const env={HOME:'/tmp',PATH:'/usr/local/bin:/usr/bin:/bin',CI:'true',npm_config_registry:registry,
  npm_config_ignore_scripts:'true',YARN_ENABLE_TELEMETRY:'0',BUN_INSTALL_REGISTRY:registry,
  BUN_INSTALL_CACHE_DIR:'/tmp/bun-cache',PNPM_HOME:'/tmp/pnpm'};
const command={pnpm:'/tmp/package/pnpm',yarn:'/tmp/package/bin/yarn.js',berry:'/tmp/package/bin/yarn.js',bun:'/tmp/package/bin/bun'}[tool];
async function install(cwd, frozen){
  const args={pnpm:['install','--ignore-scripts','--registry='+registry,frozen?'--frozen-lockfile':'--no-frozen-lockfile'],
    bun:['install','--ignore-scripts','--registry='+registry],
    yarn:['install','--ignore-scripts','--non-interactive','--registry',registry],
    berry:['install','--mode=skip-build']}[tool];
  if(tool==='berry'){
    fs.writeFileSync(cwd+'/.yarnrc.yml','nodeLinker: node-modules\nenableScripts: false\nenableImmutableInstalls: '+frozen+'\nnpmRegistryServer: '+registry+'\nunsafeHttpWhitelist: ["127.0.0.1"]\n');
  }else if(frozen && tool!=='pnpm')args.push('--frozen-lockfile');
  await exec(command,args,{cwd,env,timeout:10000,maxBuffer:512*1024});
}
function prepare(cwd,candidate){
  for(const [dir,doc] of dirs){
    assert(!doc.resolutions&&!doc.overrides&&!doc.pnpm&&!doc.patchedDependencies&&!doc.trustedDependencies);
    fs.mkdirSync(path.join(cwd,dir),{recursive:true});
    const copy=structuredClone(doc);
    if(candidate && dir===target){
      const groups=[copy.dependencies,copy.devDependencies].filter(g=>g&&Object.hasOwn(g,parent));
      assert(groups.length===1 && groups[0][parent]===requested);
      groups[0][parent]=version;
    }
    fs.writeFileSync(path.join(cwd,dir,'package.json'),JSON.stringify(copy));
  }
  if(workspaceFile)fs.writeFileSync(cwd+'/pnpm-workspace.yaml',workspaceFile);
  if(input.lock)fs.writeFileSync(cwd+'/'+lockName,input.lock.replace(/https:\/\/registry\.(?:yarnpkg\.com|npmjs\.org)\//g,registry+'/'));
}
// Resolve by physical location, not by name: peer contexts and nested copies differ.
function verify(cwd,candidate){
  const roots=new Set([...dirs.keys()].map(d=>path.join(cwd,d)));
  const queue=new Set(roots),copies=[];
  const read=dir=>JSON.parse(fs.readFileSync(dir+'/package.json','utf8'));
  function locate(from,name,optional){
    assert(/^(?:@[\w.-]+\/)?[\w-][\w.-]*$/.test(name));
    for(let d=from;d.startsWith(cwd+'/')||d===cwd;d=path.dirname(d)){
      if(path.basename(d)==='node_modules')continue;
      const p=d+'/node_modules/'+name;
      if(!fs.existsSync(p+'/package.json'))continue;
      const real=fs.realpathSync(p);
      assert(real.startsWith(cwd+'/')&&read(real).name===name);
      return real;
    }
    if(optional)return;
    throw Error('missing edge');
  }
  const p=locate(path.join(cwd,target),parent);
  const c=locate(p,child);
  assert(!roots.has(p)&&!roots.has(c));
  assert(read(p).version===(candidate?version:original)&&read(c).version===(candidate?expected:affected));
  assert(Object.hasOwn({...read(p).dependencies,...read(p).optionalDependencies},child));
  for(const dir of queue){
    const pkg=read(dir);
    assert(!pkg.bundledDependencies&&!pkg.bundleDependencies);
    if(pkg.engines?.node)assert(semver.satisfies(process.versions.node,pkg.engines.node));
    if(!roots.has(dir)){
      assert(semver.valid(pkg.version)&&archives.has(pkg.name+'@'+pkg.version));
      if(pkg.name===child)copies.push(pkg.version);
    }
    for(const group of [pkg.dependencies,pkg.optionalDependencies,pkg.peerDependencies,roots.has(dir)&&pkg.devDependencies]){
      for(const [name,range] of Object.entries(group||{})){
        // Only an optional peer may be absent. One that is installed is checked like any other.
        const to=locate(dir,name,group===pkg.peerDependencies&&pkg.peerDependenciesMeta?.[name]?.optional===true);
        if(!to)continue;
        const spec=range.startsWith('workspace:')?range.slice(10):range;
        if(spec!==range)assert(roots.has(to));
        assert((spec!==range&&['*','^','~'].includes(spec))||semver.satisfies(read(to).version,spec));
        queue.add(to);
      }
    }
  }
  assert(queue.has(p)&&queue.has(c)&&copies.length);
  return {copies,packages:queue.size-roots.size};
}
async function run(){
  await require(modules+'tar').x({cwd:'/tmp',file:'/tool.tgz'});
  fs.chmodSync(command,0o700);
  const release=(await exec(command,['--version'],{env,cwd:'/tmp',timeout:3000})).stdout.trim();
  for(const doc of dirs.values())if(doc.packageManager)assert(doc.packageManager.split('+')[0]===input.manager+'@'+release);
  await new Promise(resolve=>server.listen(4821,'127.0.0.1',resolve));
  assert(semver.satisfies(version,requested)&&semver.gt(version,original)&&semver.gt(expected,affected));
  prepare('/tmp/before',false);
  await install('/tmp/before',true);
  verify('/tmp/before',false);
  prepare('/tmp/after',true);
  await install('/tmp/after',false);
  return {...verify('/tmp/after',true),node:process.versions.node,managerVersion:release};
}
run().then(result=>process.stdout.write(JSON.stringify(result))).finally(()=>server.close());
`;
