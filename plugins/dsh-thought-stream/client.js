window.__ModuleLoader__.load({
  id: '@local/dsh-thought-stream',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const NS = 'thought-stream';

    const STYLE = `
/* A bounded live feed of the reasoning: new lines enter at the bottom, older
   lines scroll out under a soft fade at the top, so a long thought never takes
   over the transcript. */
[data-dsh-thought-stream] {
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  max-block-size: 150px;
  overflow-y: auto;
  overflow-x: hidden;
  padding-block-end: 2px;
  color: var(--dsw-alias-label-secondary);
  font-size: var(--dsh-content-font-size-secondary, 13px);
  line-height: 1.7;
  scrollbar-width: thin;
  scrollbar-color: var(--dsw-alias-border-l2) transparent;
  -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 18px, #000 100%);
  mask-image: linear-gradient(to bottom, transparent 0, #000 18px, #000 100%);
}
[data-dsh-thought-stream]::-webkit-scrollbar { inline-size: 6px; }
[data-dsh-thought-stream]::-webkit-scrollbar-thumb {
  border-radius: 3px;
  background: var(--dsw-alias-border-l2);
}
/* Pinned to the bottom while the feed is shorter than its window, like a chat feed. */
[data-dsh-thought-inner] {
  margin-block-start: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
`;

    /**
     * The bounded reasoning feed. The latest lines stay in view while the
     * reader has not scrolled away; scrolling back to the bottom resumes
     * following the stream, and a finished thought keeps its final position.
     */
    function ThoughtStream({ text, rawText }) {
      const body = typeof text === 'string' && text !== ''
        ? text
        : typeof rawText === 'string' ? rawText : '';
      const ref = React.useRef(null);
      const follow = React.useRef(true);

      const onScroll = () => {
        const el = ref.current;
        if (el === null) return;
        follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      };

      React.useLayoutEffect(() => {
        const el = ref.current;
        if (el !== null && follow.current) el.scrollTop = el.scrollHeight;
      }, [body]);

      if (body === '') return null;
      return h('div', { 'data-dsh-thought-stream': '', ref, onScroll },
        h('div', { 'data-dsh-thought-inner': '' }, body));
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => {
          const style = document.createElement('style');
          style.dataset.plugin = '@local/dsh-thought-stream';
          style.textContent = STYLE;
          document.head.append(style);
          return () => style.remove();
        }, 'thought-stream: styles');

        ctx.effect(() => {
          const disposers = [];
          disposers.push(ctx.locale.register(NS, 'zh', { ariaLabel: '思考过程' }));
          disposers.push(ctx.locale.register(NS, 'en', { ariaLabel: 'Reasoning' }));
          return () => { for (const dispose of disposers.reverse()) dispose(); };
        }, 'thought-stream: locales');

        // Replace the shipped expanded reasoning body with the bounded feed.
        ctx.slots.inject('conversation.chat.reasoning.body', () => ctx.slots.register({
          name: 'conversation.chat.reasoning.body', priority: -1, locale: NS,
        }, ThoughtStream));
      },
    };
  },
});
