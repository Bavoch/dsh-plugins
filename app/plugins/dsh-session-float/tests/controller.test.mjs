import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWindowController, clampGeometry } from '../src/controller.js';

function observable(initial) {
  let value = initial;
  const listeners = new Set();
  return { getSnapshot: () => value, subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    set(next) { value = next; for (const fn of [...listeners]) fn(); }, listeners };
}
function setup({ failOpen = false } = {}) {
  const panelId = 'plugin:windows';
  const list = observable({ byId: {}, ids: ['a', 'b', 'c'], phase: 'ready' });
  const panelInfo = observable({ activePanelId: null });
  const counts = new Map();
  const references = [];
  const bindings = new Map();
  const destroyed = [];
  const publish = () => list.set({ ...list.getSnapshot(), byId: Object.fromEntries(['a', 'b', 'c'].map(id => [id,
    { id, displayTitle: id, retainedBy: Object.fromEntries(counts.get(id) ?? []) }])) });
  const sessions = { list, retain(id, { source }) {
    if (!bindings.has(id)) bindings.set(id, { id, draft: 'draft-' + id, attachments: ['image-' + id] });
    const binding = bindings.get(id);
    const bySource = counts.get(id) ?? new Map(); counts.set(id, bySource);
    bySource.set(source, (bySource.get(source) ?? 0) + 1); publish();
    const ref = { sessionId: id, binding, released: 0,
      ready: failOpen ? Promise.reject(new Error('opening refused')) : Promise.resolve(binding),
      release() {
        if (this.released++) throw new Error('reference released twice');
        bySource.set(source, bySource.get(source) - 1); publish();
        if ([...bySource.values()].every(n => n === 0)) { destroyed.push(id); bindings.delete(id); }
      } };
    references.push(ref); return ref;
  } };
  let main = sessions.retain('a', { source: 'mainView' });
  const changes = [];
  const layout = { panelInfo, selectPanel(id) { changes.push(id); panelInfo.set({ activePanelId: id }); } };
  const navigation = { openSession(id) {
    const next = sessions.retain(id, { source: 'mainView' });
    const previous = main; main = next; previous.release(); layout.selectPanel(null);
  } };
  const controller = createWindowController({ sessions, layout, navigation, panelId, source: 'plugin:floating' });
  return { controller, references, layout, navigation, counts, destroyed, bindings, changes, sessions };
}
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };

test('popping a background session preserves the current main session and uses one reference', async () => {
  const env = setup();
  env.controller.pop('b', 'B'); await flush();
  assert.deepEqual(env.changes, []);
  assert.equal(env.controller.mainId(), 'a');
  assert.equal(env.controller.getSnapshot().windows[0].phase, 'ready');
  const referenceCount = env.references.length;
  env.controller.pop('b', 'B');
  assert.equal(env.references.length, referenceCount);
  assert.equal(env.controller.getSnapshot().windows.length, 1);
  env.controller.dispose();
});

test('popping the main session switches to our registered panel and preserves the binding and draft', async () => {
  const env = setup();
  const original = env.bindings.get('a');
  env.controller.pop('a', 'A'); await flush();
  assert.deepEqual(env.changes, ['plugin:windows']);
  assert.strictEqual(env.controller.getSnapshot().windows[0].reference.binding, original);
  env.controller.putBack('a'); await flush();
  assert.deepEqual(env.controller.getSnapshot().windows, []);
  assert.strictEqual(env.bindings.get('a'), original);
  assert.deepEqual(original.attachments, ['image-a']);
  assert.equal(original.draft, 'draft-a');
  assert.deepEqual(env.destroyed, []);
  env.controller.dispose();
});

test('several windows remain independent when one returns, including no lifetime gap', async () => {
  const env = setup();
  env.controller.pop('b', 'B'); env.controller.pop('c', 'C'); await flush();
  const binding = env.bindings.get('b');
  env.controller.putBack('b'); await flush();
  assert.deepEqual(env.controller.getSnapshot().windows.map(item => item.id), ['c']);
  assert.equal(env.controller.mainId(), 'b');
  assert.strictEqual(env.bindings.get('b'), binding);
  assert.ok(!env.destroyed.includes('b'));
  assert.equal(env.counts.get('b').get('plugin:floating'), 0);
  assert.equal(env.counts.get('b').get('mainView'), 1);
  env.controller.dispose();
});

test('normal sidebar navigation returns only that floating session', async () => {
  const env = setup();
  env.controller.pop('b', 'B'); env.controller.pop('c', 'C'); await flush();
  env.navigation.openSession('b'); await flush();
  assert.deepEqual(env.controller.getSnapshot().windows.map(item => item.id), ['c']);
  assert.equal(env.counts.get('b').get('plugin:floating'), 0);
  env.controller.dispose();
});

test('switching to an unrelated panel neither returns nor releases floating sessions', async () => {
  const env = setup();
  env.controller.pop('b', 'B'); await flush();
  env.layout.selectPanel('other-plugin:panel');
  assert.equal(env.controller.getSnapshot().windows.length, 1);
  const before = env.changes.length;
  env.controller.dispose();
  assert.equal(env.changes.length, before);
  assert.equal(env.layout.panelInfo.getSnapshot().activePanelId, 'other-plugin:panel');
});

test('viewport clamp, resize and keyboard/pointer moves keep every window reachable', async () => {
  const env = setup();
  env.controller.pop('b', 'B'); env.controller.pop('c', 'C'); await flush();
  const [b, c] = env.controller.getSnapshot().windows;
  assert.notEqual(b.x, c.x);
  env.controller.move('b', -999, 9999);
  env.controller.setBounds({ left: 8, top: 40, width: 320, height: 440 });
  for (const item of env.controller.getSnapshot().windows) {
    assert.ok(item.x >= 0 && item.y >= 0);
    assert.ok(item.x + item.width <= 320);
    assert.ok(item.y + item.height <= 440);
  }
  env.controller.front('b');
  assert.equal(env.controller.getSnapshot().windows.at(-1).id, 'b');
  assert.deepEqual(clampGeometry({ x: -3, y: 100, width: 90, height: 60 }, { width: 100, height: 70 }),
    { x: 0, y: 10, width: 90, height: 60 });
  env.controller.dispose();
});

test('open errors remain visible and can be returned without adding business operations', async () => {
  const env = setup({ failOpen: true });
  // The main fake reference is deliberately rejected too; native navigation consumes its ready result.
  env.references[0].ready.catch(() => {});
  env.controller.pop('b', 'B'); await flush();
  assert.equal(env.controller.getSnapshot().windows[0].phase, 'error');
  assert.match(env.controller.getSnapshot().windows[0].error, /opening refused/);
  env.controller.dispose();
});

test('teardown releases plugin references exactly once and unsubscribes without changing unrelated navigation', async () => {
  const env = setup();
  env.controller.pop('b', 'B'); env.controller.pop('c', 'C'); await flush();
  const [main, ...owned] = env.references;
  env.controller.dispose(); env.controller.dispose(); await flush();
  assert.equal(main.released, 0);
  assert.ok(owned.every(ref => ref.released === 1));
  assert.equal(env.sessions.list.listeners.size, 0);
  assert.equal(env.layout.panelInfo.listeners.size, 0);
  assert.deepEqual(env.changes, []);
});
