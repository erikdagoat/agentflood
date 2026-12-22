#!/usr/bin/env node
// Opens every page of a web app in headless Chrome, takes screenshots and reports what is visibly wrong.
//   look.js <index.html or http://localhost address> <folder for screenshots> [more pages, e.g. "#/jobs/new"]
// Pages linked from the first one are found by themselves. Each run has its own browser and port,
// so several agents can run it at once. Exit code: 0 clean, 1 problems found, 2 could not run.
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const { pathToFileURL, fileURLToPath } = require('url');

const [target, out, ...extra] = process.argv.slice(2);
const quit = msg => { console.log(msg); process.exit(2); };
if (!target || !out) quit('usage: look.js <index.html or address> <folder for screenshots> [more pages]');
if (typeof WebSocket === 'undefined') quit('look.js needs Node 22 or newer. Check the pages another way and say so.');
const start = /^https?:/.test(target) ? target : pathToFileURL(path.resolve(target)).href;
// Only web pages on this computer: a rule that allows this command must not open the internet or show other files.
const isPage = u => { try { return /\.html?$/i.test(fs.realpathSync(fileURLToPath(u.origin === 'null' ? u.href.split(/[?#]/)[0] : u))); } catch { return false; } };
const local = u => u.href === 'about:blank' || (u.protocol === 'file:' && isPage(u)) || (/^https?:$/.test(u.protocol) && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname));
const away = [start, ...extra.map(e => new URL(e, start).href)].find(u => !local(new URL(u)));
if (away) quit(`look.js opens only .html files and localhost pages, not ${away}`);
const chrome = [process.env.CHROME_PATH,
  ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean)
    .flatMap(d => [path.join(d, 'Google/Chrome/Application/chrome.exe'), path.join(d, 'Microsoft/Edge/Application/msedge.exe')]),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge',
].find(p => p && fs.existsSync(p));
if (!chrome) quit('No Chrome or Edge found (set CHROME_PATH). Check the pages another way and say so.');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const SIZES = [[1280, 800, 'desktop'], [390, 844, 'phone']];
const MAX_PAGES = 15;

// Runs inside the page: what a person would see as broken.
function inspect() {
  const found = [], notes = [], sideways = new Map(), root = document.documentElement, W = root.clientWidth;
  const name = e => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''} "${(e.innerText || e.value || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`;
  const shown = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 1;
  if (root.scrollWidth > W + 1) found.push(`page is ${root.scrollWidth - W}px wider than the window`);
  for (const e of document.querySelectorAll('button,a,input,select,textarea,th,td,h1,h2,h3')) {
    if (!shown(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.bottom < 0 || r.right < 0) continue; // off-screen on purpose, such as skip links
    for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p), box = p.getBoundingClientRect(), over = Math.round(r.right - box.right);
      if (s.overflowX === 'visible' || over < 4) continue;
      if (box.width < 3 || box.height < 3) break; // hidden from view but kept for screen readers
      if (s.overflowX === 'hidden' || s.overflowX === 'clip') found.push(`${name(e)} is cut off by ${over}px on the right`);
      else sideways.set(p, [...(sideways.get(p) || []), e]);
      break;
    }
    if (/^(BUTTON|TH|H1|H2|H3)$/.test(e.tagName) && e.scrollWidth > e.clientWidth + 3 && e.clientWidth) found.push(`${name(e)}: its text does not fit`);
  }
  // A wide table that scrolls sideways is normal on a phone, but on a desktop it hides things.
  for (const [box, all] of sideways) {
    const buttons = all.filter(e => /^(BUTTON|A)$/.test(e.tagName)), list = [...new Set((buttons.length ? buttons : all).map(name))];
    (W > 700 ? found : notes).push(`a table or box needs sideways scrolling (${box.scrollWidth - box.clientWidth}px); not fully in view: ${list.slice(0, 3).join(', ')}${list.length > 3 ? ` and ${list.length - 3} more` : ''}`);
  }
  const floats = e => { for (; e && e !== document.body; e = e.parentElement) if (!/static|relative/.test(getComputedStyle(e).position)) return true; return false; };
  const over = [];
  const hits = [...document.querySelectorAll('button,a,input,select')].filter(shown).slice(0, 300);
  for (let i = 0; i < hits.length; i++) for (let j = i + 1; j < hits.length; j++) {
    const a = hits[i], b = hits[j];
    if (a.contains(b) || b.contains(a)) continue;
    const p = a.getBoundingClientRect(), q = b.getBoundingClientRect();
    const w = Math.min(p.right, q.right) - Math.max(p.left, q.left), h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
    if (w > 4 && h > 4 && !floats(a) && !floats(b)) over.push(`${name(a)} overlaps ${name(b)}`);
  }
  if (over.length) found.push(`${over[0]}${over.length > 1 ? ` and ${over.length - 1} more pairs` : ''} (fine if meant, as on a calendar: see the picture)`);
  for (const i of document.images) if (i.complete && !i.naturalWidth) found.push(`broken picture ${i.src.slice(0, 80)}`);
  const junk = document.body.innerText.match(/[^\n]*(\bNaN\b|\bundefined\b|\[object Object\]|Invalid Date)[^\n]*/g);
  if (junk) found.push(`shows broken text: ${junk[0].trim().slice(0, 80)}`);
  if (document.body.innerText.trim().length < 5) found.push('page is blank');
  return { found, notes: [...new Set(notes)] };
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'agentflood-look-'));
  const child = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', 'about:blank'], { stdio: 'ignore' });
  child.on('error', e => quit(`The browser did not start: ${e.message}`));
  const done = async code => {
    const gone = new Promise(r => child.once('exit', r));
    child.kill();
    await Promise.race([gone, sleep(3000)]);
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {}
    process.exit(code);
  };
  const limit = setTimeout(() => { console.log('Stopped after 90 seconds; pages above were checked.'); done(2); }, 90000);
  try {
    let port;
    for (let i = 0; i < 100 && !port; i++) { await sleep(100); try { port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch {} }
    if (!port) throw new Error('the browser gave no port');
    const own = new URL(start);
    // One page at one size, in a tab of its own.
    const visit = async (url, [width, height, size], n) => {
      const tab = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
      const ws = new WebSocket(tab.webSocketDebuggerUrl);
      await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('could not reach the browser')); });
      let id = 0, links = [], notes = [];
      const waiting = new Map(), problems = [];
      const send = (method, params = {}) => new Promise((ok, no) => {
        const k = ++id, late = setTimeout(() => { waiting.delete(k); no(new Error(`no answer to ${method}`)); }, 10000);
        waiting.set(k, d => { clearTimeout(late); d.error ? no(new Error(d.error.message)) : ok(d.result); });
        ws.send(JSON.stringify({ id: k, method, params }));
      });
      ws.onmessage = m => {
        const d = JSON.parse(m.data), p = d.params;
        if (d.id) { waiting.get(d.id)?.(d); waiting.delete(d.id); return; }
        if (d.method === 'Runtime.exceptionThrown') problems.push(`script error: ${(p.exceptionDetails.exception?.description || p.exceptionDetails.text).split('\n').slice(0, 2).join(' ')}`);
        if (d.method === 'Runtime.consoleAPICalled' && p.type === 'error') problems.push(`console error: ${p.args.map(a => a.value ?? a.description).join(' ').slice(0, 160)}`);
        if (d.method === 'Network.requestWillBeSent' && /^(https?|wss?):/.test(p.request.url) && new URL(p.request.url).host !== own.host) problems.push(`calls the internet: ${p.request.url.slice(0, 120)}`);
        // The page may load what it likes, but not take the tab somewhere else.
        if (d.method === 'Fetch.requestPaused') {
          const to = new URL(p.request.url), ok = local(to) || (p.frameId !== tab.id && to.protocol !== 'file:');
          if (!ok) problems.push(`tries to open ${p.request.url.slice(0, 120)} (stopped)`);
          send(ok ? 'Fetch.continueRequest' : 'Fetch.failRequest', { requestId: p.requestId, ...(ok ? {} : { errorReason: 'BlockedByClient' }) }).catch(() => {});
        }
        if (d.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
      };
      const run = async expression => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
      const file = path.join(out, `${String(n + 1).padStart(2, '0')}-${size}.jpg`);
      try {
        for (const domain of ['Page', 'Runtime', 'Network']) await send(`${domain}.enable`);
        await send('Fetch.enable', { patterns: [{ urlPattern: '*', resourceType: 'Document' }] });
        await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
        await send('Page.navigate', { url });
        for (let i = 0; i < 50 && (await run('location.href+document.readyState').catch(() => '')) !== `${await run('location.href')}complete`; i++) await sleep(100);
        await sleep(600);
        const at = await run('location.href');
        if (!/^chrome-error:/.test(at) && !local(new URL(at))) throw new Error('it left for a page that may not be opened');
        const page = await run(`(${inspect})()`) || { found: ['the page could not be read'], notes: [] };
        problems.push(...page.found);
        notes = page.notes;
        links = await run('[...document.querySelectorAll("a[href]")].filter(a=>!a.download&&a.target!=="_blank"&&!(a.hash.length>1&&document.getElementById(a.hash.slice(1)))).map(a=>a.href)') || [];
        const { cssContentSize: full } = await send('Page.getLayoutMetrics');
        const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 75, captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: Math.min(1800, Math.max(height, full.height)), scale: 1 } });
        fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
      } catch (e) { problems.push(`could not be checked: ${e.message}`); }
      ws.close();
      await fetch(`http://127.0.0.1:${port}/json/close/${tab.id}`).catch(() => {});
      return { url, size, file, links, notes, problems: [...new Set(problems)] };
    };
    const pages = [start, ...extra.map(e => new URL(e, start).href)];
    const folder = u => u.split(/[?#]/)[0].replace(/[^/]*$/, '');
    // One page of each kind is enough: #/jobs/12 and #/jobs/57 look the same.
    const kind = u => u.replace(/([/=])[^/=?&#]*\d[^/=?&#]*/g, '$1*').replace(/\?.*$/, '');
    let bad = 0;
    for (let i = 0; i < Math.min(pages.length, MAX_PAGES);) {
      const batch = pages.slice(i, Math.min(i + (i ? 3 : 1), MAX_PAGES));
      const seen = await Promise.all(batch.flatMap((url, k) => SIZES.map(size => visit(url, size, i + k))));
      i += batch.length;
      for (const v of seen) {
        for (const href of v.links) if (folder(href) === folder(start) && local(new URL(href)) && !pages.some(p => kind(p) === kind(href))) pages.push(href);
        bad += v.problems.length;
        console.log(`${v.problems.length ? 'LOOK' : 'ok  '} ${v.size.padEnd(7)} ${v.url.slice(start.split('#')[0].length) || '(first page)'} -> ${path.resolve(v.file)}`);
        v.problems.slice(0, 8).forEach(p => console.log(`       ${p}`));
        v.notes.slice(0, 3).forEach(p => console.log(`       note: ${p}`));
        if (v.problems.length > 8) console.log(`       and ${v.problems.length - 8} more`);
      }
    }
    if (pages.length > MAX_PAGES) console.log(`Not opened, over the limit of ${MAX_PAGES} pages: ${pages.slice(MAX_PAGES).join(' ')}`);
    console.log(`${Math.min(pages.length, MAX_PAGES)} pages at 2 sizes, ${bad} possible problems. Open the pictures too: this cannot see a wrong color, a wrong number or a confusing page.`);
    clearTimeout(limit);
    await done(bad ? 1 : 0);
  } catch (e) { console.log(`Could not finish: ${e.message}`); await done(2); }
})();
