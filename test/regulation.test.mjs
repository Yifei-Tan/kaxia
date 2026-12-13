import test from 'node:test';
import assert from 'node:assert/strict';
import {STANDARD_FORMAT,regulationFields,hasRegulationMark,createRegulationRefresh} from '../lib/regulation.mjs';
import {lookupRemote} from '../lib/catalog.mjs';

test('记录实际卡标，明确区分无标记、字段缺失与异常数据',async()=>{
  const time='2026-11-04T08:00:00.000Z';
  assert.deepEqual(regulationFields({regulationMark:' j '},time),{regulationMark:'J',regulationCheckedAt:time});
  for(const value of ['',null,'无标记'])assert.deepEqual(regulationFields({regulationMark:value},time),{regulationMark:null,regulationCheckedAt:time});
  for(const raw of [{},{regulationMark:3},{regulationMark:'GHIJ'},{regulationMark:undefined}])assert.deepEqual(regulationFields(raw,time),{});
  assert.equal(hasRegulationMark({regulationMark:null}),true);assert.equal(hasRegulationMark({}),false);
  for(const value of ['G','H','I','J','A','']){
    const c=await lookupRemote('CSV10C 001',async()=>({code:200,data:{setCode:'CSV10C',cardIndex:'001',name:'测试卡',regulationMark:value}}));
    assert.equal(c.regulationMark,value||null);assert.ok(c.regulationCheckedAt);
  }
  assert.equal(Object.hasOwn(await lookupRemote('CSV10C 001',async()=>({code:200,data:{setCode:'CSV10C',cardIndex:'001',name:'测试卡'}})),'regulationMark'),false);
});
test('简中官方标准规则记录生效时间、GHIJ、八种基本能量与旧版例外',()=>{
  assert.deepEqual(STANDARD_FORMAT.allowedMarks,['G','H','I','J']);assert.equal(STANDARD_FORMAT.effectiveFrom,'2026-09-16');
  assert.equal(STANDARD_FORMAT.basicEnergyNames.length,8);assert.ok(!STANDARD_FORMAT.basicEnergyNames.includes('基本妖能量'));
  assert.ok(STANDARD_FORMAT.legacyTrainerNames.includes('反击捕捉器'));assert.ok(!STANDARD_FORMAT.legacyTrainerNames.includes('离洞绳'));
  assert.equal(STANDARD_FORMAT.sourceUrl,'https://www.pokemon.cn/tcg-rules-regulation');
});
test('补全只更新卡标，跳过已核实无标记卡，保留同步更新的效果且可重试失败项',async()=>{
  const cards=[{id:'A',setCode:'SET',number:'001',description:'旧效果'},{id:'B',setCode:'SET',number:'002',regulationMark:null},{id:'C',setCode:'SET',number:'003'},{id:'D',setCode:'SET',number:'004'}];
  const map=new Map(cards.map(c=>[c.id,c]));let calls=0;
  const refresh=createRegulationRefresh(cards,{getCard:id=>map.get(id),saveCard:c=>map.set(c.id,c),lookup:async code=>{
    calls++;if(code.endsWith('001')){map.set('A',{...map.get('A'),description:'刚更新的效果'});return {id:'A',regulationMark:'I',regulationCheckedAt:'2026-11-04T08:00:00Z'};}
    if(code.endsWith('003'))throw Object.assign(new Error('未找到'),{status:404});
    return {id:'D'};
  }});
  await refresh.promise;assert.equal(calls,3);assert.equal(refresh.job.updated,1);assert.equal(refresh.job.failed,1);assert.equal(refresh.job.unresolved,1);
  assert.equal(map.get('A').description,'刚更新的效果');assert.equal(map.get('A').regulationMark,'I');assert.equal(map.get('B').regulationMark,null);
  const retry=createRegulationRefresh([...map.values()],{getCard:id=>map.get(id),saveCard:c=>map.set(c.id,c),lookup:async code=>({id:code.endsWith('003')?'C':'D',regulationMark:null})});
  await retry.promise;assert.equal(retry.job.total,2);assert.equal(retry.job.updated,2);
});
test('连续网络故障停止补全，取消保留已完成结果',async()=>{
  const cards=Array.from({length:5},(_,i)=>({id:String(i),setCode:'SET',number:String(i)}));
  const failed=createRegulationRefresh(cards,{lookup:async()=>{throw Object.assign(new Error('离线'),{status:502});},getCard:()=>null,saveCard:()=>assert.fail()});
  await failed.promise;assert.equal(failed.job.status,'error');assert.equal(failed.job.processed,3);
  let finish;const saved=[];
  const cancelled=createRegulationRefresh(cards,{lookup:()=>new Promise(resolve=>{finish=resolve;}),getCard:id=>cards.find(c=>c.id===id),saveCard:c=>saved.push(c)});
  cancelled.cancel();finish({id:'0',regulationMark:'G'});await cancelled.promise;
  assert.equal(cancelled.job.status,'cancelled');assert.equal(saved.length,1);assert.equal(cancelled.job.processed,1);
});
