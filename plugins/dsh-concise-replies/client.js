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
    // Status markers are drawn as inline SVG (no text glyphs), so they render
    // crisply and inherit `currentColor` from the marker's status color.
    const SVG_NS = 'http://www.w3.org/2000/svg';
    function todoStatusIcon(status) {
      const common = {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none',
        xmlns: SVG_NS, 'aria-hidden': 'true', focusable: 'false',
        style: { display: 'block' },
      };
      if (status === 'completed') {
        return h('svg', common,
          h('path', {
            d: 'M3.5 8.5 L6.5 11.5 L12.5 4.5',
            stroke: 'currentColor', 'stroke-width': 1.7,
            'stroke-linecap': 'round', 'stroke-linejoin': 'round',
          }));
      }
      if (status === 'in_progress') {
        // Half-filled ring: the shell circle plus a filled 180° wedge arc.
        return h('svg', common,
          h('circle', {
            cx: 8, cy: 8, r: 6, stroke: 'currentColor', 'stroke-width': 1.5, 'fill': 'none',
          }),
          h('path', {
            d: 'M8 2 A6 6 0 0 1 8 14 Z', fill: 'currentColor',
          }));
      }
      // pending: an empty ring.
      return h('svg', common,
        h('circle', {
          cx: 8, cy: 8, r: 6, stroke: 'currentColor', 'stroke-width': 1.5, 'fill': 'none',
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
    const EMPTY_SOURCE = { subscribe: () => () => {}, getSnapshot: () => undefined };
    const ACTIVITY_STAGE = {
      context: 'context', read: 'read', readImage: 'read', search: 'read',
      write: 'edit', edit: 'edit', commands: 'command', code: 'command',
      webSearch: 'research', webFetch: 'research', subagents: 'delegate',
      plan: 'plan', questions: 'work', tools: 'work',
    };
    const PENDING_STAGE = { approval: 'approval', question: 'question', 'plan-review': 'review' };
    const PROCESS_ROWS = ':is([data-step-process], [data-chat-flow-kind="tool-call"], [data-chat-flow-kind="context"],'
      + ' [data-chat-flow-kind="model-retry"], [data-chat-flow-kind="compaction"], [data-chat-flow-kind="system-prompt"])';

    const reasons = {
      aborted: 'stopped', interrupted: 'interrupted', error: 'failed',
      blocked: 'blocked',
    };

    const STYLE = `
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
[data-dsh-execution-live] { min-inline-size: 0; max-inline-size: 100%; }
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
[data-dsh-waiting-card] [data-dsh-execution-update] { margin-block-end: 0; }
[data-dsh-execution-update] {
  margin: 0;
  max-inline-size: 76ch;
  color: var(--dsw-alias-label-primary);
  white-space: pre-line;
}
[data-dsh-execution-time] { font-variant-numeric: tabular-nums; }
[data-dsh-native-task-titles] [data-dsh-execution-time] { display: none; }
[data-dsh-turn-todos] {
  flex-basis: 100%;
  min-inline-size: 0;
  max-inline-size: 76ch;
  color: var(--dsw-alias-label-secondary);
  font-size: var(--dsh-content-font-size-secondary, 13px);
  line-height: 1.6;
  overflow-wrap: anywhere;
}
[data-dsh-todo-count] { margin-block-end: 4px; }
[data-dsh-turn-todos] > ul {
  display: grid;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}
[data-dsh-turn-todos] li {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr);
  column-gap: var(--dsw-spacing-sm, 8px);
}
[data-dsh-turn-todos] li[data-current] > [data-dsh-todo-title] {
  color: var(--dsw-alias-label-primary);
  font-weight: 500;
}
[data-dsh-todo-detail] {
  grid-column: 2;
  margin: 2px 0 6px;
}
[data-dsh-todo-detail] [data-dsh-execution-stage] {
  min-block-size: auto;
  padding: 0;
}
[data-dsh-todo-detail] [data-dsh-execution-update] { margin: 4px 0 0; }
[data-dsh-todo-marker] {
  display: flex;
  align-items: center;
  justify-content: center;
  block-size: 1.6em;
  line-height: 1.6;
}
[data-dsh-todo-marker] > svg { inline-size: 14px; block-size: 14px; }
[data-dsh-todo-marker="completed"] { color: var(--dsw-alias-state-success-primary); }
[data-dsh-todo-marker="in_progress"] { color: var(--dsw-alias-brand-primary); }
[data-dsh-todo-marker="pending"] { color: var(--dsw-alias-state-idle-primary); }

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
        const editor = card?.querySelector('[data-composer-input]');
        setDom(editor ? { card, editor, target: editor.parentElement } : null);
      }, [source, sessionId]);

      React.useEffect(() => {
        if (!available || dismissed === key || dismissedNextTasks.has(key)) return undefined;
        const controller = new AbortController();
        let current = true;
        fetch('/api/dsh-next-task', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sessionId, turn: newest, endSeq: end.seq }), signal: controller.signal,
        }).then(async response => {
          if (!response.ok) return;
          const result = await response.json();
          if (current && result.endSeq === end.seq && result.turn === newest
            && typeof result.suggestion === 'string' && result.suggestion.trim()) {
            setHint({ key, text: result.suggestion });
          }
        }).catch(() => {});
        return () => { current = false; controller.abort(); };
      }, [available, dismissed, key, sessionId, newest, end?.seq]);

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

    function latestGroupSource(snapshot, turnNumber) {
      const view = snapshot.views.grouped('chat');
      if (!view) return EMPTY_SOURCE;
      for (let index = view.entries.length - 1; index >= 0; index--) {
        const entry = view.entries[index];
        if (entry.kind !== 'group') continue;
        const source = view.groupSource(entry.key);
        const turn = source.getSnapshot()?.data.turn;
        if (turn === turnNumber) return source;
        if (turn !== undefined && turn < turnNumber) break;
      }
      return EMPTY_SOURCE;
    }

    function useTurnNodes(useChat, turn, kind) {
      const source = useChat(snapshot => snapshot.nodes.turnDataSource(turn, kind));
      return useSyncExternalStore(source.subscribe, source.getSnapshot);
    }

    function latestPublicProgress(steps, currentStep, firstStep) {
      for (let index = steps.length - 1; index >= 0; index--) {
        const { status, step, blocks } = steps[index];
        if (step < firstStep) break;
        if (status !== 'settled') continue;
        // A tool call or a later step confirms this text is an interim reply.
        if (!(step < currentStep) && !blocks.some(block => block.kind === 'tool-call')) continue;
        const text = blocks.filter(block => block.kind === 'text')
          .map(block => block.text.trim()).filter(Boolean).join('\n\n');
        if (text) return text;
      }
      return undefined;
    }

    function firstActiveStep(steps, content) {
      let first;
      for (let index = steps.length - 1; index >= 0; index--) {
        const step = steps[index];
        if (step.data.get(STEP_TODO) !== content) break;
        first = step.step;
      }
      return first;
    }

    function ExecutionStage({ turn, timelineSteps, todos, useChat, useConversation, pending, hasQuestion, t }) {
      const group = useConversation(snapshot => latestGroupSource(snapshot, turn));
      const summary = useSyncExternalStore(group.subscribe, group.getSnapshot)?.data.summary;
      const retry = useTurnNodes(useChat, turn, 'model-retry').at(-1)?.current.retryState === 'scheduled';
      const steps = useTurnNodes(useChat, turn, 'assistant-step');
      const assistant = steps.at(-1);
      const active = todos?.find(item => item.status === 'in_progress')?.content;
      const currentStep = timelineSteps.at(-1)?.step;
      const firstStep = active ? firstActiveStep(timelineSteps, active) ?? Infinity : 0;
      const update = !todos || active ? latestPublicProgress(steps, currentStep, firstStep) : undefined;
      const writing = assistant?.status === 'running' && assistant.blocks.some(block =>
        (block.kind === 'text' && block.text.trim() !== '') || block.kind === 'image');
      const phase = PENDING_STAGE[pending] ?? (hasQuestion ? 'question' : undefined)
        ?? (retry ? 'retry' : ACTIVITY_STAGE[summary?.running])
        ?? (writing ? 'reply' : undefined)
        ?? (summary?.counts[0]?.kind === 'context' ? 'context' : undefined)
        ?? (summary || assistant ? 'work' : 'prepare');
      const immediate = Boolean(PENDING_STAGE[pending]) || hasQuestion || retry;
      const [displayed, setDisplayed] = React.useState(phase);
      React.useEffect(() => {
        if (displayed === phase) return undefined;
        const timer = setTimeout(() => setDisplayed(phase), immediate ? 0 : 200);
        return () => clearTimeout(timer);
      }, [phase, immediate, displayed]);
      const visiblePhase = immediate ? phase : displayed;
      const waiting = visiblePhase === 'approval' || visiblePhase === 'question' || visiblePhase === 'review';
      // The stage label carries the animation itself: the native shimmer sweep
      // replaces the running spinner, so no separate loading glyph competes with it.
      const live = h(React.Fragment, null,
        h('span', {
          'data-dsh-execution-stage': visiblePhase,
          'data-dsh-stage-waiting': waiting ? '' : undefined,
        },
        h(TextShimmer, { active: !waiting }, t('stage.' + visiblePhase))),
        update && h('p', { 'data-dsh-execution-update': '' }, update));
      // A waiting Turn asks the reader to act, so it takes the bordered card and
      // bubble icon of the answered-question surface instead of a process row.
      const detail = waiting
        ? h('div', {
          'data-dsh-waiting-card': '', role: 'status', 'aria-atomic': 'true', 'data-dsh-execution-live': '',
        },
        h(WaitingIcon),
        h('div', { 'data-dsh-waiting-body': '' }, live))
        : h('div', { role: 'status', 'aria-atomic': 'true', 'data-dsh-execution-live': '' }, live);
      return h(React.Fragment, null,
        todos && h(TodoChecklist, { todos, active, detail, t }),
        !active && detail);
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
          return h('li', { key: content, 'data-current': current ? '' : undefined, 'aria-current': current ? 'step' : undefined },
            h('span', { role: 'img', 'aria-label': t('todo.' + status), 'data-dsh-todo-marker': status },
              todoStatusIcon(status)),
            h('span', { 'data-dsh-todo-title': '' }, content),
            current && h('div', { 'data-dsh-todo-detail': '' }, detail));
        })));
    }

    function ExecutionSummary({
      node, useChat, useConversation, useSessionStatus, useProjection, sessionId, inspectCall, reopenQuestion, t,
    }) {
      const turnNumber = node.data.turn;
      const turn = useChat(snapshot => snapshot.timeline.turns.get(turnNumber));
      const latest = useChat(snapshot => snapshot.timeline.turnOrder.at(-1) === turnNumber);
      const live = latest && turn?.status === 'open';
      const todos = useProjection('todos', items => live && items?.length ? items : undefined);
      const closingStep = turn?.status === 'closed' && turn.end?.data.reason.kind !== 'completed'
        ? turn.steps.at(-1)?.step : undefined;
      const reply = useChat(snapshot => answerKey(snapshot, turnNumber, node.data.answerStep ?? closingStep));
      const calls = useTurnNodes(useChat, turnNumber, 'tool-call');
      const inbox = useProjection('inbox', view => calls.length === 0 ? undefined : view);
      const question = useProjection('userQuestions', view => view?.active.findLast(({ callId }) =>
        !questionReplyQueued(inbox, callId) && calls.some(({ root }) => containsCall(root, callId))));
      const pending = useSessionStatus(map => latest || question ? map.get(sessionId)?.pendingInteraction?.kind : undefined);
      const blockingPending = pending === 'question' && question?.state === 'continued' ? undefined : pending;
      const canReopen = question !== undefined && pending === undefined;
      const showingStage = live && reply === undefined;
      const recordedCall = turn?.status === 'closed' && typeof inspectCall === 'function' && !canReopen
        ? calls.find(({ root }) => root.call != null)?.root.callId : undefined;
      const id = React.useId();
      // The native keyed slot owns the row. Scope visibility to its seat so parallel sessions keep their own replies.
      const seat = ':is([data-chat-flow], [data-slot="conversation.chat.flow"]):has(> '
        + `[data-chat-flow-kind="turn-process"] [data-dsh-execution-seat=${CSS.escape(id)}])`;
      const rows = `${seat} > [data-chat-turn="${turnNumber}"]`;
      const replySelector = reply === undefined ? '' : `[data-chat-node-key=${CSS.escape(reply)}]`;
      const retainReply = replySelector ? `:not(${replySelector})` : '';
      const prose = `${rows}${replySelector} [data-text-interaction-source]`;
      const styles = `
${rows}${PROCESS_ROWS},
${rows}[data-chat-flow-kind="assistant-step"]${retainReply},
${rows}[data-chat-flow-kind="turn-process"]:has([data-dsh-execution-seat][data-quiet]),
${seat} > [data-chat-running] { display: none !important; }
${replySelector ? `
${prose} > :where(p, ul, ol, blockquote) { max-inline-size: 76ch; }
${prose} p { text-wrap: pretty; }
${prose} > :is(h1, h2, h3, h4, h5, h6) { text-wrap: balance; }
` : ''}
`;

      return h('div', {
        'data-dsh-execution-seat': id,
        'data-quiet': !showingStage && !todos && !canReopen && recordedCall === undefined ? '' : undefined,
      },
      h('style', null, styles),
      showingStage && h(ExecutionStage, {
        turn: turnNumber, timelineSteps: turn.steps, todos, useChat, useConversation,
        pending: blockingPending, hasQuestion: question?.state === 'open', t,
      }),
      canReopen && h(Button, { size: 'sm', variant: 'ghost', onClick: () => reopenQuestion(question.callId) }, t('openQuestion')),
      !showingStage && todos && h(TodoChecklist, { todos, t }),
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
              stopped: '任务已停止，结果尚未确认。此前的操作可能已生效。',
              interrupted: '任务中断，结果尚未确认。此前的操作可能已生效。',
              failed: '任务遇到问题，结果尚未确认。此前的操作可能已生效。',
              blocked: '任务暂时无法继续，结果尚未确认。',
              unknown: '任务提前结束，结果尚未确认。',
              'stage.prepare': '正在准备任务',
              'stage.context': '正在准备任务上下文',
              'stage.read': '正在查看相关资料',
              'stage.edit': '正在修改文件',
              'stage.command': '正在运行命令',
              'stage.research': '正在查阅网页',
              'stage.delegate': '正在处理分派的任务',
              'stage.plan': '正在整理任务计划',
              'stage.retry': '正在重试',
              'stage.reply': '正在整理回复',
              'stage.work': '正在处理任务',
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
              stopped: 'The task was stopped before the result was confirmed. Earlier changes may already be in effect.',
              interrupted: 'The task was interrupted. Earlier changes may already be in effect.',
              failed: 'The task ran into a problem. Earlier changes may already be in effect.',
              blocked: 'The task could not continue. The result is unconfirmed.',
              unknown: 'The task ended early. The result is unconfirmed.',
              'stage.prepare': 'Preparing the task',
              'stage.context': 'Preparing the task context',
              'stage.read': 'Reviewing relevant material',
              'stage.edit': 'Updating files',
              'stage.command': 'Running commands',
              'stage.research': 'Checking online sources',
              'stage.delegate': 'Working on delegated tasks',
              'stage.plan': 'Preparing a plan',
              'stage.retry': 'Retrying',
              'stage.reply': 'Preparing the reply',
              'stage.work': 'Working on the task',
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
