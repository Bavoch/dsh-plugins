import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain';
import { z } from 'zod';
import { TaskBoard, execution } from './board.js';

export const name = '@local/dsh-task-board';
export const inject = ['connection', 'sessionController', 'sessionQuery', 'workspaceRegistry', 'storageDomain'];
const task = z.object({
  id: z.string(), title: z.string(), prompt: z.string(),
  status: z.enum(['queued', 'starting', 'running', 'approval', 'question', 'waiting', 'stopping', 'completed', 'failed', 'stopped', 'interrupted', 'skipped']),
  requestId: z.string().nullable(), turn: z.number().nullable(), error: z.string().nullable(),
});
const group = z.object({
  id: z.string(), name: z.string(), context: z.string(), workspaceId: z.string(), sessionId: z.string().nullable(),
  enabled: z.boolean(), revision: z.number().int().nonnegative(), tasks: z.array(task),
  createdAt: z.number(), updatedAt: z.number(), error: z.string().nullable(),
});
export const boardDomain = defineDomain({ name: 'dsh_task_board', version: 1, tables: { groups: domainTable(group) } });
const json = (value, status = 200) => Response.json(value, { status, headers: { 'cache-control': 'no-store' } });

export async function apply(ctx) {
  const domain = await ctx.storageDomain.open(boardDomain);
  const controller = ctx.sessionController;
  const lifetime = new AbortController();
  const state = sessionId => controller.state({ sessionId }, lifetime.signal);
  const idle = value => !value.running && value.pendingInput.length === 0 && (value.queue?.length ?? 0) === 0;
  const runtime = {
    create: workspaceId => controller.create({ workspaceId }),
    idle: async sessionId => idle(await state(sessionId)),
    prompt: (sessionId, requestId, prompt) => controller.prompt({ sessionId, requestId, mode: 'queue', content: [{ type: 'text', text: prompt }] }, lifetime.signal),
    inspect: async (sessionId, requestId) => {
      const [snapshot, value] = await Promise.all([ctx.sessionQuery.readSession(sessionId), state(sessionId)]);
      return { ...execution(snapshot.events, requestId), idle: idle(value), pendingInput: value.pendingInput,
        queued: value.queue?.some(item => item.rpcId === requestId) ?? false };
    },
    stop: async (sessionId, requestId) => {
      const value = await state(sessionId);
      for (const item of value.queue ?? []) if (item.rpcId === requestId) {
        try { await controller.updateQueue({ sessionId, itemId: item.id, action: { kind: 'remove' } }); }
        catch (error) { if (error.code !== 'session/queue-item-not-found') throw error; }
      }
      const snapshot = await ctx.sessionQuery.readSession(sessionId);
      const owned = execution(snapshot.events, requestId);
      const latest = snapshot.events.findLast(event => event.type === 'turn/start');
      if (owned.turn !== undefined && owned.reason === undefined && latest?.data.turn === owned.turn) {
        await controller.cancel({ sessionId });
      }
    },
  };
  const board = new TaskBoard({ table: domain.table('groups'), runtime, workspaces: () => ctx.workspaceRegistry.list(), report: error => ctx.logger.warn(error) });
  try { await board.initialize(); }
  catch (error) { await domain.close(); throw error; }
  let driving = false;
  const tick = async () => {
    if (driving || lifetime.signal.aborted) return;
    driving = true;
    try { await board.tick(); } catch (error) { ctx.logger.warn(error); }
    finally { driving = false; }
  };
  ctx.effect(() => {
    const timer = setInterval(tick, 1000);
    return async () => {
      clearInterval(timer);
      lifetime.abort();
      await board.close();
      await domain.close();
    };
  }, 'task-board: scheduler and storage');
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/dsh-task-board', methods: ['GET', 'POST'], requestBody: 'buffered',
    fetch: async request => {
      try {
        if (request.method === 'GET') return json(board.snapshot());
        if (request.method !== 'POST') return json({ error: '不支持的操作' }, 405);
        const raw = await request.text();
        if (raw.length > 64000) return json({ error: '内容过长' }, 413);
        let input;
        try { input = JSON.parse(raw); } catch { return json({ error: '无效请求' }, 400); }
        if (!input || typeof input !== 'object' || Array.isArray(input)) return json({ error: '无效请求' }, 400);
        await board.command(input);
        void tick();
        return json(board.snapshot());
      } catch (error) { return json({ error: error.message ?? String(error) }, error.status ?? 503); }
    },
  }), 'task-board: authenticated route');
}
