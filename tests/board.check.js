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
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'agentflood-')), 'run');
  t.after(() => fs.rmSync(path.dirname(dir), { recursive: true, force: true }));
  const plan = {
    title: 'check', tasks: names.map(n => ({ id: 't-' + n, group: 'g', title: n, owner: n })),
    members: names.map(n => ({ name: n, doing: 'work', model: 'opus', brief: 'b' })),
  };
  fs.mkdirSync(dir);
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
