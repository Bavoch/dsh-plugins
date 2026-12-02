window.__ModuleLoader__.load({
  id: '@local/dsh-answer-inline',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const NS = 'answer-inline';

    const STYLE = `
[data-dsh-answer-inline] {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-width: var(--dsh-chat-content-width, 748px);
  color: var(--dsw-alias-label-primary);
  font-size: var(--dsh-content-font-size, 14px);
  line-height: calc(24px + var(--dsh-content-font-delta, 0px));
  overflow-wrap: anywhere;
  white-space: normal;
}
[data-dsh-answer-inline] [data-dsh-answer-item] {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
[data-dsh-answer-inline] [data-dsh-answer-question] {
  color: var(--dsw-alias-label-secondary);
  font-size: var(--dsh-content-font-size-secondary, 13px);
  line-height: 1.5;
}
[data-dsh-answer-inline] [data-dsh-answer-label] {
  color: var(--dsw-alias-label-tertiary);
  margin-inline-end: 4px;
}
[data-dsh-answer-inline] [data-dsh-answer-value] {
  color: var(--dsw-alias-label-primary);
}
`;

    /** Answer values of one question: selected labels then a non-blank custom answer. */
    function answerValues(data, id) {
      const answers = Array.isArray(data.answers) ? data.answers : [];
      const answer = answers.find(item => item.id === id);
      const custom = answer && typeof answer.custom === 'string' ? answer.custom.trim() : '';
      const selected = answer && Array.isArray(answer.selected) ? answer.selected : [];
      return custom === '' ? selected.slice() : selected.concat(custom);
    }

    function QuestionPair({ data, question, t }) {
      const values = answerValues(data, question.id);
      const heading = question.header && question.header !== question.question
        ? question.header + ' — ' + question.question
        : question.question;
      return h('div', { 'data-dsh-answer-item': '' },
        h('div', { 'data-dsh-answer-question': '' }, heading),
        h('div', { 'data-dsh-answer-value': '' },
          h('span', { 'data-dsh-answer-label': '' }, t('answerLabel')),
          values.length === 0 ? t('skipped') : values.join('、')));
    }

    function AnswerInlineView({ node, t }) {
      const data = node && node.data;
      if (!data) return null;
      const questions = Array.isArray(data.questions) ? data.questions : [];
      return h('section', { 'data-dsh-answer-inline': '', 'aria-label': t('ariaLabel') },
        h('style', null, STYLE),
        questions.length === 0
          ? h('p', { 'data-dsh-answer-item': '', style: { margin: 0 } }, data.text || '')
          : questions.map(question => h(QuestionPair, { key: question.id, data, question, t })));
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => {
          const disposers = [];
          disposers.push(ctx.locale.register(NS, 'zh', {
            answerLabel: '用户回答：',
            skipped: '（跳过）',
            ariaLabel: '用户对问题的回答',
          }));
          disposers.push(ctx.locale.register(NS, 'en', {
            answerLabel: 'Answer: ',
            skipped: '(skipped)',
            ariaLabel: 'User answer to the question',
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
