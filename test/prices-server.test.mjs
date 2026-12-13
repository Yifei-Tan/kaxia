import {createTestFetch} from './auth-client.mjs';
const fetch=createTestFetch();
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {valueSummary} from '../lib/prices.mjs';

test('价值标价接口：工艺校验、候选确认、手填优先、冲突、价格保留与备份恢复',async()=>{
 const dir=mkdtempSync(path.join(os.tmpdir(),'ptcg-price-test-')),base='http://127.0.0.1:14330';let child,token,rev=0;
 const a={id:'CSV9.5C-057',setCode:'CSV9.5C',number:'057',name:'雷伊布',language:'zh-CN'},b={id:'CSM1AC-002',setCode:'CSM1aC',number:'002',name:'小火龙',language:'zh-CN'};
 async function start(offline=false,delay=0){
  child=spawn(process.execPath,['--import','./test/mock-market.mjs','server.mjs'],{cwd:fileURLToPath(new URL('..',import.meta.url)),env:{...process.env,PORT:'14330',PTCG_DATA_DIR:dir,PTCG_TEST_MARKET_FAIL:offline?'1':'0',PTCG_TEST_MARKET_DELAY:String(delay)},stdio:['ignore','pipe','pipe']});
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('start timeout')),10000);child.stdout.on('data',d=>{if(String(d).includes('14330')){clearTimeout(timer);resolve();}});child.once('exit',()=>{clearTimeout(timer);reject(new Error('server exited'));});});
  token=await fetch(base+'/api/session').then(r=>r.json()).then(j=>j.token);
 }
 async function stop(){if(child&&child.exitCode===null)await new Promise(resolve=>{child.once('exit',resolve);child.kill();});}
 async function request(url,body,method='PUT'){
  const r=await fetch(base+url,body===undefined?{}:{method,headers:{'content-type':'application/json','x-ptcg-token':token},body:JSON.stringify({revision:rev,...body})});return {status:r.status,data:await r.json()};
 }
 async function success(url,body,method){const r=await request(url,body,method);assert.equal(r.status,200,JSON.stringify(r.data));if(r.data.revision!==undefined)rev=r.data.revision;return r.data;}
 const read=async()=>(await request('/api/state')).data;
 async function batch(mode){const r=await request('/api/value-prices-batch',{mode},'POST');assert.equal(r.status,202);let job;for(let i=0;i<100;i++){job=(await request('/api/value-prices-batch-status',{},'POST')).data;if(job.status!=='running')return job;await new Promise(r=>setTimeout(r,25));}assert.fail('batch timeout');}
 try{
  await start();
  let s=await success('/api/restore',{backup:{schemaVersion:1,cards:[a,b],collection:{[a.id]:6,[b.id]:1},valueCards:[a.id,b.id],collectionFinishes:{[a.id]:{ball:2,masterBall:1,energyHolo:0},[b.id]:{ball:0,masterBall:0,energyHolo:1}},decks:[]}},'POST');
  s=await success('/api/value-prices',{id:a.id,finish:'other',amount:'10.10',asOf:'2026-11-04',source:'manual'});
  s=await success('/api/value-prices',{id:a.id,finish:'ball',amount:'2.25',asOf:'2026-11-04',source:'jihuanshe-manual'});
  s=await success('/api/value-prices',{id:a.id,finish:'masterBall',amount:'0'});
  assert.deepEqual(valueSummary([a.id,b.id],s),{amountCents:3480,priced:6,total:7,unpriced:1});
  const beforeInvalid=await read();
  for(const extra of [{amount:''},{amount:'1.005'},{amount:-1},{finish:'unknown'},{asOf:'2026-02-30'},{source:'auto'},{sourceUrl:'javascript:alert(1)'}])assert.equal((await request('/api/value-prices',{id:a.id,finish:'other',amount:'2',...extra})).status,400);
  assert.equal((await request('/api/value-prices',{id:a.id,finish:'other',amount:'3',revision:rev-1})).status,409);
  assert.deepEqual(await read(),beforeInvalid);
  const preview=await success('/api/value-price-candidates',{id:a.id},'POST');assert.equal(preview.candidates.length,3);assert.deepEqual(await read(),beforeInvalid);
  const ball=preview.candidates.find(c=>c.suggestedFinish==='ball');
  assert.equal((await request('/api/value-market-price',{id:a.id,finish:'masterBall',key:ball.key})).status,400);
  assert.equal((await request('/api/value-market-price',{id:a.id,finish:'ball',key:'forged'})).status,409);
  s=await success('/api/value-market-price',{id:a.id,finish:'ball',key:ball.key,amountCents:1});
  assert.equal(s.valuePrices[a.id].ball.market.amountCents,522);assert.equal(s.valuePrices[a.id].ball.manual.amountCents,225);
  assert.equal(valueSummary([a.id,b.id],s).amountCents,3480);
  const beforeAuto=await read();
  const automatic=await batch('auto');assert.equal(automatic.status,'complete');assert.equal(automatic.counts.updated,3);assert.equal(automatic.counts.review,1);
  const afterAuto=await read();rev=afterAuto.revision;
  assert.equal(rev,beforeAuto.revision+1);assert.equal(afterAuto.valuePrices[b.id],undefined);assert.deepEqual(afterAuto.valuePrices[a.id].ball.manual,beforeAuto.valuePrices[a.id].ball.manual);
  assert.deepEqual(afterAuto.collection,beforeAuto.collection);assert.deepEqual(afterAuto.collectionFinishes,beforeAuto.collectionFinishes);
  const beforePreview=await read(),bulk=await batch('preview');assert.equal(bulk.counts.ready,3);assert.equal(bulk.counts.review,1);assert.deepEqual(await read(),beforePreview);
  const energy=bulk.rows.find(r=>r.id===b.id),flashChoice=energy.candidates.find(c=>c.sourceFinish==='闪');
  const selections=bulk.rows.filter(r=>r.status==='ready').map(r=>({id:r.id,finish:r.finish,key:r.selectedKey}));
  assert.equal((await request('/api/value-prices-batch-apply',{jobId:bulk.id,selections:[...selections,{id:b.id,finish:'energyHolo',key:flashChoice.key}]},'POST')).status,400);
  assert.deepEqual(await read(),beforePreview);
  assert.equal((await request('/api/value-prices-batch-apply',{jobId:bulk.id,selections,revision:rev-1},'POST')).status,409);
  assert.equal((await request('/api/value-prices-batch-apply',{jobId:bulk.id,selections:[null]},'POST')).status,400);
  s=await success('/api/value-prices-batch-apply',{jobId:bulk.id,selections:[...selections,{id:b.id,finish:'energyHolo',key:flashChoice.key,finishConfirmed:true}]},'POST');
  assert.equal(s.valuePrices[b.id].energyHolo.market.amountCents,346);assert.equal(valueSummary([a.id,b.id],s).amountCents,3826);
  const rebound=await batch('auto');assert.equal(rebound.counts.updated,4);s=await read();rev=s.revision;
  const old=await success('/api/value-price-candidates',{id:b.id},'POST'),flash=old.candidates.find(c=>c.sourceFinish==='闪');
  assert.equal((await request('/api/value-market-price',{id:b.id,finish:'energyHolo',key:flash.key})).status,400);
  s=await success('/api/value-market-price',{id:b.id,finish:'energyHolo',key:flash.key,finishConfirmed:true});
  assert.equal(valueSummary([a.id,b.id],s).amountCents,3826);
  s=await success('/api/value-prices',{id:a.id,finish:'ball',mode:'manual'},'DELETE');assert.equal(s.valuePrices[a.id].ball.manual,undefined);
  assert.equal(valueSummary([a.id,b.id],s).amountCents,4420);
  assert.deepEqual(s.collection,beforeInvalid.collection);assert.deepEqual(s.collectionFinishes,beforeInvalid.collectionFinishes);assert.deepEqual(s.valueCards,beforeInvalid.valueCards);assert.deepEqual(s.decks,beforeInvalid.decks);
  const backup=(await request('/api/backup')).data;
  await stop();await start(false,50);
  assert.equal((await request('/api/value-prices-batch',{mode:'auto'},'POST')).status,202);
  s=await success('/api/value-prices',{id:b.id,finish:'energyHolo',mode:'market'},'DELETE');
  let concurrent;
  for(let i=0;i<100;i++){concurrent=(await request('/api/value-prices-batch-status',{},'POST')).data;if(concurrent.status!=='running')break;await new Promise(r=>setTimeout(r,25));}
  assert.equal(concurrent.status,'complete');assert.equal(concurrent.rows.find(r=>r.id===b.id).status,'skipped');assert.match(concurrent.rows.find(r=>r.id===b.id).reason,/修改或删除/);
  s=await read();rev=s.revision;assert.equal(s.valuePrices[b.id],undefined);
  s=await success('/api/restore',{backup},'POST');
  await stop();await start(true);assert.deepEqual((await read()).valuePrices,backup.valuePrices);
  assert.equal((await request('/api/value-price-candidates',{id:a.id},'POST')).status,502);assert.deepEqual((await read()).valuePrices,backup.valuePrices);
  const invalidQuote={...backup,valuePrices:{[a.id]:{other:{manual:{...backup.valuePrices[a.id].other.manual,amountCents:'wrong'}}}}};
  assert.equal((await request('/api/restore',{backup:invalidQuote},'POST')).status,400);
  const legacy={...backup};delete legacy.valuePrices;
  s=await success('/api/restore',{backup:legacy},'POST');assert.deepEqual(s.valuePrices,{});assert.deepEqual(s.collection,backup.collection);
  s=await success('/api/restore',{backup},'POST');assert.deepEqual(s.valuePrices,backup.valuePrices);
  s=await success('/api/value-cards',{id:a.id,valuable:false});assert.deepEqual(s.valuePrices,backup.valuePrices);
  assert.equal((await request('/api/value-prices',{id:a.id,finish:'other',amount:1})).status,400);
 }finally{await stop();rmSync(dir,{recursive:true,force:true});}
});
