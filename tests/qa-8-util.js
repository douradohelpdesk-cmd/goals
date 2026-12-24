// Utilidades dos testes do agente 8 (sem internet, instalação e atualização automática).
// Serve uma CÓPIA do app numa pasta temporária, para simular versões novas trocando
// APP_VERSION no index.html e CACHE no sw.js.
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process');
const APP = path.resolve(__dirname, '..');
const DEVSERVER = '/home/claude/tools/devserver.js';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeCopy(opts) {
  opts = opts || {};
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'goals-q8-'));
  for (const f of fs.readdirSync(APP)) {
    if (/\.(png|webmanifest|html)$/.test(f) && f !== 'index.html') fs.copyFileSync(path.join(APP, f), path.join(dir, f));
  }
  let base = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
  if (opts.local) base = base.replace(/<script id="app-config" type="application\/json">[^<]*<\/script>/, '<script id="app-config" type="application/json">{}</script>');
  const swBase = fs.readFileSync(path.join(APP, 'sw.js'), 'utf8');
  const curVer = (base.match(/var APP_VERSION = '([^']+)';/) || [])[1];
  const curCache = (swBase.match(/const CACHE = '([^']+)';/) || [])[1];
  function ver(v, extra) {
    fs.writeFileSync(path.join(dir, 'index.html'), base.replace("var APP_VERSION = '" + curVer + "';", "var APP_VERSION = '" + v + "';") + (extra || ''));
    fs.writeFileSync(path.join(dir, 'sw.js'), swBase.replace("const CACHE = '" + curCache + "';", "const CACHE = 'goals-" + v + "';"));
  }
  return { dir, ver };
}

// Servidor próprio, com controles para simular a internet do site:
// srv.down = true (site fora do ar), srv.maxAge = 600 (cache do navegador como no GitHub Pages),
// srv.swFlip = ['A','B'] (cada pedido do sw.js recebe uma versão diferente, como CDN em propagação).
const SDK_DIR = '/home/claude/tools/sdk';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.json': 'application/json' };
function serve(dir, port) {
  const http = require('http');
  const st = { down: false, maxAge: 0, swFlip: null, flipN: 0, hits: {} };
  const server = http.createServer((req, res) => {
    if (st.down) { req.socket.destroy(); return; }
    let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    st.hits[rel] = (st.hits[rel] || 0) + 1;
    let base = dir;
    if (rel.startsWith('/__sdk/')) { base = SDK_DIR; rel = rel.slice(6); }
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.join(base, rel);
    if (!file.startsWith(base) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
    let body = fs.readFileSync(file);
    if (rel === '/sw.js' && st.swFlip) {
      const v = st.swFlip[st.flipN++ % st.swFlip.length];
      body = Buffer.from(String(body).replace(/const CACHE = '[^']+';/, "const CACHE = 'goals-" + v + "';"));
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': st.maxAge ? 'max-age=' + st.maxAge : 'no-store' });
    res.end(body);
  });
  const sockets = new Set();
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  return new Promise((r) => server.listen(port, '127.0.0.1', r)).then(() => {
    st.kill = () => { for (const s of sockets) s.destroy(); server.close(); };
    st.setDown = (v) => { st.down = v; if (v) for (const s of sockets) s.destroy(); };
    return st;
  });
}

const skipWelcome = () => { try { const g = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return String(k).indexOf('goals-boas-vindas') === 0 ? '1' : g.call(this, k); }; } catch (e) {} };
const verOf = (p) => p.evaluate(() => (document.documentElement.outerHTML.match(/APP_VERSION = '([^']+)'/) || [])[1]);
const swUpdate = (p) => p.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r && r.update()).then(() => true, (e) => String(e)));

let pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) pass++; else fail++;
  console.log((ok ? 'ok   ' : 'FALHA') + ' ' + name + (info !== undefined ? ' -> ' + JSON.stringify(info) : ''));
}
function summary() { console.log('\n' + pass + ' ok, ' + fail + ' falha(s)'); if (fail) process.exitCode = 1; }

module.exports = { APP, makeCopy, serve, sleep, skipWelcome, verOf, swUpdate, check, summary };
