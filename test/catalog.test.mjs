import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {lookupRemote} from '../lib/catalog.mjs';
const chikorita=JSON.parse(readFileSync(new URL('./fixtures/30thp-004.json',import.meta.url),'utf8'));

test('30周年特典卡按真实数据源映射查询，印刷编号与系列编号指向同一张卡',async()=>{
  for(const input of ['promo 004/30th-p','30thP 004','30th-P 004']){
    const card=await lookupRemote(input,async(endpoint,body)=>{
      assert.equal(endpoint,'/api/v3/card/card-detail');
      assert.deepEqual(body,{setCode:'30thP',cardIndex:'004'});
      return chikorita;
    });
    assert.equal(card.id,'30THP-004');assert.equal(card.name,'菊草叶');
    assert.equal(card.number,'004');assert.match(card.description,/飞叶快刀 30/);
    assert.equal(card.image,'https://tcg.mik.moe/static/img/30thP/004.png');
  }
  await assert.rejects(lookupRemote('PROMO 004/30th-P',async()=>({...chikorita,data:{...chikorita.data,cardIndex:'005'}})),/编码不一致/);
});
test('其他特典卡仍保留文字分母，不猜测为30周年版本',async()=>{
  const card=await lookupRemote('PROMO 004/SV-P',async(endpoint,body)=>{
    assert.deepEqual(body,{setCode:'PROMO',cardIndex:'004/SV-P'});
    return {code:200,data:{setCode:'PROMO',cardIndex:'004/SV-P',name:'其他特典卡'}};
  });
  assert.equal(card.id,'PROMO-004/SV-P');assert.match(card.image,/004%2FSV-P\.png$/);
});
