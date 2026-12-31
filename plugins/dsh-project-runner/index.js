import { ProjectRunner, RunnerError } from './runner.js';

export const name = '@local/dsh-project-runner';
// Cordis checks nested service access in connection.admit() against this scope.
export const inject = ['connection', 'connection.authentication', 'workspaceRegistry', 'subprocess'];
const route = '/api/dsh-project-runner';

function json(value, status = 200) {
  return Response.json(value, { status, headers: { 'cache-control': 'no-store' } });
}

export function apply(ctx) {
  const runner = new ProjectRunner(ctx.workspaceRegistry, ctx.subprocess);
  ctx.effect(() => () => runner.dispose(), 'project-runner: process ownership');
  ctx.effect(() => ctx.connection.fetch.register({
    path: route,
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    async fetch(request) {
      // Desktop 0.3 authenticates a separate owner Peer. Only legacy peers
      // without a principal need the old browser identity check.
      const { peer, rejection } = ctx.connection.admit({ headers: request.headers });
      if (!peer) return json({ error: 'accessDenied' }, rejection ?? 403);
      const owner = peer.principal == null
        ? Boolean(peer.id) && peer.id === ctx.connection.browserPeer?.id
        : peer.principal.kind === 'owner';
      if (!owner) return json({ error: 'accessDenied' }, 403);
      try {
        if (request.method === 'GET') {
          const session = new URL(request.url).searchParams.get('session');
          if (session === null) return json(await runner.list());
          if (!session || session.length > 256) return json({ error: 'invalidRequest' }, 400);
          return json(await runner.listForSession(session));
        }
        if (request.headers.get('x-dsh-project-runner') !== '1'
          || !/^application\/json(?:;|$)/i.test(request.headers.get('content-type') ?? '')) {
          return json({ error: 'invalidRequest' }, 400);
        }
        const input = await request.json().catch(() => null);
        if (typeof input?.id !== 'string' || !input.id || input.id.length > 256) {
          return json({ error: 'invalidRequest' }, 400);
        }
        if (input.sessionId !== undefined) {
          if (typeof input.sessionId !== 'string' || !input.sessionId || input.sessionId.length > 256) {
            return json({ error: 'invalidRequest' }, 400);
          }
          if (runner.workspaceForSession(input.sessionId)?.id !== input.id) {
            return json({ error: 'projectRemoved' }, 404);
          }
        }
        if (input.action === 'run' && typeof input.command === 'string' && input.command.length <= 40) {
          await runner.start(input.id, input.command);
        } else if (input.action === 'recoverPreview' && input.sessionId && typeof input.runId === 'string'
          && typeof input.command === 'string') {
          await runner.recoverPreview(input.id, input.runId, input.command);
        } else if (input.action === 'stop') {
          await runner.stop(input.id);
        } else {
          return json({ error: 'invalidRequest' }, 400);
        }
        const project = runner.status(input.id);
        return json(project ? [project] : []);
      } catch (error) {
        if (error instanceof RunnerError) return json({ error: error.message }, error.status);
        ctx.logger.warn(error);
        return json({ error: 'unexpected' }, 500);
      }
    },
  }), 'project-runner: browser route');
}
