window.__ModuleLoader__.load({
  id: '@local/dsh-header-project',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const NS = 'header-project';

    // The project-icon routes are served by the bundled dsh-project-icons plugin
    // (host half) over the authenticated /api Fetch channel.
    const SESSION_ICON_ROUTE = '/api/session-icon';
    const PROJECT_ICON_ROUTE = '/api/project-icon';
    const hostUrl = (pathname, query) => `${window.location.origin}${pathname}?${query}`;

    /**
     * The DeepSeek mark for chat areas that are not projects, as an alpha-only PNG
     * so one asset paints in the brand blue on either theme. Kept identical to
     * `@local/dsh-project-icons` so the header and the sidebar draw the same mark.
     */
    const BRAND_MARK = 'data:image/png;base64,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';

    /** DSH's own general area: `<Documents>/deepseek-harness/default-workspace`. */
    const DEFAULT_WORKSPACE_TITLE = 'default-workspace';
    const DEFAULT_WORKSPACE_SUFFIX = '/deepseek-harness/default-workspace';

    /**
     * Workspaces that carried general chats before the built-in area existed.
     * DSH cannot move a Session between Workspaces, so their rows keep the mark
     * while those Workspaces still exist.
     */
    const LEGACY_CHAT_PATHS = Object.freeze(['/Documents/Chat-General', '/Documents/Chat']);
    const LEGACY_CHAT_TITLES = Object.freeze(['通用对话', '无项目']);

    /** Sidebar palette, so a letter tile keeps its colour between list and header. */
    const TILE_HUES = Object.freeze([210, 160, 45, 340, 265, 20]);

    // Hide the shipped current-crumb text so only our project icon + name shows.
    // `.crumbCurrent` appears only on the current Session breadcrumb title.
    const STYLE = `
[data-conversation-header-leading] [class*="crumbCurrent"],
[class*="titleRow"] [class*="crumbCurrent"] {
  display: none !important;
}
[data-dsh-header-project] {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: 260px;
  vertical-align: middle;
}
[data-dsh-header-project] [data-dsh-hp-icon] {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: 4px;
  overflow: hidden;
  background: transparent;
}
[data-dsh-header-project] [data-dsh-hp-icon] img {
  width: 16px;
  height: 16px;
  object-fit: contain;
  display: block;
}
[data-dsh-header-project] [data-dsh-hp-letter] {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  box-sizing: border-box;
  border-radius: 4px;
  font-size: 10px;
  font-weight: 600;
  line-height: 1;
  color: #fff;
  text-transform: uppercase;
}
/* The sidebar paints chat areas with the brand mark instead of a letter tile;
   the header does the same, so one project reads the same in both places. */
[data-dsh-header-project][data-dsh-hp-brand] [data-dsh-hp-icon] {
  border-radius: 0;
  background-color: #5686fe;
  -webkit-mask-image: url("${BRAND_MARK}");
  -webkit-mask-size: contain;
  -webkit-mask-position: center;
  -webkit-mask-repeat: no-repeat;
  mask-image: url("${BRAND_MARK}");
  mask-size: contain;
  mask-position: center;
  mask-repeat: no-repeat;
}
[data-dsh-header-project] [data-dsh-hp-name] {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
  line-height: 20px;
  font-weight: 500;
  color: var(--dsw-alias-label-primary);
}
/* Reading position of the conversation, e.g. 2/20: the turn in view over the
   Session's turns, with an arrow on each side to step through them. A quiet
   pill, so it reads as a marker rather than as a row of buttons. */
[data-dsh-turn-position] {
  display: inline-flex;
  align-items: center;
  gap: 1px;
  flex: none;
  padding: 1px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  user-select: none;
}
[data-dsh-turn-position] [data-dsh-tp-value] {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 34px;
  padding: 0 2px;
}
[data-dsh-turn-position] [data-dsh-tp-sep] {
  margin-inline: 1px;
  color: var(--dsw-alias-label-tertiary);
}
[data-dsh-turn-position] [data-dsh-tp-total] {
  color: var(--dsw-alias-label-tertiary);
}
[data-dsh-turn-position] [data-dsh-tp-step] {
  display: inline-grid;
  place-items: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  transition: background-color .12s ease-out, color .12s ease-out;
}
[data-dsh-turn-position] [data-dsh-tp-step]:hover:enabled {
  background: var(--dsw-alias-button-floating-hover, var(--dsw-alias-bg-overlay));
  color: var(--dsw-alias-label-primary);
}
[data-dsh-turn-position] [data-dsh-tp-step]:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary));
  outline-offset: 1px;
}
[data-dsh-turn-position] [data-dsh-tp-step]:disabled {
  opacity: .38;
  cursor: default;
}
`;

    /** A stored path without trailing separators or platform spelling. */
    const normalisePath = value => (typeof value === 'string'
      ? value.replace(/\\/g, '/').replace(/\/+$/, '')
      : '');

    /**
     * Whether a directory is the general area or one of its predecessor areas.
     * @param path - a Workspace path or Session cwd.
     * @returns true for the general-conversation directories.
     */
    function isChatPath(path) {
      const normalized = normalisePath(path);
      if (normalized === '') return false;
      return normalized.endsWith(DEFAULT_WORKSPACE_SUFFIX)
        || LEGACY_CHAT_PATHS.some(suffix => normalized.endsWith(suffix));
    }

    /**
     * Whether a Workspace still carries DSH's automatic general-area title, which
     * DSH replaces with its own translated name. A renamed Workspace keeps its name,
     * matching the sidebar's own display rule.
     * @param workspace - the Workspace owning the current Session.
     */
    function isDefaultWorkspace(workspace) {
      return workspace !== undefined && workspace.title === DEFAULT_WORKSPACE_TITLE;
    }

    /**
     * Whether a Workspace is a chat area rather than a project.
     * @param workspace - the Workspace owning the current Session.
     */
    function isChatWorkspace(workspace) {
      return workspace !== undefined
        && ((typeof workspace.title === 'string'
          && (workspace.title === DEFAULT_WORKSPACE_TITLE || LEGACY_CHAT_TITLES.includes(workspace.title)))
          || isChatPath(workspace.path));
    }

    /** A stable tile colour for one project, exactly as the sidebar computes it. */
    function tileColour(key) {
      const text = typeof key === 'string' && key !== '' ? key : '?';
      let hash = 0;
      for (let i = 0; i < text.length; i += 1) {
        hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
      }
      return `hsl(${TILE_HUES[hash % TILE_HUES.length]} 42% 48%)`;
    }

    /** The letter colour that reads against a given tile background. */
    function readableOn(bg) {
      const match = /^hsl\(\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*\)$/.exec(String(bg));
      if (match === null) return 'var(--dsw-alias-label-primary)';
      const hue = Number(match[1]);
      return Number(match[3]) <= 55
        ? `hsl(${hue} 75% 88%)`
        : `hsl(${hue} 70% 22%)`;
    }

    /** First character of a project name, used when it has no icon. */
    function initialOf(label) {
      const text = String(label || '').trim();
      return text === '' ? '?' : Array.from(text)[0].toUpperCase();
    }

    function basename(pathValue) {
      const trimmed = String(pathValue || '').replace(/[/\\]+$/, '');
      const index = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
      return trimmed.slice(index + 1);
    }

    function workspaceForSession(workspaces, sessionId) {
      const items = workspaces && Array.isArray(workspaces.items) ? workspaces.items : [];
      return items.find(item => Array.isArray(item.sessionIds) && item.sessionIds.includes(sessionId));
    }

    /** The transcript scroller of the conversation this header belongs to. */
    function transcriptScroller(seat) {
      const panel = typeof seat?.closest === 'function' ? seat.closest('[data-slot="main.conversation"]') : null;
      const boxes = (panel ?? document).querySelectorAll('[data-conversation-scroll]');
      for (const box of boxes) {
        if (box instanceof HTMLElement && box.offsetParent !== null) return box;
      }
      return boxes[0] ?? null;
    }

    /**
     * The turn being read in the transcript.
     *
     * Every transcript row carries `data-chat-turn`. The top row in view names
     * the turn being read while the reader is above the end; once the transcript
     * is at its end — following the newest output, or too short to scroll — the
     * lowest visible turn is the one being read, which is also how the
     * one-turn-at-a-time pager reports itself. Rows without a size (a hidden
     * turn, a spacer) are skipped, and with nothing measurable the newest turn
     * is reported so a fresh Session reads as N/N.
     * @param scroller - the conversation's transcript scroller.
     * @param fallback - the turn to report when nothing is measurable.
     * @returns the 1-based turn number currently being read.
     */
    function turnInView(scroller, fallback) {
      if (scroller === null) return fallback;
      const anchor = scroller.getBoundingClientRect().top + 8;
      const overflow = scroller.scrollHeight - scroller.clientHeight;
      const atEnd = overflow <= 4 || overflow - scroller.scrollTop <= 4;
      let first = 0;
      let lowest = 0;
      for (const row of scroller.querySelectorAll('[data-chat-turn]')) {
        const turn = Number(row.dataset.chatTurn);
        if (!Number.isInteger(turn) || turn <= 0) continue;
        const rect = row.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;
        lowest = turn;
        if (first === 0 && rect.bottom > anchor) {
          first = turn;
          if (!atEnd) return turn;
        }
      }
      if (atEnd) return lowest || fallback;
      return first || lowest || fallback;
    }

    /**
     * Show one turn of the transcript.
     *
     * The one-turn pager owns the transcript while it is active and hides every
     * other turn, so it is asked first through its own navigation event; the
     * event carries the turn so a jump to either end lands in one step instead of
     * replaying every page in between. Without a pager the target turn's first row
     * is scrolled to the top — the same anchor the counter measures from — and a
     * turn that is not rendered at all falls back to the transcript's end.
     * @param scroller - the conversation's transcript scroller.
     * @param turn - the 1-based turn to show.
     * @param direction - -1 when moving towards the first turn, 1 towards the last.
     */
    function showTurn(scroller, turn, direction) {
      if (scroller === null) return;
      scroller.dispatchEvent(new CustomEvent('dsh-turn-navigate', { detail: { direction, turn } }));
      const rows = scroller.querySelectorAll(`[data-chat-turn="${turn}"]`);
      if (rows.length === 0) {
        scroller.scrollTo({ top: direction < 0 ? 0 : scroller.scrollHeight, behavior: 'smooth' });
        return;
      }
      for (const row of rows) {
        const rect = row.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;
        const top = rect.top - scroller.getBoundingClientRect().top + scroller.scrollTop - 8;
        scroller.scrollTo({ top, behavior: 'smooth' });
        return;
      }
      /* Rows exist but are hidden: a pager is showing one turn at a time and has
         already been asked to move, so there is nothing to scroll here. */
    }

    /** The chevron that points the way a step button moves. */
    function ChevronIcon({ direction }) {
      return h('svg', {
        width: 12, height: 12, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
      h('path', { d: direction < 0 ? 'M10 3.2 5.2 8l4.8 4.8' : 'M6 3.2 10.8 8 6 12.8' }));
    }

    /**
     * Reading position in the header: "2/20", the turn in view over the Session's
     * turns, with arrows that step through them.
     *
     * The total comes from the Chat timeline, which the Chat view owns; the turn
     * in view is measured from the transcript's own rows because scrolling and
     * paging live in that DOM, not in the store. Measurements are throttled and
     * only scheduled while the header is mounted.
     */
    function TurnPosition({ useChat, sessionId, t }) {
      const total = useChat(snapshot => snapshot.timeline?.turnOrder?.length ?? 0);
      const [current, setCurrent] = React.useState(0);
      const seat = React.useRef(null);
      const pending = React.useRef(0);
      React.useEffect(() => () => window.clearTimeout(pending.current), []);

      React.useEffect(() => {
        if (total === 0) {
          setCurrent(0);
          return undefined;
        }
        let frame = 0;
        let stamped = 0;
        const measure = () => {
          frame = 0;
          const now = window.performance.now();
          if (now - stamped < 80) return;
          stamped = now;
          setCurrent(turnInView(transcriptScroller(seat.current), total));
        };
        const schedule = () => {
          if (frame === 0) frame = window.requestAnimationFrame(measure);
        };
        schedule();
        const observer = new MutationObserver(schedule);
        observer.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['data-chat-turn', 'data-dsh-turn-hidden'],
        });
        window.addEventListener('scroll', schedule, true);
        window.addEventListener('resize', schedule);
        return () => {
          observer.disconnect();
          window.removeEventListener('scroll', schedule, true);
          window.removeEventListener('resize', schedule);
          if (frame !== 0) window.cancelAnimationFrame(frame);
        };
      }, [total, sessionId]);

      if (total === 0) return null;
      /* Until the transcript is measured, the newest turn is the reading
         position: a Session opened normally sits at its end. */
      const shown = current > 0 ? Math.min(current, total) : total;
      const show = (turn, direction) => showTurn(transcriptScroller(seat.current), turn, direction);
      /* One click steps one turn, two clicks leap to that end, so a single click
         waits out the double-click window before it moves. Keyboard activation
         (detail 0) is never a double click and moves at once. */
      const press = (event, direction) => {
        if (event.detail > 1) return;
        window.clearTimeout(pending.current);
        const target = Math.min(Math.max(shown + direction, 1), total);
        if (target === shown) return;
        if (event.detail === 0) {
          show(target, direction);
          return;
        }
        pending.current = window.setTimeout(() => show(target, direction), 240);
      };
      const leap = direction => {
        window.clearTimeout(pending.current);
        const target = direction < 0 ? 1 : total;
        if (target !== shown) show(target, direction);
      };
      return h('span', {
        ref: seat,
        'data-dsh-turn-position': '',
        role: 'group',
        'aria-label': t('turnPositionLabel', { current: String(shown), total: String(total) }),
      },
      h('button', {
        type: 'button', 'data-dsh-tp-step': 'previous', disabled: shown <= 1,
        'aria-label': t('turnPrevious'),
        onClick: event => press(event, -1),
        onDoubleClick: () => leap(-1),
      }, h(ChevronIcon, { direction: -1 })),
      h('span', { 'data-dsh-tp-value': '' },
        h('span', { 'data-dsh-tp-current': '' }, String(shown)),
        h('span', { 'data-dsh-tp-sep': '', 'aria-hidden': true }, '/'),
        h('span', { 'data-dsh-tp-total': '' }, String(total))),
      h('button', {
        type: 'button', 'data-dsh-tp-step': 'next', disabled: shown >= total,
        'aria-label': t('turnNext'),
        onClick: event => press(event, 1),
        onDoubleClick: () => leap(1),
      }, h(ChevronIcon, { direction: 1 })));
    }

    /** Header title replacement: project icon + project name for one Session crumb. */
    function ProjectTitle({ lineageSessionId, displayTitle, useWorkspaces, t }) {
      const workspaces = useWorkspaces(snapshot => snapshot);
      const workspace = workspaceForSession(workspaces, lineageSessionId);
      const projectPath = (workspace && workspace.path) || '';

      // Chat areas are not projects: the header mirrors the sidebar's DeepSeek mark,
      // and only once the Workspace list has arrived is a Session outside every
      // Workspace read as DSH's own "no project" case.
      const settled = Boolean(workspaces) && workspaces.phase === 'ready';
      const branded = isChatWorkspace(workspace) || isChatPath(projectPath) || (settled && workspace === undefined);

      const localised = typeof t === 'function' ? t('defaultWorkspace') : '';
      const defaultName = localised !== '' && localised !== 'defaultWorkspace' ? localised : '默认工作区';
      const projectName = isDefaultWorkspace(workspace)
        ? defaultName
        : (workspace && workspace.title) || basename(projectPath) || displayTitle || String(lineageSessionId);

      const [noimg, setNoimg] = React.useState(false);
      const src = projectPath !== ''
        ? hostUrl(PROJECT_ICON_ROUTE, `path=${encodeURIComponent(projectPath)}`)
        : hostUrl(SESSION_ICON_ROUTE, `session=${encodeURIComponent(String(lineageSessionId))}`);
      const tile = tileColour(projectPath || projectName);
      const showLetter = !branded && noimg;

      return h('span', {
        'data-dsh-header-project': '',
        'data-dsh-hp-brand': branded ? '' : undefined,
        title: projectPath || projectName,
      },
      h('span', { 'data-dsh-hp-icon': '' },
        !branded && !noimg && h('img', {
          alt: '',
          src,
          draggable: false,
          onError: () => { setNoimg(true); },
        }),
        showLetter ? h('span', {
          'data-dsh-hp-letter': '',
          style: { background: tile, color: readableOn(tile) },
        }, initialOf(projectName)) : null),
      h('span', { 'data-dsh-hp-name': '' }, projectName));
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => {
          const style = document.createElement('style');
          style.dataset.plugin = '@local/dsh-header-project';
          style.textContent = STYLE;
          document.head.append(style);
          return () => { style.remove(); };
        }, 'header-project: styles');

        ctx.effect(() => ctx.locale.register(NS, {
          zh: {
            defaultWorkspace: '默认工作区',
            turnPositionLabel: '第 {current} 个对话，共 {total} 个',
            turnPrevious: '上一个对话',
            turnNext: '下一个对话',
          },
          en: {
            defaultWorkspace: 'Default workspace',
            turnPositionLabel: 'Turn {current} of {total}',
            turnPrevious: 'Previous turn',
            turnNext: 'Next turn',
          },
        }), 'header-project: locale');

        ctx.slots.inject('conversation.session.header.lineage', () => ctx.slots.register({
          name: 'conversation.session.header.lineage', priority: -1, locale: NS,
        }, ProjectTitle));

        ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
          name: 'conversation.session.header.actions', id: 'turn-position', order: -5, locale: NS,
        }, TurnPosition));
      },
    };
  },
});
