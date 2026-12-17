import { execFile } from 'node:child_process';
import { mkdir, realpath, rmdir, stat } from 'node:fs/promises';
import path from 'node:path';

const json = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
const errors = new Set(['invalid', 'tools', 'network', 'expired', 'folder', 'exists', 'cloneFailed',
  'access', 'limit', 'connectFailed', 'manager', 'timeout', 'space', 'changed']);

// Only the explicit Connect action may launch a browser. Never forward native
// stderr or a credential to the renderer, even when the Git command fails.
function command(file, args, { input, interactive = false, timeout = 30000 } = {}) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1', GCM_INTERACTIVE: interactive ? 'always' : 'never' };
  for (const key of Object.keys(env)) {
    if (/^GIT_(CONFIG_(COUNT|(?:KEY|VALUE)_\d+)|DIR|WORK_TREE|INDEX_FILE|ASKPASS)$/i.test(key)) delete env[key];
  }
  return new Promise((resolve, reject) => {
    const child = execFile(file, args, { env, timeout, windowsHide: true, maxBuffer: 8_388_608 },
      (error, stdout, stderr) => {
        if (!error) return resolve(stdout.trim());
        let code = 'network';
        if (error.code === 'ENOENT') code = 'tools';
        else if (error.killed) code = 'timeout';
        else if (/repository not found|authentication failed|could not read username|403|401|permission to .* denied/i.test(stderr)) code = 'access';
        else if (/no space left|not enough space/i.test(stderr)) code = 'space';
        reject(new Error(code));
      });
    child.stdin?.on('error', () => {});
    child.stdin?.end(input);
  });
}

async function api(endpoint, token) {
  const response = await fetch('https://api.github.com/' + endpoint, {
    headers: { Authorization: 'Bearer ' + token, 'User-Agent': 'DSH-Workspace-Picker', Accept: 'application/vnd.github+json' },
    redirect: 'error', signal: AbortSignal.timeout(20000),
  });
  if (response.status === 401) throw new Error('expired');
  if (response.status === 429 || response.headers.get('x-ratelimit-remaining') === '0' && !response.ok) throw new Error('limit');
  if (response.status === 403) throw new Error('access');
  if (!response.ok) throw new Error('network');
  return response.json();
}

async function managerAccounts() {
  const output = await command('git', ['credential-manager', 'github', 'list', '--no-ui']).catch(() => null);
  return output === null ? null : output.split(/\r?\n/).filter(Boolean);
}

async function catalog(preferred) {
  await command('git', ['--version']);
  const users = await managerAccounts();
  const choices = [];
  if (users?.length || preferred) {
    choices.push(async () => {
      const username = preferred || (users.length > 1 ? users[0] : '');
      const input = 'protocol=https\nhost=github.com\n' + (username ? 'username=' + username + '\n' : '') + '\n';
      const reply = await command('git', ['credential-manager', 'get'], { input, timeout: 10000 });
      return { token: /^password=(.+)$/m.exec(reply)?.[1]?.trim(), helper: 'manager' };
    });
  }
  if (!preferred) choices.push(async () => ({
    token: await command('gh', ['auth', 'token', '--hostname', 'github.com']), helper: '!gh auth git-credential',
  }));
  let expired = false;
  for (const get of choices) {
    const credentials = await get().catch(() => null);
    if (!credentials?.token) continue;
    const { token, helper } = credentials;
    const user = await api('user', token).catch(error => {
      if (error.message !== 'expired') throw error;
      expired = true;
    });
    if (!user) continue;
    const repos = [];
    for (let page = 1; ; page++) {
      const batch = await api('user/repos?per_page=100&sort=pushed&direction=desc&page=' + page, token);
      for (const item of batch) repos.push({ name: item.full_name, private: item.private });
      if (batch.length < 100) break;
    }
    return { login: user.login, repos, helper, preferred: helper === 'manager' ? preferred || users[0] : undefined, canConnect: users !== null };
  }
  return { login: null, repos: [], expired: expired || Boolean(users?.length), canConnect: users !== null };
}

async function connect() {
  const before = await managerAccounts();
  if (!before) throw new Error('manager');
  try {
    await command('git', ['credential-manager', 'github', 'login', '--browser', '--force'], {
      interactive: true, timeout: 180000,
    });
  } catch (error) {
    throw new Error(error.message === 'timeout' ? 'timeout' : 'connectFailed');
  }
  const after = await managerAccounts();
  const result = await catalog(after?.find(name => !before.includes(name)) || after?.[0]);
  if (!result.login) throw new Error('connectFailed');
  return result;
}

export function repositoryName(value) {
  if (typeof value !== 'string' || value.length > 256) throw new Error('invalid');
  const match = /^(?:https:\/\/github\.com\/|git@github\.com:)?([a-z0-9-]+\/[a-z0-9_.-]+)\/?$/i.exec(value.trim());
  if (!match) throw new Error('invalid');
  return match[1].replace(/\.git$/i, '');
}

export function clonePath(parent, repo) {
  if (typeof parent !== 'string' || !path.isAbsolute(parent) || parent.includes('\0')
      || typeof repo !== 'string' || !/^[a-zA-Z0-9-]+\/[a-zA-Z0-9._-]+$/.test(repo)) throw new Error('invalid');
  const name = repo.split('/')[1];
  if (/^(?:\.git|con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name) || name.endsWith('.')) throw new Error('invalid');
  return path.join(parent, name);
}

async function clone(parent, repo, helper, preferred) {
  const folder = await realpath(parent).catch(() => null);
  if (!folder || !(await stat(folder)).isDirectory()) throw new Error('folder');
  const destination = clonePath(folder, repo);
  try {
    await mkdir(destination);
  } catch (error) {
    throw new Error(error.code === 'EEXIST' ? 'exists' : 'folder');
  }
  try {
    await command('git', ['-c', 'credential.helper=', ...(helper ? ['-c', 'credential.helper=' + helper] : []),
      ...(helper === 'manager' && preferred ? ['-c', 'credential.username=' + preferred] : []),
      'clone', '--quiet', '--', 'https://github.com/' + repo + '.git', destination], { timeout: 900000 });
    return destination;
  } catch (error) {
    await rmdir(destination).catch(() => {}); // Only an empty directory created by this request.
    throw errors.has(error.message) ? error : new Error('cloneFailed');
  }
}

export function githubRoute(ctx, services = { catalog, connect, clone }) {
  let current;
  let connecting;
  return {
    path: '/api/general-workspace/github', methods: ['POST'], requestBody: 'buffered',
    async fetch(request) {
      const { peer, rejection } = ctx.connection.admit({ headers: request.headers });
      if (!peer || !(peer.principal == null ? peer.id && peer.id === ctx.connection.browserPeer?.id : peer.principal.kind === 'owner')) {
        return json({ error: 'denied' }, rejection ?? 403);
      }
      if (request.headers.get('x-gsp-github') !== '1' || !request.headers.get('content-type')?.startsWith('application/json')) {
        return json({ error: 'invalid' }, 400);
      }
      const input = await request.json().catch(() => null);
      try {
        if (input?.action === 'list' || input?.action === 'connect') {
          if (input.action === 'connect' && !connecting) {
            connecting = services.connect().finally(() => { connecting = undefined; });
          }
          const result = await (connecting || services.catalog(current?.preferred));
          const { login, repos, expired, canConnect } = result;
          current = login ? { login, helper: result.helper, preferred: result.preferred, names: new Set(repos.map(r => r.name)) } : null;
          return json({ login, repos, expired, canConnect });
        }
        if (input?.action === 'clone') {
          const byAddress = typeof input.address === 'string';
          const repo = byAddress ? repositoryName(input.address) : input.repo;
          clonePath(input.parent, repo);
          if (input.login && input.login !== current?.login) throw new Error('changed');
          if (!byAddress && (!input.login || !current?.names.has(repo))) throw new Error('changed');
          const helper = input.login ? current.helper : null;
          return json({ path: await services.clone(input.parent, repo, helper, current?.preferred) });
        }
        return json({ error: 'invalid' }, 400);
      } catch (error) {
        return json({ error: errors.has(error.message) ? error.message : 'network' }, 400);
      }
    },
  };
}
