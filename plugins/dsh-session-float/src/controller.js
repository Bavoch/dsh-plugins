// View-only state. Session references share DSH's existing binding and event stream.
export function clampGeometry(value, bounds) {
  const width = Math.max(1, Math.min(value.width, bounds.width));
  const height = Math.max(1, Math.min(value.height, bounds.height));
  return { x: Math.max(0, Math.min(value.x, bounds.width - width)),
    y: Math.max(0, Math.min(value.y, bounds.height - height)), width, height };
}

export function createWindowController({ sessions, layout, navigation, panelId, source }) {
  let state = { windows: [], notice: '' };
  let bounds = { left: 8, top: 56, width: 1000, height: 650 };
  let active = true;
  const listeners = new Set();
  const releaseAfterCommit = new Set();
  const publish = () => { for (const listener of [...listeners]) listener(); };
  const update = windows => { state = { ...state, windows }; publish(); };
  const mainId = () => Object.values(sessions.list.getSnapshot().byId)
    .find(row => (row.retainedBy.mainView ?? 0) > 0)?.id;
  const remove = id => {
    const item = state.windows.find(item => item.id === id);
    if (item) update(state.windows.filter(item => item.id !== id));
    return item;
  };
  // Return navigation already owns mainView. Defer our release past the synchronous
  // navigation notifications; no binding lifetime gap is introduced by this handoff.
  const releaseSoon = item => {
    if (!item) return;
    releaseAfterCommit.add(item.reference);
    queueMicrotask(() => {
      if (releaseAfterCommit.delete(item.reference)) item.reference.release();
    });
  };
  const reconcile = () => {
    if (!active || layout.panelInfo.getSnapshot().activePanelId !== null) return;
    const id = mainId();
    if (id) releaseSoon(remove(id));
  };
  const unlistenList = sessions.list.subscribe(reconcile);
  const unlistenPanel = layout.panelInfo.subscribe(reconcile);
  const controller = {
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    getSnapshot: () => state,
    getBounds: () => bounds,
    mainId,
    setBounds(next) {
      bounds = next;
      update(state.windows.map(item => ({ ...item, ...clampGeometry(item, bounds) })));
    },
    clearNotice() { state = { ...state, notice: '' }; publish(); },
    pop(id, title) {
      if (!active) return;
      if (state.windows.some(item => item.id === id)) { controller.front(id); return; }
      let reference;
      try {
        reference = sessions.retain(id, { source });
        // A separate main panel unmounts the main composer before its embedded replacement mounts.
        if (mainId() === id && layout.panelInfo.getSnapshot().activePanelId === null) layout.selectPanel(panelId);
        const offset = (state.windows.length % 7) * 28;
        const geometry = clampGeometry({ x: Math.max(0, bounds.width - 650) / 2 + offset,
          y: 18 + offset, width: 620, height: 560 }, bounds);
        update([...state.windows, { id, title, reference, phase: 'loading', error: '', ...geometry }]);
        reference.ready.then(() => {
          if (!active) return;
          update(state.windows.map(item => item.reference === reference ? { ...item, phase: 'ready' } : item));
        }, error => {
          if (!active) return;
          update(state.windows.map(item => item.reference === reference
            ? { ...item, phase: 'error', error: String(error?.message ?? error) } : item));
        });
      } catch (error) {
        reference?.release();
        state = { ...state, notice: String(error?.message ?? error) }; publish();
      }
    },
    front(id) {
      const item = state.windows.find(item => item.id === id);
      if (item && state.windows.at(-1) !== item) update([...state.windows.filter(item => item.id !== id), item]);
    },
    move(id, x, y) {
      update(state.windows.map(item => item.id === id ? { ...item, ...clampGeometry({ ...item, x, y }, bounds) } : item));
    },
    putBack(id) {
      const item = remove(id);
      if (!item) return;
      try {
        // Navigation acquires mainView ownership synchronously before releasing our reference.
        navigation.openSession(id);
        releaseSoon(item);
      } catch (error) {
        update([...state.windows, item]);
        state = { ...state, notice: String(error?.message ?? error) }; publish();
      }
    },
    dispose() {
      if (!active) return;
      active = false;
      unlistenList(); unlistenPanel();
      const previous = state.windows;
      update([]);
      if (layout.panelInfo.getSnapshot().activePanelId === panelId) layout.selectPanel(null);
      for (const item of previous) item.reference.release();
      for (const reference of releaseAfterCommit) reference.release();
      releaseAfterCommit.clear(); listeners.clear();
    },
  };
  return controller;
}
