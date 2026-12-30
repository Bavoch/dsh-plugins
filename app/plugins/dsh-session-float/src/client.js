export function createPlugin(require) {
  const React = require('react');
  const h = React.createElement;
  const PKG = '@dsh-local/view-813a64c8-d051-4570-bbcf-e0f8a6410c93';
  const PANEL = PKG + ':windows';
  const BODY = PKG + ':body';
  const NS = PKG + ':ui';
  const words = {
    zh: { title: '多会话浮窗', pop: '弹出为浮窗', focus: '定位浮窗', back: '放回主区',
      hint: '在左侧会话的操作菜单中选择“弹出为浮窗”。可同时展示多个会话，拖动标题栏自由摆放。',
      help: '浮窗沿用原会话和实时状态。点击左侧同一会话或“放回主区”即可恢复正常打开。',
      empty: '还没有弹出的会话', loading: '正在打开原会话…', failed: '会话打开失败',
      running: '运行中', idle: '空闲', waiting: '等待交互', unknown: '同步中', untitled: '未命名会话',
      move: '拖动标题栏移动；聚焦标题栏后可用方向键微调位置', dismiss: '关闭提示',
      moved: '该会话已在浮窗中显示。', notice: '无法完成操作', unavailable: '会话展示组件暂不可用，请放回主区。' },
    en: { title: 'Session windows', pop: 'Pop out session', focus: 'Focus window', back: 'Return to main',
      hint: 'Choose “Pop out session” in a left-sidebar session menu. Open several sessions and drag their title bars to arrange them.',
      help: 'Windows share the original conversation and live state. Select the same sidebar session or “Return to main” to open it normally.',
      empty: 'No sessions popped out yet', loading: 'Opening original session…', failed: 'Could not open session',
      running: 'Running', idle: 'Idle', waiting: 'Needs input', unknown: 'Syncing', untitled: 'Untitled session',
      move: 'Drag to move; focus the title bar and use arrow keys to adjust position', dismiss: 'Dismiss notice',
      moved: 'This session is displayed in a floating window.', notice: 'Could not complete action', unavailable: 'Conversation display is unavailable. Return this session to the main area.' },
  };
  const css = `
.dsh-multi813{font:inherit;color:var(--dsw-alias-label-primary)}
.dsh-multi813-head,.dsh-multi813-window,.dsh-multi813-item,.dsh-multi813-page{box-sizing:border-box}
.dsh-multi813-head button,.dsh-multi813-item button,.dsh-multi813-notice button{font:inherit;color:inherit;cursor:pointer;border:0;background:transparent;border-radius:8px}
.dsh-multi813-head button:hover,.dsh-multi813-item button:hover,.dsh-multi813-notice button:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-multi813-head button:focus-visible,.dsh-multi813-item button:focus-visible,.dsh-multi813-notice button:focus-visible,.dsh-multi813-drag:focus-visible{outline:2px solid var(--dsw-alias-label-primary);outline-offset:2px}
.dsh-multi813-layer{position:fixed;inset:calc(var(--dsh-frame-top-clearance,0px) + 8px) 8px 8px;pointer-events:none;z-index:40}
.dsh-multi813-window{position:fixed;display:flex;flex-direction:column;pointer-events:auto;min-width:0;min-height:0;background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l3);border-radius:12px;overflow:hidden;box-shadow:0 6px 24px var(--dsw-alias-border-l3)}
.dsh-multi813-window:focus-within{border-color:var(--dsw-alias-label-secondary)}
.dsh-multi813-head{display:flex;align-items:center;gap:8px;flex:none;min-height:44px;padding:6px 10px;border-bottom:1px solid var(--dsw-alias-border-l3);background:var(--dsw-alias-bg-base)}
.dsh-multi813-drag{display:flex;align-items:center;gap:8px;min-width:0;flex:1;align-self:stretch;cursor:grab;touch-action:none;user-select:none;border-radius:4px}
.dsh-multi813-drag:active{cursor:grabbing}.dsh-multi813-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;font-size:13px}
.dsh-multi813-status{flex:none;max-width:90px;overflow:hidden;text-overflow:ellipsis;font-size:11px;color:var(--dsw-alias-label-secondary)}
.dsh-multi813-head button{flex:none;white-space:nowrap;padding:5px 8px;font-size:12px;border:1px solid var(--dsw-alias-border-l3)}
.dsh-multi813-content{display:flex;flex:1;min-height:0;min-width:0;flex-direction:column;overflow:hidden}
.dsh-multi813-message{padding:24px;overflow:auto;font-size:13px;line-height:1.7;overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary)}
.dsh-multi813-page{padding:calc(var(--dsh-frame-top-clearance,0px) + 28px) 28px 28px;padding-left:max(28px,var(--dsh-frame-leading-clearance,0px));height:100%;overflow:auto}
.dsh-multi813-page h1{font-size:20px;margin:0 0 12px}.dsh-multi813-page p{max-width:640px;line-height:1.7;color:var(--dsw-alias-label-secondary);font-size:13px}
.dsh-multi813-list{display:flex;flex-direction:column;gap:8px;max-width:700px;margin-top:24px}
.dsh-multi813-item{display:flex;align-items:center;gap:12px;padding:12px;border:1px solid var(--dsw-alias-border-l3);border-radius:10px}
.dsh-multi813-item span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}
.dsh-multi813-item button{flex:none;padding:6px 9px;font-size:12px}
.dsh-multi813-notice{position:fixed;bottom:20px;left:50%;transform:translateX(-50%);max-width:calc(100vw - 40px);display:flex;gap:12px;padding:12px 16px;pointer-events:auto;background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l3);border-radius:10px;z-index:100;font-size:13px;overflow-wrap:anywhere}
@media(max-width:450px){.dsh-multi813-status{display:none}.dsh-multi813-item{flex-wrap:wrap}.dsh-multi813-item span{flex-basis:100%}}
`;
  function Icon({ size = 16 }) {
    return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, 'aria-hidden': true },
      h('path', { d: 'M8 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3' }),
      h('rect', { x: 9, y: 2, width: 13, height: 12, rx: 2 }), h('path', { d: 'M9 6h13' }));
  }
  return {
    inject: ['slots', 'sessions', 'uiSession', 'layout', 'uiWorkspace', 'locale', 'contextMenus'],
    apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, words));
      const controller = createWindowController({ sessions: ctx.sessions, layout: ctx.layout,
        navigation: ctx.uiWorkspace, panelId: PANEL, source: PKG + ':floating' });
      ctx.effect(() => () => controller.dispose());
      const useWindows = () => React.useSyncExternalStore(controller.subscribe, controller.getSnapshot);
      const t = ctx.locale.bind(NS);
      ctx.effect(() => ctx.contextMenus.register({
        id: PKG + ':pop', target: 'session', order: 550,
        observe: () => [controller, ctx.locale],
        resolve: ({ sessionId, displayTitle }) => [{
          id: 'pop',
          label: t(controller.getSnapshot().windows.some(item => item.id === sessionId) ? 'focus' : 'pop'),
          icon: { key: PKG + ':pop' },
          run: () => controller.pop(sessionId, displayTitle),
        }],
      }));
      function Page(props) {
        const { windows } = useWindows();
        return h('section', { className: 'dsh-multi813 dsh-multi813-page' },
          h('h1', {}, props.t('title')), h('p', {}, props.t('hint')), h('p', {}, props.t('help')),
          windows.length === 0 ? h('p', {}, props.t('empty')) : h('div', { className: 'dsh-multi813-list' },
            windows.map(item => h('div', { className: 'dsh-multi813-item', key: item.id },
              h('span', { title: item.title || item.id }, item.title || props.t('untitled')),
              h('button', { onClick: () => controller.front(item.id) }, props.t('focus')),
              h('button', { onClick: () => controller.putBack(item.id) }, props.t('back'))))));
      }
      function Body(props) {
        return props.renderFactorySlot('conversation.content', { variant: 'embedded', phase: 'active', hero: false },
          { fallback: h('p', { className: 'dsh-multi813-message' }, props.t('unavailable')) });
      }
      function FloatingWindow({ item, index, bounds, kit }) {
        const status = kit.useSessionStatus(map => map.get(item.id));
        const title = kit.useSessions(list => list.byId[item.id]?.displayTitle) || item.title || kit.t('untitled');
        const drag = React.useRef(null);
        const dragElement = React.useRef(null);
        const endDrag = () => {
          const current = drag.current;
          drag.current = null;
          if (current && dragElement.current?.hasPointerCapture(current.pointerId)) dragElement.current.releasePointerCapture(current.pointerId);
        };
        React.useEffect(() => {
          window.addEventListener('blur', endDrag);
          return () => { window.removeEventListener('blur', endDrag); endDrag(); };
        }, []);
        const statusKey = status?.pendingInteraction ? 'waiting' : status?.running === true ? 'running'
          : status?.running === false ? 'idle' : 'unknown';
        const headlineId = 'multi813-' + item.id;
        return h('section', { className: 'dsh-multi813-window', role: 'region', 'aria-labelledby': headlineId,
          style: { left: bounds.left + item.x, top: bounds.top + item.y, width: item.width, height: item.height, zIndex: index + 1 },
          onPointerDownCapture: () => controller.front(item.id), onFocusCapture: () => controller.front(item.id) },
          h('header', { className: 'dsh-multi813-head' },
            h('div', { className: 'dsh-multi813-drag', tabIndex: 0, ref: dragElement, title: kit.t('move'),
              'aria-label': title + '. ' + kit.t('move'),
              onKeyDown: event => {
                const delta = event.shiftKey ? 32 : 8;
                const offsets = { ArrowLeft: [-delta, 0], ArrowRight: [delta, 0], ArrowUp: [0, -delta], ArrowDown: [0, delta] };
                if (!offsets[event.key]) return;
                event.preventDefault(); event.stopPropagation();
                controller.move(item.id, item.x + offsets[event.key][0], item.y + offsets[event.key][1]);
              },
              onPointerDown: event => {
                if (event.button !== 0) return;
                event.preventDefault();
                drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, startX: item.x, startY: item.y };
                event.currentTarget.setPointerCapture(event.pointerId);
              },
              onPointerMove: event => {
                const current = drag.current;
                if (current?.pointerId !== event.pointerId) return;
                controller.move(item.id, current.startX + event.clientX - current.x, current.startY + event.clientY - current.y);
              }, onPointerUp: endDrag, onPointerCancel: endDrag, onLostPointerCapture: () => { drag.current = null; },
            }, h(Icon, {}), h('span', { id: headlineId, className: 'dsh-multi813-name', title }, title)),
            h('span', { className: 'dsh-multi813-status', title: kit.t(statusKey) }, kit.t(statusKey)),
            h('button', { type: 'button', onClick: () => controller.putBack(item.id) }, kit.t('back'))),
          h('div', { className: 'dsh-multi813-content' },
            item.phase === 'ready' ? h(kit.SessionProvider, { session: item.reference }, kit.renderSlot(BODY, {}))
              : h('div', { className: 'dsh-multi813-message', role: item.phase === 'error' ? 'alert' : 'status' },
                item.phase === 'error' ? kit.t('failed') + ': ' + item.error : kit.t('loading'))));
      }
      function Overlay(kit) {
        const { windows, notice } = useWindows();
        const layer = React.useRef(null);
        const [bounds, setBounds] = React.useState(controller.getBounds);
        // Guard duplicate editable roots even during synchronous native navigation.
        const panel = kit.usePanelInfo(value => value.activePanelId);
        const mainId = kit.useSessions(list => Object.values(list.byId).find(row => (row.retainedBy.mainView ?? 0) > 0)?.id);
        React.useLayoutEffect(() => {
          const measure = () => {
            const rect = layer.current?.getBoundingClientRect();
            if (!rect) return;
            const next = { left: rect.left, top: rect.top, width: Math.max(1, rect.width), height: Math.max(1, rect.height) };
            setBounds(next); controller.setBounds(next);
          };
          measure();
          const observer = new ResizeObserver(measure);
          observer.observe(layer.current);
          window.addEventListener('resize', measure);
          return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
        }, []);
        return h('div', { className: 'dsh-multi813' }, h('style', {}, css),
          h('div', { className: 'dsh-multi813-layer', ref: layer },
            windows.filter(item => !(panel === null && mainId === item.id)).map((item, index) =>
              h(FloatingWindow, { key: item.id, item, index, bounds, kit }))),
          notice ? h('div', { className: 'dsh-multi813-notice', role: 'alert' },
            h('span', {}, kit.t('notice') + ': ' + notice),
            h('button', { type: 'button', onClick: controller.clearNotice }, kit.t('dismiss'))) : null);
      }
      ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL, locale: NS }, Page));
      ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: PKG + ':overlay',
        locale: NS, order: 40, children: { [BODY]: { kind: 'single', scope: 'session' } } }, Overlay));
      ctx.slots.inject(BODY, () => ctx.slots.register({ name: BODY, locale: NS }, Body));
      ctx.slots.inject('contextMenu.icon', () => ctx.slots.register({
        name: 'contextMenu.icon', key: PKG + ':pop' }, Icon));
    },
  };
}
