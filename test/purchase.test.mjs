import test from 'node:test';
import assert from 'node:assert/strict';
import {purchasePlan} from '../lib/domain.mjs';
const card=(id,name,setCode)=>({id,name,setCode,category:'Item',language:'zh-CN',description:name+'效果'});
const cards=[card('A1','甲','A'),card('A2','乙','A'),card('B1','甲','B'),card('C1','乙','C')];
const entries=[{id:'A1',quantity:3},{id:'A2',quantity:2}];
test('少系列优先与低价格优先分别找到最优组合，库存中的替代版本先抵扣',()=>{
 const plan=purchasePlan(entries,{},cards);assert.deepEqual(plan.selected.map(g=>g.code),['A']);assert.equal(plan.exact,true);
 const cheap=purchasePlan(entries,{},cards,{mode:'cost',prices:{A:20,B:4,C:5}});assert.deepEqual(cheap.selected.map(g=>g.code),['B','C']);assert.equal(cheap.totalCost,9);
 const owned=purchasePlan(entries,{B1:3},cards);assert.deepEqual(owned.missing.map(r=>r.id),['A2']);
 assert.equal(purchasePlan(entries,{A1:3,A2:2},cards).selected.length,0);
});
test('缺价格不伪造最低成本，效果不同不误匹配，缺资料明确返回',()=>{
 assert.equal(purchasePlan(entries,{},cards,{mode:'cost'}).needsPrices,true);
 const changed=cards.map(c=>c.id==='B1'?{...c,description:'另一个效果'}:c);
 assert.equal(purchasePlan(entries,{},changed).candidates.find(c=>c.code==='B'),undefined);
 assert.equal(purchasePlan([{id:'UNKNOWN',quantity:1}],{},cards).uncovered.length,1);
});
test('精确覆盖避免贪心陷阱；大量缺牌明确降级近似',()=>{
 const groups={A:[0,1,2,3],B:[0,1,4],C:[2,3,5]};
 const c=Object.entries(groups).flatMap(([set,nums])=>nums.map(n=>card(set+n,'卡'+n,set)));
 const e=Array.from({length:6},(_,n)=>({id:c.find(x=>x.name==='卡'+n).id,quantity:1}));
 assert.deepEqual(purchasePlan(e,{},c).selected.map(g=>g.code),['B','C']);
 const many=Array.from({length:17},(_,n)=>card('X'+n,'卡'+n,'X'));
 assert.equal(purchasePlan(many.map(c=>({id:c.id,quantity:1})),{},many).exact,false);
});
test('枚举核对小规模最低价格方案',()=>{
 const c=[...cards,card('D1','甲','D'),card('D2','乙','D')];
 for(let a=1;a<=5;a++)for(let d=1;d<=5;d++){
 const p=purchasePlan(entries,{},c,{mode:'cost',prices:{A:a,B:2,C:2,D:d}});
 assert.equal(p.totalCost,Math.min(a,d,4));
 }
});
