// Shared by the checks: runs the scripts from inside a throwaway project, as an agent would.
const { spawn } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const script = name => path.join(__dirname, '..', 'scripts', name);

// What still runs in a folder is stopped before the folder goes, or a failed check would never end.
const running = new Set();
const start = (file, args, cwd, env) => {
  const p = spawn(process.execPath, [script(file), ...args], { cwd, env: { ...process.env, ...env } });
  const one = { p, cwd, gone: new Promise(ok => p.on('close', ok)) };
  running.add(one);
  one.gone.then(() => running.delete(one));
  return p;
};
const exec = (file, args, cwd, { input, env } = {}) => new Promise(done => {
  const p = start(file, args, cwd, env);
  let out = '';
  p.stdout.on('data', d => (out += d));
  p.stderr.on('data', d => (out += d));
  p.on('close', code => done({ code, out }));
  p.stdin.on('error', () => {});
  p.stdin.end(input ?? '');
});
const later = ms => new Promise(r => setTimeout(r, ms));
function folder(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agentflood-')));
  t.after(async () => {
    await Promise.all([...running].filter(r => r.cwd === home).map(r => { r.p.kill(); return r.gone; }));
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  return home;
}
const makePlan = names => ({
  title: 'check', bigger: 'a test',
  tasks: names.map(n => ({ id: 't-' + n, group: 'g', title: n, owner: n, check: 'it runs' })),
  members: names.map(n => ({ name: n, doing: 'work', model: 'opus', owns: n.startsWith('verifier') ? [] : [n + '.js'], brief: 'brief of ' + n })),
});
async function setup(home, plan, id = 'run') {
  const dir = path.join(home, '.agentflood', id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'plan.json'), typeof plan === 'string' ? plan : JSON.stringify(plan));
  return { dir, ...(await exec('board.js', ['setup', dir, path.join(dir, 'plan.json')], home)) };
}
// `as.maker` is the name:key of maker, and `go('post', as.maker, 'hello')` runs a command on the board.
async function board(t, names = ['maker', 'verifier'], change = p => p) {
  const home = folder(t), r = await setup(home, change(makePlan(names))), dir = r.dir;
  if (r.code) throw new Error(r.out);
  const as = Object.fromEntries([...r.out.matchAll(/^ {2}([\w-]+):[0-9a-f]{12}$/gm)].map(m => [m[1], m[0].trim()]));
  const go = (cmd, ...args) => exec('board.js', [cmd, dir, ...args], home);
  const file = (kind, name) => path.join(dir, kind, name + '.json');
  const json = (kind, name) => JSON.parse(fs.readFileSync(file(kind, name), 'utf8'));
  const text = async () => (await go('read', '--all')).out;
  return { home, dir, as, go, file, json, text, out: r.out };
}
module.exports = { start, exec, later, folder, makePlan, setup, board, script, fs, os, path, spawn };
