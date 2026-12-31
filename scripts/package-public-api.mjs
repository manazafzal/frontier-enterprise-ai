// Produce a fresh module set for the four public studies. Leave internal engines out of the public router.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
const target=process.argv[2];
if (!target) throw Error('Supply a new output directory');
mkdirSync(target);
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const save=(path,source)=>{
  const file=resolve(target,path);
  mkdirSync(dirname(file),{recursive:true});
  writeFileSync(file,source,{flag:'wx'});
};
const worker=read('worker.mjs').split('\n').filter(s=>
  !/^(import .* as (firewall|evaldiff|chronicle) |  ('mcp-firewall'|evaldiff|'chronicle-v2'):)/.test(s)).join('\n');
save('worker.mjs',worker);
for (const filename of ['causalguard','ledgertrace','filingverifier','gridshift-live']) {
  const path='apps/'+filename+'.mjs';
  let source=read(path);
  if(filename==='gridshift-live'){
    const benchmark=JSON.parse(read('fixtures/gridshift-benchmark.json'));
    source=source.replace(/^import benchmark .*$/m,()=> 'const benchmark = '+JSON.stringify(benchmark)+';');
  }
  save(path,source);
}
for(const module of ['bridge-store','server-core','bge-m3','chronicle-demo'])
  save(module+'.mjs',read(module+'.mjs'));
for(const module of ['canonical','nonce','errors','http','provenance']){
  const path='controls/assurance-core/'+module+'.mjs';
  save(path,read(path));
}
