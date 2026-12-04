window.__ModuleLoader__.load({
  id: '@local/dsh-task-board',
  factory(require) {
    const React = require('react');
    const { Button, Input, Modal, IconChecklistOutlineRegular } = require('@deepseek-ai/dsh-client-ui-primitives');
    const h = React.createElement;
    const active = new Set(['starting', 'running', 'approval', 'question', 'waiting', 'stopping']);
    const status = { queued: '待办', starting: '准备中', running: '进行中', approval: '待审批', question: '待回复', waiting: '待处理', stopping: '正在停止', completed: '已完成', failed: '失败', stopped: '已停止', interrupted: '已中断', skipped: '已跳过' };
    const lanes = [
      ['待办', task => task.status === 'queued'],
      ['进行中', task => active.has(task.status)],
      ['待处理', task => ['failed', 'stopped', 'interrupted'].includes(task.status)],
      ['已结束', task => ['completed', 'skipped'].includes(task.status)],
    ];
    const id = '@local/dsh-task-board';
    const css = `
      .dsh-tb { --tb-gap: 8px; --tb-row: 32px; color: var(--dsw-alias-label-primary); font-size: 13px; -webkit-app-region: no-drag; }
      .dsh-tb-page { height: 100%; min-width: 0; overflow: auto; background: var(--dsw-alias-bg-base); }
      .dsh-tb-inner { max-width: 1280px; margin-inline: auto; padding: 24px; container: taskboard / inline-size; }
      .dsh-tb-head, .dsh-tb-group-head, .dsh-tb-actions { display: flex; align-items: center; gap: var(--tb-gap); flex-wrap: wrap; }
      .dsh-tb-head { justify-content: space-between; margin-bottom: 24px; }
      .dsh-tb-head h1 { margin: 0; font-size: 18px; line-height: 26px; }
      .dsh-tb-body { display: grid; gap: 24px; }
      .dsh-tb-group { min-width: 0; }
      .dsh-tb-group-head { justify-content: space-between; margin-bottom: 12px; }
      .dsh-tb-group-title { display: flex; align-items: baseline; gap: var(--tb-gap); min-width: 0; flex: 1 1 180px; }
      .dsh-tb-group-title h2 { margin: 0; min-width: 0; font-size: 14px; line-height: 20px; font-weight: 600; overflow-wrap: anywhere; }
      .dsh-tb-count, .dsh-tb-lane h3, .dsh-tb-empty { color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .dsh-tb-count { white-space: nowrap; }
      .dsh-tb-lanes { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
      .dsh-tb-lane { min-width: 0; padding: 8px; border-radius: var(--dsw-radius-md); background: var(--dsw-alias-card-fill); }
      .dsh-tb-lane h3 { display: flex; justify-content: space-between; margin: 4px 4px 12px; font-weight: 500; }
      .dsh-tb-lane ol { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--tb-gap); }
      .dsh-tb-card { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: var(--tb-gap); width: 100%; min-height: var(--tb-row); border: 1px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-sm); padding: 6px 8px; color: inherit; background: var(--dsw-alias-bg-layer-1); font: inherit; text-align: start; cursor: pointer; }
      .dsh-tb-card:hover { background: var(--dsw-alias-interactive-bg-hover); }
      .dsh-tb :is(button, input, textarea, select):focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: -2px; }
      .dsh-tb-card-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .dsh-tb-state { color: var(--dsw-alias-label-secondary); font-size: 12px; white-space: nowrap; }
      .dsh-tb-card[data-status='running'] .dsh-tb-state { color: var(--dsw-alias-state-business-primary); }
      .dsh-tb-group-actions { display: flex; flex-wrap: wrap; gap: 4px; }
      .dsh-tb-empty { margin: 8px 4px; line-height: 1.5; }
      .dsh-tb-error { color: var(--dsw-alias-label-primary); padding: 8px; overflow-wrap: anywhere; border-inline-start: 2px solid var(--dsw-alias-state-business-primary); }
      .dsh-tb-form { display: grid; gap: 16px; }
      .dsh-tb-field { display: grid; gap: 6px; min-width: 0; }
      .dsh-tb-field :is(textarea, select) { box-sizing: border-box; width: 100%; min-height: 32px; padding: 8px 12px; border: 1px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-card-fill); color: var(--dsw-alias-label-primary); font: inherit; }
      .dsh-tb-field textarea { resize: vertical; }
      .dsh-tb-detail { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 40vh; overflow: auto; }
      @container taskboard (width < 900px) { .dsh-tb-lanes { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      @container taskboard (width < 540px) { .dsh-tb-lanes { grid-template-columns: minmax(0, 1fr); } .dsh-tb-group-actions { width: 100%; } .dsh-tb-group-actions > * { flex: 1 1 max-content; } }
      @media (pointer: coarse) { .dsh-tb { --tb-row: 44px; } .dsh-tb button { min-height: 44px; } }
    `;
    const route = '/api/dsh-task-board';
    async function request(input, signal) {
      const response = await fetch(route, { credentials: 'same-origin', signal,
        ...(input ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) } : {}) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? `请求失败 (${response.status})`);
      return data;
    }
    function Field({ label, name, multiline, children, ...props }) {
      const id = React.useId();
      return h('div', { className: 'dsh-tb-field' }, h('label', { htmlFor: id }, label), children
        ? h('select', { id, name, ...props }, children)
        : multiline ? h('textarea', { id, name, rows: 4, ...props }) : h(Input, { id, name, ...props }));
    }
    function Editor({ mode, group, workspaces, busy, error, submit, close }) {
      const [name, setName] = React.useState('');
      const [body, setBody] = React.useState('');
      const [workspaceId, setWorkspaceId] = React.useState(workspaces[0]?.id ?? '');
      const formId = React.useId();
      const [requestId] = React.useState(() => crypto.randomUUID());
      const create = mode === 'create';
      const title = create ? '新建任务组' : `添加任务 · ${group.name}`;
      return h(Modal, { open: true, onClose: busy ? () => {} : close, title, closeLabel: '关闭',
        footer: h('div', { className: 'dsh-tb-actions' },
          h(Button, { onClick: close, disabled: busy }, '取消'),
          h(Button, { variant: 'primary', type: 'submit', form: formId, disabled: busy || (create && !workspaces.length), 'aria-busy': busy }, busy ? '保存中…' : create ? '创建分组' : '添加任务')),
      }, h('form', { id: formId, className: 'dsh-tb dsh-tb-form', 'aria-label': title,
        onSubmit: event => { event.preventDefault(); if (!busy) submit(create
          ? { action: 'create', groupId: requestId, name, context: body, workspaceId }
          : { action: 'add', groupId: group.id, revision: group.revision, taskId: requestId, title: name, prompt: body }); },
        onKeyDown: event => { if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault(); },
      },
      create && h(Field, { label: '工作区', name: 'workspace', value: workspaceId, onChange: event => setWorkspaceId(event.target.value), required: true },
        workspaces.map(workspace => h('option', { key: workspace.id, value: workspace.id }, workspace.title))),
      create && !workspaces.length && h('p', { role: 'status' }, '请先在 Harness 中添加工作区。'),
      h(Field, { label: create ? '分组名称' : '任务名称', name: 'name', value: name, onChange: event => setName(event.target.value), required: true, maxLength: create ? 120 : 160, 'data-modal-autofocus': true }),
      h(Field, { label: create ? '共享上下文（可选）' : '任务内容', name: 'body', multiline: true, value: body, onChange: event => setBody(event.target.value), required: !create, maxLength: create ? 16000 : 24000 }),
      error && h('p', { className: 'dsh-tb-error', role: 'alert' }, error)));
    }
    function Board({ ctx }) {
      const [snapshot, setSnapshot] = React.useState(null);
      const [error, setError] = React.useState(null);
      const [loadError, setLoadError] = React.useState(null);
      const [busy, setBusy] = React.useState(null);
      const [editor, setEditor] = React.useState(null);
      const [detail, setDetail] = React.useState(null);
      const epoch = React.useRef(0);
      const busyRef = React.useRef(false);
      const live = React.useRef(true);
      const refresh = React.useRef(null);
      const headingId = React.useId();
      React.useEffect(() => {
        live.current = true;
        const controller = new AbortController();
        let timer;
        const read = async () => {
          if (!busyRef.current) try {
            const generation = epoch.current;
            const data = await request(null, controller.signal);
            if (!controller.signal.aborted && !busyRef.current && generation === epoch.current) { setSnapshot(data); setLoadError(null); }
          } catch (reason) { if (!controller.signal.aborted) setLoadError(reason.message); }
          if (!controller.signal.aborted) timer = setTimeout(read, 1500);
        };
        refresh.current = async () => {
          const data = await request(null, controller.signal);
          if (!controller.signal.aborted) setSnapshot(data);
        };
        void read();
        return () => { live.current = false; controller.abort(); clearTimeout(timer); refresh.current = null; };
      }, []);
      async function act(input, closeEditor = false) {
        if (busyRef.current) return;
        busyRef.current = true; epoch.current++; setBusy(input.groupId); setError(null);
        try {
          const data = await request(input);
          if (live.current) { setSnapshot(data); if (closeEditor) setEditor(null); if (input.action === 'remove') setDetail(null); }
          return true;
        } catch (reason) {
          if (live.current) { setError(reason.message); try { await refresh.current?.(); } catch {} }
        } finally { busyRef.current = false; if (live.current) setBusy(null); }
      }
      const groups = snapshot?.groups ?? [];
      const editingGroup = groups.find(group => group.id === editor?.groupId);
      const selectedGroup = groups.find(group => group.id === detail?.groupId);
      const selectedTask = selectedGroup?.tasks.find(task => task.id === detail?.taskId);
      const command = (group, action, taskId) => act({ groupId: group.id, revision: group.revision, action, taskId });
      const actions = (group, task) => {
        const occupied = group.tasks.some(entry => active.has(entry.status));
        return h('div', { className: 'dsh-tb-actions' },
          group.sessionId && h(Button, { onClick: () => { ctx.uiWorkspace.openSession(group.sessionId); setDetail(null); } }, '打开会话'),
          !occupied && ['failed', 'interrupted', 'stopped'].includes(task.status) && h(Button, { disabled: busy !== null, onClick: () => command(group, 'retry', task.id) }, busy === group.id ? '处理中…' : '重试'),
          !occupied && ['queued', 'failed', 'interrupted', 'stopped'].includes(task.status) && h(Button, { disabled: busy !== null, onClick: () => command(group, 'skip', task.id) }, busy === group.id ? '处理中…' : '跳过'));
      };
      return h(React.Fragment, null,
        h('section', { className: 'dsh-tb dsh-tb-page', 'aria-labelledby': headingId, 'data-window-drag-exclude': true },
          h('div', { className: 'dsh-tb-inner' },
            h('header', { className: 'dsh-tb-head' },
              h('h1', { id: headingId }, '任务'),
              h(Button, { variant: 'primary', onClick: () => { setError(null); setEditor({ mode: 'create' }); } }, '新建任务组')),
            (error || loadError) && !editor && !detail && h('p', { className: 'dsh-tb-error', role: 'alert' }, error || loadError),
            h('div', { className: 'dsh-tb-body' },
              !snapshot && h('p', { className: 'dsh-tb-empty', role: 'status' }, loadError ? '任务暂时无法读取' : '读取任务中…'),
              snapshot && !groups.length && h('p', { className: 'dsh-tb-empty' }, '新建任务组，让同一模块的任务共享上下文。'),
              groups.map(group => {
                const current = group.tasks.find(task => active.has(task.status));
                const stopping = current?.status === 'stopping';
                return h('section', { key: group.id, className: 'dsh-tb-group', 'aria-label': group.name },
                  h('header', { className: 'dsh-tb-group-head' },
                    h('div', { className: 'dsh-tb-group-title' }, h('h2', null, group.name),
                      h('span', { className: 'dsh-tb-count' }, `${group.tasks.filter(task => task.status === 'completed').length}/${group.tasks.length}`)),
                    h('div', { className: 'dsh-tb-group-actions' },
                      h(Button, { size: 'sm', disabled: busy !== null, onClick: () => { setError(null); setEditor({ mode: 'add', groupId: group.id }); } }, '添加任务'),
                      h(Button, { size: 'sm', disabled: busy !== null || stopping || (!current && !group.tasks.some(task => task.status === 'queued')),
                        'aria-busy': stopping || busy === group.id, onClick: () => command(group, current ? 'stop' : 'start') }, stopping ? '正在停止…' : busy === group.id ? '处理中…' : current ? '停止' : '运行'),
                      group.enabled && current && h(Button, { size: 'sm', disabled: busy !== null, onClick: () => command(group, 'pause') }, '本项后暂停'),
                      h(Button, { size: 'sm', disabled: busy !== null, onClick: () => { setError(null); setDetail({ groupId: group.id }); } }, '分组详情'))),
                  group.error && h('p', { className: 'dsh-tb-error', role: 'status' }, group.error),
                  h('div', { className: 'dsh-tb-lanes' }, lanes.map(([label, matches]) => {
                    const tasks = group.tasks.filter(matches);
                    return h('section', { key: label, className: 'dsh-tb-lane', 'aria-label': `${group.name} · ${label}` },
                      h('h3', null, label, h('span', null, tasks.length)), h('ol', null, tasks.map(task => h('li', { key: task.id },
                        h('button', { type: 'button', className: 'dsh-tb-card', 'data-status': task.status,
                          onClick: () => { setError(null); setDetail({ groupId: group.id, taskId: task.id }); }, 'aria-label': `${task.title}，${status[task.status]}` },
                          h('span', { className: 'dsh-tb-card-name' }, task.title), h('span', { className: 'dsh-tb-state' }, status[task.status]))))));
                  })));
              })))),
        editor && (editor.mode === 'create' || editingGroup) && h(Editor, { key: `${editor.mode}/${editor.groupId ?? ''}`, mode: editor.mode, group: editingGroup, workspaces: snapshot?.workspaces ?? [], busy: busy !== null, error,
          submit: input => act(input, true), close: () => { setEditor(null); setError(null); } }),
        detail && selectedGroup && h(Modal, { open: true, title: selectedTask?.title ?? selectedGroup.name, closeLabel: '关闭', onClose: () => { setDetail(null); setError(null); },
          footer: h('div', { className: 'dsh-tb dsh-tb-actions' }, selectedTask ? actions(selectedGroup, selectedTask) : h(React.Fragment, null,
            selectedGroup.sessionId && h(Button, { onClick: () => { ctx.uiWorkspace.openSession(selectedGroup.sessionId); setDetail(null); } }, '打开会话'),
            h(Button, { disabled: busy !== null || selectedGroup.enabled || selectedGroup.tasks.some(task => active.has(task.status)), onClick: async () => { await command(selectedGroup, 'remove'); } }, busy ? '处理中…' : '移除分组'))),
        }, h('div', { className: 'dsh-tb dsh-tb-form' }, selectedTask && h('p', null, status[selectedTask.status]),
          h('div', { className: 'dsh-tb-detail' }, selectedTask?.prompt ?? (selectedGroup.context || '未设置共享上下文')),
          selectedTask?.error && h('p', { role: 'status', className: 'dsh-tb-error' }, selectedTask.error),
          error && h('p', { role: 'alert', className: 'dsh-tb-error' }, error))));
    }
    return { inject: ['slots', 'uiWorkspace', 'locale'], apply(ctx) {
      ctx.effect(() => ctx.locale.register(id, { zh: { title: '任务' }, en: { title: 'Tasks' } }), 'task-board: navigation locale');
      const t = ctx.locale.bind(id);
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist', id, order: 6, locale: id, label: () => t('title'),
      }, ({ size }) => h(IconChecklistOutlineRegular, { size: size ?? 16 })));
      ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: id, inject: () => ({ ctx }) }, Board));
      ctx.effect(() => {
        const style = document.createElement('style');
        style.dataset.plugin = id;
        style.textContent = css;
        document.head.append(style);
        return () => style.remove();
      }, 'task-board: page styles');
    } };
  },
});
