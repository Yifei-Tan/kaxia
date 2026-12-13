import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCode,parseDeck,aggregate,compare,csvCell,quantity,groupCollection,parsePackEntries} from '../lib/domain.mjs';
test('中文统计 CSV：列名映射、整数平均值与字母能量编号',()=>{
  const rows=parseDeck('\uFEFF卡牌名称,setCode,cardIndex,平均投入量,携带2张卡组数,携带9张卡组数\r\n玛俐的长毛巨魔ex,CSV10C,148,2.00,1,\r\n基本恶能量,CSVE1C,DAR,9.00,,1');
  assert.deepEqual(rows.map(r=>[r.id,r.quantity,r.expectedName]),[['CSV10C-148',2,'玛俐的长毛巨魔ex'],['CSVE1C-DAR',9,'基本恶能量']]);
  assert.ok(rows.every(r=>r.status==='pending'&&r.warning));
});
test('不将统计平均值四舍五入为卡组，显式 quantity 可消除歧义',()=>{
  const header='卡牌名称,setCode,cardIndex,平均投入量,携带1张卡组数,携带3张卡组数';
  assert.equal(parseDeck(header+'\n测试,CSV10C,148,1.5,1,1')[0].status,'error');
  assert.equal(parseDeck(header+'\n测试,CSV10C,148,2.00,1,1')[0].status,'error');
  assert.equal(parseDeck(header+'\n测试,CSV10C,148,2.00,1,')[0].status,'error');
  const explicit=parseDeck(header+',quantity\n测试,CSV10C,148,2.00,1,1,3')[0];
  assert.equal(explicit.quantity,3);assert.equal(explicit.status,'pending');
  assert.equal(parseDeck('name,number,quantity,setCode\n测试,148,2,CSV10C')[0].quantity,2);
});
test('编码保留系列与特殊编号，数字统一补零',()=>{
  assert.equal(parseCode('CSM1aC-1/151').id,'CSM1AC-001');
  assert.equal(parseCode('ＣＳＭ１ａＣ ００１').id,'CSM1AC-001');
  assert.equal(parseCode('CSM1.5C 025').id,'CSM1.5C-025');
  assert.equal(parseCode('ENERGY PSY').number,'PSY');
  assert.throws(()=>parseCode('001'));
});
test('特典卡保留文字分母，单张、牌表和批量录入使用同一编号',()=>{
  const id='30THP-004';
  for(const input of ['promo 004/30th-p','PROMO-4/30TH-P','ＰＲＯＭＯ ００４ / ３０ｔｈ－Ｐ','30thP 004','30th-P 004','30THP-004','30thP 004/30th-P']){
    const ref=parseCode(input);assert.equal(ref.id,id);assert.equal(ref.number,'004');assert.equal(ref.setCode,'30thP');
  }
  assert.notEqual(parseCode('PROMO 004').id,id);
  assert.notEqual(parseCode('PROMO 004/SV-P').id,id);
  assert.equal(parseCode('SV-P 001').id,'SV-P-001');
  assert.equal(parseCode('PROMO 004/SV-P').number,'004/SV-P');
  assert.equal(aggregate(parseDeck('2 PROMO 004/30th-P\n1 30thP 004')).length,1);
  for(const text of ['2 PROMO 004/30th-p','2 菊草叶 PROMO 004/30th-P','2 PROMO-004/30TH-P','setCode,number,quantity\nPROMO,004/30th-P,2']){
    const [row]=parseDeck(text);assert.equal(row.status,'pending');assert.equal(row.id,id);assert.equal(row.quantity,2);
  }
  assert.equal(parseDeck('2 菊草叶 PROMO 004/30th-P')[0].expectedName,'菊草叶');
  assert.deepEqual(parsePackEntries('PROMO','004/30th-p 2\n004/30TH-P\n005/30th-P 1'),[{id,quantity:3},{id:'30THP-005',quantity:1}]);
  assert.deepEqual(parsePackEntries('CSM1aC','001/151 2'),[{id:'CSM1AC-001',quantity:2}]);
  for(const input of ['PROMO 004/','PROMO 004/30th-P/151','PROMO 004/../foo'])assert.throws(()=>parseCode(input));
});
test('同版本重复需求先聚合，不重复使用库存',()=>{
  assert.deepEqual(compare([{id:'A',quantity:2},{id:'A',quantity:2}],{A:3}),[{id:'A',quantity:4,owned:3,missing:1}]);
  assert.deepEqual(compare([{id:'A',quantity:2},{id:'B',quantity:2}],{A:3}).map(r=>r.missing),[0,2]);
});
test('不接受负数、小数、超额与空值',()=>{
  for(const q of [-1,1.5,10000,NaN,'2'])assert.throws(()=>quantity(q));
  assert.equal(quantity(0,true),0);assert.throws(()=>quantity(0));
  assert.throws(()=>aggregate([{id:'A',quantity:6000},{id:'A',quantity:5000}]));
});
test('通用 TXT 与简中命名文本、注释、分区标题',()=>{
  const rows=parseDeck('\uFEFF#牌表\n宝可梦：4\n2 CSM1aC 001\n2 飞天螳螂 CSM1aC 001\n1 CSM1aC-002/151');
  assert.equal(rows.length,3);assert.equal(rows[1].expectedName,'飞天螳螂');assert.equal(rows[2].id,'CSM1AC-002');
  assert.ok(rows.every(r=>r.status==='pending'));
});
test('CSV 引号、BOM、语言限制及错误行可见',()=>{
  const rows=parseDeck('\uFEFFquantity,set_code,number,name,language\r\n4,CSM1aC,001,"飞天,螳螂",zh-CN\r\n2,CSM1aC,002,测试,en');
  assert.equal(rows[0].expectedName,'飞天,螳螂');assert.equal(rows[1].status,'error');
  const bad=parseDeck('4 CSM1aC 001\nunknown\n0 CSM1aC 002');
  assert.deepEqual(bad.map(r=>r.status),['pending','error','error']);
  assert.throws(()=>parseDeck('quantity,set_code,number\n4,"CSM1aC,001'));
});
test('导出 CSV 转义公式与引号',()=>{
  assert.equal(csvCell('=1+1'),'"\'=1+1"');assert.equal(csvCell('a"b'),'"a""b"');
});

test('同名同效果不同编号可补足，忽略排版空白但保留效果差异',()=>{
  const c=(id,extra={})=>({id,name:'测试牌',category:'Supporter',language:'zh-CN',description:'抽 2 张牌。',...extra});
  const cards=[c('A'),c('B',{description:'抽2张牌。\n'}),c('C',{description:'抽3张牌。'}),c('D',{summaryOnly:true}),c('E',{description:''}),c('F',{category:'Item'}),c('G',{name:'另一张牌'})];
  const [row]=compare([{id:'A',quantity:4}],{A:1,B:2,C:9,D:9,E:9,F:9,G:9},cards);
  assert.equal(row.owned,3);assert.equal(row.missing,1);
  assert.deepEqual(row.substitutes,[{id:'B',quantity:2}]);
  assert.equal(compare([{id:'E',quantity:2}],{D:3,E:1},cards)[0].missing,1);
});
test('跨编号分配先保留精确需求，每张库存最多使用一次，收藏不变',()=>{
  const cards=['A','B','C'].map(id=>({id,name:'测试',category:'Item',language:'zh-CN',description:'抽2张牌。'}));
  const collection={B:3,C:1};
  const rows=compare([{id:'A',quantity:3},{id:'B',quantity:2}],collection,cards);
  assert.deepEqual(rows.map(r=>r.missing),[1,0]);
  assert.deepEqual(rows[0].substitutes,[{id:'B',quantity:1},{id:'C',quantity:1}]);
  assert.deepEqual(collection,{B:3,C:1});
  assert.equal(compare([{id:'B',quantity:2},{id:'A',quantity:3}],collection,cards).reduce((n,r)=>n+r.missing,0),1);
});

test('收藏按系列分组，卡号按数字自然排序',()=>{
 const groups=groupCollection([{id:'B-010',setCode:'B',number:'010'},{id:'A-100',setCode:'A',number:'100'},{id:'A-002',setCode:'A',number:'002'}]);
 assert.deepEqual(groups.map(g=>[g.code,g.cards.map(c=>c.number)]),[['A',['002','100']],['B',['010']]]);
});

test('同扩展包批量录入：默认数量、重复聚合、特殊编号与错误输入',()=>{
 assert.deepEqual(parsePackEntries('CSV9.5C','009 2\n010\n009 3\nDAR 4'),[{id:'CSV9.5C-009',quantity:5},{id:'CSV9.5C-010',quantity:1},{id:'CSV9.5C-DAR',quantity:4}]);
 for(const text of ['', '001 0','001 1.5','001 10000','001 6000\n001 5000',Array(101).fill('001').join('\n')])assert.throws(()=>parsePackEntries('CSV9.5C',text));
 assert.throws(()=>parsePackEntries('', '001 2'));
});
