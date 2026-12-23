// Reading and writing a team board folder. Used by board.js, server.js and watch.js.
const fs = require('fs');
const path = require('path');
const { createHash, randomBytes } = require('crypto');

const nap = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
// Windows refuses for a moment while another process has the file open.
function insist(act, tries = 200) {
  for (let i = 0; ; i++) {
    try { return act(); } catch (e) {
      if (i > tries || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
      nap(5);
    }
  }
}

const postsDir = dir => path.join(dir, 'posts');
const postFile = (dir, n) => path.join(postsDir(dir), String(n).padStart(4, '0') + '.json');
const isLink = f => { try { return fs.lstatSync(f).isSymbolicLink(); } catch { return false; } };
const parse = text => { try { return JSON.parse(text); } catch { return null; } };
const readJson = f => { try { return isLink(f) ? null : parse(insist(() => fs.readFileSync(f, 'utf8'), 20)); } catch { return null; } };
// A path on another computer. Opening one would reach that computer, so it is refused before anything touches it.
const isRemote = p => /^[\\/]{2}/.test(String(p));
const inside = (dir, f) => { const r = path.relative(dir, f); return r === '' || (!/^\.\.([\\/]|$)/.test(r) && !path.isAbsolute(r)); };

// Ends the program unless dir is .agentflood/<id>, with no links in it that lead somewhere else.
// So a rule that allows these commands reaches boards and nothing more.
function checkBoard(dir) {
  const stop = why => { console.error(`Not a board folder: ${dir} (${why})`); process.exit(1); };
  if (isRemote(dir)) stop('it is on another computer');
  const full = path.resolve(dir), parent = path.dirname(full), project = path.dirname(parent);
  if (path.basename(parent) !== '.agentflood' || !/^[\w-]+$/.test(path.basename(full))) stop('it must be .agentflood/<id>, with only letters, digits, _ and - in the id');
  // The project the command runs in, or one above or below it: agents may work in a separate copy inside the project.
  let real = project;
  try { real = fs.realpathSync(project); } catch {}
  if (!inside(real, process.cwd()) && !inside(process.cwd(), real)) stop('it belongs to another project; run this from the project folder');
  const link = [parent, full, ...['posts', 'members', 'tasks', 'saves', 'turn.json', 'shift.json', 'beat', 'meta.json', 'plan.json', '.gitignore'].map(f => path.join(full, f))].find(isLink);
  if (link) stop(`${path.basename(link)} is a link`);
}

// Never writes through something already there, such as a link to another file.
function writeNew(f, text) {
  fs.rmSync(f, { force: true });
  fs.writeFileSync(f, text, { flag: 'wx' });
}
// Names ignore capitals, as file names do on Windows and Mac.
const cleanName = s => (typeof s === 'string' ? s : '').replace(/^@/, '').replace(/[^\w-]/g, '').toLowerCase();

// A board can come with a project somebody else made, so nothing in its files is taken as it stands.
// Control characters go too, so that text cannot drive the terminal it is printed in.
const str = v => (v === undefined || v === null ? undefined : (typeof v === 'object' ? JSON.stringify(v) : String(v)).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, ' '));
const when = v => (typeof v !== 'string' || Number.isNaN(Date.parse(v)) ? undefined : new Date(v).toISOString());
const num = v => (Number.isFinite(v) ? v : undefined);
const texts = v => (Array.isArray(v) ? v : []).map(str).filter(Boolean);
const safePost = (p, n) => ({ n, from: cleanName(p.from) || 'unknown', time: when(p.time) || new Date(0).toISOString(), text: str(p.text) || '', channel: cleanName(p.channel) || undefined });
// The key stays out, so no view ever carries it.
const safeMember = m => m && cleanName(m.name) ? {
  name: cleanName(m.name), state: ['active', 'killed'].includes(m.state) ? m.state : 'waiting', doing: str(m.doing), model: str(m.model), channel: cleanName(m.channel) || undefined,
  owns: texts(m.owns), root: str(m.root), read: num(m.read), arrived: m.arrived === true, waiter: num(m.waiter), waitUntil: num(m.waitUntil), busyUntil: num(m.busyUntil), busy: str(m.busy),
  stalled: num(m.stalled), reported: num(m.reported), acted: num(m.acted), heard: num(m.heard), checks: Array.isArray(m.checks) ? texts(m.checks).map(cleanName) : undefined,
} : null;
// built: its owner says it is finished. done: a verifier checked it. parked: set aside, with the reason; needsUser if only the user can move it on.
const safeTask = t => t && cleanName(t.id) ? {
  id: cleanName(t.id), owner: cleanName(t.owner), group: str(t.group) || 'Other', title: str(t.title) || '', check: str(t.check), built: when(t.built), done: when(t.done),
  hit: t.hit === true, parked: str(t.parked) || undefined, needsUser: t.needsUser === true, dropped: str(t.dropped) || undefined, fails: num(t.fails) || 0,
} : null;

function numbers(dir) {
  try {
    return fs.readdirSync(postsDir(dir)).filter(f => /^\d{1,6}\.json$/.test(f))
      .map(f => parseInt(f, 10)).sort((a, b) => a - b);
  } catch { return []; }
}

function posts(dir, since = 0) {
  const out = [];
  for (const n of numbers(dir)) {
    if (n <= since) continue;
    const p = readJson(postFile(dir, n));
    if (!p || typeof p !== 'object') {
      // A new file may still be being written: read it next time. An old one is damaged, and must not hide what follows.
      let age = Infinity;
      try { age = Date.now() - fs.statSync(postFile(dir, n)).mtimeMs; } catch {}
      if (Math.abs(age) < 3000) break;
      continue;
    }
    out.push(safePost(p, n));
  }
  return out;
}

function post(dir, from, text, channel) {
  let n = (numbers(dir).pop() || 0) + 1;
  for (;;) {
    if (n > 999999) throw new Error('This board is full. Open a new one.');
    try {
      // 'wx' fails if the number is taken, so two agents never overwrite each other.
      fs.writeFileSync(postFile(dir, n), JSON.stringify({ n, from: cleanName(from), time: new Date().toISOString(), text, channel: cleanName(channel) || undefined }), { flag: 'wx' });
      return n;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      n++;
    }
  }
}

// Changes some fields of a JSON file. Agents do this at the same moment, so one at a time,
// and readers see the old file or the new one, never half of one.
function change(f, fields) {
  const lock = f + '.lock', next = f + '.tmp', end = Date.now() + 20000;
  for (;;) {
    try { fs.writeFileSync(lock, '', { flag: 'wx' }); break; } catch (e) {
      if (!['EEXIST', 'EPERM', 'EACCES', 'EBUSY'].includes(e.code) || Date.now() > end) throw e;
      // Left behind by a process that was stopped.
      try { if (Date.now() - fs.statSync(lock).mtimeMs > 5000) fs.unlinkSync(lock); } catch {}
      nap(2 + Math.random() * 8);
    }
  }
  try {
    // A file that is there but locked is waited for. Taking it for empty would wipe what it holds.
    let old = null;
    try { old = isLink(f) ? null : parse(insist(() => fs.readFileSync(f, 'utf8'), 1500)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    const made = typeof fields === 'function' ? fields(old || {}) : fields;
    if (made) insist(() => writeNew(next, JSON.stringify({ ...old, ...made })));
    else return false;
    insist(() => fs.renameSync(next, f), 1500);
    return true;
  } finally {
    insist(() => fs.rmSync(lock, { force: true }));
  }
}

// state: active | waiting | killed
function setMember(dir, name, fields) {
  const folder = path.join(dir, 'members');
  fs.mkdirSync(folder, { recursive: true });
  const f = path.join(folder, cleanName(name) + '.json');
  change(f, { ...fields, name: cleanName(name) });
}

// Each agent has a key that only it and the coordinator were given. The board keeps a fingerprint of it, never the key.
const print = key => createHash('sha256').update(String(key)).digest('hex');
function newKey(dir, name) {
  const key = randomBytes(6).toString('hex');
  setMember(dir, name, { key: print(key) });
  return `${cleanName(name)}:${key}`;
}
const hasKey = (dir, name, key) => { const m = readJson(path.join(dir, 'members', cleanName(name) + '.json')); return !!m && !!key && m.key === print(key); };

const member = (dir, name) => safeMember(readJson(path.join(dir, 'members', cleanName(name) + '.json')));
// For whoever decides by it whether somebody is on the team at all: a file that is only locked is waited for, not taken for missing.
function memberForSure(dir, name) {
  const f = path.join(dir, 'members', cleanName(name) + '.json');
  try { return isLink(f) ? null : safeMember(parse(insist(() => fs.readFileSync(f, 'utf8'), 1500))); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

// Tasks are what the Tanks graph counts: one file each, grouped by "group".
function setTask(dir, id, fields) {
  const folder = path.join(dir, 'tasks');
  fs.mkdirSync(folder, { recursive: true });
  const f = path.join(folder, cleanName(id) + '.json');
  change(f, { ...fields, id: cleanName(id) });
}

function tasks(dir, dropped = false) {
  const folder = path.join(dir, 'tasks');
  let files = [];
  try { files = fs.readdirSync(folder); } catch {}
  return files.filter(f => f.endsWith('.json')).map(f => safeTask(readJson(path.join(folder, f)))).filter(t => t && !!t.dropped === dropped)
    .sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
}

const taskExists = (dir, id) => fs.existsSync(path.join(dir, 'tasks', cleanName(id) + '.json'));

function members(dir) {
  const folder = path.join(dir, 'members');
  let files = [];
  try { files = fs.readdirSync(folder); } catch {}
  return files.filter(f => f.endsWith('.json')).map(f => safeMember(readJson(path.join(folder, f)))).filter(Boolean)
    .sort((a, b) => (b.name === 'coordinator') - (a.name === 'coordinator') || a.name.localeCompare(b.name));
}

const title = dir => str((readJson(path.join(dir, 'meta.json')) || {}).title) || path.basename(dir);

// A member sees the main board, its own channel, and anything that calls it.
function visible(p, m, names) {
  if (!p.channel || !m || m.name === 'coordinator' || p.channel === m.channel) return true;
  return mentions(p.text, m.name, names) || callsChannel(p.text, m.channel);
}
const callsChannel = (text, channel) => !!channel && new RegExp(`@#${channel}(?![\\w-])`, 'i').test(text);

// True if the text mentions @name, @all, or the name's group (@fix for fix-2).
// Where somebody is called exactly "fix", @fix means that one and not the group.
function mentions(text, name, names = []) {
  const who = cleanName(name), group = who.replace(/-\d+$/, '');
  const calls = (text.match(/@[\w-]+/g) || []).map(cleanName);
  return calls.includes('all') || calls.includes(who) || (group !== who && calls.includes(group) && !names.includes(group));
}

const isVerifier = name => /^verifier(\d+|-[\w-]+)?$/.test(cleanName(name));
// Comes in fresh when everything is checked, and tries to break it.
const isAttacker = name => /^attacker(\d+|-[\w-]+)?$/.test(cleanName(name));
// What a post announces. A post that says both PASS and FAIL is a FAIL, but "0 FAILED" is none.
const fails = text => /\bFAIL(ED|S|URES?)?\b/.test(text.replace(/\b(0|no|zero|without( any)?)\s+FAIL(ED|S|URES?)?\b|\bFAIL(ED|S|URES?)?\s*[:=]?\s*0\b/gi, ''));
const verdict = text => (fails(text) ? 'FAIL' : /\bNOT CHECKED\b/.test(text) ? 'NOT CHECKED' : /\bPASS(ED)?\b/.test(text) ? 'PASS' : '');
const isBlocked = text => /^\s*(@#?[\w-]+[,:]?\s+)*[*_[]*BLOCKED\b/.test(text);
// Only the coordinator closes a board, and work added later opens it again.
function isClosed(all) {
  const last = all.filter(p => p.from === 'coordinator' && /^@all (CLOSE|REOPEN)\b/.test(p.text)).pop();
  return !!last && /^@all CLOSE/.test(last.text);
}

// What somebody owns, as a path from the project folder. Null if it is not one.
function ownPath(p) {
  const s = str(p) || '';
  if (!s.trim() || isRemote(s) || /^([a-z]:|[\\/~])/i.test(s) || /[*?<>|"\n]/.test(s)) return null;
  const parts = s.trim().replace(/\\/g, '/').split('/').filter(x => x && x !== '.');
  return !parts.length || parts.includes('..') ? null : parts.join('/');
}
const clash = (a, b) => { const [x, y] = [a.toLowerCase(), b.toLowerCase()]; return x === y || x.startsWith(y + '/') || y.startsWith(x + '/'); };

const projectOf = dir => path.dirname(path.dirname(path.resolve(dir)));
// Every file under what a member owns, within limits, without following links.
function ownedFiles(root, owns, most = 2000) {
  const out = [];
  const walk = f => {
    if (out.length >= most) return;
    let st;
    try { st = fs.lstatSync(f); } catch { return; }
    if (st.isDirectory()) {
      if (/^(node_modules|\.git|\.agentflood)$/.test(path.basename(f))) return;
      let names = [];
      try { names = fs.readdirSync(f); } catch {}
      names.forEach(n => walk(path.join(f, n)));
    } else if (st.isFile()) out.push({ file: f, size: st.size, changed: st.mtimeMs });
  };
  for (const o of owns.map(ownPath).filter(Boolean)) walk(path.join(root, o));
  return out;
}

// Copies a member's files into the board, so there is a way back even without git. Files that look like secrets stay out.
function save(dir, label, owns, root = projectOf(dir)) {
  const to = path.join(dir, 'saves', cleanName(label));
  let room = 50e6, kept = 0;
  const skipped = [];
  fs.rmSync(to, { recursive: true, force: true });
  for (const { file, size } of ownedFiles(root, owns)) {
    const rel = path.relative(root, file);
    if (/^\.env|\.(pem|key|pfx|p12)$/i.test(path.basename(file)) || size > room) { skipped.push(rel); continue; }
    try {
      fs.mkdirSync(path.dirname(path.join(to, rel)), { recursive: true });
      fs.copyFileSync(file, path.join(to, rel));
      room -= size; kept++;
    } catch { skipped.push(rel); }
  }
  return { kept, skipped };
}

module.exports = {
  checkBoard, writeNew, readJson, isRemote, inside, visible, callsChannel, setTask, tasks, taskExists, member, memberForSure, fs, path, postsDir, posts, post, numbers, setMember, members, change, title,
  mentions, cleanName, str, newKey, hasKey, isVerifier, isAttacker, verdict, isBlocked, isClosed, ownPath, clash, projectOf, ownedFiles, save,
};
