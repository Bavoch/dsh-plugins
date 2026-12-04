window.__ModuleLoader__.load({
  id: '@local/dsh-turn-diff',
  factory() {
    const NS = 'turn-diff';
    const STYLE = `
[data-dsh-turn-diff-seat]:empty { display: none; }
[data-dsh-turn-diff] {
  display: inline-flex;
  align-items: baseline;
  gap: 10px;
  font-size: 12px;
  line-height: 16px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
[data-dsh-turn-diff-add] { color: var(--dsw-alias-state-success-primary); font-weight: 600; }
[data-dsh-turn-diff-del] { color: var(--dsw-alias-state-error-primary); font-weight: 600; }
[data-dsh-turn-diff-none] { color: var(--dsw-alias-label-caption, var(--dsw-alias-label-secondary)); }
`;

    function renderBadge(seat, stats, t) {
      // The title plugin owns the seat and the clock. Only manage the seat's contents.
      const known = stats != null && [stats.added, stats.deleted, stats.total].every(value => Number.isFinite(value) && value >= 0);
      const hasLines = known && (stats.added > 0 || stats.deleted > 0);
      const removed = known && Number.isSafeInteger(stats.removedBundles) && stats.removedBundles > 0;
      if (!known || (!hasLines && !removed && stats.total === 0)) { seat.replaceChildren(); return; }
      const text = hasLines ? `+${stats.added} -${stats.deleted}`
        : removed ? t('removed', { count: stats.removedBundles }) : t('files', { count: stats.total });
      if (seat.firstElementChild?.dataset.dshTurnDiff === text) return;
      const badge = document.createElement('span');
      badge.dataset.dshTurnDiff = text;
      const labels = hasLines
        ? [['data-dsh-turn-diff-add', `+${stats.added}`], ['data-dsh-turn-diff-del', `-${stats.deleted}`]]
        : [['data-dsh-turn-diff-none', text]];
      for (const [attribute, label] of labels) {
        const span = document.createElement('span');
        span.setAttribute(attribute, '');
        span.textContent = label;
        badge.append(span);
      }
      seat.replaceChildren(badge);
    }

    function watchSeats(ctx) {
      const cache = new Map();
      const lifetime = new AbortController();
      let polling = false;
      const tick = async () => {
        if (polling || lifetime.signal.aborted) return;
        polling = true;
        try {
          const seats = [...document.querySelectorAll('[data-dsh-turn-diff-seat]')];
          const current = new Set(seats.map(seat => `${seat.dataset.sessionId}:${seat.dataset.turn}`));
          for (const key of cache.keys()) if (!current.has(key)) cache.delete(key);
          const t = ctx.locale.bind(NS);
          for (const seat of seats) {
            if (lifetime.signal.aborted) break;
            const { sessionId, turn: number } = seat.dataset;
            const turn = Number(number);
            if (!sessionId || !Number.isSafeInteger(turn) || turn < 1 || !seat.parentElement?.getClientRects().length) continue;
            const key = `${sessionId}:${turn}`;
            const settled = seat.hasAttribute('data-settled');
            let entry = cache.get(key);
            if (entry?.settled !== settled || Date.now() >= entry.expires) {
              try {
                const response = await fetch('/api/dsh-turn-diff', {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({ sessionId, turn }),
                  signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(5000)]),
                });
                if (response.ok) {
                  const { stats } = await response.json();
                  entry = { stats, settled, expires: Date.now() + (settled ? 5000 : 800) };
                  cache.set(key, entry);
                }
              } catch {
                // Keep the last result during a temporary connection failure.
              }
            }
            if (entry && !lifetime.signal.aborted && seat.isConnected
              && seat.dataset.sessionId === sessionId && seat.dataset.turn === number) renderBadge(seat, entry.stats, t);
          }
        } finally {
          polling = false;
        }
      };
      const timer = setInterval(() => { void tick(); }, 900);
      void tick();
      return () => {
        lifetime.abort();
        clearInterval(timer);
        for (const badge of document.querySelectorAll('[data-dsh-turn-diff-seat] > [data-dsh-turn-diff]')) badge.remove();
        cache.clear();
      };
    }

    return {
      inject: ['locale'],
      apply(ctx) {
        ctx.effect(() => {
          const style = document.createElement('style');
          style.dataset.plugin = '@local/dsh-turn-diff';
          style.textContent = STYLE;
          document.head.append(style);
          return () => style.remove();
        }, 'turn-diff: styles');

        ctx.effect(() => {
          const zh = ctx.locale.register(NS, 'zh', { files: '修改 {count} 个文件', removed: '移除 {count} 个插件' });
          const en = ctx.locale.register(NS, 'en', { files: '{count} files changed', removed: '{count} plugins removed' });
          return () => { en(); zh(); };
        }, 'turn-diff: locales');

        ctx.effect(() => watchSeats(ctx), 'turn-diff: live badges');
      },
    };
  },
});
