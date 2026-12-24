// Utilitários dos testes do agente 6 (convites e entrada/saída de pessoas) no emulador compartilhado.
// Supõe emuladores no ar (auth 9099, firestore 8080) e o site servido em PORT.
const PORT = 5616;
const PROJ = 'demo-q6';
const AUTH_PROJ = 'demo-goals'; // o Auth Emulator guarda as contas no projeto padrão
const AUTH = 'http://127.0.0.1:9099';
const FS = 'http://127.0.0.1:8080';
const SITE = 'http://127.0.0.1:' + PORT + '/?emu=1&auth=9099&fs=8080&proj=' + PROJ;
let playwright;
try { playwright = require('playwright'); } catch (e) { playwright = require('/home/claude/tools/node_modules/playwright'); }

const RUN = Date.now().toString(36);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passes = 0, failures = 0;
const fails = [];
function check(cond, msg) {
  if (cond) { passes++; console.log('  ok   ' + msg); } else { failures++; fails.push(msg); console.log('  FALHOU ' + msg); }
}
async function section(title, fn) {
  console.log('\n# ' + title);
  try { await fn(); } catch (e) { failures++; fails.push(title + ': ' + e.message); console.log('  FALHOU (parou a seção): ' + String(e.message || e).split('\n')[0]); }
}
function summary() {
  console.log('\n' + passes + ' ok, ' + failures + ' falha(s)');
  return failures;
}

async function authApi(p, body) {
  const r = await fetch(AUTH + '/identitytoolkit.googleapis.com/v1/projects/' + AUTH_PROJ + '/' + p, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' }, body: JSON.stringify(body)
  });
  return r.json();
}
async function makeAccount(name, verified) {
  const email = 'q6-' + name.toLowerCase() + '.' + RUN + '@exemplo.com';
  const r = await authApi('accounts', { email, password: 'senha123', displayName: name });
  if (verified !== false) await authApi('accounts:update', { localId: r.localId, emailVerified: true });
  return { name, email, uid: r.localId };
}
async function verify(uid) { return authApi('accounts:update', { localId: uid, emailVerified: true }); }

function fromValue(v) {
  if (!v) return v;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue);
  if ('mapValue' in v) { const o = {}; const f = v.mapValue.fields || {}; Object.keys(f).forEach((k) => { o[k] = fromValue(f[k]); }); return o; }
  return v;
}
async function dbGet(path) {
  const r = await fetch(FS + '/v1/projects/' + PROJ + '/databases/(default)/documents/' + path, { headers: { Authorization: 'Bearer owner' } });
  if (r.status === 404) return null;
  const j = await r.json();
  if (j.fields) return fromValue({ mapValue: { fields: j.fields } });
  if (j.documents) return j.documents.map((d) => Object.assign({ _id: d.name.split('/').pop() }, fromValue({ mapValue: { fields: d.fields || {} } })));
  if (j.error) return null;
  return [];
}
// Grava campos direto como administrador (para preparar casos: convite vencido, etc.)
function toValue(x) {
  if (x === null) return { nullValue: null };
  if (typeof x === 'string') return { stringValue: x };
  if (typeof x === 'boolean') return { booleanValue: x };
  if (typeof x === 'number') return Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x };
  if (Array.isArray(x)) return { arrayValue: { values: x.map(toValue) } };
  const f = {}; Object.keys(x).forEach((k) => { f[k] = toValue(x[k]); }); return { mapValue: { fields: f } };
}
async function dbPatch(path, obj) {
  const mask = Object.keys(obj).map((k) => 'updateMask.fieldPaths=' + encodeURIComponent(k)).join('&');
  const r = await fetch(FS + '/v1/projects/' + PROJ + '/databases/(default)/documents/' + path + '?' + mask, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ fields: toValue(obj).mapValue.fields })
  });
  return r.json();
}

async function launch() { return playwright.chromium.launch(); }
const SKIP_WELCOME = () => { try { const g = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return String(k).indexOf('goals-boas-vindas') === 0 ? '1' : g.call(this, k); }; } catch (e) {} };
async function newPage(browser, label, opts) {
  opts = opts || {};
  const ctx = await browser.newContext({ viewport: { width: opts.width || 390, height: 800 }, deviceScaleFactor: 1, colorScheme: opts.dark ? 'dark' : 'light' });
  if (opts.welcome !== true) await ctx.addInitScript(SKIP_WELCOME);
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', (e) => console.log('  [' + label + '] erro na página: ' + e.message));
  await page.route((u) => /(^|\.)(google|gstatic|googleapis)\.com$/.test(u.hostname), (r) => r.abort());
  return { ctx, page, label };
}
async function login(browser, acc, opts) {
  const p = await newPage(browser, acc.name, opts);
  await p.page.goto(SITE + ((opts && opts.hash) || ''));
  await p.page.waitForSelector('#login-form', { state: 'visible', timeout: 20000 });
  await p.page.fill('#login-email', acc.email);
  await p.page.fill('#login-pass', 'senha123');
  await p.page.click('#login-btn');
  await p.page.waitForFunction(() => document.getElementById('login').hidden, null, { timeout: 20000 });
  await sleep(1500);
  p.acc = acc;
  return p;
}
const toast = (p) => p.page.$eval('#toast', (e) => e.textContent);
async function waitToast(p, re, ms) {
  try { await p.page.waitForFunction((src) => new RegExp(src).test(document.getElementById('toast').textContent), re.source, { timeout: ms || 8000 }); return true; } catch (e) { return false; }
}
async function createMeta(p, name) {
  await p.page.evaluate(() => { location.hash = '#novo'; });
  await p.page.waitForSelector('#np-name');
  await p.page.fill('#np-name', name);
  await p.page.click('#np-goals [data-goal]:not([data-goal="custom"])');
  await p.page.click('#np-ends [data-date]');
  const weekly = await p.page.$('#np-freqs [data-freq="weekly"]');
  if (weekly) await weekly.click();
  await p.page.click('#np-create');
  await p.page.waitForFunction(() => /^#p-/.test(location.hash), null, { timeout: 10000 });
  const id = await p.page.evaluate(() => location.hash.slice(3));
  await sleep(1200);
  return id;
}
async function openMeta(p, id) {
  await p.page.evaluate((id) => { location.hash = '#p-' + id; }, id);
  await p.page.waitForSelector('#view-project:not([hidden])', { timeout: 10000 });
  await p.page.evaluate(() => { document.getElementById('settings-project').open = true; });
  await sleep(300);
}
async function getInviteLink(p, oneUse) {
  await p.page.evaluate(() => { document.getElementById('settings-project').open = true; });
  const box = await p.page.$('#g-oneuse');
  if (box) { if (oneUse) await box.check(); else await box.uncheck(); }
  await sleep(200);
  if (await p.page.$eval('#invite-box', (e) => e.hidden)) await p.page.click('#invite-btn');
  await sleep(1500);
  return p.page.$eval('#invite-link', (e) => e.value);
}
async function openInvite(p, link) {
  const code = link.split('#convite-')[1];
  await p.page.evaluate((code) => { location.hash = '#convite-' + code; }, code);
  try { await p.page.waitForSelector('#invite-card:not([hidden])', { timeout: 6000 }); return ''; }
  catch (e) { return 'sem cartão: ' + (await toast(p)); }
}
async function acceptInvite(p, link) {
  const r = await openInvite(p, link);
  if (r) return r;
  await p.page.click('#invite-accept');
  await sleep(2500);
  return toast(p);
}

module.exports = { PORT, PROJ, SITE, RUN, sleep, check, section, summary, fails, makeAccount, verify, dbGet, dbPatch, launch, newPage, login, toast, waitToast, createMeta, openMeta, getInviteLink, openInvite, acceptInvite, authApi };
