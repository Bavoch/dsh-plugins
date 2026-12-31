/**
 * Client half: a compact quota reading (ring + amount) below the composer,
 * including the blank New Session screen. Hovering a reading shows its detail.
 *
 * Both composer variants use the composer's own status-row container and the
 * quota snapshot served by this plugin's Host route.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-quota-bar',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const ReactDOM = require('react-dom');
    const { IconSettingsOutlineRegular } = require('@deepseek-ai/dsh-client-ui-primitives');

    const NS = 'quota-bar';

    /** How often the visible status row asks the Host for updated quotas. */
    const REFRESH_MS = 45_000;
    let lastQuotaRows = [];

    /** The Host route that projects provider readings and availability. */
    const ROUTE = '/api/model-quotas';

    /** Browser-local key for the per-account display settings. */
    const SETTINGS_KEY = 'dsh-quota-bar.settings.v1';

    /**
     * Per-account display preferences.
     *
     * These are presentation choices about one reader's own line, so they live in
     * browser storage rather than in the Host profile: the same Host can be open
     * in two browsers, and neither should rearrange the other's status line.
     *
     * Shape: `{ [accountId]: { name?: string, hidden?: boolean } }` plus `order`,
     * the account ids in the reader's own order. An account absent from `order`
     * keeps the Host's order, after the ones that were placed.
     */
    const EMPTY_SETTINGS = { order: [], entries: {} };

    /** Read the stored settings, tolerating any old or malformed payload. */
    const loadSettings = () => {
      try {
        const raw = window.localStorage.getItem(SETTINGS_KEY);
        if (raw === null) return EMPTY_SETTINGS;
        const parsed = JSON.parse(raw);
        if (parsed === null || typeof parsed !== 'object') return EMPTY_SETTINGS;
        const order = Array.isArray(parsed.order) ? parsed.order.filter((id) => typeof id === 'string') : [];
        const entries = {};
        if (parsed.entries !== null && typeof parsed.entries === 'object') {
          for (const [id, value] of Object.entries(parsed.entries)) {
            if (value === null || typeof value !== 'object') continue;
            entries[id] = {
              ...typeof value.name === 'string' && value.name.trim() !== '' ? { name: value.name.trim() } : {},
              ...value.hidden === true ? { hidden: true } : {},
            };
          }
        }
        return { order, entries };
      } catch {
        return EMPTY_SETTINGS;
      }
    };

    /** Persist the settings, ignoring a browser that refuses storage. */
    const saveSettings = (next) => {
      try {
        window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      } catch {
        // A refused write leaves the line as it was; the change is not persisted.
      }
    };

    /** Settings plus a setter, shared by the line and its panel. */
    function useSettings() {
      const [settings, setSettings] = React.useState(loadSettings);
      const update = React.useCallback((mutate) => {
        setSettings((current) => {
          const next = mutate(current);
          saveSettings(next);
          return next;
        });
      }, []);
      return [settings, update];
    }

    const orderRows = (rows, order) => {
      const positions = new Map(order.map((id, index) => [id, index]));
      return [...rows].sort((left, right) =>
        (positions.get(left.id) ?? order.length) - (positions.get(right.id) ?? order.length),
      );
    };

    const resetDisplay = (settings, id) => {
      if (id === undefined) return { ...settings, entries: {} };
      const entries = { ...settings.entries };
      delete entries[id];
      return { ...settings, entries };
    };

    /**
     * Apply the stored preferences to a freshly projected row list.
     *
     * Hidden accounts drop out, renames replace the Host label, and the reader's
     * order wins where it names an account. An account the Host reports but the
     * reader never arranged keeps the Host position, after the arranged ones.
     * @param rows - rows as projected by the Host.
     * @param settings - stored preferences.
     * @returns the rows to render, in display order.
     */
    const applySettings = (rows, settings) => {
      return orderRows(rows, settings.order)
        .map((row) => {
          const entry = settings.entries[row.id];
          if (entry?.hidden === true) return undefined;
          return { ...row, name: entry?.name ?? row.defaultName };
        })
        .filter((row) => row !== undefined);
    };

    /**
     * Every connected model account, as the Host projects it.
     *
     * The Host supplies the latest provider readings and signals when a
     * signed-in account only has a last-known reading or is unavailable.
     */
    function useQuotas(ctx) {
      const [rows, setRows] = React.useState(() => lastQuotaRows);

      React.useEffect(() => {
        let living = true;

        const load = async () => {
          try {
            // The route rides the authenticated `/api` channel, so the browser's
            // own credentials are what admit it.
            const response = await fetch(ROUTE, {
              credentials: 'same-origin',
              headers: { accept: 'application/json' },
            });
            if (!living || !response.ok) return;
            const payload = await response.json();
            if (!living || !Array.isArray(payload?.rows)) return;
            const next = payload.rows;
            lastQuotaRows = next;
            setRows((previous) => (sameRows(previous, next) ? previous : next));
          } catch {
            // A failed read keeps the last known rows rather than blanking the line.
          }
        };

        void load();
        const timer = window.setInterval(() => {
          if (document.visibilityState === 'visible') void load();
        }, REFRESH_MS);

        return () => {
          living = false;
          window.clearInterval(timer);
        };
      }, [ctx]);

      return rows;
    }

    /**
     * Whether two snapshots describe the same line, so a unchanged poll does not
     * re-render the composer dock.
     * @param left - previous rows.
     * @param right - freshly read rows.
     * @returns true when nothing visible changed.
     */
    const sameRows = (left, right) => JSON.stringify(left) === JSON.stringify(right);

    /** Use the account name to distinguish multiple rows of the same service. */
    const withDefaultNames = (rows) => {
      const serviceKey = (row) => `${row.provider}\u0000${row.name}`;
      const counts = new Map();
      for (const row of rows) {
        const key = serviceKey(row);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      return rows.map((row) => ({
        ...row,
        defaultName: counts.get(serviceKey(row)) > 1 && row.account?.trim()
          ? `${row.name} · ${row.account.trim()}`
          : row.name,
      }));
    };

    const RING_SIZE = 12;
    /* Thinner than the shipped 14px context meter: this ring sits inside a
       dense reading line, so its stroke is a hairline rather than a gauge. */
    const RING_STROKE = 1.25;
    const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
    const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

    /**
     * The state marker, drawn as remaining share.
     *
     * The row already states the amount, so the ring carries the same fact at a
     * glance: an arc proportional to what is left, in amber below 15%, with a
     * warning dot at 0%. Only readings with a percentage display the ring.
     * @param props - percent remaining (0..100).
     * @returns the ring.
     */
    function Ring({ percent }) {
      const filled = Math.max(0, Math.min(100, percent)) / 100;
      const centre = RING_SIZE / 2;

      return h('svg', {
        className: 'dsh-quota-ring',
        width: RING_SIZE,
        height: RING_SIZE,
        viewBox: `0 0 ${RING_SIZE} ${RING_SIZE}`,
        'aria-hidden': 'true',
      }, [
        h('circle', {
          key: 'track',
          cx: centre,
          cy: centre,
          r: RING_RADIUS,
          fill: 'none',
          stroke: 'currentColor',
          opacity: 0.25,
          strokeWidth: RING_STROKE,
        }),
        filled > 0 && h('circle', {
          key: 'value',
          cx: centre,
          cy: centre,
          r: RING_RADIUS,
          fill: 'none',
          stroke: percent < 15
            ? 'var(--dsw-alias-state-warn-primary)'
            : 'var(--dsw-alias-label-secondary)',
          strokeWidth: RING_STROKE,
          strokeLinecap: 'round',
          strokeDasharray: `${RING_LENGTH * filled} ${RING_LENGTH}`,
          transform: `rotate(-90 ${centre} ${centre})`,
        }),
        filled === 0 && h('circle', {
          key: 'empty',
          cx: centre,
          cy: centre,
          r: 2,
          fill: 'var(--dsw-alias-state-warn-primary)',
        }),
      ]);
    }

    /**
     * The short label for one quota window.
     *
     * Antigravity bills two windows: a rolling five-hour allowance and a
     * seven-day allowance. They read as "5 小时" / "7 天" (or "5h" / "7d"), the
     * same words the provider's own client uses, so the reader can tell at a
     * glance which allowance a percentage belongs to.
     * @param key - the window key (`5h` | `7d`).
     * @param t - the locale seat.
     * @returns the label.
     */
    const windowLabel = (key, t) => {
      if (key === '5h') return t('window.5h');
      if (key === '7d') return t('window.7d');
      return String(key ?? '');
    };

    const isWorkBuddy = (row) => row.provider === 'workbuddy' || row.provider === 'workbuddy-ai';

    const resetTime = (value, now, t) => {
      if (!value) return undefined;
      const delta = new Date(value).getTime() - now;
      if (!Number.isFinite(delta)) return undefined;

      const seconds = Math.floor(Math.abs(delta) / 1000);
      const minutes = Math.floor(seconds / 60);
      const hours = Math.floor(minutes / 60);
      let duration;
      if (hours >= 24) {
        duration = t('time.daysHours', { days: Math.floor(hours / 24), hours: hours % 24 });
      } else if (hours > 0) {
        duration = t('time.hoursMinutes', { hours, minutes: minutes % 60 });
      } else if (minutes > 0) {
        duration = t('time.minutes', { n: minutes });
      } else {
        duration = t('label.seconds', { n: seconds });
      }
      return t(delta < 0 ? 'time.ago' : 'time.in', { duration });
    };

    function quotaDetails(row, t) {
      const now = Date.now();
      const groups = [];
      const addGroup = (title, entries) => {
        const fields = entries.filter(([, value]) => value != null && value !== '');
        if (title || fields.length > 0) groups.push({ title, fields });
      };
      if (isWorkBuddy(row)) {
        addGroup(undefined, [['accountName', row.account || row.name], ['total', row.amount]]);
        return groups;
      }

      const flag = (value) => typeof value === 'boolean' ? t(`label.${value ? 'yes' : 'no'}`) : undefined;
      const percent = (value) => Number.isFinite(value) ? `${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}%` : undefined;
      const date = (value) => {
        if (!value) return undefined;
        const time = new Date(value);
        return Number.isNaN(time.getTime()) ? undefined : time.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
      };
      const addWindow = (title, win, extraFields = []) => addGroup(title, [
        ...extraFields,
        ['feature', win.description],
        ['duration', win.durationSeconds === undefined ? undefined : t('label.seconds', { n: String(win.durationSeconds) })],
        ['used', percent(win.used)],
        ['remaining', percent(win.remaining)],
        ['nextReset', resetTime(win.resetAt, now, t)],
      ]);

      const hasCreditInfo = row.provider === 'codex' || typeof row.hasCredits === 'boolean' || typeof row.unlimitedCredits === 'boolean';
      let creditBalance = row.balance;
      if (row.unlimitedCredits === true) {
        creditBalance = t('label.unlimited');
      } else if (creditBalance == null || creditBalance === '') {
        if (row.hasCredits === false) creditBalance = 0;
        if (row.hasCredits === true) creditBalance = t('label.creditsAvailable');
      }
      addGroup(undefined, [
        ['plan', row.plan], ['account', row.account],
        [hasCreditInfo ? 'creditBalance' : 'balance', creditBalance],
        ['status', row.status === 'unavailable' ? t('status.unavailable') : undefined],
        ['readAt', date(row.readAt)],
      ]);
      if (row.credited === true) {
        addGroup(undefined, [['total', row.amount], ['nextReset', resetTime(row.resetAt, now, t)],
          ['clear', date(row.clearAt)], ['clearAmount', row.clearAmount]]);
        for (const pack of row.detail ?? []) {
          addGroup(pack.name, [['remaining', pack.amount], ['capacity', pack.total]]);
        }
        for (const cycle of row.packageCycles ?? []) {
          addGroup(cycle.name ? `${t('label.cycle')} · ${cycle.name}` : t('label.cycle'), [
            ['remaining', cycle.amount], ['capacity', cycle.total],
            ['starts', date(cycle.startsAt)], ['ends', date(cycle.endsAt)],
          ]);
        }
      } else if (row.provider === 'codex' && row.limits?.length) {
        for (const limit of row.limits) {
          const windows = limit.windows.filter((win) => Number.isFinite(win.remaining) || resetTime(win.resetAt, now, t));
          const singleUsageWindow = row.limits.length === 1 && limit.key === 'usage' && windows.length === 1;
          const title = limit.name || t(`limit.${limit.key}`);
          if (windows.length === 0 && limit.meteredFeature) addGroup(title, [['feature', limit.meteredFeature]]);
          for (const [index, win] of windows.entries()) {
            addGroup(singleUsageWindow ? undefined : `${title} · ${t(`window.${win.key}`)}`, [
              ['feature', index === 0 ? limit.meteredFeature : undefined],
              ['remaining', percent(win.remaining)],
              ['nextReset', resetTime(win.resetAt, now, t)],
            ]);
          }
        }
      } else if (row.limits?.length) {
        for (const limit of row.limits) {
          const title = limit.name || t(`limit.${limit.key}`);
          const facts = [['feature', limit.meteredFeature], ['allowed', flag(limit.allowed)], ['reached', flag(limit.reached)]];
          if (limit.windows.length === 0) addGroup(title, facts);
          for (const [index, win] of limit.windows.entries()) {
            addWindow(`${title} · ${t(`window.${win.key}`)}`, win, index === 0 ? facts : []);
          }
        }
      } else if (row.summaryWindows?.length || row.windows?.length || row.models?.length) {
        const summary = row.summaryWindows ?? [];
        const fallback = (row.windows ?? []).filter((win) => !summary.some((entry) => entry.key === win.key && entry.remaining !== undefined));
        for (const win of [...summary, ...fallback]) {
          addWindow([win.group, win.name || windowLabel(win.key, t)].filter(Boolean).join(' · '), win);
        }
        for (const model of row.models ?? []) addWindow(undefined, model, [['model', model.name]]);
      } else {
        addWindow(row.window, row);
      }
      return groups;
    }

    /**
     * One account's reading, with its detail bubble.
     *
     * The detail is portalled outside the horizontal scroller to avoid clipping.
     * @param props - the account row and the locale seat.
     * @returns the reading.
     */
    function ProviderReading({ row, t }) {
      const itemRef = React.useRef(null);
      const detailRef = React.useRef(null);
      const closeTimer = React.useRef(0);
      const detailId = React.useId();
      const [anchor, setAnchor] = React.useState(null);
      const open = anchor !== null;

      const updateAnchor = React.useCallback(() => {
        const rect = itemRef.current?.getBoundingClientRect();
        if (!rect) return;
        const viewportWidth = document.documentElement.clientWidth;
        const viewportHeight = document.documentElement.clientHeight;
        const width = Math.max(0, Math.min(240, viewportWidth - 16));
        const edge = width / 2 + 8;
        const above = rect.top - 8;
        const below = viewportHeight - rect.bottom - 8;
        const placeAbove = above >= below;
        setAnchor({
          maxWidth: width,
          left: Math.max(edge, Math.min(rect.left + rect.width / 2, viewportWidth - edge)),
          top: placeAbove ? undefined : Math.max(8, rect.bottom + 4),
          bottom: placeAbove ? Math.max(8, viewportHeight - rect.top + 4) : undefined,
          maxHeight: Math.max(0, placeAbove ? above - 4 : below - 4),
        });
      }, []);

      React.useEffect(() => () => window.clearTimeout(closeTimer.current), []);
      React.useEffect(() => {
        if (!open) return;
        window.addEventListener('resize', updateAnchor);
        const onScroll = (event) => {
          if (!(event.target instanceof Node && detailRef.current?.contains(event.target))) updateAnchor();
        };
        window.addEventListener('scroll', onScroll, true);
        return () => {
          window.removeEventListener('resize', updateAnchor);
          window.removeEventListener('scroll', onScroll, true);
        };
      }, [open, updateAnchor]);

      const exhausted = row.remaining === 0;
      // Multi-window rows (Antigravity) carry a five-hour and a seven-day
      // reading; they are shown side by side so the two allowances are never
      // confused. Every other provider keeps its single reading.
      const windows = Array.isArray(row.windows) ? row.windows : [];
      const hasWindows = windows.length > 0;
      // A credited allowance reads as an amount ("403.63 / 1100"); everything
      // else reads as the share left on its window.
      const value = row.credited === true && row.amount !== undefined
        ? row.amount
        : hasWindows ? undefined
          : typeof row.remaining === 'number' ? `${row.remaining}%` : row.balance;
      const label = row.name;
      const status = row.status ? t(`status.${row.status}`) : undefined;

      const detail = quotaDetails(row, t);
      const hasDetail = detail.length > 0;
      const cancelClose = () => window.clearTimeout(closeTimer.current);
      const show = () => {
        cancelClose();
        updateAnchor();
      };
      const hide = () => {
        cancelClose();
        setAnchor(null);
      };
      const leave = () => {
        cancelClose();
        closeTimer.current = window.setTimeout(() => {
          if (!detailRef.current?.contains(document.activeElement)) hide();
        }, 180);
      };
      const onBlur = (event) => {
        if (event.relatedTarget !== itemRef.current && !detailRef.current?.contains(event.relatedTarget)) leave();
      };

      // The resting value: a multi-window row fans its windows out as compact
      // "5h 92% · 7d 88%" fragments; a single reading stays one value.
      const valueNodes = hasWindows
        ? windows.map((win, position) => h('span', {
          key: `win:${win.key}`,
          className: 'dsh-quota-win',
        }, [
          position > 0
            ? h('span', { key: 'dot', className: 'dsh-quota-windot', 'aria-hidden': 'true' }, '·')
            : null,
          h('span', { key: 'key', className: 'dsh-quota-winkey' }, windowLabel(win.key, t)),
          h('span', { key: 'val', className: 'dsh-quota-value' }, `${win.remaining}%`),
        ]))
        : value === undefined ? null : h('span', { key: 'value', className: 'dsh-quota-value' }, String(value));

      const ariaValue = hasWindows
        ? windows.map((win) => `${windowLabel(win.key, t)} ${win.remaining}%`).join(' ')
        : value;

      const item = h('span', {
        ref: itemRef,
        className: 'dsh-quota-item',
        'data-exhausted': exhausted ? 'true' : 'false',
        tabIndex: 0,
        'aria-label': [label, ariaValue, status].filter(Boolean).join(' '),
        'aria-controls': open && hasDetail ? detailId : undefined,
        'aria-keyshortcuts': hasDetail ? 'ArrowDown' : undefined,
        onMouseEnter: show,
        onMouseLeave: leave,
        onFocus: show,
        onBlur,
        onKeyDown: (event) => {
          if (event.key === 'Escape' && open) {
            event.stopPropagation();
            hide();
          }
          if (event.key === 'ArrowDown' && detailRef.current) {
            event.preventDefault();
            detailRef.current.focus();
          }
        },
      }, [
        Number.isFinite(row.remaining) && h(Ring, { key: 'ring', percent: row.remaining }),
        h('span', { key: 'name', className: 'dsh-quota-name' }, label),
        ...(Array.isArray(valueNodes) ? valueNodes : [valueNodes]),
        status && h('span', { key: 'status', className: 'dsh-quota-winkey' }, status),
      ]);

      if (!open || !hasDetail) return item;

      const bubble = ReactDOM.createPortal(
        h('div', {
          id: detailId,
          ref: detailRef,
          className: 'dsh-quota-detail',
          role: 'region',
          'aria-label': label,
          tabIndex: -1,
          style: anchor,
          onMouseEnter: cancelClose,
          onMouseLeave: leave,
          onFocus: cancelClose,
          onBlur,
          onKeyDown: (event) => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            itemRef.current?.focus();
            hide();
          },
        }, detail.map(({ title, fields }, position) => h('div', {
          key: position, className: 'dsh-quota-detail-group',
        }, [
          title && h('div', { key: 'title', className: 'dsh-quota-detail-heading' }, title),
          fields.length > 0 && h('dl', { key: 'fields', className: 'dsh-quota-fields' }, fields.map(([key, value], index) =>
            h(React.Fragment, { key: `${key}:${index}` }, h('dt', null, t(`label.${key}`)), h('dd', null, value)),
          )),
        ]))),
        document.body,
      );

      return React.createElement(React.Fragment, null, item, bubble);
    }

    /**
     * One line of accounts that scrolls sideways.
     *
     * Scrolling is driven by the pointer rather than only by the wheel: the line
     * sits in a narrow composer row, where a trackpad swipe is not always
     * available and Shift+wheel is not discoverable. Press and drag anywhere on
     * the line to move it; a release that did not move keeps the hover detail
     * working, so reading a value is never a drag.
     * @param props - the rows, whether a label needs disambiguating, and the locale seat.
     * @returns the line.
     */
    function ScrollLine({ children }) {
      const ref = React.useRef(null);
      const drag = React.useRef(null);

      // Keep two things in step with the scroll position: whether the line can
      // scroll at all (the grab cursor), and how much of each edge is faded. A
      // soft edge only appears on the side that actually hides content, so the
      // first account is fully legible at the start and the last at the end.
      React.useEffect(() => {
        const element = ref.current;
        if (element === null) return undefined;

        const FADE = 24;

        const sync = () => {
          const overflow = element.scrollWidth - element.clientWidth;
          element.dataset.scrollable = overflow > 1 ? 'true' : 'false';
          const atStart = element.scrollLeft <= 1;
          const atEnd = element.scrollLeft >= overflow - 1;
          element.style.setProperty('--dsh-quota-fade-start', overflow <= 1 || atStart ? '0px' : `${FADE}px`);
          element.style.setProperty('--dsh-quota-fade-end', overflow <= 1 || atEnd ? '0px' : `${FADE}px`);
        };

        sync();
        element.addEventListener('scroll', sync, { passive: true });

        let observer;
        if (typeof ResizeObserver !== 'undefined') {
          observer = new ResizeObserver(sync);
          observer.observe(element);
          for (const child of element.children) observer.observe(child);
        }
        return () => {
          element.removeEventListener('scroll', sync);
          observer?.disconnect();
        };
      }, []);

      // Wheel over the line scrolls it sideways with easing. A trackpad already
      // sends fine deltas; a mouse wheel sends coarse steps that would otherwise
      // jump, so each step is animated toward its target.
      React.useEffect(() => {
        const element = ref.current;
        if (element === null) return undefined;

        let target = null;
        let frame = 0;

        const animate = () => {
          const from = element.scrollLeft;
          const to = target;
          // A third of the remaining distance per frame settles in a few frames
          // without overshooting.
          const next = from + (to - from) * 0.35;
          if (Math.abs(to - next) < 0.5) {
            element.scrollLeft = to;
            target = null;
            frame = 0;
            return;
          }
          element.scrollLeft = next;
          frame = requestAnimationFrame(animate);
        };

        const onWheel = (event) => {
          if (element.scrollWidth <= element.clientWidth) return;
          const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
          if (delta === 0) return;
          event.preventDefault();
          const base = target ?? element.scrollLeft;
          const limit = element.scrollWidth - element.clientWidth;
          target = Math.max(0, Math.min(limit, base + delta));
          if (frame === 0) frame = requestAnimationFrame(animate);
        };

        element.addEventListener('wheel', onWheel, { passive: false });
        return () => {
          element.removeEventListener('wheel', onWheel);
          if (frame !== 0) cancelAnimationFrame(frame);
        };
      }, []);

      const onPointerDown = (event) => {
        const element = ref.current;
        if (element === null || event.button !== 0) return;
        // Nothing to scroll: leave the press alone so the detail stays interactive.
        if (element.scrollWidth <= element.clientWidth) return;
        drag.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startScroll: element.scrollLeft,
          moved: false,
        };
      };

      const onPointerMove = (event) => {
        const element = ref.current;
        const state = drag.current;
        if (element === null || state === null || state.pointerId !== event.pointerId) return;
        const delta = event.clientX - state.startX;
        // A few pixels of travel is a press, not a drag: keep the hover intact.
        if (!state.moved && Math.abs(delta) < 4) return;
        if (!state.moved) {
          state.moved = true;
          // Capture only once the gesture is a real drag, so a plain click still
          // reaches the item underneath.
          element.setPointerCapture?.(event.pointerId);
          element.dataset.dragging = 'true';
        }
        element.scrollLeft = state.startScroll - delta;
        element.dispatchEvent(new Event('scroll'));
        event.preventDefault();
      };

      const finish = (event) => {
        const element = ref.current;
        const state = drag.current;
        if (element === null || state === null || state.pointerId !== event.pointerId) return;
        drag.current = null;
        if (state.moved) {
          element.releasePointerCapture?.(event.pointerId);
          delete element.dataset.dragging;
          // The press ended somewhere the reader did not aim at: leave nothing
          // hovered, so no detail bubble stays open after a drag.
          element.querySelectorAll('.dsh-quota-item:hover').forEach((item) => {
            item.blur?.();
          });
        }
      };

      return h('div', {
        ref,
        className: 'dsh-quota-bar',
        role: 'group',
        onPointerDown,
        onPointerMove,
        onPointerUp: finish,
        onPointerCancel: finish,
        onLostPointerCapture: finish,
      }, children);
    }

    /**
     * The composer's stat line: every connected account, separated by a thin rule.
     * Renders nothing when no account reports a reading.
     */
    /**
     * The settings panel: rename, reorder, and hide each account.
     *
     * Opened from the button at the right end of the line. It is a small popover
     * anchored above that button rather than a modal, because the line it edits
     * is a one-row status strip: a full dialog would cover the conversation for
     * a cosmetic change.
     * @param props - the rows, the settings and setter, the anchor, and the locale seat.
     * @returns the panel.
     */
    const settingsIcon = (path) => h('svg', {
      width: 14, height: 14, viewBox: '0 0 16 16', 'aria-hidden': true,
      fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round',
    }, h('path', { d: path }));
    const resetIcon = () => settingsIcon('M2.5 3v3.8h3.8 M2.7 6.6a5.5 5.5 0 1 1 .8 5');
    const reorderIcon = () => settingsIcon('M5.5 4h.01 M10.5 4h.01 M5.5 8h.01 M10.5 8h.01 M5.5 12h.01 M10.5 12h.01');

    function SettingsPanel({ rows, settings, update, onClose, t }) {
      const [draft, setDraft] = React.useState({});
      /** The account being dragged, and the one it is hovering. */
      const [drag, setDrag] = React.useState({ from: null, over: null });
      const panelRef = React.useRef(null);

      // A hidden account must still be listed here, or it could never come back.
      const ordered = React.useMemo(() => orderRows(rows, settings.order), [rows, settings.order]);
      const dragPosition = ordered.findIndex((row) => row.id === drag.from);

      React.useEffect(() => {
        const onPointerDown = (event) => {
          const panel = panelRef.current;
          if (panel === null) return;
          if (panel.contains(event.target)) return;
          if (event.target instanceof Element && event.target.closest('[data-quota-settings]') !== null) return;
          onClose();
        };
        const onKeyDown = (event) => {
          if (event.key === 'Escape') onClose();
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        document.addEventListener('keydown', onKeyDown);
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true);
          document.removeEventListener('keydown', onKeyDown);
        };
      }, [onClose]);

      /**
       * Move one account to another's position.
       *
       * Dropping on a row places the dragged account where that row sits, which
       * is what a drag gesture means visually.
       * @param from - the dragged account id.
       * @param to - the account id it was dropped on.
       */
      const reorder = (from, to) => {
        if (from === to) return;
        const ids = ordered.map((row) => row.id);
        const fromIndex = ids.indexOf(from);
        const toIndex = ids.indexOf(to);
        if (fromIndex === -1 || toIndex === -1) return;
        const next = [...ids];
        const [moved] = next.splice(fromIndex, 1);
        next.splice(toIndex, 0, moved);
        update((current) => ({ ...current, order: next }));
      };

      const rename = (id, value) => {
        update((current) => {
          const entries = { ...current.entries };
          const entry = { ...entries[id] };
          if (value.trim() === '') delete entry.name;
          else entry.name = value.trim();
          entries[id] = entry;
          return { ...current, entries };
        });
      };

      const toggle = (id) => {
        update((current) => {
          const entries = { ...current.entries };
          const entry = { ...entries[id] };
          if (entry.hidden === true) delete entry.hidden;
          else entry.hidden = true;
          entries[id] = entry;
          return { ...current, entries };
        });
      };

      const clearDraft = (id) => setDraft((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
      const reset = () => {
        setDraft({});
        update((current) => resetDisplay(current));
      };
      const resetRow = (id) => {
        clearDraft(id);
        update((current) => resetDisplay(current, id));
      };

      return h('div', {
        ref: panelRef,
        className: 'dsh-quota-panel',
        role: 'dialog',
        'aria-label': t('settings.title'),
      }, [
        h('div', { key: 'head', className: 'dsh-quota-panel-head' }, [
          h('span', { key: 'title', className: 'dsh-quota-panel-title' }, t('settings.title')),
          h('button', {
            key: 'reset',
            type: 'button',
            className: 'dsh-quota-panel-icon dsh-quota-panel-reset',
            'aria-label': t('settings.reset'),
            title: t('settings.reset'),
            onClick: reset,
          }, resetIcon()),
        ]),
        h('ul', { key: 'list', className: 'dsh-quota-panel-list' },
          ordered.map((row, position) => {
            const entry = settings.entries[row.id];
            const hidden = entry?.hidden === true;
            const name = entry?.name ?? row.defaultName;
            return h('li', {
              key: row.id,
              className: 'dsh-quota-panel-row',
              'data-hidden': hidden ? 'true' : 'false',
              'data-dragging': drag.from === row.id ? 'true' : 'false',
              'data-drop-edge': drag.over === row.id && dragPosition >= 0 && dragPosition !== position
                ? (dragPosition < position ? 'after' : 'before') : undefined,
              onDragOver: (event) => {
                if (drag.from === null) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                setDrag((current) => (current.over === row.id ? current : { ...current, over: row.id }));
              },
              onDragLeave: () => {
                setDrag((current) => (current.over === row.id ? { ...current, over: null } : current));
              },
              onDrop: (event) => {
                event.preventDefault();
                const from = drag.from ?? event.dataTransfer.getData('text/plain');
                if (from !== '' && from !== null) reorder(from, row.id);
                setDrag({ from: null, over: null });
              },
              onDragEnd: () => setDrag({ from: null, over: null }),
            }, [
              h('input', {
                key: 'toggle',
                type: 'checkbox',
                className: 'dsh-quota-panel-check',
                checked: !hidden,
                'aria-label': `${row.name} ${t('settings.visible')}`,
                onChange: () => toggle(row.id),
              }),
              h('input', {
                key: 'name',
                type: 'text',
                className: 'dsh-quota-panel-input',
                value: draft[row.id] ?? name,
                placeholder: row.defaultName,
                title: draft[row.id] || name,
                'aria-label': `${t('settings.name')} ${row.defaultName}`,
                onChange: (event) => {
                  const value = event.target.value;
                  setDraft((current) => ({ ...current, [row.id]: value }));
                  rename(row.id, value);
                },
                onBlur: () => clearDraft(row.id),
              }),
              h('div', { key: 'actions', className: 'dsh-quota-panel-actions' }, [
                h('button', {
                  key: 'reset',
                  type: 'button',
                  className: 'dsh-quota-panel-icon dsh-quota-panel-reset',
                  'aria-label': t('settings.resetAccount', { name: row.defaultName }),
                  title: t('settings.resetAccount', { name: row.defaultName }),
                  onClick: () => resetRow(row.id),
                }, resetIcon()),
                h('button', {
                  key: 'handle',
                  type: 'button',
                  className: 'dsh-quota-panel-icon dsh-quota-panel-handle',
                  draggable: true,
                  'aria-label': `${t('settings.drag')} ${row.defaultName}`,
                  'aria-keyshortcuts': 'ArrowUp ArrowDown',
                  title: t('settings.drag'),
                  onDragStart: (event) => {
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', row.id);
                    setDrag({ from: row.id, over: null });
                  },
                  onKeyDown: (event) => {
                    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                    event.preventDefault();
                    event.stopPropagation();
                    const target = ordered[position + (event.key === 'ArrowUp' ? -1 : 1)];
                    if (target) reorder(row.id, target.id);
                  },
                }, reorderIcon()),
              ]),
            ]);
          })),
      ]);
    }

    /**
     * The composer's stat line: every connected account, plus a settings control.
     * Renders nothing when no account reports a reading.
     */
    function BalanceBar({ ctx, t }) {
      const quotaRows = useQuotas(ctx);
      const all = React.useMemo(() => withDefaultNames(quotaRows), [quotaRows]);
      const [settings, update] = useSettings();
      const [open, setOpen] = React.useState(false);
      const wrapperRef = React.useRef(null);

      const rows = React.useMemo(() => applySettings(all, settings), [all, settings]);

      if (all.length === 0) return null;

      const children = [];
      rows.forEach((row, position) => {
        if (position > 0) children.push(h('span', { key: `sep:${row.id}`, className: 'dsh-quota-sep', 'aria-hidden': 'true' }));
        children.push(h(ProviderReading, { key: row.id, row, t }));
      });

      // The settings control sits beside the scroller, never inside it: it has to
      // stay put at the right edge while the accounts scroll past underneath.
      const settingsButton = h('button', {
        key: 'settings',
        type: 'button',
        className: 'dsh-quota-settings',
        'data-quota-settings': 'true',
        'aria-label': t('settings.open'),
        'aria-expanded': open ? 'true' : 'false',
        title: t('settings.open'),
        onMouseDown: (event) => event.stopPropagation(),
        onClick: (event) => {
          event.stopPropagation();
          setOpen((value) => !value);
        },
      }, h(IconSettingsOutlineRegular, { size: 13 }));

      const bar = h('div', { ref: wrapperRef, className: 'dsh-quota-wrap' }, [
        h('div', { key: 'row', className: 'dsh-quota-row' }, [
          h(ScrollLine, { key: 'line', 'aria-label': t('bar.aria') }, children),
          settingsButton,
        ]),
        open
          ? h(SettingsPanel, {
            key: 'panel',
            rows: all,
            settings,
            update,
            onClose: () => setOpen(false),
            t,
          })
          : null,
      ]);
      return h('div', { className: 'dsh-quota-dock' }, bar);
    }

    function HeroQuotaFrame({ ctx, hero, children, t }) {
      const frame = React.useRef(null);
      const [dock, setDock] = React.useState(null);

      React.useLayoutEffect(() => {
        if (!hero) {
          setDock(null);
          return;
        }
        const element = frame.current;
        // The hero renders the native dock element but skips the session dock slot.
        const findDock = () => {
          const scroller = element.querySelector('[data-conversation-scroll]');
          setDock(scroller?.querySelector(
            ':scope > [data-composer-seat] [data-composer-card] + [data-composer-dock]',
          ) ?? null);
        };
        findDock();
        const observer = new MutationObserver(findDock);
        observer.observe(element, { childList: true, subtree: true });
        return () => observer.disconnect();
      }, [hero]);

      return h('div', { ref: frame, style: { display: 'contents' } },
        children,
        hero && dock !== null ? ReactDOM.createPortal(h(BalanceBar, { ctx, t }), dock) : null,
      );
    }

    const STYLESHEET = `
/* Typography is copied from the shipped stat pills (ui-chat StatsPills) so the
   line reads exactly like the numbers it replaces:
     font-size   calc(var(--dsh-content-font-size-secondary, 13px) - 1px)
     line-height calc(20px + var(--dsh-content-font-delta-secondary, 0px))
     colour      --dsw-alias-label-tertiary
   The resting state stays minimal: a dot, a provider name, an amount. */

/* The line fills its row and scrolls sideways when the accounts do not fit.
   Items never shrink: a truncated "Anti… 8…" tells the reader nothing, so the
   overflow goes to a horizontal scroll instead of to ellipses. */
.dsh-quota-dock {
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  max-width: 100%;
}

/* The line and its settings control share one row: the control keeps the right
   edge, the line takes what is left and fades where it runs out. */
.dsh-quota-row {
  display: flex;
  align-items: center;
  gap: 2px;
  width: 100%;
  min-width: 0;
}

.dsh-quota-bar {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 0;
  min-width: 0;
  flex: 1 1 auto;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  /* A soft edge instead of a hard cut: the accounts dissolve into the control
     rather than being chopped mid-glyph. The mask follows the scroll position
     through the two custom properties the component sets. */
  --dsh-quota-fade-start: 0px;
  --dsh-quota-fade-end: 24px;
  -webkit-mask-image: linear-gradient(
    to right,
    transparent 0,
    black var(--dsh-quota-fade-start),
    black calc(100% - var(--dsh-quota-fade-end)),
    transparent 100%
  );
  mask-image: linear-gradient(
    to right,
    transparent 0,
    black var(--dsh-quota-fade-start),
    black calc(100% - var(--dsh-quota-fade-end)),
    transparent 100%
  );
  font: inherit;
  font-size: calc(var(--dsh-content-font-size-secondary, 13px) - 1px);
  line-height: calc(20px + var(--dsh-content-font-delta-secondary, 0px));
  font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-label-tertiary);
  white-space: nowrap;
}

/* The line publishes no scrollbar of its own; the row stays one quiet line. */
.dsh-quota-bar::-webkit-scrollbar { display: none; }

/* Press and drag to scroll. The cursor says the line is draggable only while it
   can actually scroll, via data-scrollable set by the component.
   The reading is status information, not text to copy: selection is disabled
   for the line and its bubble in every state, so a drag never paints a text
   selection and a stray double-click cannot highlight a value. */
.dsh-quota-bar { cursor: default; }
.dsh-quota-bar[data-scrollable='true'] { cursor: grab; }
.dsh-quota-bar[data-dragging='true'] { cursor: grabbing; }

.dsh-quota-bar,
.dsh-quota-bar *,
.dsh-quota-detail,
.dsh-quota-detail * {
  -webkit-user-select: none;
  user-select: none;
}

/* Centre the line without clipping its leading edge when it overflows: auto
   insets balance on each side while the content is narrower than the row, and
   collapse to zero once it is wider, so scrolling starts at the first account. */
.dsh-quota-bar > :first-child { margin-inline-start: auto; }
.dsh-quota-bar > :last-child { margin-inline-end: auto; }

/* One account: dot, name, amount — all at full width. */
.dsh-quota-item {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
  padding: 1px 6px;
  border-radius: var(--dsw-radius-sm);
  outline: none;
  cursor: default;
}

.dsh-quota-item:hover,
.dsh-quota-item:focus-visible { color: var(--dsw-alias-label-secondary); }

/* The line and its panel share one wrapper so the panel can anchor to it. */
.dsh-quota-wrap {
  position: relative;
  display: block;
  box-sizing: border-box;
  width: 100%;
  /* Never wider than the input card directly above. The card caps itself at
     this variable; the dock row does not, which is why the line could overhang. */
  max-width: var(--dsh-composer-card-max-width, 100%);
  min-width: 0;
  margin: 0 auto;
}

/* The settings trigger sits at the right end of the line, quiet by default. */
.dsh-quota-settings {
  flex: none;
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  padding: 0;
  margin-inline-start: 2px;
  border: none;
  border-radius: var(--dsw-radius-sm, 4px);
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  cursor: pointer;
}

.dsh-quota-settings:hover,
.dsh-quota-settings[aria-expanded='true'] {
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.16));
}

/* The panel floats above the line, right-aligned to it. */
.dsh-quota-panel {
  position: absolute;
  right: 0;
  bottom: calc(100% + 8px);
  z-index: 9998;
  box-sizing: border-box;
  width: 216px;
  max-width: calc(100vw - 16px);
  max-height: 320px;
  overflow-y: auto;
  padding: 8px;
  border-radius: var(--dsw-radius-lg, 10px);
  border: 0.5px solid var(--dsw-alias-border-l2, var(--dsw-alias-border-l1));
  background-color: var(--dsw-alias-bg-base, #1b1b1e);
  background-image: linear-gradient(
    var(--dsw-alias-bg-layer-2, transparent),
    var(--dsw-alias-bg-layer-2, transparent)
  );
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.45);
  color: var(--dsw-alias-label-primary);
  font-size: 12px;
  line-height: 17px;
  font-variant-numeric: normal;
  white-space: normal;
  text-align: left;
}

.dsh-quota-panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 2px 6px;
}

.dsh-quota-panel-title {
  color: var(--dsw-alias-label-primary);
  font-weight: 500;
}

.dsh-quota-panel-icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 22px;
  height: 22px;
  padding: 0;
  border: none;
  border-radius: var(--dsw-radius-sm, 4px);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}

.dsh-quota-panel-icon:hover,
.dsh-quota-panel-icon:focus-visible {
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-interactive-bg-hover);
}

.dsh-quota-panel-icon.dsh-quota-panel-reset { color: var(--dsw-alias-label-tertiary); }

.dsh-quota-panel-reset:hover,
.dsh-quota-panel-reset:focus-visible { color: var(--dsw-alias-label-secondary); }

.dsh-quota-panel-actions {
  position: absolute;
  inset-inline-end: 2px;
  inset-block: 0;
  display: flex;
  align-items: center;
  gap: 2px;
  isolation: isolate;
  opacity: 0;
  pointer-events: none;
  transition: opacity 120ms ease;
}

.dsh-quota-panel-actions::before {
  content: '';
  position: absolute;
  inset: 3px 0;
  inset-inline-start: -14px;
  z-index: -1;
  background-color: var(--dsw-alias-bg-base);
  background-image: linear-gradient(var(--dsw-alias-bg-layer-2), var(--dsw-alias-bg-layer-2));
  mask-image: linear-gradient(to right, transparent, black 14px);
}

.dsh-quota-panel-actions:dir(rtl)::before {
  mask-image: linear-gradient(to left, transparent, black 14px);
}

.dsh-quota-panel-row:hover > .dsh-quota-panel-actions,
.dsh-quota-panel-row:has(:focus-visible) > .dsh-quota-panel-actions,
.dsh-quota-panel-row[data-dragging='true'] > .dsh-quota-panel-actions {
  opacity: 1;
  pointer-events: auto;
}

@media (hover: hover) {
  .dsh-quota-panel-row:has(> .dsh-quota-panel-input:focus) > .dsh-quota-panel-actions {
    opacity: 0;
    pointer-events: none;
  }
}

@media (hover: none) {
  .dsh-quota-panel-row:focus-within > .dsh-quota-panel-actions {
    opacity: 1;
    pointer-events: auto;
  }
}

@media (prefers-reduced-motion: reduce) {
  .dsh-quota-panel-actions { transition: none; }
}

.dsh-quota-panel-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-quota-panel-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 2px;
  border-radius: var(--dsw-radius-sm, 4px);
}

.dsh-quota-panel-row[data-hidden='true'] > input { opacity: 0.5; }

.dsh-quota-panel-check {
  flex: none;
  width: 13px;
  height: 13px;
  margin: 0;
  accent-color: var(--dsw-alias-state-business-primary, currentColor);
  cursor: pointer;
}

.dsh-quota-panel-input {
  box-sizing: border-box;
  flex: 1 1 auto;
  min-width: 0;
  height: 22px;
  padding: 0 6px;
  border: 0.5px solid transparent;
  border-radius: var(--dsw-radius-sm, 4px);
  background: transparent;
  color: inherit;
  font: inherit;
}

.dsh-quota-panel-input:hover { border-color: var(--dsw-alias-border-l1); }

.dsh-quota-panel-input:focus {
  outline: none;
  border-color: var(--dsw-alias-border-l2, var(--dsw-alias-border-l1));
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.12));
}

.dsh-quota-panel-handle { cursor: grab; }
.dsh-quota-panel-handle:active { cursor: grabbing; }

.dsh-quota-panel-row[data-dragging='true'] { opacity: 0.4; }

.dsh-quota-panel-row[data-drop-edge='after'] { box-shadow: inset 0 -2px 0 var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); }
.dsh-quota-panel-row[data-drop-edge='before'] {
  box-shadow: inset 0 2px 0 var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary));
}

/* The ring: remaining share as an arc, sized to the stat line. */
.dsh-quota-ring {
  flex: none;
  display: block;
  color: var(--dsw-alias-label-tertiary);
}

/* Never shrink, never elide. */
.dsh-quota-name,
.dsh-quota-value {
  flex: none;
  white-space: nowrap;
}

.dsh-quota-value { color: var(--dsw-alias-label-secondary); }

/* Multi-window rows (Antigravity): the two allowances sit side by side. The
   window key ("5小时" / "7天") is quieter than its percentage, so the numbers
   stay the thing the eye lands on, and a faint dot separates the pair. */
.dsh-quota-win {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex: none;
  white-space: nowrap;
}

.dsh-quota-winkey {
  flex: none;
  color: var(--dsw-alias-label-tertiary);
  font-size: 0.92em;
}

.dsh-quota-windot {
  flex: none;
  margin-inline: 1px;
  color: var(--dsw-alias-label-caption, var(--dsw-alias-label-tertiary));
  opacity: 0.7;
}

/* The composer dock also hosts ui-conversation's context-occupancy meter (a
   ring plus percentage). The quota line occupies that space instead, so the
   meter is hidden — but only the meter: the dock keeps rendering the quota row
   it holds, and an activity panel, when open, still takes the slot.
   The meter is the dock's direct sibling after the slot, identified by its
   own percentage label rather than by a hashed class name. */
[data-composer-dock] > :has(> button[aria-haspopup="dialog"]):not(:has(.dsh-quota-bar)) {
  display: none;
}

/* A quiet middle dot between providers, lighter than the readings it divides. */
.dsh-quota-sep {
  flex: none;
  color: var(--dsw-alias-label-caption, var(--dsw-alias-label-tertiary));
  font-size: 0.92em;
  line-height: 1;
  user-select: none;
}

.dsh-quota-sep::before { content: '·'; }

/* Hover detail: the per-window breakdown, portalled above the line.
   Appearance only — position and visibility come from the component, which
   places the bubble from the item's own rect. */
.dsh-quota-detail {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 6px 10px;
  width: max-content;
  box-sizing: border-box;
  position: fixed;
  transform: translateX(-50%);
  z-index: 9999;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 8px 11px;
  border-radius: var(--dsw-radius-lg, 10px);
  border: 0.5px solid var(--dsw-alias-border-l2, var(--dsw-alias-border-l1));
  /* Two stacked solid layers: even if the theme token carries alpha, the base
     underneath is opaque, so nothing behind the bubble can bleed through. */
  background-color: var(--dsw-alias-bg-base, #1b1b1e);
  background-image: linear-gradient(
    var(--dsw-alias-bg-layer-2, transparent),
    var(--dsw-alias-bg-layer-2, transparent)
  );
  box-shadow: 0 10px 32px rgba(0, 0, 0, 0.45), 0 2px 8px rgba(0, 0, 0, 0.3);
  color: var(--dsw-alias-label-primary);
  font-size: 12px;
  line-height: 17px;
  font-variant-numeric: normal;
  white-space: normal;
  overflow-wrap: anywhere;
  pointer-events: auto;
}

.dsh-quota-detail-group,
.dsh-quota-fields {
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: auto minmax(0, 1fr);
  grid-template-columns: subgrid;
  gap: 2px 10px;
  min-width: 0;
  margin: 0;
}

.dsh-quota-detail-group + .dsh-quota-detail-group {
  padding-top: 5px;
  border-top: 1px solid var(--dsw-alias-border-l2);
}

.dsh-quota-detail-heading {
  grid-column: 1 / -1;
  color: var(--dsw-alias-label-secondary);
  font-weight: 500;
}

.dsh-quota-fields dt { color: var(--dsw-alias-label-secondary); }

.dsh-quota-fields dd {
  margin: 0;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

`;

    return {
      inject: ['slots', 'locale', 'remote', 'remote.account'],
      apply(ctx) {
        ctx.effect(() => {
          const disposers = [];
          const dictionaries = [
            ['zh', {
              'bar.aria': '剩余额度',
              'label.balance': '余额',
              'label.plan': '套餐',
              'label.account': '账号',
              'label.status': '状态',
              'label.readAt': '读取时间',
              'status.stale': '上次读取',
              'status.unavailable': '暂不可用',
              'label.remaining': '剩余额度',
              'label.nextReset': '下次重置',
              'label.clear': '下次清空',
              'label.clearAmount': '待清空',
              'label.accountName': '账号名称',
              'label.total': '剩余额度',
              'label.capacity': '总额度',
              'label.used': '已用',
              'label.creditBalance': '积分余额',
              'label.creditsAvailable': '可用，数额未知',
              'label.unlimited': '不限',
              'label.cycle': '额度周期',
              'label.starts': '开始',
              'label.ends': '到期',
              'label.feature': '功能',
              'label.duration': '时长',
              'label.seconds': '{n} 秒',
              'time.daysHours': '{days} 天 {hours} 小时',
              'time.hoursMinutes': '{hours} 小时 {minutes} 分',
              'time.minutes': '{n} 分钟',
              'time.in': '{duration}后',
              'time.ago': '{duration}前',
              'label.allowed': '可用',
              'label.reached': '已达上限',
              'label.model': '模型',
              'label.yes': '是',
              'label.no': '否',
              'limit.usage': '常规用量',
              'limit.review': '代码审查',
              'limit.extra': '额外用量',
              'window.primary': '主窗口',
              'window.secondary': '次窗口',
              'window.5h': '5小时',
              'window.7d': '7天',
              'settings.open': '额度显示设置',
              'settings.title': '额度显示',
              'settings.visible': '是否显示',
              'settings.name': '名称',
              'settings.drag': '拖动排序',
              'settings.reset': '恢复全部默认名称和显示状态',
              'settings.resetAccount': '恢复 {name} 的默认名称和显示状态',
            }],
            ['en', {
              'bar.aria': 'Remaining balance',
              'label.balance': 'Balance',
              'label.plan': 'Plan',
              'label.account': 'Account',
              'label.status': 'Status',
              'label.readAt': 'Read at',
              'status.stale': 'Last reading',
              'status.unavailable': 'Unavailable',
              'label.remaining': 'Remaining quota',
              'label.nextReset': 'Next reset',
              'label.clear': 'Next clear',
              'label.clearAmount': 'Amount expiring',
              'label.accountName': 'Account name',
              'label.total': 'Total remaining',
              'label.capacity': 'Total quota',
              'label.used': 'Used',
              'label.creditBalance': 'Credit balance',
              'label.creditsAvailable': 'Available, amount unknown',
              'label.unlimited': 'Unlimited',
              'label.cycle': 'Quota cycle',
              'label.starts': 'Starts',
              'label.ends': 'Expires',
              'label.feature': 'Feature',
              'label.duration': 'Duration',
              'label.seconds': '{n} sec',
              'time.daysHours': '{days}d {hours}h',
              'time.hoursMinutes': '{hours}h {minutes}m',
              'time.minutes': '{n} min',
              'time.in': 'in {duration}',
              'time.ago': '{duration} ago',
              'label.allowed': 'Allowed',
              'label.reached': 'Limit reached',
              'label.model': 'Model',
              'label.yes': 'Yes',
              'label.no': 'No',
              'limit.usage': 'Standard usage',
              'limit.review': 'Code review',
              'limit.extra': 'Additional usage',
              'window.primary': 'Primary window',
              'window.secondary': 'Secondary window',
              'window.5h': '5h',
              'window.7d': '7d',
              'settings.open': 'Display settings',
              'settings.title': 'Quota display',
              'settings.visible': 'Visible',
              'settings.name': 'Name',
              'settings.drag': 'Drag to reorder',
              'settings.reset': 'Reset all names and visibility',
              'settings.resetAccount': 'Reset name and visibility for {name}',
            }],
          ];
          try {
            for (const [locale, dict] of dictionaries) disposers.push(ctx.locale.register(NS, locale, dict));
          } catch (error) {
            for (const dispose of disposers.reverse()) dispose();
            throw error;
          }
          return () => { for (const dispose of disposers) dispose(); };
        }, 'quota-bar: dictionaries');

        ctx.effect(() => {
          const style = document.createElement('style');
          style.dataset.plugin = '@local/dsh-quota-bar';
          style.textContent = STYLESHEET;
          document.head.appendChild(style);
          return () => style.remove();
        }, 'quota-bar: styles');

        const heroFrameSlot = 'conversation.hero.frame';
        ctx.slots.inject(heroFrameSlot, () => ctx.slots.register({
          name: heroFrameSlot,
          id: 'quota-bar',
          locale: NS,
        }, function HeroQuota({ hero, children, t }) {
          return h(HeroQuotaFrame, { ctx, hero, children, t });
        }));

        // Replace the composer's own statistics line (ui-chat registers the
        // `activity` and `usage` cells there) with the balance reading. Same cell
        // ids at a lower priority win the single-cell election, so the shipped
        // pills are shadowed rather than coexisting with a second line.
        ctx.slots.inject('conversation.composer.dock', function* register() {
          yield ctx.slots.register({
            name: 'conversation.composer.dock',
            id: 'activity',
            order: 0,
            priority: -1,
            locale: NS,
          }, function DockQuota({ t }) {
            return h(BalanceBar, { ctx, t });
          });
          yield ctx.slots.register({
            name: 'conversation.composer.dock',
            id: 'usage',
            order: 1,
            priority: -1,
            locale: NS,
          }, function DockQuotaTail() {
            // The reading is drawn by the `activity` cell above; this cell only
            // suppresses the shipped usage pill beside it.
            return null;
          });
        });
      },
    };
  },
});
