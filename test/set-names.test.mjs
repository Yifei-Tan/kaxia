import {createTestFetch} from './auth-client.mjs';
const fetch=createTestFetch();
import test from 'node:test';
import assert from 'node:assert/strict';
import {createMarketProvider} from '../lib/market-prices.mjs';
import {setDisplayName,purchasePlan} from '../lib/domain.mjs';
import {spawn} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';

test('名称查询仅采用编号匹配的简中中文名，每次重试重新读取索引',async()=>{
 let reads=0;
 const provider=createMarketProvider(async(url,json=true)=>{
  if(!json)return '<script src="/b/abc123/js/main.mjs"></script>';
  reads++;
  return {generatedAt:'2026-12-07T00:00:00Z',sets:reads===1?{}:{
   a:{c:'NEWC',n:'新扩展包',l:'zh-CN'},b:{c:'JAPC',n:'日文名称',l:'ja-JP'},
   c:{c:'ENGC',n:'English Name',l:'zh-CN'},d:{c:'AMBIC',n:'一种名称',l:'zh-CN'},e:{c:'AMBIC',n:'另一名称',l:'zh-CN'},
  }};
 });
 const codes=['newc','JAPC','ENGC','AMBIC'];
 assert.deepEqual(await provider.setNames(codes),{});
 const names=await provider.setNames(codes);
 assert.deepEqual(Object.keys(names),['NEWC']);
 assert.equal(setDisplayName('newc',names),'新扩展包');
 assert.equal(setDisplayName('missing'),'未收录中文名称');
 assert.equal(setDisplayName('CSV10.5C'),'黑雷奔流');assert.equal(setDisplayName('CSV10.6C'),'白焰迸涌');assert.equal(setDisplayName('CBB7C'),'宝石包 VOL.7');
 const cards=[{id:'NEWC-001',setCode:'NEWC',name:'测试牌'}];
 assert.equal(purchasePlan([{id:'NEWC-001',quantity:1}],{},cards,{setNames:names}).selected[0].label,'新扩展包');
});

test('刷新失败可重试、请求合并、成功持久化，收藏和卡组修订号不变',async()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'ptcg-setnames-'));
 const mock=path.join(dir,'mock.mjs');
 writeFileSync(mock,`let reads=0;globalThis.fetch=async(url)=>{
  if(String(url)==='https://www.laijika.com/db')return new Response('<script src="/b/abc123/js/main.mjs"></script>');
  reads++;await new Promise(r=>setTimeout(r,60));
  if(reads===1)throw new Error('offline');
  if(reads>2)throw new Error('successful names should be cached');
  return Response.json({generatedAt:'2026-12-07T00:00:00Z',sets:{a:{c:'NEWC',n:'新扩展包',l:'zh-CN'}}});
 };`);
 const base='http://127.0.0.1:14333';let child,token;
 async function start(){
  child=spawn(process.execPath,['--import',mock,'server.mjs'],{cwd:fileURLToPath(new URL('..',import.meta.url)),env:{...process.env,PORT:'14333',PTCG_DATA_DIR:dir},stdio:['ignore','pipe','pipe']});
  await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(new Error('start timeout')),10000);
   child.stdout.on('data',b=>{if(String(b).includes('14333')){clearTimeout(timer);resolve();}});
   child.once('exit',()=>{clearTimeout(timer);reject(new Error('server exited'));});
  });
  token=(await(await fetch(base+'/api/session')).json()).token;
 }
 async function stop(){if(child?.exitCode===null){const ended=once(child,'exit');child.kill();await ended;}}
 async function request(url,data){
  const response=await fetch(base+url,data===undefined?{}:{method:'POST',headers:{'content-type':'application/json','x-ptcg-token':token},body:JSON.stringify(data)});
  return {status:response.status,data:await response.json()};
 }
 try{
  await start();
  const card={id:'NEWC-001',setCode:'NEWC',number:'001',language:'zh-CN',name:'测试牌'};
  const backup={schemaVersion:1,cards:[card],collection:{[card.id]:2},decks:[{id:'test',name:'自定义卡组',notes:'',entries:[{id:card.id,quantity:1}]}]};
  assert.equal((await request('/api/restore',{revision:0,backup})).status,200);
  const before=(await request('/api/state')).data;
  assert.equal((await request('/api/set-names-refresh',{})).status,502);
  const responses=await Promise.all([request('/api/set-names-refresh',{}),request('/api/set-names-refresh',{})]);
  for(const r of responses){assert.equal(r.status,200);assert.equal(r.data.names.NEWC.name,'新扩展包');assert.deepEqual(r.data.pending,[]);}
  assert.equal((await request('/api/set-names-refresh',{})).status,200);
  const after=(await request('/api/state')).data;
  assert.deepEqual({...after,setNames:{}},before);
  const saved=(await request('/api/backup')).data;
  await stop();await start();
  assert.equal((await request('/api/state')).data.setNames.NEWC.name,'新扩展包');
  assert.equal((await request('/api/restore',{revision:after.revision,backup:saved})).status,200);
 }finally{await stop();rmSync(dir,{recursive:true,force:true});}
});
