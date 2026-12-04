/**
 * Host half: serves a project's icon to the sidebar, mirroring how PandaGO's
 * `/api/projects/:name/icon` route serves its project icons.
 *
 * Discovery is one directory scan per project (`findProjectIcon`, ported from
 * PandaGO's `findIcon`) cached for a minute, because every sidebar row of a
 * project asks for the same answer. The response is the chosen file with its
 * content type, exactly as PandaGO streams it back.
 *
 * Security: the route rides Connection's `/api` Fetch channel, which admits
 * only authenticated browser or API peers and applies the Host/Origin checks
 * before this handler runs. On top of that the handler answers only GET/HEAD
 * and only ever serves a file the finder accepted inside a directory that a
 * registered Workspace actually owns, so it cannot be used to read arbitrary
 * paths.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { findProjectIcon } from './icon-finder.js';
import { icoToPng } from './ico.js';

/** Cordis plugin name, matching the package name in the profile patch. */
const name = '@local/dsh-project-icons';

const inject = ['connection', 'workspaceRegistry', 'sessionPersistence', 'sessionProjections'];

const stoppedSchema = {
  parse(value) {
    if (typeof value !== 'boolean') throw new TypeError('Expected a stopped-turn boolean');
    return value;
  },
};

const latestTurnStopped = {
  key: 'projectIconsLatestTurnStopped',
  stateVersion: 1,
  stateSchema: stoppedSchema,
  init: () => false,
  apply(stopped, event) {
    switch (event.type) {
      case 'turn/start':
        return false;
      case 'turn/end':
        return event.data.reason.kind === 'aborted' || event.data.reason.kind === 'interrupted';
      default:
        return stopped;
    }
  },
  wire: { viewSchema: stoppedSchema, view: stopped => stopped },
};

/** Exact Fetch route served on the `/api` channel. */
const ROUTE_PATH = '/api/project-icon';

/** Resolve a session's registered workspace when the client only has its ID. */
const SESSION_ROUTE_PATH = '/api/session-icon';

/** How long a discovered icon path is reused before the directory is scanned again. */
const CACHE_MS = 60_000;

/** Content types for every format the finder can return. */
const MIME = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

/**
 * Read an icon file into the exact bytes + content type to serve.
 *
 * Chromium's CSS/XHR handling of `.ico` is unreliable, so an ICO is converted
 * to PNG in-process and served as `image/png`; if the conversion fails, the raw
 * ICO bytes are served instead (many browsers still decode them).
 * @param projectPath - registered Workspace directory.
 * @param iconPath - project-relative path the finder accepted.
 * @returns `{ body, type }` for the response.
 */
async function readIcon(projectPath, iconPath) {
  const absolute = path.join(projectPath, iconPath);
  const body = await fs.readFile(absolute);
  const ext = path.extname(iconPath).toLowerCase();
  if (ext === '.ico') {
    try {
      const png = icoToPng(body);
      if (png !== null) return { body: png, type: 'image/png' };
    } catch {
      // Fall through and serve the raw ICO.
    }
  }
  return { body, type: MIME[ext] ?? 'application/octet-stream' };
}

/**
 * Resolve the requested project directory to a Workspace the Host knows.
 *
 * The query is matched by exact string against the registered paths rather
 * than resolved first: resolving would let `.../Chat/../../Coding/Other`
 * satisfy the check by aliasing onto a different registered project, which
 * would then serve that project's icon under this project's row.
 * @param registry - `ctx.workspaceRegistry`.
 * @param requested - absolute directory from the query string.
 * @returns the registered Workspace path, or undefined when unregistered.
 */
function ownedProjectPath(registry, requested) {
  if (typeof requested !== 'string' || requested === '' || !path.isAbsolute(requested)) return undefined;
  if (requested.includes('\0')) return undefined;
  // Trim exactly one trailing separator so a UI that appends `/` still matches.
  const candidate = requested.length > 1 && (requested.endsWith('/') || requested.endsWith(path.sep))
    ? requested.slice(0, -1)
    : requested;
  // Reject any `..` segment before matching. A directory genuinely named `..x`
  // is legal, so this looks at whole segments rather than substrings.
  if (candidate.split(/[\\/]/).includes('..')) return undefined;
  const registered = registry.list().map((workspace) => String(workspace.path));
  return registered.includes(candidate) ? candidate : undefined;
}

/**
 * Register the sidebar status projection and authenticated icon routes.
 */
async function apply(ctx) {
  await ctx.sessionProjections.register(latestTurnStopped);

  /** Discovery results by project path, so row bursts scan once per minute. */
  const discovered = new Map();

  /**
   * The icon file for one project, reusing a recent scan.
   * @param projectPath - registered Workspace directory.
   * @returns the project-relative icon path, or null when the project has none.
   */
  const locate = async (projectPath) => {
    const hit = discovered.get(projectPath);
    if (hit !== undefined && Date.now() - hit.at < CACHE_MS) return hit.iconPath;
    const iconPath = await findProjectIcon(projectPath);
    discovered.set(projectPath, { at: Date.now(), iconPath });
    // Keep the map from growing with every project the user has ever opened.
    if (discovered.size > 200) discovered.delete(discovered.keys().next().value);
    return iconPath;
  };

  /**
   * Answer one icon request.
   * @param request - an admitted Fetch request on the `/api` channel.
   * @returns the icon bytes, or a 404/405/500 response.
   */
  const handle = (resolvePath) => async (request) => {
    try {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
      }

      const projectPath = await resolvePath(new URL(request.url).searchParams, request.signal);
      if (projectPath === undefined) return new Response(null, { status: 404 });

      const iconPath = await locate(projectPath);
      if (iconPath === null) return new Response(null, { status: 404 });

      const { body, type } = await readIcon(projectPath, iconPath);
      return new Response(request.method === 'HEAD' ? null : body, {
        status: 200,
        headers: {
          'content-type': type,
          'content-length': String(body.byteLength),
          'cache-control': 'private, max-age=60',
          'x-content-type-options': 'nosniff',
        },
      });
    } catch (error) {
      ctx.logger?.warn?.(error instanceof Error ? error : new Error(String(error)));
      return new Response(null, { status: 500 });
    }
  };

  ctx.effect(() => ctx.connection.fetch.register({
    path: ROUTE_PATH,
    methods: ['GET', 'HEAD'],
    requestBody: 'buffered',
    fetch: handle(async (params) => ownedProjectPath(ctx.workspaceRegistry, params.get('path') ?? '')),
  }), 'project-icons: icon route');

  ctx.effect(() => ctx.connection.fetch.register({
    path: SESSION_ROUTE_PATH,
    methods: ['GET', 'HEAD'],
    requestBody: 'buffered',
    fetch: handle(async (params, signal) => {
      const sessionId = params.get('session');
      if (sessionId === null || !/^[A-Za-z0-9-]+$/u.test(sessionId)) return undefined;
      const session = await ctx.sessionPersistence.stat(sessionId, { signal });
      return ownedProjectPath(ctx.workspaceRegistry, session?.header.cwd);
    }),
  }), 'project-icons: session icon route');
}

export { apply, inject, name };
