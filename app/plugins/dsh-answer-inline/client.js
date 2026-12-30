window.__ModuleLoader__.load({
  id: '@local/dsh-answer-inline',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const NS = 'answer-inline';

    function AnswerInlineView({ node, t }) {
      const data = node?.data;
      if (!data) return null;
      const answers = new Map((data.answers ?? []).map(answer => [answer.id, answer]));
      const parts = (data.questions ?? []).map(question => {
        const answer = answers.get(question.id);
        const selected = (answer?.selected ?? []).filter(value => typeof value === 'string')
          .map(value => value.replace(/\s*[(（](?:推荐|recommended)[)）]\s*$/iu, '').trim()).filter(Boolean);
        if (answer?.custom?.trim()) selected.push(answer.custom.trim());
        return selected.length ? selected.join(t('listSeparator')) : t('skipped');
      });
      const text = parts.length ? parts.join(t('questionSeparator')) : data.text?.trim();
      const summary = text ? t('answered') + text : t('recorded');
      return h('p', {
        'data-dsh-answer-inline': '', title: summary,
        style: {
          margin: 0, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          color: 'var(--dsw-alias-label-secondary)', fontSize: 'var(--dsh-content-font-size-secondary, 13px)',
          lineHeight: 1.6,
        },
      }, summary);
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => {
          const disposers = [];
          disposers.push(ctx.locale.register(NS, 'zh', {
            answered: '已答复：', recorded: '已答复。',
            skipped: '已跳过', listSeparator: '、', questionSeparator: '，',
          }));
          disposers.push(ctx.locale.register(NS, 'en', {
            answered: 'Answered: ', recorded: 'Reply recorded.',
            skipped: 'Skipped', listSeparator: ', ', questionSeparator: ' · ',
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
