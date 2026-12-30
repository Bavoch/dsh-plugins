import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProjectDomain } from './project-tasks.js';
import { apply } from './index.js';

test('project route stores new task through the actual Harness domain schema', async () => {
 const projectDomain = createProjectDomain();
 const records = new Map(), cleanups = []; let route, sent;
 const table = { entries:()=>records.entries(), get:id=>records.get(id),
  put:async(id,value)=>records.set(id,projectDomain.tables.tasks.valueSchema.parse(value)) };
 const ctx={
  storageDomain:{open:async()=>({table:()=>table,close:async()=>{}})},
  workspaceRegistry:{list:()=>[{id:'workspace',title:'开发'}]},
  sessionController:{create:async()=>({sessionId:'new-session'}), state:async()=>({running:false,pendingInput:[],queue:[]}), prompt:async req=>{sent=req}},
  sessionQuery:{readSession:async()=>({events:[]})}, llm:{},
  connection:{fetch:{register:value=>{route=value;return()=>{}}}},
  effect:fn=>{const cleanup=fn();if(cleanup)cleanups.push(cleanup)},
 };
 await apply(ctx);
 try {
  const response=await route.fetch(new Request('http://local/api/dsh-project-tasks',{method:'POST',body:JSON.stringify({action:'start',id:'task',workspaceId:'workspace',prompt:'整理文档',related:[]})}));
  assert.equal(response.status,200,await response.clone().text());
  assert.equal(records.get('task').sessionId,'new-session');
  assert.equal(sent.content[0].text,'整理文档');
 } finally { for(const cleanup of cleanups.reverse()) await cleanup(); }
});
