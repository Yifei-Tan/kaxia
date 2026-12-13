import test from 'node:test';import assert from 'node:assert/strict';import {comparisonDetailTargets,compare} from '../lib/domain.mjs';
test('竹兰预组回归：导入摘要自动补全，3张嗨皮版本抵扣后仅缺1张',()=>{
 const a={id:'CSV10C-111',name:'竹兰的圆陆鲨',category:'Pokemon',language:'zh-CN',summaryOnly:true,description:''};const b={...a,id:'CSVH6C-018',summaryOnly:false,description:'【斗】岩石投射20。这个招式的伤害不计算抗性。'};const entries=[{id:a.id,quantity:4}],collection={[b.id]:3};
 assert.deepEqual(comparisonDetailTargets(entries,collection,[a,b]),[a.id]);
 assert.equal(compare(entries,collection,[a,b])[0].unverified,true);
 const complete={...a,summaryOnly:false,description:b.description};
 const row=compare(entries,collection,[complete,b])[0];assert.equal(row.missing,1);assert.equal(row.owned,3);assert.equal(row.unverified,undefined);
 assert.deepEqual(comparisonDetailTargets(entries,{},[a,b]),[]);
 assert.equal(compare(entries,collection,[{...complete,description:'不同效果'},b])[0].missing,4);
});
