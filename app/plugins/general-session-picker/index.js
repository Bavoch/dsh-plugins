/**
 * Host half: resolves DSH's own general-areas directory for the Client.
 *
 * The browser cannot address the operator's Documents folder, and the desktop
 * Host composes the *native* directory picker (its `list` primitive is not
 * served), so the Client cannot discover the path itself. This route mirrors
 * what the Workspace controller does on a fresh install — resolve Documents,
 * then `<Documents>/deepseek-harness/default-workspace` — and creates the
 * directory when it is missing. The Client registers that directory as the
 * general Workspace; nothing here invents a folder of its own.
 *
 * The route rides Connection's `/api` Fetch channel, which admits only
 * authenticated browser or API peers and applies the Host/Origin checks before
 * this handler runs. The separate GitHub route requires an authenticated owner.
 */
import { githubRoute } from './github.js';
import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { homedir, platform } from 'node:os';
import path from 'node:path';

/** Cordis plugin name, matching the package name in the profile patch. */
const name = '@local/general-session-picker';

/** The route rides the authenticated Connection Fetch channel. */
const inject = ['connection', 'connection.authentication'];

/** The `/api` Fetch route the Client reads the directory from. */
const ROUTE_PATH = '/api/general-workspace';

/** Directory below Documents, identical to DSH's own first-use Workspace. */
const DIRECTORY = ['deepseek-harness', 'default-workspace'];

/**
 * Run one native command and return its trimmed stdout.
 * @param command - executable on PATH.
 * @param args - command arguments.
 * @param timeout - kill the command after this many milliseconds.
 * @returns trimmed stdout.
 */
function run(command, args, timeout = 5_000) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { timeout, windowsHide: true }, (error, stdout) => {
      if (error) reject(error);
      else resolve(String(stdout).trim());
    });
  });
}

/**
 * Resolve the account's Documents directory the same way DSH does.
 * @returns the absolute directory, or undefined when the OS cannot report it.
 */
async function documentsDirectory() {
  if (platform() === 'darwin') {
    const stdout = await run('osascript', [
      '-e', 'POSIX path of (path to documents folder from user domain without folder creation)',
    ]);
    return stdout === '' ? undefined : stdout;
  }
  if (platform() === 'win32') {
    const stdout = await run('powershell.exe', [
      '-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
      '[Environment]::GetFolderPath([Environment+SpecialFolder]::MyDocuments)',
    ]);
    return stdout === '' ? undefined : stdout;
  }
  try {
    const stdout = await run('xdg-user-dir', ['DOCUMENTS']);
    // XDG reports the home directory when that user directory is disabled.
    return stdout === '' || stdout === homedir() ? undefined : stdout;
  } catch {
    return undefined;
  }
}

/**
 * Plugin entry: publish the general directory on the authenticated Fetch channel.
 * @param ctx - Host context carrying the Connection service.
 */
export function apply(ctx) {
  ctx.effect(() => ctx.connection.fetch.register(githubRoute(ctx)), 'general-session-picker: GitHub repositories');
  ctx.effect(() => ctx.connection.fetch.register({
    path: ROUTE_PATH,
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: async () => {
      try {
        const documents = await documentsDirectory();
        if (documents === undefined) return new Response(null, { status: 503 });
        const directory = path.join(documents, ...DIRECTORY);
        await fs.mkdir(directory, { recursive: true });
        return new Response(JSON.stringify({ path: directory }), {
          headers: {
            'content-type': 'application/json',
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff',
          },
        });
      } catch (error) {
        ctx.logger?.warn?.(error instanceof Error ? error : new Error(String(error)));
        return new Response(null, { status: 500 });
      }
    },
  }), 'general-session-picker: general workspace route');
}

export { inject, name };
