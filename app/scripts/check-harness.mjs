// Read only the local installation. Never execute code from the archive.
import { readdirSync, openSync, readSync, closeSync, readFileSync, existsSync, realpathSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { homedir } from 'node:os';
import { createRequire } from 'node:module';
import { Script } from 'node:vm';

const root = resolve(import.meta.dirname, '..');
const profile = process.env.DSH_PROFILE_DIR || join(homedir(), '.dsh/profiles/desktop');
const archive = process.argv[2] || join(homedir(), 'AppData/Local/Programs/DeepSeek Harness/resources/app.asar');
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const semver = createRequire(process.env.npm_execpath || join(dirname(process.execPath), 'node_modules/npm/package.json'))('semver');
const fd = openSync(archive, 'r');
function bytes(start, size) {
  const buf = Buffer.alloc(size);
  if (readSync(fd, buf, 0, size, start) !== size) throw Error('Incomplete ASAR');
  return buf;
}
const head = bytes(0, 16);
const start = 8 + head.readUInt32LE(4);
const tree = JSON.parse(bytes(16, head.readUInt32LE(12)).toString());
const entry = key => key.split('/').reduce((node, part) => node?.files?.[part], tree);
function source(key) {
  const info = entry(key);
  if (info?.unpacked) return readFileSync(join(archive + '.unpacked', key), 'utf8');
  if (info?.offset == null) throw Error('Missing archive entry ' + key);
  return bytes(start + Number(info.offset), info.size).toString();
}
const modules = 'dsh/node_modules/';
const version = JSON.parse(source(modules + '@deepseek-ai/dsh/package.json')).version;
const pkg = json(join(profile, 'package.json'));
const bundles = new Set(pkg.dsh.profile.bundles);
const clients = [];
const hosts = [];
for (const name of Object.keys(entry(modules + '@deepseek-ai').files)) {
  const key = modules + '@deepseek-ai/' + name + '/lib/client.js';
  if (entry(key)) clients.push(source(key));
  const index = modules + '@deepseek-ai/' + name + '/lib/index.js';
  if (entry(index)) hosts.push(source(index));
}
closeSync(fd);
if (!clients.length) throw Error('Missing client bundles');
const host = hosts.join('\n');
const ui = clients.join('\n');
const hooks = {
  'dsh-project-icons': ['data-row-key', 'sidebar.session.row.leading', 'data-shell-bottom'],
  'dsh-queue-expanded': ['data-queue-dock', 'aria-controls', 'data-composer-card', 'pendingSubmissions'],
  'dsh-browser-tabs': ['data-sidebar-right-session', 'data-dockkit-strip-tabs', 'openContent', 'tabDomain'],
  'dsh-project-runner': ['data-sidebar-right-session', 'restore.previous', 'aria-busy'],
  'dsh-header-project': ['data-conversation-scroll', 'data-chat-turn', 'crumbCurrent'],
  'dsh-preview-element-context': ['sidebar.right.pane.tab', 'sidebarBrowserFrame', 'data-composer-input'],
  'dsh-running-prompt-status': ['data-composer-seat', 'data-chat-history', 'data-message-bubble'],
  'dsh-concise-replies': ['data-chat-flow-kind', 'data-composer-input'],
  'dsh-shared-rightbar': ['sidebarRight', 'selectPanel', 'entriesOfSlot'],
  'dsh-quota-bar': ['data-conversation-scroll'],
  'general-session-picker': ['listDirectory', 'pickDirectory'],
};
const errors = [];
let checked = 0;
console.log('Harness', version, 'client bundles', clients.length);
const local = Object.keys(pkg.dependencies).filter(name => name.startsWith('@local/'));
for (const folder of readdirSync(join(root, 'plugins'))) {
  const manifest = join(root, 'plugins', folder, 'package.json');
  if (existsSync(manifest) && !local.includes(json(manifest).name)) errors.push(folder + ' not linked in active desktop profile');
}
if (!local.length) throw Error('No local plugins in desktop profile');
for (const name of bundles) {
  if (name.startsWith('@local/') && !local.includes(name)) errors.push(name + ' missing profile dependency');
}
for (const name of local) {
  const short = name.slice(7);
  const fail = reason => errors.push(name + '  ' + reason);
  try {
    const dir = realpathSync(join(profile, 'node_modules', name));
    const repoDir = join(root, 'plugins', short);
    if (existsSync(repoDir) && realpathSync(repoDir) !== dir) fail('linked to another checkout: ' + dir);
    const m = json(join(dir, 'package.json'));
    if (m.name !== name || !bundles.has(name)) fail('inactive or mismatched package');
    const range = m.engines?.dsh;
    if (range !== undefined && !semver.satisfies(version, range, { includePrerelease: true })) fail('engines.dsh ' + range);
    if (range === undefined) for (const [dep, spec] of Object.entries(m.peerDependencies ?? {})) {
      if (/^@deepseek-ai\/dsh(?:-|$)/.test(dep) && !semver.satisfies(version, spec, { includePrerelease: true })) fail(dep + ' ' + spec);
    }
    for (const file of [m.exports['.'], m.dsh.bundle.patch]) {
      if (!existsSync(join(dir, file))) fail('missing ' + file);
    }
    const server = readdirSync(dir).filter(file => file.endsWith('.js') && !file.endsWith('.test.js') && file !== 'client.js')
      .map(file => readFileSync(join(dir, file), 'utf8')).join('\n');
    for (const [,event] of server.matchAll(/ctx\.on\(['"]([\w/-]+)['"]/g)) {
      if (!host.includes(event)) fail('inspect host event: ' + event);
    }
    for (const [,dep] of server.matchAll(/(?:require\(|importRuntimePackage\(|from\s+)['"](@deepseek-ai\/[\w-]+|zod)['"]/g)) {
      if (!entry(modules + dep + '/package.json')) fail('missing host module: ' + dep);
    }
    if (m.dsh.client) {
      const text = readFileSync(join(dir, m.exports['./client']), 'utf8');
      new Script(text, {filename: name});
      for (const dep of m.dsh.client.inject ?? []) {
        if (typeof dep === 'string' && !entry(modules + dep + '/package.json') && !local.includes(dep)) fail('missing client dependency ' + dep);
      }
      const required = new Set(hooks[short] ?? []);
      for (const [,slot] of text.matchAll(/(?:slots\.inject\(\s*|const\s+\w+\s*=\s*)['"]((?:conversation|sidebar|shell|settings)\.[\w.-]+|main)['"]/g)) required.add(slot);
      for (const [,service,api] of text.matchAll(/\bctx\.([a-zA-Z]+)\.([a-zA-Z]+)\(/g)) {
        required.add(service);
        required.add(api);
      }
      for (const token of required) if (!ui.includes(token)) fail('inspect changed API or markup: ' + token);
    }
    checked++;
  } catch (e) { fail(e.message); }
}
console.log(checked + '/' + local.length + ' local plugin manifests checked. Static checks only.');
if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
}
