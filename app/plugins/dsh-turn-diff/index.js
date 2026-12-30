import { join, resolve, isAbsolute } from 'node:path';
import { createChangeTracker, recordedOperations } from './change-tracker.js';

export const name = '@local/dsh-turn-diff';
export const inject = ['connection', 'sessionQuery'];

// Keep only sequence numbers and confirmed counts. readSession validates and
// copies the entire history, including attachments, even for one badge.
function indexChanges({ events }) {
  const changes = new Map();
  const receipts = new Map();
  let latest = 0;
  for (const event of events) {
    const turn = event.data?.turn;
    if (Number.isSafeInteger(turn)) latest = Math.max(latest, turn);
    if (event.type === 'workspace/changes') changes.set(turn, event.seq);
    if (event.type === 'tool/call' && event.data.name === 'plugin_manager') {
      if (!receipts.has(turn)) receipts.set(turn, []);
      receipts.get(turn).push(event);
    } else if (event.type === 'tool/result') receipts.get(turn)?.push(event);
  }
  const operations = new Map();
  for (const [turn, group] of receipts) operations.set(turn, recordedOperations(group, turn));
  return { changes, operations, latest };
}

export function apply(ctx) {
  let disposed = false;
  const indexes = new Map();
  function readIndex(id, turn) {
    const hit = indexes.get(id);
    if (hit && hit.until > Date.now() && turn <= hit.through) return hit.pending;
    indexes.delete(id);
    if (indexes.size >= 16) indexes.delete(indexes.keys().next().value);
    const entry = { through: Infinity, until: Date.now() + 60_000 };
    const pending = ctx.sessionQuery.readSession(id).then(indexChanges).then(index => {
      entry.through = Math.max(turn, index.latest);
      return index;
    });
    entry.pending = pending;
    indexes.set(id, entry);
    pending.catch(() => { if (indexes.get(id) === entry) indexes.delete(id); });
    return pending;
  }
  const profileDir = ctx.get('profileContext')?.dir ?? ctx.get('pluginManager')?.profile?.dir;
  const tracker = createChangeTracker({ profileDir,
    storageFile: profileDir ? join(profileDir, '.plugin-manager', 'turn-diff-records.json') : undefined,
    warn: error => ctx.logger?.warn(`turn-diff: ${String(error)}`),
  });
  ctx.on('session/event', (session, event) => {
    if (event.type === 'workspace/changes' || event.type === 'turn/end'
      || (event.type === 'tool/call' && event.data.name === 'plugin_manager')) indexes.delete(session.id);
    if (event.type === 'turn/start') tracker.start(session.id, event.data.turn);
    else if (event.type === 'turn/end') void tracker.end(session.id);
  });
  ctx.on('session/disposed', session => { indexes.delete(session.id); tracker.forget(session.id); });
  ctx.on('tools/execute', (exec, next) => tracker.around(exec, next));

  const json = (value, status = 200) => Response.json(value, { status,
    headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  });
  const handle = async request => {
    if (request.method !== 'POST') return json({ stats: null }, 405);
    let input;
    try { const body = await request.text(); if (body.length > 512) return json({ stats: null }, 400); input = JSON.parse(body); }
    catch { return json({ stats: null }, 400); }
    const { sessionId, turn } = input ?? {};
    if (disposed || typeof sessionId !== 'string' || !sessionId || sessionId.length > 128
      || !Number.isSafeInteger(turn) || turn < 1) return json({ stats: null }, 400);
    let index;
    try { index = await readIndex(sessionId, turn); } catch { /* Local captures remain available. */ }
    const captured = await tracker.stats(sessionId, turn);
    const seq = index?.changes.get(turn);
    const operation = index?.operations.get(turn);
    const native = seq !== undefined && ctx.get('workspaceChanges')?.summary(sessionId, seq);
    if (native && !(native.total === 0 && !captured?.total && operation)) {
      // Native snapshots own in-workspace changes. Add only paths they did not
      // already count, such as plugin sources and profile files outside the cwd.
      const paths = new Set((native.files ?? []).map(file => isAbsolute(file.path) ? file.path : resolve(native.cwd, file.path)));
      const extra = (captured?.files ?? []).filter(file => !paths.has(file.path));
      return json({ stats: { turn, total: native.total + extra.length,
        added: native.added + extra.reduce((n, file) => n + file.added, 0),
        deleted: native.deleted + extra.reduce((n, file) => n + file.deleted, 0),
      } });
    }
    if (captured?.total > 0) return json({ stats: { turn, total: captured.total, added: captured.added, deleted: captured.deleted } });
    // Historical successful management receipts establish the real operation,
    // even if the old Host never captured source files or kept line snapshots.
    if (operation) return json({ stats: { turn, total: 0, added: 0, deleted: 0, ...operation } });
    return json({ stats: captured && { turn, total: 0, added: 0, deleted: 0 } });
  };
  ctx.effect(() => ctx.connection.fetch.register({ path: '/api/dsh-turn-diff', methods: ['POST'], requestBody: 'buffered', fetch: handle }), 'turn-diff: authenticated stats route');
  ctx.effect(() => async () => { disposed = true; indexes.clear(); await tracker.clear(); }, 'turn-diff: pending requests');
}
