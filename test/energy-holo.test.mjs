import {openAccounts} from '../lib/accounts.mjs';
import {createTestFetch} from './auth-client.mjs';
const fetch=createTestFetch();
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

test('能量闪：旧数据库迁移、单张与批量累加、合计上限、持久化和旧备份恢复',async()=>{
  const dir=mkdtempSync(path.join(os.tmpdir(),'ptcg-energy-holo-test-'));
  const base='http://127.0.0.1:14329';let child,token,rev=0;
  const card={id:'CSV9C-001',setCode:'CSV9C',number:'001',name:'测试宝可梦',language:'zh-CN'};
  // Seed the previous three-column schema with real finish quantities.
  const oldDb=new DatabaseSync(path.join(dir,'ptcg.sqlite'));
  oldDb.exec('CREATE TABLE cards(id TEXT PRIMARY KEY,payload TEXT NOT NULL);CREATE TABLE collection(id TEXT PRIMARY KEY REFERENCES cards(id),quantity INTEGER NOT NULL);CREATE TABLE collection_finishes(id TEXT PRIMARY KEY REFERENCES cards(id),ball INTEGER NOT NULL,master_ball INTEGER NOT NULL);');
  oldDb.prepare('INSERT INTO cards VALUES(?,?)').run(card.id,JSON.stringify(card));
  oldDb.prepare('INSERT INTO collection VALUES(?,?)').run(card.id,6);
  oldDb.prepare('INSERT INTO collection_finishes VALUES(?,?,?)').run(card.id,2,1);
  oldDb.close();
  const accounts=openAccounts(dir);
  await accounts.create('Tester','test-password',{importLegacy:true});
  accounts.close();
  async function start(){
    child=spawn(process.execPath,['server.mjs'],{cwd:fileURLToPath(new URL('..',import.meta.url)),env:{...process.env,PORT:'14329',PTCG_DATA_DIR:dir},stdio:['ignore','pipe','pipe']});
    await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('server start timeout')),10000);child.stdout.on('data',data=>{if(String(data).includes('14329')){clearTimeout(timer);resolve();}});child.once('exit',()=>{clearTimeout(timer);reject(new Error('server exited'));});});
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
    let state=await read();assert.equal(state.collection[card.id],6);
    assert.deepEqual(state.collectionFinishes[card.id],{ball:2,masterBall:1,energyHolo:0});
    const oldBackup=(await request('/api/backup')).data;delete oldBackup.collectionFinishes[card.id].energyHolo;
    state=await success('/api/collection',{id:card.id,quantity:8,finish:'energyHolo'});
    assert.deepEqual(state.collectionFinishes[card.id],{ball:2,masterBall:1,energyHolo:2});
    state=await success('/api/collection-batch',{entries:[{id:card.id,quantity:3,finish:'energyHolo'},{id:card.id,quantity:1,finish:'ball'}]},'POST');
    assert.equal(state.collection[card.id],12);assert.deepEqual(state.collectionFinishes[card.id],{ball:3,masterBall:1,energyHolo:5});
    state=await success('/api/collection-finishes',{id:card.id,ball:3,masterBall:1}); // An older client must not erase energy holo.
    assert.equal(state.collectionFinishes[card.id].energyHolo,5);
    const beforeInvalid=await read();
    for(const energyHolo of [-1,1.5,false,'2',null,10000,9])assert.equal((await request('/api/collection-finishes',{id:card.id,ball:3,masterBall:1,energyHolo})).status,400);
    assert.equal((await request('/api/collection',{id:card.id,quantity:12,finish:'energyHolo'})).status,400);
    assert.equal((await request('/api/collection',{id:card.id,quantity:8})).status,400);
    assert.deepEqual(await read(),beforeInvalid);
    state=await success('/api/collection-finishes',{id:card.id,ball:1,masterBall:0,energyHolo:10});assert.equal(state.collection[card.id],12);
    state=await success('/api/collection',{id:card.id,quantity:13});assert.equal(state.collectionFinishes[card.id].energyHolo,10);
    const backup=(await request('/api/backup')).data;
    await stop();await start();assert.deepEqual((await read()).collectionFinishes[card.id],{ball:1,masterBall:0,energyHolo:10});
    for(const energyHolo of [13,'10',-1])assert.equal((await request('/api/restore',{backup:{...backup,collectionFinishes:{[card.id]:{ball:1,masterBall:0,energyHolo}}}},'POST')).status,400);
    state=await success('/api/restore',{backup:oldBackup},'POST');assert.equal(state.collection[card.id],6);assert.deepEqual(state.collectionFinishes[card.id],{ball:2,masterBall:1,energyHolo:0});
    state=await success('/api/restore',{backup},'POST');assert.deepEqual(state.collectionFinishes[card.id],{ball:1,masterBall:0,energyHolo:10});
    state=await success('/api/collection-finishes',{id:card.id,ball:0,masterBall:0,energyHolo:2});assert.equal(state.collectionFinishes[card.id].energyHolo,2); // Energy-only rows are retained.
    state=await success('/api/collection-finishes',{id:card.id,ball:0,masterBall:0,energyHolo:0});assert.equal(state.collectionFinishes[card.id],undefined);
    state=await success('/api/collection',{id:card.id,quantity:0});assert.equal(state.collection[card.id],0);
  }finally{await stop();rmSync(dir,{recursive:true,force:true});}
});
