window.__ModuleLoader__.load({
  id: '@local/dsh-prompt-snippets',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const namespace = 'local.prompt-snippets';
    const dictionaries = {
      zh: {
        section: '提示词片段', manage: '管理提示词片段', hint: '新建或编辑常用提示词',
        editorTitle: '管理提示词片段', library: '已保存的片段', newSnippet: '新建片段',
        titleLabel: '标题', bodyLabel: '正文', save: '保存', deleteSnippet: '删除片段', close: '关闭',
        missingTitle: '请输入标题。', missingBody: '请输入正文。',
        readError: '无法读取已保存的片段。请检查浏览器存储后重新打开。',
        writeError: '保存失败。草稿已保留，请检查浏览器存储后重试。',
        conflict: '此片段已在其他窗口中更改。请复制草稿并重新打开编辑器。',
        discard: '放弃未保存的更改？', confirmDelete: '删除此片段？',
        saved: '已保存片段。', deleted: '已删除片段。',
      },
      en: {
        section: 'Prompt snippets', manage: 'Manage prompt snippets', hint: 'Create or edit reusable prompts',
        editorTitle: 'Manage prompt snippets', library: 'Saved snippets', newSnippet: 'New snippet',
        titleLabel: 'Title', bodyLabel: 'Prompt text', save: 'Save', deleteSnippet: 'Delete snippet', close: 'Close',
        missingTitle: 'Enter a title.', missingBody: 'Enter prompt text.',
        readError: 'Could not read saved snippets. Check browser storage and reopen the editor.',
        writeError: 'Could not save changes. Your draft is here. Check browser storage and try again.',
        conflict: 'This snippet changed in another window. Copy your draft and reopen the editor.',
        discard: 'Discard unsaved changes?', confirmDelete: 'Delete this snippet?',
        saved: 'Snippet saved.', deleted: 'Snippet deleted.',
      },
    };

    const snippetStorageKey = 'dsh-prompt-snippets.v1';

    function loadSnippetRecords() {
      const raw = window.localStorage.getItem(snippetStorageKey);
      if (raw === null) return [];
      const rows = JSON.parse(raw);
      const ids = new Set();
      if (!Array.isArray(rows)) throw new Error('Invalid snippet collection');
      return rows.map(row => {
        if (!row || typeof row.id !== 'string' || !row.id.trim() || ids.has(row.id) ||
            typeof row.title !== 'string' || !row.title.trim() ||
            typeof row.body !== 'string' || !row.body.trim()) throw new Error('Invalid snippet');
        ids.add(row.id);
        return { id: row.id, title: row.title, body: row.body };
      });
    }

    function readSnippets() {
      try { return loadSnippetRecords(); } catch { return []; }
    }

    const blankSnippet = { id: '', title: '', body: '' };
    const snippetEditorCss = `
      .dps-editor { pointer-events: auto; box-sizing: border-box; width: min(32rem, calc(100% - 2rem)); max-height: calc(100% - 2rem); margin: auto; overflow: auto; padding: clamp(16px, 4vw, 24px); font: inherit; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l2); border-radius: 14px; }
      .dps-editor form, .dps-editor label { display: grid; gap: 6px; min-width: 0; }
      .dps-editor form { gap: 16px; }
      .dps-editor h2 { margin: 0; font-size: 1.15rem; font-weight: 600; }
      .dps-editor input, .dps-editor textarea, .dps-editor select, .dps-editor button { box-sizing: border-box; font: inherit; color: inherit; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l2); border-radius: 7px; padding: 6px 9px; }
      .dps-editor input, .dps-editor textarea, .dps-editor select { width: 100%; min-width: 0; }
      .dps-editor textarea { resize: vertical; min-height: 5rem; white-space: pre-wrap; }
      .dps-editor button:enabled { cursor: pointer; }
      .dps-editor button:enabled:hover { background: var(--dsw-alias-bg-layer-2); }
      .dps-editor button:disabled { opacity: .5; }
      .dps-editor :focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
      .dps-editor-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; }
      .dps-editor-actions .dps-editor-delete { margin-inline-end: auto; color: var(--dsw-alias-state-error-primary); }
      .dps-editor-actions button[type=submit] { border-color: var(--dsw-alias-brand-primary); font-weight: 600; }
    `;

    function SnippetEditor({ close, t }) {
      const [initial] = React.useState(() => {
        try { return { rows: loadSnippetRecords(), error: '' }; }
        catch { return { rows: [], error: 'readError' }; }
      });
      const [rows, setRows] = React.useState(initial.rows);
      const [draft, setDraft] = React.useState(blankSnippet);
      const [error, setError] = React.useState(initial.error);
      const [notice, setNotice] = React.useState('');
      const dialogRef = React.useRef(null);
      const titleRef = React.useRef(null);
      const bodyRef = React.useRef(null);
      const original = rows.find(row => row.id === draft.id) || blankSnippet;
      const dirty = draft.title !== original.title || draft.body !== original.body;

      React.useLayoutEffect(() => {
        const dialog = dialogRef.current;
        const trigger = document.activeElement;
        dialog.showModal();
        if (!initial.error) titleRef.current.focus();
        return () => {
          dialog.close();
          if (trigger && trigger.isConnected && typeof trigger.focus === 'function') trigger.focus();
        };
      }, [initial]);

      function mayDiscard() {
        return !dirty || window.confirm(t('discard'));
      }
      function choose(id) {
        if (!mayDiscard()) return;
        setDraft(rows.find(row => row.id === id) || blankSnippet);
        setError('');
        setNotice('');
        if (!id) titleRef.current.focus();
      }
      function change(field, value) {
        setDraft({ ...draft, [field]: value });
        setNotice('');
        setError('');
      }
      function closeEditor() {
        if (mayDiscard()) close();
      }
      function commit(remove) {
        if (initial.error) return;
        setNotice('');
        const title = draft.title.trim();
        if (!remove && (!title || !draft.body.trim())) {
          setError(title ? 'missingBody' : 'missingTitle');
          (title ? bodyRef : titleRef).current.focus();
          return;
        }
        if (remove && (!draft.id || !window.confirm(`${t('confirmDelete')}\n${original.title}\n${original.body.slice(0, 80)}`))) return;
        let latest;
        try { latest = loadSnippetRecords(); }
        catch { setError('readError'); return; }
        const current = latest.find(row => row.id === draft.id);
        if (draft.id && (!current || current.title !== original.title || current.body !== original.body)) {
          setError('conflict');
          return;
        }
        let next, selected;
        try {
          if (remove) {
            next = latest.filter(row => row.id !== draft.id);
            selected = next[Math.min(latest.indexOf(current), next.length - 1)] || blankSnippet;
          } else {
            selected = { id: draft.id || window.crypto.randomUUID(), title, body: draft.body };
            next = current ? latest.map(row => row.id === draft.id ? selected : row) : [...latest, selected];
          }
          window.localStorage.setItem(snippetStorageKey, JSON.stringify(next));
        } catch { setError('writeError'); return; }
        setRows(next);
        setDraft(selected);
        setError('');
        setNotice(remove ? 'deleted' : 'saved');
        if (remove) titleRef.current.focus();
      }
      function keyDown(event) {
        event.stopPropagation();
        if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          if (!event.repeat) commit(false);
        }
      }
      return h('dialog', {
        ref: dialogRef, className: 'dps-editor', 'aria-label': t('editorTitle'),
        onCancel: event => { event.preventDefault(); event.stopPropagation(); closeEditor(); },
        onKeyDown: keyDown, onKeyUp: event => event.stopPropagation(), onClick: event => event.stopPropagation(),
      }, h('style', null, snippetEditorCss), h('form', {
        onSubmit: event => { event.preventDefault(); event.stopPropagation(); commit(false); },
      },
        h('h2', null, t('editorTitle')),
        h('label', null, t('library'), h('select', {
          value: draft.id, disabled: !!initial.error, onChange: event => choose(event.target.value),
        }, h('option', { value: '' }, t('newSnippet')), rows.map(row => h('option', { key: row.id, value: row.id }, `${row.title} · ${row.body.replace(/\s+/g, ' ').trim().slice(0, 40)}`)))),
        draft.id && h('button', { type: 'button', onClick: () => choose('') }, t('newSnippet')),
        h('label', null, t('titleLabel'), h('input', {
          ref: titleRef, value: draft.title, disabled: !!initial.error, 'aria-invalid': error === 'missingTitle',
          onChange: event => change('title', event.target.value),
        })),
        h('label', null, t('bodyLabel'), h('textarea', {
          ref: bodyRef, value: draft.body, rows: 6, disabled: !!initial.error, 'aria-invalid': error === 'missingBody',
          onChange: event => change('body', event.target.value),
        })),
        error && h('div', { role: 'alert' }, t(error)),
        notice && h('div', { role: 'status' }, t(notice)),
        h('div', { className: 'dps-editor-actions' },
          draft.id && h('button', { className: 'dps-editor-delete', type: 'button', onClick: () => commit(true) }, t('deleteSnippet')),
          h('button', { type: 'button', onClick: closeEditor }, t('close')),
          h('button', { type: 'submit', disabled: !!initial.error }, t('save')),
        ),
      ));
    }

    return {
      inject: ['inputTriggers', 'slots', 'locale'],
      apply(ctx) {
        for (const [language, words] of Object.entries(dictionaries)) {
          ctx.effect(() => ctx.locale.register(namespace, language, words));
        }
        const t = ctx.locale.bind(namespace);
        let editorOpen = false;
        const listeners = new Set();
        function subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        }
        function setOpen(value) {
          editorOpen = value;
          for (const listener of listeners) listener();
        }
        function Overlay() {
          const open = React.useSyncExternalStore(subscribe, () => editorOpen);
          return open ? h(SnippetEditor, { close: () => setOpen(false), t }) : null;
        }
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay', id: 'local.prompt-snippets.editor', locale: namespace,
        }, Overlay));
        ctx.effect(() => ctx.inputTriggers.registerSource({
          trigger: '/', name: 'local.prompt-snippets', order: 1.5, showGroupTitle: false,
          async candidates(_session, { query }) {
            const needle = query.trim().toLocaleLowerCase();
            const section = t('section');
            const rows = readSnippets().map(({ title, body }) => ({
              name: title, description: body.replace(/\s+/g, ' ').trim().slice(0, 100),
              section, value: body,
            }));
            rows.unshift({ name: 'snippets', label: t('manage'), description: t('hint'), section });
            return rows.filter(({ name, label }) => [name, label].some(
              text => text?.toLocaleLowerCase().includes(needle),
            ));
          },
          onPick({ candidate }) {
            if (candidate.value !== undefined) return { text: candidate.value };
            setOpen(true);
            return { text: '' };
          },
        }));
      },
    };
  },
});
