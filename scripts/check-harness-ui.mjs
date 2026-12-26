import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const browser = await chromium.launch({headless: true});
try {
  const page = await browser.newPage({offline:true});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setContent(`
    <div data-queue-dock><section><span><button id="expand" aria-expanded="false" aria-controls="items">open</button></span>
    <ul id="items"><li><button id="edit" aria-controls="items" aria-expanded="false"></button></li></ul></section></div>
    <div data-queue-dock><button id="other" aria-expanded="false" aria-controls="items"></button></div>
    <span><span class="abc_crumbCurrent">old</span><span data-dsh-header-project>new</span></span>
    <span class="def_crumbCurrent">native</span>
    <div data-sidebar-right-session="s" data-sidebar-right-open>
      <div data-dockkit-strip><span><div data-dockkit-strip-tabs="one"></div></span></div>
      <div data-slot="sidebar.right.pane.tab"><form><div><span><input value="http://localhost:5123"></span></div></form>
        <div role="status">ERR_CONNECTION_REFUSED</div>
        <div aria-busy="false"><div id="viewport" aria-label="browser"><webview></webview></div></div>
      </div>
    </div>`);
  await page.evaluate(() => {
    window.api = {};
    window.cleanups = [];
    window.clicks = [];
    document.addEventListener('click', event => clicks.push(event.target.id));
    window.__ModuleLoader__ = {load(module) {
      const stub = {useState: init => [init, () => {}], useLayoutEffect: fn => cleanups.push(fn()),
        useEffect() {}, useCallback: fn => fn, createElement() {}, createPortal() {}};
      api[module.id.split('dsh-').pop()] = module.factory(() => stub);
    }};
  });
  for (const [name, exports] of Object.entries({
    'queue-expanded':'', 'project-runner':'savedPreviews', 'preview-element-context':'BrowserPicker',
    'browser-tabs':'visibleTabGroups', 'header-project':'STYLE',
  })) {
    let code = readFileSync(new URL('../plugins/dsh-' + name + '/client.js',import.meta.url),'utf8');
    // Expose the installed functions only inside this isolated fixture.
    if (exports) {
      const pos = code.lastIndexOf('\n    return {');
      assert(pos > 0);
      code = code.slice(0,pos) + '\n    return {' + exports + '};' + code.slice(pos);
    }
    await page.addScriptTag({content:code});
  }
  await page.evaluate(() => {
    api['queue-expanded'].apply({slots:{inject(){}},effect:fn=>cleanups.push(fn())});
  });
  await page.addStyleTag({content:await page.evaluate(()=>api['header-project'].STYLE)});
  await page.waitForFunction(()=>clicks.length > 0, null, {timeout:2000});
  await page.evaluate(()=>document.body.append(document.createElement('div')));
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  assert.deepEqual(await page.evaluate(()=>clicks),['expand']);
  assert(await page.locator('#expand').isVisible());
  await page.evaluate(()=>document.querySelector('#expand').setAttribute('aria-expanded','true'));
  await page.locator('#expand').waitFor({state:'hidden',timeout:2000});
  assert(await page.locator('.abc_crumbCurrent').isHidden());
  assert(await page.locator('.def_crumbCurrent').isVisible());
  assert.deepEqual(await page.evaluate(()=>{
    const tabs = api['browser-tabs'].visibleTabGroups;
    const first = tabs()[0].paneId;
    document.querySelector('[data-sidebar-right-session]').dataset.sidebarRightSession = 'next';
    const second = tabs()[0].sessionId;
    const targets = api['project-runner'].savedPreviews;
    const local = targets('Restore')[0]?.origin;
    document.querySelector('input').value = 'https://example.org';
    const external = targets('Restore').length;
    api['preview-element-context'].BrowserPicker({frame:document.querySelector('webview')});
    const anchors = document.querySelectorAll('form .dsh-preview-pick-anchor').length;
    for (const dispose of cleanups.reverse()) dispose?.();
    return [first,second,local,external,anchors,document.querySelectorAll('.dsh-preview-pick-anchor').length];
  }), ['one','next','http://localhost:5123',0,1,0]);
  assert(await page.locator('#expand').isVisible());
  // Both portals render into the native section. Re-discovery must keep
  // the same native targets after the Run controls have appeared.
  const restored = await page.evaluate(async () => {
    const panel = document.querySelector('[data-sidebar-right-session]');
    const scan = () => api['project-runner'].savedPreviews('Restore');
    const originals = [45173, 45174].map(port => {
      const section = document.createElement('section');
      section.setAttribute('aria-label', 'Restore');
      section.innerHTML = '<p>Restore</p><p>Project</p><p>http://localhost:' + port + '/</p><button>Restore</button>';
      panel.append(section);
      return section.querySelector('button');
    });
    const initial = scan();
    for (const { section, button } of initial) {
      button.setAttribute('data-dpr-native-restore', '');
      section.insertAdjacentHTML('beforeend', '<span class="dpr-restore-mark"></span><button class="dpr-btn dpr-restore-run">Run</button>');
    }
    let stable = 0;
    for (let frame = 0; frame < 30; frame++) {
      await new Promise(requestAnimationFrame);
      initial[0].section.lastElementChild.disabled = frame % 2 === 0;
      const next = scan();
      if (next.length === 2 && next.every((target, i) => target.button === originals[i] && !target.disabled)) stable++;
    }
    originals[0].parentElement.append(document.createElement('button'));
    const ambiguous = scan();
    originals[0].parentElement.remove();
    originals[1].disabled = true;
    const remaining = scan();
    return {stable, ambiguous: ambiguous.length, remaining: remaining.length, disabled: remaining[0]?.disabled};
  });
  assert.deepEqual(restored, {stable:30, ambiguous:1, remaining:1, disabled:true});
  console.log('PASS: two preview panes retain both native restore buttons across 30 frames');
  assert.deepEqual(errors,[]);
  console.log('PASS: queue, native title fallback, tab identity, preview recovery and picker cleanup');
} finally {
  await browser.close();
}
