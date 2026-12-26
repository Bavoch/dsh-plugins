window.__ModuleLoader__.load({
  id: '@local/dsh-project-runner',
  factory(require) {
    const React = require('react');
    const { createPortal, flushSync } = require('react-dom');
    const h = React.createElement;
    const id = 'project-runner';
    const endpoint = '/api/dsh-project-runner';
    /** The project-icons Host route; the sidebar paints the same artwork. */
    const iconRoute = '/api/project-icon';
    const providerId = '@local/dsh-project-runner';
    const changes = new EventTarget();
    let connection;
    const canPoll = () => !document.hidden && (!connection || connection.getSnapshot() === 'connected');
    const requestedPreviews = new WeakMap();
    const zh = {
      cancel: '取消启动', waitingForServer: '等待服务响应', serverDelayed: '服务尚未就绪，继续等待中',
      compiling: '正在编译应用', startingFrontend: '正在启动开发服务',
      title: '项目运行管理', refresh: '刷新', loading: '正在读取项目…', empty: '暂无工作区，可从左侧栏添加',
      run: '运行', stop: '停止', running: '运行中', starting: '启动中', stopping: '停止中',
      restart: '重启', restarting: '重启中', waitingForWindow: '正在启动应用，等待窗口显示…', windowDelayed: '窗口尚未显示，可停止后重试',
      checkingEnvironment: '检查环境', installingRuntime: '安装 Node.js', preparingManager: '准备包管理器',
      installingDependencies: '安装依赖', installingElectron: '安装 Electron', preparationFailed: '运行环境准备失败',
      idle: '未运行', stopped: '已停止', exited: '已退出', failed: '运行失败',
      directory: '目录', log: '错误输出',
      noCommand: '未识别到运行命令，请检查根目录 package.json 中的 dev、start 或 serve 脚本', missingDirectory: '目录已不存在', unreadableManifest: '无法读取 package.json',
      unsupportedManager: '暂不支持此包管理器', projectRemoved: '项目已移除，请刷新', alreadyRunning: '项目已在运行',
      commandChanged: '运行命令已变更，请刷新后重试', startFailed: '无法启动进程', processFailed: '进程异常退出',
      exitUnknown: '无法确认进程已退出，可尝试停止', stopFailed: '停止失败，可重试', invalidRequest: '操作无效',
      unavailable: '项目运行服务未就绪，请完全退出并重新打开 Harness', unexpected: '操作失败，请重试', loadFailed: '无法读取项目，请刷新重试',
      accessDenied: '当前连接无权管理项目，请在本机 Harness 中重试', expired: '连接已失效，请重新打开 Harness',
      timedOut: '项目运行服务响应超时，请刷新查看最新状态',
      guideTitle: '项目运行', noSessionProject: '当前会话未关联项目', preview: '打开预览', runAddress: '运行地址',
      noPreview: '未检测到可访问的本机预览地址', previewFailed: '无法打开内置浏览器',
      retryRun: '运行失败，重试',
    };
    const en = {
      cancel: 'Cancel', waitingForServer: 'Waiting for server', serverDelayed: 'Still waiting for server',
      compiling: 'Compiling app', startingFrontend: 'Starting development server',
      title: 'Project runner', refresh: 'Refresh', loading: 'Loading projects…', empty: 'Add a workspace from the left sidebar.',
      run: 'Run', stop: 'Stop', running: 'Running', starting: 'Starting', stopping: 'Stopping',
      restart: 'Restart', restarting: 'Restarting', waitingForWindow: 'Waiting for the app window…', windowDelayed: 'Window still pending. Stop and retry if needed.',
      checkingEnvironment: 'Checking environment', installingRuntime: 'Installing Node.js', preparingManager: 'Preparing package manager',
      installingDependencies: 'Installing dependencies', installingElectron: 'Installing Electron', preparationFailed: 'Could not prepare the environment',
      idle: 'Idle', stopped: 'Stopped', exited: 'Exited', failed: 'Run failed',
      directory: 'Directory', log: 'Error output',
      noCommand: 'No run command detected. Check for dev, start, or serve in the root package.json.', missingDirectory: 'Directory is missing', unreadableManifest: 'Could not read package.json',
      unsupportedManager: 'Unsupported package manager', projectRemoved: 'Project was removed. Refresh the list.', alreadyRunning: 'The project is already running',
      commandChanged: 'The run command changed. Refresh and try again.', startFailed: 'Could not start the process', processFailed: 'The process exited with an error',
      exitUnknown: 'Process exit could not be verified. Try stopping it.', stopFailed: 'Could not stop the process. Try again.', invalidRequest: 'Invalid operation',
      unavailable: 'Project runner is not ready. Quit and reopen Harness.', unexpected: 'Operation failed. Try again.', loadFailed: 'Could not load projects. Refresh and try again.',
      accessDenied: 'This connection cannot manage projects. Try again in the local Harness app.', expired: 'Connection expired. Reopen Harness.',
      timedOut: 'Project runner timed out. Refresh to check the latest status.',
      guideTitle: 'Run project', noSessionProject: 'This session has no workspace', preview: 'Open preview', runAddress: 'Run address',
      noPreview: 'No reachable local preview address detected', previewFailed: 'Could not open the sidebar browser',
      retryRun: 'Run failed · Retry',
    };
    const active = new Set(['starting', 'running', 'stopping']);
    const css = `
      .dpr-panel { height: 100%; min-width: 0; overflow: auto; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); }
      .dpr-inner { max-width: 800px; margin-inline: auto; padding: 16px; container-type: inline-size; }
      .dpr-head, .dpr-row-head, .dpr-row-actions { display: flex; align-items: center; flex-wrap: wrap; }
      .dpr-head { justify-content: space-between; gap: 8px; margin-bottom: 16px; }
      .dpr-head h1 { margin: 0; font-size: 18px; line-height: 26px; }
      .dpr-list { margin: 0; padding: 0; list-style: none; border-top: 1px solid var(--dsw-alias-border-l1); }
      /* Icon in its own column, vertically centred against the whole row: title,
         actions, directory, command, feedback and log all sit to its right. */
      .dpr-row { display: flex; align-items: center; gap: 10px; padding-block: 8px; border-bottom: 1px solid var(--dsw-alias-border-l1); overflow-wrap: anywhere; }
      .dpr-row-body { flex: 1 1 auto; min-width: 0; }
      .dpr-row-head { gap: 4px 12px; min-height: 32px; }
      .dpr-row-icon { display: inline-grid; place-items: center; flex: none; width: 32px; height: 32px; }
      .dpr-row-icon img { display: block; width: 100%; height: 100%; object-fit: contain; border-radius: 5px; }
      .dpr-row-icon-letter { display: inline-flex; align-items: center; justify-content: center; width: 100%; height: 100%; border-radius: 50%; font-size: 13px; line-height: 1; }
      .dpr-row-title { flex: 1 1 auto; min-width: 0; font-size: 14px; line-height: 20px; font-weight: 600; }
      .dpr-running-dot { display: inline-block; width: 6px; height: 6px; margin-inline-start: 6px; vertical-align: middle; border-radius: 50%; background: var(--dsw-alias-state-success-primary); }
      .dpr-issue { display: inline-grid; place-items: center; flex: none; width: 14px; height: 14px; margin-inline-start: 4px; vertical-align: -2px; color: var(--dsw-alias-state-warn-primary, var(--dsw-alias-label-secondary)); cursor: help; }
      .dpr-guide-title .dpr-issue { margin-inline-start: 6px; }
      .dpr-row-actions { justify-content: flex-end; gap: 4px 12px; margin-inline-start: auto; }
      .dpr-btn.dpr-icon-btn { box-sizing: border-box; display: inline-grid; place-items: center; flex: none; width: 32px; height: 32px; padding: 0; }
      .dpr-spinner { display: block; flex: none; width: 14px; height: 14px; }
      .dpr-spinner-arc { animation: dpr-spin .8s linear infinite; }
      @keyframes dpr-spin { to { stroke-dashoffset: -100; } }
      @media (prefers-reduced-motion: reduce) { .dpr-spinner-arc { animation: none; } }
      .dpr-state, .dpr-message, .dpr-trace, .dpr-meta { font-size: 12px; line-height: 18px; }
      .dpr-state, .dpr-muted { color: var(--dsw-alias-label-secondary); }
      .dpr-meta { display: flex; flex-wrap: wrap; gap: 2px 16px; margin: 0; color: var(--dsw-alias-label-tertiary); }
      .dpr-meta > div { display: flex; flex-wrap: wrap; gap: 0 6px; min-width: 0; max-width: 100%; }
      .dpr-meta dd { min-width: 0; margin: 0; overflow-wrap: anywhere; }
      .dpr-meta-value { display: flex; gap: 6px; }
      /* Sits on the first text line and stays there when the value wraps. */
      .dpr-meta-icon { flex: none; align-self: flex-start; margin-block-start: 2px; color: var(--dsw-alias-label-tertiary); }
      .dpr-row-feedback { margin: 4px 0 0; }
      @container (max-width: 350px) { .dpr-row { gap: 8px; } .dpr-row-icon { width: 24px; height: 24px; } .dpr-row-icon-letter { font-size: 11px; } .dpr-row-actions { gap: 4px 6px; } .dpr-meta { flex-direction: column; } }
      .dpr-btn { font: inherit; font-size: 13px; color: inherit; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; padding: 5px 10px; white-space: nowrap; cursor: pointer; }
      .dpr-btn:hover:enabled:not([aria-disabled="true"]) { background: var(--dsw-alias-button-floating-hover, var(--dsw-alias-bg-overlay)); }
      .dpr-btn:focus-visible, .dpr-trace:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); outline-offset: 2px; }
      .dpr-btn:disabled, .dpr-btn[aria-disabled="true"] { opacity: .55; cursor: default; }
      [data-dpr-refused] { display: none !important; }
      .dpr-refused {
        position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center;
        padding: 24px 18px; overflow: auto; text-align: center; color: var(--dsw-alias-label-primary);
      }
      .dpr-refused > strong { margin-bottom: 20px; font-size: 20px; line-height: 1.4; font-weight: 600; overflow-wrap: anywhere; }
      .dpr-refused > :last-child { margin-bottom: auto; }
      .dpr-refused > button { flex: none; }
      [data-dpr-native-restore] { display: none !important; }
      section:has(> [data-dpr-native-restore]) { gap: 0; padding: 24px 18px; color: var(--dsw-alias-label-primary); }
      section:has(> [data-dpr-native-restore]) > p { flex: none; margin: 0; max-width: min(100%, 420px); }
      section:has(> [data-dpr-native-restore]) > p:first-of-type { display: none; }
      section:has(> [data-dpr-native-restore]) > p:nth-of-type(2) {
        margin: 0 0 20px; font-size: 20px; line-height: 1.4; font-weight: 600; overflow-wrap: anywhere;
      }
      section:has(> [data-dpr-native-restore]) > p:last-of-type,
      section:has(> [data-dpr-native-restore="url"]) > p:nth-of-type(2) { display: none; }
      .dpr-restore-mark { order: -1; flex: none; margin: auto 0 14px; display: grid; }
      .dpr-restore-mark .dpr-row-icon { width: 52px; height: 52px; }
      .dpr-restore-mark .dpr-row-icon img { border-radius: 12px; }
      .dpr-restore-mark .dpr-row-icon-letter { font-size: 22px; }
      .dpr-btn.dpr-restore-run {
        display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-width: 112px;
        min-height: 36px; padding: 7px 18px; border: 0; border-radius: 9px; font-weight: 500;
        background: var(--dsw-alias-label-primary); color: var(--dsw-alias-bg-layer-1);
      }
      .dpr-btn.dpr-restore-run:hover:enabled { background: var(--dsw-alias-label-primary); opacity: .88; }
      .dpr-btn.dpr-restore-run:disabled { opacity: 1; cursor: progress; }
      .dpr-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
      .dpr-error { color: var(--dsw-alias-label-primary); }
      .dpr-trace { max-height: 7rem; overflow: auto; margin: 4px 0 0; padding: 4px 8px; border-inline-start: 2px solid var(--dsw-alias-border-l2); white-space: pre-wrap; overflow-wrap: anywhere; color: var(--dsw-alias-label-secondary); }
      .dpr-guide-entry {
        display: flex; flex-direction: column; align-items: center; width: 100%;
        color: var(--dsw-alias-label-primary); text-align: center;
      }
      .dpr-guide-entry .dpr-restore-mark { margin: 0 0 14px; }
      .dpr-guide-title { display: flex; align-items: center; max-width: 100%; font-size: 20px; line-height: 1.4; font-weight: 600; }
      .dpr-guide-name { overflow-wrap: anywhere; }
      .dpr-guide-title .dpr-running-dot { flex: none; }
      .dpr-guide-meta {
        display: flex; justify-content: center; flex-wrap: wrap; gap: 4px 8px;
        max-width: 100%; margin-top: 4px; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-tertiary);
      }
      .dpr-guide-meta code { font: inherit; padding: 0; margin: 0; overflow-wrap: anywhere; }
      .dpr-guide-meta .dpr-state { color: var(--dsw-alias-label-secondary); }
      .dpr-guide-actions { display: flex; justify-content: center; flex-wrap: wrap; gap: 8px; margin-top: 20px; }
      .dpr-guide-actions .dpr-btn { box-sizing: border-box; width: 112px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 36px; border-radius: 9px; }
      .dpr-guide-actions .dpr-btn:not(.dpr-restore-run) { background: transparent; padding-inline: 14px; }
      .dpr-guide-actions .dpr-btn:not(.dpr-restore-run):hover:enabled { background: var(--dsw-alias-interactive-bg-hover); }
      .dpr-guide-feedback { margin: 12px 0 0; font-size: 12px; line-height: 1.45; overflow-wrap: anywhere; }
      .dpr-guide-entry .dpr-trace { align-self: stretch; margin-top: 10px; text-align: start; }
      .dpr-guide-page { padding: 16px; }
      /* Keep the native guide controls and their shortcuts. The leading space
         yields first when the pane is short or the runner shows a log. */
      [data-sidebar-right-guide]:has(.dpr-guide-entry) {
        justify-content: flex-start;
        gap: 0;
        & > span[aria-hidden="true"], &::after { display: none; }
        &::before { content: ''; order: -2; flex: 0 1 calc(50% - 86px); }
        & > * { flex: none; }
        & > :has(.dpr-guide-entry) { order: -1; margin-bottom: 64px; }
        & :is([data-sidebar-right-guide-entry], button[aria-haspopup="menu"]):not([data-sidebar-right-guide-entry] *) {
          min-height: 38px;
          padding: 6px 14px;
          gap: 10px;
          border: 0;
          border-radius: 10px;
          background: transparent;
          color: var(--dsw-alias-label-secondary);
          &:is(:hover, :focus-within, [aria-expanded="true"]) {
            background: var(--dsw-alias-interactive-bg-hover);
            color: var(--dsw-alias-label-primary);
          }
          /* The terminal has an overlay button before its icon and title. */
          & > span:first-of-type { width: 20px; height: 20px; opacity: .75; }
          & > span:first-of-type svg { width: 18px; height: 18px; }
          & > span:nth-of-type(2) > span:nth-child(2) { display: none; }
          & > span:nth-of-type(2) > span:first-child,
          & > span:nth-of-type(2) > span:first-child > span[aria-hidden="true"] {
            font-size: 13px;
            color: inherit;
          }
        }
      }
      /* Hint panel, drawn by the page instead of the browser's own tooltip: the
         row's scroll container would clip a bubble living inside it, so these are
         portalled to the body and positioned by the component. */
      .dpr-hint {
        position: fixed; z-index: 9999; box-sizing: border-box;
        max-width: 260px; padding: 7px 11px;
        border: 1px solid var(--dsw-alias-border-l2);
        border-radius: 10px;
        /* Two stacked solid layers: even when the theme token carries alpha, the
           base underneath is opaque, so nothing behind the panel bleeds through. */
        background-color: var(--dsw-alias-bg-base, #1b1b1e);
        background-image: linear-gradient(var(--dsw-alias-bg-layer-2, transparent), var(--dsw-alias-bg-layer-2, transparent));
        box-shadow: 0 8px 24px rgba(0, 0, 0, .32), 0 1px 4px rgba(0, 0, 0, .18);
        color: var(--dsw-alias-label-primary);
        font-size: 12px; line-height: 17px; font-weight: 400;
        white-space: normal; overflow-wrap: anywhere;
        pointer-events: none;
        animation: dpr-hint-in .14s ease-out;
      }
      /* The pointer tracks the trigger's centre when the panel is clamped to the
         viewport edge, so it always aims at what it describes. */
      .dpr-hint::before {
        content: ''; position: absolute; width: 7px; height: 7px;
        left: var(--dpr-hint-arrow, 50%); margin-left: -4px;
        background: inherit;
        transform: rotate(45deg);
      }
      .dpr-hint[data-side='top']::before {
        bottom: -4px;
        border-inline-end: 1px solid var(--dsw-alias-border-l2);
        border-block-end: 1px solid var(--dsw-alias-border-l2);
      }
      .dpr-hint[data-side='bottom']::before {
        top: -4px;
        border-inline-start: 1px solid var(--dsw-alias-border-l2);
        border-block-start: 1px solid var(--dsw-alias-border-l2);
      }
      @keyframes dpr-hint-in { from { opacity: 0; } }
      /* Hidden until the component has placed it, so it never flashes at 0,0. */
      .dpr-hint[data-ready='false'] { opacity: 0; animation: none; }
      @media (prefers-reduced-motion: reduce) { .dpr-hint { animation: none; } }
    `;

    function Icon({ size = 18 }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.65, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M9 19H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5l2.5 3H19a2 2 0 0 1 2 2' }),
        h('path', { d: 'M13 12v9l8-4.5-8-4.5Z' }));
    }

    function RunSpinner() {
      const ring = { cx: 7, cy: 7, r: 5.75 };
      return h('svg', { className: 'dpr-spinner', viewBox: '0 0 14 14', fill: 'none',
        stroke: 'currentColor', strokeWidth: 2, 'aria-hidden': true },
        h('circle', { ...ring, opacity: 0.25 }),
        h('circle', { ...ring, className: 'dpr-spinner-arc', pathLength: 100,
          strokeDasharray: '25 75', strokeLinecap: 'round' }));
    }

    function RunPath() {
      return h('path', { d: 'M5 3.6a.6.6 0 0 1 .91-.51l6.2 4.4a.62.62 0 0 1 0 1.02l-6.2 4.4a.6.6 0 0 1-.91-.51Z' });
    }

    function PreviewIcon({ size = 26 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('rect', { x: 4.5, y: 6, width: 15, height: 12, rx: 2.25 }),
        h('path', { d: 'M10.5 9.5 14.5 12l-4 2.5z' }));
    }

    async function query(signal, input, sessionId) {
      const address = sessionId && !input ? `${endpoint}?session=${encodeURIComponent(sessionId)}` : endpoint;
      const response = await fetch(address, {
        signal, credentials: 'same-origin', method: input ? 'POST' : 'GET',
        headers: input ? { 'content-type': 'application/json', 'x-dsh-project-runner': '1' } : undefined,
        body: input ? JSON.stringify(input) : undefined,
      });
      if (response.status === 401) throw new Error('expired');
      if (response.status === 403) throw new Error('accessDenied');
      const value = await response.json().catch(() => null);
      signal.throwIfAborted();
      if (!response.ok) throw new Error(value?.error ?? (response.status === 404 ? 'unavailable' : 'loadFailed'));
      if (!Array.isArray(value)) throw new Error('unavailable');
      return value;
    }

    const loadIssues = new Set(['unavailable', 'accessDenied', 'expired', 'timedOut', 'loadFailed']);
    function actionIssue(error) {
      if (error.name === 'TimeoutError') return 'timedOut';
      return Object.hasOwn(en, error.message) ? error.message : 'unexpected';
    }
    function loadIssue(error) {
      if (error.name === 'TimeoutError') return 'timedOut';
      return loadIssues.has(error.message) ? error.message : 'loadFailed';
    }

    function localPreviewOrigin(address) {
      try {
        const url = new URL(address);
        if (url.username || url.password || !['http:', 'https:'].includes(url.protocol)
            || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return;
        return url.origin.replace(url.hostname, 'localhost');
      } catch { /* Other addresses use the native browser restore control. */ }
    }

    function savedPreviews(restoreLabel) {
      const targets = [];
      for (const section of document.querySelectorAll('[data-sidebar-right-session] section[aria-label]')) {
        if (section.getAttribute('aria-label') !== restoreLabel || section.closest('[hidden], [aria-hidden="true"]')) continue;
        // Our Run portal shares this section. Counting it would unmount it on every other frame.
        const buttons = section.querySelectorAll('button:not(.dpr-restore-run)');
        if (buttons.length !== 1) continue;
        const button = buttons[0];
        const address = section.querySelector('p:last-of-type')?.textContent?.trim();
        const origin = localPreviewOrigin(address);
        const sessionId = section.closest('[data-sidebar-right-session]').dataset.sidebarRightSession;
        if (button && origin && sessionId) targets.push({ section, button, address, origin, sessionId, disabled: button.disabled });
      }
      // A failed navigation has a status banner beside the viewport instead of
      // a restore section. Keep the native address form and webview mounted.
      for (const failure of document.querySelectorAll('[data-sidebar-right-session] [role="status"], [data-sidebar-right-session] [role="alert"]')) {
        if (!/\bERR_CONNECTION_REFUSED\b/.test(failure.textContent) || failure.closest('[hidden], [aria-hidden="true"]')) continue;
        const body = failure.parentElement;
        const input = body.querySelector(':scope > form input');
        const viewport = body.querySelector(':scope > [aria-busy="false"] > [id][aria-label]')
          ?? body.querySelector(':scope > [aria-busy="false"] > [class$="_viewport"]');
        const address = input?.value;
        const origin = localPreviewOrigin(address);
        const sessionId = failure.closest('[data-sidebar-right-session]').dataset.sidebarRightSession;
        if (!input?.form || !viewport || !origin || !sessionId || viewport.parentElement.querySelector('section[aria-label]')) continue;
        targets.push({ failure, input, viewport, section: viewport.parentElement, address, origin, sessionId });
      }
      return targets;
    }

    async function runSavedPreview(sessionId, signal, allowStart = false, onStarting) {
      const read = async () => {
        const [project] = await query(AbortSignal.any([signal, AbortSignal.timeout(8_000)]), undefined, sessionId);
        if (!project) throw new Error('noSessionProject');
        return project;
      };
      let project = await read();
      if (allowStart && project.state === 'running' && project.previewUrl && !project.desktop) {
        [project] = await query(AbortSignal.any([signal, AbortSignal.timeout(25_000)]), {
          id: project.id, sessionId, action: 'recoverPreview', runId: project.runId, command: project.command,
        });
        changes.dispatchEvent(new Event('change'));
        if (!project) throw new Error('projectRemoved');
      } else if (!active.has(project.state)) {
        if (!allowStart) return;
        if (!project.command) throw new Error(project.issue ?? 'noCommand');
        try {
          // Once explicitly submitted, the start belongs to the project. Switching
          // tabs must not cancel its notification to the newly visible tab.
          [project] = await query(AbortSignal.timeout(25_000), {
            id: project.id, sessionId, action: 'run', command: project.command,
          });
        } catch (error) {
          if (error.message !== 'alreadyRunning') throw error;
          project = await read();
        } finally {
          changes.dispatchEvent(new Event('change'));
        }
      }
      while (project && (project.state === 'starting' || project.state === 'running')) {
        signal.throwIfAborted();
        if (localPreviewOrigin(project.previewUrl)) return project.previewUrl;
        if (project.previewUrl || project.previewUnavailable
          || (project.desktop && project.state === 'running')) throw new Error('noPreview');
        onStarting?.(project);
        await new Promise(resolve => window.setTimeout(resolve, 750));
        signal.throwIfAborted();
        project = await read();
      }
      throw new Error(project?.issue ?? (project?.state === 'exited' ? 'noPreview' : 'failed'));
    }

    function showSavedPreview(preview, readyAddress) {
      if (preview.button?.disabled) return false;
      if (preview.button && localPreviewOrigin(readyAddress) === preview.origin) {
        preview.button.click();
        return true;
      }
      // When the dev server chooses another port, navigate through the native
      // address bar in the same tab and keep the saved route and viewport.
      const input = preview.input ?? preview.section.parentElement?.parentElement?.querySelector(':scope > form input');
      if (!input?.form || input.value !== preview.address) return false;
      if (preview.failure && !preview.failure.isConnected) return false;
      if (preview.origin === localPreviewOrigin(readyAddress)) {
        input.form.requestSubmit();
        return true;
      }
      const saved = new URL(preview.address);
      const ready = new URL(readyAddress);
      ready.pathname = saved.pathname;
      ready.search = saved.search;
      ready.hash = saved.hash;
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      flushSync(() => {
        setValue.call(input, ready.href);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      input.form.requestSubmit();
      return true;
    }

    function RefusedPreview({ target, t }) {
      const [project, setProject] = React.useState(null);
      const [starting, setStarting] = React.useState(false);
      const [issue, setIssue] = React.useState('');
      const operation = React.useRef(null);
      React.useEffect(() => {
        const controller = new AbortController();
        query(AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]), undefined, target.sessionId)
          .then(([current]) => {
            if (!controller.signal.aborted && current?.command && current.state !== 'stopping'
                && (!current.previewUrl || localPreviewOrigin(current.previewUrl) === target.origin)) setProject(current);
          }).catch(() => {}); // Leave the browser error intact without a runnable workspace.
        return () => controller.abort();
      }, [target.sessionId, target.origin]);
      React.useLayoutEffect(() => {
        if (!project) return;
        const { failure, viewport } = target;
        failure.setAttribute('data-dpr-refused', '');
        viewport.setAttribute('data-dpr-refused', '');
        return () => {
          operation.current?.abort();
          failure.removeAttribute('data-dpr-refused');
          viewport.removeAttribute('data-dpr-refused');
        };
      }, [project, target.failure, target.viewport]);

      async function run() {
        if (operation.current) return;
        if (target.input.value !== target.address) return setIssue('previewFailed');
        const controller = new AbortController();
        operation.current = controller;
        setStarting(true);
        setIssue('');
        try {
          const url = await runSavedPreview(target.sessionId, controller.signal, true, setStarting);
          if (!controller.signal.aborted && !showSavedPreview(target, url)) setIssue('previewFailed');
        } catch (error) {
          if (!controller.signal.aborted) setIssue(actionIssue(error));
        } finally {
          operation.current = null;
          if (!controller.signal.aborted) setStarting(false);
        }
      }

      if (!project) return null;
      return h('div', { className: 'dpr-refused' },
        h('span', { className: 'dpr-restore-mark' }, h(ProjectIcon, { project, sessionId: target.sessionId })),
        h('strong', null, project.title),
        h('button', { className: 'dpr-btn dpr-restore-run', type: 'button', disabled: Boolean(starting),
          'aria-live': 'polite', onClick: () => void run() },
          starting ? h(RunSpinner) : h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'currentColor', 'aria-hidden': true }, h(RunPath)),
          starting ? t(starting.stage || 'starting') : t(issue ? 'retryRun' : 'run')),
        issue && h('p', { className: 'dpr-guide-feedback', role: 'alert' }, t(issue)));
    }

    function SavedPreviewRun({ target, t }) {
      const operation = React.useRef(null);
      const check = React.useRef(null);
      const [checking, setChecking] = React.useState(true);
      const [starting, setStarting] = React.useState(false);
      const [issue, setIssue] = React.useState('');
      const title = target.section.querySelector(':scope > p:nth-of-type(2)')?.textContent?.trim();
      React.useLayoutEffect(() => {
        target.button.setAttribute('data-dpr-native-restore', !title || title === target.address ? 'url' : '');
        return () => {
          operation.current?.abort();
          target.button.removeAttribute('data-dpr-native-restore');
        };
      }, [target.button]);

      // Hidden tabs can mount long after the server started. Resolve the session's
      // current workspace without ever starting a stopped project on tab selection.
      React.useLayoutEffect(() => {
        if (target.disabled) return;
        const refresh = async () => {
          if (operation.current || !canPoll()) return;
          check.current?.abort();
          const controller = new AbortController();
          check.current = controller;
          const { signal } = controller;
          try {
            const ready = await runSavedPreview(target.sessionId, signal, false, current => {
              setStarting(current);
              setChecking(false);
            });
            if (ready && !signal.aborted && target.button.isConnected && !target.button.disabled
                && !target.section.closest('[hidden], [aria-hidden="true"]')) {
              showSavedPreview(target, ready);
            }
          } catch {
            // A failed status lookup leaves manual Run available.
          } finally {
            if (!signal.aborted) {
              check.current = null;
              setStarting(false);
              setChecking(false);
            }
          }
        };
        changes.addEventListener('change', refresh);
        document.addEventListener('visibilitychange', refresh);
        void refresh();
        return () => {
          changes.removeEventListener('change', refresh);
          document.removeEventListener('visibilitychange', refresh);
          check.current?.abort();
        };
      }, [target.button, target.address, target.sessionId, target.disabled]);

      async function run() {
        if (operation.current || !target.button.isConnected) return;
        check.current?.abort();
        const controller = new AbortController();
        operation.current = controller;
        setStarting(true);
        setIssue('');
        try {
          const readyAddress = await runSavedPreview(target.sessionId, controller.signal, true, setStarting);
          if (controller.signal.aborted) return;
          const opened = showSavedPreview(target, readyAddress);
          if (!opened && target.button.isConnected) setIssue('previewFailed');
        } catch (error) {
          if (!controller.signal.aborted) setIssue(actionIssue(error));
        } finally {
          operation.current = null;
          if (!controller.signal.aborted) setStarting(false);
        }
      }

      const label = starting ? t(starting.stage || 'starting') : t(issue ? 'retryRun' : 'run');
      return h(React.Fragment, null,
        h('span', { className: 'dpr-restore-mark' }, h(ProjectIcon, {
          project: { title: title && title !== target.address ? title : t('guideTitle') },
          sessionId: target.sessionId,
        })),
        !checking && h('button', {
          className: 'dpr-btn dpr-restore-run', type: 'button', disabled: Boolean(starting), onClick: () => void run(),
          'aria-live': 'polite', 'aria-atomic': true, title: issue ? t(issue) : undefined,
          'aria-description': issue ? t(issue) : undefined,
        }, starting ? h(RunSpinner) :
          h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'currentColor', 'aria-hidden': true }, h(RunPath)), label));
    }

    function SavedPreviewRuns({ restoreLabel, t }) {
      const [targets, setTargets] = React.useState([]);
      const keys = React.useRef(new WeakMap());
      const nextKey = React.useRef(0);
      React.useLayoutEffect(() => {
        let frame = 0;
        const sync = () => {
          frame = 0;
          const current = savedPreviews(restoreLabel);
          setTargets(previous => previous.length === current.length
            && previous.every((target, index) => target.button === current[index].button && target.failure === current[index].failure
              && target.section === current[index].section && target.input === current[index].input
              && target.address === current[index].address && target.sessionId === current[index].sessionId
              && target.disabled === current[index].disabled) ? previous : current);
        };
        const observer = new MutationObserver(records => {
          if (!frame && records.some(record => record.attributeName !== 'disabled'
              || record.target.hasAttribute('data-dpr-native-restore'))) frame = requestAnimationFrame(sync);
        });
        observer.observe(document.body, {
          subtree: true, childList: true, characterData: true, attributes: true,
          attributeFilter: ['aria-busy', 'aria-label', 'aria-hidden', 'hidden', 'disabled', 'data-sidebar-right-session'],
        });
        sync();
        return () => {
          observer.disconnect();
          cancelAnimationFrame(frame);
        };
      }, [restoreLabel]);
      return targets.map(target => {
        const anchor = target.failure ?? target.button;
        if (!keys.current.has(anchor)) keys.current.set(anchor, nextKey.current++);
        const key = keys.current.get(anchor);
        return createPortal(h(target.failure ? RefusedPreview : SavedPreviewRun, { target, t, key: JSON.stringify([target.sessionId, target.address]) }), target.section, key);
      });
    }

    /**
     * The absolute URL of a project's icon.
     *
     * The page may live under a route that is not the site root, so the Host
     * route is anchored to the origin it was served from. The Host answers
     * only directories a registered Workspace owns; a project without usable
     * artwork answers 404, which the row turns into its letter tile.
     * @param cwd - the project's registered directory.
     * @returns the URL to load in an `<img>`.
     */
    const iconUrl = (cwd) => `${window.location.origin}${iconRoute}?path=${encodeURIComponent(cwd)}`;

    /** First character of a project name, used when it has no icon. */
    const initialOf = (label) => {
      const trimmed = typeof label === 'string' ? label.trim() : '';
      return trimmed === '' ? '?' : Array.from(trimmed)[0].toUpperCase();
    };

    /**
     * The six tile hues shared with the sidebar's letter avatars, so the same
     * project reads as the same colour in both places.
     * @type {readonly number[]}
     */
    const TILE_HUES = Object.freeze([210, 160, 45, 340, 265, 20]);

    /**
     * A stable tile colour for one project.
     * @param key - the project's directory, else its title.
     * @returns an `hsl(...)` colour string.
     */
    const tileColour = (key) => {
      const text = typeof key === 'string' && key !== '' ? key : '?';
      let hash = 0;
      for (let i = 0; i < text.length; i += 1) {
        hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
      }
      return `hsl(${TILE_HUES[hash % TILE_HUES.length]} 42% 48%)`;
    };

    /**
     * Letter colour that stays legible on a tile.
     * @param bg - the `hsl(h s% l%)` tile colour.
     * @returns a same-hue tint or shade with enough contrast.
     */
    const readableOn = (bg) => {
      const match = /^hsl\(\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*\)$/.exec(String(bg));
      if (match === null) return 'var(--dsw-alias-label-primary)';
      const hue = Number(match[1]);
      return Number(match[3]) <= 55 ? `hsl(${hue} 75% 88%)` : `hsl(${hue} 70% 22%)`;
    };

    /**
     * A project's artwork, with a letter tile when it has none.
     *
     * Decorative: the title beside it carries the accessible name. A failed
     * load (no icon, or the icon route unavailable) permanently swaps to the
     * tile for this directory instead of retrying on every poll.
     */
    function ProjectIcon({ project, sessionId }) {
      const [failed, setFailed] = React.useState(false);
      if ((sessionId || project.cwd) && !failed) {
        return h('span', { className: 'dpr-row-icon', 'aria-hidden': true },
          h('img', {
            src: sessionId ? '/api/session-icon?session=' + encodeURIComponent(sessionId) : iconUrl(project.cwd),
            alt: '', loading: 'lazy', decoding: 'async', draggable: false,
            onError: () => setFailed(true),
          }));
      }
      const tile = tileColour(project.cwd || project.title);
      return h('span', { className: 'dpr-row-icon', 'aria-hidden': true },
        h('span', { className: 'dpr-row-icon-letter', style: { backgroundColor: tile, color: readableOn(tile), fontWeight: 600 } },
          initialOf(project.title)));
    }

    /**
     * A hover hint the page draws itself, instead of the browser's own tooltip.
     *
     * The rows sit in a scrolling container that also establishes a containment
     * context, so a bubble living inside a row would be clipped at the list's
     * edge. The panel is therefore portalled to the body and placed from the
     * trigger's own rect: above it when there is room, below it otherwise,
     * clamped to the viewport with the pointer still aimed at the trigger. It
     * follows the trigger while the list scrolls and closes on leave, blur,
     * scroll-off or Escape.
     *
     * The trigger keeps its own element — no wrapper — so a hint never changes
     * the row's layout; its props are merged onto the single child.
     * @param props.label - the localized hint text.
     * @param props.children - the single trigger element.
     */
    function Hint({ label, children }) {
      const anchor = React.useRef(null);
      const panel = React.useRef(null);
      const timer = React.useRef(0);
      const [open, setOpen] = React.useState(false);

      const close = React.useCallback(() => {
        window.clearTimeout(timer.current);
        setOpen(false);
      }, []);

      const openHint = React.useCallback(() => {
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setOpen(true), 150);
      }, []);

      React.useEffect(() => () => window.clearTimeout(timer.current), []);

      React.useEffect(() => {
        if (!open) return undefined;
        const escape = event => { if (event.key === 'Escape') close(); };
        window.addEventListener('keydown', escape);
        return () => window.removeEventListener('keydown', escape);
      }, [open, close]);

      React.useLayoutEffect(() => {
        if (!open) return undefined;
        const place = () => {
          const target = anchor.current;
          const box = panel.current;
          if (!target || !box) return;
          const rect = target.getBoundingClientRect();
          if (rect.bottom < 0 || rect.top > window.innerHeight) {
            setOpen(false);
            return;
          }
          const width = box.offsetWidth;
          const height = box.offsetHeight;
          const below = rect.top - height - 10 < 8;
          const top = below ? rect.bottom + 10 : rect.top - height - 10;
          const left = Math.min(Math.max(rect.left + rect.width / 2 - width / 2, 8), window.innerWidth - width - 8);
          const arrow = Math.min(Math.max(rect.left + rect.width / 2 - left, 12), width - 12);
          box.style.top = `${Math.round(top)}px`;
          box.style.left = `${Math.round(left)}px`;
          box.style.setProperty('--dpr-hint-arrow', `${Math.round(arrow)}px`);
          box.dataset.side = below ? 'bottom' : 'top';
          box.dataset.ready = 'true';
        };
        place();
        window.addEventListener('scroll', place, true);
        window.addEventListener('resize', place);
        return () => {
          window.removeEventListener('scroll', place, true);
          window.removeEventListener('resize', place);
        };
      }, [open]);

      return h(React.Fragment, null,
        React.cloneElement(children, {
          ref: anchor, onPointerEnter: openHint, onPointerLeave: close, onFocus: openHint, onBlur: close,
        }),
        open && createPortal(h('div', {
          ref: panel, className: 'dpr-hint', role: 'tooltip', 'data-ready': 'false', 'data-side': 'top',
        }, label), document.body));
    }

    /** The running marker beside a project name, with its hint panel. */
    function RunningDot({ label }) {
      return h(Hint, { label }, h('span', { className: 'dpr-running-dot', 'aria-hidden': true }));
    }

    /**
     * The "no run command detected" marker, shown beside the project name.
     *
     * The hint itself stays out of the row: hovering the marker opens the drawn
     * panel, and `aria-label` carries the same text for screen readers.
     * @param props.label - the localized hint.
     */
    function NoCommandIcon({ label }) {
      return h(Hint, { label },
        h('span', { className: 'dpr-issue', role: 'img', 'aria-label': label },
          h('svg', {
            width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
            strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
          },
            h('circle', { cx: 8, cy: 8, r: 6.2 }),
            h('path', { d: 'M8 4.7v4.1' }),
            h('path', { d: 'M8 11.4h.01' }))));
    }

    function MetaIcon({ path }) {
      return h('svg', {
        className: 'dpr-meta-icon', width: 14, height: 14, viewBox: '0 0 16 16',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.35,
        strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      }, h('path', { d: path }));
    }

    function progress(t, state, project) {
      if (state !== 'starting' || !project?.stage) return t(state);
      return h(React.Fragment, null, t(project.stage), project.elapsed > 0 &&
        h('span', { 'aria-hidden': true }, ' · ' + project.elapsed + 's'));
    }

    function Panel({ t }) {
      const [projects, setProjects] = React.useState(null);
      const [loadError, setLoadError] = React.useState('');
      const [refreshing, setRefreshing] = React.useState(false);
      const [pending, setPending] = React.useState({});
      const [errors, setErrors] = React.useState({});
      const controller = React.useRef();
      const request = React.useRef();
      const operations = React.useRef(new Set());

      const refresh = React.useCallback(async (signal, manual = false) => {
        if (!signal || signal.aborted || request.current || operations.current.size) return;
        const fetchController = new AbortController();
        request.current = fetchController;
        setRefreshing(true);
        try {
          const value = await query(AbortSignal.any([signal, fetchController.signal, AbortSignal.timeout(12_000)]));
          if (signal.aborted || fetchController.signal.aborted) return;
          setProjects(value);
          setLoadError('');
          setErrors(previous => Object.fromEntries(Object.entries(previous).filter(([projectId, issue]) => {
            const project = value.find(item => item.id === projectId);
            return issue && project && !(manual && issue === 'commandChanged') && !(issue === 'alreadyRunning' && active.has(project.state));
          })));
        } catch (error) {
          if (!signal.aborted && !fetchController.signal.aborted) {
            setLoadError(loadIssue(error));
          }
        } finally {
          if (request.current === fetchController) {
            request.current = undefined;
            if (!signal.aborted) setRefreshing(false);
          }
        }
      }, []);

      React.useEffect(() => {
        const lifetime = new AbortController();
        controller.current = lifetime;
        const update = () => { if (canPoll()) void refresh(lifetime.signal); };
        update();
        changes.addEventListener('change', update, { signal: lifetime.signal });
        document.addEventListener('visibilitychange', update, { signal: lifetime.signal });
        return () => {
          request.current = undefined;
          lifetime.abort();
        };
      }, [refresh]);

      const launching = projects?.some(item => item.state === 'starting' || item.state === 'stopping');
      React.useEffect(() => {
        const timer = window.setInterval(() => {
          if (canPoll()) void refresh(controller.current?.signal);
        }, launching ? 1000 : 5000);
        return () => window.clearInterval(timer);
      }, [refresh, launching]);

      async function act(project, action) {
        const signal = controller.current?.signal;
        if (!signal || operations.current.has(project.id)) return;
        operations.current.add(project.id);
        request.current?.abort();
        setErrors(previous => ({ ...previous, [project.id]: '' }));
        setPending(previous => ({ ...previous, [project.id]: action === 'run' ? 'starting' : 'stopping' }));
        try {
          const value = await query(AbortSignal.any([signal, AbortSignal.timeout(25_000)]), {
            id: project.id, action, command: project.command,
          });
          if (!signal.aborted) {
            const updated = value.find(item => item.id === project.id);
            changes.dispatchEvent(new Event('change'));
            setProjects(previous => updated
              ? previous?.map(item => item.id === project.id ? updated : item)
              : previous?.filter(item => item.id !== project.id));
          }
        } catch (error) {
          if (!signal.aborted) {
            const key = actionIssue(error);
            setErrors(previous => ({ ...previous, [project.id]: key }));
          }
        } finally {
          operations.current.delete(project.id);
          if (!signal.aborted) {
            setPending(previous => ({ ...previous, [project.id]: '' }));
            void refresh(signal);
          }
        }
      }

      return h('section', { className: 'dpr-panel', 'aria-labelledby': 'dpr-heading' },
        h('div', { className: 'dpr-inner' },
          h('header', { className: 'dpr-head' },
            h('h1', { id: 'dpr-heading' }, t('title')),
            h('button', { className: 'dpr-btn', type: 'button', 'aria-disabled': refreshing || operations.current.size > 0,
              onClick: () => void refresh(controller.current?.signal, true) }, t('refresh'))),
          loadError && h('p', { className: 'dpr-message dpr-error', role: 'alert' }, t(loadError)),
          !projects && !loadError && h('p', { className: 'dpr-message dpr-muted', role: 'status' }, t('loading')),
          projects?.length === 0 && h('p', { className: 'dpr-message dpr-muted' }, t('empty')),
          Boolean(projects?.length) && h('ul', { className: 'dpr-list' }, projects.map(project => h(ProjectRow, {
            key: project.id, project, pendingState: pending[project.id], actionError: errors[project.id], onAction: act, t,
          })))),
      );
    }

    function ProjectRow({ project, pendingState, actionError, onAction, t }) {
      const state = pendingState || project.state;
      const issue = actionError || project.issue;
      const action = pendingState !== 'starting' && active.has(state) ? 'stop' : 'run';
      const busy = Boolean(pendingState) || state === 'stopping';
      const preparing = state === 'starting';
      /* A project that is not running carries no state text; the run button says it. */
      const hideState = state === 'running' || state === 'idle';
      const label = t(preparing ? (busy ? 'starting' : 'cancel') : action);
      /* The missing-command hint lives in the name's tooltip, not in a line below. */
      const noCommand = issue === 'noCommand';
      return h('li', { className: 'dpr-row' },
        h(ProjectIcon, { key: project.cwd || project.title, project }),
        h('div', { className: 'dpr-row-body' },
          h('div', { className: 'dpr-row-head' },
            h('strong', { className: 'dpr-row-title' }, project.title,
              noCommand && h(NoCommandIcon, { label: t('noCommand') }),
              state === 'running' && h(RunningDot, { label: t('running') })),
            h('div', { className: 'dpr-row-actions' },
              h('span', { className: hideState ? 'dpr-sr' : 'dpr-state', role: 'status' },
                h('span', { className: 'dpr-sr' }, `${project.title} `), progress(t, state, project)),
              project.command && h(Hint, { label }, h('button', {
                className: 'dpr-btn dpr-icon-btn', type: 'button', 'aria-disabled': busy || undefined,
                'aria-label': `${label} · ${project.title}`,
                onClick: () => { if (!busy) void onAction(project, action); },
              }, preparing ? h(RunSpinner) : h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'currentColor', 'aria-hidden': true },
                action === 'run'
                  ? h(RunPath)
                  : h('rect', { x: 4, y: 4, width: 8, height: 8, rx: 1.25 })))))),
          h('dl', { className: 'dpr-meta' },
            h('div', null,
              h('dt', { className: 'dpr-sr' }, t('directory')),
              h('dd', { className: 'dpr-meta-value' },
                h(MetaIcon, { path: 'M2.6 4.6a1 1 0 0 1 1-1h2.6l1.3 1.5h4.9a1 1 0 0 1 1 1v5.8a1 1 0 0 1-1 1H3.6a1 1 0 0 1-1-1Z' }),
                h('span', null, project.cwd))),
            state === 'running' && project.previewUrl && h('div', null,
              h('dt', { className: 'dpr-sr' }, t('runAddress')),
              h('dd', { className: 'dpr-meta-value', role: 'status', 'aria-label': `${project.title} · ${t('runAddress')}` },
                h(MetaIcon, { path: 'M6.5 9.5l3-3M5.4 7.2 3.8 8.8a2.4 2.4 0 0 0 3.4 3.4l1.6-1.6m1.8-1.8 1.6-1.6a2.4 2.4 0 0 0-3.4-3.4L7.2 5.4' }),
                h('span', null, project.previewUrl)))),
          issue && !noCommand && h('p', {
            className: 'dpr-row-feedback dpr-message',
            role: 'alert',
          }, t(issue)),
          project.detail && h('pre', {
            className: 'dpr-trace', tabIndex: 0, role: 'region', 'aria-label': `${project.title} · ${t('log')}`,
          }, project.detail)),
      );
    }

    function SessionProjectCard({ t, sessionId, useTabInfo, registry }) {
      const { tab } = useTabInfo();
      const [project, setProject] = React.useState(undefined);
      const [issue, setIssue] = React.useState('');
      const [busy, setBusy] = React.useState('');
      const mounted = React.useRef(false);
      React.useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
      }, []);
      const operation = React.useRef(false);
      const loading = React.useRef(false);
      const revision = React.useRef(0);

      const readProject = React.useCallback(async signal => {
        if (signal.aborted || loading.current || operation.current) return;
        loading.current = true;
        const requestedRevision = revision.current;
        try {
          const [current] = await query(AbortSignal.any([signal, AbortSignal.timeout(8_000)]), undefined, sessionId);
          if (!signal.aborted && revision.current === requestedRevision) {
            setProject(current ?? null);
            setIssue(previous => {
              if (loadIssues.has(previous) || previous === 'commandChanged' || previous === 'projectRemoved') return '';
              if (previous === 'alreadyRunning' && active.has(current?.state)) return '';
              return previous;
            });
          }
        } catch (error) {
          if (!signal.aborted && revision.current === requestedRevision) setIssue(loadIssue(error));
        } finally {
          loading.current = false;
        }
      }, [sessionId]);

      const launching = project?.state === 'starting' || project?.state === 'stopping';
      React.useEffect(() => {
        if (!tab.visible) return;
        const lifetime = new AbortController();
        const signal = AbortSignal.any([tab.signal, lifetime.signal]);
        const refresh = () => { if (canPoll()) void readProject(signal); };
        refresh();
        changes.addEventListener('change', refresh, { signal });
        document.addEventListener('visibilitychange', refresh, { signal });
        const timer = window.setInterval(refresh, launching ? 1000 : 5000);
        return () => {
          lifetime.abort();
          window.clearInterval(timer);
        };
      }, [tab.visible, tab.signal, readProject, launching]);

      function openPreview(url) {
        try {
          const target = new URL(url);
          if (!registry.get('browser') || target.origin === window.location.origin) throw new Error('browser unavailable');
          tab.actions.openTab('browser', { params: { url } });
        } catch {
          setIssue('previewFailed');
        }
      }

      React.useEffect(() => {
        const requestedRun = requestedPreviews.get(tab.signal);
        if (!requestedRun || project === undefined) return;
        if (project?.runId !== requestedRun || !active.has(project.state) || project.previewUnavailable || project.desktop) {
          requestedPreviews.delete(tab.signal);
        } else if (tab.visible && project.previewUrl) {
          requestedPreviews.delete(tab.signal);
          openPreview(project.previewUrl);
        }
      });

      async function operate(action) {
        if (!project || operation.current) return;
        const signal = tab.signal;
        operation.current = true;
        revision.current += 1;
        setBusy(action);
        setIssue('');
        requestedPreviews.delete(signal);
        try {
          const request = step => query(AbortSignal.any([signal, AbortSignal.timeout(25_000)]), {
            id: project.id, sessionId, action: step, command: project.command,
          });
          if (action === 'restart') {
            const [stopped] = await request('stop');
            if (signal.aborted) return;
            if (mounted.current) setProject(stopped ?? null);
            if (stopped?.state !== 'stopped' || stopped.runId !== project.runId) {
              if (mounted.current) setIssue(stopped?.issue || (stopped ? 'stopFailed' : 'projectRemoved'));
              return;
            }
          }
          const [updated] = await request(action === 'restart' ? 'run' : action);
          if (!signal.aborted) {
            if (action !== 'stop' && active.has(updated?.state) && updated.runId) {
              requestedPreviews.set(signal, updated.runId);
            }
            if (mounted.current) setProject(updated ?? null);
          }
        } catch (error) {
          if (!signal.aborted && mounted.current) setIssue(actionIssue(error));
        } finally {
          operation.current = false;
          if (!signal.aborted && mounted.current) setBusy('');
          changes.dispatchEvent(new Event('change'));
        }
      }

      const state = busy === 'run' ? 'starting' : busy ? 'stopping' : project?.state;
      const action = active.has(state) ? 'stop' : 'run';
      const displayState = busy === 'restart' ? 'restarting' : state;
      const label = t(busy === 'restart' ? 'restarting' : state === 'starting' ? (busy ? 'starting' : 'cancel')
        : state === 'stopping' ? 'stopping' : action);
      /* Same as the panel: idle and running keep their text for screen readers only. */
      const hideState = Boolean(displayState) && (state === 'running' || state === 'idle' || busy === 'restart');
      /* A run this card starts still opens its preview once the address is ready;
         the card stays quiet while it waits, so only a real problem shows here. */
      const message = issue || project?.issue || (project?.previewUnavailable ? 'noPreview' : '');
      /* The missing-command hint hangs off the name instead of filling a line below. */
      const noCommand = message === 'noCommand';
      const canPreview = state === 'running' && project.previewUrl;
      return h('div', { className: 'dpr-guide-entry' },
        h('span', { className: 'dpr-restore-mark' }, h(ProjectIcon, {
          key: project?.id ?? sessionId, sessionId, project: project ?? { title: t('guideTitle') },
        })),
        h('div', { className: 'dpr-guide-title' },
          h('span', { className: 'dpr-guide-name' }, project?.title ?? t('guideTitle')),
          noCommand && h(NoCommandIcon, { label: t('noCommand') }),
          state === 'running' && h(RunningDot, { label: t('running') })),
        h('div', { className: 'dpr-guide-meta' },
          h('span', { className: hideState ? 'dpr-sr' : 'dpr-state', role: 'status' },
            displayState ? progress(t, displayState, project) : t(issue || (project === null ? 'noSessionProject' : 'loading'))),
          state !== 'starting' && busy !== 'restart' && project?.command && h('code', null, project.command)),
        project?.command && h('div', { className: 'dpr-guide-actions' },
          h('button', {
            className: 'dpr-btn dpr-restore-run', type: 'button',
            disabled: Boolean(busy) || state === 'stopping',
            'aria-label': label + ' · ' + project.title,
            onClick: () => { if (!busy && state !== 'stopping') void operate(action); },
          }, state === 'starting' || state === 'stopping' ? h(RunSpinner) :
            h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'currentColor', 'aria-hidden': true },
              action === 'run' ? h(RunPath) : h('rect', { x: 4, y: 4, width: 8, height: 8, rx: 1.25 })),
          label),
          canPreview && h('button', {
            className: 'dpr-btn', type: 'button', onClick: () => openPreview(project.previewUrl),
          }, h(PreviewIcon, { size: 18 }), t('preview')),
          state === 'running' && h('button', {
            className: 'dpr-btn', type: 'button',
            'aria-label': t('restart') + ' · ' + project.title,
            onClick: () => void operate('restart'),
          }, h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none',
            stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
            h('path', { d: 'M3 4v6h6 M3.4 10a9 9 0 1 1 1.2 7' })), t('restart'))),
        project && message && !noCommand && h('p', { className: 'dpr-guide-feedback', role: 'alert' }, t(message)),
        project?.detail && h('pre', {
          className: 'dpr-trace', tabIndex: 0, role: 'region', 'aria-label': `${project.title} · ${t('log')}`,
        }, project.detail),
      );
    }

    return {
      inject: ['slots', 'locale', 'connection'],
      apply(ctx) {
        connection = ctx.get('connection').state;
        ctx.effect(() => connection?.subscribe(() => {
          if (canPoll()) changes.dispatchEvent(new Event('change'));
        }) ?? (() => {}), 'project-runner: refresh after reconnect');
        ctx.effect(() => ctx.locale.register(id, { zh, en }), 'project-runner: locale');
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: id, locale: id }, Panel));
        const t = ctx.locale.bind(id);
        const overlay = 'shell.overlay';
        const browserLocale = ctx.locale.bind('sidebarBrowser');
        ctx.slots.inject(overlay, () => ctx.slots.register({ name: overlay, id, locale: id }, () =>
          h(SavedPreviewRuns, { t, restoreLabel: browserLocale('restore.previous') })));
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id, order: 7, locale: id, label: () => t('title'),
        }, Icon));
        ctx.inject(['sidebarRightTabs'], (right) => {
          const registry = right.sidebarRightTabs;
          right.effect(() => registry.register({
            id: providerId, kind: id, title: () => t('guideTitle'),
            guide: [{ id: 'current', order: 35, title: () => t('guideTitle'), icon: Icon }],
          }), 'project-runner: right sidebar tab');
          const card = props => h(SessionProjectCard, { ...props, key: props.sessionId, registry });
          const guide = 'sidebar.right.tab.guide.entry';
          const pane = 'sidebar.right.pane.tab';
          right.slots.inject(guide, () => right.slots.register({ name: guide, key: providerId, locale: id }, card));
          right.slots.inject(pane, () => right.slots.register({ name: pane, key: providerId, locale: id }, props =>
            h('div', { className: 'dpr-guide-page' }, card(props))));
        });
        ctx.effect(() => {
          const style = document.createElement('style');
          style.textContent = css;
          document.head.append(style);
          return () => style.remove();
        }, 'project-runner: styles');
      },
    };
  },
});
