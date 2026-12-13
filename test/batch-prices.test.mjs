import test from 'node:test';
import assert from 'node:assert/strict';
import {matchBatchPrice,createBatchPriceJob} from '../lib/batch-prices.mjs';
const quote=(id,asOf='2026-10-24',snapshotAt='2026-10-25T00:00:00Z')=>({sourceCardId:id,sourceSetId:'set',asOf,snapshotAt,amountCents:100});
const candidate=(id,finish='other',priced=true)=>({key:'set:'+id,suggestedFinish:finish,quote:priced?quote(id):null});
test('批量只选唯一精确工艺，缺价与多个候选不猜测，未知工艺需核对',()=>{
 assert.equal(matchBatchPrice([candidate('A')],'other').selectedKey,'set:A');
 assert.equal(matchBatchPrice([candidate('A'),candidate('B','other',false)],'other').status,'review');
 assert.equal(matchBatchPrice([candidate('A','other',false)],'other').status,'no_price');
 assert.equal(matchBatchPrice([candidate('A','ball')],'masterBall').status,'unmatched');
 assert.equal(matchBatchPrice([candidate('A',null)],'energyHolo').status,'review');
});
test('沿用已确认版本绑定，未知工艺仅能沿用原绑定，不降级覆盖较新价格',()=>{
 const slot={market:{...quote('A'),confirmedFinish:'energyHolo'}};
 assert.equal(matchBatchPrice([candidate('A',null,false)],'energyHolo',slot).status,'no_price');
 const chosen=matchBatchPrice([candidate('A',null),candidate('B',null)],'energyHolo',slot);
 assert.equal(chosen.status,'ready');assert.equal(chosen.selectedKey,'set:A');assert.equal(chosen.confirmedBinding,true);
 assert.equal(matchBatchPrice([candidate('B',null)],'energyHolo',slot).status,'review');
 assert.equal(matchBatchPrice([candidate('A')],'other',{market:quote('A','2026-11-01')}).status,'skipped');
 assert.equal(matchBatchPrice([candidate('A')],'other',{market:quote('A','2026-10-24','2026-11-01T00:00:00Z')}).status,'skipped');
});
const state={cards:[{id:'A',name:'A'},{id:'B',name:'B'},{id:'C',name:'C'}],valueCards:['A','B'],collection:{A:4,B:0,C:2},collectionFinishes:{A:{ball:1,masterBall:1,energyHolo:1}},valuePrices:{}};
test('查询整个价值卡册的已持有工艺，预览不保存，自动更新只应用一次',async()=>{
 let applied=0,calls=[];
 const options={id:'job',mode:'preview',lookup:async(c,o)=>{calls.push([c.id,o.force]);return {candidates:[candidate('a'),candidate('b','ball'),candidate('m','masterBall'),candidate('unknown',null)]};},apply:()=>{applied++;}};
 const preview=createBatchPriceJob(state,options);await preview.promise;
 assert.deepEqual(calls,[['A',true]]);assert.equal(preview.job.total,1);assert.equal(preview.job.rows.length,4);assert.equal(preview.job.counts.ready,3);assert.equal(preview.job.counts.review,1);assert.equal(applied,0);
 const auto=createBatchPriceJob(state,{...options,mode:'auto',apply:rows=>{applied++;for(const row of rows)if(row.status==='ready')row.status='updated';}});await auto.promise;
 assert.equal(applied,1);assert.equal(auto.job.counts.updated,3);assert.equal(auto.job.counts.review,1);
});
test('取消在途查询不会自动保存，来源失败不捏造结果',async()=>{
 let resolveLookup,applied=false;
 const job=createBatchPriceJob(state,{id:'job',mode:'auto',lookup:()=>new Promise(resolve=>resolveLookup=resolve),apply:()=>applied=true});
 job.cancel();resolveLookup({candidates:[candidate('a')]});await job.promise;
 assert.equal(job.job.status,'cancelled');assert.equal(applied,false);
 const failed=createBatchPriceJob(state,{id:'failed',mode:'preview',lookup:async()=>{throw Object.assign(new Error('离线'),{status:502});},apply:()=>assert.fail()});await failed.promise;
 assert.equal(failed.job.counts.failed,4);assert.equal(failed.job.counts.ready,0);
});
