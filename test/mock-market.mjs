import {readFileSync} from 'node:fs';
const fixture=JSON.parse(readFileSync(new URL('./fixtures/price-snapshot.json',import.meta.url),'utf8'));
globalThis.fetch=async(url)=>{
  if(Number(process.env.PTCG_TEST_MARKET_DELAY)>0)await new Promise(resolve=>setTimeout(resolve,Number(process.env.PTCG_TEST_MARKET_DELAY)));
  if(process.env.PTCG_TEST_MARKET_FAIL==='1')throw new Error('Offline fixture');
  if(String(url)==='https://www.laijika.com/db')return new Response('<script src="/b/abc123/js/main.mjs"></script>');
  if(String(url)==='https://www.laijika.com/b/abc123/data/jhs/db/index.json')return Response.json(fixture.index);
  if(String(url)==='https://www.laijika.com/b/abc123/data/jhs/db/c/c1.json')return Response.json(fixture.chunks);
  throw new Error('Unexpected market fixture request');
};
