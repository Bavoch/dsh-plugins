import test from 'node:test';
import assert from 'node:assert/strict';
import { installNextTask, parseSuggestion } from './next-task.js';

function fixture(t, outputs) {
  const events = [
    { seq: 0, type: 'turn/start', data: { turn: 1 } },
    { seq: 1, type: 'request/header', data: { header: { config: { provider: 'test', model: 'mock' } } } },
    { seq: 2, type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '检查项目' }] } },
    { seq: 3, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
  ];
  let route;
  let calls = 0;
  installNextTask({
    on() {}, effect(fn) { t.after(fn()); },
    sessions: { get: () => ({}) }, sessionQuery: { readSession: async () => ({ events }) },
    connection: { fetch: { register(entry) { route = entry; return () => {}; } } },
    llm: { async prepareCall() {
      const output = outputs[calls++];
      if (output instanceof Error) throw output;
      return { async *stream() {
        yield { type: 'text-delta', index: 0, text: output };
        yield { type: 'finish', reason: { kind: 'stop' } };
      } };
    } },
  });
  return {
    calls: () => calls,
    request: () => route.fetch(new Request('http://localhost' + route.path, {
      method: 'POST', body: JSON.stringify({ sessionId: 'demo', turn: 1, endSeq: 3 }),
    })),
  };
}

test('transient failure does not poison the completed turn; retries coalesce', async t => {
  const f = fixture(t, [new Error('temporary'), '{"suggestion":"核对剩余项目"}']);
  assert.equal((await f.request()).status, 502);
  const results = await Promise.all([f.request(), f.request(), f.request()]);
  for (const result of results) assert.equal((await result.json()).suggestion, '核对剩余项目');
  assert.equal(f.calls(), 2);
});

test('explicit no suggestion is cached without another model call', async t => {
  const f = fixture(t, ['{"suggestion":null}']);
  assert.equal((await f.request()).status, 200);
  assert.equal((await (await f.request()).json()).suggestion, null);
  assert.equal(f.calls(), 1);
});

test('accept a single JSON fence but reject arbitrary prose', () => {
  const ticks = String.fromCharCode(96).repeat(3);
  assert.equal(parseSuggestion(ticks + 'json\n{"suggestion":"继续核对"}\n' + ticks), '继续核对');
  assert.equal(parseSuggestion('other text {"suggestion":"test"}'), null);
});
