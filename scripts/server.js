#!/usr/bin/env node
// Serves the live AgentFlood page for one board, on this computer only.
//   server.js <dir> [port] [seconds to stay after the run closes]
const http = require('http');
const { createHash, randomBytes } = require('crypto');
const L = require('./lib');
const { fs, path } = L;

const dir = process.argv[2];
if (!dir) { console.error('usage: server.js <board dir> [port]'); process.exit(1); }
L.checkBoard(dir);
const page = path.join(__dirname, '..', 'web', 'board.html');
// Other programs on this computer can reach this address too, so the posts need the code that is in the printed address.
const code = randomBytes(9).toString('base64url');
let lastSeen = Date.now();

// The page may run its own script and read this server, and nothing else.
// Browsers hash the script with plain line ends, whatever the file on disk has.
const html = fs.readFileSync(page, 'utf8').replace(/\r\n/g, '\n');
const script = createHash('sha256').update(/<script>([\s\S]*)<\/script>/.exec(html)[1]).digest('base64');
const policy = `default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${script}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self' http://localhost:* http://127.0.0.1:*`;

const server = http.createServer((req, res) => {
  res.setHeader('x-content-type-options', 'nosniff');
  // Refuse other host names, so a web page elsewhere cannot read the board.
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '')) { res.writeHead(403); return res.end(); }
  if (new URLSearchParams(req.url.split('?')[1]).get('k') !== code) { res.writeHead(403); return res.end('Open the full address that AgentFlood printed.'); }
  lastSeen = Date.now();
  if (req.url.startsWith('/data')) {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(JSON.stringify({ title: L.title(dir), members: L.members(dir), tasks: L.tasks(dir), posts: L.posts(dir) }));
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': policy });
  res.end(html);
});

let port = +process.argv[3] || 8190;
server.on('error', e => {
  if (e.code === 'EADDRINUSE' && port < 8290) server.listen(++port, '127.0.0.1');
  else throw e;
});
server.on('listening', () => console.log(`Open the AgentFlood board: http://127.0.0.1:${port}/?k=${code}`));
server.listen(port, '127.0.0.1');
// Stop when no page has been open for a while: ten minutes once the run is closed, two hours before that.
const after = (+process.argv[4] || 600) * 1000;
setInterval(() => {
  const idle = Date.now() - lastSeen;
  if (idle <= Math.min(after, 7200000)) return;
  const closed = L.isClosed(L.posts(dir));
  if (closed || idle > 7200000) process.exit(0);
}, Math.min(after, 60000));
