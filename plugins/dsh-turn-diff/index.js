import { readFile, stat } from 'node:fs/promises';

const ROUTE = '/api/dsh-turn-diff';
const MAX_FILE_BYTES = 1_000_000;

export const name = '@local/dsh-turn-diff';
export const inject = ['connection', 'sessionQuery', 'fs'];

/**
 * Line counts for one Turn, both while it runs and after it settles.
 *
 * While a Turn runs, each file write or edit under a tool call contributes the
 * lines it added and removed, so the badge grows with the work. After the Turn
 * ends, the badge reads the same recorded summary the changed-files card uses,
 * which replaces the running estimate with the final net counts.
 */
export function apply(ctx) {
  let disposed = false;
  /** `sessionId:turn` → accumulated live counts. */
  const live = new Map();
  /** Session id → its current Turn. */
  const turns = new Map();
  /** Tool execution object → the Session that owns it. */
  const owners = new WeakMap();

  const readText = async (path) => {
    try {
      const info = await stat(path);
      if (!info.isFile() || info.size > MAX_FILE_BYTES) return undefined;
      return await readFile(path, 'utf8');
    } catch (error) {
      return error?.code === 'ENOENT' ? '' : undefined;
    }
  };

  /** Multiset line difference: a practical estimate until the Turn's exact summary exists. */
  const countDiff = (before, after) => {
    const counts = new Map();
    for (const line of before === '' ? [] : before.split('\n')) counts.set(line, (counts.get(line) ?? 0) + 1);
    let added = 0;
    for (const line of after === '' ? [] : after.split('\n')) {
      const remaining = counts.get(line) ?? 0;
      if (remaining > 0) counts.set(line, remaining - 1);
      else added += 1;
    }
    let deleted = 0;
    for (const remaining of counts.values()) deleted += remaining;
    return { added, deleted };
  };

  const accumulate = (key, delta) => {
    const entry = live.get(key) ?? { added: 0, deleted: 0 };
    entry.added += delta.added;
    entry.deleted += delta.deleted;
    live.set(key, entry);
  };

  const track = async (target, actor, next) => {
    const session = owners.get(actor);
    const turn = session === undefined ? undefined : turns.get(session.id);
    let path;
    if (session !== undefined && turn !== undefined) {
      try { path = ctx.fs.processPath(target); } catch { path = undefined; }
    }
    const before = path === undefined ? undefined : await readText(path);
    const intent = await next();
    if (before !== undefined && path !== undefined && session !== undefined && turn !== undefined) {
      const after = await readText(path);
      if (after !== undefined) accumulate(`${session.id}:${turn}`, countDiff(before, after));
    }
    return intent;
  };

  ctx.on('session/event', (session, event) => {
    if (event.type === 'turn/start') turns.set(session.id, event.data.turn);
    else if (event.type === 'turn/end') turns.delete(session.id);
  });

  ctx.on('session/disposed', (session) => {
    turns.delete(session.id);
    for (const key of [...live.keys()]) {
      if (key.startsWith(`${session.id}:`)) live.delete(key);
    }
  });

  ctx.on('tools/pre-execute', async (exec, next) => {
    const session = exec.agent?.session;
    if (session !== undefined) owners.set(exec, session);
    return next();
  });

  for (const event of ['fs/write-intent', 'fs/edit-intent', 'fs/delete-intent']) {
    ctx.on(event, track, { prepend: true });
  }

  const json = (value, status = 200) => Response.json(value, {
    status,
    headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  });

  const settled = async (sessionId, turn) => {
    const changes = ctx.get('workspaceChanges');
    if (changes === undefined) return null;
    try {
      const snapshot = await ctx.sessionQuery.readSession(sessionId);
      const announcement = snapshot.events.findLast(event =>
        event.type === 'workspace/changes' && event.data?.turn === turn);
      if (announcement === undefined) return null;
      const summary = changes.summary(sessionId, announcement.seq);
      if (summary === undefined || summary.total === 0) return null;
      return { turn, total: summary.total, added: summary.added, deleted: summary.deleted };
    } catch {
      return null;
    }
  };

  const handle = async (request) => {
    if (request.method !== 'POST') return json({ stats: null }, 405);
    let input;
    try {
      const body = await request.text();
      if (body.length > 512) return json({ stats: null }, 400);
      input = JSON.parse(body);
    } catch {
      return json({ stats: null }, 400);
    }
    const { sessionId, turn } = input ?? {};
    if (disposed || typeof sessionId !== 'string' || sessionId.length > 128
      || !Number.isSafeInteger(turn) || turn < 1) return json({ stats: null }, 400);

    const running = live.get(`${sessionId}:${turn}`);
    if (running !== undefined && (running.added > 0 || running.deleted > 0)) {
      return json({ stats: { turn, total: 0, added: running.added, deleted: running.deleted, live: true } });
    }
    return json({ stats: await settled(sessionId, turn) });
  };

  ctx.effect(() => ctx.connection.fetch.register({
    path: ROUTE, methods: ['POST'], requestBody: 'buffered', fetch: handle,
  }), 'turn-diff: authenticated stats route');

  ctx.effect(() => () => {
    disposed = true;
    live.clear();
    turns.clear();
  }, 'turn-diff: pending requests');
}
