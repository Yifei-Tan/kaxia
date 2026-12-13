import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {priceCents,validateQuote,validatePriceSlots,valueSummary} from '../lib/prices.mjs';
import {createMarketProvider,priceCandidate} from '../lib/market-prices.mjs';
const fixture=JSON.parse(readFileSync(new URL('./fixtures/price-snapshot.json',import.meta.url),'utf8'));
const manual=amountCents=>({amountCents,currency:'CNY',source:'manual',asOf:'2026-11-04',updatedAt:'2026-11-04T09:00:00Z'});
test('价格以分存储，明确区分未标价与0元，拒绝非法小数、日期和链接',()=>{
  assert.equal(priceCents('10.10'),1010);assert.equal(priceCents('0'),0);assert.equal(priceCents(0.29),29);
  for(const v of ['',null,undefined,-1,'1.005','1e2',1000001,'NaN'])assert.throws(()=>priceCents(v));
  for(const extra of [{currency:'USD'},{asOf:'2026-02-30'},{amountCents:1.5},{amountCents:-1},{sourceUrl:'javascript:alert(1)'},{sourceUrl:'https://user:pass@example.com'},{notes:'x'.repeat(501)}])assert.throws(()=>validateQuote({...manual(1),...extra},'manual'));
});
test('按各工艺实际张数估算，手填优先，未标价不按0元计入覆盖',()=>{
  const s={collection:{A:7},collectionFinishes:{A:{ball:2,masterBall:1,energyHolo:1}},valuePrices:{A:{other:{manual:manual(100)},ball:{manual:manual(250),market:{amountCents:1000}},masterBall:{manual:manual(0)}}}};
  assert.deepEqual(valueSummary(['A','A'],s),{amountCents:800,priced:6,total:7,unpriced:1});
  delete s.valuePrices.A.ball.manual;assert.equal(valueSummary(['A'],s).amountCents,2300);
});
const card={id:'CSV9.5C-057',setCode:'CSV9.5C',number:'057',name:'雷伊布'};
function req(url,json=true){if(!json)return '<script src="/b/abc123/js/main.mjs"></script>';if(url.endsWith('index.json'))return fixture.index;return fixture.chunks;}
test('公开快照严格匹配简中、编号和卡名，分别返回球闪与大师球闪，保留旧价格日',async()=>{
  const provider=createMarketProvider(req);const preview=await provider.candidates(card);
  assert.equal(preview.candidates.length,3);assert.equal(preview.snapshotAt,'2026-10-25T11:54:00+00:00');
  assert.deepEqual(preview.candidates.map(c=>c.suggestedFinish).sort(),['ball','masterBall','other']);
  assert.equal(preview.candidates.find(c=>c.suggestedFinish==='ball').quote.amountCents,522);
  assert.ok(preview.candidates.every(c=>c.quote.asOf==='2026-10-24'));
  assert.equal((await provider.candidates({...card,name:'雷伊布ex'})).candidates.length,0);
  const shard=fixture.chunks.find(s=>s.set.c==='CSV9.5C'),row=shard.cards[0];
  assert.equal(priceCandidate(card,shard.set.uuid,{...shard.set,l:'ja-JP'},row,fixture.index),null);
  assert.equal(priceCandidate({...card,id:'CSV9.5C-058'},shard.set.uuid,shard.set,row,fixture.index),null);
});
test('不把旧版“闪”自动认作能量闪，不拿美国价或挂售价填补缺价',async()=>{
  const provider=createMarketProvider(req);const preview=await provider.candidates({id:'CSM1AC-002',setCode:'CSM1aC',number:'002',name:'小火龙'});
  assert.equal(preview.candidates.find(c=>c.sourceFinish==='闪').suggestedFinish,null);
  const shard=fixture.chunks.find(s=>s.set.c==='CSV9.5C'),row={...shard.cards[0],p:{us:{a:99,c:'CNY',d:'2026-11-04'}},l:{jhs:{m:88}}};
  assert.equal(priceCandidate(card,shard.set.uuid,shard.set,row,fixture.index).quote,null);
  const q=preview.candidates[0].quote;
  assert.throws(()=>validatePriceSlots({ball:{market:{...q,confirmedFinish:'energyHolo'}}}));
});
test('来源结构变化或卡包串号会失败，不产生伪报价',async()=>{
  await assert.rejects(createMarketProvider(()=>'<html></html>').candidates(card),/结构已变化/);
  const corrupted=structuredClone(fixture.chunks);corrupted.find(s=>s.set.c==='CSV9.5C').set.uuid='wrong';
  await assert.rejects(createMarketProvider((url,json=true)=>!json?req(url,json):url.endsWith('index.json')?fixture.index:corrupted).candidates(card),/不一致/);
});
