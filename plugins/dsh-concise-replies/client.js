window.__ModuleLoader__.load({
  id: '@local/dsh-concise-replies',
  factory(require) {
    const React = require('react');
    const { createElement: h, useSyncExternalStore } = React;
    const { Button, IconClockOutlineRegular, TextShimmer } = require('@deepseek-ai/dsh-client-ui-primitives');
    const { createPortal } = require('react-dom');
    const NS = 'concise-reply-outcomes';
    const TODO_WRITE = 'concise-replies-todo-write';
    const STEP_TODO = 'concise-replies-step-todo';
    const SVG_NS = 'http://www.w3.org/2000/svg';
    function TodoStatusMarker({ status, label }) {
      const completed = status === 'completed';
      const running = status === 'in_progress';
      return h('svg', {
        viewBox: '0 0 16 16', xmlns: SVG_NS, focusable: 'false',
        role: 'img', 'aria-label': label, 'data-dsh-todo-marker': '',
      },
      h('circle', {
        cx: 8, cy: 8, r: completed ? 8 : 7.1,
        fill: completed ? 'var(--dsh-todo-done)' : 'none',
        stroke: running ? 'var(--dsh-todo-active-track)' : 'var(--dsh-todo-pending)',
        strokeWidth: completed ? 0 : 1.35,
      }),
      running && h('circle', {
        cx: 8, cy: 8, r: 7.1, pathLength: 100, fill: 'none',
        stroke: 'var(--dsh-todo-active)', strokeWidth: 1.7, strokeLinecap: 'round',
        strokeDasharray: '45 55', transform: 'rotate(-142 8 8)',
      }),
      completed && h('path', {
        d: 'M4.7 8.4 L6.8 10.5 L11.4 5.5', fill: 'none', stroke: '#fff',
        strokeWidth: 1.45, strokeLinecap: 'round', strokeLinejoin: 'round',
      }));
    }
    /**
     * The marker that opens the waiting card: the same speech bubble the
     * answered-question card uses, so "your turn to answer" reads as the same
     * family of surfaces. Decorative — the stage label carries the meaning.
     */
    function WaitingIcon() {
      return h('svg', {
        'data-dsh-waiting-icon': '', width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none',
        xmlns: SVG_NS, 'aria-hidden': 'true', focusable: 'false',
        stroke: 'currentColor', 'stroke-width': 1.3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
      },
      h('rect', { x: 2.2, y: 3.2, width: 11.6, height: 8.2, rx: 2 }),
      h('path', { d: 'M5.6 11.4 4 13.4v-2' }),
      h('circle', { cx: 5.6, cy: 7.3, r: .7, fill: 'currentColor', stroke: 'none' }),
      h('circle', { cx: 8, cy: 7.3, r: .7, fill: 'currentColor', stroke: 'none' }),
      h('circle', { cx: 10.4, cy: 7.3, r: .7, fill: 'currentColor', stroke: 'none' }));
    }

    const dismissedNextTasks = new Set();
    const TOOL_STAGE = {
      read: 'read', read_image: 'read', grep: 'search', glob: 'search',
      write: 'edit', edit: 'edit', apply_patch: 'edit',
      bash: 'command', pwsh: 'command', exec_command: 'command', write_stdin: 'command', run_code: 'command',
      job_output: 'waitCommand', job_kill: 'stopCommand',
      web_search: 'research', web_fetch: 'research', subagent: 'delegate',
      wait_agent: 'waitAgent', list_agents: 'delegateStatus',
      send_message: 'delegateMessage', interrupt_agent: 'delegateStop',
      todo_write: 'plan', create_goal: 'plan', update_goal: 'plan', get_goal: 'plan',
      ask_user_question: 'questionTool', request_user_input: 'questionTool',
    };
    const PENDING_STAGE = { approval: 'approval', question: 'question', 'plan-review': 'review' };
    const PROCESS_ROWS = ':is([data-step-process], [data-chat-flow-kind="tool-call"], [data-chat-flow-kind="context"],'
      + ' [data-chat-flow-kind="model-retry"], [data-chat-flow-kind="compaction"], [data-chat-flow-kind="system-prompt"])';

    const reasons = {
      aborted: 'stopped', interrupted: 'interrupted', error: 'failed',
      blocked: 'blocked',
    };

    const STYLE = `
@keyframes dsh-final-reply-enter {
  from { opacity: 0.1; transform: translateY(3px); }
  to { opacity: 1; transform: translateY(0); }
}
@keyframes dsh-followup-wait { 50% { opacity: .55; } }

[data-dsh-followup-reply]:empty { display: none; }
[data-dsh-followup-reply]:not(:empty) { margin-block-start: 6px; }
[data-chat-flow-kind="steering"] + :is([data-chat-group-part="response"], [data-chat-flow-kind="assistant-step"]) {
  --dsh-chat-flow-gap: 6px !important;
}

[data-dsh-followup-reply],
[data-dsh-execution-seat] {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--dsw-spacing-sm, 8px);
  color: var(--dsw-alias-label-secondary);
  font-size: var(--dsh-content-font-size-secondary, 13px);
  line-height: 1.7;
  overflow-wrap: anywhere;
}
[data-dsh-execution-seat][data-quiet] { display: none; }
[data-dsh-execution-stage] {
  display: flex;
  align-items: center;
  min-block-size: 28px;
  padding-block: 3px;
  box-sizing: border-box;
  color: var(--dsw-alias-label-secondary);
}
[data-dsh-action-transition] { position: relative; display: block; }
[data-dsh-action-previous] {
  position: absolute; inset: 0; overflow: hidden; pointer-events: none;
  color: var(--dsw-alias-label-secondary); opacity: 0;
}
/* Waiting for the user is not work in progress: the label stays still and takes the warning tone. */
[data-dsh-execution-stage][data-dsh-stage-waiting] { color: var(--dsw-alias-state-warn-primary); }
/* The shipped sweep is a narrow 20% band at 45% (dark) / 30% (light) alpha, which
   reads as almost nothing on a 13px label. Painting the band from the primary label
   colour and widening it keeps the native motion but makes the pass visible. The
   inner layers are addressed structurally because the primitive's class names are
   hashed; if that markup changes, these rules simply stop applying. */
[data-dsh-execution-stage] {
  --dsw-alias-label-shimmer: color-mix(in srgb, var(--dsw-alias-label-primary) 90%, transparent);
}
[data-dsh-execution-stage] [data-shimmer] > [inert] > span {
  -webkit-mask-image: linear-gradient(105deg, transparent 0%, black 34% 66%, transparent 100%);
  mask-image: linear-gradient(105deg, transparent 0%, black 34% 66%, transparent 100%);
}
[data-dsh-execution-live] {
  flex-basis: 100%;
  min-inline-size: 0;
  max-inline-size: min(100%, 76ch);
}
[data-dsh-execution-operation] {
  color: var(--dsw-alias-label-primary);
  overflow-wrap: anywhere;
  margin: 0;
}
/* Waiting is the reader's turn to act, not process output: it takes the same
   bordered card as an answered question, its icon in the warning tone. */
[data-dsh-waiting-card] {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  flex-basis: 100%;
  min-inline-size: 0;
  max-inline-size: 76ch;
  box-sizing: border-box;
  padding: 11px 13px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 12px;
  background: var(--dsw-alias-bg-layer-1);
}
[data-dsh-waiting-card] [data-dsh-waiting-icon] {
  flex: none;
  inline-size: 14px;
  block-size: 14px;
  margin-block-start: 4px;
  color: var(--dsw-alias-state-warn-primary);
}
[data-dsh-waiting-card] [data-dsh-waiting-body] { flex: 1; min-inline-size: 0; }
/* Show public updates in order, including streaming text. */
[data-dsh-reply-feed] {
  flex-basis: 100%; min-inline-size: 0; inline-size: 100%; max-inline-size: 76ch;
  max-block-size: 12em; overflow-y: auto; overflow-x: hidden;
  color: var(--dsw-alias-label-secondary);
  font-size: var(--dsh-content-font-size-secondary, 13px); line-height: 1.7;
  scrollbar-width: none;
}
[data-dsh-reply-feed]::-webkit-scrollbar { display: none; }
[data-dsh-reply-feed]:focus-visible { outline: 2px solid var(--dsw-alias-border-l2); outline-offset: 2px; }
[data-dsh-reply-feed] p { margin: 0; padding-block: var(--dsw-spacing-xs, 4px); overflow-wrap: anywhere; white-space: pre-wrap; }
[data-dsh-execution-time] { font-variant-numeric: tabular-nums; }
[data-dsh-native-task-titles] [data-dsh-execution-time] { display: none; }
[data-dsh-turn-todos] {
  --dsh-todo-column-width: 1.3em;
  --dsh-todo-size: 0.95em;
  --dsh-todo-marker-offset: calc((1.5em - var(--dsh-todo-size)) / 2);
  --dsh-todo-rail-gap: 0.25em;
  --dsh-todo-done: #3d78a5;
  --dsh-todo-active: #367ab2;
  --dsh-todo-rail: color-mix(in srgb, var(--dsw-alias-label-primary) 18%, transparent);
  --dsh-todo-active-track: color-mix(in srgb, var(--dsw-alias-label-primary) 15%, transparent);
  --dsh-todo-pending: color-mix(in srgb, var(--dsw-alias-label-primary) 45%, transparent);
  flex-basis: 100%;
  min-inline-size: 0;
  max-inline-size: 76ch;
  color: var(--dsw-alias-label-primary);
  font-size: var(--dsh-content-font-size, 14px);
  line-height: 1.5;
  overflow-wrap: anywhere;
}
[data-dsh-todo-count] {
  position: absolute;
  inline-size: 1px;
  block-size: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
[data-dsh-turn-todos] > ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
[data-dsh-turn-todos] > ul > li {
  position: relative;
  display: grid;
  grid-template-columns: var(--dsh-todo-column-width) minmax(0, 1fr);
  column-gap: 0.6em;
  align-items: start;
}
[data-dsh-turn-todos] > ul > li:not(:last-child) { padding-block-end: 0.85em; }
[data-dsh-turn-todos] > ul > li:not(:last-child)::before {
  content: '';
  position: absolute;
  grid-column: 1 / 2;
  inset-block-start: calc(var(--dsh-todo-marker-offset) + var(--dsh-todo-size) + var(--dsh-todo-rail-gap));
  inset-block-end: calc(var(--dsh-todo-rail-gap) - var(--dsh-todo-marker-offset));
  inset-inline: 0;
  inline-size: 1px;
  margin-inline: auto;
  background: repeating-linear-gradient(to bottom, var(--dsh-todo-rail) 0 2px, transparent 2px 5px);
  pointer-events: none;
}
[data-dsh-turn-todos] [data-dsh-todo-status="completed"]:has(+ :is([data-dsh-todo-status="completed"], [data-dsh-todo-status="in_progress"]))::before {
  background: var(--dsh-todo-rail);
}
[data-dsh-turn-todos] [aria-current="step"] > [data-dsh-todo-title] { font-weight: 600; }
[data-dsh-todo-detail] {
  grid-column: 2;
  min-inline-size: 0;
  margin-block-start: 0.2em;
  font-size: var(--dsh-content-font-size-secondary, 13px);
  line-height: 1.6;
}
[data-dsh-todo-detail] [data-dsh-execution-stage] {
  min-block-size: auto;
  padding: 0;
  font-size: 0.92em;
}
svg[data-dsh-todo-marker] {
  display: block;
  justify-self: center;
  inline-size: var(--dsh-todo-size);
  block-size: var(--dsh-todo-size);
  margin-block-start: var(--dsh-todo-marker-offset);
}
[data-dsh-todo-status="in_progress"] > [data-dsh-todo-marker] {
  animation: dsh-todo-spin 1.4s linear infinite;
}
[data-dsh-todo-status="in_progress"]:has([data-dsh-stage-waiting]) > [data-dsh-todo-marker] {
  animation-play-state: paused;
}
@keyframes dsh-todo-spin { to { transform: rotate(1turn); } }
@media (prefers-reduced-motion: reduce) {
  [data-dsh-todo-status="in_progress"] > [data-dsh-todo-marker] { animation: none; }
}

[data-dsh-next-task-visible] [data-composer-placeholder] { visibility: hidden; }
/* Let the suggestion and editor share a row so wrapping expands the input only as needed. */
[data-input-scroll] > :has(> .dsh-nt-placeholder) {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
}
[data-input-scroll] > :has(> .dsh-nt-placeholder) > :is([data-composer-input], .dsh-nt-placeholder) {
  grid-area: 1 / 1;
}
.dsh-nt-placeholder {
  position: relative; align-self: start; padding: 4px 8px 0 14px;
  color: var(--dsw-alias-label-caption); pointer-events: none; user-select: none;
}
.dsh-nt-text {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
  overflow-wrap: anywhere;
}
[data-composer-input][data-composer-composing] ~ .dsh-nt-placeholder { visibility: hidden; }
`;

    function NextTaskHint({ useChat, useSession, useInput, inputActions, useAccess, sessionId, t }) {
      const timeline = useChat(snapshot => snapshot.timeline);
      const session = useSession(snapshot => snapshot);
      const input = useInput(snapshot => snapshot);
      const denied = useAccess('session/prompt') === false;
      const newest = timeline.turnOrder.at(-1);
      const end = timeline.turns.get(newest)?.end;
      const key = end ? `${sessionId}:${end.seq}` : '';
      const [source, setSource] = React.useState(null);
      const [dom, setDom] = React.useState(null);
      const [hint, setHint] = React.useState(null);
      const [dismissed, setDismissed] = React.useState('');
      const [composing, setComposing] = React.useState(false);
      const dismiss = () => {
        dismissedNextTasks.add(key);
        if (dismissedNextTasks.size > 64) dismissedNextTasks.delete(dismissedNextTasks.values().next().value);
        setDismissed(key);
      };
      const descriptionId = React.useId();
      const available = !!key && end.data.reason.kind !== 'forked' && !session.running
        && session.openState === 'open' && !session.removed && !session.awaitingFirstTurn
        && !session.pendingSubmissions.length && session.promptError?.op !== 'send'
        && !denied && input.phase === 'plain' && !input.claim && input.draft === ''
        && !input.attachmentIds.length && !input.queue.length;

      React.useLayoutEffect(() => {
        const card = source?.closest('[data-composer-card]');
        if (!card) { setDom(null); return; }
        let editor;
        let target;
        const sync = () => {
          const next = card.querySelector('[data-composer-input]');
          if (next === editor && next?.parentElement === target) return;
          editor = next;
          target = next?.parentElement;
          setComposing(false);
          setDom(editor ? { card, editor, target } : null);
        };
        sync();
        const observer = new MutationObserver(() => {
          if (!editor || editor.parentElement !== target || !card.contains(editor)) sync();
        });
        observer.observe(card, { childList: true, subtree: true });
        return () => observer.disconnect();
      }, [source, sessionId]);

      React.useEffect(() => {
        if (!available || dismissed === key || dismissedNextTasks.has(key) || hint?.key === key) return undefined;
        const controller = new AbortController();
        const { signal } = controller;
        let retry;
        const request = async attempt => {
          if (signal.aborted) return;
          try {
            const response = await fetch('/api/dsh-next-task', {
              method: 'POST', headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ sessionId, turn: newest, endSeq: end.seq }), signal,
            });
            if (response.ok) {
              const result = await response.json();
              if (!signal.aborted && result.endSeq === end.seq && result.turn === newest
                && typeof result.suggestion === 'string' && result.suggestion.trim()) {
                setHint({ key, text: result.suggestion });
              }
              return;
            }
            if (![404, 409, 429, 502, 503, 504].includes(response.status)) return;
          } catch {
            if (signal.aborted) return;
          }
          if (!signal.aborted && attempt === 0) retry = setTimeout(() => request(1), 1800);
        };
        void request(0);
        return () => { clearTimeout(retry); controller.abort(); };
      }, [available, dismissed, key, sessionId, newest, end?.seq, hint?.key]);

      const visible = available && !composing && dismissed !== key && !dismissedNextTasks.has(key)
        && hint?.key === key && dom !== null;
      React.useLayoutEffect(() => {
        if (!visible) return undefined;
        const { card, editor } = dom;
        card.setAttribute('data-dsh-next-task-visible', '');
        const ids = new Set((editor.getAttribute('aria-describedby') ?? '').split(/\s+/u).filter(Boolean));
        ids.add(descriptionId);
        editor.setAttribute('aria-describedby', [...ids].join(' '));
        return () => {
          card.removeAttribute('data-dsh-next-task-visible');
          const ids = (editor.getAttribute('aria-describedby') ?? '').split(/\s+/u).filter(id => id && id !== descriptionId);
          if (ids.length) editor.setAttribute('aria-describedby', ids.join(' '));
          else editor.removeAttribute('aria-describedby');
        };
      }, [visible, dom, descriptionId]);

      React.useEffect(() => {
        if (!dom) return undefined;
        const start = () => setComposing(true);
        const stop = () => setComposing(false);
        dom.editor.addEventListener('compositionstart', start);
        dom.editor.addEventListener('compositionend', stop);
        return () => {
          dom.editor.removeEventListener('compositionstart', start);
          dom.editor.removeEventListener('compositionend', stop);
        };
      }, [dom]);

      React.useLayoutEffect(() => {
        if (!visible) return undefined;
        const { editor } = dom;
        const adopt = event => {
          if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.repeat
            || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey
            || editor.getAttribute('data-composer-composing') !== null || editor.textContent !== ''
            || editor.getAttribute('aria-expanded') === 'true' || editor.hasAttribute('aria-activedescendant')) return;
          const menuOpen = [...document.querySelectorAll('[role="listbox"], [role="menu"]')]
            .some(node => node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden');
          if (menuOpen) return;
          if (event.key === 'Escape') { dismiss(); return; }
          if (event.key !== 'Tab') return;
          const span = inputActions.captureInsertion();
          if (span.start !== 0 || span.end !== 0) return;
          // Use the revision-guarded editor action: drafts, chips, attachments, persistence and undo remain native-owned.
          if (!inputActions.insertText(hint.text, span)) return;
          event.preventDefault();
          event.stopImmediatePropagation();
          dismiss();
        };
        editor.addEventListener('keydown', adopt, true);
        return () => editor.removeEventListener('keydown', adopt, true);
      }, [visible, dom, key, hint, inputActions]);

      return h(React.Fragment, null,
        h('span', { ref: setSource, style: { display: 'none' }, 'aria-hidden': 'true' }),
        !visible ? null : createPortal(h('div', {
          className: 'dsh-nt-placeholder', 'data-dsh-next-task': hint.text, title: hint.text,
          id: descriptionId,
        }, h('span', { style: { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clipPath: 'inset(50%)' } }, t('nextTask.description') + ': '),
        h('span', { className: 'dsh-nt-text' }, hint.text)), dom.target));
    }

    function useTurnNodes(useChat, turn, kind) {
      const source = useChat(snapshot => snapshot.nodes.turnDataSource(turn, kind));
      return useSyncExternalStore(source.subscribe, source.getSnapshot);
    }

    function liveTool(calls, step) {
      let latest;
      function visit(call, parentStep) {
        const ownStep = call.parentCallId && call.step === 0 ? parentStep : call.step ?? parentStep;
        if ((call.phase === 'preparing' || call.phase === 'start')
          && (step === undefined || ownStep === undefined || ownStep === step)
          && (!latest || call.time >= latest.time)) latest = call;
        for (const child of call.subCalls ?? []) visit(child, ownStep);
      }
      for (const { root } of calls) visit(root);
      return latest;
    }

    function toolStage(name) {
      if (Object.hasOwn(TOOL_STAGE, name)) return TOOL_STAGE[name];
      if (name.startsWith('terminal_')) return 'command';
      if (name.startsWith('subagent_')) return 'delegate';
      if (name.startsWith('team_task_')) return 'plan';
      if (name.endsWith('_inspect')) return 'search';
      if (/(?:^|__)(?:browser|playwright|computer_use)(?:_|$)/u.test(name)) return 'browser';
      return 'tool';
    }

    function shortText(text) {
      return text?.replace(/\s+/gu, ' ').trim() ?? '';
    }

    function messageUsesChinese(message) {
      const text = (message?.content ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n')
        .replace(/^ {0,3}>[^\n]*/gmu, '')
        .replace(/```[\s\S]*?(?:```|$)|`[^`\n]+`/gu, ' ');
      const chineseRequest = Array.from(text.matchAll(/(?:(不要|别|不|无需|不必|禁止|不能)\s*)?(?:用|使用|以|请)\s*(中文|汉语|英文|英语)\s*(?:来\s*)?(?:回复|回答|汇报|展示|显示)/gu))
        .findLast(match => !match[1]);
      if (chineseRequest) return /^(?:中文|汉语)$/u.test(chineseRequest[2]);
      const englishRequest = Array.from(text.matchAll(/\b(?:(do\s+not|don['’]t|never)\s+)?(?:reply|respond|answer|report)\s+in\s+(English|Chinese)\b/giu))
        .findLast(match => !match[1]);
      if (englishRequest) return englishRequest[2].toLowerCase() === 'chinese';
      if (/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text)) return false;
      if (/\p{Script=Han}/u.test(text)) return true;
      if (/\b[A-Za-z]{2,}(?:\s+[A-Za-z]{2,})+\b/u.test(text)) return false;
      return undefined;
    }

    function progressText(text, chinese) {
      if (!chinese || !text) return text;
      const prose = text.replace(/`[^`]*`|https?:\/\/\S+/gu, ' ');
      const han = prose.match(/\p{Script=Han}/gu)?.length ?? 0;
      const latinWords = prose.match(/\b[A-Za-z]+\b/gu)?.length ?? 0;
      return han > 0 && han >= latinWords ? text : '';
    }

    function toolDetail(tool, phase, chinese) {
      const prefix = (key, length = 120) => tool.args?.textPrefix(key, length);
      for (const key of ['description', 'title', 'task_name']) {
        const description = progressText(shortText(prefix(key)), chinese);
        if (description && description !== tool.name) return description;
      }

      if (phase === 'read' || phase === 'edit' || phase === 'search') {
        const patchPath = tool.name === 'apply_patch'
          ? /^\*\*\* (?:Add|Update|Delete) File: ([^\r\n]+)/mu.exec(prefix('input', 512) ?? '')?.[1]
          : undefined;
        const path = tool.args?.value('file_path') || tool.args?.value('path') || patchPath;
        if (typeof path === 'string') return shortText(path.split(/[\\/]/u).filter(Boolean).at(-1)).slice(0, 120);
      }
      if (phase === 'research') {
        const address = prefix('url', 512);
        const url = address && URL.canParse(address) ? new URL(address) : undefined;
        if (url?.protocol === 'https:' || url?.protocol === 'http:') return url.hostname;
      }
      return '';
    }

    function currentExecution({ calls, step, stepClosed, assistant, retry, hasContext, pending, hasQuestion, chinese }) {
      const waiting = PENDING_STAGE[pending] ?? (hasQuestion ? 'question' : undefined);
      if (waiting) return { phase: waiting, waiting: true };
      if (retry?.retryState === 'scheduled' && (step === undefined || retry.step === step)) return { phase: 'retry' };

      const tool = liveTool(calls, step);
      if (tool) {
        const activity = toolStage(tool.name);
        return { callId: tool.callId, phase: tool.phase === 'preparing' ? 'prepareTool' : activity, operation: toolDetail(tool, activity, chinese) };
      }

      const block = assistant?.status !== 'interrupted' ? assistant?.blocks.at(-1) : undefined;
      if (block?.kind === 'tool-call') {
        const result = calls.find(({ root }) => root.callId === block.callId && root.kind === 'tool-result')?.root;
        if (!result) return { phase: stepClosed ? 'analyze' : 'prepareTool' };
        return { phase: result.isError ? 'toolError' : 'result', operation: toolDetail(result, toolStage(result.name), chinese) };
      }
      if (!stepClosed && ((block?.kind === 'text' && block.text.trim() !== '') || block?.kind === 'image')) {
        return { phase: 'reply' };
      }
      if (step !== undefined) return { phase: 'analyze' };
      return { phase: hasContext ? 'context' : 'prepare' };
    }

    function ActionTransition({ identity, text, children }) {
      const previous = React.useRef(null);
      const current = React.useRef(null);
      const outgoing = React.useRef(null);

      React.useLayoutEffect(() => {
        const last = previous.current;
        previous.current = { identity, text };
        if (!last || last.identity === identity || last.text === text) return;

        const oldLayer = outgoing.current;
        const newLayer = current.current;
        for (const layer of [oldLayer, newLayer]) {
          for (const animation of layer.getAnimations()) animation.cancel();
        }
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

        oldLayer.textContent = last.text;
        oldLayer.animate([{ opacity: 0.8 }, { opacity: 0 }], { duration: 110, easing: 'ease-out' });
        newLayer.animate([
          { opacity: 0.15, transform: 'translateY(2px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ], { duration: 180, easing: 'cubic-bezier(.2,.65,.3,1)' });
      }, [identity, text]);

      return h('div', { 'data-dsh-action-transition': '' },
        h('div', { ref: outgoing, 'aria-hidden': true, 'data-dsh-action-previous': '' }),
        h('div', { ref: current }, children));
    }

    function ExecutionStage({ turn, timelineSteps, todos, calls, useChat, pending, hasQuestion, t }) {
      const retry = useTurnNodes(useChat, turn, 'model-retry').at(-1)?.current;
      const steps = useTurnNodes(useChat, turn, 'assistant-step');
      const assistant = steps.at(-1);
      const hasContext = useTurnNodes(useChat, turn, 'context').length > 0;
      const user = useTurnNodes(useChat, turn, 'user').at(-1);
      const steering = useTurnNodes(useChat, turn, 'steering').at(-1);
      const messageLanguage = React.useMemo(() =>
        ((steering?.seq ?? -1) > (user?.seq ?? -1) ? messageUsesChinese(steering) : undefined)
        ?? messageUsesChinese(user), [user, steering]);
      const chinese = messageLanguage ?? /^zh(?:-|$)/iu.test(document.documentElement.lang);
      const active = todos?.find(item => item.status === 'in_progress')?.content;
      const latestStep = timelineSteps.at(-1);
      const step = assistant && assistant.step >= (latestStep?.step ?? -Infinity) ? assistant.step : latestStep?.step;
      const stepTodo = latestStep?.data.get(STEP_TODO);
      const assistantMatchesTodo = !active || !stepTodo || latestStep?.step !== step || stepTodo === active;
      const { phase, operation, waiting, callId } = currentExecution({
        calls, step, stepClosed: latestStep?.step === step && latestStep?.status === 'closed',
        assistant: assistant?.step === step && assistantMatchesTodo ? assistant : undefined,
        retry, hasContext, pending, hasQuestion, chinese,
      });
      const phaseLabel = t('stage.' + phase);
      let action = phaseLabel;
      if (active && operation) action = phaseLabel + (chinese ? ' · ' : ' — ') + operation;
      if (active && phase === 'reply') {
        const block = assistant?.blocks.at(-1);
        if (block?.kind === 'text') action = block.text.trim();
      }
      // The stage label carries the animation itself: the native shimmer sweep
      // replaces the running spinner, so no separate loading glyph competes with it.
      const label = h('span', {
        'data-dsh-execution-stage': phase,
        'data-dsh-stage-waiting': waiting ? '' : undefined,
      }, h(TextShimmer, { active: !waiting }, action));
      // A waiting Turn asks the reader to act, so it takes the bordered card and
      // bubble icon of the answered-question surface instead of a process row.
      const detail = h('div', {
        'data-dsh-execution-live': '',
        'data-dsh-waiting-card': waiting ? '' : undefined,
      },
      waiting && h(WaitingIcon),
      h('div', { 'data-dsh-waiting-body': waiting ? '' : undefined },
        h('div', { role: 'status', 'aria-atomic': 'true' },
          active ? h(ActionTransition, { identity: JSON.stringify([step, phase, callId]), text: action }, label) : label),
        !active && operation && h('p', { 'data-dsh-execution-operation': '' }, operation)));
      return h(React.Fragment, null,
        todos && h(TodoChecklist, { todos, active, detail, t }),
        !active && detail);
    }

    function PublicReplyFeed({ steps, t }) {
      const entries = steps.flatMap(({ step, blocks }) => blocks.flatMap((block, blockIndex) =>
        block.kind === 'text' && block.text.trim()
          ? [{ id: String(step) + ':' + blockIndex, text: block.text }] : []));
      const feed = React.useRef(null);
      const following = React.useRef(true);
      const content = entries.map(entry => entry.text).join('\n');
      React.useLayoutEffect(() => {
        const el = feed.current;
        if (el && following.current) el.scrollTop = el.scrollHeight;
      }, [content]);
      if (!entries.length) return null;
      return h('div', {
        ref: feed, 'data-dsh-reply-feed': '', role: 'log', 'aria-label': t('liveReplies'),
        'aria-live': 'polite', 'aria-relevant': 'additions text', tabIndex: 0,
        onScroll: event => {
          const el = event.currentTarget;
          following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        },
      }, entries.map(entry => h('p', { key: entry.id }, entry.text)));
    }

    // The host keeps the process row at the start of the turn. Put each
    // follow-up feed in its native message row, including after a flow remount.
    function useSteeringRows(seatRef, turn, enabled) {
      const [rows, setRows] = React.useState([]);
      React.useLayoutEffect(() => {
        if (!enabled) return;
        const flow = seatRef.current?.closest('[data-chat-flow-kind="turn-process"]')?.parentElement;
        if (!flow) return;
        const collect = () => {
          const next = Array.from(flow.querySelectorAll(
            `:scope > [data-chat-flow-kind="steering"][data-chat-turn="${turn}"]`));
          setRows(previous => previous.length === next.length && previous.every((row, i) => row === next[i])
            ? previous : next);
        };
        collect();
        const observer = new MutationObserver(collect);
        observer.observe(flow, { childList: true });
        return () => observer.disconnect();
      }, [enabled, turn, seatRef]);
      return enabled ? rows : [];
    }

    function containsCall(root, callId) {
      return root.callId === callId || root.subCalls?.some(child => containsCall(child, callId));
    }

    function questionReplyQueued(inbox, callId) {
      return [inbox?.['next-step'], inbox?.['next-turn']].some(messages => messages?.some(message =>
        message.source?.kind === 'user-question-reply' && message.source.callId === callId));
    }

    function answerKey(snapshot, turn, answerStep) {
      if (answerStep == null) return undefined;
      return snapshot.locations.getStep(turn, answerStep).find(key => {
        const node = snapshot.nodes.get(key);
        return node?.kind === 'assistant-step' && !node.data.blocks.some(block => block.kind === 'tool-call');
      });
    }

    function ExecutionRecord({ callId, inspectCall, start, end, t }) {
      const elapsed = Number.isFinite(start) && Number.isFinite(end)
        ? Math.max(1, Math.floor((end - start) / 1000)) : undefined;
      let duration;
      if (elapsed !== undefined && typeof Intl.DurationFormat === 'function') {
        const format = new Intl.DurationFormat(document.documentElement.lang || undefined, { style: 'short' });
        duration = format.format({
          hours: Math.floor(elapsed / 3600), minutes: Math.floor(elapsed / 60) % 60, seconds: elapsed % 60,
        });
      }
      return h(React.Fragment, null,
        h(Button, {
          size: 'sm', variant: 'ghost', icon: h(IconClockOutlineRegular),
          'data-dsh-execution-inspect': '', onClick: () => inspectCall(callId),
        }, t('inspectTurn')),
        duration && h('time', { dateTime: `PT${elapsed}S`, 'data-dsh-execution-time': '' },
          t('elapsed', { duration })));
    }

    const todoWriteDefinition = {
      kind: TODO_WRITE,
      match: { 'todo/write': event => ({ id: String(event.seq), role: 'start' }) },
      start: (_context, { event }) => event.data.todos,
      update: context => context.state,
      publication: () => 'none',
    };

    function todosAtBoundary(reader, turn) {
      const write = reader.previous(TODO_WRITE);
      return write?.matches[0]?.location?.turn?.turn === turn ? write.state : null;
    }

    const stepTodoDefinition = {
      kind: STEP_TODO,
      match: { 'step/start': event => ({ id: `${event.data.turn}:${event.data.step}`, role: 'start' }) },
      start: (_context, { event }, reader) => todosAtBoundary(reader, event.data.turn)
        ?.find(item => item.status === 'in_progress')?.content ?? null,
      update: context => context.state,
      buildLocationData: ({ start, state }, scope) => scope === 'step' && start && typeof state === 'string'
        ? { kind: 'step', turn: start.event.data.turn, step: start.event.data.step, key: STEP_TODO, value: state }
        : null,
    };

    function TodoChecklist({ todos, active, detail, t }) {
      if (!todos?.length) return null;
      const done = todos.filter(item => item.status === 'completed').length;
      return h('section', { 'data-dsh-turn-todos': '', 'aria-label': t('todo.title') },
        h('div', { 'data-dsh-todo-count': '' }, t('todo.progress', { done, total: todos.length })),
        h('ul', { role: 'list' }, todos.map(({ content, status }) => {
          const current = content === active;
          return h('li', { key: content, 'data-dsh-todo-status': status, 'aria-current': current ? 'step' : undefined },
            h(TodoStatusMarker, { status, label: t('todo.' + status) }),
            h('span', { 'data-dsh-todo-title': '' }, content),
            current && h('div', { 'data-dsh-todo-detail': '' }, detail));
        })));
    }

    function ExecutionSummary({
      node, useChat, useSessionStatus, useProjection, sessionId, inspectCall, reopenQuestion, t,
    }) {
      const turnNumber = node.data.turn;
      const turn = useChat(snapshot => snapshot.timeline.turns.get(turnNumber));
      const latest = useChat(snapshot => snapshot.timeline.turnOrder.at(-1) === turnNumber);
      const live = latest && turn?.status === 'open';
      const todos = useProjection('todos', items => live && items?.length ? items : undefined);
      // A stopped step is not a final answer; keep its working prose in the trace.
      const reply = useChat(snapshot => answerKey(snapshot, turnNumber, node.data.answerStep));
      const calls = useTurnNodes(useChat, turnNumber, 'tool-call');
      const publicSteps = useTurnNodes(useChat, turnNumber, 'assistant-step');
      const steering = useTurnNodes(useChat, turnNumber, 'steering');
      const seatRef = React.useRef(null);
      const followupRows = useSteeringRows(seatRef, turnNumber, steering.length > 0);
      const readNode = useChat(snapshot => snapshot.nodes);
      const locations = useChat(snapshot => snapshot.locations);
      const feeds = new Map();
      if (steering.length) {
        for (const step of publicSteps) {
          const assistant = locations.getStep(turnNumber, step.step)
            .map(key => readNode.get(key)).find(item => item?.kind === 'assistant-step');
          const owner = steering.findLast(message => message.seq < assistant?.anchorSeq);
          if (!feeds.has(owner)) feeds.set(owner, []);
          feeds.get(owner).push(step);
        }
      }
      const inbox = useProjection('inbox', view => calls.length === 0 ? undefined : view);
      const question = useProjection('userQuestions', view => view?.active.findLast(({ callId }) =>
        !questionReplyQueued(inbox, callId) && calls.some(({ root }) => containsCall(root, callId))));
      const pending = useSessionStatus(map => latest || question ? map.get(sessionId)?.pendingInteraction?.kind : undefined);
      const blockingPending = pending === 'question' && question?.state === 'continued' ? undefined : pending;
      const canReopen = question !== undefined && pending === undefined;
      const showingStage = live && reply === undefined;
      const turnKey = JSON.stringify([sessionId, turnNumber]);
      const observedLiveTurn = React.useRef(null);
      const [enteringReply, setEnteringReply] = React.useState(null);
      React.useLayoutEffect(() => {
        if (showingStage) observedLiveTurn.current = turnKey;
        if (reply === undefined || observedLiveTurn.current !== turnKey) return;
        observedLiveTurn.current = null;
        setEnteringReply({ turnKey, reply });
        const timer = setTimeout(() => setEnteringReply(null), 400);
        return () => clearTimeout(timer);
      }, [turnKey, showingStage, reply]);
      const recordedCall = turn?.status === 'closed' && typeof inspectCall === 'function' && !canReopen
        ? calls.find(({ root }) => root.call != null)?.root.callId : undefined;
      const id = React.useId();
      // Native events remain authoritative; only the final answer owns a full
      // transcript row. Progress stays in a single bounded feed across steps.
      const seat = ':is([data-chat-flow], [data-slot="conversation.chat.flow"]):has(> '
        + `[data-chat-flow-kind="turn-process"] [data-dsh-execution-seat=${CSS.escape(id)}])`;
      const rows = `${seat} > [data-chat-turn="${turnNumber}"]`;
      const replySelector = reply === undefined ? '' : `[data-chat-node-key=${CSS.escape(reply)}]`;
      const retainReply = replySelector ? `:not(${replySelector})` : '';
      const prose = `${rows}${replySelector} [data-text-interaction-source]`;
      const styles = `
${rows}${PROCESS_ROWS},
${rows}[data-chat-group-part="reasoning"],
${rows}[data-chat-flow-kind="assistant-step"]${retainReply},
${rows}[data-chat-flow-kind="turn-process"]:has([data-dsh-execution-seat][data-quiet]),
${seat} > [data-chat-running] { display: none !important; }
${live ? `
${seat} > [data-pending-steering]:not(:has(~ [data-pending-steering]))::after {
  content: ${JSON.stringify(t('followupWaiting'))};
  align-self: stretch;
  color: var(--dsw-alias-label-secondary);
}
@media (prefers-reduced-motion: no-preference) {
  ${seat} > [data-pending-steering]:not(:has(~ [data-pending-steering]))::after {
    animation: dsh-followup-wait 1.4s ease-in-out infinite;
  }
}
${seat}:has(> [data-pending-steering]) :is([data-dsh-execution-live], [data-dsh-turn-todos], [data-dsh-followup-reply] > [role="status"]) { display: none; }
` : ''}
${enteringReply?.turnKey === turnKey && enteringReply.reply === reply ? `
@media (prefers-reduced-motion: no-preference) {
  ${rows}[data-chat-flow-kind="assistant-step"]${replySelector}:not([data-chat-group-part="reasoning"]) {
    animation: dsh-final-reply-enter 220ms cubic-bezier(.2,.65,.3,1);
  }
}` : ''}
${prose} > :where(p, ul, ol, blockquote) { max-inline-size: 76ch; }
${prose} p { text-wrap: pretty; }
${prose} > :is(h1, h2, h3, h4, h5, h6) { text-wrap: balance; }
`;

      const latestMessage = steering.at(-1);
      const liveRow = latestMessage && followupRows.find(row => readNode.get(row.dataset.chatNodeKey)?.data === latestMessage);
      // The active message owns the single live stage. The native row owns the final answer.
      const renderProgress = (message, active) => {
        if (!showingStage) return null;
        const steps = latestMessage ? feeds.get(message) ?? [] : publicSteps;
        return h(React.Fragment, null,
          !todos?.length && h(PublicReplyFeed, { key: `${sessionId}:${turnNumber}`, steps, t }),
          active && h(ExecutionStage, {
            turn: turnNumber, timelineSteps: turn.steps, todos, calls, useChat,
            pending: blockingPending, hasQuestion: question?.state === 'open', t,
          }));
      };

      return h('div', {
        ref: seatRef,
        'data-dsh-execution-seat': id,
        'data-quiet': !showingStage && !canReopen && recordedCall === undefined ? '' : undefined,
      },
      h('style', null, styles),
      renderProgress(undefined, !liveRow),
      showingStage && followupRows.map(row => {
        const message = readNode.get(row.dataset.chatNodeKey)?.data;
        if (!message) return null;
        return createPortal(h('div', { 'data-dsh-followup-reply': '' },
          renderProgress(message, row === liveRow)), row, row.dataset.chatNodeKey);
      }),
      canReopen && h(Button, { size: 'sm', variant: 'ghost', onClick: () => reopenQuestion(question.callId) }, t('openQuestion')),
      recordedCall !== undefined && h(ExecutionRecord, {
        callId: recordedCall, inspectCall, start: turn.start?.time, end: turn.end?.time, t,
      }));
    }

    function UnfinishedResult({ turn, t }) {
      const reason = turn.end?.data?.reason?.kind;
      // The native output-limit notice already explains the incomplete reply and how to continue.
      if (reason === undefined || reason === 'completed' || reason === 'forked' || reason === 'max-tokens') return null;
      // A cancelled or failed turn cannot ask the model for a closing reply. Never infer success from its last progress message.
      return h('p', {
        'data-dsh-unfinished-result': reason,
        style: {
          margin: '12px 0 0',
          color: 'var(--dsw-alias-label-primary)',
          fontSize: 'var(--dsh-content-font-size, 14px)',
          lineHeight: 1.7,
          whiteSpace: 'normal',
          overflowWrap: 'anywhere',
        },
      }, t(reasons[reason] ?? 'unknown'));
    }

    return {
      inject: ['slots', 'locale', 'uiConversation'],
      apply(ctx) {
        ctx.uiConversation.events.register(todoWriteDefinition);
        ctx.uiConversation.events.register(stepTodoDefinition);

        ctx.effect(() => {
          const disposers = [];
          try {
            disposers.push(ctx.locale.register(NS, 'zh', {
              followupWaiting: '正在等待 AI 回复…',
              liveReplies: 'AI 进展消息',
              stopped: '任务已停止，结果尚未确认。此前的操作可能已生效。',
              interrupted: '任务中断，结果尚未确认。此前的操作可能已生效。',
              failed: '任务遇到问题，结果尚未确认。此前的操作可能已生效。',
              blocked: '任务暂时无法继续，结果尚未确认。',
              unknown: '任务提前结束，结果尚未确认。',
              'stage.prepare': '正在准备任务',
              'stage.context': '正在准备任务上下文',
              'stage.analyze': '正在分析当前步骤',
              'stage.read': '正在查看相关资料',
              'stage.search': '正在搜索相关内容',
              'stage.edit': '正在修改文件',
              'stage.command': '正在运行命令',
              'stage.waitCommand': '正在等待后台命令',
              'stage.stopCommand': '正在停止后台命令',
              'stage.prepareTool': '正在准备执行',
              'stage.tool': '正在执行当前步骤',
              'stage.result': '正在核对执行结果',
              'stage.toolError': '正在分析工具错误',
              'stage.browser': '正在操作浏览器',
              'stage.questionTool': '正在整理需要确认的问题',
              'stage.research': '正在查阅网页',
              'stage.delegate': '正在处理分派的任务',
              'stage.waitAgent': '正在等待子任务反馈',
              'stage.delegateStatus': '正在查看子任务进度',
              'stage.delegateMessage': '正在协调子任务',
              'stage.delegateStop': '正在停止子任务',
              'stage.plan': '正在整理任务计划',
              'stage.retry': '正在重试',
              'stage.reply': '正在整理回复',
              'stage.approval': '等待你的授权',
              'stage.question': '等待你的回复',
              'stage.review': '等待你确认方案',
              openQuestion: '查看问题',
              inspectTurn: '查看本轮轨迹',
              elapsed: '用时 {duration}',
              'nextTask.description': 'AI 建议的下一步任务',
              'todo.title': '任务列表',
              'todo.progress': '已完成 {done}/{total}',
              'todo.completed': '已完成',
              'todo.in_progress': '进行中',
              'todo.pending': '待处理',
            }));
            disposers.push(ctx.locale.register(NS, 'en', {
              followupWaiting: 'Waiting for an AI reply…',
              liveReplies: 'AI progress messages',
              stopped: 'The task was stopped before the result was confirmed. Earlier changes may already be in effect.',
              interrupted: 'The task was interrupted. Earlier changes may already be in effect.',
              failed: 'The task ran into a problem. Earlier changes may already be in effect.',
              blocked: 'The task could not continue. The result is unconfirmed.',
              unknown: 'The task ended early. The result is unconfirmed.',
              'stage.prepare': 'Preparing the task',
              'stage.context': 'Preparing the task context',
              'stage.analyze': 'Analyzing the current step',
              'stage.read': 'Reviewing relevant material',
              'stage.search': 'Searching relevant material',
              'stage.edit': 'Updating files',
              'stage.command': 'Running commands',
              'stage.waitCommand': 'Waiting for the background command',
              'stage.stopCommand': 'Stopping the background command',
              'stage.prepareTool': 'Preparing the current action',
              'stage.tool': 'Working on the current step',
              'stage.result': 'Reviewing the tool result',
              'stage.toolError': 'Reviewing a tool error',
              'stage.browser': 'Working in the browser',
              'stage.questionTool': 'Preparing a question',
              'stage.research': 'Checking online sources',
              'stage.delegate': 'Working on delegated tasks',
              'stage.waitAgent': 'Waiting for a delegated task to respond',
              'stage.delegateStatus': 'Checking progress on delegated tasks',
              'stage.delegateMessage': 'Coordinating delegated tasks',
              'stage.delegateStop': 'Stopping a delegated task',
              'stage.plan': 'Preparing a plan',
              'stage.retry': 'Retrying',
              'stage.reply': 'Preparing the reply',
              'stage.approval': 'Waiting for your approval',
              'stage.question': 'Waiting for your reply',
              'stage.review': 'Waiting for your review',
              openQuestion: 'Open question',
              inspectTurn: 'View turn activity',
              elapsed: 'Ran for {duration}',
              'nextTask.description': 'AI-suggested next task',
              'todo.title': 'Task list',
              'todo.progress': '{done}/{total} completed',
              'todo.completed': 'Completed',
              'todo.in_progress': 'In progress',
              'todo.pending': 'Pending',
            }));
          } catch (error) {
            for (const dispose of disposers.reverse()) dispose();
            throw error;
          }
          return () => { for (const dispose of disposers.reverse()) dispose(); };
        }, 'concise-reply-outcomes: locales');

        ctx.effect(() => {
          const style = document.createElement('style');
          style.dataset.plugin = '@local/dsh-concise-replies';
          style.textContent = STYLE;
          document.head.append(style);
          return () => style.remove();
        }, 'concise-replies: chat styles');

        // The native row contains all three transcript presentation controls.
        ctx.slots.inject('settings.general.item', () => ctx.slots.register({
          name: 'settings.general.item', id: 'transcript-view', order: 12, priority: -1,
        }, () => null));

        ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({
          name: 'conversation.chat.node', key: 'turn-process', priority: -1, locale: NS,
          inject: sessionId => ({
            reopenQuestion: callId => ctx.get('userQuestionPanels')?.reveal(sessionId, callId),
          }),
        }, ExecutionSummary));

        ctx.slots.inject('conversation.input.overlay', () => ctx.slots.register({
          name: 'conversation.input.overlay', id: 'concise-next-task', locale: NS,
        }, NextTaskHint));

        ctx.slots.inject('conversation.chat.turnTail', () => ctx.slots.register({
          name: 'conversation.chat.turnTail',
          id: 'concise-unfinished-result',
          order: -100,
          locale: NS,
        }, UnfinishedResult));

        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
          name: 'conversation.input.dock', id: 'todo', order: 0, priority: -1,
        }, () => null));
      },
    };
  },
});
