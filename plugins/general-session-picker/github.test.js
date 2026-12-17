import test from 'node:test';
import assert from 'node:assert/strict';
import { githubRoute } from './github.js';

const guest = { login: null, repos: [], canConnect: true };
const signedIn = { login: 'demo', repos: [{ name: 'demo/project', private: true }], helper: 'manager' };

function fixture(options = {}) {
  const calls = [];
  const connection = { admit: () => ({ peer: { principal: { kind: options.kind ?? 'owner' } } }) };
  const route = githubRoute({ connection }, {
    catalog: async () => options.account ?? guest,
    connect: options.connect ?? (async () => signedIn),
    clone: async (...args) => { calls.push(args); return 'destination'; },
  });
  async function send(input) {
    const res = await route.fetch(new Request('http://localhost' + route.path, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-gsp-github': '1' },
      body: JSON.stringify({ parent: import.meta.dirname, ...input }),
    }));
    return res.json();
  }
  return { calls, send };
}

test('public URL works without signing in', async () => {
  const { send, calls } = fixture();
  assert.equal((await send({ action: 'list' })).login, null);
  assert.equal((await send({ action: 'clone', address: 'https://github.com/team/project.git' })).path, 'destination');
  assert.deepEqual(calls[0].slice(1, 3), ['team/project', null]);
});

test('expired sign-in can reconnect and select a private repository', async () => {
  const { send, calls } = fixture({ account: { ...guest, expired: true } });
  assert.ok((await send({ action: 'list' })).expired);
  const result = await send({ action: 'connect' });
  assert.deepEqual(Object.keys(result).sort(), ['login', 'repos']);
  assert.equal((await send({ action: 'clone', repo: 'demo/project', login: result.login })).path, 'destination');
  assert.equal(calls[0][2], 'manager');
});

test('cancelled authorization can be retried without starting a download', async () => {
  let count = 0;
  const { send, calls } = fixture({ connect: async () => {
    if (++count === 1) throw new Error('connectFailed');
    return signedIn;
  } });
  assert.equal((await send({ action: 'connect' })).error, 'connectFailed');
  assert.equal((await send({ action: 'connect' })).login, 'demo');
  assert.equal(calls.length, 0);
});

test('invalid repository and changed account do not create a folder', async () => {
  const { send, calls } = fixture({ account: signedIn });
  await send({ action: 'list' });
  assert.equal((await send({ action: 'clone', address: 'org/repo/tree/main' })).error, 'invalid');
  assert.equal((await send({ action: 'clone', repo: 'demo/project', login: 'another' })).error, 'changed');
  assert.equal(calls.length, 0);
});

test('guest workspace cannot open the account picker', async () => {
  assert.equal((await fixture({ kind: 'guest' }).send({ action: 'list' })).error, 'denied');
});
