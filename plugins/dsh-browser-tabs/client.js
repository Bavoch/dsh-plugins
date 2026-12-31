window.__ModuleLoader__.load({
  id: '@local/dsh-browser-tabs',
  factory(require) {
    const { createElement: h, Fragment, useLayoutEffect, useState } = require('react');
    const { createPortal } = require('react-dom');
    const id = '@local/dsh-browser-tabs';
    const browser = '@deepseek-ai/dsh-client-ui-sidebar-browser';
    const titleSlot = 'sidebar.right.pane.tab.title';
    const menuSlot = 'sidebar.right.tab.menu.item';
    const overlaySlot = 'shell.overlay';
    const panelSelector = '[data-sidebar-right-session][data-sidebar-right-open]';
    const css = `
      /* BrowserBody shares this placeholder with the idle address prompt.
         Only suppress the loading text while the browser viewport is busy. */
      [data-sidebar-right-session] [aria-busy="true"] > [class$="_viewport"][aria-label]
        + [class$="_placeholder"] > [class$="_start"] {
        display: none;
      }
      [data-dockkit-strip]:has(> [data-dsh-browser-tabs-new-host] > .dsh-browser-tabs-new) [data-dockkit-add-tab] {
        display: none;
      }
      .dsh-browser-tabs-new {
        display: inline-flex; flex: none; align-items: center; justify-content: center;
        width: 28px; height: 28px; padding: 0; border: 0; border-radius: var(--dsw-radius-sm);
        background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer;
        pointer-events: auto; -webkit-app-region: no-drag;
      }
      .dsh-browser-tabs-copy {
        display: flex; width: 100%; min-height: 32px; align-items: center; gap: 8px; padding: 4px 8px;
        border: 0; border-radius: var(--dsw-radius-sm); background: transparent;
        color: var(--dsw-alias-label-primary); font: inherit; text-align: start; cursor: pointer;
      }
      .dsh-browser-tabs-new:is(:hover, :focus-visible), .dsh-browser-tabs-copy:is(:hover, :focus-visible) {
        background: var(--dsw-alias-interactive-bg-hover);
      }
    `;

    function icon(path) {
      return h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d: path, stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round', strokeLinejoin: 'round' }));
    }

    function visibleTabGroups() {
      const targets = [];
      for (const panel of document.querySelectorAll(panelSelector)) {
        if (panel.closest('[hidden], [aria-hidden="true"]')) continue;
        const sessionId = panel.dataset.sidebarRightSession;
        for (const tabs of panel.querySelectorAll('[data-dockkit-strip] [data-dockkit-strip-tabs]')) {
          if (!sessionId || !tabs.dataset.dockkitStripTabs || tabs.closest('[data-sidebar-right-session]') !== panel) continue;
          if (tabs.closest('[hidden], [aria-hidden="true"]')) continue;
          targets.push({ tabs, sessionId, paneId: tabs.dataset.dockkitStripTabs });
        }
      }
      return targets;
    }

    function NewTabButton({ target, t, sidebar, tabTypes, menus }) {
      const { tabs, sessionId, paneId } = target;
      const [host] = useState(() => document.createElement('span'));
      useLayoutEffect(() => {
        // Keep the control next to the chips and outside their horizontal scroll area.
        host.style.display = 'contents';
        host.setAttribute('data-dsh-browser-tabs-new-host', '');
        tabs.after(host);
        return () => host.remove();
      }, [host, tabs]);
      const label = t('newTab');
      return createPortal(h('button', {
        type: 'button', className: 'dsh-browser-tabs-new', 'aria-label': label, title: label,
        'data-window-drag-exclude': true,
        onClick: event => {
          event.stopPropagation();
          if (!host.isConnected || tabs.dataset.dockkitStripTabs !== paneId
              || tabs.closest(panelSelector)?.dataset.sidebarRightSession !== sessionId || sidebar.mounted.getSnapshot() !== sessionId) {
            menus.notify(t('newTabFailed'));
            return;
          }
          try {
            const guide = tabTypes.get('guide');
            const actions = sidebar.adopted.get(sessionId)?.store.actions;
            if (!guide || !actions) {
              menus.notify(t('newTabFailed'));
              return;
            }
            // A unique address keeps the native Start view without revealing its singleton page.
            const contentId = `sidebar://guide/${crypto.randomUUID()}`;
            actions.openContent(sessionId, {
              kind: guide.kind, contentId, title: guide.title(contentId), paneId, revealIfOpened: false,
            }, tabId => sidebar.tabDomain.navigate(sessionId, tabId, { address: contentId, params: undefined }));
          } catch { menus.notify(t('newTabFailed')); }
        },
      }, icon('M8 3.5v9m-4.5-4.5h9')), host);
    }

    function NewTabButtons({ t, sidebar, tabTypes, menus }) {
      const [targets, setTargets] = useState([]);
      useLayoutEffect(() => {
        let frame = 0;
        const sync = () => {
          frame = 0;
          const next = visibleTabGroups();
          setTargets(current => current.length === next.length
            && current.every((target, index) => target.tabs === next[index].tabs
              && target.sessionId === next[index].sessionId && target.paneId === next[index].paneId) ? current : next);
        };
        const observer = new MutationObserver(() => {
          if (!frame) frame = requestAnimationFrame(sync);
        });
        observer.observe(document.body, {
          childList: true, subtree: true, attributes: true,
          attributeFilter: ['hidden', 'aria-hidden', 'data-sidebar-right-open', 'data-sidebar-right-session', 'data-dockkit-strip-tabs'],
        });
        sync();
        return () => {
          observer.disconnect();
          cancelAnimationFrame(frame);
        };
      }, []);
      return h(Fragment, null, h('style', null, css), targets.map(target =>
        h(NewTabButton, { key: `${target.sessionId}/${target.paneId}`, target, t, sidebar, tabTypes, menus })));
    }

    return {
      inject: ['slots', 'locale', 'sidebarRight', 'sidebarRightTabs', 'contextMenus'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(id, {
          zh: { newTab: '新建标签页', duplicate: '复制标签页', openGuide: '打开「开始」页', newTabFailed: '无法新建标签页', copyFailed: '无法复制标签页' },
          en: { newTab: 'New tab', duplicate: 'Duplicate tab', openGuide: 'Open Start tab', newTabFailed: 'Could not create a new tab', copyFailed: 'Could not duplicate the tab' },
        }), 'browser tabs: locale');
        const sidebar = ctx.sidebarRight;
        const tabTypes = ctx.sidebarRightTabs;
        const menus = ctx.contextMenus;
        const t = ctx.locale.bind(id);
        ctx.effect(() => menus.register({
          id: `${id}.guide`, target: 'tab', order: 90,
          resolve({ sessionId, paneId, tab }) {
            if (tab.kind === 'guide') return [];
            return [{
              id: 'open-guide', label: t('openGuide'),
              run: () => sidebar.openTabIn(sessionId, 'guide', { paneId, revealIfOpened: false }),
            }];
          },
        }), 'browser tabs: start page menu item');
        ctx.effect(() => ctx.slots.inject(overlaySlot, () => ctx.slots.register({
          name: overlaySlot, id, locale: id,
        }, props => h(NewTabButtons, { ...props, sidebar, tabTypes, menus }))), 'browser tabs: new button');

        ctx.effect(() => ctx.slots.inject(menuSlot, () => {
          // Share the existing session-scoped Browser store with the built-in title.
          const store = ctx.slots.entriesOfSlot(titleSlot).find(entry => entry.options.key === browser)?.store;
          if (!store) return;
          function DuplicateTab({ tab, sessionId, dismiss, useStore, t }) {
            const url = useStore(state => {
              const saved = state.byTab[tab.id];
              return saved?.entries[saved.index]?.url;
            });
            if (tab.kind !== 'browser') return null;
            const duplicate = () => {
              const target = menus.active.getSnapshot();
              if (target?.kind !== 'tab' || target.value.sessionId !== sessionId || target.value.tab.id !== tab.id) return;
              dismiss();
              if (!sidebar.menuTabs(sessionId, target.value.paneId, tab.id).close) {
                menus.notify(t('copyFailed'));
                return;
              }
              try {
                const options = { paneId: target.value.paneId };
                if (url) options.params = { url };
                sidebar.openTabIn(sessionId, 'browser', options);
              } catch { menus.notify(t('copyFailed')); }
            };
            return h('button', { type: 'button', role: 'menuitem', className: 'dsh-browser-tabs-copy', onClick: duplicate },
              icon('M5 5V3h8v8h-2M3 5h8v8H3z'), t('duplicate'));
          }
          return ctx.slots.register({ name: menuSlot, id, locale: id, store }, DuplicateTab);
        }), 'browser tabs: duplicate menu item');
      },
    };
  },
});
