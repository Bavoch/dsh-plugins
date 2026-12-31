import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

test('blank sessions inherit the visible dock once, even with delayed adoption', () => {
  let plugin, dispose, retry;
  runInNewContext(readFileSync(new URL('./client.js', import.meta.url), 'utf8'), {
    window: { __ModuleLoader__: { load: entry => { plugin = entry.factory(() => ({})); } } },
    AbortController, cancelAnimationFrame() {}, requestAnimationFrame(fn) { retry = fn; },
  });
  const adopted = new Map();
  function attach(id, expanded, mode) {
    const layout = { expanded, mode, tabs: {}, nodes: {} };
    adopted.set(id, { store: {
      getSnapshot: () => ({ bySession: { [id]: { layout } } }),
      subscribe: () => () => {},
      actions: {
        setMode(key, value) { assert.equal(key, id); layout.mode = value; },
        setExpanded(key, value) { assert.equal(key, id); layout.expanded = value; },
        focusTab(key, tabId) {
          assert.equal(key, id);
          layout.nodes[layout.activePaneId].activeTabId = tabId;
        },
      },
    } });
    return layout;
  }
  const a = attach('a', true, 'fullscreen');
  const rows = ['a', 'b', 'c'].map(sessionId => ({ sessionId, reference: {}, retainTab() {} }));
  let current, visible;
  const views = { getSnapshot: () => visible, set: next => { visible = next; } };
  function select(id) {
    current = id;
    views.set(rows.map(row => ({ ...row, selected: row.sessionId === id })));
  }
  select('a');
  const workspace = {
    selection: { getSnapshot: () => ({ sessionId: current }) },
    openWorkspace(id, prepare) { prepare?.(id); select(id); },
  };
  const original = workspace.openWorkspace;
  plugin.apply({
    uiWorkspace: workspace, sidebarRight: { adopted },
    sessions: { list: { getSnapshot: () => ({ byId: { a: { cwd: 'A' }, b: { cwd: 'B' }, c: { cwd: 'A' } } }) } },
    slots: {
      entriesOfSlot: () => [{ options: {}, inject: () => ({ hooks: { views } }) }],
      register: () => () => {}, subscribe: () => () => {},
    },
    effect(fn, name) { if (name.endsWith('workspace views')) dispose = fn(); },
  });
  workspace.openWorkspace('c');
  assert.equal(visible.find(row => row.selected).sessionId, 'a');
  workspace.openWorkspace('b');
  const b = attach('b', false, 'push');
  retry();
  assert.deepEqual(b, a);
  Object.assign(b, { expanded: false, mode: 'push' });
  select('a');
  assert.equal(a.expanded, true);
  select('b');
  workspace.openWorkspace('c');
  assert.deepEqual(a, b);

  // A new chat can resolve to the same blank twice. Only ordinary
  // navigation should restore that blank's former tab.
  select('a');
  const pane = { activeTabId: 'first' };
  a.activePaneId = 'main';
  a.nodes.main = pane;
  a.tabs.first = { id: 'first', kind: 'browser', contentId: 'one' };
  a.tabs.second = { id: 'second', kind: 'browser', contentId: 'two' };
  workspace.openWorkspace('c');
  select('a');
  pane.activeTabId = 'second';
  workspace.openWorkspace('c');
  assert.equal(pane.activeTabId, 'second');
  select('a');
  assert.equal(pane.activeTabId, 'first');
  select('c');
  assert.equal(pane.activeTabId, 'second');
  dispose();
  assert.equal(workspace.openWorkspace, original);
});
