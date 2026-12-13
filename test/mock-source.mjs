import {readFileSync} from 'node:fs';
const chikorita=JSON.parse(readFileSync(new URL('./fixtures/30thp-004.json',import.meta.url),'utf8'));
// Preloaded only by tests. No live third-party requests or personal data involved.
globalThis.fetch=async(url,options)=>{
  if(String(url)==='https://tcg.mik.moe/api/v3/card/card-detail'){
    const b=JSON.parse(options.body);
    if(b.setCode==='30thP'&&b.cardIndex==='004')return Response.json(chikorita);
    if(b.setCode.toUpperCase()==='CSM1AC'&&b.cardIndex==='001')return Response.json({code:200,data:{setCode:'CSM1aC',cardIndex:'001',name:'飞天螳螂',cardType:'Pokemon',description:'测试效果',regulationMark:'A'}});
    if(b.setCode==='CSVE1C'&&b.cardIndex==='WAT')return Response.json({code:200,data:{setCode:'CSVE1C',cardIndex:'WAT',name:'基本水能量',cardType:'Basic Energy',description:'',regulationMark:''}});
    return Response.json({code:404});
  }
  if(String(url)==='https://tcg.mik.moe/api/v3/deck/core-card')return Response.json({code:200,data:{regulation:'GHIJ-30thC',total:297,regulationCount:[{regulation:'GHIJ-30thC',count:297}],list:[{setCode:'CSV8C',cardIndex:'159',cardName:'多龙巴鲁托ex',averageUsage:2.95,usage:[{qty:3,num:282},{qty:2,num:15}]}]}});
  if(String(url)==='https://tcg.mik.moe/api/v3/deck/category-detail')return Response.json({code:200,data:{id:329,name:'多龙巴鲁托'}});
  if(String(url)==='https://tcg.mik.moe/api/v3/deck/category-recent-play')return Response.json({code:200,data:{list:[{deckId:676815,playerName:'测试玩家',rank:8}],pageNum:1}});
  if(String(url)!=='https://tcg.mik.moe/api/v3/deck/detail')throw new Error('Unexpected upstream request in test');
  const b=JSON.parse(options.body);
  if(b.deckId!==329)return Response.json({code:404,msg:'not found'});
  return Response.json({code:200,data:{cards:[
    {setCode:'CSM1aC',cardIndex:'001',cardName:'飞天螳螂',count:2},
    {setCode:'CSM1aC',cardIndex:'001',cardName:'飞天螳螂',count:2},
    {setCode:'CSVE1C',cardIndex:'WAT',cardName:'基本水能量',count:3}
  ],variant:{variantName:'网址验收卡组'}}});
};
