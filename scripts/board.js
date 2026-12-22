#!/usr/bin/env node
// Shared message board for a team.
//   board.js init <dir> "<title>" "<task>"
//   board.js setup <dir> <plan.json | ->
//   board.js post <dir> <from> "<message>"            (use - to read the message from stdin)
//   board.js read <dir> [--since N] [--for name]
//   board.js wait <dir> <name> [--since N] [--timeout seconds]
//   board.js close <dir>                              (ends the run: everyone waiting, lists open tasks)
//   board.js monitor <dir> [--quiet seconds] [--stuck seconds] [--arrive seconds] [--held seconds]
//   board.js post ... [--done t1,t2] [--wait]
//   board.js task <dir> add <id> <owner> <group> "<title>" | done <id>
//   board.js post ... [--channel name]
//   board.js member <dir> <name> <active|waiting|killed> [model] [what it is doing]
const L = require('./lib');
const { fs, path } = L;

const [cmd, dir, ...rest] = process.argv.slice(2);
const usage = () => {
  console.error('usage: board.js init|setup|post|read|wait|monitor|task|member|close <dir> ...');
  process.exit(1);
};
if (!cmd || !dir) usage();
L.checkBoard(dir);

const print = p => console.log(`#${p.n} ${p.time.slice(11, 19)} ${p.from}: ${p.text}`);
function flags(args) {
  const f = {};
  for (let i = 0; i < args.length; i += 2) f[args[i].replace(/^--/, '')] = args[i + 1];
  return f;
}

const alive = pid => { try { return !!pid && process.kill(pid, 0); } catch { return false; } };

// What is left to do once @all CLOSE is on the board.
function shut() {
  for (const m of L.members(dir)) if (m.state !== 'killed') L.setMember(dir, m.name, { state: 'waiting' });
  const left = L.tasks(dir).filter(t => !t.done);
  if (left.length) console.log('Tasks never marked done: ' + left.map(t => t.id + ' (' + t.owner + ') ' + t.title).join('; ') +
    '. For each one that really is finished, run: board.js task <dir> done <id>. Tell the user about the rest.');
  else console.log('All tasks are done. Everyone is marked waiting.');
}

function open(title, task) {
  // A new board starts empty, apart from its plan.
  let there = [];
  try { there = fs.readdirSync(dir).filter(f => f !== 'plan.json'); } catch {}
  if (there.length) { console.error(`${dir} is not empty (${there[0]}). Give the board a new id.`); process.exit(1); }
  fs.mkdirSync(L.postsDir(dir), { recursive: true });
  L.writeNew(path.join(dir, 'meta.json'), JSON.stringify({ title }));
  // Keeps boards out of the project's git history.
  L.writeNew(path.join(dir, '.gitignore'), '*\n');
  L.setMember(dir, 'coordinator', { state: 'active' });
  L.post(dir, 'coordinator', '@all TASK: ' + (task || title));
}

// Sleeps until a post this member has not read mentions it. A waiting agent uses no tokens.
function wait(name, f) {
  const me = L.cleanName(name);
  const since = f.since !== undefined ? +f.since : ((L.member(dir, me) || {}).read || 0);
  const end = Date.now() + Math.min(+f.timeout || 540, 590) * 1000;
  L.setMember(dir, me, { state: 'waiting', arrived: true, waiter: process.pid });
  const tick = () => {
    if ((L.member(dir, me) || {}).state === 'killed') return console.log('You were removed from the team. Finish now.');
    const all = L.posts(dir, since);
    const channel = (L.member(dir, me) || {}).channel;
    const found = all.filter(p => p.from !== me && (L.mentions(p.text, me) || (channel && p.text.includes('@#' + channel))));
    if (!found.length && Date.now() <= end) return setTimeout(tick, 1000);
    L.setMember(dir, me, { state: 'active', read: all.length ? all[all.length - 1].n : since });
    if (found.length) found.forEach(print);
    else console.log('nothing yet');
  };
  tick();
}

if (cmd === 'init') {
  if (L.numbers(dir).length) {
    console.error('A board already exists at ' + dir);
    process.exit(1);
  }
  const [title, ...task] = rest;
  open(title, task.join(' '));
  console.log('Board ready: ' + dir);
} else if (cmd === 'post') {
  // `--from name` and `--as name` are easy slips for the plain name.
  if (/^--(from|as)$/.test(rest[0])) rest.shift();
  const [from, ...words] = rest;
  if (/^-/.test(from || '')) usage();
  const then = words[words.length - 1] === '--wait' && words.pop();
  const done = words[words.length - 2] === '--done' ? words.splice(-2)[1].split(',') : [];
  const channel = words[words.length - 2] === '--channel' ? words.splice(-2)[1] : (L.member(dir, from) || {}).channel;
  let text = words.join(' ');
  if (text === '-') text = fs.readFileSync(0, 'utf8');
  text = text.trim();
  if (!from || !text) usage();
  // A report of finished work has to mark its tasks, or the views show it as never done.
  const open = L.tasks(dir).filter(t => !t.done);
  const mine = open.filter(t => t.owner === L.cleanName(from)).map(t => t.id);
  // What was never run is not finished, however the post is worded.
  const unchecked = /^verifier/.test(from) && /\bNOT CHECKED\b/.test(text);
  if (unchecked && done.length) {
    done.length = 0;
    console.log('No task was marked done, because the post says NOT CHECKED. If some of them did pass, post that PASS on its own with --done.');
  }
  const reports = !unchecked && (/\[done\]/.test(text) || (/^verifier/.test(from) && /\bPASS\b/.test(text)));
  if (reports && !/\bFAIL/.test(text) && mine.length && !done.length) {
    console.error('Not posted. You have unfinished tasks: ' + mine.join(', ') + '. Send it again ending with --done ' + mine.join(',') +
      ' (list only the ones that are finished). If none are, leave out [done] and PASS.');
    process.exit(1);
  }
  // Calls to the coordinator always go to the main board.
  const n = L.post(dir, from, text, /@(coordinator|all)\b/.test(text) ? '' : channel);
  const m = L.member(dir, from);
  if (m && m.state !== 'killed') L.setMember(dir, from, { state: 'active', arrived: true });
  console.log('posted #' + n);
  for (const id of done) {
    // The first finish stands: a checker signing the task off later must not move it.
    if (L.taskExists(dir, id)) { if (open.some(t => t.id === id)) L.setTask(dir, id, { done: new Date().toISOString() }); }
    else console.log('No task ' + id + ', so nothing was marked for it. ' + (mine.length ? 'Your open tasks: ' + mine.join(', ') + '. ' : '') + 'Mark the right one with: board.js task <dir> done <id>');
  }
  if (from === 'coordinator' && /@all CLOSE/.test(text)) shut();
  if (then) wait(from, {});
} else if (cmd === 'setup') {
  // One step to open a board: setup <dir> <plan.json>
  // { "title", "task", "members": [{ "name", "doing", "model", "brief" }] }
  if (L.numbers(dir).length) { console.error('A board already exists at ' + dir); process.exit(1); }
  // Only the board's own plan, and no word of what is in it if it cannot be read: this command must not show other files.
  const typed = rest[0] === '-' || !rest[0];
  if (!typed && path.relative(path.resolve(dir), path.resolve(rest[0])) !== 'plan.json') { console.error('The plan must be plan.json in the board folder.'); process.exit(1); }
  let plan;
  try { plan = JSON.parse(fs.readFileSync(typed ? 0 : rest[0], 'utf8')); } catch { console.error('The plan is missing or is not valid JSON.'); process.exit(1); }
  open(plan.title, plan.task);
  // What the overview shows on its goal card and under each thread.
  L.writeNew(path.join(dir, 'meta.json'), JSON.stringify({ title: plan.title, goal: plan.goal, task: plan.task, groups: plan.groups }));
  (plan.tasks || []).forEach((t, i) => L.setTask(dir, t.id || 't' + (i + 1), { group: t.group, title: t.title, owner: L.cleanName(t.owner) }));
  for (const m of plan.members) {
    L.setMember(dir, m.name, { state: 'active', doing: m.doing, model: m.model, channel: m.channel });
    L.post(dir, 'coordinator', '@' + L.cleanName(m.name) + ' ' + m.brief);
  }
  // Each brief arrives in the agent's prompt, so start them past the briefs.
  const head = L.numbers(dir).pop();
  for (const m of plan.members) L.setMember(dir, m.name, { read: head });
  console.log('Board ready: ' + dir);
} else if (cmd === 'read') {
  // --as name: remember how far that member has read, so wait never misses a post.
  const f = flags(rest);
  const found = L.posts(dir, +f.since || 0);
  const reader = f.as ? L.member(dir, f.as) : null;
  for (const p of found) if ((!f.for || L.mentions(p.text, f.for)) && L.visible(p, reader)) print(p);
  const who = f.as || f.for;
  if (f.as && reader) L.setMember(dir, f.as, { arrived: true });
  if (who && found.length && L.member(dir, who)) L.setMember(dir, who, { read: found[found.length - 1].n });
} else if (cmd === 'wait') {
  const [name, ...more] = rest;
  if (!name) usage();
  wait(name, flags(more));
} else if (cmd === 'monitor') {
  // Stays quiet while the team moves. Exits when an agent is blocked or a finished one is needed, or posts once and exits if the team stalls.
  const f = flags(rest);
  const quiet = (+f.quiet || 180) * 1000, stuck = (+f.stuck || 900) * 1000, held = (+f.held || 300) * 1000, arrive = (+f.arrive || 180) * 1000;
  const started = Date.now(), seen = new Map();
  L.setMember(dir, 'monitor', { state: 'waiting', doing: 'watches for stalls' });
  const tick = () => {
    const all = L.posts(dir);
    if (all.some(p => p.from === 'coordinator' && /^@all CLOSE\b/.test(p.text))) return console.log('Board closed.');
    // Posts do not wake the coordinator; this does.
    const read = (L.member(dir, 'coordinator') || {}).read || 0;
    const blocked = all.filter(p => p.n > read && p.from !== 'coordinator' && p.from !== 'monitor' && /@coordinator\b[^\n]{0,40}\bBLOCKED\b/.test(p.text));
    if (blocked.length) {
      console.log('Blocked, act now. Then read the board and start the monitor again.');
      return blocked.forEach(print);
    }
    // Called by name, but its agent has finished, so nobody will answer.
    for (const m of L.members(dir)) {
      if (m.state !== 'waiting' || ['coordinator', 'monitor'].includes(m.name) || alive(m.waiter)) continue;
      const missed = all.find(p => p.n > Math.max(read, m.read || 0) && p.from !== m.name && Date.now() - Date.parse(p.time) > 10000 &&
        L.mentions(p.text.replace(/@all\b/g, ''), m.name) && !/\bPASS\b/.test(p.text));
      if (!missed) continue;
      console.log(`${m.name} is needed but has finished. If this post asks it for something, resume it with SendMessage and include the post. Then read the board and start the monitor again.`);
      return print(missed);
    }
    const last = all.length ? Math.max(started, Date.parse(all[all.length - 1].time)) : started;
    const idle = Date.now() - last;
    const others = L.members(dir).filter(m => !['coordinator', 'monitor'].includes(m.name) && m.state !== 'killed');
    // An agent that is refused the shell can never post, so silence is its only sign.
    const missing = others.filter(m => {
      if (!seen.has(m.name)) seen.set(m.name, Date.now());
      return m.state === 'active' && !m.arrived && Date.now() - seen.get(m.name) > arrive;
    });
    const asleep = others.length && others.every(m => m.state === 'waiting');
    // Everybody waits and the coordinator was called by name: it is the one they wait for.
    const calls = asleep && idle > 10000 ? all.filter(p => p.n > read && !['coordinator', 'monitor'].includes(p.from) && /@coordinator\b/.test(p.text)) : [];
    if (calls.length) {
      console.log('Everyone is waiting and you were called. Do what is asked of you, or give it to an agent, and post the result. Then read the board and start the monitor again.');
      return calls.forEach(print);
    }
    // One agent silent while the rest wait for it: it may be hung on a command.
    const holding = idle > held && !asleep && others.some(m => m.state === 'waiting') ? others.filter(m => m.state === 'active') : [];
    if (missing.length || holding.length || (asleep && idle > quiet) || idle > stuck) {
      const text = missing.length
        ? `@coordinator STALL: ${missing.map(m => m.name).join(', ')} never reached the board. It may not be running, or not be allowed to run commands. Teammates may be waiting for it.`
        : holding.length ? `@coordinator STALL: ${holding.map(m => m.name).join(', ')} silent for ${Math.round(idle / 1000)}s while the others wait. It may be hung.`
        : `@coordinator STALL: no post for ${Math.round(idle / 1000)}s. ` +
        others.map(m => `${m.name} is ${m.state}`).join(', ');
      L.post(dir, 'monitor', text);
      return console.log(text);
    }
    setTimeout(tick, 5000);
  };
  tick();
} else if (cmd === 'close') {
  console.log('posted #' + L.post(dir, 'coordinator', '@all CLOSE'));
  shut();
} else if (cmd === 'task') {
  // task <dir> add <id> <owner> <group> "<title>"   |   task <dir> done <id>
  const [what, id, owner, group, ...title] = rest;
  if (what === 'add' && group) L.setTask(dir, id, { owner: L.cleanName(owner), group, title: title.join(' ') });
  else if (what === 'done' && L.taskExists(dir, id)) L.setTask(dir, id, { done: new Date().toISOString() });
  else usage();
} else if (cmd === 'member') {
  const [name, state, model, ...doing] = rest;
  if (!name || !['active', 'waiting', 'killed'].includes(state)) usage();
  const fields = { state };
  if (model && model !== '-') fields.model = model;
  if (doing.length) fields.doing = doing.join(' ');
  const before = L.member(dir, name);
  L.setMember(dir, name, fields);
  // Nobody may go on waiting for an agent that is gone.
  if (state === 'killed' && before && before.state !== 'killed')
    console.log('posted #' + L.post(dir, 'coordinator', `@all ${L.cleanName(name)} has left the team. If you were waiting for it, take @coordinator as its replacement: post your result there and finish.`));
} else {
  usage();
}
