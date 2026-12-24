// Ajudantes dos testes do agente 7 (grupos em tempo real) com o emulador compartilhado.
// Supõe emuladores no ar (auth 9099, firestore 8080) e o site em PORT (tools/site.sh <pasta> <porta>).
const PORT = 5617;
const PROJ = 'demo-q7';
const AUTH_PROJ = process.env.AUTH_PROJ || 'demo-goals'; // contas: o Auth Emulator usa o projeto padrão para login com chave
const AUTH = 'http://127.0.0.1:9099';
const FS = 'http://127.0.0.1:8080';
const SITE = 'http://127.0.0.1:' + PORT + '/?emu=1&auth=9099&fs=8080&proj=' + PROJ;
const RUN = Date.now().toString(36);
const playwright = require('playwright');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let passes = 0, failures = 0;
const fails = [];
function check(cond, msg) {
  if (cond) { passes++; console.log('  ok   ' + msg); } else { failures++; fails.push(msg); console.log('  FALHOU ' + msg); }
}
async function section(title, fn) {
  console.log('\n# ' + title);
  try { await fn(); } catch (e) { failures++; fails.push(title + ': ' + e.message); console.log('  FALHOU (parou a seção): ' + String(e.stack || e).split('\n').slice(0, 3).join(' | ')); }
}
function summary() {
  console.log('\n' + passes + ' ok, ' + failures + ' falhas');
  if (fails.length) console.log('Falhas:\n - ' + fails.join('\n - '));
  return failures;
}

async function authApi(pathname, body, owner) {
  const r = await fetch(AUTH + '/identitytoolkit.googleapis.com/v1/' + pathname, {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json' }, owner ? { Authorization: 'Bearer owner' } : {}),
    body: JSON.stringify(body)
  });
  return r.json();
}
async function makeAccount(name) {
  const email = 'q7-' + name.toLowerCase().replace(/\s+/g, '-') + '.' + RUN + '@exemplo.com';
  const r = await authApi('projects/' + AUTH_PROJ + '/accounts', { email, password: 'senha123', emailVerified: true, displayName: name }, true);
  if (!r.localId) throw new Error('conta não criada: ' + JSON.stringify(r));
  await setDoc('usuarios/' + r.localId, { name });
  return { name, email, uid: r.localId };
}

// ---- Firestore REST (como administrador) ----
function enc(v) {
  if (v === null) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) && !v.__d ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'object') { const f = {}; Object.keys(v).forEach((k) => { f[k] = enc(v[k]); }); return { mapValue: { fields: f } }; }
  throw new Error('tipo ' + typeof v);
}
function dec(x) {
  if (!x) return undefined;
  if ('nullValue' in x) return null;
  if ('integerValue' in x) return Number(x.integerValue);
  if ('doubleValue' in x) return Number(x.doubleValue);
  if ('stringValue' in x) return x.stringValue;
  if ('booleanValue' in x) return x.booleanValue;
  if ('timestampValue' in x) return x.timestampValue;
  if ('arrayValue' in x) return (x.arrayValue.values || []).map(dec);
  if ('mapValue' in x) { const o = {}; const f = x.mapValue.fields || {}; Object.keys(f).forEach((k) => { o[k] = dec(f[k]); }); return o; }
  return x;
}
function typeOf(x) { return x ? Object.keys(x)[0] : 'ausente'; }
const docUrl = (path) => FS + '/v1/projects/' + PROJ + '/databases/(default)/documents/' + path;
async function setDoc(path, obj) {
  const f = {}; Object.keys(obj).forEach((k) => { f[k] = enc(obj[k]); });
  const r = await fetch(docUrl(path), { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: f }) });
  if (!r.ok) throw new Error('setDoc ' + path + ': ' + (await r.text()));
}
async function patchFields(path, obj) {
  const f = {}; Object.keys(obj).forEach((k) => { f[k] = enc(obj[k]); });
  const mask = Object.keys(obj).map((k) => 'updateMask.fieldPaths=' + encodeURIComponent(k)).join('&');
  const r = await fetch(docUrl(path) + '?' + mask, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: f }) });
  if (!r.ok) throw new Error('patch ' + path + ': ' + (await r.text()));
}
async function getRaw(path) {
  const r = await fetch(docUrl(path), { headers: { Authorization: 'Bearer owner' } });
  if (r.status === 404) return null;
  return (await r.json()).fields || {};
}
async function getDoc(path) {
  const f = await getRaw(path);
  if (!f) return null;
  const o = {}; Object.keys(f).forEach((k) => { o[k] = dec(f[k]); });
  return o;
}

// Meta compartilhada já pronta, gravada direto no banco.
function ymd(d) { return d.toISOString().slice(0, 10); }
async function seedMeta(owner, members, opts) {
  opts = opts || {};
  const id = 'm' + RUN + Math.random().toString(36).slice(2, 7);
  const values = opts.values || [10, 20, 30, 40, 50, 60, 70, 80, 90, 150]; // soma 600
  const start = new Date(Date.now() - 86400000 * 3);
  const end = new Date(Date.now() + 86400000 * 60);
  const d = {
    v: 3, name: opts.name || 'Grupo ' + RUN, goal: values.reduce((a, b) => a + b, 0), start: ymd(start), end: ymd(end), freq: 'weekly',
    values, marks: opts.marks || {}, createdAt: Date.now() - 86400000 * 3, owner: owner.uid, members: members.map((m) => m.uid),
    updatedAt: new Date()
  };
  if (opts.extras) d.extras = opts.extras;
  if (opts.roles) d.roles = opts.roles;
  if (opts.quotas) d.quotas = opts.quotas;
  await setDoc('metas/' + id, d);
  return id;
}

async function launch() { return playwright.chromium.launch(); }
async function person(browser, acc, o) {
  o = o || {};
  const ctx = await browser.newContext({ viewport: { width: o.width || 390, height: 800 }, deviceScaleFactor: 1, colorScheme: o.dark ? 'dark' : 'light' });
  await ctx.addInitScript(() => { const g = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return String(k).indexOf('goals-boas-vindas') === 0 ? '1' : g.call(this, k); }; });
  if (o.init) await ctx.addInitScript(o.init);
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const P = { ctx, page, acc, errors: [], toasts: [] };
  page.on('pageerror', (e) => { P.errors.push(e.message); console.log('  [' + acc.name + '] erro na página: ' + e.message); });
  await page.route((u) => /(^|\.)(google|gstatic|googleapis)\.com$/.test(u.hostname), (r) => r.abort());
  await page.goto(SITE);
  await page.waitForSelector('#login-form', { state: 'visible', timeout: 20000 });
  await page.fill('#login-email', acc.email);
  await page.fill('#login-pass', 'senha123');
  await page.click('#login-btn');
  await page.waitForFunction(() => document.getElementById('login').hidden, null, { timeout: 20000 });
  // registra todos os avisos (toasts) mostrados
  await page.evaluate(() => {
    window.__toasts = [];
    const t = document.getElementById('toast');
    new MutationObserver(() => { const s = t.textContent; if (s && window.__toasts[window.__toasts.length - 1] !== s) window.__toasts.push(s); })
      .observe(t, { childList: true, characterData: true, subtree: true });
  });
  await sleep(1200);
  return P;
}
const toasts = (P) => P.page.evaluate(() => window.__toasts.slice());
const clearToasts = (P) => P.page.evaluate(() => { window.__toasts = []; });
async function waitFor(P, fn, arg, ms) {
  try { await P.page.waitForFunction(fn, arg, { timeout: ms || 8000 }); return true; } catch (e) { return false; }
}
async function openMeta(P, id) {
  await P.page.evaluate((id) => { location.hash = '#p-' + id; }, id);
  await P.page.waitForSelector('#view-project:not([hidden])', { timeout: 10000 }).catch(async () => {
    // a meta pode ainda não ter chegado: tenta de novo
    await sleep(2000);
    await P.page.evaluate((id) => { location.hash = ''; location.hash = '#p-' + id; }, id);
    await P.page.waitForSelector('#view-project:not([hidden])', { timeout: 10000 });
  });
  await P.page.evaluate(() => { const s = document.getElementById('settings-project'); if (s) s.open = true; });
  await sleep(300);
}
const tile = (P, n) => P.page.click('#grid .tile[data-n="' + n + '"]');
const peopleText = (P) => P.page.$$eval('#p-people > li', (l) => l.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));

module.exports = {
  PORT, PROJ, SITE, RUN, sleep, check, section, summary, makeAccount, setDoc, patchFields, getRaw, getDoc, typeOf, seedMeta,
  launch, person, toasts, clearToasts, waitFor, openMeta, tile, peopleText
};
