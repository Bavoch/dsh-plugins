import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { publicConversation, parseRelated, parseContinuation, selectedContext } from './project-context.js';

test('only public messages and known same-project task IDs are used as context', () => {
  const events = [
    { type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '需求' }] } },
    { type: 'assistant/message', data: { message: { content: [{ type: 'reasoning', text: '私有推理' }, { type: 'text', text: '结果' }] } } },
    { type: 'tool/result', data: { message: { content: [{ type: 'text', text: '工具输出' }] } } },
  ];
  const messages = publicConversation(events);
  assert.deepEqual(messages, [{ role: 'user', text: '需求' }, { role: 'assistant', text: '结果' }]);
  const candidates = [{ id: 'a', title: '任务', status: 'completed', messages }];
  assert.deepEqual(parseRelated('{"related":["a","foreign","a"]}', candidates), ['a']);
  assert.equal(parseContinuation('{"continue":"a"}', candidates), 'a');
  assert.equal(parseContinuation('{"continue":"foreign"}', candidates), null);
  assert.deepEqual(selectedContext(candidates, ['foreign', 'a']).map(task => task.id), ['a']);
});

test('new tasks use independent sessions and preserve uncertain admissions without resending', async () => {
  const schema = { nullable() { return this; }, optional() { return this; } };
  globalThis.__dshProjectTest = {
    z: { object: () => schema, string: () => schema, number: () => schema, enum: () => schema, array: () => schema },
    defineDomain: x => x, domainTable: x => x,
  };
  const file = new URL('./project-tasks.js', import.meta.url);
  let source = await readFile(file, 'utf8');
  source = source.replace("import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain';", 'const { defineDomain, domainTable } = globalThis.__dshProjectTest;')
    .replace("import { z } from 'zod';", 'const { z } = globalThis.__dshProjectTest;')
    .replace("from './project-context.js'", `from '${new URL('./project-context.js', import.meta.url).href}'`);
  const { installProjectTasks } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  const saved = new Map(), events = new Map(), sent = [], cleanup = [];
  let route, count = 0, fail = false;
  const table = { entries: () => saved.entries(), get: id => saved.get(id), put: async (id, task) => saved.set(id, structuredClone(task)) };
  const ctx = {
    storageDomain: { open: async () => ({ table: () => table, close: async () => {} }) },
    workspaceRegistry: { list: () => [{ id: 'w', title: '项目' }, { id: 'other', title: '其他' }] },
    sessionController: {
      create: async () => ({ sessionId: `s${++count}` }),
      state: async () => ({ running: false, pendingInput: [], queue: [] }),
      prompt: async request => { sent.push(request); if (fail) throw Error('连接中断'); },
    },
    sessionQuery: { readSession: async id => ({ events: events.get(id) ?? [] }) },
    connection: { fetch: { register: value => { route = value; return () => {}; } } },
    effect: fn => { const value = fn(); if (value) cleanup.push(value); }, llm: {},
  };
  await installProjectTasks(ctx);
  const post = async body => route.fetch(new Request('http://local/api', { method: 'POST', body: JSON.stringify(body) }));
  try {
    assert.equal((await post({ action: 'start', id: 'a', workspaceId: 'w', prompt: '任务一', related: [] })).status, 200);
    events.set('s1', [
      { type: 'turn/start', seq: 1, data: { turn: 1 } },
      { type: 'user/message', seq: 2, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '任务一' }] } },
      { type: 'assistant/message', seq: 3, data: { message: { content: [{ type: 'text', text: '公开结果' }, { type: 'reasoning', text: '不应引用' }] } } },
      { type: 'turn/end', seq: 4, data: { turn: 1, reason: { kind: 'completed' } } },
    ]);
    assert.equal((await post({ action: 'start', id: 'b', workspaceId: 'w', prompt: '任务二', related: ['a', 'foreign'] })).status, 200);
    assert.notEqual(saved.get('a').sessionId, saved.get('b').sessionId);
    assert.deepEqual(saved.get('b').related, ['a']);
    assert.match(sent[1].content[0].text, /公开结果/);
    assert.doesNotMatch(sent[1].content[0].text, /不应引用/);
    assert.equal((await post({ action: 'follow', id: 'a', requestId: 'follow-1', prompt: '继续' })).status, 200);
    assert.equal((await post({ action: 'follow', id: 'a', requestId: 'follow-1', prompt: '继续' })).status, 409);
    fail = true;
    assert.equal((await post({ action: 'start', id: 'c', workspaceId: 'w', prompt: '任务三' })).status, 503);
    assert.equal(saved.get('c').state, 'uncertain');
    fail = false;
    assert.equal((await post({ action: 'start', id: 'c', workspaceId: 'w', prompt: '任务三' })).status, 409);
    assert.equal(sent.length, 4);
  } finally { for (const fn of cleanup.reverse()) await fn(); delete globalThis.__dshProjectTest; }
});
