// Ajudantes dos testes do agente de QA 4 (ajustar a meta, depósito avulso e histórico).
// Supõe o site no ar (/home/claude/tools/site.sh <pasta> 5614) e, nos testes conectados, os emuladores 9099/8080.
const fs = require('fs');
const path = require('path');
const playwright = require('playwright');

const PORT = 5614;
const PROJECT = 'demo-q4';
const SITE = 'http://127.0.0.1:' + PORT;
const APP = SITE + '/?emu=1&auth=9099&fs=8080&proj=' + PROJECT;
const AUTH = 'http://127.0.0.1:9099';
const FS = 'http://127.0.0.1:8080';
const DOCS = FS + '/v1/projects/' + PROJECT + '/databases/(default)/documents';
const ADMIN = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

async function newPage(browser, opts = {}) {
  const ctx = await browser.newContext({
    viewport: { width: opts.width || 390, height: 844 }, deviceScaleFactor: 1,
    timezoneId: 'America/Sao_Paulo', locale: 'pt-BR', colorScheme: opts.dark ? 'dark' : 'light', reducedMotion: opts.motion ? 'no-preference' : 'reduce'
  });
  await ctx.route(/fonts\.googleapis\.com|fonts\.gstatic\.com|www\.gstatic\.com/, r => r.abort());
  if (opts.local) {
    await ctx.route(u => u.origin === SITE && (u.pathname === '/' || u.pathname === '/index.html'), r => {
      const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')
        .replace(/<script id="app-config" type="application\/json">[\s\S]*?<\/script>/, '<script id="app-config" type="application/json">{}</script>');
      r.fulfill({ body: html, contentType: 'text/html; charset=utf-8' });
    });
    await ctx.route(SITE + '/sw.js', r => r.abort());
  }
  await ctx.addInitScript(() => { const g = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return String(k).indexOf('goals-boas-vindas') === 0 ? '1' : g.call(this, k); }; });
  if (opts.state) await ctx.addInitScript(s => { if (!sessionStorage.getItem('qa4-seeded')) { localStorage.setItem('desafio-projetos', s); sessionStorage.setItem('qa4-seeded', '1'); } }, JSON.stringify(opts.state));
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_FAILED|fetching the script|net::/.test(m.text())) page.errors.push(m.text()); });
  return page;
}

function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function plus(n) { const t = new Date(); return ymd(new Date(t.getFullYear(), t.getMonth(), t.getDate() + n)); }
const sum = a => a.reduce((x, y) => x + y, 0);
function txt(s) { return String(s).replace(/\u00a0/g, ' '); }

// Firestore REST (administrador)
function toFs(v) {
  if (v === null) return { nullValue: null };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toFs) } };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  const fields = {};
  Object.keys(v).forEach(k => { fields[k] = toFs(v[k]); });
  return { mapValue: { fields } };
}
function fromFs(x) {
  if ('nullValue' in x) return null;
  if ('booleanValue' in x) return x.booleanValue;
  if ('integerValue' in x) return Number(x.integerValue);
  if ('doubleValue' in x) return x.doubleValue;
  if ('stringValue' in x) return x.stringValue;
  if ('timestampValue' in x) return x.timestampValue;
  if ('arrayValue' in x) return (x.arrayValue.values || []).map(fromFs);
  if ('mapValue' in x) { const o = {}; Object.entries(x.mapValue.fields || {}).forEach(([k, v]) => { o[k] = fromFs(v); }); return o; }
  return undefined;
}
async function j(url, opts) {
  const r = await fetch(url, opts);
  const t = await r.text();
  if (!r.ok) throw new Error(url + ' -> ' + r.status + ' ' + t);
  return t ? JSON.parse(t) : {};
}
async function putDoc(p, obj) {
  return j(DOCS + '/' + p, { method: 'PATCH', headers: ADMIN, body: JSON.stringify({ fields: toFs(obj).mapValue.fields }) });
}
async function getDoc(p) {
  const r = await fetch(DOCS + '/' + p, { headers: ADMIN });
  if (r.status === 404) return null;
  const d = await r.json();
  return fromFs({ mapValue: { fields: d.fields || {} } });
}
async function signUp(email, name) {
  let u;
  try {
    u = await j(AUTH + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'segredo123', returnSecureToken: true }) });
  } catch (e) {
    u = await j(AUTH + '/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=x', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'segredo123', returnSecureToken: true }) });
  }
  for (const proj of ['demo-goals', PROJECT]) {
    try {
      await j(AUTH + '/identitytoolkit.googleapis.com/v1/projects/' + proj + '/accounts:update', { method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
        body: JSON.stringify({ localId: u.localId, emailVerified: true }) });
      break;
    } catch (e) { /* tenta o outro */ }
  }
  await putDoc('usuarios/' + u.localId, { name });
  return u.localId;
}
async function login(page, email) {
  await page.goto(APP);
  await page.waitForSelector('#login-email', { state: 'visible', timeout: 30000 });
  await page.fill('#login-email', email);
  await page.fill('#login-pass', 'segredo123');
  await page.click('#login-btn');
  await page.waitForFunction(() => document.querySelector('#app').classList.contains('signed-out') === false, null, { timeout: 30000 });
}

async function idToken(email) {
  const u = await j(AUTH + '/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=x', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'segredo123', returnSecureToken: true }) });
  return u.idToken;
}
// Gravação direta como uma pessoa (passa pelas regras). fields: objeto parcial; paths: campos do updateMask.
async function patchAs(token, p, fields, paths) {
  const q = paths.map(x => 'updateMask.fieldPaths=' + encodeURIComponent(x)).join('&');
  const r = await fetch(DOCS + '/' + p + '?' + q, { method: 'PATCH', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: toFs(fields).mapValue.fields || {} }) });
  return r.status;
}
module.exports = { idToken, patchAs, playwright, PORT, PROJECT, SITE, APP, DOCS, newPage, ymd, plus, sum, txt, putDoc, getDoc, signUp, login, toFs, fromFs, j };
