#!/usr/bin/env node
// The terminal board: roster, posts, message.  watch.js [dir]  (newest run under .agentflood if no dir)
const readline = require('readline');
const L = require('./lib');
const { fs, path } = L;

let dir = process.argv[2];
if (!dir) {
  let runs = [];
  try {
    runs = fs.readdirSync('.agentflood').map(d => path.join('.agentflood', d))
      .filter(d => L.numbers(d).length).sort((a, b) => fs.statSync(a).mtimeMs - fs.statSync(b).mtimeMs);
  } catch {}
  dir = runs.pop();
}
if (dir) L.checkBoard(dir);
if (!dir || !process.stdin.isTTY) { console.error('Run in a terminal, in a project where a team has run.'); process.exit(1); }

let sel = 0, follow = true, show = true, zoom = false, filter = null, scroll = 0;
const c = (n, s) => `\x1b[${n}m${s}\x1b[0m`;
// Board text comes from agents: strip control characters so it cannot drive the terminal.
const safe = s => String(s).replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, ' ');
const cut = (s, w) => (s.length > w ? s.slice(0, w - 1) + '…' : s);
const ago = t => { const s = (Date.now() - new Date(t)) / 1000; return s < 60 ? 'just now' : `${Math.round(s / 60)}m ago`; };

function draw() {
  const w = process.stdout.columns || 100, h = process.stdout.rows || 30;
  const all = L.posts(dir), members = L.members(dir);
  const posts = filter ? all.filter(p => p.from === filter || L.mentions(p.text, filter, members.map(m => m.name))) : all;
  if (follow) sel = posts.length - 1;
  sel = Math.max(0, Math.min(sel, posts.length - 1));
  const line = c(90, '─'.repeat(w));
  const out = [`${c('1;34', 'AgentFlood board')} "${safe(L.title(dir))}" · ${all.length} posts · ${c(32, `[follow: ${follow ? 'on' : 'off'}]`)}`, line];
  if (!zoom) {
    out.push(`${c(1, 'Roster')} · ${members.length} members, ${members.filter(m => m.state === 'waiting').length} waiting`);
    for (const m of members) {
      const last = all.filter(p => p.from === m.name).pop();
      const state = m.state === 'active' ? c('1;32', '● working') : m.state === 'killed' ? c(31, '✕ killed ') : '○ waiting';
      out.push(`  • ${m.name.padEnd(14)} ${state}  ${last ? 'posted ' + ago(last.time) : ''}`);
    }
    out.push(line);
  }
  out.push(`${c('1;34', 'Posts')} · ${posts.length}${filter ? ' · from/to ' + filter : ' total'}`);
  const room = Math.max(3, zoom || !show ? h - out.length - 4 : Math.floor((h - out.length) / 2));
  const top = Math.max(0, Math.min(sel - room + 1, posts.length - room));
  posts.slice(top, top + room).forEach((p, i) => {
    const row = cut(`#${p.n}`.padEnd(5) + ` ${p.time.slice(11, 16)} ${p.from.padEnd(12)} ${safe(p.text).replace(/\n/g, ' ')}`, w - 2);
    out.push(top + i === sel ? c('1;34', '> ' + row) : '  ' + row);
  });
  const p = posts[sel];
  if (show && p) {
    const lines = safe(p.text).split('\n').flatMap(l => l.match(new RegExp(`.{1,${w - 4}}`, 'g')) || ['']);
    const fit = Math.max(1, h - out.length - 4);
    scroll = Math.max(0, Math.min(scroll, lines.length - fit));
    out.push(line, `${c(1, 'Message')} · #${p.n} ${p.from} · lines ${scroll + 1}-${Math.min(lines.length, scroll + fit)} of ${lines.length}`);
    out.push(...lines.slice(scroll, scroll + fit).map(l => '  ' + l));
  }
  out.push(line, c(90, cut('j/k move · g/G first/last · enter message · [ ] scroll · f follow · p filter · z zoom · q quit', w)));
  process.stdout.write('\x1b[H\x1b[2J' + out.slice(0, h).join('\n'));
}

const quit = () => { process.stdout.write('\x1b[?1049l\x1b[?25h'); process.exit(0); };
readline.emitKeypressEvents(process.stdin);
process.stdin.setRawMode(true);
process.stdin.on('keypress', (ch, key = {}) => {
  const k = ch || key.name;
  if (k === 'q' || key.name === 'escape' || (key.ctrl && key.name === 'c')) quit();
  if (k === 'j' || key.name === 'down') { sel++; follow = false; scroll = 0; }
  if (k === 'k' || key.name === 'up') { sel--; follow = false; scroll = 0; }
  if (ch === 'g') { sel = 0; follow = false; }
  if (ch === 'G') sel = 1e9;
  if (key.name === 'return') show = !show;
  if (ch === '[') scroll--;
  if (ch === ']') scroll++;
  if (ch === 'f') follow = !follow;
  if (ch === 'z') zoom = !zoom;
  if (ch === 'p') {
    const names = [null, ...L.members(dir).map(m => m.name)];
    filter = names[(names.indexOf(filter) + 1) % names.length];
  }
  draw();
});
process.stdout.write('\x1b[?1049h\x1b[?25l');
process.on('exit', () => process.stdout.write('\x1b[?1049l\x1b[?25h'));
setInterval(draw, 1500);
draw();
