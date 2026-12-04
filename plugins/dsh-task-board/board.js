import { randomUUID } from 'node:crypto';

export const ACTIVE = new Set(['starting', 'running', 'approval', 'question', 'waiting', 'stopping']);
const fail = (message, status = 409) => { throw Object.assign(new Error(message), { status }); };
export const text = (value, max, label) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max) fail(`${label}不能为空，最多 ${max} 个字符`, 400);
  return value.trim();
};
export const identity = value => text(value, 128, '标识');

// Match the admitted request rather than the latest turn, which may belong to manual input.
export function execution(events, requestId) {
  const user = events.find(event => event.type === 'user/message' && event.data.source?.rpcId === requestId);
  if (!user) return {};
  const start = events.findLast(event => event.type === 'turn/start' && event.seq <= user.seq);
  const end = start && events.find(event => event.type === 'turn/end' && event.data.turn === start.data.turn && event.seq > user.seq);
  return { turn: start?.data.turn, reason: end?.data.reason.kind };
}

export class TaskBoard {
  constructor({ table, runtime, workspaces, report = () => {} }) {
    Object.assign(this, { table, runtime, workspaces, report });
    this.locks = new Map();
    this.stopped = false;
  }
  serial(id, action) {
    const previous = this.locks.get(id) ?? Promise.resolve();
    const next = previous.catch(() => {}).then(action);
    this.locks.set(id, next);
    next.finally(() => { if (this.locks.get(id) === next) this.locks.delete(id); }).catch(() => {});
    return next;
  }
  groups() { return [...this.table.entries()].map(([, group]) => structuredClone(group)).sort((a, b) => a.createdAt - b.createdAt); }
  get(id) { const group = this.table.get(id); if (!group) fail('任务组不存在', 404); return structuredClone(group); }
  async save(group) {
    group.revision++;
    group.updatedAt = Date.now();
    await this.table.put(group.id, group);
    return group;
  }
  async initialize() {
    // Startup is passive: never resend an ambiguous admission or resume work on reload.
    for (const group of this.groups()) {
      let changed = group.enabled;
      group.enabled = false;
      for (const task of group.tasks) if (ACTIVE.has(task.status)) {
        task.status = 'interrupted';
        task.error = '运行已中断，请先打开会话核对结果，再重试。';
        changed = true;
      }
      if (changed) await this.save(group);
    }
  }
  snapshot() {
    return { groups: this.groups(), workspaces: this.workspaces().map(({ id, title }) => ({ id, title })) };
  }
  async command(input) {
    if (this.stopped) fail('插件正在关闭', 503);
    const id = identity(input.groupId);
    return this.serial(id, async () => {
      if (input.action === 'create') {
        if (this.table.get(id)) return this.get(id);
        const workspaceId = identity(input.workspaceId);
        if (!this.workspaces().some(workspace => workspace.id === workspaceId)) fail('请选择已有工作区', 400);
        if (this.groups().length >= 100) fail('任务组已达 100 个，请先清理已结束的分组', 400);
        return this.save({ id, name: text(input.name, 120, '分组名称'), context: typeof input.context === 'string' ? input.context.slice(0, 16000) : '',
          workspaceId, sessionId: null, enabled: false, revision: 0, tasks: [], createdAt: Date.now(), updatedAt: Date.now(), error: null });
      }
      const group = this.get(id);
      if (input.revision !== group.revision) fail('任务状态已更新，请重试本次操作');
      const current = group.tasks.find(task => ACTIVE.has(task.status));
      const task = group.tasks.find(task => task.id === input.taskId);
      switch (input.action) {
        case 'add': {
          if (group.tasks.length >= 500) fail('本组最多 500 个任务', 400);
          const taskId = identity(input.taskId);
          if (group.tasks.some(entry => entry.id === taskId)) return group;
          group.tasks.push({ id: taskId, title: text(input.title, 160, '任务名称'), prompt: text(input.prompt, 24000, '任务内容'), status: 'queued', requestId: null, turn: null, error: null });
          break;
        }
        case 'start': {
          if (current) fail('本组仍有任务运行中');
          if (group.tasks.some(entry => ['failed', 'interrupted', 'stopped'].includes(entry.status))) fail('请先核对失败或中断的任务，重试或跳过后再继续');
          if (!group.tasks.some(entry => entry.status === 'queued')) fail('没有待办任务');
          if (group.sessionId && !(await this.runtime.idle(group.sessionId))) fail('分组会话仍在执行或等待输入，请先处理会话');
          group.enabled = true; group.error = null;
          break;
        }
        case 'pause': group.enabled = false; break;
        case 'stop': {
          group.enabled = false;
          if (!current) break;
          current.status = 'stopping';
          await this.save(group);
          try { await this.runtime.stop(group.sessionId, current.requestId); }
          catch (error) { group.error = String(error.message ?? error); await this.save(group); throw error; }
          return group;
        }
        case 'retry': {
          if (current || !task || !['failed', 'interrupted', 'stopped'].includes(task.status)) fail('当前任务不能重试');
          if (group.sessionId && !(await this.runtime.idle(group.sessionId))) fail('会话仍在执行或等待输入，请先打开会话处理');
          task.status = 'queued'; task.requestId = null; task.turn = null; task.error = null; group.error = null;
          break;
        }
        case 'skip': {
          if (!task || ACTIVE.has(task.status) || task.status === 'completed') fail('当前任务不能跳过');
          if (group.sessionId && !(await this.runtime.idle(group.sessionId))) fail('会话仍在执行或等待输入');
          task.status = 'skipped'; task.error = null;
          break;
        }
        case 'remove': {
          if (current || group.enabled) fail('请先停止本组任务');
          await this.table.delete(id);
          return null;
        }
        default: fail('未知操作', 400);
      }
      return this.save(group);
    });
  }
  async tick() {
    if (this.stopped) return;
    await Promise.all(this.groups().map(group => this.serial(group.id, () => this.drive(group.id)).catch(this.report)));
  }
  async drive(id) {
    if (this.stopped || !this.table.get(id)) return;
    let group = this.get(id);
    let task = group.tasks.find(entry => ACTIVE.has(entry.status));
    if (task) {
      try {
        const observation = await this.runtime.inspect(group.sessionId, task.requestId);
        const before = JSON.stringify(group);
        group.error = null;
        task.turn = observation.turn ?? task.turn;
        if (task.status === 'stopping') {
          if (observation.idle) { task.status = 'stopped'; group.enabled = false; }
        } else if (observation.reason && observation.idle) {
          task.status = observation.reason === 'completed' ? 'completed' : observation.reason === 'aborted' ? 'stopped' : 'failed';
          task.error = task.status === 'failed' ? `会话结束：${observation.reason}` : null;
          if (task.status !== 'completed') group.enabled = false;
        } else if (observation.pendingInput.length) {
          task.status = observation.pendingInput.includes('approval') ? 'approval' : observation.pendingInput.includes('question') ? 'question' : 'waiting';
        } else if (observation.turn !== undefined) {
          task.status = 'running';
        } else if (observation.idle && !observation.queued) {
          task.status = 'interrupted'; task.error = '未找到任务执行回执，请打开会话核对。'; group.enabled = false;
        }
        if (JSON.stringify(group) !== before) await this.save(group);
      } catch (error) {
        // Observation failure does not prove execution failed and must never release the serial gate.
        if (group.error !== String(error.message ?? error)) { group.error = String(error.message ?? error); await this.save(group); }
        return;
      }
      if (ACTIVE.has(task.status)) return;
    }
    if (!group.enabled || this.stopped) return;
    task = group.tasks.find(entry => entry.status === 'queued');
    if (!task) { group.enabled = false; await this.save(group); return; }
    try {
      if (!group.sessionId) {
        const created = await this.runtime.create(group.workspaceId);
        group.sessionId = created.sessionId;
        await this.save(group);
      }
      if (this.stopped || !(await this.runtime.idle(group.sessionId))) return;
      task.requestId = randomUUID(); task.status = 'starting'; task.error = null;
      // Persist the receipt identity before admission; an uncertain send is never automatically repeated.
      await this.save(group);
      await this.runtime.prompt(group.sessionId, task.requestId,
        `任务组：${group.name}\n共同上下文：\n${group.context || '沿用本会话已有内容。'}\n\n当前任务：${task.title}\n${task.prompt}\n\n只执行当前任务；后续任务由任务看板依次发送。`);
    } catch (error) {
      group.enabled = false;
      task.status = task.requestId ? 'interrupted' : 'failed';
      task.error = String(error.message ?? error);
      await this.save(group);
    }
  }
  async close() { this.stopped = true; await Promise.allSettled([...this.locks.values()]); }
}
