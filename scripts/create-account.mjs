import {openAccounts} from '../lib/accounts.mjs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const index=process.argv.indexOf('--username');
if(index<0||!process.argv[index+1])throw new Error('需要 --username 用户名，密码通过标准输入提供');
let input='';
for await(const part of process.stdin){input+=part;if(input.length>1024)throw new Error('密码输入过长');}
const password=input.replace(/\r?\n$/,'');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const accounts=openAccounts(process.env.PTCG_DATA_DIR||path.join(root,'data'));
try{
  const user=await accounts.create(process.argv[index+1],password,{importLegacy:process.argv.includes('--import-legacy')});
  console.log('账号已创建：'+user.username);
}finally{accounts.close();}
