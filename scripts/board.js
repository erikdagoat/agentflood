#!/usr/bin/env node
// Shared message board for a team. <me> is name:key, as setup gave it out.
//   board.js setup    <dir> <dir>/plan.json                    opens the board and prints each agent's name:key
//   board.js post     <dir> <me> "<message>" | -               - reads the message from stdin. Options, in any order:
//                       --done t1,t2   finished (from a worker: built; from a verifier: checked)
//                       --fail t1      failed its check, so it is open again (verifier)
//                       --report       this is all I found (attacker)
//                       --busy 10      quiet for about 10 minutes, not hung
//                       --wait         then sleep until somebody calls me       --channel name
//   board.js read     <dir> [--as <me>] [--all] [--since N] [--for name]        with --as: only what is new to me
//   board.js wait     <dir> <me> [--timeout seconds]
//   board.js turn     <dir> <me> [end] [--minutes N]           one heavy test run or build at a time
//   board.js status   <dir>                                    where every task stands
//   board.js monitor  <dir> [--batch minutes] [--manager]
// Coordinator only:
//   board.js task     <dir> <me> add <id> <owner or -> <group> "<title>" --check "<what proves it>"
//   board.js task     <dir> <me> give <id> <owner> | park <id> "<why>" [--user] | drop <id> "<why>"
//   board.js member   <dir> <me> <name> <active|waiting|killed> [model] [what it does] [--owns a,b] [--folder path] [--checks x,y] [--key]
//   board.js reopen   <dir> <me> "<what the user asks now>"     more work on a closed board, with a fresh team
//   board.js handoff  <dir> <me> "<text>" | -                  ends this coordinator's batch
//   board.js close    <dir> <me> --ran "<what I ran myself>: <result>" [--unfinished "<why>"] [--no-attack "<why>"]
//   board.js takeover <dir>                                    a new coordinator key, once the old one has gone quiet
//   board.js clean    <project>/.agentflood [--days N]         deletes closed boards
const L = require('./lib');
const { fs, path } = L;

const [cmd, dir, ...rest] = process.argv.slice(2);
const stop = why => { console.error(why); process.exit(1); };
// For one command, its own lines from the top of this file.
const usage = () => {
  const lines = fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 26), own = [];
  let mine = false;
  for (const l of lines) {
    if (/^\/\/   board\.js /.test(l)) mine = l.split(/\s+/)[2] === cmd;
    else if (!/^\/\/ {10}/.test(l)) mine = false;
    if (mine) own.push(l.slice(3));
  }
  stop(own.length ? `usage:\n${own.join('\n')}` : LIST);
};
const LIST = 'usage: board.js setup|post|read|wait|turn|status|monitor|task|member|handoff|reopen|close|takeover|clean <dir> ...   (one of these alone shows its options)';
if (!cmd || !dir) usage();
const MINUTE = 60000, now = () => new Date().toISOString();

// Options may stand anywhere. One that is not known stops the command, so nothing is dropped without a word.
function options(args, flags, valued) {
  const f = {}, words = [];
  for (let i = 0; i < args.length; i++) {
    const name = /^--([a-z-]+)$/.exec(args[i])?.[1];
    if (!name) words.push(args[i]);
    else if (flags.includes(name)) f[name] = true;
    else if (!valued.includes(name)) stop(`Nothing was done: unknown option ${args[i]}.`);
    else if (args[i + 1] === undefined || /^--[a-z]/.test(args[i + 1])) stop(`Nothing was done: ${args[i]} needs a value.`);
    else f[name] = args[++i];
  }
  return { f, words };
}
const items = s => (s || '').split(',').map(x => x.trim()).filter(Boolean);
const seconds = (v, or) => (Number(v) > 0 ? Number(v) : or) * 1000;

if (cmd === 'clean') {
  if (L.isRemote(dir) || path.basename(path.resolve(dir)) !== '.agentflood') stop('Give the .agentflood folder of the project.');
  const { f } = options(rest, [], ['days']);
  L.checkBoard(path.join(dir, 'x'));
  console.log(clean(path.resolve(dir), Number(f.days) || 0).map(d => 'Deleted ' + d).join('\n') || 'Nothing to delete. Boards still open are kept.');
  process.exit(0);
}
L.checkBoard(dir);

// Lines after the first are set in, so no post can look like two.
const print = p => console.log(`#${p.n} ${p.time.slice(11, 19)} ${p.from}: ${p.text.replace(/\r?\n/g, '\n    ')}`);
const names = () => L.members(dir).map(m => m.name);
const alive = m => { try { return !!m.waiter && Date.now() < (m.waitUntil || 0) && process.kill(m.waiter, 0); } catch { return false; } };
const RESERVED = ['coordinator', 'monitor', 'all', 'start', 'unknown'];

// Only who holds the key may act under a name. Boards from before 0.8 have no keys.
function signIn(arg) {
  const [name, key] = String(arg || '').split(':'), me = L.cleanName(name);
  if (!me || /^-/.test(name)) usage();
  if (me === 'monitor') stop('Nobody may post as the monitor.');
  const keyed = L.readJson(path.join(dir, 'members', 'coordinator.json'))?.key;
  if (keyed && !L.member(dir, me)) stop(`There is no ${me} on this team. Nothing was done.`);
  if (keyed && !L.hasKey(dir, me, key)) stop(`That is not the key of ${me}. Nothing was done. Sign with the name:key from your prompt.`);
  if (L.member(dir, me)?.state === 'killed') {
    console.log('You were removed from the team, and somebody else may have your files. Nothing was done. Finish now.');
    process.exit(['wait', 'read', 'member'].includes(cmd) ? 0 : 1);
  }
  L.setMember(dir, me, { acted: Date.now() });
  return { me, key };
}
function asCoordinator(arg) {
  const { me, key } = signIn(arg);
  if (me !== 'coordinator') stop('Only the coordinator can do that. Nothing was done.');
  return key;
}
function message(words, key) {
  if (words.includes('-') && words.length > 1) stop(`Nothing was posted. With - the message comes from stdin, but there is more on the line: ${words.filter(w => w !== '-').join(' ')}`);
  const text = (words[0] === '-' ? fs.readFileSync(0, 'utf8') : words.join(' ')).trim();
  if (!text) stop('Nothing was posted: the message is empty.');
  if (key && text.includes(key)) stop('Nothing was posted: the message has your key in it. Leave it out.');
  return text;
}

// A working folder, given as a full path or from the project. Null if it is outside the project.
// The project folder itself is no separate copy, so it counts as none.
const folderOf = p => {
  if (typeof p !== 'string' || !p.trim() || L.isRemote(p)) return null;
  const full = path.resolve(L.projectOf(dir), p);
  return !L.inside(L.projectOf(dir), full) ? null : path.relative(L.projectOf(dir), full) ? full : undefined;
};
const nameFault = name => (!/^[a-z0-9]/.test(name) ? 'must start with a letter or digit' : '');

const turnFile = path.join(dir, 'turn.json');
const endTurn = me => { if (fs.existsSync(turnFile)) L.change(turnFile, t => (t.who === me ? { who: '', until: 0 } : null)); };

// How long this team has been at work. An agent's memory fills up, and every step then costs more and is worth less, so a team
// takes no new work after two hours. Boards from before 0.8.1 have no shift file and no such limit.
const shiftFile = path.join(dir, 'shift.json'), SHIFT = 120 * MINUTE;
const shift = () => { const s = L.readJson(shiftFile); return s && { since: Number(s.since) || 0, told: Number(s.told) || 0, round: Number(s.round) || 0, attacked: Number(s.attacked) || 0 }; };
const shiftAge = () => { const s = shift(); return s?.since ? Date.now() - s.since : 0; };
const hours = ms => `${Math.floor(ms / (60 * MINUTE))} h ${Math.floor(ms / MINUTE) % 60} min`;
const GUIDE = path.join(__dirname, '..', 'skills', 'flood', 'long.md').replace(/\\/g, '/');
const overtime = () => `This team has been at work for ${hours(shiftAge())}, and its agents' memories are full. It takes no new work. If only checks and small fixes are left, finish them and close. ` +
  `Otherwise let what is nearly done finish and run: handoff "<board>" coordinator:<key> -   Then a fresh team goes on (${GUIDE}, "Each batch"). Work for later can be added now with - as its owner.`;
const freshTeam = () => { for (const m of L.members(dir)) if (!RESERVED.includes(m.name)) L.setMember(dir, m.name, { state: 'killed' }); if (fs.existsSync(turnFile)) L.change(turnFile, () => ({ who: '', until: 0 })); };

// A big or risky job is not closed before somebody new has tried to break it. Says why it is due, or nothing.
function attackDue() {
  const s = shift();
  if (!s) return '';
  const base = Math.max(s.round, s.attacked), done = L.tasks(dir).filter(t => t.done && !t.hit && Date.parse(t.done) > base && !L.isVerifier(t.owner));
  if (done.length >= 8) return `${done.length} tasks were finished`;
  if (s.attacked) return '';
  if (L.posts(dir).some(p => p.from === 'coordinator' && /^HANDOFF /.test(p.text) && Date.parse(p.time) > s.round)) return 'the job took more than one team';
  return L.readJson(path.join(dir, 'meta.json'))?.risky ? 'the plan calls it risky' : '';
}

function clean(root, days) {
  const gone = [];
  for (const id of fs.existsSync(root) ? fs.readdirSync(root) : []) {
    const d = path.join(root, id);
    if (!/^[\w-]+$/.test(id) || !fs.lstatSync(d).isDirectory() || fs.lstatSync(path.join(d, 'posts'), { throwIfNoEntry: false })?.isDirectory() !== true) continue;
    const all = L.posts(d);
    if (!L.isClosed(all) || Date.now() - Date.parse(all[all.length - 1].time) < days * 24 * 60 * MINUTE) continue;
    fs.rmSync(d, { recursive: true, force: true });
    gone.push(id);
  }
  return gone;
}

// Everything wrong with a plan, found before anything is made.
function faults(plan) {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) return ['it must be an object'];
  const bad = [], members = Array.isArray(plan.members) ? plan.members : [], tasks = Array.isArray(plan.tasks) ? plan.tasks : [];
  if (typeof plan.title !== 'string' || !plan.title.trim()) bad.push('"title" is missing');
  if (!members.length) bad.push('"members" is missing or empty');
  if (!tasks.length) bad.push('"tasks" is missing or empty');
  const seen = new Set(), owned = [];
  for (const m of members) {
    const name = L.cleanName(m?.name);
    if (!name || name !== String(m.name).toLowerCase()) { bad.push(`member name ${JSON.stringify(m?.name)}: use only letters a-z, digits, - and _`); continue; }
    if (nameFault(name)) bad.push(`member name ${name} ${nameFault(name)}`);
    if (L.isAttacker(name)) bad.push(`${name} comes when everything is checked. Leave it out of the plan and add it then`);
    if (RESERVED.includes(name)) bad.push(`the name ${name} is taken by the board`);
    if (seen.has(name)) bad.push(`two members are called ${name} (capitals do not count)`);
    seen.add(name);
    if (typeof m.brief !== 'string' || !m.brief.trim()) bad.push(`${name} has no "brief"`);
    if (m.owns !== undefined && !Array.isArray(m.owns)) bad.push(`"owns" of ${name} must be a list`);
    else bad.push(...claim(name, m.owns || [], owned));
    if (m.checks !== undefined && !Array.isArray(m.checks)) bad.push(`"checks" of ${name} must be a list of names`);
    if (m.folder !== undefined && folderOf(m.folder) === null) bad.push(`"folder" of ${name} must be a path inside the project`);
  }
  const checkers = [...seen].filter(L.isVerifier), workers = [...seen].filter(n => !L.isVerifier(n));
  if (members.length && !checkers.length) bad.push('nobody checks the work: add a member called verifier');
  const covered = new Set();
  for (const m of members.filter(m => L.isVerifier(m?.name))) for (const c of Array.isArray(m.checks) ? m.checks : workers) seen.has(L.cleanName(c)) ? covered.add(L.cleanName(c)) : bad.push(`${m.name} checks ${c}, who is not on the team`);
  if (checkers.length) for (const w of workers) if (!covered.has(w)) bad.push(`no verifier has ${w} in its "checks"`);
  if (members.length > 4 && !String(plan.bigger || '').trim()) bad.push(`${members.length} agents at once: 3 workers and 1 verifier are enough for most jobs, and each one costs. Give the rest to the same people as later tasks, or say in "bigger" why this job needs more`);
  const ids = new Set();
  tasks.forEach((t, i) => {
    const id = L.cleanName(t?.id), who = L.cleanName(t?.owner);
    if (!id || id !== String(t.id).toLowerCase()) return bad.push(`task ${i + 1} needs an "id" of letters and digits`);
    if (ids.has(id)) bad.push(`two tasks have the id ${id}`);
    ids.add(id);
    // Work for later may have no owner yet.
    if ((t.owner === undefined || t.owner === '') && String(t.check || '').trim()) return;
    if (!seen.has(who)) bad.push(`task ${id} has no owner on the team`);
    else if (!L.isVerifier(who) && !String(t.check || '').trim()) bad.push(`task ${id} has no "check": the test or fact that proves it is done`);
  });
  return bad;
}
// Adds what name owns to the list, and answers with what clashes.
function claim(name, owns, owned) {
  const bad = [];
  for (const o of owns) {
    const p = L.ownPath(o);
    if (!p) { bad.push(`${name} owns ${JSON.stringify(o)}, which is not a plain path inside the project`); continue; }
    const other = owned.find(x => x.name !== name && L.clash(x.p, p));
    if (other) bad.push(`${name} and ${other.name} both own ${p}. Give each file one owner`);
    owned.push({ name, p });
  }
  return bad;
}

function setup() {
  if (L.numbers(dir).length) stop('A board already exists at ' + dir);
  // Only the board's own plan, and no word of what is in it if it cannot be read: this command must not show other files.
  const typed = rest[0] === '-' || !rest[0];
  if (!typed && path.relative(path.resolve(dir), path.resolve(rest[0])) !== 'plan.json') stop('The plan must be plan.json in the board folder.');
  let there = [], plan;
  try { there = fs.readdirSync(dir).filter(f => f !== 'plan.json'); } catch {}
  if (there.length) stop(`${dir} is not empty (${there[0]}). Give the board a new id.`);
  try { plan = JSON.parse(fs.readFileSync(typed ? 0 : rest[0], 'utf8')); } catch { stop('The plan is missing or is not valid JSON.'); }
  const bad = faults(plan);
  if (bad.length) stop('The board was not opened. Fix the plan and run setup again:\n- ' + bad.join('\n- '));

  const old = clean(path.dirname(path.resolve(dir)), 30);
  fs.mkdirSync(L.postsDir(dir), { recursive: true });
  // What the overview shows on its goal card and under each thread.
  L.writeNew(path.join(dir, 'meta.json'), JSON.stringify({ title: plan.title, goal: plan.goal, task: plan.task, groups: plan.groups, risky: plan.risky ? true : undefined }));
  L.writeNew(shiftFile, JSON.stringify({ since: Date.now(), round: 0, attacked: 0 }));
  // The app leaves a sign of life here for each agent, so quiet work is not taken for a hang.
  fs.mkdirSync(path.join(dir, 'beat'), { recursive: true });
  // Keeps boards out of the project's git history.
  L.writeNew(path.join(dir, '.gitignore'), '*\n');
  L.setMember(dir, 'coordinator', { state: 'active' });
  const keys = [L.newKey(dir, 'coordinator')];
  L.post(dir, 'coordinator', '@all TASK: ' + (plan.task || plan.title));
  for (const t of plan.tasks) L.setTask(dir, t.id, { group: t.group || 'Other', title: t.title, owner: L.cleanName(t.owner), check: t.check });
  for (const m of plan.members) {
    // A verifier starts when there is something to check, so until then it counts as standing by.
    L.setMember(dir, m.name, {
      state: L.isVerifier(m.name) ? 'waiting' : 'active', doing: m.doing, model: m.model, channel: m.channel, owns: (m.owns || []).map(L.ownPath),
      checks: m.checks?.map(L.cleanName), root: m.folder ? folderOf(m.folder) || undefined : undefined,
    });
    keys.push(L.newKey(dir, m.name));
    L.post(dir, 'coordinator', '@' + L.cleanName(m.name) + ' ' + m.brief);
  }
  // Each brief arrives in the agent's prompt, so they start past the briefs.
  const head = L.numbers(dir).pop();
  for (const m of L.members(dir)) L.setMember(dir, m.name, { read: head });
  const saved = L.save(dir, 'start', plan.members.flatMap(m => m.owns || []));
  console.log(`Board ready: ${dir}\nSign in with these. Give each agent only its own, in its prompt, and never post one:\n  ${keys.join('\n  ')}`);
  if (saved.kept) console.log(`The ${saved.kept} files that are to be changed were saved first, in saves/start.`);
  if (saved.skipped.length) console.log(`Not saved (secret or too big): ${saved.skipped.slice(0, 5).join(', ')}${saved.skipped.length > 5 ? ' and more' : ''}`);
  if (old.length) console.log(`Deleted ${old.length} boards that were closed over 30 days ago.`);
}

function post() {
  // `--from me` and `--as me` are easy slips for the plain name.
  const { f, words } = options(rest, ['wait', 'report'], ['done', 'fail', 'busy', 'channel', 'from', 'as']);
  const { me, key } = signIn(f.from || f.as || words.shift());
  const text = message(words, key), all = L.tasks(dir), checker = L.isVerifier(me), attacker = L.isAttacker(me), verdict = L.verdict(text);
  const no = why => stop('Not posted. ' + why);
  if (/^@all (CLOSE|REOPEN)\b/i.test(text)) no('Only the close command closes a board.');
  const find = list => items(list).map(id => all.find(t => t.id === L.cleanName(id)) || no(`There is no task ${id}. Your own: ${all.filter(t => t.owner === me).map(t => t.id).join(', ') || 'none'}.`));
  let done = find(f.done), failed = find(f.fail);

  if (failed.length && !checker && !attacker && me !== 'coordinator') no('Only a verifier can fail a task.');
  if (f.report && !attacker) no('--report is for attackers.');
  if (attacker && verdict === 'FAIL' && !failed.length) no('Say which task the fault is in, with --fail. If it fits none, leave out FAIL and describe it to @coordinator.');
  if (!checker) {
    const other = done.find(t => t.owner !== me);
    if (other) no(`${other.id} belongs to ${other.owner}. Mark only your own tasks.`);
  }
  // A report of finished work has to name its tasks, or the views show it as never done.
  const mine = all.filter(t => t.owner === me && !(checker ? t.done : t.built || t.done) && !t.parked).map(t => t.id);
  if (!checker && /\[done\]/i.test(text) && verdict !== 'FAIL' && mine.length && !done.length)
    no(`You have unfinished tasks: ${mine.join(', ')}. Send it again with --done ${mine.join(',')} (list only the ones that are finished). If none are, leave out [done].`);
  if (checker) {
    const open = all.filter(t => !t.done && !t.parked).map(t => t.id);
    if (verdict === 'PASS' && !done.length && open.length) no(`Say which tasks passed, with --done. Not signed off yet: ${open.join(', ')}. If this is no verdict, leave out PASS.`);
    // What was never run is not finished, however the post is worded.
    if (verdict === 'NOT CHECKED' && done.length) {
      done = [];
      console.log('No task was marked done, because the post says NOT CHECKED. If some of them did pass, post that PASS on its own with --done.');
    }
    // A FAIL opens the work again. Whose it is says which, unless that leaves a choice.
    if (verdict === 'FAIL' && !failed.length) {
      const calls = text.replace(/@all\b/gi, ''), theirs = all.filter(t => (t.built || t.done) && !done.includes(t) && t.owner !== me && L.mentions(calls, t.owner, names()));
      if (theirs.length > 1) no(`Say which task failed, with --fail: ${theirs.map(t => t.id).join(', ')}.`);
      failed = theirs;
    }
  }
  if (checker && verdict === 'FAIL') {
    const own = done.find(t => t.owner === me);
    if (own) no(`${own.id} is your verdict on the whole job, and this says FAIL. Leave it out of --done until the job passes.`);
    if (done.length && !f.fail) no('This says both PASS and FAIL. Post them apart, or name what failed with --fail.');
  }
  if (done.some(t => failed.includes(t))) no('The same task cannot pass and fail.');

  // Calls to the coordinator always go to the main board.
  const n = L.post(dir, me, text, /@(coordinator|all)\b/i.test(text) ? '' : f.channel || L.member(dir, me)?.channel);
  const busy = Math.min(Number(f.busy) || 0, 60);
  L.setMember(dir, me, { state: 'active', arrived: true, busyUntil: busy ? Date.now() + busy * MINUTE : 0, busy: busy ? text.slice(0, 80) : '' });
  console.log('posted #' + n);
  for (const t of done) {
    // The first finish stands: a check later on must not move it.
    if (!checker) L.setTask(dir, t.id, { built: t.built || now() });
    else if (!t.done) L.setTask(dir, t.id, { built: t.built || now(), done: now(), parked: '', needsUser: false });
  }
  // The files as they were when they passed: the way back if later work breaks them.
  if (checker) for (const m of L.members(dir)) if (m.owns.length && done.some(t => t.owner === m.name)) L.save(dir, m.name, m.owns, m.root && fs.existsSync(m.root) ? m.root : undefined);
  for (const t of failed) {
    if (attacker) { L.setTask(dir, t.id, { built: undefined, done: undefined, hit: true }); continue; } // found late, so it does not count as a second failure
    if (!t.built && !t.done) continue; // already open, so this is one more fault in the same round
    const fails = t.fails + 1, over = fails >= 2;
    L.setTask(dir, t.id, { built: undefined, done: undefined, fails, ...(over && { parked: `failed ${fails} checks, last in #${n}` }) });
    if (!over) continue;
    L.post(dir, 'monitor', `@coordinator @${t.owner} ${t.id} failed its second check (see #${n}) and is set aside. ${t.owner}: leave it. The rest goes on.`);
    console.log(`${t.id} failed twice, so it is set aside and the coordinator decides. Go on with the rest.`);
  }
  if (f.report) {
    L.setMember(dir, me, { reported: Date.now() });
    if (shift()) L.change(shiftFile, { attacked: Date.now() });
  }
  if (done.length || f.wait) endTurn(me);
  if (f.wait) wait(me, {});
}

// Sleeps until a post this member has not read calls it. A sleeping agent uses no tokens.
function wait(me, f) {
  const before = L.member(dir, me) || {}, since = Math.max(before.read || 0, before.heard || 0);
  // Short, because an agent's prompt cache runs out after five minutes and waking later costs far more.
  const end = Date.now() + Math.min(seconds(f.timeout, 280), 590000);
  endTurn(me);
  L.setMember(dir, me, { state: 'waiting', arrived: true, waiter: process.pid, waitUntil: end + 10000, busyUntil: 0 });
  const wake = (state, heard) => L.setMember(dir, me, { state, waiter: 0, waitUntil: 0, ...(heard && { heard }) });
  const tick = () => {
    const m = L.member(dir, me) || {};
    if (m.state === 'killed') return console.log('You were removed from the team. Finish now.');
    const all = L.posts(dir, since), team = names();
    const found = all.filter(p => p.from !== me && (L.mentions(p.text, me, team) || L.callsChannel(p.text, m.channel)));
    if (found.length) { wake('active', all[all.length - 1].n); return found.forEach(print); }
    const tasks = L.tasks(dir), mine = tasks.filter(t => t.owner === me);
    if (mine.length && mine.every(t => t.done || t.parked) && !(L.isVerifier(me) && tasks.some(t => t.built && !t.done))) {
      wake('waiting');
      return console.log('Nothing is left for you: your tasks are checked or set aside. Finish now. You are called back if something comes up.');
    }
    if (Date.now() <= end) return setTimeout(tick, 1000);
    wake('active');
    console.log('nothing yet');
  };
  tick();
}

// One heavy test run or build at a time, so agents do not slow each other down or fail each other's tests.
function turn(me, minutes) {
  const end = Date.now() + 280000;
  // Standing in line is not hanging.
  L.setMember(dir, me, { state: 'active', arrived: true, busyUntil: end + 60000, busy: 'waits for its turn to run tests' });
  const tick = () => {
    let t;
    const mine = L.change(turnFile, held => {
      t = held;
      const gone = held.who && L.member(dir, held.who)?.state === 'killed';
      return !held.who || held.who === me || gone || !(Date.now() < Number(held.until)) ? { who: me, until: Date.now() + minutes * MINUTE } : null;
    });
    if (mine) {
      L.setMember(dir, me, { state: 'active', arrived: true, busyUntil: Date.now() + minutes * MINUTE, busy: 'running tests' });
      return console.log(`Your turn, for up to ${minutes} minutes. Run it now, then give the turn back: turn "<board>" <me> end`);
    }
    if (Date.now() > end) return console.log(`Not yet: ${L.cleanName(t.who) || 'somebody'} is still running tests. Run this command again.`);
    setTimeout(tick, 1000);
  };
  tick();
}

const AFTER = 'If the user asks for more: a small thing, do it yourself. For more than that: reopen "<board>" coordinator:<key> "<what the user asks now>", and then add tasks and fresh agents, so that it stays on this board. (A new chat gets its own key with: takeover "<board>")';

function status() {
  const all = L.posts(dir), tasks = L.tasks(dir), of = test => tasks.filter(test);
  const line = t => `  ${t.id} (${t.owner || 'nobody yet'}) ${t.title}${t.check ? ` | proof: ${t.check}` : ''}${t.fails ? ` | failed ${t.fails}x` : ''}${t.parked ? ` | ${t.parked}` : ''}`;
  const part = (name, list) => list.length && console.log(`${name}: ${list.length}\n${list.map(line).join('\n')}`);
  console.log(`${L.title(dir)}: ${of(t => t.done).length} of ${tasks.length} tasks checked. ${L.isClosed(all) ? 'Closed.' : 'Open.'} Last post #${all.length ? all[all.length - 1].n : 0}.`);
  part('To do', of(t => !t.built && !t.done && !t.parked));
  part('Built, not checked yet', of(t => t.built && !t.done && !t.parked));
  part('Waiting on the user', of(t => t.parked && t.needsUser));
  part('Set aside', of(t => t.parked && !t.needsUser));
  part('Checked', of(t => t.done));
  console.log('Team: ' + (L.members(dir).filter(m => !RESERVED.includes(m.name) && m.state !== 'killed').map(m => `${m.name} ${m.state}${m.owns.length ? ` (owns ${m.owns.join(', ')})` : ''}`).join('; ') || 'nobody'));
  const last = all.filter(p => p.from === 'coordinator' && /^HANDOFF /.test(p.text)).pop();
  if (last) print(last);
  if (L.isClosed(all)) { if (shift()) console.log(AFTER); } else if (shiftAge() > SHIFT) console.log(overtime());
  else if (shiftAge()) console.log(`This team has been at work for ${hours(shiftAge())}. After 2 h it takes no new work.`);
}

const mayStart = () => { if (shift() && L.isClosed(L.posts(dir))) stop('Nothing was done: this board is closed. ' + AFTER); };

function task() {
  const { f, words } = options(rest, ['user'], ['check']);
  const [as, what, id, who, group, ...title] = words;
  asCoordinator(as);
  const t = L.tasks(dir).find(t => t.id === L.cleanName(id)), known = n => L.member(dir, n) && !RESERVED.includes(L.cleanName(n)) || stop(`There is no ${n} on this team. Nothing was done.`);
  const why = [who, group, ...title].filter(Boolean).join(' ');
  if (['add', 'give'].includes(what)) {
    mayStart();
    if ((what === 'give' || who !== '-') && shiftAge() > SHIFT) stop('Nothing was done. ' + overtime());
  }
  if (what === 'add') {
    if (!title.length || !L.cleanName(id)) usage();
    if (L.taskExists(dir, id)) stop(`There already is a task ${id}. Nothing was done.`);
    if (who !== '-') known(who);
    if (!f.check && !L.isVerifier(who)) stop('Add --check "<the test or fact that proves it is done>". Nothing was done.');
    L.setTask(dir, id, { owner: who === '-' ? '' : L.cleanName(who), group, title: title.join(' '), check: f.check });
  } else if (!t) stop(`There is no task ${id}. Nothing was done.`);
  else if (what === 'give') {
    known(who);
    // A task that was set aside gets one more try, not two.
    L.setTask(dir, id, { owner: L.cleanName(who), built: undefined, done: undefined, parked: '', needsUser: false, fails: Math.min(t.fails, 1) });
  } else if (what === 'park' && why) L.setTask(dir, id, { parked: why, needsUser: !!f.user });
  else if (what === 'drop' && why) L.setTask(dir, id, { dropped: why });
  else usage();
  if (['add', 'give'].includes(what) && L.isClosed(L.posts(dir))) console.log('posted #' + L.post(dir, 'coordinator', '@all REOPEN'));
  console.log('ok');
}

function member() {
  const { f, words } = options(rest, ['key'], ['owns', 'channel', 'checks', 'folder']);
  const { me } = signIn(words[0]), STATES = ['active', 'waiting', 'killed'];
  if (STATES.includes(words[1])) {
    if (words[1] === 'killed') stop('Only the coordinator removes somebody.');
    if (words[1] === 'waiting') endTurn(me);
    return L.setMember(dir, me, { state: words[1], arrived: true, busyUntil: 0 });
  }
  if (me !== 'coordinator') stop('Only the coordinator changes other members. Nothing was done.');
  const [, name, state, model, ...doing] = words, who = L.cleanName(name), before = L.memberForSure(dir, name);
  if (!who || who !== String(name).toLowerCase() || !STATES.includes(state)) usage();
  if (RESERVED.includes(who)) stop(`The name ${who} is taken by the board.`);
  if (nameFault(who)) stop(`The name ${who} ${nameFault(who)}.`);
  if (state === 'killed' && !before) stop(`There is no ${who} on this team.`);
  const fields = { state, acted: Date.now() };
  if (f.folder) {
    fields.root = folderOf(f.folder);
    if (fields.root === null) stop('Nothing was done: the folder must be inside the project.');
  }
  if (f.owns) {
    const owned = L.members(dir).filter(m => m.name !== who && m.state !== 'killed').flatMap(m => m.owns.map(p => ({ name: m.name, p })));
    const bad = claim(who, items(f.owns), owned);
    if (bad.length) stop('Nothing was done: ' + bad.join('; '));
    fields.owns = items(f.owns).map(L.ownPath);
  }
  if (f.checks) fields.checks = items(f.checks).map(L.cleanName);
  if (f.channel) fields.channel = f.channel;
  if (model && model !== '-') fields.model = model;
  if (doing.length) fields.doing = doing.join(' ');
  const fresh = state !== 'killed' && (!before || before.state === 'killed');
  if (fresh) {
    mayStart();
    // The board knows a verifier by its name. Under another one its verdicts would be refused at the very end.
    if (!L.isVerifier(who) && (f.checks || /^(check|review|test-?er|qa|audit|inspect|verif)/.test(who))) stop(`Nothing was done. If ${who} checks the work of others, its name must start with "verifier", such as verifier-b. If it builds something, name it for that.`);
    const attacker = L.isAttacker(who), open = L.tasks(dir).filter(t => !t.done && !t.parked && !L.isVerifier(t.owner));
    if (attacker && open.length && !L.members(dir).some(m => L.isAttacker(m.name) && m.state !== 'killed')) stop(`Nothing was done: attackers come when all is checked. Still open: ${open.map(t => t.id).join(', ')}.`);
    if (!attacker && !L.isVerifier(who) && shiftAge() > SHIFT) stop('Nothing was done. ' + overtime());
    if (shift()?.since === 0) L.change(shiftFile, { since: Date.now(), told: 0 });
    fields.reported = 0;
  }
  if (fresh) Object.assign(fields, { arrived: false, waiter: 0, heard: 0, read: L.numbers(dir).pop() || 0 });
  L.setMember(dir, who, fields);
  if (fresh || f.key) console.log('Sign in with: ' + L.newKey(dir, who));
  // Nobody may go on waiting for an agent that is gone.
  if (state === 'killed' && before.state !== 'killed')
    console.log('posted #' + L.post(dir, 'coordinator', `@all ${who} has left the team. If you were waiting for it, take @coordinator as its replacement: post your result there and finish.`));
}

function handoff() {
  const key = asCoordinator(rest[0]), text = message(rest.slice(1), key);
  if (text.length > 4000) stop('Too long for a handoff. The board already has every task: write only what the next coordinator cannot see there, in under 4000 characters.');
  const count = L.posts(dir).filter(p => p.from === 'coordinator' && /^HANDOFF /.test(p.text)).length + 1;
  const n = L.post(dir, 'coordinator', `HANDOFF ${count}: ${text}`);
  // The next batch starts with fresh agents.
  freshTeam();
  if (shift()) L.change(shiftFile, { since: 0, told: 0 });
  L.setMember(dir, 'coordinator', { state: 'waiting', read: n });
  console.log(`posted #${n}. This batch is over, and its agents are off the team: stop any that still run.\n` +
    `- You were started as agentflood:coordinator: finish now, with one line on where the job stands.\n` +
    `- You are the user's own chat: you are the manager from here on. Read ${GUIDE} and go on at "Each batch": run the tests, save the work, and start one fresh agentflood:coordinator with your key. Do not brief workers yourself again.`);
}

function reopen() {
  const key = asCoordinator(rest[0]), text = message(rest.slice(1), key);
  if (!L.isClosed(L.posts(dir))) stop('This board is still open: add the new work with task add.');
  const n = L.post(dir, 'coordinator', `@all REOPEN: ${text}`);
  freshTeam();
  L.setMember(dir, 'coordinator', { state: 'active', read: n });
  if (shift()) L.change(shiftFile, { since: 0, told: 0, round: Date.now(), attacked: 0 });
  console.log(`posted #${n}. The old agents are off the team, because their memories are full of finished work. Add tasks with - as owner, then new agents under new names (member ... active), one of them a verifier with a name such as verifier-b (waiting, until there is something to check), and give them the tasks. Then start the monitor.`);
}

function close() {
  const { f, words } = options(rest, [], ['ran', 'unfinished', 'no-attack']);
  asCoordinator(words[0]);
  const tasks = L.tasks(dir), open = tasks.filter(t => !t.done && !t.parked), aside = tasks.filter(t => !t.done && t.parked);
  const dropped = L.tasks(dir, true);
  const list = l => l.map(t => `${t.id} (${t.owner || 'nobody'}) ${t.title}: ${t.dropped ? 'dropped, ' + t.dropped : t.parked || (t.built ? 'built, never checked' : 'not built')}`).join('\n- ');
  if (open.length && !f.unfinished) stop(`Not closed. No verifier has passed these:\n- ${list(open)}\nHave them checked, or set them aside with: task park. If the job has to end like this, add --unfinished "<why>".`);
  if (!tasks.some(t => t.done) && !f.unfinished) stop('Not closed. Nothing on this board was ever checked. Say why with --unfinished "<why>".');
  const silent = L.members(dir).filter(m => L.isAttacker(m.name) && m.state !== 'killed' && !m.reported).map(m => m.name);
  if (silent.length && !f.unfinished) stop(`Not closed. ${silent.join(', ')} has not reported yet. Wait for it, or set it killed.`);
  const due = f['no-attack'] || f.unfinished ? '' : attackDue();
  if (due) stop(`Not closed. ${due[0].toUpperCase() + due.slice(1)}, so somebody new has to try to break the result first: whoever built or checked it no longer sees what is missing. ` +
    'Add 2 or 3 fresh attackers, each with another angle: member "<board>" coordinator:<key> attacker-<angle> active <model> "<angle>", and start them as agentflood:attacker. ' +
    'What they find opens the tasks again. If the user does not want this, close with --no-attack "<why>".');
  if (!f.ran) stop('Not closed. Run the final checks yourself now, whatever the agents said, then close with --ran "<command>: <result>". If you cannot run them, say so there and why.');
  const left = [...open, ...aside, ...dropped];
  const n = L.post(dir, 'coordinator', `@all CLOSE. The coordinator ran: ${f.ran}${left.length ? `\nNot finished: ${left.map(t => t.id).join(', ')}${f.unfinished ? ` (${f.unfinished})` : ''}` : ''}${f['no-attack'] ? `\nNobody new tried to break it: ${f['no-attack']}` : ''}`);
  for (const m of L.members(dir)) if (m.state !== 'killed') L.setMember(dir, m.name, { state: 'waiting' });
  console.log(`posted #${n}\n${left.length ? 'Tell the user about these, near the top of your report:\n- ' + list(left) : 'All tasks are checked.'}`);
  if (f['no-attack']) console.log('Tell the user as well that nobody new tried to break it, and why.');
  if (shift()) console.log(AFTER);
}

function takeover() {
  const all = L.posts(dir), last = all.filter(p => p.from === 'coordinator').pop();
  const watched = (L.member(dir, 'monitor')?.waitUntil || 0) > Date.now(), since = last ? Date.now() - Date.parse(last.time) : Infinity;
  // A closed board has nobody at work, so a new chat can go on with it at once.
  if (!L.isClosed(all) && (watched || since < 10 * MINUTE)) stop('The coordinator is still at work: its monitor is running, or it posted in the last 10 minutes. Nothing was done.');
  const id = L.newKey(dir, 'coordinator');
  L.post(dir, 'coordinator', '@all The coordinator lost its key and has a new one.');
  console.log('Sign in with: ' + id);
}

// Stays quiet while the team moves, and ends with the reason as soon as the coordinator is needed. That is what wakes it: posts do not.
function monitor() {
  const { f } = options(rest, ['manager'], ['quiet', 'stuck', 'held', 'arrive', 'progress', 'batch']);
  const quiet = seconds(f.quiet, 180), stuck = seconds(f.stuck, 900), held = seconds(f.held, 900), arrive = seconds(f.arrive, 180), progress = seconds(f.progress, 2700);
  const batch = Number(f.batch) > 0 ? Number(f.batch) * MINUTE : Infinity, started = Date.now(), seen = new Map();
  let looked = 0, changed = new Map(), beat = new Map();
  // Started again after a wake-up it goes on counting, or an agent that hangs would get a new start each time. After a longer break it starts over.
  const was = L.readJson(path.join(dir, 'members', 'monitor.json')) || {};
  const since = Number(was.since) > 0 && Number(was.waitUntil) > started - 10 * MINUTE ? Number(was.since) : started;
  if (!f.manager) L.setMember(dir, 'monitor', { state: 'waiting', doing: 'watches for stalls', since });
  const head = L.numbers(dir).pop() || 0;
  const AGAIN = 'Then read the board and start the monitor again.';
  const tick = () => {
    const t0 = Date.now(), all = L.posts(dir);
    if (L.isClosed(all)) return console.log('Board closed.');
    if (!f.manager && all.some(p => p.n > head && p.from === 'coordinator' && /^HANDOFF /.test(p.text))) return console.log('This batch was handed over.');
    if (t0 - looked > Math.min(15000, held / 4)) {
      looked = t0;
      if (!f.manager) L.setMember(dir, 'monitor', { waitUntil: t0 + 60000 });
      // Saved files are the best sign of work. Talk is not.
      for (const m of L.members(dir)) {
        const signs = [path.join(dir, 'beat', m.name), ...L.ownedFiles(dir, [`checks-${m.name}`, `shots-${m.name}`]).map(x => x.file)];
        beat.set(m.name, Math.max(0, ...signs.map(x => { try { return Math.min(fs.statSync(x).mtimeMs, t0); } catch { return 0; } })));
        changed.set(m.name, Math.max(0, ...[L.projectOf(dir), m.root].filter(Boolean).flatMap(r => L.ownedFiles(r, m.owns)).map(x => Math.min(x.changed, t0))));
      }
    }
    const tasks = L.tasks(dir), everyone = L.members(dir), team = everyone.map(m => m.name);
    const testing = L.readJson(turnFile) || {};
    const others = everyone.filter(m => !['coordinator', 'monitor'].includes(m.name) && m.state !== 'killed'), busy = m => (m.busyUntil || 0) > t0 || (testing.who === m.name && testing.until > t0);
    const moved = Math.max(started, ...changed.values(), ...tasks.flatMap(t => [t.built, t.done]).filter(Boolean).map(Date.parse));
    if (t0 - moved > progress && !others.some(busy)) {
      return console.log(`No progress for ${Math.round((t0 - moved) / MINUTE)} minutes: no file saved, nothing built, nothing checked, whatever the posts say. ` +
        (f.manager ? 'Stop this coordinator and start a fresh one from the board. Work that passed is in saves/, one folder per owner.' : `Find out who is going in circles and replace it, or set the task aside. ${AGAIN}`));
    }
    const s = shift(), over = s?.since ? t0 - s.since : 0;
    if (over > (f.manager ? 1.75 : 1) * SHIFT && t0 - s.told > 30 * MINUTE) {
      L.change(shiftFile, { told: t0 });
      return console.log(f.manager ? `This batch has run for ${hours(over)}, far too long for one team. Tell its coordinator to hand over now; if it does not, stop it, run handoff yourself, and start a fresh one.` : `${overtime()} Until then start the monitor again.`);
    }
    if (f.manager) return setTimeout(tick, 5000);
    if (t0 - started > batch) return console.log('The time for this batch is up. Start nothing new. Let what is nearly done finish, then run handoff.');

    const read = L.member(dir, 'coordinator')?.read || 0, fresh = all.filter(p => p.n > read && p.from !== 'coordinator');
    const blocked = fresh.filter(p => p.from !== 'monitor' && L.mentions(p.text, 'coordinator', team) && L.isBlocked(p.text));
    if (blocked.length) { console.log(`Blocked, act now. ${AGAIN}`); return blocked.forEach(print); }
    const told = fresh.filter(p => p.from === 'monitor');
    if (told.length) { console.log(`Act on this now. ${AGAIN}`); return told.forEach(print); }
    // Something to check, and its verifier has not been started.
    for (const m of others.filter(m => L.isVerifier(m.name) && !m.arrived && m.state === 'waiting')) {
      const mine = m.checks, ready = tasks.filter(t => t.built && !t.done && !t.parked && (!mine || mine.includes(t.owner)));
      if (!ready.length) continue;
      L.setMember(dir, m.name, { state: 'active' });
      return console.log(`Start ${m.name} now: ${ready.map(t => `${t.id} (${t.owner})`).join(', ')} is ready to check. Then start the monitor again.`);
    }
    const here = others.filter(m => m.arrived || m.state === 'active');
    // Called by name, but its agent has finished, so nobody will answer.
    for (const m of here) {
      if (m.state !== 'waiting' || alive(m)) continue;
      const missed = all.find(p => p.n > Math.max(read, m.read || 0, m.heard || 0) && p.from !== m.name && t0 - Date.parse(p.time) > 10000 &&
        L.mentions(p.text.replace(/@all\b/gi, ''), m.name, team) && !(L.isVerifier(p.from) && L.verdict(p.text) === 'PASS'));
      if (!missed) continue;
      console.log(`${m.name} is needed but has finished. If this post asks it for something, resume it with SendMessage and include the post. ${AGAIN}`);
      return print(missed);
    }
    const said = name => Math.max(since, L.member(dir, name)?.acted || 0, L.member(dir, name)?.stalled || 0, beat.get(name) || 0, ...all.filter(p => p.from === name).slice(-1).map(p => Date.parse(p.time)), changed.get(name) || 0);
    const idle = t0 - Math.max(since, ...here.map(m => m.acted || 0), all.length ? Date.parse(all[all.length - 1].time) : 0, ...changed.values(), ...beat.values());
    // An agent that is refused the shell can never post, so silence is its only sign.
    const missing = here.filter(m => {
      if (!seen.has(m.name)) seen.set(m.name, t0);
      return m.state === 'active' && !m.arrived && t0 - seen.get(m.name) > arrive;
    });
    const asleep = here.length && here.every(m => m.state === 'waiting');
    // Everybody waits and the coordinator was called by name: it is the one they wait for.
    const calls = asleep && idle > 10000 ? fresh.filter(p => L.mentions(p.text.replace(/@all\b/gi, ''), 'coordinator', team)) : [];
    if (calls.length) {
      console.log(`Everyone is waiting and you were called. Do what is asked of you, or give it to an agent, and post the result. ${AGAIN}`);
      return calls.forEach(print);
    }
    // One agent silent, and saving nothing, while others wait: it may be hung on a command. Who said it would be quiet is left alone.
    const holding = here.some(m => m.state === 'waiting') ? here.filter(m => m.state === 'active' && m.arrived && !busy(m) && t0 - said(m.name) > held) : [];
    if (missing.length || holding.length || (asleep && idle > quiet) || (idle > stuck && !here.some(busy))) {
      const text = missing.length
        ? `@coordinator STALL: ${missing.map(m => m.name).join(', ')} never reached the board. It may not be running, or not be allowed to run commands. Teammates may be waiting for it.`
        : holding.length ? `@coordinator STALL: ${holding.map(m => m.name).join(', ')} silent for ${Math.round((t0 - Math.min(...holding.map(m => said(m.name)))) / 1000)}s while others wait, and no file saved. It may be hung.`
        : `@coordinator STALL: no post for ${Math.round(idle / 1000)}s. ` + here.map(m => `${m.name} is ${m.state}`).join(', ');
      // Told once. Again only after as long a silence as the first.
      for (const m of holding) L.setMember(dir, m.name, { stalled: t0 });
      L.post(dir, 'monitor', text);
      return console.log(text);
    }
    setTimeout(tick, 5000);
  };
  tick();
}

if (cmd === 'setup') setup();
else if (cmd === 'post') post();
else if (cmd === 'read') {
  const { f } = options(rest, ['all'], ['as', 'for', 'since']);
  const me = f.as && signIn(f.as).me, reader = me ? L.member(dir, me) : null, team = names();
  const found = L.posts(dir, f.since !== undefined ? Number(f.since) || 0 : f.all ? 0 : reader?.read || 0);
  const show = found.filter(p => (!f.for || L.mentions(p.text, f.for, team)) && L.visible(p, reader, team));
  show.forEach(print);
  if (!show.length) console.log('Nothing new.');
  // Only an agent's own reading counts as read. Looking at what somebody was sent does not.
  if (reader) L.setMember(dir, me, { arrived: true, ...(found.length && !f.for && { read: found[found.length - 1].n }) });
} else if (cmd === 'wait') {
  const { f, words } = options(rest, [], ['timeout']);
  wait(signIn(words[0]).me, f);
} else if (cmd === 'turn') {
  const { f, words } = options(rest, [], ['minutes']), { me } = signIn(words[0]);
  if (words[1] === 'end') { endTurn(me); L.setMember(dir, me, { busyUntil: 0 }); console.log('ok'); } else if (words[1]) usage();
  else turn(me, Math.min(Number(f.minutes) || 10, 60));
} else if (cmd === 'status') status();
else if (cmd === 'task') task();
else if (cmd === 'member') member();
else if (cmd === 'handoff') handoff();
else if (cmd === 'reopen') reopen();
else if (cmd === 'close') close();
else if (cmd === 'takeover') takeover();
else if (cmd === 'monitor') monitor();
else usage();
