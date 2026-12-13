import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir,networkInterfaces} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';

test('局域网模式允许本机网卡地址和同源保存，继续检查来源与会话',async t=>{
 const addresses=Object.values(networkInterfaces()).flat().filter(a=>a.family==='IPv4'&&!a.internal&&
  /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(a.address));
 if(!addresses.length)return t.skip('当前没有局域网 IPv4 地址');
 const port=14332,lanHost=`${addresses[0].address}:${port}`;
 const dir=mkdtempSync(path.join(tmpdir(),'ptcg-lan-test-'));
 let child,cookie='';
 async function start(lan){
  child=spawn(process.execPath,['server.mjs',...(lan?['--lan']:[])],{
   cwd:fileURLToPath(new URL('..',import.meta.url)),env:{...process.env,PORT:String(port),PTCG_DATA_DIR:dir},stdio:['ignore','pipe','pipe'],
  });
  await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(new Error('服务启动超时')),10000);
   child.stdout.on('data',b=>{if(String(b).includes('PTCG 本地卡册已启动')){clearTimeout(timer);resolve();}});
   child.once('exit',()=>{clearTimeout(timer);reject(new Error('服务退出'));});
  });
 }
 async function stop(){if(child?.exitCode===null){const exited=once(child,'exit');child.kill();await exited;}}
 function request(route,{host='127.0.0.1',headers={},data}={}){
  return new Promise((resolve,reject)=>{
   const req=http.request({hostname:host,port,path:route,method:data===undefined?'GET':'POST',headers:{...(cookie?{cookie}:{}),...headers,...(data===undefined?{}:{'content-type':'application/json'})}},res=>{
    if(res.headers['set-cookie'])cookie=res.headers['set-cookie'][0].split(';')[0];
    let body='';res.setEncoding('utf8');res.on('data',chunk=>body+=chunk);res.on('end',()=>resolve({status:res.statusCode,body}));
   });
   req.on('error',reject);req.setTimeout(5000,()=>req.destroy(new Error('访问超时')));
   req.end(data===undefined?undefined:JSON.stringify(data));
  });
 }
 try{
  await start(false);
  assert.equal((await request('/api/session',{headers:{host:lanHost}})).status,403);
  await stop();await start(true);
  assert.equal((await request('/',{host:addresses[0].address})).status,200);
  assert.equal((await request('/api/register',{host:addresses[0].address,data:{username:'Tester',password:'test-password'}})).status,200);
  const session=await request('/api/session',{host:addresses[0].address});
  assert.equal(session.status,200);
  const token=JSON.parse(session.body).token;
  assert.equal((await request('/api/session',{headers:{host:'evil.example:'+port}})).status,403);
  assert.equal((await request('/api/state',{headers:{origin:'https://evil.example'}})).status,403);
  const headers={host:lanHost,origin:'http://'+lanHost,'x-ptcg-token':token};
  assert.equal((await request('/api/ai-deck-status',{headers:{...headers,'x-ptcg-token':'invalid'},data:{}})).status,403);
  const card={id:'SRC-001',setCode:'SRC',number:'001',language:'zh-CN',name:'测试牌'};
  assert.equal((await request('/api/restore',{headers,data:{revision:0,backup:{schemaVersion:1,cards:[card],collection:{[card.id]:1},decks:[]}}})).status,200);
  const saved=await request('/api/decks',{headers,data:{revision:1,name:'局域网卡组',notes:'',entries:[{id:card.id,quantity:1}]}});
  assert.equal(saved.status,200);
  assert.equal((await request('/api/decks',{headers,data:{revision:1,name:'过期提交',notes:'',entries:[{id:card.id,quantity:1}]}})).status,409);
  const state=JSON.parse((await request('/api/state')).body);
  assert.equal(state.decks.length,1);assert.equal(state.decks[0].name,'局域网卡组');
 }finally{await stop();rmSync(dir,{recursive:true,force:true});}
});
