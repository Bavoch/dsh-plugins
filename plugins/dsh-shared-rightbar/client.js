window.__ModuleLoader__.load({
  id: '@local/dsh-shared-rightbar',
  factory(require) {
    const React = require('react');
    const RIGHTBAR = 'rightbar';
    const CORNER = 'conversation.session.header.corner';
    const HOLD = '@local/dsh-shared-rightbar';
    const noop = () => {};

    function rememberActiveTab(sidebar) {
      const selections = new Map();
      const keyFor = sessionId => `dsh.shared-rightbar.active-tab.v1.${sessionId}`;
      let selectedId;
      let ownerId;
      let frame = 0;
      let unsubscribe = noop;

      function track(sessionId, sharedId) {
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
          let restorePending = true;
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
      const trackActiveTab = rememberActiveTab(ctx.sidebarRight);
      let native = views.getSnapshot();

      const project = next => {
        native = next;
        const selected = next.find(view => view.selected);
        let shared = selected;
        if (selected) {
          const cwd = ctx.sessions.list.getSnapshot().byId[selected.sessionId]?.cwd;
          if (cwd !== undefined) {
            const saved = workspaces.get(cwd);
            const retained = next.find(view => view.reference === saved?.reference);
            if (retained) {
              shared = retained;
            } else {
              // Retain the workspace's actual panel and its existing tab identities.
              workspaces.set(cwd, selected);
              selected.retainTab(HOLD, lifetime.signal);
            }
          }
        }

        trackActiveTab(selected?.sessionId, shared?.sessionId);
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
      return () => {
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
      inject: ['slots', 'sessions', 'sidebarRight'],
      apply(ctx) {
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
