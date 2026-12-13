import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {writeFileSync,existsSync} from 'node:fs';
import {generateAIDeck,validateAIResult} from '../lib/ai-deck.mjs';
import {generateAIDeckSubstitution} from '../lib/ai-substitution.mjs';
const energy={id:'E-001',name:'基本火能量',language:'zh-CN',category:'Energy',description:''};
const pokemon={id:'P-001',name:'测试宝可梦',language:'zh-CN',category:'Pokemon',description:'【火】招式20'};
const other={...pokemon,id:'P-002',name:'另一只宝可梦'};
const snapshot={revision:3,cards:[energy,pokemon,other],collection:{'E-001':56,'P-001':4}};
const result=()=>({baseline:{name:'基础版',entries:[{id:'P-001',quantity:4},{id:'E-001',quantity:56}],guide:'起手与能量配置'},upgrade:{name:'强化版',entries:[{id:'P-001',quantity:3},{id:'P-002',quantity:1},{id:'E-001',quantity:56}],guide:'换入一张增强进攻'},explanation:'测试建议'});
test('验证60张基础库存、未持有换牌与基本能量',()=>{
 const r=validateAIResult(result(),snapshot,1);assert.equal(r.changes,1);assert.equal(r.missing[0].id,'P-002');assert.equal(r.inventoryRevision,3);
 const invalid=result();invalid.baseline.entries[0].quantity=5;invalid.baseline.entries[1].quantity=55;assert.throws(()=>validateAIResult(invalid,snapshot,6),/超过4张/);
 const short=result();short.upgrade.entries.pop();assert.throws(()=>validateAIResult(short,snapshot,6),/60张/);
 assert.throws(()=>validateAIResult(result(),{...snapshot,collection:{'E-001':55,'P-001':3}},1),/库存|收藏/);
 const tooMany=result();tooMany.upgrade.entries[0].quantity=2;tooMany.upgrade.entries[1].quantity=2;assert.throws(()=>validateAIResult(tooMany,snapshot,1),/替换张数/);
 const unknown=result();unknown.upgrade.entries[1].id='FAKE';assert.throws(()=>validateAIResult(unknown,snapshot,6),/没有资料/);
});
function fakeRun(payload,{code=0,hang=false}={}){let directory,argsSeen;
 const run=(cli,args,options)=>{directory=options.cwd;argsSeen=args;const child=new EventEmitter();child.stdin=new PassThrough();child.stdout=new PassThrough();child.stderr=new PassThrough();child.kill=()=>{queueMicrotask(()=>child.emit('close',1));return true;};child.stdin.on('finish',()=>{if(hang)return;writeFileSync(args[args.indexOf('--output-last-message')+1],JSON.stringify(payload));queueMicrotask(()=>child.emit('close',code));});return child;};return {run,dir:()=>directory,args:()=>argsSeen};}
test('CLI通过stdin传入，结果读取校验及清理',async()=>{const f=fakeRun(result());const task=generateAIDeck(snapshot,{},f.run);const r=await task.promise;assert.equal(r.baseline.entries.length,2);assert.ok(f.args().includes('read-only'));assert.equal(existsSync(f.dir()),false);});
test('CLI退出失败与取消任务清理',async()=>{const f=fakeRun(result(),{code:1});await assert.rejects(generateAIDeck(snapshot,{},f.run).promise,/生成失败/);assert.equal(existsSync(f.dir()),false);const h=fakeRun(null,{hang:true});const t=generateAIDeck(snapshot,{},h.run);t.cancel();await assert.rejects(t.promise,/取消/);assert.equal(existsSync(h.dir()),false);});
test('未满足生成前置条件不会启动CLI',()=>{assert.throws(()=>generateAIDeck(snapshot,{maxChanges:0}),/替换/);assert.throws(()=>generateAIDeck({...snapshot,collection:{}},{}),/宝可梦收藏/);});

const reprint={...pokemon,id:'P-011'};
const trainer={id:'T-001',name:'缺少的道具',language:'zh-CN',category:'Trainer',description:'检索'};
const substitute={...trainer,id:'T-002',name:'已持有的道具'};
const alternateSubstitute={...substitute,id:'T-003'};
const original={id:'original',name:'原卡组',entries:[
 {id:pokemon.id,quantity:3},{id:reprint.id,quantity:1},{id:trainer.id,quantity:2},{id:energy.id,quantity:54},
]};
const substitutionSnapshot={revision:4,decks:[original],cards:[energy,pokemon,reprint,other,trainer,substitute,alternateSubstitute],
 collection:{[pokemon.id]:1,[reprint.id]:2,[other.id]:1,[substitute.id]:2}};
const substitutionAnswer=()=>({guide:'保留原配合，以收藏中的道具补检索。',replacements:[
 {fromId:pokemon.id,toId:other.id,quantity:1,reason:'保留攻击位'},
 {fromId:trainer.id,toId:substitute.id,quantity:2,reason:'维持检索'},
]});

test('卡组替代优先分配原编号和同效果版本，保留基本能量，补齐后张数不变',async()=>{
 const f=fakeRun(substitutionAnswer());
 const r=await generateAIDeckSubstitution(substitutionSnapshot,{deckId:original.id},f.run).promise;
 assert.deepEqual(r.equivalents,[{fromId:pokemon.id,toId:reprint.id,quantity:1}]);
 assert.deepEqual(Object.fromEntries(r.deck.entries.map(e=>[e.id,e.quantity])),{
  [pokemon.id]:1,[reprint.id]:2,[other.id]:1,[substitute.id]:2,[energy.id]:54,
 });
 assert.equal(r.mode,'substitute');assert.equal(r.inventoryRevision,4);
 assert.equal(existsSync(f.dir()),false);
});

test('拒绝替代已满足的牌、跨替换超用库存及使用自备能量填补缺口',async()=>{
 const wrongSource=substitutionAnswer();wrongSource.replacements[0].fromId=reprint.id;
 await assert.rejects(generateAIDeckSubstitution(substitutionSnapshot,{deckId:original.id},fakeRun(wrongSource).run).promise,/不缺的卡牌/);
 const overused=substitutionAnswer();overused.replacements[0].toId=substitute.id;
 await assert.rejects(generateAIDeckSubstitution(substitutionSnapshot,{deckId:original.id},fakeRun(overused).run).promise,/可用库存/);
 const basic=substitutionAnswer();basic.replacements[0].toId=energy.id;
 await assert.rejects(generateAIDeckSubstitution(substitutionSnapshot,{deckId:original.id},fakeRun(basic).run).promise,/不在候选/);
});

test('不同编号的同名替代卡共享4张上限',async()=>{
 const deck={...original,entries:[{id:substitute.id,quantity:3},{id:trainer.id,quantity:2}]};
 const enough={...substitutionSnapshot,decks:[deck],collection:{[substitute.id]:4,[alternateSubstitute.id]:1,[other.id]:1}};
 const answer={guide:'测试',replacements:[
  {fromId:trainer.id,toId:substitute.id,quantity:1,reason:'理由'},
  {fromId:trainer.id,toId:alternateSubstitute.id,quantity:1,reason:'理由'},
 ]};
 await assert.rejects(generateAIDeckSubstitution(enough,{deckId:deck.id},fakeRun(answer).run).promise,/同名卡超过4张/);
});

test('收藏能组齐或候选不足时不启动CLI',async()=>{
 const neverRun=()=>assert.fail('不应启动CLI');
 const full={...substitutionSnapshot,collection:{[pokemon.id]:4,[trainer.id]:2}};
 const r=await generateAIDeckSubstitution(full,{deckId:original.id},neverRun).promise;
 assert.equal(r.usedAI,false);assert.deepEqual(r.replacements,[]);
 assert.deepEqual(r.equivalents,[{fromId:reprint.id,toId:pokemon.id,quantity:1}]);
 assert.throws(()=>generateAIDeckSubstitution({...substitutionSnapshot,collection:{}},{deckId:original.id},neverRun),/最多能换入 0 张/);
 assert.throws(()=>generateAIDeckSubstitution(substitutionSnapshot,{deckId:'unknown'},neverRun),/已保存的卡组/);
});

test('基本能量零库存也能组卡，强化不得改变能量配置',()=>{
 const r=validateAIResult(result(),{...snapshot,collection:{'P-001':4}},1);assert.equal(r.assumeBasicEnergy,true);assert.deepEqual(r.missing.map(e=>e.id),['P-002']);
 const changed=result();changed.upgrade.entries[2].quantity=55;changed.upgrade.entries[1].quantity=2;assert.throws(()=>validateAIResult(changed,snapshot,6),/基本能量/);
});
