import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDeckUrl,loadRemoteDeck} from '../lib/deck-source.mjs';

const cards=[
  {setCode:'CSM1aC',cardIndex:'001',cardName:'飞天螳螂',cardType:'Pokemon',rarity:'C',count:2},
  {setCode:'CSM1aC',cardIndex:'001',cardName:'飞天螳螂',count:2},
  {setCode:'CSVE1C',cardIndex:'WAT',cardName:'基本水能量',cardType:'Basic Energy',count:3}
];
test('具体详情链接703018只请求同号牌表，不转为分类或统计，拒绝上游串号',async()=>{
  const url='https://tcg.mik.moe/decks/list/703018';
  const result=await loadRemoteDeck(url,async(endpoint,body)=>{
    assert.equal(endpoint,'/api/v3/deck/detail');assert.deepEqual(body,{deckId:703018});
    return {code:200,data:{cards,variant:{deckId:703018,variantName:'沙奈朵'}}};
  });
  assert.equal(result.kind,'deck');assert.equal(result.name,'沙奈朵 · #703018');assert.equal(result.source.url,url);
  assert.deepEqual(result.rows.map(r=>r.quantity),[2,2,3]);
  await assert.rejects(loadRemoteDeck(url,async()=>({code:200,data:{cards,variant:{deckId:329,variantName:'不相关牌表'}}})),/编号与链接不一致/);
});
test('仅接受来源站点的公开卡组链接，忽略页面显示参数',()=>{
  assert.deepEqual(parseDeckUrl(' https://tcg.mik.moe/decks/list/329?all=true#cards '),{kind:'deck',deckId:329,url:'https://tcg.mik.moe/decks/list/329'});
  assert.equal(parseDeckUrl('https://tcg.mik.moe/decks/list/329/').deckId,329);
  for(const url of ['http://tcg.mik.moe/decks/329','https://tcg.mik.moe.evil.test/decks/329','https://tcg.mik.moe@evil.test/decks/329','https://user@tcg.mik.moe/decks/329','https://tcg.mik.moe:123/decks/329','https://tcg.mik.moe/cards/329','https://tcg.mik.moe/decks/0','https://tcg.mik.moe/decks/3.2','https://tcg.mik.moe/decks/99999999999999999999','file:///etc/passwd','http://127.0.0.1/','329'])assert.throws(()=>parseDeckUrl(url));
});
test('完整映射牌表、字母能量编号、重复条目及来源名称',async()=>{
  const result=await loadRemoteDeck('https://tcg.mik.moe/decks/list/329?all=true',async(endpoint,body)=>{
    assert.equal(endpoint,'/api/v3/deck/detail');assert.deepEqual(body,{deckId:329});
    return {code:200,data:{cards,variant:{variantName:'测试构筑'}}};
  });
  assert.equal(result.total,7);assert.equal(result.rows.length,3);assert.equal(result.name,'测试构筑 · #329');
  assert.equal(result.rows[2].card.id,'CSVE1C-WAT');assert.equal(result.rows[2].card.language,'zh-CN');
  assert.equal(result.rows[2].card.image,'https://tcg.mik.moe/static/img/CSVE1C/WAT.png');
  assert.ok(result.rows.every(r=>r.status==='resolved'));assert.equal(result.source.url,'https://tcg.mik.moe/decks/list/329');
});
test('空牌表、权限/上游错误与不合法数量不会被当成完整卡组',async()=>{
  for(const json of [{code:401},{code:404},{code:200,data:{cards:[]}},{code:200,data:{}},{code:200,data:{cards:Array(101).fill(cards[0])}}]){
    await assert.rejects(loadRemoteDeck('https://tcg.mik.moe/decks/list/329',async()=>json));
  }
  const result=await loadRemoteDeck('https://tcg.mik.moe/decks/list/329',async()=>({code:200,data:{cards:[cards[0],{...cards[2],count:-1},{...cards[2],cardIndex:2},null]}}));
  assert.deepEqual(result.rows.map(r=>r.status),['resolved','error','error','error']);assert.match(result.text,/无效来源条目/);
  await assert.rejects(loadRemoteDeck('https://tcg.mik.moe/decks/list/329',async()=>({code:200,data:{cards:[{...cards[0],count:6000},{...cards[0],count:6000}]}})));
});
test('回归：329 是多龙分类，不得调用 deck/detail 的 deckId 329；all=true 与分页必须保留',async()=>{
  const calls=[];
  const mock=async(endpoint,body)=>{
    calls.push({endpoint,body});
    if(endpoint==='/api/v3/deck/category-detail')return {code:200,data:{id:329,name:'多龙巴鲁托'}};
    if(endpoint==='/api/v3/deck/category-recent-play')return {code:200,data:{list:[{deckId:676815,playerName:'示例玩家',tournamentName:'示例赛事',rank:8,date:'2026-10-25T00:00:00Z'}],pageNum:105}};
    assert.equal(body.deckId,676815,'分类编号不可作为牌表编号');
    return {code:200,data:{cards:[{setCode:'CSV8C',cardIndex:'159',cardName:'多龙巴鲁托ex',count:3}],variant:{variantName:'多龙巴鲁托 黑夜魔灵'}}};
  };
  const category=await loadRemoteDeck('https://tcg.mik.moe/decks/329?all=true&page=2',mock);
  assert.equal(category.kind,'category');assert.equal(category.name,'多龙巴鲁托');assert.equal(category.rows,undefined);
  assert.equal(category.source.url,'https://tcg.mik.moe/decks/329?all=true&page=2');
  assert.deepEqual(calls[1],{endpoint:'/api/v3/deck/category-recent-play',body:{id:329,all:true,page:2,pageSize:15}});
  assert.equal(calls.length,2);
  const selected=await loadRemoteDeck(category.choices[0].url,mock);
  assert.equal(selected.source.url,'https://tcg.mik.moe/decks/list/676815');assert.match(selected.name,/多龙/);assert.equal(selected.rows[0].card.name,'多龙巴鲁托ex');
  assert.equal(parseDeckUrl('https://tcg.mik.moe/decks/329').all,false);
  assert.throws(()=>parseDeckUrl('https://tcg.mik.moe/decks/329?page=-1'));
});
test('分类无牌表和上游分类编号不一致时，不回退到同号牌表',async()=>{
  const result=await loadRemoteDeck('https://tcg.mik.moe/decks/329',async endpoint=>endpoint.endsWith('category-detail')?{code:200,data:{id:329,name:'多龙巴鲁托'}}:{code:200,data:{list:[],pageNum:1}});
  assert.equal(result.choices.length,0);assert.equal(result.rows,undefined);
  await assert.rejects(loadRemoteDeck('https://tcg.mik.moe/decks/329',async()=>({code:200,data:{id:330,name:'错误分类'}})));
});
test('cards 链接读取统计而非固定牌表，小数保留且所有导入数量初始为零',async()=>{
  const source=parseDeckUrl('https://tcg.mik.moe/decks/329/cards/?regulation=GHIJ-30thC');
  assert.equal(source.kind,'statistics');assert.equal(source.regulation,'GHIJ-30thC');
  const calls=[];
  const result=await loadRemoteDeck(source.url,async(endpoint,body)=>{
    calls.push({endpoint,body});
    if(endpoint.endsWith('category-detail'))return {code:200,data:{id:329,name:'多龙巴鲁托'}};
    return {code:200,data:{total:297,regulation:'GHIJ-30thC',regulationCount:[{regulation:'GHIJ-30thC',count:297}],list:[{...cards[0],averageUsage:2.75,usage:[{qty:3,num:200},{qty:2,num:97}]}]}};
  });
  assert.equal(calls[1].endpoint,'/api/v3/deck/core-card');assert.deepEqual(calls[1].body,{variant:329,regulation:'GHIJ-30thC',showPopular:false});
  assert.equal(result.kind,'statistics');assert.equal(result.sampleCount,297);assert.equal(result.items[0].average,2.75);assert.equal(result.items[0].quantity,0);assert.equal(result.rows,undefined);
});
test('统计页支持超过100种卡牌；默认赛制不伪造，畸形/重复统计拒绝导入',async()=>{
  const fetchStats=data=>async endpoint=>endpoint.endsWith('category-detail')?{code:200,data:{id:329,name:'多龙巴鲁托'}}:{code:200,data};
  const list=Array.from({length:103},(_,i)=>({...cards[0],cardIndex:String(i+1),averageUsage:.5,usage:[{qty:1,num:1}]}));
  const result=await loadRemoteDeck('https://tcg.mik.moe/decks/329/cards',fetchStats({list,total:2,regulation:'GHIJ-30thC'}));
  assert.equal(result.items.length,103);assert.equal(result.regulation,'GHIJ-30thC');
  for(const data of [{list:[],total:2},{list:[list[0],list[0]],total:2},{list:[{...list[0],averageUsage:NaN}],total:2},{list:[{...list[0],usage:[{qty:2.5,num:1}]}],total:2},{list,total:0}]){
    await assert.rejects(loadRemoteDeck('https://tcg.mik.moe/decks/329/cards',fetchStats(data)));
  }
  await assert.rejects(loadRemoteDeck('https://tcg.mik.moe/decks/329/cards?regulation=GHI-CSV10C',fetchStats({list,total:2,regulation:'GHIJ-30thC'})));
  assert.throws(()=>parseDeckUrl('https://tcg.mik.moe/decks/list/329/cards'));
});
