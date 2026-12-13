import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {openAccounts} from '../lib/accounts.mjs';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,rmSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

test('迁移保留旧data，登录后隔离收藏、卡组、备份、AI结果和会话',async()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'ptcg-accounts-test-'));
 const legacy=new DatabaseSync(path.join(dir,'ptcg.sqlite'));
 legacy.exec(`PRAGMA journal_mode=WAL;
  CREATE TABLE cards(id TEXT PRIMARY KEY,payload TEXT NOT NULL);
  CREATE TABLE collection(id TEXT PRIMARY KEY,quantity INTEGER NOT NULL);
  CREATE TABLE decks(id TEXT PRIMARY KEY,name TEXT NOT NULL,notes TEXT NOT NULL,entries TEXT NOT NULL,updatedAt TEXT NOT NULL);`);
 const card={id:'CSV1C-001',setCode:'CSV1C',number:'001',name:'测试卡',language:'zh-CN',description:'测试效果',category:'Pokemon'};
 legacy.prepare('INSERT INTO cards VALUES(?,?)').run(card.id,JSON.stringify(card));
 legacy.prepare('INSERT INTO collection VALUES(?,?)').run(card.id,3);
 legacy.prepare('INSERT INTO decks VALUES(?,?,?,?,?)').run('original','原卡组','备注',JSON.stringify([{id:card.id,quantity:2}]),'2026-12-07T00:00:00Z');
 const ai={baseline:{name:'旧AI结果'},upgrade:{name:'旧强化结果'}};
 writeFileSync(path.join(dir,'ai-deck-latest.json'),JSON.stringify(ai));
 const accounts=openAccounts(dir);
 const first=await accounts.create('KiddT','123456',{importLegacy:true});
 assert.equal(legacy.prepare('SELECT quantity FROM collection').get().quantity,3);
 assert.equal(readdirSync(path.join(dir,'migration-backups')).length,1);
 assert.deepEqual(JSON.parse(readFileSync(path.join(dir,'accounts',first.id,'ai-deck-latest.json'))),ai);
 assert.equal(legacy.prepare('SELECT name FROM decks').get().name,'原卡组');
 accounts.close();legacy.close();

 const base='http://127.0.0.1:14334';let child;
 async function start(){
  child=spawn(process.execPath,['server.mjs'],{cwd:fileURLToPath(new URL('..',import.meta.url)),env:{...process.env,PORT:'14334',PTCG_DATA_DIR:dir},stdio:['ignore','pipe','pipe']});
  await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(new Error('start timeout')),10000);
   child.stdout.on('data',b=>{if(String(b).includes('14334')){clearTimeout(timer);resolve();}});
   child.once('exit',()=>{clearTimeout(timer);reject(new Error('server exited'));});
  });
 }
 async function stop(){if(child?.exitCode===null){const exited=once(child,'exit');child.kill();await exited;}}
 async function request(route,{session,data,method='POST',headers={}}={}){
  const response=await fetch(base+route,{method:data===undefined?'GET':method,headers:{...(session?{cookie:session.cookie,'x-ptcg-token':session.token}:{}),...headers,...(data===undefined?{}:{'content-type':'application/json'})},body:data===undefined?undefined:JSON.stringify(data)});
  const body=await response.json();
  return {status:response.status,data:body,cookie:response.headers.get('set-cookie')?.split(';')[0],cookieHeader:response.headers.get('set-cookie')};
 }
 try{
  await start();
  for(const route of ['/api/state','/api/backup','/api/ai-deck-status'])assert.equal((await request(route,{...(route.endsWith('status')?{data:{}}:{})})).status,401);
  assert.deepEqual((await request('/api/session')).data,{user:null,token:null});
  assert.equal((await request('/api/login',{data:{username:'KiddT',password:'wrong-password'}})).status,401);
  const signed=await request('/api/login',{data:{username:'kiddt',password:'123456'}});
  assert.equal(signed.status,200);assert.equal(signed.data.user.username,'KiddT');
  assert.match(signed.cookieHeader,/HttpOnly/);assert.match(signed.cookieHeader,/SameSite=Strict/);
  const a={cookie:signed.cookie,token:signed.data.token};
  const aState=(await request('/api/state',{session:a})).data;
  assert.equal(aState.collection[card.id],3);assert.equal(aState.decks[0].name,'原卡组');
  assert.deepEqual((await request('/api/ai-deck-status',{session:a,data:{}})).data.result,ai);
  assert.equal((await request('/api/register',{data:{username:'KIDDT',password:'123456'}})).status,409);
  const registered=await request('/api/register',{data:{username:'SecondUser',password:'123456'}});
  assert.equal(registered.status,200);
  const b={cookie:registered.cookie,token:registered.data.token};
  const bState=(await request('/api/state',{session:b})).data;
  assert.deepEqual(bState.collection,{});assert.deepEqual(bState.cards,[]);assert.deepEqual(bState.decks,[]);
  assert.equal((await request('/api/ai-deck-status',{session:b,data:{}})).data.status,'idle');
  assert.equal((await request('/api/ai-deck-status',{session:b,data:{},headers:{'x-ptcg-token':a.token}})).status,403);
  for(const method of ['PUT','DELETE'])assert.equal((await request('/api/decks/original',{session:b,data:{revision:0,name:'越权',notes:'',entries:[{id:card.id,quantity:1}]},method})).status,404);
  const empty={schemaVersion:1,cards:[],collection:{},decks:[]};
  assert.equal((await request('/api/restore',{session:b,data:{revision:0,backup:empty}})).status,200);
  assert.deepEqual((await request('/api/state',{session:a})).data,aState);
  const userDb=new DatabaseSync(path.join(dir,'accounts.sqlite'),{readOnly:true});
  const users=userDb.prepare('SELECT salt,password_hash FROM users').all();
  assert.equal(users.length,2);assert.notEqual(users[0].salt,users[1].salt);assert.notEqual(users[0].password_hash,users[1].password_hash);
  assert.ok(users.every(user=>user.password_hash!=='123456'));
  assert.ok(userDb.prepare('SELECT session_hash FROM sessions').all().every(row=>!a.cookie.includes(row.session_hash)));
  userDb.close();
  await stop();await start();
  assert.equal((await request('/api/session',{session:a})).data.user.username,'KiddT');
  assert.equal((await request('/api/logout',{session:a,data:{}})).status,200);
  assert.equal((await request('/api/state',{session:a})).status,401);
  assert.equal((await request('/api/state',{session:b})).status,200);
  assert.equal((await request('/api/change-password',{data:{currentPassword:'123456',newPassword:'next-password'}})).status,401);
  const firstLogin=await request('/api/login',{data:{username:'KiddT',password:'123456'}});
  const secondLogin=await request('/api/login',{data:{username:'KiddT',password:'123456'}});
  const firstSession={cookie:firstLogin.cookie,token:firstLogin.data.token};
  const secondSession={cookie:secondLogin.cookie,token:secondLogin.data.token};
  assert.equal((await request('/api/change-password',{session:firstSession,data:{currentPassword:'123456',newPassword:'next-password'},headers:{'x-ptcg-token':'invalid'}})).status,403);
  assert.equal((await request('/api/change-password',{session:firstSession,data:{currentPassword:'wrong-password',newPassword:'next-password'}})).status,400);
  assert.equal((await request('/api/change-password',{session:firstSession,data:{currentPassword:'123456',newPassword:'short'}})).status,400);
  assert.equal((await request('/api/state',{session:firstSession})).status,200);
  const [changed,oldLogin]=await Promise.all([
    request('/api/change-password',{session:firstSession,data:{currentPassword:'123456',newPassword:'next-password',userId:registered.data.user.id}}),
    request('/api/login',{data:{username:'KiddT',password:'123456'}}),
  ]);
  assert.equal(changed.status,200);assert.match(changed.cookieHeader,/Max-Age=0/);
  if(oldLogin.status===200)assert.equal((await request('/api/state',{session:{cookie:oldLogin.cookie,token:oldLogin.data.token}})).status,401);
  else assert.equal(oldLogin.status,401);
  for(const session of [firstSession,secondSession])assert.equal((await request('/api/state',{session})).status,401);
  assert.equal((await request('/api/state',{session:b})).status,200);
  assert.equal((await request('/api/login',{data:{username:'KiddT',password:'123456'}})).status,401);
  const newLogin=await request('/api/login',{data:{username:'KiddT',password:'next-password'}});
  assert.equal(newLogin.status,200);
  const updatedSession={cookie:newLogin.cookie,token:newLogin.data.token};
  assert.deepEqual((await request('/api/state',{session:updatedSession})).data,aState);
  await stop();await start();
  assert.equal((await request('/api/login',{data:{username:'KiddT',password:'next-password'}})).status,200);
 }finally{await stop();rmSync(dir,{recursive:true,force:true});}
});
