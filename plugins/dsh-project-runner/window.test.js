import assert from 'node:assert/strict';
import test from 'node:test';
import { join, dirname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ProjectRunner } from './runner.js';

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
    show: () => { output += '[dsh-window-ready] current http://localhost:5118/\n'; } };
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

test('stopping during startup ignores late window notifications', { timeout: 5000 }, async t => {
  const app = await launch(t);
  await app.stop();
  app.show();
  await app.done;
  assert.equal(app.status().state, 'stopped');
});
