import {createTestFetch} from './auth-client.mjs';
const fetch=createTestFetch();
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {compare} from '../lib/domain.mjs';

test('工艺张数：旧标记保留、按新增累加、重分配、事务回滚及备份兼容',async()=>{
  const dir=mkdtempSync(path.join(os.tmpdir(),'ptcg-finishes-test-'));
  const base='http://127.0.0.1:14328';let child,token,rev=0;
  const card={id:'CSV9C-001',setCode:'CSV9C',number:'001',name:'测试卡',language:'zh-CN'};
  const second={...card,id:'CSV9C-002',number:'002'};
  async function start(){
    child=spawn(process.execPath,['server.mjs'],{cwd:fileURLToPath(new URL('..',import.meta.url)),env:{...process.env,PORT:'14328',PTCG_DATA_DIR:dir},stdio:['ignore','pipe','pipe']});
    await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('server start timeout')),10000);child.stdout.on('data',data=>{if(String(data).includes('14328')){clearTimeout(timer);resolve();}});child.once('exit',()=>{clearTimeout(timer);reject(new Error('server exited'));});});
    token=await fetch(base+'/api/session').then(r=>r.json()).then(j=>j.token);
  }
  async function stop(){if(child&&child.exitCode===null)await new Promise(resolve=>{child.once('exit',resolve);child.kill();});}
  async function request(url,body,method='PUT'){
    const r=await fetch(base+url,body===undefined?{}:{method,headers:{'content-type':'application/json','x-ptcg-token':token},body:JSON.stringify({revision:rev,...body})});
    return {status:r.status,data:await r.json()};
  }
  async function success(url,body,method){const r=await request(url,body,method);assert.equal(r.status,200,JSON.stringify(r.data));if(r.data.revision!==undefined)rev=r.data.revision;return r.data;}
  const read=async()=> (await request('/api/state')).data;
  try{
    await start();
    let state=await success('/api/restore',{backup:{schemaVersion:1,cards:[card,second],collection:{[card.id]:6,[second.id]:9999},decks:[],collectionMarks:{[card.id]:{ball:true,masterBall:true}}}},'POST');
    assert.deepEqual(state.collectionFinishes,{});assert.deepEqual(state.collectionMarks[card.id],{ball:true,masterBall:true});
    state=await success('/api/collection',{id:card.id,quantity:8,finish:'ball',valuable:true});
    assert.deepEqual(state.collectionFinishes[card.id],{ball:2,masterBall:0,energyHolo:0});assert.ok(state.valueCards.includes(card.id));
    assert.equal(state.collectionMarks[card.id].ball,true); // Old quantities remain unknown.
    state=await success('/api/collection',{id:card.id,quantity:9,finish:'masterBall'});
    assert.deepEqual(state.collectionFinishes[card.id],{ball:2,masterBall:1,energyHolo:0});
    const comparison=compare([{id:card.id,quantity:9}],state.collection,state.cards);
    state=await success('/api/collection-finishes',{id:card.id,ball:2,masterBall:3});
    assert.equal(state.collection[card.id],9);assert.equal(state.collectionMarks[card.id],undefined);
    assert.deepEqual(compare([{id:card.id,quantity:9}],state.collection,state.cards),comparison);
    const beforeInvalid=await read();
    for(const body of [{ball:7,masterBall:3},{ball:-1,masterBall:0},{ball:1.5,masterBall:0},{ball:true,masterBall:0},{ball:1},{ball:'2',masterBall:0}]){
      assert.equal((await request('/api/collection-finishes',{id:card.id,...body})).status,400);
    }
    assert.equal((await request('/api/collection-finishes',{id:card.id,ball:1,masterBall:1,revision:rev-1})).status,409);
    assert.equal((await request('/api/collection',{id:card.id,quantity:9,finish:'ball'})).status,400);
    assert.equal((await request('/api/collection',{id:card.id,quantity:10,finish:'invalid'})).status,400);
    assert.deepEqual(await read(),beforeInvalid);
    state=await success('/api/collection',{id:card.id,quantity:10});assert.deepEqual(state.collectionFinishes[card.id],{ball:2,masterBall:3,energyHolo:0});
    assert.equal((await request('/api/collection',{id:card.id,quantity:4})).status,400);
    state=await success('/api/collection',{id:card.id,quantity:5});assert.deepEqual(state.collectionFinishes[card.id],{ball:2,masterBall:3,energyHolo:0});
    assert.equal((await request('/api/collection',{id:card.id,quantity:0})).status,400);
    state=await success('/api/collection-batch',{entries:[{id:card.id,quantity:2,finish:'ball'},{id:card.id,quantity:3,finish:'masterBall'},{id:card.id,quantity:1,finish:'other'}]},'POST');
    assert.equal(state.collection[card.id],11);assert.deepEqual(state.collectionFinishes[card.id],{ball:4,masterBall:6,energyHolo:0});
    const beforeRollback=await read();
    assert.equal((await request('/api/collection-batch',{entries:[{id:card.id,quantity:1,finish:'ball'},{id:second.id,quantity:1,finish:'masterBall',valuable:true}]},'POST')).status,400);
    assert.deepEqual(await read(),beforeRollback);
    assert.equal((await request('/api/collection-batch',{entries:[{id:card.id,quantity:1,finish:'invalid'}]},'POST')).status,400);
    const backup=(await request('/api/backup')).data;
    assert.deepEqual(backup.collectionFinishes[card.id],{ball:4,masterBall:6,energyHolo:0});
    await stop();await start();assert.deepEqual((await read()).collectionFinishes,backup.collectionFinishes);
    const beforeBadBackup=await read();
    for(const collectionFinishes of [{[card.id]:{ball:12,masterBall:0}},{UNKNOWN:{ball:1,masterBall:0}},[],{[card.id]:{ball:true,masterBall:0}}]){
      assert.equal((await request('/api/restore',{backup:{...backup,collectionFinishes}},'POST')).status,400);
    }
    assert.deepEqual(await read(),beforeBadBackup);
    state=await success('/api/collection-finishes',{id:card.id,ball:0,masterBall:0});assert.equal(state.collectionFinishes[card.id],undefined);assert.equal(state.collection[card.id],11);
    state=await success('/api/restore',{backup},'POST');assert.deepEqual(state.collectionFinishes[card.id],{ball:4,masterBall:6,energyHolo:0});
    const legacy={...backup,collectionMarks:{[card.id]:{ball:true,masterBall:false}}};delete legacy.collectionFinishes;
    state=await success('/api/restore',{backup:legacy},'POST');assert.deepEqual(state.collectionFinishes,{});assert.equal(state.collectionMarks[card.id].ball,true);
    state=await success('/api/collection',{id:card.id,quantity:0});assert.equal(state.collectionMarks[card.id],undefined);assert.equal(state.collection[card.id],0);
    assert.equal((await request('/api/collection-finishes',{id:card.id,ball:1,masterBall:0})).status,400);
  }finally{await stop();rmSync(dir,{recursive:true,force:true});}
});
