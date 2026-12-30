/**
 * Client half, project identity and status in the sidebar:
 *
 *  1. Keep a project icon in front of every session row, in every state.
 *  2. Move the row's status marker to the trailing edge.
 *  3. Hide the relative time while a status marker is present. Keep the blue
 *     completion dot next to the row actions on hover.
 *  4. Paint the same project icon into the workspace (project) row, in place of
 *     the shipped folder glyph, so a project is identified by its own artwork
 *     rather than by a generic folder.
 *  5. Paint that same identity into the native workspace menu (the project
 *     picker): artwork when the directory yields an icon, otherwise the very
 *     letter tile — or chat mark — the session rows use, so the picker never
 *     disagrees with the list about what a project is.
 *  6. Show the session's project name and path in its native hover card.
 *
 * Why the icon is painted here at all: `ui-workspace` renders the row's leading
 * cell as an either/or —
 *
 *   showStatus ? <SessionStatusDots/> : renderSlot('sidebar.session.row.leading')
 *
 * so once a row is running, waiting, or freshly done, the icon seat is not
 * mounted and no stylesheet can bring it back. A running row would therefore
 * lose its icon exactly when the user is looking for it.
 *
 * Implementation: the row is `display:flex`. The stylesheet reserves a fixed
 * gutter at the row's start, pushes the status marker to the trailing edge with
 * `order`, and hides the time while a marker is present. The icon is a
 * `::before` pseudo-element in that gutter, driven by per-row custom properties
 * (`--rsr-url` / `--rsr-letter`) set with `style.setProperty`.
 *
 * Why a pseudo-element rather than an inserted node: a session row is a React
 * element that re-renders constantly while it runs (status/clock ticks) and on
 * pointer-enter (the title marquee arms on hover). Any DOM node appended into it
 * by hand is dropped on each of those renders, which is exactly why the icon
 * used to vanish while a task ran and while the row was hovered. A generated
 * pseudo-element is not in React's child list, so it survives every re-render;
 * the custom properties live in the row's inline style, which React leaves alone
 * because the row carries no `style` prop.
 *
 * Selectors use structure (`:first-child`, sibling position) and stable
 * attributes (`data-row-key`, `data-state`), never ui-workspace's hashed class
 * names, which change whenever that package is rebuilt.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-project-icons',
  factory(require) {
    const { createElement: h } = require('react');
    const { IconFolderCloseRegular } = require('@deepseek-ai/dsh-client-ui-primitives');
    const LOCALE = 'project-icons';
    const HOVER_SLOT = 'sidebar.session.row.hover';
    const SIDEBAR_HANDLE = '[data-side="sidebar"]';
    const SIDEBAR_MIN_WIDTH = 176;
    const SIDEBAR_SIZE = `[data-dsh-sidebar-size]:has(> ${SIDEBAR_HANDLE})`;

    function workspaceForSession(workspaces, sessionId) {
      return workspaces.items.find((item) => item.sessionIds.includes(sessionId));
    }

    /**
     * The general area, exactly as DSH defines it: the Workspace the Host
     * prepares on first use under `<Documents>/deepseek-harness`. Its directory
     * is the durable identity; the automatic title is the fallback for a row
     * whose path has not arrived yet.
     */
    const DEFAULT_WORKSPACE_TITLE = 'default-workspace';
    const DEFAULT_WORKSPACE_SUFFIX = '/deepseek-harness/default-workspace';

    /**
     * Workspaces that carried general chats before the switch to the built-in
     * area. DSH cannot move an existing Session between Workspaces, so their
     * rows keep the mark while those Workspaces still exist; drop this pair
     * once they are gone. Nothing creates or maintains them.
     */
    const LEGACY_CHAT_PATHS = Object.freeze(['/Documents/Chat-General', '/Documents/Chat']);
    const LEGACY_CHAT_TITLES = Object.freeze(['通用对话', '无项目']);

    /** A stored path without trailing separators or platform spelling. */
    const normalisePath = (value) => (typeof value === 'string'
      ? value.replace(/\\/g, '/').replace(/\/+$/, '')
      : '');

    /**
     * Whether a directory is the general area or one of its legacy workspaces.
     * @param path - a Workspace path or Session cwd.
     * @returns true for the general-conversation directories.
     */
    const isChatPath = (path) => {
      const normalized = normalisePath(path);
      if (normalized === '') return false;
      return normalized.endsWith(DEFAULT_WORKSPACE_SUFFIX)
        || LEGACY_CHAT_PATHS.some((suffix) => normalized.endsWith(suffix));
    };

    /**
     * Whether a Workspace is a chat area rather than a project.
     * @param workspace - the Workspace owning the row, when known.
     * @returns true when the row should show the DeepSeek mark.
     */
    const isChatWorkspace = (workspace) => workspace !== undefined
      && ((typeof workspace.title === 'string'
        && (workspace.title === DEFAULT_WORKSPACE_TITLE || LEGACY_CHAT_TITLES.includes(workspace.title)))
        || isChatPath(workspace.path));

    function ProjectLine({ sessionId, useWorkspaces, t }) {
      const workspaces = useWorkspaces((snapshot) => snapshot);
      const workspace = workspaceForSession(workspaces, sessionId);
      if (workspace === undefined) return null;

      const trimmedPath = workspace.path.replace(/[/\\]+$/, '');
      const lastSeparator = Math.max(trimmedPath.lastIndexOf('/'), trimmedPath.lastIndexOf('\\'));
      const projectName = trimmedPath.slice(lastSeparator + 1);
      return h('div', { className: 'dsh-hover-project', title: workspace.path }, [
        h(IconFolderCloseRegular, { key: 'icon', size: 14 }),
        h('span', { key: 'name', className: 'dsh-hover-project-name' }, projectName),
        h('span', { key: 'role', className: 'dsh-hover-project-role' }, t('tip.project')),
      ]);
    }

    /**
     * The Host asset route, as an absolute URL.
     *
     * A page whose own route is not the site root would resolve `/api/...`
     * against the wrong base and the request would never reach the Host, so the
     * path is anchored to the origin the page was served from.
     * @param pathname - one registered Host route.
     * @param query - its query string, without the leading `?`.
     * @returns the absolute URL to fetch.
     */
    const hostUrl = (pathname, query) => `${window.location.origin}${pathname}?${query}`;

    const ROUTE = '/api/project-icon';
    /**
     * The route used while a row's directory is still unknown.
     *
     * The session catalog already names every Session's directory, but a step
     * refresh may deliver a page whose rows have no owning project yet. This
     * route resolves the directory from the persisted Session log instead, so a
     * row keeps real artwork rather than falling back to the letter tile. The
     * two routes only differ in how the directory is found, so both are served
     * by the same Host handler.
     */
    const SESSION_ROUTE = '/api/session-icon';
    /**
     * The DeepSeek mark used for chat workspaces that are not projects, as an
     * alpha-only PNG so one asset paints in any theme colour.
     */
    const BRAND_MARK = 'data:image/png;base64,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';
    const ROW = '[role="treeitem"][data-row-key^="session:"]';
    const STOPPED_PROJECTION = 'projectIconsLatestTurnStopped';
    const STOPPED_ATTRIBUTE = 'data-rsr-stopped';
    // Recolour only Harness's unread marker. A stopped turn alone is not unread.
    const STOPPED_ROW = `${ROW}:not([aria-description]):has(> :first-child[${STOPPED_ATTRIBUTE}] > [data-state="done"])`
      + ':not(:has(> :first-child [data-state]:not([data-state="done"])))';
    const STOPPED_CELL = `${STOPPED_ROW} > :first-child`;
    /** One workspace (project) row; its leading cell holds the folder glyph. */
    const WORKSPACE_ROW = '[role="treeitem"][data-row-key^="workspace:"]';
    /** Presence marks a workspace row whose leading cell shows real artwork. */
    const WORKSPACE_ARTWORK = 'data-workspace-icon';
    const NATIVE_MENU_ITEM = '[role="menu"][data-anchor-side]:not([data-context-menu]) button[role="menuitem"]';

    // DSH 0.2.2-rc.5 gives each native MenuItem the workspace ID as its
    // React key, but does not forward it to the DOM. Check the folder item
    // and its WorkspacePickFlow owner before using that key.
    function nativeMenuWorkspace(button, workspacesById) {
      const fiberKey = Object.keys(button).find((key) => key.startsWith('__reactFiber$'));
      if (fiberKey === undefined) return undefined;
      let workspace;
      for (let fiber = button[fiberKey]; fiber != null; fiber = fiber.return) {
        const props = fiber.memoizedProps;
        if (props?.icon?.type === IconFolderCloseRegular && fiber.key !== null) {
          workspace = workspacesById.get(fiber.key);
          if (workspace === undefined) return undefined;
        }
        if (workspace && typeof props?.renderDirectoryFlow === 'function'
          && typeof props.useDirectoryFlow === 'function' && typeof props.createWorkspace === 'function') {
          return workspace;
        }
      }
      return undefined;
    }

    /** The last path segment of a project directory. */
    function baseName(directory) {
      const trimmed = String(directory ?? '').replace(/[/\\]+$/, '');
      return trimmed.slice(Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\')) + 1);
    }

    /**
     * Paint each workspace menu entry with the same identity a session row
     * carries: the Host's artwork when the directory yields an icon file, and
     * otherwise the row's fallback — the coloured letter tile, or the DeepSeek
     * mark for a chat area.
     *
     * The artwork alone was not enough: whenever a project had no icon file
     * (a deleted directory, the home directory, a chat area) the route
     * answered 404 and the shipped folder glyph stayed, so the picker claimed
     * a different identity for the very projects the session list already
     * showed a letter tile or the whale mark for. The fallback is painted
     * immediately, so an entry never flickers through the folder glyph while
     * its artwork loads.
     *
     * @param workspacesById - Workspaces keyed by their id.
     * @param artwork - per-button nodes kept between passes.
     */
    function syncNativeWorkspaceMenu(workspacesById, artwork) {
      const buttons = new Set(document.querySelectorAll(NATIVE_MENU_ITEM));
      for (const [button, entry] of artwork) {
        if (!buttons.has(button)) {
          entry.letter.remove();
          entry.image.remove();
          artwork.delete(button);
        }
      }
      for (const button of buttons) {
        const workspace = nativeMenuWorkspace(button, workspacesById);
        const icon = button.querySelector(':scope > span:first-child[aria-hidden="true"]:has(> svg)');
        const previous = artwork.get(button);
        if (workspace === undefined || icon === null) {
          previous?.letter.remove();
          previous?.image.remove();
          artwork.delete(button);
          continue;
        }

        const projectPath = typeof workspace.path === 'string' ? workspace.path : '';
        const label = typeof workspace.title === 'string' && workspace.title.trim() !== ''
          ? workspace.title.trim()
          : baseName(projectPath);
        const chat = isChatWorkspace(workspace);
        // The id/title/path triple identifies the artwork; compare it instead
        // of the Workspace object, which the catalog recreates every snapshot.
        const signature = `${String(workspace.workspaceId)}\u0000${label}\u0000${projectPath}`;
        if (previous && previous.signature === signature
          && previous.letter.parentElement === icon && previous.image.parentElement === icon) continue;
        previous?.letter.remove();
        previous?.image.remove();
        artwork.delete(button);

        const letter = document.createElement('span');
        letter.className = 'dsh-native-workspace-letter';
        if (chat) {
          // The whale is an alpha-only mask, so one node paints in the brand
          // blue on either theme and no letter is drawn on top of it.
          letter.classList.add('dsh-native-workspace-mark');
        } else {
          letter.textContent = initialOf(label);
          const tile = tileColour(projectPath === '' ? label : projectPath);
          letter.style.backgroundColor = tile;
          letter.style.color = readableOn(tile);
        }

        const image = document.createElement('img');
        image.alt = '';
        image.draggable = false;
        image.className = 'dsh-native-workspace-artwork';
        image.addEventListener('load', () => { image.dataset.loaded = ''; }, { once: true });
        if (projectPath !== '') image.src = iconUrl(projectPath);

        artwork.set(button, { signature, letter, image });
        icon.append(letter, image);
      }
    }

    /**
     * The stylesheet.
     *
     * The leading cell keeps its place in the DOM but collapses to zero width,
     * so the shipped 16px box never eats space next to the icon gutter; when it
     * holds a status marker it moves to the end and regains its width there.
     */
    const STYLESHEET = `
/* A workspace menu entry shows the project's artwork once it loads; until then
   (and when the directory yields no icon at all) the same letter tile the
   session rows use stands in, so the entry never falls back to a folder. */
/* Both the artwork and the fallback are laid over the shipped glyph instead of
   flowing beside it: the cell keeps its own box (the glyph still gives it its
   size when that size comes from the glyph), so neither a bigger letter tile
   nor a slow image can move the menu row. */
.dsh-native-workspace-artwork {
  display: none;
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.dsh-native-workspace-artwork[data-loaded] { display: block; }

.dsh-native-workspace-letter {
  display: flex;
  align-items: center;
  justify-content: center;
  position: absolute;
  inset: 0;
  border-radius: 50%;
  box-sizing: border-box;
  font-size: 10px;
  font-weight: 600;
  line-height: 1;
  pointer-events: none;
  user-select: none;
}

span:has(> .dsh-native-workspace-artwork),
span:has(> .dsh-native-workspace-letter) { position: relative; }

/* A chat area is not a project: it carries the same alpha-mask whale a chat
   row shows, painted brand blue on either theme. */
.dsh-native-workspace-letter.dsh-native-workspace-mark {
  border-radius: 0;
  background-image: none;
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

span:has(> .dsh-native-workspace-artwork[data-loaded]) > svg,
span:has(> .dsh-native-workspace-letter) > svg { opacity: 0; }
span:has(> .dsh-native-workspace-artwork[data-loaded]) > .dsh-native-workspace-letter { display: none; }

${SIDEBAR_SIZE} {
  grid-template-columns: var(--dsh-sidebar-width) var(--dsh-sidebar-other-tracks) !important;
}
html[data-windows-titlebar] ${SIDEBAR_SIZE} {
  --dsh-windows-sidebar-width: var(--dsh-sidebar-width) !important;
}
${SIDEBAR_SIZE} > ${SIDEBAR_HANDLE} { left: var(--dsh-sidebar-width) !important; }
${SIDEBAR_SIZE} > * > [data-slot="sidebar"] > div { width: var(--dsh-sidebar-width) !important; }
[data-dsh-sidebar-resizing],
[data-dsh-sidebar-resizing] > ${SIDEBAR_HANDLE} { transition: none !important; }

${ROW} {
  --rsr-icon-size: 16px;
  --rsr-icon-gap: 6px;
  position: relative;
  padding-inline-start: calc(var(--dsh-workspace-indent, 0px) + 8px + var(--rsr-icon-size) + var(--rsr-icon-gap)) !important;
}

/* Cell 1 collapses: the icon gutter above replaces it, and any glyph it holds
   (a status marker) is moved to the end below. */
${ROW} > :first-child {
  width: 0 !important;
  min-width: 0 !important;
  margin-inline: 0 !important;
  overflow: visible;
  justify-content: flex-start !important;
}

/* 1. A status marker jumps to the trailing edge of the row. */
${ROW} > :first-child:has([data-state]),
${STOPPED_CELL} {
  order: 9;
  width: auto !important;
  margin-inline-start: auto !important;
  padding-inline-start: 6px;
}

/* 2. The marker keeps its own size; it is only repositioned. */
${ROW} > :first-child:has([data-state]) > [data-state] { flex: none; }

/* 3. A row showing a non-idle status hides its relative time. */
${ROW}:has([data-state]:not([data-state="idle"])) > :nth-child(3),
${STOPPED_ROW} > :nth-child(3) { display: none !important; }

/* Keep actions at the trailing edge. Dots take space from the title, never
   from the buttons, including when the menu stays open after pointer leave. */
${ROW} > :nth-child(4),
${ROW} > :nth-child(5) { order: 10; }

/* 6. The unread and stopped dots remain visible beside hover actions. */
${ROW}:hover > :first-child:has([data-state]:not([data-state="done"])) { display: none !important; }
${ROW} > :first-child > [data-state="done"] { display: none; }
${ROW} > :first-child:has(> [data-state="done"])::after,
${STOPPED_CELL}::after {
  content: "";
  width: 7px;
  height: 7px;
  flex: none;
  border-radius: 50%;
  background-color: var(--dsw-alias-brand-primary-new-colorprimary-new-color);
}
${STOPPED_CELL}::after {
  content: "" / attr(${STOPPED_ATTRIBUTE});
  background-color: var(--dsw-alias-state-error-primary);
}
${STOPPED_CELL} > [data-state="done"] ~ span { display: none; }

/* 7. The row never shows a time label on hover either — the marker and the
   hover strip own the trailing edge, and a timestamp beside them reads as
   clutter. This also covers rows whose marker was hidden by rule 6. */
${ROW}:hover > :nth-child(3) { display: none !important; }

/* Keep React's title and rename handlers intact during catalog recovery. */
${ROW} > :nth-child(2)[data-rsr-last-title] {
  display: block;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
${ROW} > :nth-child(2)[data-rsr-last-title] > * { display: none; }
${ROW} > :nth-child(2)[data-rsr-last-title]::before {
  content: attr(data-rsr-last-title);
}

/* The project icon cell, painted as a pseudo-element.
   It used to be a DOM node appended into the row, but a row is a React element
   that re-renders on every status tick while a task runs and again on
   pointer-enter (the title marquee arms on hover) — and each render drops the
   foreign child it never rendered itself, so the icon vanished exactly when the
   user was looking for it (running, or hovering). A generated pseudo-element is
   not part of React's child list and survives every re-render, so it stays put
   while the session runs and while the row is hovered. Its content comes from
   per-row custom properties written with Element.style.setProperty, which
   React does not manage (the row carries no style prop), so they persist too.

   Artwork only, never interactive; it sits in a reserved gutter at the row
   start (see the padding above), above every row cell. */
${ROW}::before {
  content: var(--rsr-letter, "");
  position: absolute;
  inset-inline-start: calc(var(--dsh-workspace-indent, 0px) + 8px);
  top: 50%;
  transform: translateY(-50%);
  width: var(--rsr-icon-size);
  height: var(--rsr-icon-size);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  /* Letter fallbacks read as a round avatar; a real project icon is drawn on
     the square slot but the tile colour stays transparent, so the rounded
     shape never shows behind artwork. */
  border-radius: 50%;
  box-sizing: border-box;
  background-image: var(--rsr-url, none);
  background-size: contain;
  background-repeat: no-repeat;
  background-position: center;
  background-color: var(--rsr-tile-bg, transparent);
  color: var(--rsr-tile-fg, var(--dsw-alias-label-tertiary));
  font-size: 10px;
  font-weight: 600;
  line-height: 1;
  pointer-events: none;
  z-index: 3;
  user-select: none;
}

/* Chat workspaces are not projects, so their rows carry the DeepSeek mark in
   place of a letter tile. The mask is alpha-only, so one asset paints in the
   brand blue on either theme — no second file and no per-row colour. */
${ROW}[data-rsr-brand]::before {
  content: "";
  border-radius: 0;
  background-image: none;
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

/* The workspace (project) row already reserves a 16px folder cell at its own
   indented start, so the project's artwork is painted into that cell instead of
   opening a second gutter: the row keeps its geometry, and the shipped hover
   swap to the expand chevron still owns exactly the same cell. The cell is
   addressed structurally (first child of the row) because ui-workspace's class
   names are hashed and change whenever that package is rebuilt. */
${WORKSPACE_ROW}[${WORKSPACE_ARTWORK}] > :first-child {
  background-image: var(--wsr-url, none);
  background-size: 16px 16px;
  background-position: center;
  background-repeat: no-repeat;
}

/* The shipped folder glyph would otherwise draw on top of the artwork. */
${WORKSPACE_ROW}[${WORKSPACE_ARTWORK}] > :first-child > svg { display: none !important; }

.dsh-hover-project {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  color: #cfd3d6;
  font-size: 12px;
  line-height: 16px;
}

.dsh-hover-project > svg {
  flex: none;
  opacity: 0.8;
}

.dsh-hover-project-name {
  min-width: 0;
  color: #ffffff;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-hover-project-role {
  flex: none;
  color: #adb2b8;
}
`;

    /** First character of a project name, used when it has no icon. */
    const initialOf = (label) => {
      const trimmed = typeof label === 'string' ? label.trim() : '';
      return trimmed === '' ? '?' : Array.from(trimmed)[0].toUpperCase();
    };

    /** The icon URL the Host serves for one project directory. */
    const iconUrl = (projectPath) => hostUrl(ROUTE, `path=${encodeURIComponent(projectPath)}`);

    /**
     * A stable, well-spread colour for a project's letter tile.
     *
     * Hashes the project key (path, else label) to a hue, then fixes a
     * medium saturation and a mid lightness, so tiles are distinguishable from
     * one another without shouting, yet stay legible behind white text in both
     * light and dark themes. Deterministic: the same project always gets the
     * same colour.
     * @param key - the project's path or label.
     * @returns an `hsl(...)` colour string.
     */
    /**
     * A six-entry palette of medium-saturation tiles.
     *
     * A fixed set (rather than a free hue) keeps the sidebar's colours
     * intentional and balanced: six well-separated hues at the same medium
     * saturation and lightness, so any two projects read as different chips
     * without any of them shouting. Projects map onto entries by a stable hash.
     * @type {readonly number[]}
     */
    const TILE_HUES = Object.freeze([210, 160, 45, 340, 265, 20]);

    const tileColour = (key) => {
      const text = typeof key === 'string' && key !== '' ? key : '?';
      let hash = 0;
      for (let i = 0; i < text.length; i += 1) {
        hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
      }
      const hue = TILE_HUES[hash % TILE_HUES.length];
      return `hsl(${hue} 42% 48%)`;
    };

    /**
     * The letter colour that reads against a given tile background.
     *
     * Parses the tile's own HSL and flips the text between near-black and
     * near-white by the background's relative luminance (WCAG), so a light tile
     * gets dark letters and a dark tile gets light letters — never a fixed white
     * that disappears on pale hues.
     * @param bg - the `hsl(h s% l%)` string written to `--rsr-tile-bg`.
     * @returns a legible text colour.
     */
    const readableOn = (bg) => {
      const match = /^hsl\(\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*\)$/.exec(String(bg));
      if (match === null) return 'var(--dsw-alias-label-primary)';
      const hue = Number(match[1]);
      const light = Number(match[3]);
      // Same-hue twin of the tile, not black/white: a light, more saturated
      // tint on the medium-dark tile (or a deep, saturated shade if the tile is
      // ever painted light), so the letter stays harmonious with its own colour
      // and still clears the tile behind it.
      return light <= 55
        ? `hsl(${hue} 75% 88%)`  /* pale, vivid tint of the same hue */
        : `hsl(${hue} 70% 22%)`; /* deep, vivid shade of the same hue */
    };

    function installSidebarResize(ctx) {
      const listeners = new AbortController();
      const savedWidthKey = 'dsh.project-icons.compact-sidebar-width.v1';
      let compactWidth;
      try {
        const width = Number(localStorage.getItem(savedWidthKey));
        if (width >= SIDEBAR_MIN_WIDTH && width < 264) compactWidth = width;
      } catch { /* The sidebar remains resizable without storage. */ }
      let sizing;
      let drag;
      let pendingFrame = 0;
      let watchedFrame;

      const nativeTracks = frame => /^(\d+(?:\.\d+)?)px\s+(.+)$/.exec(frame.style.gridTemplateColumns);
      const clearWidth = frame => {
        if (!frame.hasAttribute('data-dsh-sidebar-size')) return;
        frame.removeAttribute('data-dsh-sidebar-size');
        frame.style.removeProperty('--dsh-sidebar-width');
        frame.style.removeProperty('--dsh-sidebar-other-tracks');
      };
      const syncWidth = () => {
        const frame = watchedFrame;
        if (!frame?.isConnected) return;
        const tracks = nativeTracks(frame);
        const width = sizing?.width ?? compactWidth;
        if (!tracks || width === undefined || Number(tracks[1]) !== 264 || width >= 264) {
          clearWidth(frame);
          return;
        }
        const cssWidth = `${width}px`;
        if (frame.style.getPropertyValue('--dsh-sidebar-width') !== cssWidth) {
          frame.style.setProperty('--dsh-sidebar-width', cssWidth);
        }
        if (frame.style.getPropertyValue('--dsh-sidebar-other-tracks') !== tracks[2]) {
          frame.style.setProperty('--dsh-sidebar-other-tracks', tracks[2]);
        }
        frame.toggleAttribute('data-dsh-sidebar-size', true);
      };
      const observer = new MutationObserver(syncWidth);
      const watchFrame = frame => {
        if (watchedFrame === frame) return;
        if (watchedFrame) clearWidth(watchedFrame);
        observer.disconnect();
        watchedFrame = frame;
        observer.observe(frame, { attributes: true, attributeFilter: ['style'], childList: true });
        syncWidth();
      };
      const findInitialFrame = () => {
        const frame = document.querySelector('[data-shell-bottom]')?.parentElement;
        if (!frame) return;
        startupObserver.disconnect();
        watchFrame(frame);
      };
      const startupObserver = new MutationObserver(findInitialFrame);
      if (compactWidth !== undefined) {
        startupObserver.observe(document.documentElement, { childList: true, subtree: true });
        findInitialFrame();
      }

      const resizeTo = x => {
        if (!drag || !sizing) return;
        const requestedWidth = Math.max(SIDEBAR_MIN_WIDTH, Math.round(drag.startWidth + x - drag.startX));
        if (requestedWidth === sizing.width) return;
        sizing.layout.actions.setSidebar(requestedWidth);
        sizing.width = Math.min(requestedWidth, sizing.layout.getSnapshot().layoutInfo.sidebar);
        syncWidth();
      };
      const endDrag = () => {
        if (!drag) return;
        const { frame, handle, pointerId } = drag;
        compactWidth = sizing.width < 264 ? sizing.width : undefined;
        sizing = undefined;
        drag = undefined;
        try {
          if (compactWidth === undefined) localStorage.removeItem(savedWidthKey);
          else localStorage.setItem(savedWidthKey, String(compactWidth));
        } catch { /* Keep the live width. */ }
        cancelAnimationFrame(pendingFrame);
        pendingFrame = 0;
        if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
        frame.removeAttribute('data-dsh-sidebar-resizing');
        syncWidth();
      };
      const startDrag = event => {
        if (drag || event.button !== 0 || event.defaultPrevented) return;
        const handle = event.target instanceof Element ? event.target.closest(SIDEBAR_HANDLE) : null;
        const frame = handle?.parentElement;
        if (!frame?.querySelector(':scope > [data-shell-bottom]') || !nativeTracks(frame)) return;
        // The root registration exposes the same bound layout store used by DSH's handle.
        const entry = ctx.slots.entries('root').find(({ options }) => options.children?.sidebar && options.children?.rightbar);
        const layout = entry?.options.store?.create?.();
        if (typeof layout?.actions?.setSidebar !== 'function' || typeof layout.getSnapshot !== 'function') return;
        const width = parseFloat(getComputedStyle(frame).gridTemplateColumns);
        if (!Number.isFinite(width) || width <= 0) return;

        handle.setPointerCapture(event.pointerId);
        event.preventDefault();
        event.stopPropagation();
        sizing = { layout, width };
        drag = { frame, handle, pointerId: event.pointerId, startWidth: width, startX: event.clientX, latestX: event.clientX };
        watchFrame(frame);
        frame.setAttribute('data-dsh-sidebar-resizing', '');
      };
      const moveDrag = event => {
        if (drag?.pointerId !== event.pointerId) return;
        drag.latestX = event.clientX;
        if (pendingFrame) return;
        pendingFrame = requestAnimationFrame(() => {
          pendingFrame = 0;
          if (drag) resizeTo(drag.latestX);
        });
      };
      const finishDrag = event => {
        if (drag?.pointerId !== event.pointerId) return;
        if (event.type === 'pointerup') resizeTo(event.clientX);
        endDrag();
      };
      const options = { capture: true, signal: listeners.signal };
      document.addEventListener('pointerdown', startDrag, options);
      document.addEventListener('pointermove', moveDrag, options);
      document.addEventListener('pointerup', finishDrag, options);
      document.addEventListener('pointercancel', finishDrag, options);
      document.addEventListener('lostpointercapture', finishDrag, options);
      return () => {
        listeners.abort();
        startupObserver.disconnect();
        observer.disconnect();
        endDrag();
        if (watchedFrame) clearWidth(watchedFrame);
      };
    }

    return {
      inject: ['sessions', 'workspaces', 'slots', 'locale', 'connection'],
      apply(ctx) {
        ctx.effect(() => {
          const style = document.createElement('style');
          style.dataset.plugin = '@local/dsh-project-icons';
          style.textContent = STYLESHEET;
          document.head.appendChild(style);
          return () => style.remove();
        }, 'project-icons: sidebar stylesheet');

        ctx.effect(() => installSidebarResize(ctx), 'project-icons: compact sidebar resize');

        ctx.effect(() => {
          const disposers = [];
          try {
            disposers.push(ctx.locale.register(LOCALE, 'zh', { 'tip.project': '项目' }));
            disposers.push(ctx.locale.register(LOCALE, 'en', { 'tip.project': 'Project' }));
          } catch (error) {
            for (const dispose of disposers.reverse()) dispose();
            throw error;
          }
          return () => { for (const dispose of disposers) dispose(); };
        }, 'project-icons: hover translations');

        ctx.slots.inject(HOVER_SLOT, () => ctx.slots.register({
          name: HOVER_SLOT,
          id: 'project',
          order: 5,
          locale: LOCALE,
        }, ProjectLine));

        /**
         * Paint each rendered row's project icon through a CSS custom property.
         *
         * The icon is a `::before` pseudo-element, so it is never a DOM child
         * React could drop. Reconciliation only writes `--rsr-url`/`--rsr-letter`
         * on the row element (which React does not manage) and is idempotent: it
         * walks the rows that exist now, skips rows already showing the right
         * project, and clears the properties on rows whose project is gone.
         */
        ctx.effect(() => {
          /** The signature last written to each row (weak: rows may unmount). */
          const written = new WeakMap();
          const nativeMenuArtwork = new Map();
          const sessionService = ctx.get('sessions');
          const connection = ctx.get('connection').state;
          const projectionReads = new Set();
          const lastTitles = new Map();
          let disposed = false;
          /**
           * Artwork results, keyed by project path (and `session\0<id>`), each an
           * entry `{ promise, settledAt, ok }`.
           *
           * A *successful* lookup is cached for the page's lifetime. A *failed*
           * lookup (404 / network error) is only cached briefly: the Host may
           * report "no icon" while it is still re-scanning a directory, right
           * after a plugin reload, or after a 60 s discovery-cache refill. If a
           * failure were cached forever, every row of that project would stay a
           * letter tile for the whole session even after the icon became
           * available. So `artworkFor` re-fetches once a failed entry is older
           * than RETRY_MS, letting the row heal on the next reconcile pass.
           */
          const iconCache = new Map();
          // The desktop bridge forwards each concurrent fetch to a local socket.
          // Bound cold-list fan-out even when every row has a different project.
          const pendingIcons = [];
          const iconLifetime = new AbortController();
          let activeIcons = 0;
          const drainIcons = () => {
            if (connection && connection.getSnapshot() !== 'connected') return;
            while (!disposed && activeIcons < 4 && pendingIcons.length) {
              const { url, resolve } = pendingIcons.shift();
              activeIcons++;
              fetch(url, { credentials: 'same-origin',
                signal: AbortSignal.any([iconLifetime.signal, AbortSignal.timeout(10_000)]) })
                .then(response => response.ok ? response.blob() : null)
                .then(blob => resolve(blob && !disposed ? URL.createObjectURL(blob) : null))
                .catch(() => resolve(null))
                .finally(() => { activeIcons--; drainIcons(); });
            }
          };
          /** How long a failed (no-icon) lookup is trusted before retrying. */
          const RETRY_MS = 15_000;

          /**
           * Fetch artwork once, caching success forever and failure for RETRY_MS.
           * @param key - cache key.
           * @param url - absolute Host icon URL.
           * @param now - current timestamp (ms).
           * @returns a promise of an object URL, or of null when it has no icon.
           */
          const lookup = (key, url, now) => {
            const hit = iconCache.get(key);
            if (hit !== undefined) {
              // Reuse a success, or a failure that is still fresh.
              if (hit.pending || hit.ok || now - hit.settledAt < RETRY_MS) return hit.promise;
            }
            const entry = { promise: null, settledAt: now, ok: false, pending: true };
            entry.promise = new Promise(resolve => {
              pendingIcons.push({ url, resolve });
              drainIcons();
            })
              .then((result) => {
                entry.ok = result !== null;
                entry.pending = false;
                entry.settledAt = Date.now();
                return result;
              });
            iconCache.set(key, entry);
            return entry.promise;
          };

          /**
           * The artwork URL for a project, fetched once and reused.
           * @param projectPath - the project directory.
           * @returns a promise of an object URL, or of null when it has no icon.
           */
          const artworkFor = (projectPath) => lookup(projectPath, iconUrl(projectPath), Date.now());

          /**
           * The artwork URL for one Session, resolved Host-side from its log.
           *
           * Cached under its own key space so it can never collide with the
           * per-directory entries above; two Sessions in the same project each
           * hold their own object URL, which is what makes cleanup exact.
           * @param sessionId - the Session whose project icon is requested.
           * @returns a promise of an object URL, or of null when it has no icon.
           */
          const sessionArtworkFor = (sessionId) => lookup(
            `session\u0000${sessionId}`,
            hostUrl(SESSION_ROUTE, `session=${encodeURIComponent(sessionId)}`),
            Date.now(),
          );

          /** Quote a string for use as the `content` value of a pseudo-element. */
          const contentString = (text) => `"${String(text).replace(/["\\]/g, '\\$&')}"`;

          /** Reset every project-icon property on one row. */
          const clearRow = (row) => {
            row.children[1]?.removeAttribute('data-rsr-last-title');
            row.firstElementChild?.removeAttribute(STOPPED_ATTRIBUTE);
            row.removeAttribute('data-rsr-brand');
            row.style.removeProperty('--rsr-url');
            row.style.removeProperty('--rsr-letter');
            row.style.removeProperty('--rsr-tile-bg');
            row.style.removeProperty('--rsr-tile-fg');
            written.delete(row);
          };

          /**
           * Ask for one more reconcile pass after RETRY_MS, so a row whose icon
           * lookup missed (and was therefore unlocked) can heal once the failed
           * cache entry ages out. Coalesced: at most one pending retry exists.
           */
          let retryTimer = 0;
          const retryLater = () => {
            if (retryTimer !== 0) return;
            retryTimer = setTimeout(() => {
              retryTimer = 0;
              schedule();
            }, RETRY_MS);
          };

          const reconcile = () => {
            const workspaces = ctx.get('workspaces').list.getSnapshot();
            const sessions = sessionService.list.getSnapshot();
            const connected = !connection || connection.getSnapshot() === 'connected';
            if (connected && sessions.phase === 'ready') {
              for (const id of lastTitles.keys()) {
                if (!sessions.byId[id]) lastTitles.delete(id);
              }
            }
            // A Session outside every Workspace is DSH's own "no project" case.
            // Only trust it once the Workspace list has actually arrived, or
            // every row would read as ungrouped during the first paint.
            const ungroupedSettled = workspaces.phase === 'ready';

            for (const row of document.querySelectorAll(ROW)) {
              const sessionId = (row.getAttribute('data-row-key') ?? '').slice('session:'.length);
              if (sessionId === '') continue;
              const workspace = workspaceForSession(workspaces, sessionId);
              const summary = sessions.byId[sessionId];
              const projection = sessions.projectionsBySession[sessionId];
              // Harness clears projection values before fetching the new list.
              // Keep only a display fallback, never write it back to the session.
              const titleCell = row.children[1];
              if (summary?.title) lastTitles.set(sessionId, summary.title);
              else if (connected && sessions.phase === 'ready' && (summary?.blank || projection?.state === 'ready')) {
                lastTitles.delete(sessionId);
              }
              const fallback = !summary?.title && !summary?.blank && lastTitles.get(sessionId);
              if (titleCell && fallback && !titleCell.querySelector('input,[contenteditable]')) {
                if (titleCell.getAttribute('data-rsr-last-title') !== fallback) {
                  titleCell.setAttribute('data-rsr-last-title', fallback);
                }
              } else titleCell?.removeAttribute('data-rsr-last-title');
              const stopped = projection?.values[STOPPED_PROJECTION];
              const cell = row.firstElementChild;
              if (stopped === true && !summary?.running) {
                const label = /^zh(?:-|$)/i.test(document.documentElement.lang) ? '任务已停止' : 'Task stopped';
                if (cell?.getAttribute(STOPPED_ATTRIBUTE) !== label) cell?.setAttribute(STOPPED_ATTRIBUTE, label);
              } else {
                cell?.removeAttribute(STOPPED_ATTRIBUTE);
              }

              // Only an unread completion dot can use the stopped-turn marker.
              // Each requested session is automatically re-read on every reconnect.
              if (connected && sessions.phase === 'ready' && stopped === undefined && summary && !summary.blank && !summary.running
                && cell?.querySelector(':scope > [data-state="done"]')
                && !row.hasAttribute('aria-description') && (projection?.state ?? 'idle') === 'idle'
                && projectionReads.size < 2 && !projectionReads.has(sessionId)) {
                projectionReads.add(sessionId);
                void sessionService.refreshProjections(sessionId).catch(() => {}).finally(() => {
                  projectionReads.delete(sessionId);
                  if (!disposed) schedule();
                });
              }
              if (!connected) continue;
              const projectPath = workspace?.path ?? summary?.cwd;
              const label = workspace?.title ?? summary?.title ?? sessionId;
              const hasPath = projectPath !== undefined && projectPath !== '';
              const branded = isChatWorkspace(workspace) || isChatPath(projectPath)
                || (ungroupedSettled && workspace === undefined);
              const signature = `${sessionId}\u0000${projectPath ?? ''}\u0000${label}\u0000${branded ? 'brand' : ''}`;

              if (written.get(row) === signature) continue;
              written.set(row, signature);

              // A chat workspace has no project to draw, so the DeepSeek mark
              // replaces both the artwork lookup and the letter fallback.
              if (branded) {
                row.setAttribute('data-rsr-brand', '');
                row.style.setProperty('--rsr-letter', '""');
                row.style.removeProperty('--rsr-url');
                row.style.setProperty('--rsr-tile-bg', 'transparent');
                row.style.removeProperty('--rsr-tile-fg');
                continue;
              }
              row.removeAttribute('data-rsr-brand');

              // A row with no known project still gets a letter tile: a freshly
              // opened project settles its Workspace a tick later, and a blank
              // gutter would flash. The next reconcile swaps in the artwork.
              if (!hasPath) {
                row.style.setProperty('--rsr-letter', contentString(initialOf(label)));
                row.style.removeProperty('--rsr-url');
                const tile = tileColour(projectPath ?? label);
                row.style.setProperty('--rsr-tile-bg', tile);
                row.style.setProperty('--rsr-tile-fg', readableOn(tile));
                // The project is unknown, but the Session is not, and the
                // Host can read the directory straight from its log. Only after
                // that also fails does the letter tile stand, so a step refresh
                // that has not delivered the catalog yet never degrades a row.
                sessionArtworkFor(sessionId).then((url) => {
                  if (written.get(row) !== signature || !row.isConnected) return;
                  if (url === null) { retryLater(); return; }
                  row.style.setProperty('--rsr-url', `url("${url}")`);
                  row.style.setProperty('--rsr-letter', '""');
                  row.style.setProperty('--rsr-tile-bg', 'transparent');
                  row.style.removeProperty('--rsr-tile-fg');
                });
                continue;
              }

              // Show the letter immediately so the gutter is never empty while
              // the artwork is fetched; the background image replaces it on arrival.
              row.style.setProperty('--rsr-letter', '""');
              row.style.removeProperty('--rsr-url');
              row.style.setProperty('--rsr-tile-bg', 'transparent');
              const pendingSignature = signature;
              artworkFor(projectPath).then((url) => {
                // The row may have been reused for another project by now.
                if (written.get(row) !== pendingSignature || !row.isConnected) return;
                if (url === null) {
                  row.style.setProperty('--rsr-letter', contentString(initialOf(label)));
                  row.style.removeProperty('--rsr-url');
                  const tile = tileColour(projectPath ?? label);
                  row.style.setProperty('--rsr-tile-bg', tile);
                  row.style.setProperty('--rsr-tile-fg', readableOn(tile));
                  // A miss may be transient (Host still scanning, plugin reload,
                  // cache refill). Unlock the row so a later pass retries once the
                  // cached failure ages out, instead of freezing the letter tile.
                  if (written.get(row) === pendingSignature) written.delete(row);
                  retryLater();
                  return;
                }
                row.style.setProperty('--rsr-url', `url("${url}")`);
                row.style.setProperty('--rsr-letter', '""');
                row.style.setProperty('--rsr-tile-bg', 'transparent');
                row.style.removeProperty('--rsr-tile-fg');
              });
            }

            // Workspace (project) rows: the session loop above keys a row by its
            // owning project, but a project row instead carries
            // `workspace:<workspaceId>`, so the registry is consulted directly for
            // the directory to read artwork from. A row whose workspace has no
            // known path, or a project without an icon, keeps the shipped folder
            // glyph untouched.
            const byWorkspaceId = new Map(
              workspaces.items.map((item) => [String(item.workspaceId), item]),
            );
            syncNativeWorkspaceMenu(byWorkspaceId, nativeMenuArtwork);
            for (const row of document.querySelectorAll(WORKSPACE_ROW)) {
              const workspaceId = (row.getAttribute('data-row-key') ?? '').slice('workspace:'.length);
              const projectPath = byWorkspaceId.get(workspaceId)?.path;
              const signature = `workspace\u0000${projectPath ?? ''}`;

              if (written.get(row) === signature) continue;
              written.set(row, signature);

              if (projectPath === undefined || projectPath === '') {
                row.removeAttribute(WORKSPACE_ARTWORK);
                row.style.removeProperty('--wsr-url');
                continue;
              }

              const pendingSignature = signature;
              artworkFor(projectPath).then((url) => {
                // The row may have been reused for another project by now.
                if (written.get(row) !== pendingSignature || !row.isConnected) return;
                if (url === null) {
                  row.removeAttribute(WORKSPACE_ARTWORK);
                  row.style.removeProperty('--wsr-url');
                  if (written.get(row) === pendingSignature) written.delete(row);
                  retryLater();
                  return;
                }
                row.style.setProperty('--wsr-url', `url("${url}")`);
                row.setAttribute(WORKSPACE_ARTWORK, '');
              });
            }
          };

          /**
           * Reconcile on a frame, serialized through `frame`.
           *
           * The catalog subscriptions and the structural mutation observer both
           * request a pass. Passes are serialized so a change that lands during a
           * reconcile (React re-rendering a row) queues exactly one more pass
           * instead of interleaving. Writing a custom property does not add or
           * remove nodes, so the observer (childList only) does not loop on it.
           */
          let frame = 0;
          let running = false;
          let dirty = false;
          const schedule = () => {
            if (running) { dirty = true; return; }
            if (frame !== 0) return;
            frame = requestAnimationFrame(() => {
              frame = 0;
              running = true;
              try {
                reconcile();
              } finally {
                running = false;
                if (dirty) { dirty = false; schedule(); }
              }
            });
          };

          // Row components remount on list changes; observe only structural
          // changes so the icon follows rows that appear without a catalog tick
          // (expanding a project, reveal-after-search, drag settle).
          const targets = `${ROW}, ${WORKSPACE_ROW}, [role="menu"]`;
          const observer = new MutationObserver(records => {
            for (const { target, addedNodes } of records) {
              if (target.closest?.(targets)) return schedule();
              for (const node of addedNodes) {
                if (node.nodeType === 1 && (node.matches(targets) || node.querySelector(targets))) return schedule();
              }
            }
          });
          observer.observe(document.body, { childList: true, subtree: true });

          const stopSessions = sessionService.list.subscribe(schedule);
          const stopConnection = connection?.subscribe(() => { drainIcons(); schedule(); });
          const stopWorkspaces = ctx.get('workspaces').list.subscribe(schedule);
          schedule();

          return () => {
            disposed = true;
            iconLifetime.abort();
            for (const { resolve } of pendingIcons.splice(0)) resolve(null);
            if (frame !== 0) cancelAnimationFrame(frame);
            if (retryTimer !== 0) clearTimeout(retryTimer);
            observer.disconnect();
            stopSessions();
            stopConnection?.();
            stopWorkspaces();
            for (const { image } of nativeMenuArtwork.values()) image.remove();
            nativeMenuArtwork.clear();
            for (const row of document.querySelectorAll(ROW)) clearRow(row);
            for (const row of document.querySelectorAll(WORKSPACE_ROW)) {
              row.removeAttribute(WORKSPACE_ARTWORK);
              row.style.removeProperty('--wsr-url');
            }
            for (const entry of iconCache.values()) {
              entry.promise.then((url) => { if (url !== null) URL.revokeObjectURL(url); }).catch(() => {});
            }
          };
        }, 'project-icons: project icon (pseudo-element)');
      },
    };
  },
});
