import { randomUUID } from 'node:crypto';
import { open, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { previewRefused, waitForPreview, waitForWindow } from './preview.js';
import { directDependencies, outputTail, prepareProject } from './prepare.js';

const managers = ['npm', 'pnpm', 'yarn', 'bun'];
const lockfiles = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock'];
const scriptNames = ['dev', 'start', 'serve'];
const maxManifestBytes = 1024 * 1024;
const activeStates = new Set(['starting', 'running', 'stopping']);

export class RunnerError extends Error {
  constructor(code, status) {
    super(code);
    this.status = status;
  }
}

export async function detectCommand(cwd) {
  try {
    if (!(await stat(cwd)).isDirectory()) return { issue: 'missingDirectory' };
  } catch (error) {
    return { issue: error.code === 'ENOENT' ? 'missingDirectory' : 'unreadableManifest' };
  }

  try {
    const file = await open(path.join(cwd, 'package.json'), 'r');
    let manifest;
    try {
      const info = await file.stat();
      if (!info.isFile() || info.size > maxManifestBytes) return { issue: 'unreadableManifest' };
      const buffer = Buffer.alloc(info.size + 1);
      const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
      if (bytesRead !== info.size) return { issue: 'unreadableManifest' };
      manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, bytesRead)));
    } finally {
      await file.close();
    }
    const script = scriptNames.find(name => typeof manifest?.scripts?.[name] === 'string' && manifest.scripts[name].trim());
    if (!script) return { issue: 'noCommand' };

    let manager = typeof manifest.packageManager === 'string' ? manifest.packageManager.split('@')[0] : undefined;
    if (manager && !managers.includes(manager)) return { issue: 'unsupportedManager' };
    if (!manager) {
      const present = await Promise.all([...lockfiles, 'bun.lockb', 'npm-shrinkwrap.json'].map(async name =>
        (await stat(path.join(cwd, name)).catch(() => null))?.isFile(),
      ));
      const index = present.slice(0, lockfiles.length).findIndex(Boolean);
      manager = present[5] ? 'npm' : managers[index] ?? (present[4] ? 'bun' : 'npm');
    }
    const managerVersion = typeof manifest.packageManager === 'string'
      ? manifest.packageManager.split('@')[1]?.split('+')[0] : undefined;
    const nodeRange = typeof manifest.engines?.node === 'string' ? manifest.engines.node.trim() : undefined;
    const dependencies = directDependencies(manifest);
    const explicitWindow = manifest.dsh?.readyWhen === 'window';
    const desktopScript = /\b(?:tauri\s+dev|electron(?:-vite|-forge)?)(?:\s|$)/i.test(manifest.scripts[script])
      || dependencies.includes('electron') && (dependencies.includes('vite-plugin-electron')
        || !/^vite(?:\s|$)/.test(manifest.scripts[script]));
    const watchWindow = !explicitWindow && process.platform === 'win32' && desktopScript;
    return { manager, managerVersion, nodeRange, script, waitForWindow: explicitWindow || watchWindow,
      watchWindow, dependencies, command: `${manager} run ${script}` };
  } catch (error) {
    return { issue: error.code === 'ENOENT' ? 'noCommand' : 'unreadableManifest' };
  }
}

export class ProjectRunner {
  records = new Map();
  closed = false;

  constructor(registry, subprocess) {
    this.registry = registry;
    this.subprocess = subprocess;
  }

  async list() {
    const workspaces = this.registry.list();
    const currentIds = new Set(workspaces.map(workspace => workspace.id));
    for (const [id, record] of this.records) {
      if (currentIds.has(id)) continue;
      if (activeStates.has(record.state)) workspaces.push(record.workspace);
      else this.records.delete(id);
    }
    return Promise.all(workspaces.map(async workspace => this.describe(workspace, await detectCommand(workspace.path))));
  }

  workspaceForSession(sessionId) {
    return this.registry.list().find(workspace => workspace.sessionIds.includes(sessionId));
  }

  async listForSession(sessionId) {
    const workspace = this.workspaceForSession(sessionId);
    if (!workspace) return [];
    return [this.describe(workspace, await detectCommand(workspace.path))];
  }

  status(id) {
    const record = this.records.get(id);
    const workspace = this.registry.get(id);
    if (workspace) return this.describe(workspace, { command: record?.command });
    return record && activeStates.has(record.state) ? this.describe(record.workspace, {}) : null;
  }

  describe(workspace, detected) {
    const { id, title, path: cwd } = workspace;
    const record = this.records.get(id);
    const state = record?.state ?? 'idle';
    return {
      id, title, cwd, state,
      command: activeStates.has(state) ? record.command : detected.command,
      issue: record?.issue ?? detected.issue,
      detail: record?.detail,
      runId: record?.runId,
      stage: state === 'starting' ? record.stage : undefined,
      elapsed: state === 'starting' && record.startedAt ? Math.floor((Date.now() - record.startedAt) / 1000) : undefined,
      desktop: record?.desktop,
      previewUrl: state === 'running' ? record.previewUrl : undefined,
      previewUnavailable: state === 'running' && record.previewUnavailable,
    };
  }

  async recoverPreview(id, runId, command) {
    const record = this.records.get(id);
    const current = () => this.records.get(id) === record && record?.state === 'running'
      && record.runId === runId && record.command === command && !record.desktop && record.previewUrl;
    if (!current() || !await previewRefused(record.previewUrl)) return;
    await new Promise(resolve => setTimeout(resolve, 500));
    if (!current() || !await previewRefused(record.previewUrl) || !current()) return;
    await this.stop(id);
    if (this.records.get(id) !== record) return;
    if (record.state !== 'stopped') throw new RunnerError('stopFailed', 409);
    await this.start(id, command);
  }

  async start(id, expectedCommand) {
    const workspace = this.registry.get(id);
    if (!workspace) throw new RunnerError('projectRemoved', 404);
    const detected = await detectCommand(workspace.path);
    if (this.closed) throw new RunnerError('unavailable', 503);
    if (activeStates.has(this.records.get(id)?.state)) throw new RunnerError('alreadyRunning', 409);
    if (!detected.command || detected.command !== expectedCommand) throw new RunnerError('commandChanged', 409);

    const controller = new AbortController();
    const record = { workspace, controller, command: detected.command, state: 'starting', stage: 'checkingEnvironment', runId: randomUUID() };
    this.records.set(id, record);
    record.startedAt = Date.now();
    record.desktop = detected.waitForWindow;
    void this.launch(record, detected);
  }

  spawn(record, argv, env) {
    const collect = { maxBytes: 8192 };
    // Harness strips GIT_CONFIG_KEY_n from the parent environment. Drop the
    // rest of that process-local Git configuration as a unit before spawning.
    const gitEnv = {};
    for (const key of Object.keys(process.env)) {
      if (/^GIT_CONFIG_(COUNT|(?:KEY|VALUE)_\d+)$/i.test(key)) gitEnv[key] = undefined;
    }
    record.handle = this.subprocess.spawn({
      argv, cwd: record.workspace.path, env: { ...gitEnv, ...env },
      stdio: { stdin: 'ignore', stdout: collect, stderr: collect },
      graceMs: 1500, signal: record.controller.signal,
    });
    return record.handle;
  }

  async launch(record, detected) {
    const { controller, workspace } = record;
    try {
      const { argv, env } = await prepareProject(this.subprocess, record, detected, this.spawn.bind(this));
      if (controller.signal.aborted || record.state !== 'starting') return;
      if (this.registry.get(workspace.id)?.path !== workspace.path) throw new RunnerError('projectRemoved', 404);
      record.stage = 'starting';
      if (detected.waitForWindow) env.DSH_WINDOW_RUN_ID = record.runId;
      if (detected.watchWindow) argv.splice(1, 0, '--require', fileURLToPath(new URL('./watch-window.cjs', import.meta.url)));
      const handle = this.spawn(record, argv, env);
      void this.monitor(record, detected);
      if (detected.waitForWindow) {
        record.stage = 'waitingForWindow';
        const ready = await waitForWindow(handle, controller.signal, record.runId, stage => {
          if (record.handle === handle) record.stage = stage;
        });
        if (!ready || controller.signal.aborted || record.handle !== handle || record.state !== 'starting') return;
        record.previewUrl = ready.url;
        record.state = 'running';
        return;
      }
      record.stage = 'waitingForServer';
      const url = await waitForPreview(handle, controller.signal, () => {
        if (record.handle === handle) record.stage = 'serverDelayed';
      });
      if (!url || controller.signal.aborted || record.handle !== handle || record.state !== 'starting') return;
      record.previewUrl = url;
      record.state = 'running';
    } catch (error) {
      if (controller.signal.aborted || record.state !== 'starting') return;
      const issue = record.stage === 'starting' ? 'startFailed' : 'preparationFailed';
      Object.assign(record, { state: 'failed', issue, detail: String(error.message).slice(-2000) });
    }
  }

  async monitor(record, detected) {
    let outcome;
    let failure;
    try {
      outcome = await record.handle.done;
    } catch (error) {
      failure = error;
    }
    try {
      if (!await record.handle.waitForExit(record.controller.signal)) throw new Error('Process exit could not be verified');
    } catch (error) {
      if (record.state === 'running' || record.state === 'starting') Object.assign(record, { issue: 'exitUnknown', detail: error.message });
      return;
    }
    if (record.state !== 'running' && record.state !== 'starting') return;
    if (record.state === 'running' && !failure && outcome.exitCode === 0) {
      record.controller.abort();
      Object.assign(record, { state: 'exited', issue: undefined, detail: undefined });
      return;
    }
    const tail = outputTail(record.handle);
    const missingPackage = /Cannot find (?:package|module) ['"]((?:@[^/'"]+\/)?[^/'"\\]+)(?:\/[^'"]*)?['"]/g;
    const repairable = [...tail.matchAll(missingPackage)].some(([, name]) => detected.dependencies.includes(name))
      || (detected.dependencies.includes('electron') && tail.includes('Electron failed to install correctly'));
    if (!failure && !record.repairingDependencies && repairable) {
      Object.assign(record, {
        state: 'starting', stage: 'checkingEnvironment', repairingDependencies: true,
        previewUrl: undefined, previewUnavailable: false, handle: undefined,
      });
      void this.launch(record, detected);
      return;
    }
    record.controller.abort();
    const detail = [failure?.message ?? `Exit: ${outcome?.exitCode ?? outcome?.signal ?? '?'}`, tail]
      .filter(Boolean).join('\n').slice(-1600);
    Object.assign(record, { state: 'failed', issue: 'processFailed', detail });
  }

  async stop(id) {
    const record = this.records.get(id);
    if (!record || !activeStates.has(record.state) || record.state === 'stopping') return;
    const previousState = record.state;
    record.state = 'stopping';
    try {
      if (record.handle) {
        record.handle.terminate();
        if (!await record.handle.waitForExit(AbortSignal.timeout(10_000))) throw new Error('Process exit could not be verified');
      }
      record.controller.abort();
      Object.assign(record, { state: 'stopped', issue: undefined, detail: undefined });
    } catch (error) {
      Object.assign(record, { state: previousState, issue: 'stopFailed', detail: error.message });
    }
  }

  async dispose() {
    this.closed = true;
    await Promise.all([...this.records.values()].map(async record => {
      if (!activeStates.has(record.state)) return;
      record.controller.abort();
      if (!record.handle) return;
      await record.handle.waitForExit(AbortSignal.timeout(10_000)).catch(() => false);
    }));
  }
}
