// Agente 10: percorre as telas do modo “só neste aparelho” em várias larguras, claro e escuro,
// procurando rolagem lateral, texto cortado, botões fora da tela, alvos pequenos, textos e axe-core.
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-10-visual-local.test.js [shots-dir] [larguras] [telas]
const fs = require('fs');
const U = require('./qa-10-util');

const SHOTS = process.argv[2] || '';
const WIDTHS = (process.argv[3] || '320,360,390,768,1280').split(',').map(Number);
const ONLY = process.argv[4] ? process.argv[4].split(',') : null;

function ramp(n, total) { // valores crescentes que somam total
  const out = []; let s = 0;
  for (let i = 1; i <= n; i++) { const v = i === n ? total - s : Math.round(total * i / (n * (n + 1) / 2)); out.push(v); s += v; }
  return out;
}
const now = Date.now();
const vA = ramp(60, 10000);
const marksA = {}; for (let i = 1; i <= 20; i++) marksA[i * 2] = now - i * 86400000;
const vB = ramp(12, 1200);
const marksB = {}; vB.forEach((v, i) => { marksB[i + 1] = now - i * 3600000; });
const STATE = { v: 2, names: {}, updatedAt: now, projects: {
  a: { name: 'Viagem de férias para o Nordeste', goal: 10000, start: U.ymd(U.addDays(-40)), end: U.ymd(U.addDays(320)), freq: 'weekly', values: vA, marks: marksA, createdAt: now - 50 * 86400000,
    extras: { x1: { v: 1234.56, t: now - 7200000, by: '', note: 'troco do mercado' } } },
  b: { name: 'Reserva', goal: 1200, start: U.ymd(U.addDays(-90)), end: U.ymd(U.addDays(30)), freq: 'monthly', payDay: 5, values: vB, marks: marksB, createdAt: now - 40 * 86400000 },
  c: { name: 'Carro novo', goal: 1000000, start: U.ymd(U.addDays(-10)), end: U.ymd(U.addDays(1500)), freq: 'daily', values: ramp(1500, 1000000), marks: { 1500: now }, createdAt: now - 30 * 86400000 },
  d: { name: 'Meta antiga arquivada', goal: 500, start: U.ymd(U.addDays(-400)), end: U.ymd(U.addDays(-30)), freq: 'seq', values: ramp(10, 500), marks: {}, createdAt: now - 20 * 86400000, archivedAt: now - 86400000 },
  e: { name: 'Meta na lixeira', goal: 800, start: U.ymd(U.addDays(-10)), end: U.ymd(U.addDays(100)), freq: 'daily', values: ramp(20, 800), marks: {}, createdAt: now - 10 * 86400000, deletedAt: now - 3600000 }
} };

const SCREENS = {
  'vazio': { state: { v: 2, projects: {}, names: {}, updatedAt: now }, url: '' },
  'boas-vindas': { state: { v: 2, projects: {}, names: {}, updatedAt: now }, url: '', welcome: true },
  'novo': { url: '#novo', act: async (p) => { await p.click('[data-goal="custom"]'); await p.fill('#np-custom', '2.000'); await p.click('[data-freq="monthly"]'); } },
  'inicio': { url: '', act: async (p) => { await p.evaluate(() => document.querySelectorAll('.f3-home-panel').forEach((d) => { d.open = true; })); } },
  'meta': { url: '#p-a' },
  'meta-milhao': { url: '#p-c' },
  'concluida': { url: '#p-b', act: async (p) => { await p.evaluate(() => { const b = document.getElementById('f3-party'); if (b && !b.hidden) document.getElementById('f3-party-ok').click(); }); } },
  'festa': { url: '#p-b', act: async (p) => { await p.evaluate(() => { const b = document.getElementById('f3-done-party'); b && b.click(); }); await p.waitForTimeout(300); } },
  'ajustes-meta': { url: '#p-a', act: async (p) => { await p.evaluate(() => { document.querySelectorAll('details.panel').forEach((d) => { d.open = true; }); }); await p.click('#p-delete'); } },
  'painel-ajustes': { url: '', act: async (p) => { await p.click('#settings-btn'); await p.waitForTimeout(400); } },
  'historico': { url: '#p-a', act: async (p) => { await p.click('#f3-history-btn'); await p.waitForTimeout(400); } },
  'avulso': { url: '#p-a', act: async (p) => { await p.click('#f3-extra-btn'); await p.fill('#f3-x-value', 'abc'); await p.click('#f3-x-save'); await p.waitForTimeout(400); } },
  'ajustar': { url: '#p-a', act: async (p) => { await p.evaluate(() => { document.querySelectorAll('details.panel').forEach((d) => { d.open = true; }); }); await p.click('#f3-adjust-btn'); await p.waitForTimeout(400); } },
  'arquivada': { url: '#p-d' }
};

(async () => {
  const browser = await U.launch();
  const report = {};
  try {
    for (const name of Object.keys(SCREENS)) {
      if (ONLY && ONLY.indexOf(name) === -1) continue;
      const s = SCREENS[name];
      for (const dark of [false, true]) {
        for (const w of WIDTHS) {
          const c = await U.ctx(browser, { width: w, dark, local: true, state: s.state || STATE, skipWelcome: !s.welcome });
          const page = await c.newPage();
          const errs = [];
          page.on('pageerror', (e) => errs.push('ERRO JS: ' + e.message));
          await page.goto(U.BASE + 'local.html' + (s.url || ''));
          await page.waitForTimeout(500);
          if (s.act) { try { await s.act(page); } catch (e) { errs.push('ação falhou: ' + e.message.split('\n')[0]); } }
          await page.waitForTimeout(250);
          const probs = errs.concat(await U.layoutCheck(page));
          if (!dark && w === 360) probs.push(...(await U.textCheck(page)));
          if (w === 360) probs.push(...(await U.axe(page)).map((x) => 'axe: ' + x));
          const key = name + (dark ? ' escuro' : ' claro');
          probs.forEach((x) => { (report[x] = report[x] || []).push(key + ' ' + w); });
          if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.evaluate(() => { document.querySelectorAll('.sheet.open').forEach((el) => { el.style.maxHeight = 'none'; el.style.position = 'absolute'; el.style.top = (window.scrollY + 40) + 'px'; el.style.bottom = 'auto'; }); });
            await page.screenshot({ path: SHOTS + '/' + name + '-' + (dark ? 'esc' : 'cla') + '-' + w + '.png', fullPage: true }); }
          await c.close();
        }
      }
    }
  } finally { await browser.close(); }
  const keys = Object.keys(report);
  keys.forEach((k) => { const v = report[k]; console.log('- ' + k + '\n    em: ' + (v.length > 6 ? v.slice(0, 6).join('; ') + ' …(+' + (v.length - 6) + ')' : v.join('; '))); });
  console.log(keys.length ? keys.length + ' achados' : 'nenhum problema');
})();
