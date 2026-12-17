window.__ModuleLoader__.load({
  id: '@local/dsh-shared-rightbar',
  factory(require) {
    const React = require('react');
    const RIGHTBAR = 'rightbar';
    const CORNER = 'conversation.session.header.corner';
    const HOLD = '@local/dsh-shared-rightbar';
    const FRAME_KEY = 'dsh.shared-rightbar.frame.v1';
    const ownerKey = cwd => `dsh.shared-rightbar.workspace-owner.v1.${cwd}`;
    const noop = () => {};

    function readState(key) {
      try { return JSON.parse(localStorage.getItem(key)); }
      catch { return null; }
    }

    function writeState(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); }
      catch { /* The live layout is still usable. */ }
    }

    function rememberFrame(ctx) {
      const entry = ctx.slots.entries('root').find(({ options }) => options.children?.sidebar && options.children?.rightbar);
      const frame = entry?.options.store?.create?.();
      if (!frame?.store?.set) return;

      const saved = readState(FRAME_KEY);
      const snapshot = frame.getSnapshot();
      const info = snapshot.layoutInfo;
      let sidebarWidth = Number.isFinite(saved?.sidebarWidth)
        ? Math.min(420, Math.max(264, saved.sidebarWidth)) : info.sidebar || 280;
      const rightbarWidth = Number.isFinite(saved?.rightbarWidth) && saved.rightbarWidth > 0 ? saved.rightbarWidth : info.rightbar;
      if (saved) {
        // Restore preferred widths before the rightbar reports that its dock is open.
        frame.store.set({ ...snapshot, layoutInfo: {
          ...info,
          sidebar: saved.sidebarCollapsed === true ? 0 : sidebarWidth,
          narrowExpanded: saved.narrowExpanded === true,
          rightbar: rightbarWidth,
        } });
      }

      let pendingPanel = typeof saved?.mainPanel === 'string' ? saved.mainPanel : null;
      const interaction = new AbortController();
      const restorePanel = () => {
        if (pendingPanel === null || !ctx.slots.entries('main').some(({ options }) => options.key === pendingPanel)) return;
        const panel = pendingPanel;
        pendingPanel = null;
        interaction.abort();
        // Applying presentation alone leaves native session restoration in progress.
        frame.actions.selectPanel(panel);
      };

      let previous;
      let collapsed = frame.getSnapshot().layoutInfo.sidebar === 0;
      const sync = () => {
        const { layoutInfo, panelInfo } = frame.getSnapshot();
        const wasCollapsed = collapsed;
        collapsed = layoutInfo.sidebar === 0;
        if (wasCollapsed && !collapsed && layoutInfo.sidebar !== sidebarWidth) {
          frame.actions.setSidebar(sidebarWidth);
          return;
        }
        if (layoutInfo.sidebar !== 0) sidebarWidth = layoutInfo.sidebar;
        const state = {
          sidebarWidth,
          sidebarCollapsed: collapsed,
          narrowExpanded: layoutInfo.narrowExpanded,
          rightbarWidth: layoutInfo.rightbar,
          mainPanel: pendingPanel ?? panelInfo.activePanelId,
        };
        const serialized = JSON.stringify(state);
        if (serialized === previous) return;
        previous = serialized;
        writeState(FRAME_KEY, state);
      };
      if (pendingPanel !== null) {
        const cancelPanel = () => {
          pendingPanel = null;
          interaction.abort();
          sync();
        };
        for (const type of ['pointerdown', 'keydown']) {
          document.addEventListener(type, cancelPanel, { capture: true, signal: interaction.signal });
        }
      }
      const unsubscribe = frame.subscribe(sync);
      const unwatchPanels = ctx.slots.subscribe('main', restorePanel);
      restorePanel();
      sync();
      return () => {
        interaction.abort();
        unsubscribe();
        unwatchPanels();
      };
    }

    function rememberActiveTab(sidebar) {
      const selections = new Map();
      const keyFor = sessionId => `dsh.shared-rightbar.active-tab.v1.${sessionId}`;
      let selectedId;
      let ownerId;
      let frame = 0;
      let unsubscribe = noop;

      function track(sessionId, sharedId, presentation) {
        if (sessionId === selectedId && sharedId === ownerId) return;
        unsubscribe();
        unsubscribe = noop;
        cancelAnimationFrame(frame);
        selectedId = sessionId;
        ownerId = sharedId;
        if (!sessionId || !sharedId) return;

        const attach = () => {
          const store = sidebar.adopted.get(sharedId)?.store;
          if (!store) {
            frame = requestAnimationFrame(attach);
            return;
          }
          const layoutOf = () => store.getSnapshot().bySession[sharedId]?.layout;
          // Width lives on the shared frame. Only the dock mode and visibility
          // belong to the session; let the destination seed its own content.
          if (presentation) {
            if (layoutOf()?.mode !== presentation.mode) store.actions.setMode(sharedId, presentation.mode);
            if (layoutOf()?.expanded !== presentation.expanded) store.actions.setExpanded(sharedId, presentation.expanded);
          }
          // A reused blank must adopt the live tab of the shared dock.
          // Restoring its previous selection here would switch the dock back.
          let restorePending = presentation?.source !== sharedId;
          const sync = () => {
            let layout = layoutOf();
            if (!layout) return;
            if (restorePending) {
              restorePending = false;
              let saved = selections.get(sessionId);
              if (!saved) {
                try { saved = JSON.parse(localStorage.getItem(keyFor(sessionId))); }
                catch { /* Keep using the live selection when storage is unavailable. */ }
              }
              const tab = layout.tabs[saved?.tabId];
              if (tab && tab.kind === saved.kind && tab.contentId === saved.contentId) {
                store.actions.focusTab(sharedId, tab.id);
                layout = layoutOf();
              }
            }
            const tab = layout.tabs[layout.nodes[layout.activePaneId]?.activeTabId];
            if (!tab) return;
            const previous = selections.get(sessionId);
            if (previous?.tabId === tab.id && previous.kind === tab.kind && previous.contentId === tab.contentId) return;
            const saved = { tabId: tab.id, kind: tab.kind, contentId: tab.contentId };
            selections.set(sessionId, saved);
            try { localStorage.setItem(keyFor(sessionId), JSON.stringify(saved)); }
            catch { /* The in-memory selection still works. */ }
          };
          unsubscribe = store.subscribe(sync);
          sync();
        };
        attach();
      }

      return track;
    }

    function shareWorkspaceViews(ctx, views) {
      const set = views.set;
      const lifetime = new AbortController();
      const workspaces = new Map();
      const attemptedRestorations = new Set();
      const trackActiveTab = rememberActiveTab(ctx.sidebarRight);
      let native = views.getSnapshot();
      const workspace = ctx.uiWorkspace;
      const original = Object.getOwnPropertyDescriptor(workspace, 'openWorkspace');
      const openWorkspace = workspace.openWorkspace;
      let pending;

      // Both the shortcut and the workspace button open a fresh or reusable
      // blank via openWorkspace. Ordinary chat navigation uses openSession.
      function openBlank(workspaceId, beforeOpen, ...args) {
        const source = views.getSnapshot().find(view => view.selected)?.sessionId;
        const layout = ctx.sidebarRight.adopted.get(source)?.store.getSnapshot().bySession[source]?.layout;
        if (!layout) return openWorkspace.call(this, workspaceId, beforeOpen, ...args);
        const { expanded, mode } = layout;
        return openWorkspace.call(this, workspaceId, id => {
          beforeOpen?.(id);
          if (!lifetime.signal.aborted && id !== workspace.selection.getSnapshot().sessionId) {
            pending = { id, source, expanded, mode };
          }
        }, ...args);
      }

      function restoreOwner(cwd, ownerId, sessionId) {
        // Wait for the native selection change to finish before navigating again.
        queueMicrotask(() => {
          if (lifetime.signal.aborted || attemptedRestorations.has(cwd)
              || native.find(view => view.selected)?.sessionId !== sessionId) return;
          const workspace = ctx.uiWorkspace;
          const target = workspace.selection.getSnapshot();
          if (target.sessionId !== sessionId) return;
          attemptedRestorations.add(cwd);
          const panel = ctx.layout.panelInfo.getSnapshot().activePanelId;
          try {
            try {
              workspace.openSession(ownerId);
            } finally {
              // Keep the original chat (including a subagent address) in the main view.
              if (workspace.selection.getSnapshot().sessionId !== sessionId) {
                workspace.openSession(target.subagentAddress ?? sessionId);
              }
              if (panel !== null) ctx.layout.selectPanel(panel);
            }
          } catch (error) {
            console.warn('Shared right sidebar could not restore its workspace owner:', error);
          }
          if (!workspaces.has(cwd)) {
            project(native);
          }
        });
      }

      const project = next => {
        native = next;
        const selected = next.find(view => view.selected);
        let shared = selected;
        if (selected) {
          const { byId } = ctx.sessions.list.getSnapshot();
          const cwd = byId[selected.sessionId]?.cwd;
          if (cwd !== undefined) {
            const saved = workspaces.get(cwd);
            const retained = next.find(view => view.reference === saved?.reference);
            if (retained) {
              shared = retained;
            } else {
              const ownerId = saved ? null : readState(ownerKey(cwd));
              if (!attemptedRestorations.has(cwd) && typeof ownerId === 'string' && ownerId !== selected.sessionId && byId[ownerId]?.cwd === cwd
                  && !ctx.workspaces.list.getSnapshot().archivedSessionIds.includes(ownerId)) {
                restoreOwner(cwd, ownerId, selected.sessionId);
                set(next);
                return;
              }
              // Retain the workspace's actual panel and its existing tab identities.
              workspaces.set(cwd, selected);
              writeState(ownerKey(cwd), selected.sessionId);
              selected.retainTab(HOLD, lifetime.signal);
            }
          }
        }

        const presentation = selected && pending?.id === selected.sessionId ? pending : undefined;
        if (selected) pending = undefined;
        trackActiveTab(selected?.sessionId, shared?.sessionId, presentation);
        if (shared === selected) {
          set(next);
          return;
        }
        set(next.map(view => {
          const foreground = view === shared;
          return foreground === view.selected ? view : { ...view, selected: foreground };
        }));
      };

      views.set = project;
      project(native);
      workspace.openWorkspace = openBlank;
      return () => {
        // Cordis may proxy method reads. Compare the actual installed function.
        if (Object.getOwnPropertyDescriptor(workspace, 'openWorkspace')?.value === openBlank) {
          if (original) Object.defineProperty(workspace, 'openWorkspace', original);
          else delete workspace.openWorkspace;
        }
        trackActiveTab(undefined, undefined);
        views.set = set;
        set(native);
        lifetime.abort();
      };
    }

    function registerExpander(ctx, views, native) {
      const sidebar = ctx.sidebarRight;
      const actions = {
        setExpanded(sessionId, expanded) {
          if (sidebar.mounted.getSnapshot() === sessionId && sidebar.isExpanded() !== expanded) {
            sidebar.toggleExpanded();
          }
        },
      };

      function SharedExpand(props) {
        const sessionId = React.useSyncExternalStore(views.subscribe, () =>
          views.getSnapshot().find(view => view.selected)?.sessionId);

        // The native header belongs to the chat Session. Point its expand control
        // at the same adopted store that the shared rightbar seat is rendering.
        const getStore = () => sidebar.adopted.get(sessionId)?.store;
        const subscribe = React.useCallback(listener =>
          sidebar.adopted.get(sessionId)?.store.subscribe(listener) ?? noop, [sessionId]);
        const useStore = select => React.useSyncExternalStore(subscribe, () =>
          select(getStore()?.getSnapshot() ?? { bySession: {} }));

        if (sessionId === undefined) return null;
        return React.createElement(native.component, { ...props, sessionId, useStore, actions });
      }

      return ctx.slots.register({
        name: CORNER,
        priority: (native.options.priority ?? 0) - 1,
        locale: native.locale,
        inject: native.inject,
      }, SharedExpand);
    }

    return {
      inject: ['slots', 'sessions', 'workspaces', 'uiWorkspace', 'layout', 'sidebarRight'],
      apply(ctx) {
        ctx.effect(() => rememberFrame(ctx), 'shared-rightbar: restore frame');
        ctx.effect(() => {
          const style = document.createElement('style');
          style.dataset.plugin = '@local/dsh-shared-rightbar';
          style.textContent = `
[data-sidebar-right-session] :has(> [data-dockkit-host="dock"]) > [data-dockkit-divider]::before {
  left: -1px;
  width: 2px;
  background: #000;
}
`;
          document.head.append(style);
          return () => style.remove();
        }, 'shared-rightbar: split divider');
        ctx.effect(() => {
          let restore;
          const setup = () => {
            if (restore) return;
            const rightbar = ctx.slots.entriesOfSlot(RIGHTBAR)[0];
            const expander = ctx.slots.entriesOfSlot(CORNER)[0];
            const views = rightbar?.inject?.().hooks?.views;
            if (!views || !expander) return;
            if (typeof views.set !== 'function' || !ctx.sidebarRight.adopted?.get) {
              throw new Error('Shared Right Sidebar requires the DeepSeek Harness 0.2.2-rc.5 rightbar.');
            }

            const unshare = shareWorkspaceViews(ctx, views);
            try {
              const unregister = registerExpander(ctx, views, expander);
              restore = () => {
                unregister();
                unshare();
              };
            } catch (error) {
              unshare();
              throw error;
            }
          };
          const unwatchRightbar = ctx.slots.subscribe(RIGHTBAR, setup);
          const unwatchCorner = ctx.slots.subscribe(CORNER, setup);
          setup();
          return () => {
            unwatchCorner();
            unwatchRightbar();
            restore?.();
          };
        }, 'shared-rightbar: workspace views');
      },
    };
  },
});
