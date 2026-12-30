/**
 * Client half: queues ordinary busy-state Send clicks and keeps queued messages expanded.
 *
 * The shipped queue dock (`ui-conversation`'s QueueDock) starts collapsed —
 * `useState(true)` — so with two or more queued messages the reader sees only a
 * "N 条排队消息" header and must open it every time. The dock's rows render only
 * while it reports itself expanded, so a stylesheet alone cannot reveal a list
 * React has not rendered.
 *
 * Hide the header only after its associated queue list has expanded.
 * Unrecognized controls remain available to the user.
 *
 * The dock drives only its shipped expansion toggle. Ordinary busy-state
 * Send uses the public queue action; explicit steering and queue editing stay native. The plugin never re-expands a dock in
 * response to its own click, so there is no feedback loop.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-queue-expanded',
  factory(require) {
    const React = require('react');
    const DOCK = '[data-queue-dock]';
    const TOGGLE = DOCK + ' button[aria-expanded][aria-controls]';
    const STYLESHEET = 'button[data-dsh-queue-toggle][aria-expanded="true"] { display: none; }';

    function queueList(toggle) {
      const dock = toggle.closest(DOCK);
      const list = document.getElementById(toggle.getAttribute('aria-controls'));
      return dock && list?.matches('ul,ol,[role="list"]') && list.closest(DOCK) === dock
        && !toggle.closest('li,[role="listitem"]');
    }

    function QueueSendGuard({ useSession, useInput, inputActions }) {
      const session = useSession(value => value);
      const input = useInput(value => value);
      const [source, setSource] = React.useState(null);
      const current = React.useRef(null);
      current.current = { session, input, inputActions };

      React.useLayoutEffect(() => {
        const card = source?.closest('[data-composer-card]');
        if (!card) return undefined;
        const send = event => {
          const button = event.target instanceof Element ? event.target.closest('button') : null;
          // The primary button has a busy flag but no popup; model pickers must stay untouched.
          // Native disabled/phase gates keep uploads, commands and duplicate clicks native-owned.
          if (!button || !card.contains(button) || !button.hasAttribute('aria-busy')
            || button.hasAttribute('aria-haspopup') || button.disabled || button.getAttribute('aria-busy') === 'true') return;
          const { session, input, inputActions } = current.current;
          if (typeof inputActions?.submit !== 'function' || typeof input?.draft !== 'string'
            || !Array.isArray(input.attachmentIds) || !session
            || !(session.running || session.awaitingFirstTurn || session.pendingSubmissions?.length)
            || input.phase !== 'plain' || input.draft.trimStart().startsWith('/')
            || (!input.draft.trim() && !input.attachmentIds.length)) return;
          event.preventDefault();
          event.stopImmediatePropagation();
          // The public action always queues and retains native draft/attachment acceptance and retry.
          inputActions.submit();
        };
        // Accelerated Enter can promote the entire queue when the editor is empty.
        // Leave promotion to the chosen queue row, including with an empty draft.
        const guardSteeringShortcut = event => {
          if (!current.current.session?.running || event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)
            || event.shiftKey || event.altKey || event.isComposing || event.keyCode === 229
            || !(event.target instanceof Element)
            || !event.target.closest('textarea, [contenteditable="true"], [contenteditable="plaintext-only"]')) return;
          event.preventDefault();
          event.stopImmediatePropagation();
        };
        card.addEventListener('keydown', guardSteeringShortcut, true);
        card.addEventListener('click', send, true);
        return () => {
          card.removeEventListener('keydown', guardSteeringShortcut, true);
          card.removeEventListener('click', send, true);
        };
      }, [source]);
      return React.createElement('span', { ref: setSource, hidden: true, 'aria-hidden': 'true' });
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('conversation.input.overlay', () => ctx.slots.register({
          name: 'conversation.input.overlay', id: 'queue-send-guard',
        }, QueueSendGuard));
        ctx.effect(() => {
          const style = document.createElement('style');
          style.dataset.plugin = '@local/dsh-queue-expanded';
          style.textContent = STYLESHEET;
          document.head.appendChild(style);
          return () => style.remove();
        }, 'queue-expanded: stylesheet');

        ctx.effect(() => {
          let frame = 0;
          // A stale button must not trigger repeated clicks on unrelated mutations.
          const attempted = new WeakSet();
          const reconcile = () => {
            for (const toggle of document.querySelectorAll('button[data-dsh-queue-toggle]')) {
              if (!toggle.matches(TOGGLE) || !queueList(toggle)) toggle.removeAttribute('data-dsh-queue-toggle');
            }
            for (const toggle of document.querySelectorAll(TOGGLE)) {
              if (!queueList(toggle)) continue;
              const expanded = toggle.getAttribute('aria-expanded');
              if (expanded === 'true') {
                attempted.delete(toggle);
                if (!toggle.hasAttribute('data-dsh-queue-toggle')) toggle.setAttribute('data-dsh-queue-toggle', '');
              } else if (expanded === 'false' && !toggle.disabled && !attempted.has(toggle)) {
                attempted.add(toggle);
                toggle.click();
              }
            }
          };

          const schedule = () => {
            if (frame !== 0) return;
            frame = requestAnimationFrame(() => {
              frame = 0;
              reconcile();
            });
          };

          // The dock mounts with the queue and re-renders as rows arrive, so a
          // new collapsed instance must be expanded too.
          const observer = new MutationObserver(schedule);
          observer.observe(document.body, {
            childList: true, subtree: true, attributes: true,
            attributeFilter: ['aria-controls', 'aria-expanded', 'disabled', 'data-queue-dock', 'id'],
          });

          schedule();

          return () => {
            if (frame !== 0) cancelAnimationFrame(frame);
            observer.disconnect();
            document.querySelectorAll('button[data-dsh-queue-toggle]').forEach(button => button.removeAttribute('data-dsh-queue-toggle'));
          };
        }, 'queue-expanded: expand the dock');
      },
    };
  },
});
