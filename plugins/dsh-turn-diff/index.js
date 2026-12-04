import { join, resolve, isAbsolute } from 'node:path';
import { createChangeTracker, recordedOperations } from './change-tracker.js';

export const name = '@local/dsh-turn-diff';
export const inject = ['connection', 'sessionQuery'];

export function apply(ctx) {
  let disposed = false;
  const profileDir = ctx.get('profileContext')?.dir ?? ctx.get('pluginManager')?.profile?.dir;
  const tracker = createChangeTracker({ profileDir,
    storageFile: profileDir ? join(profileDir, '.plugin-manager', 'turn-diff-records.json') : undefined,
    warn: error => ctx.logger?.warn(`turn-diff: ${String(error)}`),
  });
  ctx.on('session/event', (session, event) => {
    if (event.type === 'turn/start') tracker.start(session.id, event.data.turn);
    else if (event.type === 'turn/end') void tracker.end(session.id);
  });
  ctx.on('session/disposed', session => tracker.forget(session.id));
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
    let snapshot;
    try { snapshot = await ctx.sessionQuery.readSession(sessionId); } catch { /* Local captured results can survive unavailable session storage. */ }
    const captured = await tracker.stats(sessionId, turn);
    const announcement = snapshot?.events.findLast(event => event.type === 'workspace/changes' && event.data?.turn === turn);
    const native = announcement && ctx.get('workspaceChanges')?.summary(sessionId, announcement.seq);
    if (native && !(native.total === 0 && !captured?.total && snapshot && recordedOperations(snapshot.events, turn))) {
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
    const operation = snapshot && recordedOperations(snapshot.events, turn);
    if (operation) return json({ stats: { turn, total: 0, added: 0, deleted: 0, ...operation } });
    return json({ stats: captured && { turn, total: 0, added: 0, deleted: 0 } });
  };
  ctx.effect(() => ctx.connection.fetch.register({ path: '/api/dsh-turn-diff', methods: ['POST'], requestBody: 'buffered', fetch: handle }), 'turn-diff: authenticated stats route');
  ctx.effect(() => async () => { disposed = true; await tracker.clear(); }, 'turn-diff: pending requests');
}
