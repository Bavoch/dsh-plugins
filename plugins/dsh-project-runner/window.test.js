import assert from 'node:assert/strict';
import test from 'node:test';
import { join, dirname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ProjectRunner } from './runner.js';
import { createServer } from 'node:http';
import { waitForPreview } from './preview.js';

async function launch(t) {
  const npm = process.env.npm_execpath || join(dirname(process.execPath), process.platform === 'win32' ? 'npm.cmd' : 'npm');
  const workspace = { id: 'desktop', path: import.meta.dirname };
  let output = 'Local: http://localhost:5118/\n[dsh-window-ready] old http://localhost:5118/\n';
  const processExit = Promise.withResolvers();
  const runner = new ProjectRunner({ get: () => workspace }, {
    resolveExecutable: async name => name.startsWith('npm') ? npm : process.execPath,
    spawn({ env }) {
      assert.equal(env.DSH_WINDOW_RUN_ID, 'current');
      return {
        done: processExit.promise, waitForExit: async () => true,
        terminate: () => processExit.resolve({ exitCode: 1 }),
        collected: { stdout: { readFrom: () => ({ text: output }) } },
      };
    },
  });
  const record = { workspace, controller: new AbortController(), state: 'starting', runId: 'current' };
  runner.records.set(workspace.id, record);
  t.after(() => runner.dispose());
  const done = runner.launch(record, { manager: 'npm', script: 'dev', dependencies: [], waitForWindow: true });
  for (let i = 0; i < 100 && !record.handle && record.state === 'starting'; i++) await delay(10);
  assert.equal(record.stage, 'waitingForWindow', record.detail);
  const status = () => runner.status(workspace.id);
  assert.equal(status().state, 'starting');
  assert.equal(status().previewUrl, undefined);
  return { done, status, exit: processExit.resolve, stop: () => runner.stop(workspace.id),
    show: (address = 'http://localhost:5118/') => { output += '[dsh-window-ready] current ' + address + '\n'; } };
}

test('only the current window can complete a desktop launch', { timeout: 5000 }, async t => {
  const app = await launch(t);
  app.show();
  await app.done;
  assert.equal(app.status().state, 'running');
  assert.equal(app.status().previewUrl, 'http://localhost:5118/');
});

test('early clean exit without a window fails startup', { timeout: 5000 }, async t => {
  const app = await launch(t);
  app.exit({ exitCode: 0 });
  await app.done;
  assert.equal(app.status().state, 'failed');
});

test('visible native launcher does not need a web preview', { timeout: 5000 }, async t => {
  const app = await launch(t);
  app.show('-');
  await app.done;
  assert.equal(app.status().state, 'running');
  assert.equal(app.status().previewUrl, undefined);
});

test('web startup waits through HTTP 503 and remembers the advertised URL', { timeout: 5000 }, async t => {
  let hits = 0;
  let output;
  const server = createServer((_, response) => {
    output = '';
    response.writeHead(++hits === 1 ? 503 : 200).end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const address = 'http://127.0.0.1:' + server.address().port + '/';
  output = 'Local: ' + address;
  const handle = { done: new Promise(() => {}), collected: { stdout: { readFrom: () => ({ text: output }) } } };
  assert.equal(await waitForPreview(handle, t.signal), address);
  assert.equal(hits, 2);
});

test('stopping during startup ignores late window notifications', { timeout: 5000 }, async t => {
  const app = await launch(t);
  await app.stop();
  app.show();
  await app.done;
  assert.equal(app.status().state, 'stopped');
});

test('manual preview recovery restarts only the same refused web run', async () => {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const runner = new ProjectRunner({}, {});
  const record = { state: 'running', runId: 'current', command: 'npm run dev',
    previewUrl: 'http://127.0.0.1:' + server.address().port };
  runner.records.set('web', record);
  const calls = [];
  runner.stop = async id => { calls.push(id); record.state = 'stopped'; };
  runner.start = async (id, command) => calls.push([id, command]);
  const retry = () => runner.recoverPreview('web', 'current', record.command);
  try { await retry(); } finally { server.close(); }
  await runner.recoverPreview('web', 'old', record.command);
  record.desktop = true;
  await retry();
  record.desktop = false;
  assert.deepEqual(calls, []);
  await retry();
  assert.deepEqual(calls, ['web', ['web', 'npm run dev']]);
});
