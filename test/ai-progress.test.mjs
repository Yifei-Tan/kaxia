import test from 'node:test';import assert from 'node:assert/strict';
import {createAIProgress} from '../lib/ai-progress.mjs';
test('解析分块UTF8与JSONL，阶段来自CLI事件',()=>{
 let clock=1000;const p=createAIProgress(()=>clock++);
 const bytes=Buffer.from(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'正在检查牌组搭配'}})+'\n');
 p.stdout(bytes.subarray(0,40));p.stdout(bytes.subarray(40,45));p.stdout(bytes.subarray(45));
 assert.equal(p.state.logs[0].message,'正在检查牌组搭配');
 p.stdout(Buffer.from('{"type":"thread.started"}\n{"type":"turn.started"}\n'));assert.equal(p.state.stage,'生成牌组与玩法');
 p.stdout(Buffer.from('{"type":"turn.completed"}'));p.end();assert.equal(p.state.stage,'校验生成结果');
});
test('不展示内部推理、工具输入输出或原始stderr；日志有上限',()=>{
 const p=createAIProgress();p.stdout(Buffer.from(JSON.stringify({type:'item.completed',item:{type:'reasoning',text:'private reasoning'}})+'\n'));p.stderr(Buffer.from('secret value'));assert.equal(p.state.logs.length,0);
 p.stdout(Buffer.from(JSON.stringify({type:'item.completed',item:{type:'command_execution',command:'secret command',aggregated_output:'secret output'}})+'\n'));assert.ok(!JSON.stringify(p.state).includes('secret'));
 p.stderr(Buffer.from('Reconnecting secret-token'));assert.ok(!JSON.stringify(p.state).includes('secret-token'));
 for(let i=0;i<200;i++)p.log('阶段','x'.repeat(1000));assert.equal(p.state.logs.length,150);assert.equal(p.state.logs[0].message.length,600);
});
test('结构化输出只记录收取事件，不把整个JSON重复塞进日志',()=>{
 const p=createAIProgress();p.stdout(Buffer.from(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'{"baseline":{"name":"card"}}'}})+'\n'));assert.equal(p.state.stage,'接收牌组结果');assert.ok(!p.state.logs[0].message.includes('baseline'));
});
