// Ajudantes dos testes do agente 3 (dia a dia dentro de uma meta).
const fs = require('fs');
const path = require('path');
const playwright = require('playwright');
const PORT = 5613;
const PROJ = 'demo-q3';
const AUTH_PROJ = 'demo-goals'; // o Auth Emulator compartilhado guarda as contas aqui
const SITE = 'http://127.0.0.1:' + PORT;
const EMU_URL = SITE + '/?emu=1&auth=9099&fs=8080&proj=' + PROJ;
const SKIP_WELCOME = () => { const g = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return String(k).indexOf('goals-boas-vindas') === 0 ? '1' : g.call(this, k); }; };

async function newCtx(browser, opts = {}) {
  const ctx = await browser.newContext({
    viewport: { width: opts.width || 390, height: 800 }, deviceScaleFactor: 1, timezoneId: 'America/Sao_Paulo', locale: 'pt-BR',
    colorScheme: opts.dark ? 'dark' : 'light', reducedMotion: opts.reducedMotion ? 'reduce' : 'no-preference', hasTouch: !!opts.touch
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
  if (!opts.welcome) await ctx.addInitScript(SKIP_WELCOME);
  return ctx;
}
async function newPage(ctx) {
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_|fetching|net::/.test(m.text())) page.errors.push(m.text()); });
  return page;
}
async function createGoal(page, name, opts = {}) {
  await page.click('#new-btn');
  await page.waitForSelector('#view-new:not([hidden])');
  await page.fill('#np-name', name);
  await page.click('#np-goals [data-goal="custom"]');
  await page.fill('#np-custom', String(opts.goal || 100));
  if (opts.end) await page.fill('#np-end', opts.end), await page.dispatchEvent('#np-end', 'change');
  else await page.click('#np-ends button >> nth=0');
  await page.click('#np-freqs [data-freq="' + (opts.freq || 'seq') + '"]');
  await page.click('#np-create');
  await page.waitForSelector('#view-project:not([hidden])');
  return page.evaluate(() => location.hash.slice(3));
}
const txt = async (page, sel) => ((await page.textContent(sel)) || '').replace(/\u00a0/g, ' ');
// Contas no Auth Emulator
async function signUp(page, email, name) {
  await page.goto(EMU_URL);
  await page.waitForSelector('#login-form', { state: 'visible' });
  await page.click('#login-tabs [data-m="up"]');
  await page.fill('#signup-name', name);
  await page.fill('#login-email', email);
  await page.fill('#login-pass', 'senha123456');
  await page.click('#login-btn');
  await page.waitForSelector('#new-btn:visible', { timeout: 15000 });
  await page.waitForFunction(() => document.querySelector('#app').getAttribute('data-sync') === 'ok', null, { timeout: 15000 });
}
async function signIn(page, email) {
  await page.goto(EMU_URL);
  await page.waitForSelector('#login-form', { state: 'visible' });
  await page.fill('#login-email', email);
  await page.fill('#login-pass', 'senha123456');
  await page.click('#login-btn');
  await page.waitForFunction(() => document.querySelector('#app').getAttribute('data-sync') === 'ok', null, { timeout: 15000 });
}
async function dbMeta(id) {
  const r = await fetch('http://127.0.0.1:8080/v1/projects/' + PROJ + '/databases/(default)/documents/metas/' + id, { headers: { Authorization: 'Bearer owner' } });
  return r.json();
}
function fsVal(v) {
  if (!v) return v;
  if ('mapValue' in v) { const o = {}; Object.entries(v.mapValue.fields || {}).forEach(([k, x]) => o[k] = fsVal(x)); return o; }
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fsVal);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('nullValue' in v) return null;
  return v;
}
async function dbDoc(id) { const d = await dbMeta(id); if (!d.fields) return null; const o = {}; Object.entries(d.fields).forEach(([k, x]) => o[k] = fsVal(x)); return o; }
async function clean() { await fetch('http://127.0.0.1:8080/emulator/v1/projects/' + PROJ + '/databases/(default)/documents', { method: 'DELETE' }) }
async function verifyEmail(page, email) {
  const r = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/' + AUTH_PROJ + '/accounts:query', { method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ returnUserInfo: true }) });
  const j = await r.json();
  const acc = (j.userInfo || []).find(a => a.email === email);
  await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/' + AUTH_PROJ + '/accounts:update', { method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ localId: acc.localId, emailVerified: true }) });
  return acc.localId;
}
// Dono gera o convite da meta aberta; convidado (já logado e confirmado) entra.
async function invite(owner, guest, guestEmail) {
  await owner.click('#invite-btn');
  await owner.waitForFunction(() => /convite-/.test(document.querySelector('#invite-link').value));
  const url = await owner.inputValue('#invite-link');
  await owner.waitForTimeout(800);
  const code = url.split('#convite-')[1];
  await guest.goto('about:blank');
  await guest.goto(EMU_URL + '#convite-' + code);
  await guest.waitForFunction(() => document.querySelector('#app').getAttribute('data-sync') === 'ok', null, { timeout: 15000 });
  await guest.waitForSelector('#invite-accept:visible, #inv-verify-check:visible', { timeout: 15000 });
  if (await guest.isVisible('#inv-verify-check')) await guest.click('#inv-verify-check');
  await guest.waitForSelector('#invite-accept:visible', { timeout: 15000 });
  await guest.click('#invite-accept');
  await guest.waitForTimeout(800);
  await guest.waitForSelector('#view-project:not([hidden])', { timeout: 15000 });
}
// Cria uma conta já confirmada (REST do Auth Emulator) e entra com ela no app.
async function account(page, email, name) {
  const r = await (await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'senha123456', returnSecureToken: true }) })).json();
  await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/' + AUTH_PROJ + '/accounts:update', { method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ localId: r.localId, emailVerified: true, displayName: name }) });
  await signIn(page, email);
  return r.localId;
}
module.exports = { account, verifyEmail, invite, playwright, PORT, PROJ, SITE, EMU_URL, newCtx, newPage, createGoal, txt, signUp, signIn, dbDoc, clean };
