// Reading and writing a team board folder. Used by board.js, server.js and watch.js.
const fs = require('fs');
const path = require('path');

const postsDir = dir => path.join(dir, 'posts');
const postFile = (dir, n) => path.join(postsDir(dir), String(n).padStart(4, '0') + '.json');
const isLink = f => { try { return fs.lstatSync(f).isSymbolicLink(); } catch { return false; } };
const readJson = f => { try { return isLink(f) ? null : JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

// Ends the program unless dir is .agentflood/<id>, with no links in it that lead somewhere else.
// So a rule that allows these commands reaches boards and nothing more.
function checkBoard(dir) {
  const full = path.resolve(dir), parent = path.dirname(full);
  const stop = why => { console.error(`Not a board folder: ${full} (${why})`); process.exit(1); };
  if (path.basename(parent) !== '.agentflood' || !/^[\w-]+$/.test(path.basename(full))) stop('it must be .agentflood/<id>, with only letters, digits, _ and - in the id');
  const link = [parent, full, ...['posts', 'members', 'tasks', 'meta.json', 'plan.json', '.gitignore'].map(f => path.join(full, f))].find(isLink);
  if (link) stop(`${path.basename(link)} is a link`);
}

// Never writes through something already there, such as a link to another file.
function writeNew(f, text) {
  fs.rmSync(f, { force: true });
  fs.writeFileSync(f, text, { flag: 'wx' });
}
const cleanName = s => String(s || '').replace(/^@/, '').replace(/[^\w-]/g, '');

// A board can come with a project somebody else made, so nothing in its files is taken as it stands.
// Control characters go too, so that text cannot drive the terminal it is printed in.
const str = v => (v === undefined || v === null ? undefined : String(v).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, ' '));
const when = v => (Number.isNaN(Date.parse(str(v))) ? undefined : new Date(str(v)).toISOString());
const safePost = (p, n) => ({ n, from: cleanName(p.from) || 'unknown', time: when(p.time) || new Date(0).toISOString(), text: str(p.text) || '', channel: cleanName(p.channel) || undefined });
const safeMember = m => m && cleanName(m.name) ? { ...m, name: cleanName(m.name), state: ['active', 'killed'].includes(m.state) ? m.state : 'waiting', doing: str(m.doing), model: str(m.model), channel: cleanName(m.channel) || undefined } : null;
const safeTask = t => t && cleanName(t.id) ? { id: cleanName(t.id), owner: cleanName(t.owner), group: str(t.group) || 'Other', title: str(t.title) || '', done: when(t.done) } : null;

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
    if (!p) break; // still being written; read it next time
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

const nap = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
// Windows refuses for a moment while another process has the file open.
function insist(act) {
  for (let i = 0; ; i++) {
    try { return act(); } catch (e) {
      if (i > 200 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
      nap(5);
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
    writeNew(next, JSON.stringify({ ...readJson(f), ...fields }));
    insist(() => fs.renameSync(next, f));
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

const member = (dir, name) => safeMember(readJson(path.join(dir, 'members', cleanName(name) + '.json')));

// Tasks are what the Tanks graph counts: one file each, grouped by "group".
function setTask(dir, id, fields) {
  const folder = path.join(dir, 'tasks');
  fs.mkdirSync(folder, { recursive: true });
  const f = path.join(folder, cleanName(id) + '.json');
  change(f, { ...fields, id: cleanName(id) });
}

function tasks(dir) {
  const folder = path.join(dir, 'tasks');
  let files = [];
  try { files = fs.readdirSync(folder); } catch {}
  return files.filter(f => f.endsWith('.json')).map(f => safeTask(readJson(path.join(folder, f)))).filter(Boolean)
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
function visible(p, m) {
  if (!p.channel || !m || m.name === 'coordinator' || p.channel === m.channel) return true;
  return mentions(p.text, m.name) || (m.channel && p.text.includes('@#' + m.channel));
}

// True if the text mentions @name, @all, or the name's group (@fix for fix-2).
function mentions(text, name) {
  const who = cleanName(name);
  const names = [who, who.replace(/-\d+$/, ''), 'all'];
  return new RegExp('@(' + names.join('|') + ')(?![\\w-])').test(text);
}

module.exports = { checkBoard, writeNew, visible, setTask, tasks, taskExists, member, fs, path, postsDir, posts, post, numbers, setMember, members, title, mentions, cleanName };
