import test from 'node:test';import assert from 'node:assert/strict';import {compare,comparisonDetailTargets,isBasicEnergy,purchasePlan} from '../lib/domain.mjs';
const energy=(id,name,category='Basic Energy')=>({id,name,category,language:'zh-CN',description:''});
test('基本能量无需效果文本或刷新，可跨系列抵扣；不同属性不混用',()=>{
 const cards=[{...energy('A','基本超能量'),summaryOnly:true},energy('B','基本超能量','Energy'),energy('C','基本火能量')];
 const entries=[{id:'A',quantity:10}];const rows=compare(entries,{B:8,C:99},cards);assert.equal(rows[0].owned,8);assert.equal(rows[0].missing,2);assert.equal(rows[0].unverified,undefined);assert.deepEqual(comparisonDetailTargets(entries,{B:8},cards),[]);
 assert.equal(purchasePlan(entries,{B:10},cards).missing.length,0);
});
test('同属性的多条需求不能重复抵扣；特殊能量仍需核实',()=>{
 const cards=[energy('A','基本超能量'),energy('B','基本超能量'),energy('C','基本超能量')];assert.equal(compare([{id:'A',quantity:4},{id:'B',quantity:4}],{C:5},cards).reduce((n,r)=>n+r.missing,0),3);
 const special=[{...energy('D','双重涡轮能量','Special Energy'),summaryOnly:true},energy('E','双重涡轮能量','Special Energy')];assert.equal(isBasicEnergy(special[0]),false);assert.deepEqual(comparisonDetailTargets([{id:'D',quantity:1}],{E:1},special),['D','E']);assert.equal(compare([{id:'D',quantity:1}],{E:1},special)[0].unverified,true);
 assert.equal(isBasicEnergy(energy('F','基本超能量','Pokemon')),false);
});
