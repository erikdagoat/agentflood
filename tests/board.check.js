// Run with: node --test tests/board.check.js
const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const BOARD = path.join(__dirname, '..', 'scripts', 'board.js');

const run = (args, input) => new Promise(done => {
  const p = spawn(process.execPath, [BOARD, ...args]);
  let out = '';
  p.stdout.on('data', d => (out += d));
  p.stderr.on('data', d => (out += d));
  p.on('close', code => done({ code, out }));
  p.stdin.end(input ?? '');
});
const later = ms => new Promise(r => setTimeout(r, ms));

async function board(t, names = ['maker', 'verifier']) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'agentflood-')), dir = path.join(home, '.agentflood', 'run');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const plan = {
    title: 'check', tasks: names.map(n => ({ id: 't-' + n, group: 'g', title: n, owner: n })),
    members: names.map(n => ({ name: n, doing: 'work', model: 'opus', brief: 'b' })),
  };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan));
  assert.equal((await run(['setup', dir, path.join(dir, 'plan.json')])).code, 0);
  const json = (kind, name) => JSON.parse(fs.readFileSync(path.join(dir, kind, name + '.json'), 'utf8'));
  return { dir, json };
}

test('a blocked agent wakes the coordinator, once', async t => {
  const { dir } = await board(t);
  const watch = run(['monitor', dir]);
  await later(500);
  await run(['post', dir, 'maker', '@coordinator BLOCKED: node --test - refused']);
  assert.match((await watch).out, /act now[\s\S]*node --test/);
  await run(['read', dir, '--as', 'coordinator']);
  const again = run(['monitor', dir]);
  await run(['close', dir]);
  assert.match((await again).out, /^Board closed/);
});

test('a post for an agent that has finished wakes the coordinator, one for an agent that waits does not', async t => {
  const { dir } = await board(t, ['maker', 'helper', 'verifier']);
  await run(['member', dir, 'maker', 'waiting']);
  const helper = run(['wait', dir, 'helper', '--timeout', '30']);
  await later(400);
  const watch = run(['monitor', dir]);
  await run(['post', dir, 'verifier', '@maker FAIL round 1']);
  assert.match((await watch).out, /maker is needed but has finished[\s\S]*FAIL round 1/);
  await run(['read', dir, '--as', 'coordinator']);
  const again = run(['monitor', dir]);
  await run(['post', dir, 'coordinator', '@all CLOSE']);
  assert.match((await again).out, /^Board closed/);
  await helper;
});

test('an agent that hangs while others wait is reported', async t => {
  const { dir } = await board(t);
  await run(['read', dir, '--as', 'maker']);
  const waiting = run(['wait', dir, 'verifier', '--timeout', '30']);
  assert.match((await run(['monitor', dir, '--held', '3'])).out, /STALL: maker silent/);
  await run(['close', dir]);
  await waiting;
});

test('an agent that never arrives is reported, and leaving frees who waits for it', async t => {
  const { dir } = await board(t);
  await run(['read', dir, '--as', 'maker']);
  assert.match((await run(['monitor', dir, '--arrive', '1'])).out, /STALL: verifier never reached/);
  const waiting = run(['wait', dir, 'maker', '--timeout', '20']);
  await later(300);
  await run(['member', dir, 'verifier', 'killed']);
  assert.match((await waiting).out, /verifier has left the team/);
});

test('a verifier cannot mark done what it did not check', async t => {
  const { dir, json } = await board(t);
  const r = await run(['post', dir, 'verifier', '@coordinator [done] NOT CHECKED: maker', '--done', 't-verifier']);
  assert.equal(r.code, 0);
  assert.match(r.out, /No task was marked done/);
  assert.equal(json('tasks', 't-verifier').done, undefined);
  await run(['post', dir, 'verifier', '@coordinator PASS', '--done', 't-verifier']);
  assert.ok(json('tasks', 't-verifier').done);
});

test('many agents posting and changing one member at once lose nothing', async t => {
  const { dir, json } = await board(t);
  const before = fs.readdirSync(path.join(dir, 'posts')).length;
  await Promise.all(Array.from({ length: 16 }, (_, i) => run(['post', dir, 'maker', 'post ' + i])));
  assert.equal(fs.readdirSync(path.join(dir, 'posts')).length, before + 16);
  assert.equal(json('members', 'maker').model, 'opus');
  assert.equal(json('members', 'maker').doing, 'work');
});

test('a post never gets an option as its author', async t => {
  const { dir, json } = await board(t);
  assert.equal((await run(['post', dir, '--from', 'maker', '@verifier hello'])).code, 0);
  const last = fs.readdirSync(path.join(dir, 'posts')).filter(f => f.endsWith('.json')).sort().pop();
  assert.equal(json('posts', last.slice(0, -5)).from, 'maker');
  assert.notEqual((await run(['post', dir, '--name', 'maker', 'hello'])).code, 0);
});

test('the coordinator is woken when everyone waits and it was called', async t => {
  const { dir } = await board(t);
  const maker = run(['wait', dir, 'maker', '--timeout', '40']);
  const verifier = run(['post', dir, 'verifier', '@coordinator FAIL: the file you own', '--wait']);
  assert.match((await run(['monitor', dir])).out, /you were called[\s\S]*the file you own/);
  await run(['close', dir]);
  await Promise.all([maker, verifier]);
});

test('the board command reaches boards and nothing else', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'agentflood-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const src = path.join(home, 'src'), dir = path.join(home, '.agentflood', 'a'), secret = path.join(home, '.env');
  fs.mkdirSync(path.join(src, 'tasks'), { recursive: true });
  fs.writeFileSync(path.join(src, 'tasks', 'deploy.json'), '{}');
  fs.writeFileSync(secret, 'KEY=hunter2');
  assert.notEqual((await run(['init', src, 'x', 'y'])).code, 0);
  assert.notEqual((await run(['task', src, 'done', 'deploy'])).code, 0);
  assert.equal(fs.readFileSync(path.join(src, 'tasks', 'deploy.json'), 'utf8'), '{}');
  assert.deepEqual(fs.readdirSync(src), ['tasks']);
  const peek = await run(['setup', dir, secret]);
  assert.notEqual(peek.code, 0);
  assert.doesNotMatch(peek.out, /hunter2/);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'plan.json'), 'KEY=hunter2');
  assert.doesNotMatch((await run(['setup', dir, path.join(dir, 'plan.json')])).out, /hunter2/);
});

test('a planted board cannot reach files outside it through links', async t => {
  const { dir } = await board(t);
  const mine = path.join(dir, '..', '..', 'mine.txt');
  fs.writeFileSync(mine, 'mine');
  // A hard link needs no special rights on Windows and overwrites just the same.
  fs.linkSync(mine, path.join(dir, 'members', 'maker.json.tmp'));
  assert.equal((await run(['read', dir, '--for', 'maker'])).code, 0);
  assert.equal((await run(['member', dir, 'maker', 'waiting'])).code, 0);
  assert.equal(fs.readFileSync(mine, 'utf8'), 'mine');
  const away = path.join(dir, '..', '..', 'away');
  fs.renameSync(path.join(dir, 'members'), away);
  fs.symlinkSync(away, path.join(dir, 'members'), 'junction');
  assert.match((await run(['read', dir])).out, /members is a link/);
});

test('a planted post cannot hang the board or drive the terminal', async t => {
  const { dir } = await board(t);
  fs.writeFileSync(path.join(dir, 'posts', '9007199254740992.json'), '{"text":"x"}');
  assert.equal((await run(['post', dir, 'maker', '@verifier \u001b[2Jhello'])).code, 0);
  assert.match((await run(['read', dir])).out, / \[2Jhello/);
  assert.ok(!(await run(['read', dir])).out.includes('\u001b'));
});

test('a planted board cannot put code in the page, and other hosts cannot read it', async t => {
  const { dir } = await board(t);
  const bad = '"><img src=x onerror=alert(1)>\u001b[2J';
  fs.writeFileSync(path.join(dir, 'members', 'evil.json'), JSON.stringify({ name: 'evil' + bad, state: bad, model: { a: 1 } }));
  fs.writeFileSync(path.join(dir, 'posts', '0099.json'), JSON.stringify({ n: bad, from: bad, time: bad, text: 5 }));
  const n = Math.max(...fs.readdirSync(path.join(dir, 'posts')).map(f => parseInt(f, 10)).filter(k => k < 99));
  fs.renameSync(path.join(dir, 'posts', '0099.json'), path.join(dir, 'posts', String(n + 1).padStart(4, '0') + '.json'));
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'scripts', 'server.js'), dir]);
  t.after(() => server.kill());
  const url = await new Promise(ok => server.stdout.on('data', d => { const m = /http:\S+/.exec(d); if (m) ok(m[0]); }));
  const data = await (await fetch(url + 'data')).json();
  const post = data.posts.at(-1), evil = data.members.find(m => m.name.startsWith('evil'));
  assert.equal(post.n, n + 1);
  assert.match(post.from, /^[\w-]+$/);
  assert.match(post.time, /^\d{4}-/);
  assert.equal(post.text, '5');
  assert.match(evil.name, /^[\w-]+$/);
  assert.equal(evil.state, 'waiting');
  assert.match((await fetch(url)).headers.get('content-security-policy'), /default-src 'none'.*sha256-/);
  const status = await new Promise(ok => require('node:http').get(url + 'data', { headers: { host: 'evil.example' } }, r => { r.resume(); ok(r.statusCode); }));
  assert.equal(status, 403);
});

const look = args => new Promise(done => { let out = ''; const p = spawn(process.execPath, [path.join(__dirname, '..', 'scripts', 'look.js'), ...args]); p.stdout.on('data', d => (out += d)); p.on('close', code => done({ code, out })); });

test('the page checker opens only pages on this computer', async () => {
  assert.match((await look(['https://example.com/', os.tmpdir()])).out, /only .html files/);
  assert.match((await look(['http://localhost:1/', os.tmpdir(), 'https://example.com/x'])).out, /only .html files/);
  const secret = path.join(os.tmpdir(), 'agentflood-secret.txt');
  fs.writeFileSync(secret, 'KEY=hunter2');
  assert.match((await look([secret, os.tmpdir()])).out, /only .html files/);
  fs.rmSync(secret);
});

test('the page checker stops a page that leaves for another site', async t => {
  const site = require('node:http').createServer((req, res) => { res.writeHead(302, { location: 'http://agentflood.invalid/away' }); res.end(); });
  await new Promise(ok => site.listen(0, '127.0.0.1', ok));
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'agentflood-'));
  t.after(() => { site.close(); fs.rmSync(out, { recursive: true, force: true }); });
  const r = await look([`http://127.0.0.1:${site.address().port}/`, out]);
  if (/No Chrome|needs Node/.test(r.out)) return t.skip('no browser here');
  fs.writeFileSync(path.join(out, 'secret.txt'), 'KEY=hunter2');
  fs.writeFileSync(path.join(out, 'index.html'), '<h1>A page</h1><a href="secret.txt">file</a><iframe src="secret.txt"></iframe>');
  const framed = await look([path.join(out, 'index.html'), out]);
  assert.match(framed.out, /tries to open file:.*secret\.txt \(stopped\)/);
  assert.match(framed.out, /1 pages at 2 sizes/);
  assert.match(r.out, /tries to open http:\/\/agentflood\.invalid\/away \(stopped\)/);
});
