// Ajudantes dos testes do agente de QA 2 (criação de metas e cálculos). Emuladores e site já no ar.
const fs = require('fs');
const path = require('path');
const playwright = require('playwright');

const PORT = 5612;
const PROJ = 'demo-q2';
const SITE = 'http://127.0.0.1:' + PORT;
const EMU_URL = SITE + '/?emu=1&auth=9099&fs=8080&proj=' + PROJ;

// Contexto com fuso de São Paulo, sem boas-vindas. opts.local: app sem Firebase. opts.time: relógio falso.
async function newPage(browser, opts = {}) {
  const ctx = await browser.newContext({
    viewport: { width: opts.width || 390, height: 844 }, deviceScaleFactor: 1,
    timezoneId: opts.tz || 'America/Sao_Paulo', locale: 'pt-BR', colorScheme: opts.dark ? 'dark' : 'light'
  });
  await ctx.route(/fonts\.googleapis\.com|fonts\.gstatic\.com|www\.gstatic\.com/, r => r.abort());
  if (opts.local) {
    await ctx.route(u => u.origin === SITE && (u.pathname === '/' || u.pathname === '/index.html'), async r => {
      const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')
        .replace(/<script id="app-config" type="application\/json">[\s\S]*?<\/script>/, '<script id="app-config" type="application/json">{}</script>');
      r.fulfill({ body: html, contentType: 'text/html; charset=utf-8' });
    });
    await ctx.route(SITE + '/sw.js', r => r.abort());
  }
  await ctx.addInitScript(() => { const g = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return String(k).indexOf('goals-boas-vindas') === 0 ? '1' : g.call(this, k); }; });
  if (opts.seed) await ctx.addInitScript(s => { if (!localStorage.getItem('desafio-projetos')) localStorage.setItem('desafio-projetos', s); }, JSON.stringify(opts.seed));
  const page = await ctx.newPage();
  if (opts.time) await page.clock.install({ time: opts.time });
  page.errors = [];
  page.on('pageerror', e => page.errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_FAILED|fetching the script|net::/.test(m.text())) page.errors.push(m.text()); });
  return page;
}

// Cálculo independente (não usa o código do app). Datas como [ano, mês(1-12), dia].
function D(y, m, d) { return new Date(Date.UTC(y, m - 1, d)); }
function addD(d, n) { return new Date(d.getTime() + n * 86400000); }
function iso(d) { return d.toISOString().slice(0, 10); }
function fromIso(s) { const [y, m, d] = s.split('-').map(Number); return D(y, m, d); }
function br(s) { const [y, m, d] = s.split('-'); return d + '/' + m + '/' + y; }
function expectedCount(freq, start, end, day) {
  const s = fromIso(start), e = fromIso(end);
  if (freq === 'monthly') {
    let n = 0;
    for (let y = s.getUTCFullYear(), mo = s.getUTCMonth(); ; mo++) {
      const d = new Date(Date.UTC(y, mo, day));
      if (d > e) break;
      if (d >= s) n++;
    }
    return Math.max(1, n);
  }
  let days = 0, wd = 0;
  for (let d = s; d <= e; d = addD(d, 1)) { days++; const w = d.getUTCDay(); if (w !== 0 && w !== 6) wd++; }
  if (freq === 'daily') return days;
  if (freq === 'weekdays') return Math.max(1, wd);
  if (freq === 'weekly') return Math.ceil(days / 7);
  return null;
}
function addMonthsIso(start, n) { // mesmo dia n meses depois, menos um dia (prazo de “3 meses”)
  const s = fromIso(start);
  let r = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + n, s.getUTCDate()));
  if (r.getUTCDate() !== s.getUTCDate()) r = new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth(), 0));
  return iso(addD(r, -1));
}
function checkValues(values, goal, label) {
  const errs = [];
  const sum = values.reduce((a, b) => a + b, 0);
  if (sum !== goal) errs.push(label + ': soma ' + sum + ' ≠ ' + goal);
  if (values.some(v => !Number.isInteger(v) || v < 1)) errs.push(label + ': valor não inteiro ou menor que 1');
  for (let i = 1; i < values.length; i++) if (values[i] < values[i - 1]) { errs.push(label + ': não crescente'); break; }
  if (values.length > 2000) errs.push(label + ': mais de 2000');
  return errs;
}
function brl(v) { return 'R$ ' + Math.round(v).toLocaleString('pt-BR'); }

module.exports = { playwright, PORT, PROJ, SITE, EMU_URL, newPage, D, iso, fromIso, addD, br, expectedCount, addMonthsIso, checkValues, brl };
