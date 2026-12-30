import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPublicDiscovery } from '../../src/lib/discovery/build';
import { approvedModel, type SearchPolicy } from '../../apps/search-worker/src/service';
import { sha256 } from '../../apps/search-worker/src/deployed';
const c=buildPublicDiscovery([{source:'local',id:'automation',title:'流程自動化',href:'/gcake-dev/posts/automation/',canonicalUrl:'https://gcake119.github.io/gcake-dev/posts/automation/',status:'published',topics:[],html:'<p>減少重複操作與流程自動化。</p>'}],{now:new Date().toISOString(),baseUrl:'https://gcake119.github.io/gcake-dev',sourceTree:'fixture',snapshotDigest:'fixture'});
const makeRequest=()=>new Request('https://search.invalid/v1/search',{method:'POST',headers:{Origin:'https://gcake119.github.io'},body:JSON.stringify({q:'如何減少每天重複操作',corpusId:c.corpusId})});
const policy:SearchPolicy={enabled:true,activeCorpusId:c.corpusId,model:approvedModel,modelConfig:'cloud-fixture',dimensions:1024,format:'plain',inputLimit:4096,billing:{model:approvedModel,id:'fixture',validUntil:new Date(Date.now()+3600000).toISOString(),rate:1075/1e6,freeVerified:true,noChargeBoundary:true,account:'fixture',providerResetVerified:true,windowId:new Date().toISOString().slice(0,10),services:['embedding','vector-query','vector-storage','worker','admission']},limits:{requests:10,tokens:10000,units:100,vectorQueries:10,storage:5000000,worker:100,admission:100},paidOverage:0,throttleSecret:'',qualityVerified:true,providerInputVerified:true};
async function fixture(){
 let embeddings=0,queries=0,stored:unknown;
 const env={SEMANTIC_ENABLED:'true',THROTTLE_SECRET:'fixture-only',DISCOVERY_DB:{prepare(sql:string){return {bind(){return this;},async first<T>(){return (sql.includes('discovery_policy')?{policy:JSON.stringify(stored)}:{id:'reserved'}) as T;},async run(){return {};}};}},AI:{async run(model:string,input:unknown){assert.equal(model,approvedModel);assert.deepEqual(input,{text:['如何減少每天重複操作']});embeddings++;return {data:[Array(1024).fill(1)]};}},VECTOR_INDEX:{async query(_v:number[],options:unknown){queries++;assert.deepEqual(options,{namespace:c.corpusId,topK:50,returnMetadata:'all'});return {matches:[{id:c.passages[0].passageId,metadata:{articleId:c.articles[0].articleId,revision:c.passages[0].revision}}]};}}};
 const bodies:Record<string,string>={index:JSON.stringify(c),passages:JSON.stringify(c.passages)};
 const assets=Object.fromEntries(await Promise.all(Object.entries(bodies).map(async([kind,body])=>[kind,{href:`/gcake-dev/discovery/${c.corpusId}/${kind}.json`,digest:await sha256(body)}])));
 const fetcher:typeof fetch=async(input)=>{const u=String(input);return new Response(u.endsWith('discovery-manifest.json')?JSON.stringify({schemaVersion:1,corpusId:c.corpusId,assets}):u.endsWith('index.json')?bodies.index:bodies.passages);};
 const runtime=await import('../../apps/search-worker/src/runtime');
 return {fetcher,worker:runtime.createProductionWorker(fetcher),env,calls:()=>[embeddings,queries],setPolicy:(v:unknown)=>{stored=v;}};
}
test('Authorized cloud binding is incomplete: zero remote calls and keyword fallback',async()=>{
 const h=await fixture();h.setPolicy(policy);
 for(const env of [{...h.env,SEMANTIC_ENABLED:'false'},{...h.env,AI:undefined},{...h.env,THROTTLE_SECRET:''}]){const r=await h.worker.fetch(makeRequest(),env);assert.equal(r.status,503);assert.equal((await r.json()).fallback,'keyword');}
 h.setPolicy(undefined);assert.equal((await h.worker.fetch(makeRequest(),h.env)).status,503);
 h.setPolicy({...policy,billing:{...policy.billing,validUntil:'2000-01-01'}});assert.equal((await h.worker.fetch(makeRequest(),h.env)).status,503);assert.deepEqual(h.calls(),[0,0]);
});
test('Verified cloud release uses actual bindings, current source links and BGE only',async()=>{
 const h=await fixture();h.setPolicy(policy);const r=await h.worker.fetch(makeRequest(),h.env);assert.equal(r.status,200);const body=await r.json();assert.equal(body.mode,'hybrid');assert.equal(body.results[0].articleId,'local:automation');assert.deepEqual(h.calls(),[1,1]);assert.equal(r.headers.get('Access-Control-Allow-Origin'),'https://gcake119.github.io');assert.equal(r.headers.get('Cache-Control'),'no-store');
});

test('Cloudflare source downloads use supported redirect handling and reject redirected sources',async()=>{
 const h=await fixture();h.setPolicy(policy);
 const edgeFetch:typeof fetch=async(input,init)=>{
  if(init?.redirect==='error')throw new TypeError('Invalid redirect value: Workers supports follow or manual');
  return h.fetcher(input,init);
 };
 const {createProductionWorker}=await import('../../apps/search-worker/src/runtime');
 const response=await createProductionWorker(edgeFetch).fetch(makeRequest(),h.env);
 assert.equal(response.status,200);assert.equal((await response.json()).mode,'hybrid');assert.deepEqual(h.calls(),[1,1]);
 const {deployedReader}=await import('../../apps/search-worker/src/deployed');
 let downloads=0;
 const redirected:typeof fetch=async(_input,init)=>{
  downloads++;assert.equal(init?.redirect,'manual');
  return new Response(null,{status:302,headers:{Location:'https://untrusted.invalid/manifest.json'}});
 };
 await assert.rejects(()=>deployedReader(redirected)(new AbortController().signal),/INVALID_DEPLOYMENT/);
 assert.equal(downloads,1);
});

test('Foreground index preparation can use a longer bounded static download than reader requests',async()=>{
 const h=await fixture();let first=true;
 const slow:typeof fetch=async(input,init)=>{if(first){first=false;await new Promise<void>((resolve,reject)=>{const timer=setTimeout(resolve,2100);init?.signal?.addEventListener('abort',()=>{clearTimeout(timer);reject(Error('download deadline'));},{once:true});});}return h.fetcher(input,init);};
 const {deployedReader}=await import('../../apps/search-worker/src/deployed');
 const loaded=await deployedReader(slow,30000)(new AbortController().signal);assert.equal(loaded.corpusId,c.corpusId);assert.deepEqual(h.calls(),[0,0]);
});

async function admissionFixture() {
 const {DatabaseSync}=await import('node:sqlite');const {readFile}=await import('node:fs/promises');
 const db=new DatabaseSync(':memory:');db.exec(await readFile(new URL('../../apps/search-worker/migrations/0001_admission.sql',import.meta.url),'utf8'));
 const database={prepare(sql:string){const statement=db.prepare(sql);let values:(string|number)[]=[];const bound={bind(...next:(string|number)[]){values=next;return bound;},async first<T>(){return (statement.get(...values)??null) as T|null;},async run(){return statement.run(...values);}};return bound;}};
 return {db, database};
}

test('Verified Workers Free renewal creates each UTC allocation once and never replenishes spent credit',async()=>{
 const {activateFreeWindow}=await import('../../apps/search-worker/src/runtime');
 const {db,database}=await admissionFixture();
 try{
 const now=Date.now(),day=new Date(now).toISOString().slice(0,10);const p={...policy,throttleSecret:'fixture-only',billing:{...policy.billing,windowId:'previous-day',renewal:'verified-workers-free-utc' as const}};
 const [a,b]=await Promise.all([activateFreeWindow(database,p,now),activateFreeWindow(database,p,now)]);assert.equal(a.billing.windowId,day);assert.equal(b.billing.windowId,day);assert.equal(db.prepare('SELECT count(*) n FROM discovery_windows').get()!.n,1);
 db.prepare('UPDATE discovery_windows SET requests=0').run();await activateFreeWindow(database,p,now);assert.equal(db.prepare('SELECT requests FROM discovery_windows').get()!.requests,0);
 const old=await activateFreeWindow(database,{...p,billing:{...p.billing,renewal:undefined}},now);assert.equal(old.billing.windowId,'previous-day');
 await activateFreeWindow(database,{...p,billing:{...p.billing,validUntil:'2000-01-01'}},now+86400000);assert.equal(db.prepare('SELECT count(*) n FROM discovery_windows').get()!.n,1);
 }finally{db.close();}
});

test('Taipei midnight and retries do not refill an exhausted search window', async t => {
 const {db, database} = await admissionFixture();
 try {
  db.exec(await (await import('node:fs/promises')).readFile(new URL('../../apps/search-worker/migrations/0002_policy.sql', import.meta.url), 'utf8'));
  const h = await fixture();
  const env = {...h.env, DISCOVERY_DB: database};
  const billing = {...policy.billing, windowId: '2026-10-21', validUntil: '2026-10-23T00:00:00Z',
                   renewal: 'verified-workers-free-utc' as const};
  const setPolicy = (details: SearchPolicy['billing']) =>
   db.prepare("INSERT OR REPLACE INTO discovery_policy VALUES ('active', ?)").run(JSON.stringify({...policy, billing: details}));
  let now = Date.parse('2026-10-21T23:59:59+08:00');
  t.mock.method(Date, 'now', () => now);
  const remaining = (day: string) => db.prepare('SELECT requests FROM discovery_windows WHERE window=?').get(day)?.requests;
  const query = async (expected: number) => {
   const response = await h.worker.fetch(makeRequest(), env);
   assert.equal(response.status, expected);
   if (expected !== 200) assert.equal((await response.json()).fallback, 'keyword');
  };
  setPolicy(billing);
  await query(200);
  db.prepare('UPDATE discovery_windows SET requests=0 WHERE window=?').run(billing.windowId);
  for (const time of ['2026-10-22T00:00:00+08:00', '2026-10-21T23:59:59Z']) {
   now = Date.parse(time);
   setPolicy(billing);
   await query(429);
   assert.equal(remaining(billing.windowId), 0);
   assert.equal(remaining('2026-10-22'), undefined);
   setPolicy({...billing, renewal: undefined, providerResetVerified: false});
   await query(503);
   assert.equal(remaining(billing.windowId), 0);
   assert.equal(remaining('2026-10-22'), undefined);
   assert.deepEqual(h.calls(), [1, 1]);
  }
  now = Date.parse('2026-10-22T00:00:00Z');
  for (const change of [{renewal: undefined}, {validUntil: new Date(now).toISOString()}, {noChargeBoundary: false}]) {
   setPolicy({...billing, ...change});
   await query(503);
   assert.equal(remaining('2026-10-22'), undefined);
  }
  assert.deepEqual(h.calls(), [1, 1]);
  setPolicy(billing);
  await query(200);
  await query(200);
  assert.equal(remaining('2026-10-22'), policy.limits.requests - 2);
  assert.equal(remaining(billing.windowId), 0);
  assert.deepEqual(h.calls(), [3, 3]);
 } finally { db.close(); }
});

test('Runtime configuration and policy failures identify stage without credentials or reader data',async()=>{
 const h=await fixture();h.setPolicy(policy);
 for(const stage of ['configuration','policy']){
  const env=stage==='configuration'?{...h.env,AI:undefined}:{...h.env,DISCOVERY_DB:{prepare(){throw new Error('private-query 203.0.113.9 private-secret');}}};
  const r=await h.worker.fetch(makeRequest(),env);assert.equal(r.status,503);const b=await r.json();assert.equal(b.diagnostic?.stage,stage);assert.equal(b.diagnostic.reason,stage==='configuration'?'ineligible':'failure');assert.equal(r.headers.get('X-Search-Request-Id'),b.diagnostic.requestId);assert.equal(r.headers.get('Access-Control-Allow-Origin'),'https://gcake119.github.io');assert.equal(r.headers.get('Cache-Control'),'no-store');assert.doesNotMatch(JSON.stringify(b),/private-query|203\.0\.113\.9|private-secret/);
 }assert.deepEqual(h.calls(),[0,0]);
});
test('Source download deadline is identified before any embedding or vector call',async()=>{
 const h=await fixture();h.setPolicy(policy);const fetcher:typeof fetch=async(_input,init)=>new Promise((_resolve,reject)=>{init?.signal?.addEventListener('abort',()=>reject(new Error('private-query 203.0.113.9')),{once:true});});
 const {createProductionWorker}=await import('../../apps/search-worker/src/runtime');const response=await createProductionWorker(fetcher).fetch(makeRequest(),h.env);assert.equal(response.status,503);const b=await response.json();assert.equal(b.diagnostic?.stage,'source_initial');assert.equal(b.diagnostic.reason,'timeout');assert.deepEqual(h.calls(),[0,0]);assert.doesNotMatch(JSON.stringify(b),/private-query|203\.0\.113\.9/);
});

test('Independent public assets start together and final source check does not redownload them',async()=>{
 const h=await fixture();h.setPolicy(policy);const calls:string[]=[];let startBoth!:()=>void;const both=new Promise<void>(r=>startBoth=r);let started=0;
 const fetcher:typeof fetch=async(input,init)=>{
  const u=String(input);calls.push(u);assert.equal(init?.cache,'no-store');assert.equal(init?.redirect,'manual');
  if(!u.endsWith('discovery-manifest.json')){started++;if(started===2)startBoth();await Promise.race([both,new Promise((_,reject)=>init?.signal?.addEventListener('abort',()=>reject(Error('shared deadline')),{once:true}))]);}
  return h.fetcher(input,init);
 };
 const {createProductionWorker}=await import('../../apps/search-worker/src/runtime');const r=await createProductionWorker(fetcher).fetch(makeRequest(),h.env);
 assert.equal(r.status,200);assert.equal((await r.json()).mode,'hybrid');assert.equal(calls.filter(u=>u.endsWith('discovery-manifest.json')).length,2);assert.equal(calls.filter(u=>u.endsWith('index.json')).length,1);assert.equal(calls.filter(u=>u.endsWith('passages.json')).length,1);assert.deepEqual(h.calls(),[1,1]);
});
test('Production final verification rejects changed asset identity even when corpus ID was reused',async()=>{
 const h=await fixture();h.setPolicy(policy);let reads=0,assets=0;
 const fetcher:typeof fetch=async(input,init)=>{const u=String(input);const r=await h.fetcher(input,init);if(!u.endsWith('discovery-manifest.json')){assets++;return r;}reads++;if(reads===2){const m=await r.json();m.assets.index.digest='f'.repeat(64);return Response.json(m);}return r;};
 const {createProductionWorker}=await import('../../apps/search-worker/src/runtime');const r=await createProductionWorker(fetcher).fetch(makeRequest(),h.env);assert.equal(r.status,409);assert.equal((await r.json()).fallback,'keyword');assert.equal(assets,2);assert.deepEqual(h.calls(),[1,1]);
});
test('Failed asset aborts its pending sibling and never reaches inference',async()=>{
 const h=await fixture();h.setPolicy(policy);let cancelled=false,started=false;
 const fetcher:typeof fetch=async(input,init)=>{const u=String(input);if(u.endsWith('index.json')){await Promise.resolve();return new Response('{}');}if(u.endsWith('passages.json')){started=true;return new Promise((_resolve,reject)=>{init?.signal?.addEventListener('abort',()=>{cancelled=true;reject(Error('sibling cancelled'));},{once:true});});}return h.fetcher(input,init);};
 const {createProductionWorker}=await import('../../apps/search-worker/src/runtime');const r=await createProductionWorker(fetcher).fetch(makeRequest(),h.env);assert.equal(r.status,503);assert.equal((await r.json()).diagnostic.reason,'invalid_response');assert.equal(started,true);assert.equal(cancelled,true);assert.deepEqual(h.calls(),[0,0]);
});

test('Both asset descriptors are validated before any full asset request',async()=>{
 const h=await fixture();h.setPolicy(policy);let assets=0;const fetcher:typeof fetch=async(input,init)=>{if(!String(input).endsWith('discovery-manifest.json')){assets++;return h.fetcher(input,init);}const m=await (await h.fetcher(input,init)).json();m.assets.passages.href='https://untrusted.invalid/passages.json';return Response.json(m);};
 const {createProductionWorker}=await import('../../apps/search-worker/src/runtime');const r=await createProductionWorker(fetcher).fetch(makeRequest(),h.env);assert.equal(r.status,503);assert.equal((await r.json()).diagnostic.stage,'source_initial');assert.equal(assets,0);assert.deepEqual(h.calls(),[0,0]);
});
for(const kind of ['changed','redirect','timeout'] as const)test('Manifest-only final check preserves '+kind+' rejection and never retries inference',async()=>{
 const h=await fixture();h.setPolicy(policy);let manifests=0,assets=0;const fetcher:typeof fetch=async(input,init)=>{if(!String(input).endsWith('discovery-manifest.json')){assets++;return h.fetcher(input,init);}if(++manifests===2){if(kind==='redirect')return new Response(null,{status:302,headers:{Location:'https://untrusted.invalid/'}});if(kind==='timeout')return new Promise((_resolve,reject)=>init?.signal?.addEventListener('abort',()=>reject(Error('deadline')),{once:true}));const m=await (await h.fetcher(input,init)).json();m.corpusId='b'.repeat(64);for(const k of ['index','passages'])m.assets[k].href=m.assets[k].href.replace(c.corpusId,m.corpusId);return Response.json(m);}return h.fetcher(input,init);};
 const {createProductionWorker}=await import('../../apps/search-worker/src/runtime');const r=await createProductionWorker(fetcher).fetch(makeRequest(),h.env);assert.equal(r.status,kind==='changed'?409:503);const b=await r.json();assert.equal(b.fallback,'keyword');if(kind!=='changed'){assert.equal(b.diagnostic.stage,'source_final');assert.equal(b.diagnostic.reason,kind==='timeout'?'timeout':'invalid_response');}assert.equal(assets,2);assert.deepEqual(h.calls(),[1,1]);
});

test('Ten-second public bodies complete without the old shared source or request timeout',async()=>{
 const h=await fixture();h.setPolicy(policy);let bodies=0;
 const fetcher:typeof fetch=async(input,init)=>{if(!String(input).endsWith('discovery-manifest.json')){bodies++;await new Promise<void>((resolve,reject)=>{const timer=setTimeout(resolve,10000);init?.signal?.addEventListener('abort',()=>{clearTimeout(timer);reject(Error('source deadline'));},{once:true});});}return h.fetcher(input,init);};
 const {createProductionWorker}=await import('../../apps/search-worker/src/runtime');const response=await createProductionWorker(fetcher).fetch(makeRequest(),h.env);assert.equal(response.status,200);assert.equal((await response.json()).mode,'hybrid');assert.equal(bodies,2);assert.deepEqual(h.calls(),[1,1]);
});

test('Incomplete public article bodies stop at the full-source budget before inference',async()=>{
 const h=await fixture();h.setPolicy(policy);let cancelled=0;
 const fetcher:typeof fetch=async(input,init)=>{
  if(String(input).endsWith('discovery-manifest.json'))return h.fetcher(input,init);
  return new Response(new ReadableStream({start(controller){init?.signal?.addEventListener('abort',()=>{cancelled++;controller.error(Error('body cancelled'));},{once:true});}}));
 };
 const {createProductionWorker}=await import('../../apps/search-worker/src/runtime');const response=await createProductionWorker(fetcher).fetch(makeRequest(),h.env);assert.equal(response.status,503);const b=await response.json();assert.equal(b.diagnostic.stage,'source_initial');assert.equal(b.diagnostic.reason,'timeout');assert.equal(cancelled,2);assert.deepEqual(h.calls(),[0,0]);
});

test('Equal content identity does not bypass changed provenance asset descriptors at final read',async()=>{
 const h=await fixture();h.setPolicy(policy);let manifests=0;
 const changed:typeof fetch=async(input,init)=>{
  const response=await h.fetcher(input,init);
  if(String(input).endsWith('discovery-manifest.json')&&++manifests===2){const m=await response.json();m.assets.index.digest='b'.repeat(64);return Response.json(m);}
  return response;
 };
 const {createProductionWorker}=await import('../../apps/search-worker/src/runtime');
 const r=await createProductionWorker(changed).fetch(makeRequest(),h.env);
 assert.equal(r.status,409);assert.equal((await r.json()).fallback,'keyword');assert.equal(manifests,2);
});

for (const [event, status, ai, vectors] of [
 ['healthy',200,1,1], ['quota',429,0,0],
 ['first',503,0,0], ['embedding',503,1,0], ['vector',503,1,1], ['final',503,1,1],
 ['lost-first',503,0,0], ['lost-embedding',503,1,0], ['lost-final',503,1,1],
 ['changed',503,1,0], ['conflict',409,1,1], ['deadline',503,1,0],
] as const) test('In-flight availability: '+event, async t => {
 const {db,database}=await admissionFixture();
 try {
  const h=await fixture();
  const {createProductionWorker}=await import('../../apps/search-worker/src/runtime');
  const {search}=await import('../../src/lib/discovery/search');
  const query='如何減少每天重複操作';
  const keyword=search(c,query);
  assert.equal(keyword.results[0].articleId,'local:automation');
  db.exec(await (await import('node:fs/promises')).readFile(new URL('../../apps/search-worker/migrations/0002_policy.sql',import.meta.url),'utf8'));
  const store=(p:SearchPolicy)=>db.prepare("INSERT OR REPLACE INTO discovery_policy VALUES ('active', ?)").run(JSON.stringify(p));
  store(policy);
  const l=policy.limits;
  db.prepare('INSERT INTO discovery_windows VALUES (?,?,?,?,?,?,?,?,?)')
    .run(policy.billing.windowId,Date.parse(policy.billing.validUntil),l.requests,l.tokens,l.units,l.vectorQueries,l.worker,event==='quota'?6:7,l.storage);
  const window=()=>db.prepare('SELECT * FROM discovery_windows').get()!;
  const before=window();
  const holds=()=>db.prepare('SELECT * FROM discovery_reservations').all();
  let atCall:ReturnType<typeof holds>|undefined;
  let lost=false,reads=0,manifests=0;
  const hit=(stage:string)=>{
   if(event==='lost-'+stage)lost=true;
   if(event===stage||event==='conflict'&&stage==='final')store({...policy,enabled:false});
   if(event==='changed'&&stage==='embedding')store({...policy,billing:{...policy.billing,id:'different'}});
  };
  if(event==='deadline')t.mock.timers.enable({apis:['setTimeout']});
  const binding={prepare(q:string){
   const st=database.prepare(q);
   if(q.includes('FROM discovery_policy')){
    const first=st.first;
    st.first=async <T>()=>{
     reads++;
     if(lost)throw Error('policy unavailable');
     if(event==='deadline'&&reads===3)t.mock.timers.tick(20000);
     return first<T>();
    };
   }
   return st;
  }};
  const urls:string[]=[];
  const fetcher:typeof fetch=async(input,init)=>{
   const url=String(input);
   urls.push(url);
   const response=await h.fetcher(input,init);
   if(url.endsWith('discovery-manifest.json')){
    hit(++manifests===1?'first':'final');
    if(event==='conflict'&&manifests===2){
     const m=await response.json();m.assets.index.digest='f'.repeat(64);
     return Response.json(m);
    }
   }
   return response;
  };
  const env={...h.env,DISCOVERY_DB:binding,
   AI:{async run(...args:Parameters<typeof h.env.AI.run>){
    atCall=holds();hit('embedding');return h.env.AI.run(...args);
   }},
   VECTOR_INDEX:{async query(...args:Parameters<typeof h.env.VECTOR_INDEX.query>){
    hit('vector');return h.env.VECTOR_INDEX.query(...args);
   }}
  };
  const res=await createProductionWorker(fetcher).fetch(makeRequest(),env);
  const body=await res.json();
  await new Promise(resolve=>setImmediate(resolve));
  const reserved=holds(),left=window();
  console.log(JSON.stringify({event,status:res.status,stage:body.diagnostic?.stage,reason:body.diagnostic?.reason,
   mode:body.mode,fallback:body.fallback,calls:h.calls(),reads,manifests,held:reserved[0]?.admission,remaining:left.admission}));
  assert.equal(res.status,status);
  assert.deepEqual(h.calls(),[ai,vectors]);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'),'https://gcake119.github.io');
  assert.ok(urls.length>=3&&urls.every(url=>url.startsWith('https://gcake119.github.io/gcake-dev/')));
  assert.equal(manifests,vectors===1?2:1);
  assert.deepEqual(search(c,query),keyword);
  if(status===200){
   assert.equal(body.mode,'hybrid');assert.equal(body.results[0].articleId,keyword.results[0].articleId);
  }else{
   assert.equal(body.fallback,'keyword');assert.equal(body.mode,undefined);assert.equal(body.results,undefined);
  }
  if(status===503)assert.equal(body.diagnostic.stage,'policy');
  if(event==='deadline')assert.equal(body.diagnostic.reason,'timeout');
  if(event==='conflict')assert.equal(body.code,'CORPUS_MISMATCH');
  if(event==='quota'){
   assert.equal(body.code,'QUOTA_EXCEEDED');assert.deepEqual(left,before);assert.deepEqual(reserved,[]);return;
  }
  assert.equal(reserved.length,1);
  if(ai)assert.deepEqual(reserved,atCall);
  const tokens=new TextEncoder().encode(query).length;
  const cost={requests:1,tokens,units:Math.ceil(tokens*policy.billing.rate*1e6)/1e6,vectorQueries:1,worker:1,storage:0,admission:7};
  for(const [name,amount] of Object.entries(cost)){
   assert.equal(reserved[0][name],amount);
   assert.equal(left[name],Number(before[name])-amount);
  }
  assert.equal(db.prepare('SELECT count FROM discovery_clients').get()?.count,1);
  assert.ok(reads<=4);
 }finally{db.close();}
});
