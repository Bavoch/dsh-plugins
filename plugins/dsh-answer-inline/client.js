window.__ModuleLoader__.load({
  id: '@local/dsh-answer-inline',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { createPortal } = require('react-dom');
    const NS = 'answer-inline';

    const STYLE = `
[data-dsh-answer-inline] {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  max-width: var(--dsh-chat-content-width, 748px);
  color: var(--dsw-alias-label-primary);
  font-size: var(--dsh-content-font-size, 14px);
  line-height: calc(24px + var(--dsh-content-font-delta, 0px));
  overflow-wrap: anywhere;
  white-space: normal;
}
/* The whole exchange sits in one raised card. Each question reads
   "询问用户：<prompt>" and the answer under it reads "用户回答：<answer>" in the
   same format: one line icon, the label in the quiet colour, the text after it. */
[data-dsh-answer-inline] [data-dsh-answer-card] {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 11px 13px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 12px;
  background: var(--dsw-alias-bg-layer-1);
}
[data-dsh-answer-inline] [data-dsh-answer-item] {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
/* A further question in the same card, kept apart by a hairline. */
[data-dsh-answer-inline] [data-dsh-answer-item] + [data-dsh-answer-item] {
  padding-top: 9px;
  border-top: 1px solid var(--dsw-alias-border-l1);
}
/* Keep wrapped text in its own column, aligned with its first line. */
[data-dsh-answer-inline] :is([data-dsh-answer-question], [data-dsh-answer-value]) {
  display: grid;
  grid-template-columns: 14px fit-content(50%) minmax(0, 1fr);
  align-items: start;
  column-gap: 4px;
}
[data-dsh-answer-inline] [data-dsh-answer-label] {
  color: var(--dsw-alias-label-tertiary);
}
[data-dsh-answer-inline] :is([data-dsh-answer-icon], [data-dsh-answer-ask-icon]) {
  width: 14px;
  height: 14px;
  margin-block-start: calc((24px + var(--dsh-content-font-delta, 0px) - 14px) / 2);
  color: var(--dsw-alias-label-tertiary);
}
/* Hosted inside a task step's detail, the card keeps a little room above it. */
[data-dsh-answer-host] { margin-block-start: 8px; }
`;

    /** Answer values of one question: selected labels then a non-blank custom answer. */
    function answerValues(data, id) {
      const answers = Array.isArray(data.answers) ? data.answers : [];
      const answer = answers.find(item => item.id === id);
      const custom = answer && typeof answer.custom === 'string' ? answer.custom.trim() : '';
      const selected = answer && Array.isArray(answer.selected) ? answer.selected : [];
      return custom === '' ? selected.slice() : selected.concat(custom);
    }

    /**
     * The marker that opens the answer line.
     *
     * A checked circle, the same weight as the app's other line icons, reading as
     * "this is what was answered". Decorative: the "用户回答：" label beside it
     * carries the meaning, so it stays hidden from screen readers.
     */
    function AnswerIcon() {
      return h('svg', {
        'data-dsh-answer-icon': '', width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
      },
        h('circle', { cx: 8, cy: 8, r: 6.2 }),
        h('path', { d: 'M5.3 8.2l1.9 1.9 3.5-3.7' }));
    }

    /**
     * The marker that opens the question line: a speech bubble, the same weight
     * as the answer's check. Decorative — the "询问用户：" label beside it
     * carries the meaning.
     */
    function AskIcon() {
      return h('svg', {
        'data-dsh-answer-ask-icon': '', width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
      },
        h('rect', { x: 2.2, y: 3.2, width: 11.6, height: 8.2, rx: 2 }),
        h('path', { d: 'M5.6 11.4 4 13.4v-2' }),
        h('circle', { cx: 5.6, cy: 7.3, r: .7, fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: 8, cy: 7.3, r: .7, fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: 10.4, cy: 7.3, r: .7, fill: 'currentColor', stroke: 'none' }));
    }

    function QuestionPair({ data, question, t }) {
      const values = answerValues(data, question.id);
      /* Both lines read the same way: an icon, "标签：", then the text itself. */
      const prompt = question.question || question.header || '';
      return h('div', { 'data-dsh-answer-item': '' },
        prompt !== '' && h('div', { 'data-dsh-answer-question': '' },
          h(AskIcon),
          h('span', { 'data-dsh-answer-label': '' }, t('askLabel')),
          h('span', null, prompt)),
        h('div', { 'data-dsh-answer-value': '' },
          h(AnswerIcon),
          h('span', { 'data-dsh-answer-label': '' }, t('answerLabel')),
          h('span', null, values.length === 0 ? t('skipped') : values.join('、'))));
    }

    /**
     * The question-and-answer card for one recorded exchange.
     *
     * The exchange belongs to the step that asked it, so the card is hosted in
     * that step's detail area once it appears. It is a transcript message, not a
     * fixed panel: after the step moves on it returns to its own place in the
     * flow and scrolls away with the rest of the record.
     */
    function AnswerInlineView({ node, t }) {
      const data = node && node.data;
      const anchorRef = React.useRef(null);
      const hostRef = React.useRef(null);
      const triedRef = React.useRef(false);
      const [host, setHost] = React.useState(null);

      React.useEffect(() => {
        const attach = () => {
          if (triedRef.current) return;
          const anchor = anchorRef.current;
          if (anchor === null) return;
          const scope = anchor.closest('[data-chat-turn]');
          if (scope === null) return;
          const detail = scope.querySelector('[data-dsh-todo-detail]');
          if (detail === null) return;
          const container = document.createElement('div');
          container.setAttribute('data-dsh-answer-host', '');
          detail.append(container);
          hostRef.current = container;
          triedRef.current = true;
          setHost(container);
        };
        const watchdog = () => {
          if (hostRef.current !== null && !hostRef.current.isConnected) {
            hostRef.current = null;
            setHost(null);
          }
        };
        const timer = setInterval(() => { attach(); watchdog(); }, 500);
        attach();
        return () => {
          clearInterval(timer);
          hostRef.current?.remove();
          hostRef.current = null;
        };
      }, []);

      if (!data) return null;
      const questions = Array.isArray(data.questions) ? data.questions : [];
      const card = h('section', { 'data-dsh-answer-inline': '', 'aria-label': t('ariaLabel') },
        h('style', null, STYLE),
        h('div', { 'data-dsh-answer-card': '' },
          questions.length === 0
            ? h('p', { 'data-dsh-answer-item': '', style: { margin: 0 } }, data.text || '')
            : questions.map(question => h(QuestionPair, { key: question.id, data, question, t }))));
      return h(React.Fragment, null,
        h('span', { ref: anchorRef, hidden: true, 'aria-hidden': 'true' }),
        host === null ? card : createPortal(card, host));
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => {
          const disposers = [];
          disposers.push(ctx.locale.register(NS, 'zh', {
            askLabel: '询问用户：',
            answerLabel: '用户回答：',
            skipped: '（跳过）',
            ariaLabel: '询问用户与回答',
          }));
          disposers.push(ctx.locale.register(NS, 'en', {
            askLabel: 'Asked the user: ',
            answerLabel: 'Answer: ',
            skipped: '(skipped)',
            ariaLabel: 'Question asked and the answer',
          }));
          return () => { for (const dispose of disposers.reverse()) dispose(); };
        }, 'answer-inline: locales');

        ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({
          name: 'conversation.chat.node', key: 'question-reply', priority: -1, locale: NS,
        }, AnswerInlineView));
      },
    };
  },
});
