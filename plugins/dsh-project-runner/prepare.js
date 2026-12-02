import { stat, realpath } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const windows = process.platform === 'win32';
const preparationTimeout = 10 * 60_000;
const dependencyName = /^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i;
const managerVersion = /^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/i;

export async function isFile(file) {
  return (await stat(file).catch(() => null))?.isFile() ?? false;
}

export function outputTail(handle) {
  const { stdout, stderr } = handle.collected;
  return [stdout?.readFrom(0).text.trim(), stderr?.readFrom(0).text.trim()]
    .filter(Boolean).join('\n').slice(-2000);
}

async function locateNpm(subprocess, signal) {
  const shim = await subprocess.resolveExecutable(windows ? 'npm.cmd' : 'npm', undefined, signal);
  const actual = await realpath(shim);
  const candidate = path.join(path.dirname(shim), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  const cli = path.basename(actual) === 'npm-cli.js' ? actual : candidate;
  if (!await isFile(cli)) throw new Error('Could not locate npm-cli.js beside the installed npm executable.');
  return cli;
}

function packageFor(manager, version) {
  if (manager === 'yarn') {
    return version && Number(version.split('.')[0]) >= 2 ? `@yarnpkg/cli-dist@${version}` : `yarn@${version || '1.22.22'}`;
  }
  return `${manager}@${version || (manager === 'pnpm' ? '10' : 'latest')}`;
}

async function needsInstall(cwd, detected) {
  if (!detected.dependencies.length) return false;
  if (detected.manager === 'yarn' && (await isFile(path.join(cwd, '.pnp.cjs')) || await isFile(path.join(cwd, '.pnp.js')))) return false;
  const installed = await Promise.all(detected.dependencies.map(name => isFile(path.join(cwd, 'node_modules', name, 'package.json'))));
  return installed.includes(false);
}

export async function prepareProject(subprocess, record, detected, spawn) {
  const cwd = record.workspace.path;
  const signal = record.controller.signal;
  const withStep = (step) => { record.stage = step; };
  async function execute(argv, env, timeout = preparationTimeout) {
    signal.throwIfAborted();
    if (record.state !== 'starting') throw new Error('Preparation was stopped.');
    const handle = spawn(record, argv, env);
    let timer;
    try {
      const result = await Promise.race([
        handle.done,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Preparation timed out.')), timeout);
          timer.unref();
        }),
      ]);
      signal.throwIfAborted();
      if (result.exitCode !== 0) throw new Error(outputTail(handle) || `Exit: ${result.exitCode ?? result.signal}`);
      if (!await handle.waitForExit(AbortSignal.any([signal, AbortSignal.timeout(10_000)]))) throw new Error('Preparation process did not exit.');
      return handle.collected.stdout?.readFrom(0).text.trim() ?? '';
    } catch (error) {
      if (!signal.aborted) {
        handle.terminate();
        if (!await handle.waitForExit(AbortSignal.timeout(10_000)).catch(() => false)) throw new Error(`${error.message}\nCould not confirm the preparation process has stopped.`);
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  let node = await subprocess.resolveExecutable(windows ? 'node.exe' : 'node', undefined, signal);
  const npm = await locateNpm(subprocess, signal);
  const semver = createRequire(npm)('semver');
  // Pass the version constraint directly to npm, without putting it in a shell command.
  if (detected.nodeRange && detected.nodeRange !== '*') {
    const range = semver.validRange(detected.nodeRange);
    if (!range) throw new Error(`Invalid Node.js version requirement: ${detected.nodeRange}`);
    const version = await execute([node, '--version']);
    let compatible = semver.satisfies(version, range);
    const candidates = new Set((process.env.PATH ?? '').split(path.delimiter).map(dir => dir.replace(/^"|"$/g, '')).filter(path.isAbsolute));
    for (const dir of candidates) {
      if (compatible) break;
      const candidate = path.join(dir, windows ? 'node.exe' : 'node');
      if (candidate.toLowerCase() === node.toLowerCase() || !await isFile(candidate)) continue;
      const candidateVersion = await execute([candidate, '--version']).catch(error => {
        signal.throwIfAborted();
        return error.message;
      });
      if (!semver.satisfies(candidateVersion, range)) continue;
      node = candidate;
      compatible = true;
    }
    if (!compatible) {
      withStep('installingRuntime');
      const major = semver.parse(version)?.major;
      const sameMajor = major === undefined ? null : semver.validRange(`${major}.x`);
      const packageRange = sameMajor && semver.intersects(range, sameMajor)
        ? new semver.Range(range).set.map(set => `${set.map(item => item.value).join(' ')} ${sameMajor}`.trim()).join(' || ')
        : range;
      const result = await execute([node, npm, 'exec', '--yes', `--package=node@${packageRange}`, '--', 'node', '-p', 'process.execPath']);
      const runtime = result.split(/\r?\n/).at(-1);
      if (!runtime || !path.isAbsolute(runtime) || !await isFile(runtime)) throw new Error('Could not locate the downloaded Node.js executable.');
      node = runtime;
      const installed = await execute([node, '--version']);
      if (!semver.satisfies(installed, range)) throw new Error(`Downloaded Node.js ${installed} does not satisfy ${detected.nodeRange}.`);
    }
  }

  const env = { PATH: [path.dirname(node), process.env.PATH ?? ''].filter(Boolean).join(path.delimiter),
    ELECTRON_RUN_AS_NODE: undefined,
    ...(windows ? { NoDefaultCurrentDirectoryInExePath: '1' } : {}) };
  const version = detected.managerVersion;
  if (version && !managerVersion.test(version)) throw new Error(`Unsupported package manager version: ${version}`);
  let command;
  if (detected.manager === 'npm' && !version) {
    command = [node, npm];
  } else {
    withStep('preparingManager');
    const spec = detected.manager === 'npm' ? `npm@${version}` : packageFor(detected.manager, version);
    command = [node, npm, 'exec', '--yes', `--package=${spec}`, '--', detected.manager];
    const actualVersion = (await execute([...command, '--version'], env)).split(/\r?\n/).at(-1);
    if (version && actualVersion !== version) throw new Error(`Expected ${detected.manager} ${version}, found ${actualVersion}.`);
  }

  if (record.repairingDependencies || await needsInstall(cwd, detected)) {
    withStep('installingDependencies');
    const locked = detected.manager === 'npm' && (await isFile(path.join(cwd, 'package-lock.json')) || await isFile(path.join(cwd, 'npm-shrinkwrap.json')));
    await execute([...command, locked ? 'ci' : 'install', ...(detected.manager === 'npm' ? ['--include=dev', '--no-audit', '--no-fund'] : [])], env);
  }
  // Recent Electron packages ship a separate binary installer instead of a postinstall script.
  const electronDir = path.join(cwd, 'node_modules', 'electron');
  const electronInstaller = path.join(electronDir, 'install.js');
  if (detected.dependencies.includes('electron') && await isFile(electronInstaller)
    && !await isFile(path.join(electronDir, 'path.txt')) && !process.env.ELECTRON_OVERRIDE_DIST_PATH) {
    withStep('installingElectron');
    const configuredMirror = process.env.ELECTRON_MIRROR || process.env.npm_config_electron_mirror;
    if (configuredMirror) {
      await execute([node, electronInstaller], env);
    } else {
      try {
        await execute([node, electronInstaller], env, 45_000);
      } catch (error) {
        signal.throwIfAborted();
        if (error.message.includes('Could not confirm') || !/timed out|fetch failed|ENOTFOUND|ECONN|EAI_AGAIN|ETIMEDOUT/i.test(error.message)) throw error;
        await execute([node, electronInstaller], {
          ...env, ELECTRON_MIRROR: 'https://npmmirror.com/mirrors/electron/', ELECTRON_CUSTOM_DIR: '{{ version }}',
        });
      }
    }
  }
  signal.throwIfAborted();
  return { argv: [...command, 'run', detected.script], env };
}

export function directDependencies(manifest) {
  return [...new Set([...Object.keys(manifest.dependencies ?? {}), ...Object.keys(manifest.devDependencies ?? {})])]
    .filter(name => dependencyName.test(name) && name.split('/').every(part => part !== '..' && part !== '.'));
}
