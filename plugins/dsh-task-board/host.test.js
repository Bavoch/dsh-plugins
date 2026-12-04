import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apply, boardDomain } from './index.js';

test('real Harness domain schema and fetch contract persist before prompt admission and stop queued own input', async () => {
 const records = new Map(); let route; const cleanups=[]; let admitted;
 const table={entries:()=>records.entries(),get:id=>records.get(id),put:async(id,value)=>records.set(id,boardDomain.tables.groups.valueSchema.parse(value)),delete:async id=>records.delete(id)};
 let pending=[]; const removed=[];
 const ctx={
  storageDomain:{open:async spec=>{assert.equal(spec.name,'dsh_task_board');return{table:()=>table,close:async()=>{}}}},
  workspaceRegistry:{list:()=>[{id:'workspace',title:'开发'}]},
  sessionController:{
   create:async()=>({sessionId:'session-board'}),
   state:async()=>({running:false,pendingInput:[],queue:pending}),
   prompt:async request=>{
    const saved=records.get('group').tasks[0]; assert.equal(saved.requestId,request.requestId);assert.equal(saved.status,'starting');
    admitted=request; pending=[{id:'inbox-own',rpcId:request.requestId},{id:'other-user',rpcId:'other'}];
   },
   updateQueue:async request=>{removed.push(request);pending=pending.filter(item=>item.id!==request.itemId)},
   cancel:async()=>{throw new Error('must not cancel an idle session')},
  },
  sessionQuery:{readSession:async()=>({events:[]})},logger:{warn(){}},
  connection:{fetch:{register:value=>{route=value;return()=>{}}}},
  effect:fn=>{const cleanup=fn();if(cleanup)cleanups.push(cleanup)},
 };
 await apply(ctx);
 const send=async data=>{
  const response=await route.fetch(new Request('http://local/api/dsh-task-board',{method:'POST',body:JSON.stringify(data)}));
  const value=await response.json();assert.equal(response.status,200,JSON.stringify(value));return value;
 };
 try{
  await send({action:'create',groupId:'group',name:'模块',workspaceId:'workspace'});
  await send({action:'add',groupId:'group',revision:records.get('group').revision,taskId:'task',title:'实现',prompt:'实现模块'});
  await send({action:'start',groupId:'group',revision:records.get('group').revision});
  await new Promise(resolve=>setTimeout(resolve,20));assert.ok(admitted);assert.equal(admitted.mode,'queue');
  await send({action:'stop',groupId:'group',revision:records.get('group').revision});
  assert.deepEqual(removed,[{sessionId:'session-board',itemId:'inbox-own',action:{kind:'remove'}}]);
  assert.equal(pending[0].id,'other-user');
  for (const body of ['null','[]','{bad']) {
   const response=await route.fetch(new Request('http://local/api/dsh-task-board',{method:'POST',body}));assert.equal(response.status,400);
  }
 }finally{for(const cleanup of cleanups.reverse())await cleanup();}
});
