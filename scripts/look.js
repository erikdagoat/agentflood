#!/usr/bin/env node
// Opens every page of a web app in headless Chrome, takes screenshots and reports what is visibly wrong.
//   look.js <index.html or http://localhost address> <folder for screenshots> [more pages, e.g. "#/jobs/new"]
//   --do steps.js   runs your own steps in the first page, as in the browser's console: click, type, wait with await, and
//                   return what you want to see. Several --do run one after another, each after a reload, with storage kept.
// Pages linked from the first one are found by themselves. Each run has its own browser and port,
// so several agents can run it at once. Exit code: 0 clean, 1 problems found, 2 could not run.
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const { pathToFileURL, fileURLToPath } = require('url');

const args = process.argv.slice(2), steps = [];
for (let i; (i = args.indexOf('--do')) >= 0;) steps.push(args.splice(i, 2)[1]);
const [target, out, ...extra] = args;
const quit = msg => { console.log(msg); process.exit(2); };
if (!target || !out) quit('usage: look.js <index.html or address> <folder for screenshots> [more pages] [--do steps.js]');
if (typeof WebSocket === 'undefined') quit('look.js needs Node 22 or newer. Check the pages another way and say so.');
// A path on another computer is refused before anything touches it.
const remote = p => /^[\\/]{2}/.test(p);
if ([target, out, ...steps].some(p => remote(String(p)))) quit('look.js opens and saves only on this computer.');
// Pictures go into the project, a board or the temp folder, and nowhere else.
const under = (dir, f) => { const r = path.relative(dir, f); return !/^\.\.([\\/]|$)/.test(r) && !path.isAbsolute(r); };
const real = f => { for (let p = path.resolve(f), rest = ''; ; rest = path.join(path.basename(p), rest), p = path.dirname(p)) { try { return path.join(fs.realpathSync(p), rest); } catch { if (path.dirname(p) === p) return path.resolve(f); } } };
if (![process.cwd(), os.tmpdir()].some(d => under(real(d), real(out))) && !/[\\/]\.agentflood[\\/][\w-]+[\\/]/.test(real(out) + path.sep)) quit('Save the pictures inside the project, its board or the temp folder.');
const notMine = steps.find(f => !/\.c?js$/i.test(f || '') || !fs.existsSync(f) || !under(real(process.cwd()), real(f)));
if (steps.length && notMine !== undefined) quit(`--do needs a .js file inside the project, not ${notMine}`);
const start = /^https?:/.test(target) ? target : pathToFileURL(path.resolve(target)).href;
// Only web pages on this computer: a rule that allows this command must not open the internet or show other files.
const isPage = u => { try { return /\.html?$/i.test(fs.realpathSync(fileURLToPath(u.origin === 'null' ? u.href.split(/[?#]/)[0] : u))); } catch { return false; } };
const local = u => u.href === 'about:blank' || (u.protocol === 'file:' && !u.host && !remote(u.pathname) && isPage(u)) || (/^https?:$/.test(u.protocol) && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname));
// What a page may load: its own files, and any server on this computer. Everything else is stopped, so a page cannot send anything out.
const loads = u => /^(data|blob|about):$/.test(u.protocol) || (u.protocol === 'file:' ? !u.host && !remote(u.pathname) : /^(https?|wss?):$/.test(u.protocol) && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname));
const away = [start, ...extra.map(e => new URL(e, start).href)].find(u => !local(new URL(u)));
if (away) quit(`look.js opens only .html files and localhost pages, not ${away}`);
const chrome = [process.env.CHROME_PATH,
  ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean)
    .flatMap(d => [path.join(d, 'Google/Chrome/Application/chrome.exe'), path.join(d, 'Microsoft/Edge/Application/msedge.exe')]),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge',
].find(p => p && /chrom|edge|brave/i.test(path.basename(p)) && fs.existsSync(p));
if (!chrome) quit('No Chrome or Edge found (set CHROME_PATH). Check the pages another way and say so.');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const SIZES = [[1280, 800, 'desktop'], [390, 844, 'phone']];
const MAX_PAGES = 15, PROFILE = 'agentflood-look-';
const folder = u => u.split(/[?#]/)[0].replace(/[^/]*$/, '');

const brief = u => (u === start ? '(first page)' : u.startsWith(folder(start)) ? u.slice(folder(start).length) || '(first page)' : u).slice(0, 120);

// Runs inside the page: what a person would see as broken.
function inspect() {
  const found = [], notes = [], sideways = new Map(), root = document.documentElement, W = root.clientWidth;
  const name = e => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''} "${(e.innerText || e.value || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`;
  const shown = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 1;
  // A carousel hides what is beside it on purpose.
  const slides = e => { for (; e && e !== document.body; e = e.parentElement) if (/carousel|slider|slideshow|swiper|slick|marquee|splide|glide/i.test(`${e.getAttribute('class')} ${e.getAttribute('aria-roledescription')}`) || !/^none/.test(getComputedStyle(e).scrollSnapType)) return true; return false; };
  // So does a text that ends in dots.
  const dots = e => { const s = getComputedStyle(e); return s.textOverflow === 'ellipsis' || (s.webkitLineClamp && s.webkitLineClamp !== 'none'); };
  if (root.scrollWidth > W + 1) found.push(`page is ${root.scrollWidth - W}px wider than the window`);
  for (const e of document.querySelectorAll('button,a,input,select,textarea,th,td,h1,h2,h3')) {
    if (!shown(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.bottom < 0 || r.right < 0) continue; // off-screen on purpose, such as skip links
    for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p), box = p.getBoundingClientRect(), over = Math.round(r.right - box.right);
      if (s.overflowX === 'visible' || over < 4) continue;
      if (box.width < 3 || box.height < 3 || slides(p)) break; // hidden from view but kept for screen readers
      if (s.overflowX === 'hidden' || s.overflowX === 'clip') found.push(`${name(e)} is cut off by ${over}px on the right`);
      else sideways.set(p, [...(sideways.get(p) || []), e]);
      break;
    }
    if (/^(BUTTON|TH|H1|H2|H3)$/.test(e.tagName) && e.scrollWidth > e.clientWidth + 3 && e.clientWidth && !dots(e)) found.push(`${name(e)}: its text does not fit`);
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
  const text = document.body.innerText, junk = text.match(/[^\n]*(\bNaN\b|\[object Object\]|Invalid Date)[^\n]*/g) || [];
  // "undefined" is also an ordinary word: broken where a value should be, only worth a look inside a sentence.
  for (const l of text.match(/[^\n]*\bundefined\b[^\n]*/g) || []) (l.trim().split(/\s+/).length < 5 || /[:=$#(/-]\s*undefined\b/.test(l) ? junk : notes).push(l);
  if (junk.length) found.push(`shows broken text: ${junk[0].trim().slice(0, 80)}`);
  const drawn = [...document.querySelectorAll('canvas,svg,video,img,iframe')].some(e => shown(e) && e.getBoundingClientRect().height > 40);
  if (text.trim().length < 5 && !drawn && !document.querySelector('input,button,select,textarea')) found.push('page is blank');
  return { found, notes: [...new Set(notes)] };
}

// Asked to close, the browser ends all its own processes. Killed, it leaves some behind.
async function closeBrowser(port) {
  const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(2000) })).json();
  const ws = new WebSocket(webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; setTimeout(no, 2000); });
  ws.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
}
const portOf = profile => fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0];
// Runs that were killed could not clean up. No run takes ten minutes, so what is older is one of those.
async function cleanUp() {
  for (const f of fs.readdirSync(os.tmpdir()).filter(f => f.startsWith(PROFILE))) {
    const old = path.join(os.tmpdir(), f);
    try {
      const st = fs.lstatSync(old);
      if (!st.isDirectory() || Date.now() - st.mtimeMs < 600000) continue;
      const left = +portOf(old);
      // Only a browser that was started with this very folder is closed.
      if (left > 0) await closeBrowser(left).then(() => sleep(1000)).catch(() => {});
    } catch {}
    try { if (Date.now() - fs.lstatSync(old).mtimeMs >= 600000) fs.rmSync(old, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch {}
  }
}

const STORED = 'JSON.stringify(Object.entries(localStorage).sort())';

(async () => {
  await cleanUp().catch(() => {});
  fs.mkdirSync(out, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), PROFILE));
  const child = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
    // Whatever is not on this computer goes to a door that is shut. This holds for what cannot be stopped one by one, such as web sockets.
    '--proxy-server=http://127.0.0.1:1', '--proxy-bypass-list=localhost;127.0.0.1;[::1]', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--dns-prefetch-disable', 'about:blank'], { stdio: 'ignore' });
  child.on('error', e => quit(`The browser did not start: ${e.message}`));
  let port, ending = false;
  const done = async code => {
    if (ending) return;
    ending = true;
    const gone = child.exitCode !== null ? Promise.resolve() : new Promise(r => child.once('exit', r));
    try { await closeBrowser(port); await Promise.race([gone, sleep(5000)]); } catch {}
    if (child.exitCode === null) { child.kill(); await Promise.race([gone, sleep(3000)]); }
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {}
    process.exit(code);
  };
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => done(2));
  const limit = setTimeout(() => { console.log('Stopped after 90 seconds; pages above were checked.'); done(2); }, 90000);
  try {
    // The very first start on a slow computer can take half a minute.
    for (let i = 0; i < 400 && !port && child.exitCode === null; i++) { await sleep(100); try { port = portOf(profile); } catch {} }
    if (!port) throw new Error(child.exitCode === null ? 'the browser did not get going within 40 seconds' : `the browser stopped at once (code ${child.exitCode})`);
    const own = new URL(start);
    // One page at one size, in a tab of its own.
    let kept;
    const visit = async (url, [width, height, size], n, act) => {
      const tab = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
      const ws = new WebSocket(tab.webSocketDebuggerUrl);
      await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('could not reach the browser')); });
      let id = 0, links = [], notes = [];
      const waiting = new Map(), problems = [], asked = new Map();
      const send = (method, params = {}, most = 10000) => new Promise((ok, no) => {
        const k = ++id, late = setTimeout(() => { waiting.delete(k); no(new Error(`no answer to ${method}`)); }, most);
        waiting.set(k, d => { clearTimeout(late); d.error ? no(new Error(d.error.message)) : ok(d.result); });
        ws.send(JSON.stringify({ id: k, method, params }));
      });
      ws.onmessage = m => {
        const d = JSON.parse(m.data), p = d.params;
        if (d.id) { waiting.get(d.id)?.(d); waiting.delete(d.id); return; }
        if (d.method === 'Runtime.exceptionThrown') problems.push(`script error: ${(p.exceptionDetails.exception?.description || p.exceptionDetails.text).split('\n').slice(0, 2).join(' ')}`);
        if (d.method === 'Runtime.consoleAPICalled' && p.type === 'error') problems.push(`console error: ${p.args.map(a => a.value ?? a.description).join(' ').slice(0, 160)}`);
        if (d.method === 'Network.requestWillBeSent') asked.set(p.requestId, p.request.url);
        if (d.method === 'Network.webSocketCreated' && !loads(new URL(p.url))) problems.push(`calls the internet: ${p.url.slice(0, 120)} (stopped)`);
        // A page, script, style or picture that is not there.
        if (d.method === 'Network.responseReceived' && p.response.status >= 400 && !/\/favicon\.ico$/.test(p.response.url)) problems.push(`error ${p.response.status} for ${brief(p.response.url)}`);
        if (d.method === 'Network.loadingFailed' && !p.canceled && !/ERR_ABORTED|BLOCKED_BY_CLIENT/.test(p.errorText)) { const u = asked.get(p.requestId) || ''; if (!/\/favicon\.ico$/.test(u)) problems.push(`could not load ${brief(u)} (${p.errorText})`); }
        // Nothing leaves this computer, and no frame shows a file that is not a page.
        if (d.method === 'Fetch.requestPaused') {
          const to = new URL(p.request.url), ok = p.resourceType === 'Document' ? local(to) || /^(data|blob):$/.test(to.protocol) : loads(to);
          if (!ok) problems.push(p.resourceType === 'Document' ? `tries to open ${p.request.url.slice(0, 120)} (stopped)` : `calls the internet: ${p.request.url.slice(0, 120)} (stopped)`);
          send(ok ? 'Fetch.continueRequest' : 'Fetch.failRequest', { requestId: p.requestId, ...(ok ? {} : { errorReason: 'BlockedByClient' }) }).catch(() => {});
        }
        if (d.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
      };
      const run = async expression => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
      const file = path.join(out, `${String(n + 1).padStart(2, '0')}-${size}.jpg`);
      try {
        for (const domain of ['Page', 'Runtime', 'Network']) await send(`${domain}.enable`);
        await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
        await send('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => {});
        await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
        const open = async to => {
          await send('Page.navigate', { url: to });
          for (let i = 0; i < 50 && (await run('location.href+document.readyState').catch(() => '')) !== `${await run('location.href')}complete`; i++) await sleep(100);
        };
        // What the steps before this left in storage takes a moment to reach a new tab. It is waited for with the page's own scripts off.
        if (act && kept) {
          await send('Emulation.setScriptExecutionDisabled', { value: true });
          await open(url.replace(/[?#].*|$/, '?agentflood'));
          for (let i = 0; i < 50 && (await run(STORED).catch(() => kept)) !== kept; i++) await sleep(100);
          await send('Emulation.setScriptExecutionDisabled', { value: false });
          problems.length = 0;
        }
        await open(url);
        await sleep(600);
        const at = await run('location.href');
        if (!/^chrome-error:/.test(at) && !local(new URL(at))) throw new Error('it left for a page that may not be opened');
        if (act) {
          const answer = await send('Runtime.evaluate', { expression: `(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));${fs.readFileSync(act, 'utf8')}\n})()`, returnByValue: true, awaitPromise: true }, 60000);
          if (answer.exceptionDetails) problems.push(`the steps stopped: ${(answer.exceptionDetails.exception?.description || answer.exceptionDetails.text).split('\n').slice(0, 2).join(' ')}`);
          else console.log(`${path.basename(act)} -> ${JSON.stringify(answer.result.value) ?? '(returned nothing)'}`);
          await sleep(300);
          kept = await run(STORED).catch(() => undefined);
        }
        const page = await run(`(${inspect})()`) || { found: ['the page could not be read'], notes: [] };
        problems.push(...page.found);
        notes = page.notes;
        links = await run('[...document.querySelectorAll("a")].filter(a=>!a.hasAttribute("download")).map(a=>{try{const u=new URL(a.getAttribute("href")??a.getAttribute("xlink:href"),document.baseURI);return u.hash.length>1&&document.getElementById(u.hash.slice(1))?"":u.href}catch{return a.hasAttribute("href")&&a.getAttribute("href")!==""?"bad:"+a.getAttribute("href"):""}}).filter(Boolean)') || [];
        for (const l of links.filter(l => l.startsWith('bad:'))) problems.push(`a link that leads nowhere: ${l.slice(4, 84)}`);
        const { cssContentSize: full } = await send('Page.getLayoutMetrics');
        const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 75, captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: Math.min(1800, Math.max(height, full.height)), scale: 1 } });
        fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
      } catch (e) { problems.push(`could not be checked: ${e.message}`); }
      ws.close();
      await fetch(`http://127.0.0.1:${port}/json/close/${tab.id}`).catch(() => {});
      return { url, size, file, links, notes, problems: [...new Set(problems)] };
    };
    const pages = [start, ...extra.map(e => new URL(e, start).href)];
    // One page of each kind is enough: #/jobs/12 and #/jobs/57 look the same. step1.html and step2.html do not.
    const kind = u => u.replace(/([/=])(\d+|[0-9a-f]{8}-[0-9a-f-]{27}|[0-9a-f]{16,})(?=[/?&#]|$)/gi, '$1*').replace(/\?[^#]*/, '');
    const site = u => (own.protocol === 'file:' ? u.startsWith(folder(start)) : new URL(u).origin === own.origin);
    const alike = new Set(), outside = new Set();
    let bad = 0;
    const show = v => {
      bad += v.problems.length;
      console.log(`${v.problems.length ? 'LOOK' : 'ok  '} ${v.size.padEnd(7)} ${brief(v.url)} -> ${path.resolve(v.file)}`);
      v.problems.slice(0, 8).forEach(p => console.log(`       ${p}`));
      v.notes.slice(0, 3).forEach(p => console.log(`       note: ${p}`));
      if (v.problems.length > 8) console.log(`       and ${v.problems.length - 8} more`);
    };
    for (let i = 0; i < Math.min(pages.length, MAX_PAGES);) {
      const batch = pages.slice(i, Math.min(i + (i ? 3 : 1), MAX_PAGES));
      const seen = await Promise.all(batch.flatMap((url, k) => SIZES.map(size => visit(url, size, i + k))));
      i += batch.length;
      for (const v of seen) {
        for (const href of new Set(v.links)) {
          if (href.startsWith('bad:')) continue;
          const u = new URL(href), at = u.protocol === 'file:' && site(href) && fileURLToPath(href.split(/[?#]/)[0]);
          if (at && !fs.existsSync(at)) { v.problems.push(`link to a page that is not there: ${brief(href)}`); continue; }
          if (pages.includes(href) || !/^(https?|file):/.test(href)) continue;
          if (!site(href) || !local(new URL(href))) outside.add(href);
          else if (pages.some(p => kind(p) === kind(href))) alike.add(href);
          else pages.push(href);
        }
        show(v);
      }
    }
    for (const [i, f] of steps.entries()) show(await visit(start, [1280, 800, `do-${i + 1}`], 90 + i, f));
    const list = (why, all) => all.length && console.log(`Not opened, ${why}: ${all.slice(0, 12).join(' ')}${all.length > 12 ? ` and ${all.length - 12} more` : ''}`);
    list(`over the limit of ${MAX_PAGES} pages`, pages.slice(MAX_PAGES));
    list('same kind of page as one above', [...alike].filter(u => !pages.includes(u)));
    list('outside this app, or no web page', [...outside]);
    console.log(`${Math.min(pages.length, MAX_PAGES)} pages at 2 sizes, ${bad} possible problems. Open the pictures too: this cannot see a wrong color, a wrong number or a confusing page.`);
    clearTimeout(limit);
    await done(bad ? 1 : 0);
  } catch (e) { console.log(`Could not finish: ${e.message}`); await done(2); }
})();
