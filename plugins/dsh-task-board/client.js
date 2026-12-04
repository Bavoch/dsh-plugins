window.__ModuleLoader__.load({
  id: '@local/dsh-task-board',
  factory(require) {
    const React = require('react');
    const { Button, Input, IconChecklistOutlineRegular } = require('@deepseek-ai/dsh-client-ui-primitives');
    const h = React.createElement;
    const id = '@local/dsh-task-board';
    const css = `
      .dsh-tb { --tb-gap: 8px; --tb-row: 32px; color: var(--dsw-alias-label-primary); font-size: 13px; -webkit-app-region: no-drag; }
      .dsh-tb-lane h3, .dsh-tb-empty { color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .dsh-tb-actions { display: flex; align-items: center; gap: var(--tb-gap); flex-wrap: wrap; }
      .dsh-tb-lane { min-width: 0; padding: 8px; border-radius: var(--dsw-radius-md); background: var(--dsw-alias-card-fill); }
      .dsh-tb :is(button, input, textarea, select):focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: -2px; }
      .dsh-tb-state { color: var(--dsw-alias-label-secondary); font-size: 12px; white-space: nowrap; }      .dsh-tb-empty { margin: 8px 4px; line-height: 1.5; }
      .dsh-tb-error { color: var(--dsw-alias-label-primary); padding: 8px; overflow-wrap: anywhere; border-inline-start: 2px solid var(--dsw-alias-state-business-primary); }
      .dsh-tb-field { display: grid; gap: 6px; min-width: 0; }
      .dsh-tb-field :is(textarea, select) { box-sizing: border-box; width: 100%; min-height: 32px; padding: 8px 12px; border: 1px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-card-fill); color: var(--dsw-alias-label-primary); font: inherit; }
      .dsh-tb-field textarea { resize: vertical; }
      .dsh-projects { height: 100%; display: grid; grid-template-columns: 220px minmax(0, 1fr); }
      .dsh-projects-nav { overflow-y: auto; padding: 20px 12px; }
      .dsh-projects-nav h2 { margin: 0 8px 12px; }
      .dsh-projects-nav-list { display: grid; gap: 4px; }
      .dsh-projects-nav-list > button { width: 100%; justify-content: flex-start; }
      .dsh-projects-main { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
      .dsh-projects-head { display: flex; justify-content: space-between; align-items: center; padding: 18px 24px; }
      .dsh-projects-head h1 { margin: 0; }
      .dsh-projects-list { overflow-y: auto; flex: 1; padding: 20px 24px; }
      .dsh-projects-column { max-width: 760px; margin: auto; display: grid; gap: 12px; }
      .dsh-project-card { padding: 16px; min-width: 0; }
      .dsh-project-card header { display: flex; justify-content: space-between; gap: 12px; align-items: baseline; }
      .dsh-project-card h3 { margin: 0; overflow-wrap: anywhere; }
      .dsh-project-card p { white-space: pre-wrap; overflow-wrap: anywhere; margin: 10px 0; }
      .dsh-project-card details { margin-top: 8px; }
      .dsh-project-card footer { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 10px; }
      .dsh-projects-compose { padding: 16px 24px 20px; }
      .dsh-projects-related { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0; align-items: center; }
      @media (max-width: 700px) { .dsh-projects { grid-template-columns: 140px minmax(0, 1fr); } .dsh-projects-list, .dsh-projects-compose { padding-inline: 12px; } }
      @media (pointer: coarse) { .dsh-tb { --tb-row: 44px; } .dsh-tb button { min-height: 44px; } }
    `;
    function Field({ label, name, multiline, children, ...props }) {
      const id = React.useId();
      return h('div', { className: 'dsh-tb-field' }, h('label', { htmlFor: id }, label), children
        ? h('select', { id, name, ...props }, children)
        : multiline ? h('textarea', { id, name, rows: 4, ...props }) : h(Input, { id, name, ...props }));
    }
    async function projectRequest(input, signal) {
      const response = await fetch('/api/dsh-project-tasks', { credentials: 'same-origin', signal,
        ...(input ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) } : {}) });
      if (response.status === 404) throw new Error('任务服务未启动。请在当前任务结束后重启 DeepSeek Harness；若仍无法使用，请检查任务插件状态');
      let data;
      try { data = await response.json(); }
      catch { throw new Error('任务服务响应异常，请稍后重试'); }
      if (!response.ok) throw new Error(data.error ?? '请求失败');
      return data;
    }
    function ProjectTasks({ ctx }) {
      const [data, setData] = React.useState(null);
      const [workspace, setWorkspace] = React.useState('');
      const [prompt, setPrompt] = React.useState('');
      const [related, setRelated] = React.useState([]);
      const [continuation, setContinuation] = React.useState(null);
      const [suggestion, setSuggestion] = React.useState('');
      const [analyzing, setAnalyzing] = React.useState(false);
      const [busy, setBusy] = React.useState(false);
      const [error, setError] = React.useState('');
      const [follow, setFollow] = React.useState({});
      const epoch = React.useRef(0);
      const locked = React.useRef(false);
      const requestIds = React.useRef({});
      React.useEffect(() => {
        const controller = new AbortController(); let timer;
        async function refresh() {
          const current = epoch.current;
          try {
            const result = await projectRequest(null, controller.signal);
            if (!controller.signal.aborted && current === epoch.current && !locked.current) {
              setData(result); setWorkspace(value => result.workspaces.some(item => item.id === value) ? value : result.workspaces[0]?.id ?? '');
            }
          } catch (err) { if (!controller.signal.aborted) setError(err.message); }
          if (!controller.signal.aborted) timer = setTimeout(refresh, 2500);
        }
        void refresh(); return () => { controller.abort(); clearTimeout(timer); };
      }, []);
      const tasks = (data?.tasks ?? []).filter(task => task.workspaceId === workspace);
      React.useEffect(() => {
        setRelated([]); setContinuation(null); setSuggestion('');
        if (!workspace || !prompt.trim() || !tasks.length) { setAnalyzing(false); return; }
        setAnalyzing(true);
        setSuggestion('正在查找相关任务…');
        const controller = new AbortController();
        const timer = setTimeout(async () => {
          try {
            const result = await projectRequest({ action: 'suggest', workspaceId: workspace, prompt }, controller.signal);
            if (!controller.signal.aborted) { setRelated(result.related); setContinuation(result.continuation ?? null); setSuggestion(result.available ? '已自动判断任务关联，可调整' : '暂无法自动判断，可手动选择'); setAnalyzing(false); }
          } catch { if (!controller.signal.aborted) { setSuggestion('暂无法自动判断，可手动选择'); setAnalyzing(false); } }
        }, 800);
        return () => { clearTimeout(timer); controller.abort(); };
      }, [workspace, prompt]);
      async function send(input) {
        if (locked.current) return false;
        locked.current = true; epoch.current++; setBusy(true); setError('');
        try { const result = await projectRequest(input); setData(result); return true; }
        catch (err) { setError(err.message + '。若任务已经发送，请打开会话核对，避免重复执行。'); return false; }
        finally { locked.current = false; setBusy(false); }
      }
      const names = { starting: '准备中', running: '进行中', waiting: '等待处理', completed: '已完成', interrupted: '已中断', unknown: '状态暂不可用' };
      return h('section', { className: 'dsh-tb dsh-projects', 'data-window-drag-exclude': true },
        h('nav', { className: 'dsh-projects-nav', 'aria-label': '项目' }, h('h2', null, '项目'),
          h('div', { className: 'dsh-projects-nav-list' }, (data?.workspaces ?? []).map(item => h(Button, { key: item.id, type: 'button', variant: workspace === item.id ? undefined : 'ghost', 'aria-current': workspace === item.id ? 'page' : undefined, onClick: () => setWorkspace(item.id) }, item.title))),
          data && !data.workspaces.length && h('p', null, '请先添加工作区')),
        h('div', { className: 'dsh-projects-main' },
          h('header', { className: 'dsh-projects-head' }, h('h1', null, data?.workspaces.find(item => item.id === workspace)?.title ?? '任务')),
          h('div', { className: 'dsh-projects-list' }, h('div', { className: 'dsh-projects-column' },
            error && h('p', { className: 'dsh-tb-error', role: 'alert' }, error),
            !data && !error && h('p', null, '正在读取任务…'),
            data && workspace && !tasks.length && h('p', { className: 'dsh-tb-empty' }, '在下方提出任务，任务会在这里显示。'),
            tasks.map(task => {
              const replies = task.messages.filter(message => message.role === 'assistant');
              return h('article', { key: task.id, className: 'dsh-tb-lane dsh-project-card' },
                h('header', null, h('h3', null, task.title), h('span', { className: 'dsh-tb-state' }, names[task.status] ?? task.status)),
                replies.length > 0 && h('p', null, replies.at(-1).text),
                task.related.length > 0 && h('details', null, h('summary', null, `引用了 ${task.related.length} 个相关任务`),
                  h('ul', null, task.related.map(id => h('li', { key: id }, tasks.find(item => item.id === id)?.title ?? '历史任务')))),
                task.messages.length > 1 && h('details', null, h('summary', null, '查看对话'),
                  task.messages.map((message, index) => h('p', { key: index }, h('strong', null, message.role === 'user' ? '你：' : 'AI：'), message.text))),
                h('footer', null,
                  task.sessionId && h(Button, { size: 'sm', onClick: () => ctx.uiWorkspace.openSession(task.sessionId) }, task.status === 'waiting' ? '打开会话处理' : '打开会话'),
                  task.sessionId && task.status === 'completed' && h(Input, { value: follow[task.id] ?? '', placeholder: '继续这个任务', 'aria-label': `继续 ${task.title}`, onChange: event => { delete requestIds.current[task.id]; setFollow(value => ({ ...value, [task.id]: event.target.value })); } }),
                  task.sessionId && task.status === 'completed' && h(Button, { size: 'sm', disabled: busy || !(follow[task.id] ?? '').trim(), onClick: async () => {
                    const requestId = requestIds.current[task.id] ??= crypto.randomUUID();
                    if (await send({ action: 'follow', id: task.id, requestId, prompt: follow[task.id] })) { delete requestIds.current[task.id]; setFollow(value => ({ ...value, [task.id]: '' })); }
                  } }, '发送')));
            }))),
          h('form', { className: 'dsh-projects-compose', onSubmit: async event => { event.preventDefault();
            if (!workspace || !prompt.trim() || busy || analyzing) return;
            const requestId = requestIds.current.composer ??= crypto.randomUUID();
            const input = continuation ? { action: 'follow', id: continuation, requestId, prompt } : { action: 'start', id: requestId, workspaceId: workspace, prompt, related };
            if (await send(input)) { delete requestIds.current.composer; setPrompt(''); setRelated([]); setContinuation(null); }
          } }, h('div', { className: 'dsh-projects-column' },
            h(Field, { label: '任务内容', multiline: true, value: prompt, onChange: event => { delete requestIds.current.composer; setPrompt(event.target.value); }, maxLength: 24000, placeholder: '向这个项目提出任务…' }),
            continuation && h('p', null, '将继续：', tasks.find(task => task.id === continuation)?.title, ' ', h(Button, { size: 'sm', type: 'button', onClick: () => setContinuation(null) }, '改为新任务')),
            !continuation && tasks.length > 0 && prompt.trim() && h('div', { className: 'dsh-projects-related' }, h('span', null, suggestion || '选择相关任务（最多三个）'),
              tasks.slice(0, 20).map(task => h('label', { key: task.id }, h('input', { type: 'checkbox', checked: related.includes(task.id),
                disabled: busy || analyzing || (!related.includes(task.id) && related.length >= 3), onChange: event => setRelated(value => event.target.checked ? [...value, task.id] : value.filter(id => id !== task.id)) }), task.title))),
            h('div', { className: 'dsh-tb-actions' }, h(Button, { variant: 'primary', type: 'submit', disabled: busy || analyzing || !workspace || !prompt.trim() }, busy ? '发送中…' : '发送任务'))))));
    }
    return { inject: ['slots', 'uiWorkspace', 'locale'], apply(ctx) {
      ctx.effect(() => ctx.locale.register(id, { zh: { title: '任务' }, en: { title: 'Tasks' } }), 'task-board: navigation locale');
      const t = ctx.locale.bind(id);
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist', id, order: 6, locale: id, label: () => t('title'),
      }, ({ size }) => h(IconChecklistOutlineRegular, { size: size ?? 16 })));
      ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: id, inject: () => ({ ctx }) }, ProjectTasks));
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
