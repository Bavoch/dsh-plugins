import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { apply } from './index.js';

function routeFor(t, admission) {
  let route;
  apply({
    connection: {
      browserPeer: { id: 'browser' },
      admit: () => admission,
      fetch: { register(value) { route = value; return () => {}; } },
    },
    effect(setup) { t.after(setup()); },
    workspaceRegistry: { list: () => [] },
  });
  return (options = {}) => route.fetch(new Request('http://localhost' + route.path, options));
}

test('desktop owner has a separate identity from the browser', async t => {
  const request = routeFor(t, { peer: { id: 'desktop', principal: { kind: 'owner' } } });
  const response = await request();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), []);
  assert.equal((await request({ method: 'POST', body: '{}' })).status, 400);
});

test('reject guests and failed authentication before reading any workspace', async t => {
  for (const [admission, status] of [
    [{ peer: { id: 'browser', principal: { kind: 'guest' } } }, 403],
    [{ rejection: 401 }, 401], [{ rejection: 403 }, 403],
    [{ peer: { id: 'unknown' } }, 403],
  ]) {
    const request = routeFor(t, admission);
    assert.equal((await request()).status, status);
    assert.equal((await request({ method: 'POST' })).status, status);
  }
});

test('legacy browser peer remains supported', async t => {
  assert.equal((await routeFor(t, { peer: { id: 'browser' } })()).status, 200);
});

test('Cordis loads the session route through the desktop HTTP transport', {
  skip: (!process.env.DSH_INSTALL_DIR || !existsSync(join(process.env.DSH_INSTALL_DIR, 'package.json')))
    && 'Run with the Harness runtime to load its bundled dependencies',
}, async t => {
  const { createRequire } = await import('node:module');
  const { randomBytes } = await import('node:crypto');
  const load = createRequire(join(process.env.DSH_INSTALL_DIR, 'package.json'));
  const { Context } = load('@deepseek-ai/cordis');
  const ctx = new Context();
  t.after(() => ctx.fiber.dispose());
  const secret = randomBytes(32).toString('base64url');
  await ctx.plugin(load('@deepseek-ai/dsh-host-webserver').default, { host: '127.0.0.1', port: 0 }).await();
  await ctx.plugin(load('@deepseek-ai/dsh-client-connection')).await();
  await ctx.plugin(load('@deepseek-ai/dsh-host-authentication-desktop'), { readSecret: () => secret }).await();
  await ctx.plugin(load('@deepseek-ai/dsh-subprocess-local').default).await();
  const workspace = { id: 'demo', path: import.meta.dirname, sessionIds: ['demo-session'] };
  ctx.provide('workspaceRegistry', { list: () => [workspace] });
  await ctx.plugin(await import('./index.js')).await();
  const url = 'http://127.0.0.1:' + ctx.webServer.port + '/api/dsh-project-runner';
  const headers = { cookie: 'dsh-desktop-session=' + secret, connection: 'close' };
  for (const suffix of ['', '?session=demo-session']) {
    const response = await fetch(url + suffix, { headers });
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).map(item => item.id), ['demo']);
  }
});
