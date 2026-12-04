import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TaskBoard, execution } from './board.js';
function fixture(seed = []) {
  const records = new Map(seed.map(group => [group.id, structuredClone(group)]));
  const states = new Map();
  const sent = [];
  const runtime = {
    async create(workspaceId) { const sessionId = `s-${states.size}`; states.set(sessionId, { idle: true, pendingInput: [] }); return { sessionId }; },
    async idle(id) { return states.get(id)?.idle ?? true; },
    async prompt(id, requestId, prompt) { sent.push({ id, requestId, prompt }); states.set(id, { idle: false, pendingInput: [], turn: sent.length }); },
    async inspect(id) { return states.get(id); },
    async stop(id) { states.set(id, { idle: true, pendingInput: [], reason: 'aborted' }); },
  };
  const board = new TaskBoard({ table: { entries: () => records.entries(), get: id => records.get(id), put: async (id, group) => records.set(id, structuredClone(group)), delete: async id => records.delete(id) }, runtime, workspaces: () => [{ id: 'workspace', title: '开发' }] });
  const command = (id, action, values = {}) => board.command({ groupId: id, action, revision: records.get(id)?.revision, ...values });
  const create = async id => { await command(id, 'create', { name: id, context: `上下文-${id}`, workspaceId: 'workspace' }); };
  const add = (id, taskId) => command(id, 'add', { taskId, title: taskId, prompt: `执行-${taskId}` });
  const complete = id => states.set(id, { idle: true, pendingInput: [], reason: 'completed', turn: 1 });
  return { board, records, states, sent, runtime, command, create, add, complete };
}
test('different groups execute concurrently; one group sends only one task until successful completion', async () => {
  const f = fixture();
  await f.create('a'); await f.create('b');
  await f.add('a', 'a1'); await f.add('a', 'a2'); await f.add('b', 'b1');
  await f.command('a', 'start'); await f.command('b', 'start');
  await Promise.all([f.board.tick(), f.board.tick()]);
  assert.equal(f.sent.length, 2); assert.notEqual(f.sent[0].id, f.sent[1].id);
  const sessionId = f.records.get('a').sessionId;
  f.complete(sessionId); await f.board.tick();
  assert.equal(f.sent.length, 3); assert.equal(f.sent[2].id, sessionId);
  assert.match(f.sent[2].prompt, /上下文-a/);
});
test('approval and questions keep the serial gate until the original task finishes', async () => {
  const f = fixture(); await f.create('a'); await f.add('a', '1'); await f.add('a', '2'); await f.command('a', 'start'); await f.board.tick();
  const sid = f.records.get('a').sessionId;
  for (const [kind, status] of [['approval', 'approval'], ['question', 'question'], ['other', 'waiting']]) {
    f.states.set(sid, { idle: false, pendingInput: [kind], turn: 1 }); await f.board.tick();
    assert.equal(f.records.get('a').tasks[0].status, status); assert.equal(f.sent.length, 1);
  }
});
test('pause finishes the current task without dispatching the next', async () => {
  const f = fixture(); await f.create('a'); await f.add('a', '1'); await f.add('a', '2'); await f.command('a', 'start'); await f.board.tick();
  await f.command('a', 'pause'); f.complete(f.records.get('a').sessionId); await f.board.tick();
  assert.equal(f.sent.length, 1); assert.equal(f.records.get('a').tasks[0].status, 'completed');
});
test('stop waits for real cancellation; later work remains queued', async () => {
  const f = fixture(); await f.create('a'); await f.add('a', '1'); await f.add('a', '2'); await f.command('a', 'start'); await f.board.tick();
  f.runtime.stop = async () => {};
  await f.command('a', 'stop'); await f.board.tick();
  assert.equal(f.records.get('a').tasks[0].status, 'stopping');
  assert.equal(f.sent.length, 1);
  f.states.set(f.records.get('a').sessionId, { idle: true, pendingInput: [], reason: 'aborted' }); await f.board.tick();
  assert.equal(f.records.get('a').tasks[0].status, 'stopped');
  assert.equal(f.records.get('a').tasks[1].status, 'queued');
});
test('failure blocks following tasks; explicit retry retains the same session', async () => {
  const f = fixture(); await f.create('a'); await f.add('a', '1'); await f.add('a', '2'); await f.command('a', 'start'); await f.board.tick();
  const sid = f.records.get('a').sessionId;
  f.states.set(sid, { idle: true, pendingInput: [], reason: 'error' }); await f.board.tick();
  assert.equal(f.records.get('a').tasks[0].status, 'failed');
  await assert.rejects(f.command('a', 'start'), /重试或跳过/);
  await f.command('a', 'retry', { taskId: '1' }); await f.command('a', 'start'); await f.board.tick();
  assert.equal(f.sent.length, 2); assert.equal(f.sent[1].id, sid); assert.notEqual(f.sent[0].requestId, f.sent[1].requestId);
});
test('uncertain prompt acceptance is interrupted and never automatically repeated', async () => {
  const f = fixture(); await f.create('a'); await f.add('a', '1'); await f.command('a', 'start');
  f.runtime.prompt = async () => { throw new Error('connection lost after acceptance'); };
  await f.board.tick(); await f.board.tick();
  assert.equal(f.records.get('a').tasks[0].status, 'interrupted'); assert.equal(f.records.get('a').enabled, false);
});
test('restart pauses all groups and never sends tasks', async () => {
  const f = fixture(); await f.create('a'); await f.add('a', '1'); await f.command('a', 'start'); await f.board.tick();
  const restarted = fixture([...f.records.values()]); await restarted.board.initialize(); await restarted.board.tick();
  assert.equal(restarted.sent.length, 0); assert.equal(restarted.records.get('a').tasks[0].status, 'interrupted');
});
test('stale revisions cannot overwrite newer changes', async () => {
  const f = fixture(); await f.create('a'); const revision = f.records.get('a').revision;
  await f.add('a', '1'); await assert.rejects(f.board.command({ action: 'add', groupId: 'a', revision, taskId: '2', title: '2', prompt: '2' }), /状态已更新/);
  assert.equal(f.records.get('a').tasks.length, 1);
});
test('observation failure retains gate and does not dispatch', async () => {
  const f = fixture(); await f.create('a'); await f.add('a', '1'); await f.add('a', '2'); await f.command('a', 'start'); await f.board.tick();
  f.runtime.inspect = async () => { throw new Error('read unavailable'); }; await f.board.tick(); await f.board.tick();
  assert.equal(f.sent.length, 1); assert.equal(f.records.get('a').tasks[0].status, 'starting');
});
test('execution follows the matching prompt rather than a later manual turn', () => {
  const events = [
    { seq: 0, type: 'turn/start', data: { turn: 1 } },
    { seq: 1, type: 'user/message', data: { source: { rpcId: 'owned' } } },
    { seq: 2, type: 'turn/end', data: { turn: 1, reason: { kind: 'error' } } },
    { seq: 3, type: 'turn/start', data: { turn: 2 } },
    { seq: 4, type: 'turn/end', data: { turn: 2, reason: { kind: 'completed' } } },
  ];
  assert.deepEqual(execution(events, 'owned'), { turn: 1, reason: 'error' });
  assert.deepEqual(execution(events, 'missing'), {});
});
