import assert from 'node:assert/strict';
import test from 'node:test';
import { apply } from './index.js';

test('concurrent badge requests share one history read and invalidate on new changes', async () => {
  let reads = 0;
  let route;
  const handlers = new Map();
  const events = Array.from({ length: 200 }, (_, i) => ({
    type: 'workspace/changes', seq: i + 1, data: { turn: i + 1 },
  }));
  apply({
    on: (key, callback) => handlers.set(key, callback),
    effect: install => install(),
    get: key => key === 'workspaceChanges' ? {
      summary: (_, seq) => ({ total: 1, added: seq, deleted: 0, files: [] }),
    } : undefined,
    connection: { fetch: { register: handler => { route = handler.fetch; } } },
    sessionQuery: { async readSession() {
      reads++;
      if (reads === 3) throw new Error('transient disconnect');
      return { events };
    } },
  });
  const read = async turn => {
    const response = await route(new Request('http://localhost/', {
      method: 'POST', body: JSON.stringify({ sessionId: 'long', turn }),
    }));
    return (await response.json()).stats;
  };
  const results = await Promise.all(events.map(event => read(event.data.turn)));
  assert.equal(reads, 1);
  results.forEach((stats, i) => assert.equal(stats.added, i + 1));
  const session = { id: 'long' };
  const update = { type: 'workspace/changes', seq: 401, data: { turn: 200 } };
  events.push(update);
  handlers.get('session/event')(session, update);
  assert.equal((await read(200)).added, 401);
  assert.equal(reads, 2);
  handlers.get('session/disposed')(session);
  assert.equal(await read(200), null);
  assert.equal((await read(200)).added, 401);
  assert.equal(reads, 4);
});
