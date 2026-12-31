/**
 * Client half: completes the blank-session Hero's workspace picker with
 *
 * - a "不在项目中工作" entry in the menu, and
 * - the Codex-style clear chip: hovering the workspace chip turns its folder
 *   glyph into an ×, and clicking that × clears the project.
 *
 * "Not working in a project" resolves to DSH's own general directory:
 * `<Documents>/deepseek-harness/default-workspace`, the one the Workspace
 * service prepares on a fresh install. The Host's preparation only runs while
 * its registry is empty, so on an installed registry the same directory is
 * registered through the ordinary create path. Either way no new folder is
 * invented: it is the directory DSH itself uses.
 *
 * That Workspace is deliberately NOT a project: it is filtered out of the menu
 * list, never carries the checkmark, and — while the Session sits in it — the
 * chip is relabelled 不在项目中工作 instead of naming it. It stays stored and
 * usable, reachable only through this affordance.
 *
 * The chip is rendered by the shipped Conversation, so this plugin cannot
 * re-render it. It decorates the live element instead:
 *
 *   - a span is inserted as the chip's first child, exactly where the folder
 *     glyph sits, and a React portal renders the × button into it;
 *   - a stylesheet keeps the × out of layout until the chip is hovered, at
 *     which point the × appears and the glyph is hidden.
 *
 * The × must be its own click target: a pseudo-element cannot receive a click,
 * and letting the whole chip clear would leave the menu unreachable. The button
 * stops propagation on both pointerdown and click so the shipped toggle never
 * sees them.
 *
 * "添加工作区…" drives the Host's directory-picker pick primitive directly, then
 * adopts the picked path (createWorkspace + onPick), matching the shipped owner
 * semantics. The flow hole stays declared by the shipped entry, so the occupant
 * is not reused; the affordance is re-implemented on the same primitives.
 */
window.__ModuleLoader__.load({
  id: '@local/general-session-picker',
  factory(require) {
    const React = require('react');
    const ReactDOM = require('react-dom');
    const h = React.createElement;
    const {
      Menu, Modal, Button,
      IconFolderCloseRegular, IconPlusOutlineRegular, IconCloseOutlineRegular,
    } = require('@deepseek-ai/dsh-client-ui-primitives');

    const NS = 'general-picker';
    const CLONE_GITHUB = '::clone-github';
    const ADD_WORKSPACE = '::add-workspace';
    const NO_PROJECT = '::no-project';

    /** Class of the injected × button; the stylesheet keys on it. */
    const CROSS_CLASS = 'dsh-gsp-chip-clear';
    /** Class of the span the × renders into, placed where the glyph was. */
    const CROSS_HOST_CLASS = 'dsh-gsp-chip-clear-host';
    /** Class of the span carrying the 不在项目中工作 replacement label. */
    const LABEL_HOST_CLASS = 'dsh-gsp-chip-label';
    /** Class of the text span rendered into that host. */
    const LABEL_TEXT_CLASS = 'dsh-gsp-chip-label-text';
    /** Set on the chip while clearing is offered, so CSS can swap the glyph. */
    const CLEAR_ATTR = 'data-gsp-clearable';
    /** Set on the chip while the Session sits in the general Workspace. */
    const NO_PROJECT_ATTR = 'data-gsp-no-project';
    /** Class of the project artwork painted into the chip's glyph slot. */
    const CHIP_ICON_CLASS = 'dsh-gsp-chip-icon';
    /** Set on the chip once that artwork has loaded, so CSS can swap the glyph. */
    const CHIP_ART_ATTR = 'data-gsp-chip-art';
    /** The project-icon route served by the bundled dsh-project-icons plugin. */
    const PROJECT_ICON_ROUTE = '/api/project-icon';

    /** Browse dialog classes. */
    const CSS_BROWSE = 'dsh-gsp-browse';
    const CSS_BROWSE_PATH = 'dsh-gsp-browse-path';
    const CSS_BROWSE_LIST = 'dsh-gsp-browse-list';
    const CSS_BROWSE_ROW = 'dsh-gsp-browse-row';

    /** Title DSH gives the general Workspace it prepares on a fresh install. */
    const DEFAULT_WORKSPACE_TITLE = 'default-workspace';
    /** That Workspace's directory, relative to the account's Documents folder. */
    const DEFAULT_WORKSPACE_DIRECTORY = 'deepseek-harness/default-workspace';

    /** A stored path without trailing separators or platform spelling. */
    const normalisePath = (value) => (typeof value === 'string'
      ? value.replace(/\\/g, '/').replace(/\/+$/, '')
      : '');

    /**
     * DSH's general Workspace, or undefined while it is not registered.
     *
     * The directory is the durable identity: DSH derives the automatic title
     * from it, but a reader may have renamed the row, so the path is checked
     * first and the untouched automatic title second.
     * @param items - Workspace summaries from the live store.
     */
    const generalWorkspace = (items) => items.find(
      (item) => normalisePath(item.path).endsWith(`/${DEFAULT_WORKSPACE_DIRECTORY}`)
        || item.title === DEFAULT_WORKSPACE_TITLE,
    );

    /** The Host route that resolves and prepares DSH's general directory. */
    const GENERAL_ROUTE = '/api/general-workspace';

    /**
     * The absolute directory of DSH's general Workspace, resolved on the Host.
     *
     * The page cannot address the operator's Documents folder, and the desktop
     * Host composes the native picker (whose listing primitive is not served),
     * so the Host resolves and prepares the directory and this only reads the
     * answer. Nothing here creates a folder; the path is DSH's own.
     * @returns the absolute path, or undefined when the Host cannot resolve it.
     */
    const generalWorkspacePath = async () => {
      const response = await fetch(`${window.location.origin}${GENERAL_ROUTE}`, {
        credentials: 'same-origin',
      });
      if (!response.ok) return undefined;
      const value = await response.json();
      return typeof value?.path === 'string' && value.path !== '' ? value.path : undefined;
    };

    /**
     * The chip element inside the hero workspace row.
     * @param anchor - the chip's own ref cell.
     */
    const chipOf = (anchor) => {
      const element = anchor?.current;
      return element instanceof HTMLElement ? element : undefined;
    };

    /**
     * Paint the selected project's own artwork into the chip's glyph slot.
     *
     * The shipped chip draws a generic folder. When the selected Workspace is a
     * real project, the icon served by dsh-project-icons replaces that glyph — but
     * only once it has loaded, so a project without artwork (or a machine without
     * that plugin) keeps the shipped folder instead of an empty slot.
     * @param chip - the hero chip element.
     * @param path - the selected Workspace's directory; undefined restores the glyph.
     */
    function paintChipIcon(chip, path) {
      const existing = chip.querySelector(`.${CHIP_ICON_CLASS}`);
      if (typeof path !== 'string' || path === '') {
        chip.removeAttribute(CHIP_ART_ATTR);
        existing?.remove();
        return;
      }
      let image = existing;
      if (image === null) {
        image = document.createElement('img');
        image.className = CHIP_ICON_CLASS;
        image.alt = '';
        image.draggable = false;
        chip.insertBefore(image, chip.firstChild);
      }
      // Until this project's own image loads, the shipped folder glyph stays.
      chip.removeAttribute(CHIP_ART_ATTR);
      image.dataset.path = path;
      image.onload = () => {
        if (image.dataset.path === path && image.isConnected) chip.setAttribute(CHIP_ART_ATTR, 'true');
      };
      image.onerror = () => {
        if (image.dataset.path !== path) return;
        chip.removeAttribute(CHIP_ART_ATTR);
        image.remove();
      };
      image.src = projectIconUrl(path);
    }

    const projectIconUrl = (path) => `${window.location.origin}${PROJECT_ICON_ROUTE}?path=${encodeURIComponent(path)}`;

    function WorkspaceMenuIcon({ path }) {
      const [loaded, setLoaded] = React.useState(false);
      return h(React.Fragment, null,
        !loaded && h(IconFolderCloseRegular, { size: 16 }),
        path && h('img', {
          src: projectIconUrl(path),
          alt: '',
          draggable: false,
          style: { display: loaded ? 'block' : 'none', width: '100%', height: '100%', objectFit: 'contain' },
          onLoad: () => setLoaded(true),
          onError: () => setLoaded(false),
        }));
    }

    /**
     * Stylesheet. The × is a real, separately clickable node this plugin injects
     * into the chip — a pseudo-element cannot receive its own click, and letting
     * the whole chip clear would make the menu unreachable. So:
     *
     *   - the injected node covers the folder glyph's slot and is hidden;
     *   - hovering the chip shows it and hides the glyph;
     *   - the node carries no hit area until hovering, so a plain chip click
     *     still opens the menu (it lands on the glyph or the label, not here).
     */
    const STYLESHEET = `
.${CROSS_CLASS} {
  flex: none;
  width: 16px;
  height: 16px;
  display: none;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: none;
  border-radius: var(--dsw-radius-xs, 4px);
  background: 0 0;
  color: var(--dsw-alias-label-secondary, currentColor);
  cursor: pointer;
}
.${CROSS_HOST_CLASS} {
  display: none;
  flex: none;
}
[${CLEAR_ATTR}="true"]:hover .${CROSS_HOST_CLASS} {
  display: inline-flex;
}
[${CLEAR_ATTR}="true"]:hover .${CROSS_CLASS} {
  display: inline-flex;
}
/* The chip holds exactly two svgs: the folder glyph, then the chevron. Hide
   only the first — the chevron keeps its place so the chip keeps its width. */
[${CLEAR_ATTR}="true"]:hover > svg:nth-of-type(1) {
  display: none;
}
.${CROSS_CLASS}:hover {
  color: var(--dsw-alias-label-primary, currentColor);
}
/* In the general Workspace the chip must not name it: hide the shipped label
   and show the replacement rendered into .${LABEL_HOST_CLASS}. */
[${NO_PROJECT_ATTR}="true"] > span:not(.${CROSS_HOST_CLASS}):not(.${LABEL_HOST_CLASS}) {
  display: none;
}
.${LABEL_HOST_CLASS} {
  display: inline-flex;
  min-width: 0;
}
.${LABEL_TEXT_CLASS} {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
/* "No project" must read as a default placeholder, not a real project. A real
   project chip shows a normal folder glyph and label; here both are muted — the
   folder glyph and the replacement label drop to the secondary label colour at
   reduced opacity, and the folder glyph is dashed instead of solid — so the
   no-project state is visibly weaker than an actual project directory. */
[${NO_PROJECT_ATTR}="true"] {
  color: var(--dsw-alias-label-secondary, currentColor);
  opacity: 0.72;
}
[${NO_PROJECT_ATTR}="true"] > svg:nth-of-type(1) {
  color: var(--dsw-alias-state-idle-primary, var(--dsw-alias-label-secondary, currentColor));
  stroke-dasharray: 2 1.5;
  opacity: 0.85;
}
/* The chip names the selected project by its own artwork: the image replaces the
   shipped folder glyph once it loads. Until then — no artwork, a failed request,
   or the general Workspace — the folder stays, so the slot never blanks. */
.${CHIP_ICON_CLASS} {
  flex: none;
  display: none;
  width: 16px;
  height: 16px;
  border-radius: 4px;
  object-fit: contain;
}
[${CHIP_ART_ATTR}="true"] > .${CHIP_ICON_CLASS} { display: block; }
[${CHIP_ART_ATTR}="true"] > svg:nth-of-type(1) { display: none; }
/* Hovering a clearable chip swaps the glyph for the ×, so the artwork steps aside. */
[${CLEAR_ATTR}="true"]:hover > .${CHIP_ICON_CLASS} { display: none; }
/* Keep the hover affordance legible even while the chip is muted. */
[${NO_PROJECT_ATTR}="true"]:hover {
  opacity: 0.9;
}
/* In-app browse dialog: a scrollable level listing above the footer. */
.${CSS_BROWSE} {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 340px;
}
.${CSS_BROWSE_PATH} {
  font-size: 12px;
  color: var(--dsw-alias-label-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.${CSS_BROWSE_LIST} {
  display: flex;
  flex-direction: column;
  max-height: 320px;
  overflow-y: auto;
  border: 0.5px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-md, 8px);
}
.${CSS_BROWSE_ROW} {
  width: 100%;
  box-sizing: border-box;
  text-align: left;
  padding: 7px 10px;
  border: none;
  background: 0 0;
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 13px;
  line-height: 22px;
  min-height: 32px;
  display: flex;
  align-items: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
}
.${CSS_BROWSE_ROW}:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.16));
}
.gsp-github { display: grid; gap: 10px; width: min(420px, 78vw); max-height: 65vh; overflow-y: auto; max-width: 100%; min-width: 0; font-size: 13px; }
.gsp-github > * { min-width: 0; }
.gsp-gh-line { display: flex; align-items: center; justify-content: space-between; }
.gsp-gh-line > span, .gsp-gh-path, .gsp-github small { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.gsp-gh-path, .gsp-github [role="alert"] { overflow-wrap: anywhere; }
.gsp-github [role="alert"] { color: var(--dsw-alias-state-error-primary); }
.gsp-github input { padding: 8px 10px; font: inherit; color: inherit; border: 1px solid var(--dsw-alias-border-l2); background: transparent; border-radius: 8px; }
.gsp-github .dsh-gsp-browse-list { max-height: min(34vh, 292px); }
.gsp-github .dsh-gsp-browse-row { flex: none; gap: 10px; }
.gsp-github [aria-pressed="true"] { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-state-business-primary); }
.gsp-gh-modes { display: flex; padding: 3px; border-radius: 10px; background: var(--dsw-alias-interactive-bg-hover); }
.gsp-gh-modes button { flex: 1; padding: 7px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; border: none; border-radius: 7px; cursor: pointer; }
.gsp-gh-modes button[aria-pressed="true"] { background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-weight: 500; box-shadow: 0 1px 3px #0001; }
.gsp-gh-state { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 186px; gap: 12px; text-align: center; padding: 12px; }
.gsp-gh-state strong { font-size: 15px; }
.gsp-gh-note { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.6; }
.gsp-gh-state .gsp-gh-note { max-width: 300px; }
.gsp-github a { color: var(--dsw-alias-state-business-primary); }
.gsp-gh-line { gap: 10px; }
.gsp-gh-line strong { margin-right: auto; overflow: hidden; text-overflow: ellipsis; }
.gsp-gh-name { flex: 1; text-align: start; overflow: hidden; text-overflow: ellipsis; }
`;

    async function github(data, signal) {
      const response = await fetch('/api/general-workspace/github', {
        method: 'POST', credentials: 'same-origin', signal,
        headers: { 'content-type': 'application/json', 'x-gsp-github': '1' },
        body: JSON.stringify(data),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result) throw new Error(result?.error || 'network');
      return result;
    }

    function GitHubPicker({ t, chooseFolder, openWorkspace, onClose, browsing }) {
      const [mode, setMode] = React.useState('mine');
      const [account, setAccount] = React.useState(null);
      const [phase, setPhase] = React.useState('list');
      const [accountError, setAccountError] = React.useState('');
      const [filter, setFilter] = React.useState('');
      const [repo, select] = React.useState('');
      const [address, setAddress] = React.useState('');
      const [parent, setParent] = React.useState('');
      const [cloned, setCloned] = React.useState('');
      const [error, setError] = React.useState('');
      const [busy, setBusy] = React.useState(false);
      const request = React.useRef(null);
      const lock = React.useRef(false);
      const mine = mode === 'mine';
      const frozen = busy || Boolean(cloned);

      async function load(action) {
        if (lock.current) return;
        request.current?.abort();
        const controller = new AbortController();
        request.current = controller;
        setPhase(action);
        setAccountError('');
        setError('');
        try {
          const next = await github({ action }, controller.signal);
          if (controller.signal.aborted) return;
          setAccount(next);
          select(prev => next.repos.some(item => item.name === prev) ? prev : '');
        } catch (reason) {
          if (!controller.signal.aborted) setAccountError(reason.message);
        } finally {
          if (!controller.signal.aborted) setPhase('');
        }
      }
      React.useEffect(() => {
        void load('list');
        return () => request.current?.abort();
      }, []);

      const visible = account?.repos.filter(item => item.name.toLowerCase().includes(filter.trim().toLowerCase()));
      const match = /^(?:https:\/\/github\.com\/|git@github\.com:)?([a-z0-9-]+\/[a-z0-9_.-]+)\/?$/i.exec(address.trim());
      const name = mine ? repo : match?.[1].replace(/\.git$/i, '');
      const destination = parent && name ? parent.replace(/[\\/]+$/, '') + (parent.includes('\\') ? '\\' : '/') + name.split('/')[1] : '';
      const clone = async () => {
        if (lock.current || !destination) return;
        lock.current = true;
        setBusy(true);
        setError('');
        let folder = cloned;
        try {
          if (!folder) {
            const result = await github({ action: 'clone', login: account?.login, parent,
              ...(mine ? { repo } : { address: address.trim() }) });
            folder = result.path;
            setCloned(folder);
          }
          await openWorkspace(folder);
          onClose();
        } catch (reason) {
          setError(folder ? 'workspace' : reason.message);
        } finally {
          lock.current = false;
          setBusy(false);
        }
      };
      const message = code => t('gh.' + (['tools', 'manager', 'changed', 'invalid', 'folder', 'exists', 'cloneFailed',
        'workspace', 'denied', 'access', 'limit', 'timeout', 'connectFailed', 'expired', 'space'].includes(code) ? code : 'network'));
      const button = (key, onClick, variant = 'outline', disabled = false) =>
        h(Button, { variant, size: 'sm', onClick, disabled }, t(key));
      const signIn = () => void load('connect');
      const refresh = () => void load('list');
      const connectButton = account?.canConnect === false || accountError === 'manager'
        ? h('a', { href: 'https://github.com/git-ecosystem/git-credential-manager/blob/main/docs/install.md',
          target: '_blank', rel: 'noopener noreferrer' }, t('gh.installManager'))
        : button(account?.expired || accountError === 'expired' ? 'gh.reconnect' : 'gh.connect', signIn, 'primary', frozen);
      const showDirectory = !mine || Boolean(account?.login && !phase && !accountError);
      const note = text => h('span', { className: 'gsp-gh-note' }, text);
      const state = (title, hint, ...actions) => h('div', { className: 'gsp-gh-state', role: 'status' },
        h('strong', null, title), hint && note(hint), ...actions);
      const accountView = () => {
        if (phase === 'connect') return state(t('gh.authorize'), t('gh.authorizeHint'));
        if (phase) return state(t('gh.loading'));
        if (accountError) return state(message(accountError), null,
          accountError === 'tools' && h('a', { href: 'https://git-scm.com/downloads', target: '_blank', rel: 'noopener noreferrer' }, t('gh.installGit')),
          ['expired', 'manager', 'connectFailed', 'access', 'timeout'].includes(accountError) && connectButton,
          button('gh.retry', refresh));
        if (!account?.login) return state(t(account?.expired ? 'gh.expired' : 'gh.welcome'),
          t(account?.canConnect ? 'gh.privacy' : 'gh.manager'), connectButton,
          button('gh.public', () => setMode('url'), 'ghost'));
        return h(React.Fragment, null,
          h('div', { className: 'gsp-gh-line' },
            h('strong', null, '@' + account.login), note(visible.length + ' / ' + account.repos.length),
            button('gh.refresh', refresh, 'ghost', frozen)),
          h('input', { type: 'search', placeholder: t('gh.search'), 'aria-label': t('gh.search'), autoFocus: true,
            value: filter, disabled: frozen, onChange: e => { setFilter(e.target.value); select(''); setError(''); } }),
          h('div', { className: CSS_BROWSE_LIST },
            !visible.length && h('span', { style: { padding: 16 } }, t(account.repos.length ? 'gh.empty' : 'gh.noRepos')),
            visible.map(item => h('button', { type: 'button', key: item.name, disabled: frozen,
              className: CSS_BROWSE_ROW, 'aria-pressed': item.name === repo,
              onClick: () => { select(item.name); setError(''); } },
              h('span', { className: 'gsp-gh-name', title: item.name }, item.name),
              item.private && h('small', null, t('gh.private')), item.name === repo && h('span', null, '✓')))));
      };
      return h(Modal, {
        open: !browsing, title: t('gh.heading'), closeLabel: t('close'),
        onClose: () => { if (!lock.current) onClose(); },
        footer: h(React.Fragment, null,
          h(Button, { variant: 'outline', disabled: busy, onClick: onClose }, t(phase === 'connect' ? 'close' : 'cancel')),
          showDirectory && h(Button, { variant: 'primary', disabled: busy || !destination || phase === 'connect',
            onClick: clone }, t(busy ? 'gh.busy' : cloned ? 'gh.open' : 'gh.clone'))),
      }, h('div', { className: 'gsp-github' },
        h('div', { className: 'gsp-gh-modes' }, ['mine', 'url'].map(key => h('button', {
          type: 'button', key, disabled: frozen, 'aria-pressed': mode === key,
          onClick: () => { setMode(key); setError(''); },
        }, t('gh.' + key)))),
        mine ? accountView() : h(React.Fragment, null,
          h('input', { type: 'text', value: address, disabled: frozen, placeholder: 'https://github.com/owner/repository',
            autoFocus: true, autoComplete: 'off', spellCheck: false, 'aria-label': t('gh.url'),
            onChange: e => { setAddress(e.target.value); setError(''); } }),
          note(address.trim() && !match ? t('gh.format') : t('gh.urlHint')),
          phase === 'connect' ? note(t('gh.authorize')) : account?.login
            ? note('@' + account.login) : !phase && connectButton,
          accountError && h('div', { role: 'alert' }, message(accountError))),
        showDirectory && h(React.Fragment, null,
          h('div', { className: 'gsp-gh-line' }, note(t('gh.destination')),
            button('gh.choose', () => chooseFolder(path => { setParent(path); setError(''); }), 'outline', frozen)),
          parent && h('div', { className: 'gsp-gh-path', dir: 'auto' }, cloned || destination || parent)),
        error && h('div', { role: 'alert' }, message(error)),
        error === 'access' && account?.login && connectButton,
        error === 'changed' && button('gh.refresh', refresh)));
    }

    function GeneralWorkspacePicker(props) {
      const {
        open, anchorRef, selectedId, onPick, onClose,
        createWorkspace, renameWorkspace, pickDirectory, listDirectory, initializeDefault,
        t, useWorkspaces,
      } = props;

      const workspaceSnapshot = useWorkspaces((state) => state);
      const workspaces = workspaceSnapshot.items;
      const general = generalWorkspace(workspaces);

      const [errorOpen, setErrorOpen] = React.useState(false);
      const [modalError, setModalError] = React.useState(null);
      const [busy, setBusy] = React.useState(false);

      // Which pick verb this Host actually serves (probed on first use).
      const preferredPickRef = React.useRef(undefined);
      const preferredPick = preferredPickRef.current;
      // In-app browse dialog state: its root listing, the current listing, and
      // whether a level is loading.
      const [githubOpen, setGithubOpen] = React.useState(false);
      const folderCallback = React.useRef(null);
      const [browseRoot, setBrowseRoot] = React.useState(null);
      const [browseOpen, setBrowseOpen] = React.useState(false);
      const [browseListing, setBrowseListing] = React.useState(null);
      const [browseBusy, setBrowseBusy] = React.useState(false);
      const [browseTrail, setBrowseTrail] = React.useState([]);

      const closeModal = () => { setErrorOpen(false); setModalError(null); };
      const showError = (reason) => {
        setModalError(reason instanceof Error ? reason.message : String(reason));
        setErrorOpen(true);
        onClose();
      };

      /**
       * Enter the general area: DSH's own directory, registered once when the
       * Host has not prepared it. Nothing is created here but the registration;
       * the folder belongs to DSH.
       */
      const pickGeneral = async () => {
        if (general !== undefined) { onPick(general.workspaceId); return; }
        setBusy(true);
        try {
          // Fresh installs get the Host's canonical preparation, which also
          // creates the directory when it is missing.
          const prepared = await initializeDefault();
          if (prepared !== undefined) { onPick(prepared.workspaceId); return; }
          const path = await generalWorkspacePath();
          if (path === undefined) { showError(t('error.defaultWorkspace')); return; }
          const workspace = await createWorkspace({ path });
          onPick(workspace.workspaceId);
        } catch (reason) {
          showError(reason);
        } finally {
          setBusy(false);
        }
      };

      /**
       * Offer the × on the chip while a Workspace other than the general one is
       * selected. The attribute is what the stylesheet keys on; the × node
       * itself is portalled in below, once the chip element exists.
       */
      const clearable = selectedId !== undefined && selectedId !== general?.workspaceId;
      React.useEffect(() => {
        const chip = chipOf(anchorRef);
        if (chip === undefined) return undefined;
        if (clearable) chip.setAttribute(CLEAR_ATTR, 'true');
        else chip.removeAttribute(CLEAR_ATTR);
        return () => chip.removeAttribute(CLEAR_ATTR);
      }, [anchorRef, clearable]);

      /**
       * Mount the × into the chip. The chip's ref is populated by the time this
       * child renders, but a retried frame covers the case where the host
       * mounts the chip one commit later.
       */
      const [chipHost, setChipHost] = React.useState(null);
      React.useEffect(() => {
        let frame = 0;
        let host;
        let live = true;
        const attach = () => {
          if (!live) return;
          const chip = chipOf(anchorRef);
          if (chip === undefined) { frame = requestAnimationFrame(attach); return; }
          host = document.createElement('span');
          host.className = CROSS_HOST_CLASS;
          // First child, so it occupies the folder glyph's slot.
          chip.insertBefore(host, chip.firstChild);
          setChipHost(host);
        };
        attach();
        return () => {
          live = false;
          cancelAnimationFrame(frame);
          host?.remove();
          setChipHost(null);
        };
      }, [anchorRef]);

      /**
       * Relabel the chip while the Session sits in the general Workspace. That
       * Workspace is deliberately not a project, so the chip must not announce it
       * by name — it reads as 不在项目中工作 instead.
       *
       * The shipped label is React-owned, so its text is never rewritten (React
       * would revert it). Instead the chip is flagged, CSS hides the shipped
       * label there, and a sibling span this plugin owns renders the replacement.
       */
      const inGeneral = general !== undefined && general.workspaceId === selectedId;
      React.useEffect(() => {
        const chip = chipOf(anchorRef);
        if (chip === undefined) return undefined;
        if (inGeneral) chip.setAttribute(NO_PROJECT_ATTR, 'true');
        else chip.removeAttribute(NO_PROJECT_ATTR);
        return () => chip.removeAttribute(NO_PROJECT_ATTR);
      }, [anchorRef, inGeneral]);

      /**
       * Put the selected project's own icon where the shipped folder glyph sits.
       * The general Workspace is not a project, so it keeps the muted folder and
       * the 不在项目中工作 label; a project without artwork keeps the plain folder.
       */
      const selectedWorkspace = workspaces.find((item) => item.workspaceId === selectedId);
      const selectedPath = selectedWorkspace ? selectedWorkspace.path : undefined;
      React.useEffect(() => {
        let frame = 0;
        let live = true;
        const attach = () => {
          if (!live) return;
          const chip = chipOf(anchorRef);
          if (chip === undefined) { frame = requestAnimationFrame(attach); return; }
          paintChipIcon(chip, inGeneral ? undefined : selectedPath);
        };
        attach();
        return () => {
          live = false;
          cancelAnimationFrame(frame);
        };
      }, [anchorRef, inGeneral, selectedPath]);

      const [labelHost, setLabelHost] = React.useState(null);
      React.useEffect(() => {
        if (!inGeneral) return undefined;
        let frame = 0;
        let host;
        let live = true;
        const attach = () => {
          if (!live) return;
          const chip = chipOf(anchorRef);
          if (chip === undefined) { frame = requestAnimationFrame(attach); return; }
          host = document.createElement('span');
          host.className = `${LABEL_HOST_CLASS} ${LABEL_TEXT_CLASS}`;
          // Plain DOM text inside the chip button, never a React portal: a
          // portal's synthetic events travel the portal owner's React tree, not
          // the chip button's, so a click on the label never reached the
          // button's onClick — only the shipped folder glyph did. A plain text
          // node is a normal DOM child of the button, so a click bubbles to the
          // button's own React handler exactly like clicking the glyph.
          host.textContent = t('menu.noProject');
          // Place the replacement label just before the chevron svg, so the
          // chip reads [glyph] 不在项目中工作 [chevron] — the label sits to the
          // LEFT of the caret.
          const chevron = chip.querySelector(':scope > svg:nth-of-type(2)');
          if (chevron !== null) chip.insertBefore(host, chevron);
          else chip.appendChild(host);
          setLabelHost(host);
        };
        attach();
        return () => {
          live = false;
          cancelAnimationFrame(frame);
          host?.remove();
          setLabelHost(null);
        };
      }, [anchorRef, inGeneral, t]);

      const pickWorkspace = async (path, title) => {
        const workspace = await createWorkspace({ path });
        if (title !== undefined) {
          try { await renameWorkspace(workspace.workspaceId, title); } catch { /* keep folder name */ }
        }
        onClose();
        onPick(workspace.workspaceId);
      };

      /**
       * 添加工作区 through the composed directory-flow occupant.
       *
       * This entry shadows the hero picker but cannot declare the
       * `conversation.hero.workspace.directoryFlow` hole: that hole declares
       * exactly once and the shipped entry already owns it. So the pick is made
       * on the primitives the Host actually serves, chosen at click time:
       *   - browse backend: `listDirectory` (an in-app dialog is drawn below);
       *   - native backend: `pickDirectory` (the OS panel).
       * The two verbs each throw on the other backend, so the successful one is
       * remembered for the session and tried first next time.
       */
      const startAdd = async (accept = pickWorkspace) => {
        // A native backend answers pickDirectory; a browse backend answers
        // listDirectory. Ask the remembered winner first, then the other.
        const order = preferredPick === 'browse'
          ? ['browse', 'native']
          : ['native', 'browse'];
        setBusy(true);
        setErrorOpen(false);
        setModalError(null);
        onClose();
        for (const mode of order) {
          try {
            if (mode === 'native') {
              const path = await pickDirectory();
              preferredPickRef.current = 'native';
              if (path !== null) await accept(path);
              setBusy(false);
              return;
            }
            // Browse: prove the capability with one listing, then open the
            // dialog rooted at the home directory.
            const home = await listDirectory(undefined);
            preferredPickRef.current = 'browse';
            folderCallback.current = accept;
            setBrowseRoot(home);
            setBrowseListing(home);
            setBrowseTrail([home]);
            setBrowseOpen(true);
            setBusy(false);
            return;
          } catch {
            // Capability mismatch or a transient failure: try the other verb.
          }
        }
        setBusy(false);
        showError(new Error(t('folderError.unavailable')));
      };

      const adoptBrowsed = (path) => {
        setBrowseOpen(false);
        setBusy(true);
        Promise.resolve()
          .then(() => folderCallback.current(path))
          .catch((reason) => showError(reason))
          .finally(() => setBusy(false));
      };

      /** Load one level of the browse dialog; failures land in the error modal. */
      const openLevel = async (path, trail) => {
        setBrowseBusy(true);
        try {
          const listing = await listDirectory(path);
          setBrowseListing(listing);
          setBrowseTrail(trail);
        } catch (reason) {
          showError(reason);
        } finally {
          setBrowseBusy(false);
        }
      };
      const closeBrowse = () => { setBrowseOpen(false); setBrowseListing(null); setBrowseTrail([]); };

      // The general Workspace stays stored and usable, but it does not read as a
      // project: it is reachable only through 不在项目中工作, never listed.
      const items = workspaces
        .filter((workspace) => workspace.workspaceId !== general?.workspaceId)
        .map((workspace) => ({
          id: workspace.workspaceId,
          label: workspace.displayTitle ?? workspace.title ?? workspace.workspaceId,
          icon: h(WorkspaceMenuIcon, { key: workspace.path, path: workspace.path }),
          disabled: busy,
        }));
      const addEntries = [{
        id: ADD_WORKSPACE,
        label: t('menu.addWorkspace'),
        icon: h(IconPlusOutlineRegular, { size: 16 }),
        disabled: busy,
      }, {
        id: CLONE_GITHUB, label: t('gh.title'), disabled: busy,
        icon: h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
          strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
          h('path', { d: 'M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4' })),
      }];
      // 不在项目中工作 mirrors the chip's ×. The general Workspace is
      // registered on first use, so the entry exists before it does.
      const noProjectEntries = [{
        id: NO_PROJECT,
        label: t('menu.noProject'),
        icon: h(IconCloseOutlineRegular, { size: 16 }),
        disabled: busy || selectedId === general?.workspaceId,
      }];

      // The general Workspace is not listed, so it must not carry the checkmark
      // either; 不在项目中工作 speaks for it instead.
      const menuSelectedId = items.some((item) => item.id === selectedId) ? selectedId : undefined;

      const handleSelect = (id) => {
        if (id === CLONE_GITHUB) { onClose(); setGithubOpen(true); return; }
        if (id === ADD_WORKSPACE) { void startAdd(); return; }
        if (id === NO_PROJECT) { onClose(); void pickGeneral(); return; }
        onPick(id);
      };

      return h(React.Fragment, null,
        h(Menu, {
          open: open && (items.length > 0 || addEntries.length > 0),
          anchor: null,
          items,
          footer: [...addEntries, ...noProjectEntries],
          selectedId: menuSelectedId,
          onSelect: handleSelect,
          onClose,
          side: 'bottom',
          portal: true,
          anchorRef,
        }),
        open && items.length > 0 && workspaceSnapshot.phase === 'pending'
          ? h('div', { role: 'status', style: { padding: '8px 12px', fontSize: 12, opacity: 0.7 } }, t('picker.loading'))
          : null,
        githubOpen && h(GitHubPicker, { t, chooseFolder: startAdd, openWorkspace: pickWorkspace,
          onClose: () => setGithubOpen(false), browsing: browseOpen || errorOpen }),
        h(Modal, {
          open: browseOpen,
          onClose: closeBrowse,
          closeLabel: t('close'),
          title: t('browse.title'),
          footer: h(React.Fragment, null,
            h(Button, { variant: 'outline', onClick: closeBrowse }, t('cancel')),
            h(Button, {
              variant: 'primary',
              disabled: browseBusy || browseListing === null,
              onClick: () => { if (browseListing !== null) adoptBrowsed(browseListing.path); },
            }, t('browse.chooseHere')),
          ),
        },
        browseListing === null ? null : h('div', { className: CSS_BROWSE },
          h('div', { className: CSS_BROWSE_PATH, title: browseListing.path }, browseListing.path),
          h('div', { className: CSS_BROWSE_LIST, role: 'list' },
            (browseListing.path !== browseListing.home)
              ? h('button', {
                type: 'button',
                className: CSS_BROWSE_ROW,
                onClick: () => {
                  const parent = browseListing.crumbs.length > 1
                    ? browseListing.crumbs[browseListing.crumbs.length - 2]
                    : undefined;
                  if (parent !== undefined) void openLevel(parent.path, browseTrail.slice(0, -1));
                },
              }, '\u2191 ' + t('browse.up'))
              : null,
            (browseListing.entries ?? []).map((entry) => h('button', {
              key: entry.path,
              type: 'button',
              className: CSS_BROWSE_ROW,
              role: 'listitem',
              onClick: () => {
                // Navigate into the child level; the primary button adopts it.
                void openLevel(entry.path, [...browseTrail, browseListing]);
              },
            }, entry.name)),
          ),
        )),
        h(Modal, {
          open: errorOpen,
          onClose: closeModal,
          closeLabel: t('close'),
          title: t('folderError.title'),
          footer: h(React.Fragment, null,
            h(Button, { variant: 'outline', onClick: closeModal }, t('cancel')),
            h(Button, { variant: 'primary', onClick: () => githubOpen ? closeModal() : startAdd() }, t('folderError.retry')),
          ),
        }, h('div', { role: 'alert', style: { whiteSpace: 'pre-wrap' } }, modalError)),
        // The picker-dialog occupant the composition serves (browser dialog or
        // native panel). Rendering it here is what lets 添加工作区 stay on
        // whichever capability the Host actually implements.
        chipHost === null ? null : ReactDOM.createPortal(
          h('button', {
            type: 'button',
            className: CROSS_CLASS,
            'aria-label': t('menu.noProject'),
            tabIndex: -1,
            onClick: (event) => {
              // Own both events so the chip's own toggle never sees them.
              event.preventDefault();
              event.stopPropagation();
              onClose();
              void pickGeneral();
            },
            onPointerDown: (event) => { event.stopPropagation(); },
          }, h(IconCloseOutlineRegular, { size: 16 })),
          chipHost,
        ),
      );
    }

    return {
      inject: ['slots', 'uiWorkspace', 'workspaces', 'locale'],
      apply(ctx) {
        try {
          ctx.effect(() => {
            const style = document.createElement('style');
            style.dataset.plugin = '@local/general-session-picker';
            style.textContent = STYLESHEET;
            document.head.appendChild(style);
            return () => style.remove();
          }, 'general-session-picker: stylesheet');

          // Dictionary registration: a rival namespace owner rolls the pair back.
          ctx.effect(() => {
            const disposers = [];
            const dictionaries = [
              ['zh', {
                'gh.heading': '从 GitHub 克隆',
                'gh.mine': '我的仓库',
                'gh.url': '仓库地址',
                'gh.welcome': '连接 GitHub，选择你的仓库',
                'gh.privacy': '在浏览器中授权后，凭据由本机 Git 凭据管理器保存。',
                'gh.connect': '连接 GitHub',
                'gh.reconnect': '重新连接',
                'gh.public': '使用公开仓库地址',
                'gh.urlHint': '公开仓库无需登录。克隆私有仓库请先连接有权限的账号。',
                'gh.format': '请输入 GitHub 仓库链接或 owner/repo。',
                'gh.refresh': '刷新',
                'gh.authorize': '请在浏览器中完成 GitHub 授权',
                'gh.authorizeHint': '授权成功后，这里会自动显示仓库列表。',
                'gh.expired': 'GitHub 登录已失效，请重新连接。',
                'gh.manager': '登录需要 Git 凭据管理器。也可以通过仓库地址克隆公开项目。',
                'gh.installManager': '安装 Git 凭据管理器 ↗',
                'gh.installGit': '下载 Git ↗',
                'gh.tools': '未找到 Git。安装后请重新打开应用。',
                'gh.network': '无法连接 GitHub，请检查网络后重试。',
                'gh.access': '找不到仓库或账号没有访问权限。请核对地址及组织授权。',
                'gh.limit': 'GitHub 请求次数已达上限，请稍后再试。',
                'gh.changed': '账号或仓库列表有变动，请刷新后重新选择。',
                'gh.timeout': '操作超时，请重试。',
                'gh.connectFailed': '授权未完成，请重新连接 GitHub。',
                'gh.space': '本地剩余空间不足，请更换目录或清理空间。',
                'gh.noRepos': '当前账号没有可访问的仓库。',
                'gh.title': '从 GitHub 克隆…',
                'gh.loading': '正在读取 GitHub 账号和仓库…',
                'gh.search': '搜索仓库或组织',
                'gh.empty': '没有匹配的仓库',
                'gh.private': '私有',
                'gh.destination': '本地目录',
                'gh.choose': '选择父目录…',
                'gh.clone': '克隆并打开',
                'gh.busy': '正在克隆…',
                'gh.retry': '重试',
                'gh.open': '打开工作区',
                'gh.invalid': '仓库或路径无效，请重新打开仓库列表。',
                'gh.folder': '无法写入所选目录，请更换目录。',
                'gh.exists': '同名目录已存在，请更换父目录，或通过「添加工作区」打开已有项目。',
                'gh.cloneFailed': '克隆失败，请检查网络和仓库权限。',
                'gh.workspace': '仓库已克隆，请重试打开工作区。',
                'gh.denied': '仅本机所有者可以克隆仓库。',
                'menu.addWorkspace': '添加工作区…',
                'menu.noProject': '不在项目中工作',
                'picker.loading': '正在加载工作区…',
                'folderError.title': '无法打开文件夹',
                'folderError.retry': '重新选择',
                'folderError.unavailable': '目录选择器不可用，请稍后重试',
                'error.defaultWorkspace': '无法找到默认工作区目录，请通过“添加工作区…”选择文件夹',
                'browse.title': '选择工作区目录',
                'browse.chooseHere': '选择此文件夹',
                'browse.up': '上一级',
                'close': '关闭',
                'cancel': '取消',
              }],
              ['en', {
                'gh.heading': 'Clone from GitHub',
                'gh.mine': 'My repositories',
                'gh.url': 'Repository URL',
                'gh.welcome': 'Connect GitHub to browse your repositories',
                'gh.privacy': 'Authorize in your browser. Git Credential Manager stores the credentials on this device.',
                'gh.connect': 'Connect GitHub',
                'gh.reconnect': 'Reconnect',
                'gh.public': 'Use a public repository URL',
                'gh.urlHint': 'Public repositories need no login. For private repositories, connect an account with access.',
                'gh.format': 'Enter a GitHub repository URL or owner/repo.',
                'gh.refresh': 'Refresh',
                'gh.authorize': 'Finish GitHub authorization in your browser',
                'gh.authorizeHint': 'Your repositories will appear here after authorization.',
                'gh.expired': 'Your GitHub sign-in has expired. Reconnect to continue.',
                'gh.manager': 'Install Git Credential Manager to sign in, or clone a public repository by URL.',
                'gh.installManager': 'Install Git Credential Manager ↗',
                'gh.installGit': 'Download Git ↗',
                'gh.tools': 'Git is missing. Install it and reopen the app.',
                'gh.network': 'Cannot reach GitHub. Check your connection and retry.',
                'gh.access': 'Repository unavailable. Check the URL and organization permissions.',
                'gh.limit': 'GitHub rate limit reached. Try again later.',
                'gh.changed': 'Account or repositories changed. Refresh and select again.',
                'gh.timeout': 'The operation timed out. Try again.',
                'gh.connectFailed': 'Authorization did not finish. Connect GitHub again.',
                'gh.space': 'Not enough disk space. Choose another location or free up space.',
                'gh.noRepos': 'No repositories are available to this account.',
                'gh.title': 'Clone from GitHub…',
                'gh.loading': 'Loading GitHub account and repositories…',
                'gh.search': 'Search repositories or owners',
                'gh.empty': 'No matching repositories',
                'gh.private': 'Private',
                'gh.destination': 'Local destination',
                'gh.choose': 'Choose parent folder…',
                'gh.clone': 'Clone and open',
                'gh.busy': 'Cloning…',
                'gh.retry': 'Retry',
                'gh.open': 'Open workspace',
                'gh.invalid': 'Invalid repository or path. Reopen the list.',
                'gh.folder': 'Cannot write to this directory. Choose another.',
                'gh.exists': 'Destination already exists. Choose another folder or use Add workspace.',
                'gh.cloneFailed': 'Clone failed. Check your network and repository access.',
                'gh.workspace': 'Repository cloned. Retry opening the workspace.',
                'gh.denied': 'Only the owner can clone repositories.',
                'menu.addWorkspace': 'Add workspace…',
                'menu.noProject': 'Work without a project',
                'picker.loading': 'Loading workspaces…',
                'folderError.title': 'Couldn’t open folder',
                'folderError.retry': 'Choose again',
                'folderError.unavailable': 'The directory picker is unavailable. Try again later.',
                'error.defaultWorkspace': 'Unable to locate the default workspace directory. Use Add workspace… to choose a folder.',
                'browse.title': 'Select workspace directory',
                'browse.chooseHere': 'Choose this folder',
                'browse.up': 'Up',
                'close': 'Close',
                'cancel': 'Cancel',
              }],
            ];
            try {
              for (const [locale, dict] of dictionaries) disposers.push(ctx.locale.register(NS, locale, dict));
            } catch (error) {
              for (const dispose of disposers.reverse()) dispose();
              throw error;
            }
            return () => { for (const dispose of disposers) dispose(); };
          }, 'general-session-picker: dictionaries');

          const injected = () => ({
            createWorkspace: (input) => ctx.get('workspaces').create(input),
            renameWorkspace: (id, title) => ctx.get('workspaces').rename(id, title),
            initializeDefault: (signal) => ctx.get('workspaces').initializeDefault(signal),
            pickDirectory: () => ctx.uiWorkspace.pickDirectory(),
            listDirectory: (path, signal) => ctx.uiWorkspace.listDirectory(path, signal),
          });

          // Shadow the shipped single seat (the lowest priority renders, so
          // -1 wins and the shipped picker at 0 stays as the fallback). This
          // entry declares nothing, so the directory-flow hole it renders stays
          // owned by the shipped entry — `renderSlot` only authorizes declared
          // children, so the hole is reached through the shipped declaration
          // while our shadow renders its occupant.
          ctx.slots.inject('conversation.hero.workspace', () => ctx.slots.register({
            name: 'conversation.hero.workspace',
            priority: -1,
            inject: injected,
            locale: NS,
          }, GeneralWorkspacePicker));
        } catch (error) {
          window.__GSP_ERR__ = (error && (error.stack || error.message)) || String(error);
          throw error;
        }
      },
    };
  },
});
