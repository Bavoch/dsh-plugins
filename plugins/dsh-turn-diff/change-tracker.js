import { lstat, readdir, readFile, readlink, mkdir, writeFile, rename } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { resolve, isAbsolute, join, dirname, relative } from 'node:path';
import { createHash } from 'node:crypto';

const OMIT = new Set(['.git', 'node_modules', '.cache', 'dist', 'build', '.next', '.DS_Store']);
const MAX_FILES = 3000;
const MAX_BYTES = 32 * 1024 * 1024;
const MAX_FILE = 2 * 1024 * 1024;
const inside = (root, path) => { const rel = relative(root, path); return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel)); };

export function lineChanges(before, after) {
  const lines = text => text === '' ? [] : text.replace(/\n$/u, '').split('\n');
  let a = lines(before), b = lines(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  a = a.slice(start); b = b.slice(start);
  while (a.length && b.length && a.at(-1) === b.at(-1)) { a.pop(); b.pop(); }
  if (!a.length || !b.length) return { added: b.length, deleted: a.length };
  // Myers edit distance counts moves as a deletion plus an addition, as git does.
  let frontier = new Map([[1, 0]]), work = 0;
  for (let d = 0; d <= a.length + b.length; d++) {
    const next = new Map();
    for (let k = -d; k <= d; k += 2) {
      if (++work > 500000) return { added: b.length, deleted: a.length, coarse: true };
      let x = k === -d || (k !== d && (frontier.get(k - 1) ?? -Infinity) < (frontier.get(k + 1) ?? -Infinity))
        ? frontier.get(k + 1) ?? 0 : (frontier.get(k - 1) ?? 0) + 1;
      let y = x - k;
      while (x < a.length && y < b.length && a[x] === b[y]) { x++; y++; }
      next.set(k, x);
      if (x >= a.length && y >= b.length) return { added: (d + b.length - a.length) / 2, deleted: (d + a.length - b.length) / 2 };
    }
    frontier = next;
  }
}

export function changeTargets(exec, profileDir) {
  const args = exec.arguments ?? {};
  const cwd = args.cwd ?? exec.agent?.session?.header?.cwd;
  const paths = new Set();
  const add = path => {
    if (typeof path !== 'string' || !path || /[\n\r\0$`*?]/u.test(path)) return;
    const absolute = isAbsolute(path) ? resolve(path) : typeof cwd === 'string' ? resolve(cwd, path) : null;
    if (absolute && absolute !== homedir() && absolute !== dirname(absolute) && absolute !== tmpdir()
      && !inside(tmpdir(), absolute) && !inside('/tmp', absolute) && !inside('/private/tmp', absolute)) paths.add(absolute);
  };
  for (const key of ['file_path', 'path', 'cwd']) add(args[key]);
  const command = args.command ?? args.cmd ?? args.code ?? args.input;
  if (typeof command === 'string') {
    // Read literal paths only; never evaluate shell substitutions or command text.
    for (const match of command.matchAll(/(?:"(\/[^"\n]+)"|'(\/[^'\n]+)'|(?<![\w:/])(\/[^\s"'`|&;()<>{}\\]+))/gu)) add(match[1] ?? match[2] ?? match[3]);
    if (process.platform === 'win32') {
      for (const match of command.matchAll(/(?:^|\s)(?:"([A-Za-z]:[\\/][^"\r\n]+)"|'([A-Za-z]:[\\/][^'\r\n]+)'|([A-Za-z]:[\\/][^\s"'|&;()<>{}]+))/gu)) add(match[1] ?? match[2] ?? match[3]);
    }
    if (typeof cwd === 'string') add(cwd);
  }
  if (exec.name === 'plugin_manager' && profileDir) {
    for (const name of ['package.json', 'pnpm-lock.yaml', 'cordis.patch.yml']) add(join(profileDir, name));
    if (typeof args.target === 'string' && isAbsolute(args.target)) add(args.target);
  }
  return [...paths].filter(path => ![...paths].some(other => path !== other && inside(other, path)));
}

async function snapshot(roots) {
  const files = new Map();
  let bytes = 0, visited = 0;
  files.complete = true;
  const walk = async path => {
    if (++visited > MAX_FILES || bytes > MAX_BYTES) { files.complete = false; return; }
    let info;
    try { info = await lstat(path); } catch (error) { if (error.code !== 'ENOENT') files.complete = false; return; }
    if (info.isSymbolicLink()) {
      const text = await readlink(path).catch(() => null);
      if (text === null) { files.complete = false; return; }
      files.set(path, { hash: `link:${text}`, text: null }); return;
    }
    if (info.isDirectory()) {
      const entries = await readdir(path, { withFileTypes: true }).catch(() => { files.complete = false; return []; });
      for (const entry of entries) if (!OMIT.has(entry.name) && !entry.name.startsWith('.credentials')) await walk(join(path, entry.name));
      return;
    }
    if (!info.isFile()) return;
    if (info.size > MAX_FILE || bytes + info.size > MAX_BYTES) { files.complete = false; return; }
    const buffer = await readFile(path).catch(() => null);
    if (buffer === null) { files.complete = false; return; }
    bytes += buffer.length;
    files.set(path, { hash: createHash('sha256').update(buffer).digest('hex'), text: buffer.subarray(0, 8000).includes(0) ? null : buffer.toString('utf8') });
  };
  for (const root of roots) await walk(root);
  return files;
}

export function createChangeTracker({ profileDir, storageFile, warn = () => {} } = {}) {
  const saved = new Map();
  const ready = storageFile ? readFile(storageFile, 'utf8').then(text => {
    for (const [key, value] of JSON.parse(text)) if (value && Array.isArray(value.files)
      && Number.isSafeInteger(value.turn) && Number.isFinite(value.added) && Number.isFinite(value.deleted)) saved.set(key, value);
  }).catch(() => {}) : Promise.resolve();
  let writes = Promise.resolve();
  const persist = (key, value) => {
    writes = writes.then(async () => {
      await ready;
      saved.set(key, value);
      while (saved.size > 128) saved.delete(saved.keys().next().value);
      if (!storageFile) return;
      await mkdir(dirname(storageFile), { recursive: true });
      const temporary = `${storageFile}.${process.pid}.tmp`;
      await writeFile(temporary, JSON.stringify([...saved]), { mode: 0o600 });
      await rename(temporary, storageFile);
    }).catch(warn);
    return writes;
  };
  const turns = new Map();
  const records = new Map();
  const start = (sessionId, turn) => {
    turns.set(sessionId, turn);
    records.set(`${sessionId}:${turn}`, { baseline: new Map(), current: new Map(), tail: Promise.resolve() });
    if (records.size > 128) {
      const oldest = [...records.keys()].find(key => ![...turns].some(([id, n]) => key === `${id}:${n}`));
      if (oldest) records.delete(oldest);
    }
  };
  const around = async (exec, next) => {
    const session = exec.agent?.session;
    const turn = session && turns.get(session.id);
    const state = session && records.get(`${session.id}:${turn}`);
    if (!state) return next();
    const roots = changeTargets(exec, profileDir);
    let before;
    try {
      before = await snapshot(roots);
      for (const [path, file] of before) if (!state.baseline.has(path)) state.baseline.set(path, file);
    } catch (error) { warn(error); }
    // tools/execute wraps the dispatched body, unlike pre-execute or fs intents.
    try { return await next(); }
    finally {
      if (before) {
        const update = state.tail.then(async () => {
          const after = await snapshot(roots);
          for (const path of new Set([...before.keys(), ...after.keys()])) {
            if (!state.baseline.has(path) && !before.complete) continue;
            if (!after.has(path) && !after.complete) continue;
            if (!state.baseline.has(path)) state.baseline.set(path, before.get(path) ?? null);
            state.current.set(path, after.get(path) ?? null);
          }
        }).catch(warn);
        state.tail = update;
        await update;
      }
    }
  };
  const stats = async (sessionId, turn) => {
    const state = records.get(`${sessionId}:${turn}`);
    if (!state) { await ready; return saved.get(`${sessionId}:${turn}`) ?? null; }
    await state.tail;
    const files = [];
    for (const [path, after] of state.current) {
      const before = state.baseline.get(path);
      if ((before?.hash ?? null) === (after?.hash ?? null)) continue;
      const counts = (before && before.text === null) || (after && after.text === null)
        ? { added: 0, deleted: 0 } : lineChanges(before?.text ?? '', after?.text ?? '');
      files.push({ path, ...counts });
    }
    return { turn, total: files.length, added: files.reduce((n, f) => n + f.added, 0), deleted: files.reduce((n, f) => n + f.deleted, 0), files };
  };
  const end = async id => {
    const turn = turns.get(id);
    turns.delete(id);
    if (turn !== undefined) {
      const value = await stats(id, turn);
      if (value) await persist(`${id}:${turn}`, value);
      records.delete(`${id}:${turn}`);
    }
  };
  return { start, around, stats, end, forget: id => { turns.delete(id); for (const key of records.keys()) if (key.startsWith(`${id}:`)) records.delete(key); }, clear: async () => { await writes; turns.clear(); records.clear(); } };
}

export function recordedOperations(events, turn) {
  const removals = new Set();
  const calls = new Map(events.filter(e => e.type === 'tool/call' && e.data?.turn === turn && e.data.name === 'plugin_manager').map(e => [e.data.callId, e]));
  for (const event of events) {
    if (event.type !== 'tool/result' || event.data?.turn !== turn || event.data.message?.isError) continue;
    const call = calls.get(event.data.message?.toolCallId ?? event.data.message?.source?.callId);
    if (!call) continue;
    try {
      const args = JSON.parse(call.data.arguments);
      const text = event.data.message.content.filter(b => b.type === 'text').map(b => b.text).join('\n');
      const result = JSON.parse(text);
      if (args.action === 'remove_bundle' && result.changed === true && result.application === 'applied' && result.target === args.target) removals.add(args.target);
    } catch { /* Legacy or non-JSON tool results provide no verified operation. */ }
  }
  return removals.size ? { removedBundles: removals.size } : null;
}
