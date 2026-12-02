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
  display: none;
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
[data-dsh-header-project][data-dsh-hp-noimg] [data-dsh-hp-icon] img { display: none; }
[data-dsh-header-project][data-dsh-hp-noimg] [data-dsh-hp-letter] { display: inline-flex; }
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
`;

    /** Deterministic tile colour from a string key (matches sidebar project tiles' spirit). */
    function tileColour(key) {
      let hash = 0;
      const text = String(key || '');
      for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) | 0;
      const hue = Math.abs(hash) % 360;
      return `hsl(${hue} 42% 42%)`;
    }

    function initialOf(label) {
      const text = String(label || '').trim();
      return text === '' ? '?' : Array.from(text)[0];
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

    /** Header title replacement: project icon + project name for one Session crumb. */
    function ProjectTitle({ lineageSessionId, displayTitle, useWorkspaces }) {
      const workspaces = useWorkspaces(snapshot => snapshot);
      const workspace = workspaceForSession(workspaces, lineageSessionId);
      const projectPath = (workspace && workspace.path) || '';
      const projectName = (workspace && workspace.title)
        || basename(projectPath)
        || displayTitle
        || String(lineageSessionId);

      const [noimg, setNoimg] = React.useState(false);
      const src = projectPath !== ''
        ? hostUrl(PROJECT_ICON_ROUTE, `path=${encodeURIComponent(projectPath)}`)
        : hostUrl(SESSION_ICON_ROUTE, `session=${encodeURIComponent(String(lineageSessionId))}`);

      return h('span', {
        'data-dsh-header-project': '',
        'data-dsh-hp-noimg': noimg ? '' : undefined,
        title: projectPath || projectName,
      },
      h('span', { 'data-dsh-hp-icon': '' },
        h('img', {
          alt: '',
          src,
          draggable: false,
          onError: () => { setNoimg(true); },
        }),
        h('span', {
          'data-dsh-hp-letter': '',
          style: noimg ? { background: tileColour(projectPath || projectName) } : undefined,
        }, initialOf(projectName))),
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

        ctx.slots.inject('conversation.session.header.lineage', () => ctx.slots.register({
          name: 'conversation.session.header.lineage', priority: -1, locale: NS,
        }, ProjectTitle));
      },
    };
  },
});
