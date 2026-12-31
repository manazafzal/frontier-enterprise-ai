import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {featured,studies}=JSON.parse(readFileSync('site-manifest.json','utf8'));
const all=[...featured,...studies];
assert.equal(featured.length,6);
assert.equal(studies.length,8);
for(const key of ['id','path','name']) assert.equal(new Set(all.map(p=>p[key])).size,14);
const site=new URL(process.env.SITE_URL||'https://manazafzal.com.au');
const get=path=>fetch(new URL(path,site),{redirect:'manual',signal:AbortSignal.timeout(30000)});
const home=await get('/');
assert.equal(home.status,200);
const story=await home.text();
for(const {anchor} of featured)assert.ok(story.includes('id="'+anchor+'"'),anchor);
for(const layer of ['home-wide.webp','aegis-wide.webp','sentinel-wide.webp','chronicle-wide.webp',
  '/folio/last-review-slot.svg','<canvas','/folio/flight.js','/folio/review-fallback.css'])
  assert.ok(story.includes(layer),layer);
const lab=await (await get('/lab/')).text();
for(const item of all){
  if(studies.includes(item))assert.ok(lab.includes('href="'+item.path+'"'),item.id);
  const r=await get(item.path);
  assert.equal(r.status,200,item.path);
  const content=await r.text();
  assert.ok(/<title>/i.test(content),item.path);
  if(item.path.startsWith('/frontier/?'))assert.ok(content.includes('frontier-selected.mjs'),item.path);
  else if(!item.path.startsWith('/run/'))
    assert.ok(content.replace(/<[^>]*>|\s/g,'').includes(item.name.replace(/\s/g,'')),item.path);
}
const redirect=await get('/frontier/');
assert.ok([301,308].includes(redirect.status));
assert.equal(new URL(redirect.headers.get('location'),site).pathname,'/lab/');
console.log('Static route contracts passed. Check interactive results and motion separately.');
