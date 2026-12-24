// QA 5: lixeira, cópia de segurança, planilha e lembrete na agenda, no modo “só neste aparelho”.
// Uso: site no ar (/home/claude/tools/site.sh /home/claude/qa-5 5615) e
//   NODE_PATH=/home/claude/tools/node_modules node tests/qa-5-local.test.js
const PORT = 5615;
const SITE = 'http://127.0.0.1:' + PORT;
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { chromium } = require('playwright');
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'qa5-'));

async function newPage(browser, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 760 }, deviceScaleFactor: 1, timezoneId: 'America/Sao_Paulo',
    locale: 'pt-BR', acceptDownloads: true, colorScheme: opts.dark ? 'dark' : 'light' });
  await ctx.route(/fonts\.googleapis\.com|fonts\.gstatic\.com|www\.gstatic\.com/, r => r.abort());
  await ctx.route(u => u.origin === SITE && (u.pathname === '/' || u.pathname === '/index.html'), r => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')
      .replace(/<script id="app-config" type="application\/json">[\s\S]*?<\/script>/, '<script id="app-config" type="application/json">{}</script>');
    r.fulfill({ body: html, contentType: 'text/html; charset=utf-8' });
  });
  await ctx.route(SITE + '/sw.js', r => r.abort());
  await ctx.addInitScript(() => { const g = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return String(k).indexOf('goals-boas-vindas') === 0 ? '1' : g.call(this, k); }; });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(String(e)));
  return page;
}
const state = page => page.evaluate(() => JSON.parse(localStorage.getItem('desafio-projetos')));
async function setState(page, fn) {
  await page.evaluate(fn => { const s = JSON.parse(localStorage.getItem('desafio-projetos')); new Function('s', fn)(s); s.updatedAt = Date.now(); localStorage.setItem('desafio-projetos', JSON.stringify(s)); }, fn);
  await page.reload(); await page.waitForSelector('#new-btn');
}
async function createGoal(page, name, freq) {
  await page.click('#new-btn');
  await page.fill('#np-name', name);
  await page.click('#np-goals [data-goal="custom"]');
  await page.fill('#np-custom', '1000');
  await page.click('#np-ends [data-end="3m"]');
  await page.click('#np-freqs [data-freq="' + (freq || 'weekly') + '"]');
  await page.click('#np-create');
  await page.waitForSelector('#view-project:not([hidden])');
}
async function download(page, click) {
  const [d] = await Promise.all([page.waitForEvent('download'), click()]);
  const f = path.join(OUT, d.suggestedFilename());
  await d.saveAs(f);
  return { name: d.suggestedFilename(), buf: fs.readFileSync(f), file: f };
}
async function openSettings(page) { await page.waitForTimeout(400); if (!(await page.isVisible('#backup'))) await page.click('#settings-btn'); await page.waitForSelector('#backup', { state: 'visible' }); }
async function closeSettings(page) { if (await page.isVisible('#sheet-close')) await page.click('#sheet-close'); await page.waitForTimeout(400); }
let PAGE;
async function openProjSettings(page) { if (!(await page.$eval('#settings-project', d => d.open))) await page.click('#settings-project summary'); }
async function step(name, fn) { try { await fn(); console.log('ok  ', name); } catch (e) { console.log('FALHA', name, '\n   ', e.message.split('\n')[0]); process.exitCode = 1; if (PAGE) await closeSettings(PAGE).catch(() => {}); } }

(async () => {
  const browser = await chromium.launch();
  const page = await newPage(browser);
  PAGE = page;
  await page.goto(SITE + '/');
  await page.waitForSelector('#new-btn');

  await createGoal(page, 'Viagem à Bahia; “férias” 🎉', 'weekly');
  const tiles = await page.$$('#grid .tile');
  await tiles[0].click(); await tiles[2].click();
  await page.click('#f3-extra-btn');
  await page.fill('#f3-x-value', '12,50');
  await page.fill('#f3-x-note', 'troco; do "mercado"');
  await page.click('#f3-x-save');
  await page.waitForSelector('#f3-sheet', { state: 'hidden' });
  const pid = Object.keys((await state(page)).projects)[0];

  await step('CSV: colunas, BOM, ponto e vírgula, avulso com centavos e observação', async () => {
    await page.goto(SITE + '/'); await page.waitForSelector('#new-btn');
    await openSettings(page);
    const d = await download(page, () => page.click('#export-csv'));
    const t = d.buf.toString('utf8');
    console.log('      ' + JSON.stringify(t));
    assert.ok(t.charCodeAt(0) === 0xfeff, 'BOM');
    assert.ok(t.includes('\r\n'));
    const lines = t.slice(1).trim().split('\r\n');
    assert.ok(lines[0].split(';').length >= 5, lines[0]);
    assert.strictEqual(lines.length, 4, 'cabeçalho + 2 quadradinhos + 1 avulso');
    assert.ok(t.includes('12,50'), 'avulso com vírgula');
    assert.ok(t.includes('troco; do ""mercado""'), 'observação');
    await closeSettings(page);
  });

  let backup;
  await step('Cópia: baixar e conferir metas, marcações e avulsos', async () => {
    await openSettings(page);
    backup = await download(page, () => page.click('#backup'));
    const t = backup.buf.toString('utf8');
    const m = t.match(/<script id="app-state" type="application\/json">([\s\S]*?)<\/script>/);
    const s = JSON.parse(m[1]);
    const p = s.projects[pid];
    assert.ok(p && Object.keys(p.marks).length === 2 && Object.values(p.extras)[0].v === 12.5, JSON.stringify(p).slice(0, 200));
    assert.ok(/^goals-copia-\d{4}-\d\d-\d\d\.html$/.test(backup.name));
    await closeSettings(page);
  });

  await step('Cópia: o arquivo abre sozinho (file://) e mostra a meta', async () => {
    const ctx = await browser.newContext({ deviceScaleFactor: 1 });
    await ctx.route(/fonts\.googleapis\.com|fonts\.gstatic\.com|www\.gstatic\.com/, r => r.abort());
    const p2 = await ctx.newPage();
    const errs = []; p2.on('pageerror', e => errs.push(String(e)));
    await p2.goto('file://' + backup.file);
    await p2.waitForSelector('.pcard', { timeout: 8000 });
    const txt = await p2.textContent('#projects');
    assert.ok(txt.includes('Viagem'), txt);
    assert.deepStrictEqual(errs, []);
    await ctx.close();
  });

  await step('Lixeira: excluir manda para a lixeira (com confirmação)', async () => {
    await page.goto(SITE + '/#p-' + pid); await page.waitForSelector('#view-project:not([hidden])');
    await openProjSettings(page);
    await page.click('#p-delete');
    assert.ok(await page.isVisible('#p-delete-text'));
    await page.click('#p-delete-yes');
    await page.waitForSelector('#view-home:not([hidden])');
    const st = await state(page);
    assert.ok(st.projects[pid].deletedAt > 0);
    assert.ok(await page.isVisible('#f3-trash-box'));
    assert.ok((await page.textContent('#f3-trash-sum')).includes('(1)'));
    assert.strictEqual(await page.$$eval('#projects .pcard', a => a.length), 0, 'sumiu da lista');
  });

  await step('Lixeira: #p-<id> de meta na lixeira não abre', async () => {
    await page.goto(SITE + '/#p-' + pid); await page.waitForTimeout(500);
    assert.ok(await page.isVisible('#view-home'), 'deveria ficar no início');
    assert.ok(await page.isHidden('#view-project'));
  });

  await step('CSV não inclui meta da lixeira', async () => {
    await openSettings(page);
    let got = false; const on = () => { got = true; }; page.on('download', on);
    await page.click('#export-csv'); await page.waitForTimeout(800); page.off('download', on);
    assert.ok(!got, 'não deveria baixar planilha só com meta na lixeira');
    assert.ok(/Ainda não há depósitos/.test(await page.textContent('#toast')));
    await closeSettings(page);
  });

  await step('Lixeira: restaurar', async () => {
    await page.goto(SITE + '/'); await page.waitForSelector('#new-btn');
    await page.click('#f3-trash-sum');
    await page.click('[data-restore="' + pid + '"]');
    assert.strictEqual((await state(page)).projects[pid].deletedAt, 0);
    assert.ok(await page.isHidden('#f3-trash-box'), 'lixeira vazia some');
    assert.strictEqual(await page.$$eval('#projects .pcard', a => a.length), 1);
  });

  await step('Lixeira: apagar de vez pede confirmação', async () => {
    await page.goto(SITE + '/#p-' + pid); await page.waitForSelector('#view-project:not([hidden])');
    await openProjSettings(page); await page.click('#p-delete'); await page.click('#p-delete-yes');
    await page.waitForSelector('#view-home:not([hidden])');
    await page.click('#f3-trash-sum').catch(() => {});
    if (!(await page.isVisible('[data-purge="' + pid + '"]'))) await page.click('#f3-trash-sum');
    await page.click('[data-purge="' + pid + '"]');
    assert.ok((await state(page)).projects[pid], 'ainda não apagou');
    await page.click('[data-purge-no]');
    assert.ok((await state(page)).projects[pid]);
    await page.click('[data-purge="' + pid + '"]');
    await page.click('[data-purge-yes="' + pid + '"]');
    assert.ok(!(await state(page)).projects[pid], 'apagou');
    assert.ok(await page.isHidden('#f3-trash-box'));
  });

  await step('Cópia: restaurar no modo local substitui', async () => {
    await createGoal(page, 'Outra meta', 'daily');
    await page.goto(SITE + '/'); await page.waitForSelector('#new-btn');
    await openSettings(page);
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#restore')]);
    await fc.setFiles(backup.file);
    await page.waitForSelector('#restore-confirm:not([hidden])');
    console.log('      ' + await page.textContent('#restore-text'));
    await page.click('#restore-yes');
    await page.waitForTimeout(400);
    const st = await state(page);
    const names = Object.values(st.projects).map(p => p.name);
    assert.deepStrictEqual(names, ['Viagem à Bahia; “férias” 🎉']);
    assert.strictEqual(Object.keys(st.projects[pid].marks).length, 2);
    assert.strictEqual(Object.keys(st.projects[pid].extras).length, 1);
  });

  await step('Cópia: arquivo errado, corrompido e vazio', async () => {
    const bad = {
      'foto.jpg': Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x10]),
      'texto.txt': 'oi',
      'corrompido.html': backup.buf.toString('utf8').replace(/"projects":\{/, '"projects":{{'),
      'vazio.html': '',
    };
    for (const [n, c] of Object.entries(bad)) {
      const f = path.join(OUT, n); fs.writeFileSync(f, c);
      await openSettings(page).catch(() => {});
      const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#restore')]);
      await fc.setFiles(f);
      await page.waitForTimeout(400);
      const t = await page.textContent('#toast');
      assert.ok(/não é uma cópia/.test(t), n + ': ' + t);
      assert.ok(await page.isHidden('#restore-confirm'));
    }
    assert.strictEqual(Object.keys((await state(page)).projects).length, 1, 'nada mudou');
    await closeSettings(page);
  });

  await step('Cópia: versão 3.2 (sem campos novos) e 2.0', async () => {
    const st32 = { v: 2, updatedAt: Date.now() - 1e9, names: {}, projects: { abc123: { name: 'Da 3.2', goal: 300, start: '2026-01-01', end: '2027-01-01', freq: 'monthly', payDay: 10, values: [100, 100, 100], marks: { 1: 1767300000000 }, who: {}, createdAt: 1767200000000, owner: '', members: [], fromV2: false } } };
    const f = path.join(OUT, 'goals-copia-32.html');
    fs.writeFileSync(f, '<html><script id="app-state" type="application/json">' + JSON.stringify(st32) + '</script></html>');
    await openSettings(page);
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#restore')]);
    await fc.setFiles(f);
    await page.waitForSelector('#restore-confirm:not([hidden])');
    await page.click('#restore-yes');
    await page.waitForTimeout(300);
    const st = await state(page);
    assert.ok(st.projects.abc123 && st.projects.abc123.payDay === 10 && Object.keys(st.projects.abc123.marks).length === 1, JSON.stringify(st.projects));
    assert.deepStrictEqual(page.errors, []);
  });

  await step('Cópia sem nenhuma meta: aviso próprio', async () => {
    const f = path.join(OUT, 'goals-copia-vazia.html');
    fs.writeFileSync(f, '<script id="app-state" type="application/json">{"v":2,"projects":{},"names":{},"updatedAt":1}</script>');
    await openSettings(page);
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#restore')]);
    await fc.setFiles(f);
    await page.waitForTimeout(400);
    assert.ok(/não tem nenhuma meta/.test(await page.textContent('#toast')), await page.textContent('#toast'));
    await closeSettings(page);
  });

  await step('Lembrete: meta sem mais dias de depósito até a data final', async () => {
    await setState(page, "var t=new Date(); var y=t.getFullYear()+'-'+String(t.getMonth()+1).padStart(2,'0')+'-'+String(t.getDate()).padStart(2,'0'); var a=new Date(t.getTime()-60*86400000); s.projects.sem1={name:'Semanal',goal:100,start:a.toISOString().slice(0,10),end:y,freq:'weekly',values:[50,50],marks:{},who:{},createdAt:9};");
    await page.goto(SITE + '/#p-sem1'); await page.waitForSelector('#view-project:not([hidden])');
    await openProjSettings(page);
    await page.click('#f3-ics-btn');
    const t = await page.textContent('#toast');
    assert.ok(/Não há mais dias de depósito/.test(t), t);
    await page.goto(SITE + '/'); await page.waitForSelector('#new-btn');
  });

  await step('Lixeira: apagar automático depois de 30 dias (local)', async () => {
    await setState(page, "s.projects.abc123.deletedAt = Date.now() - 31*86400000; s.projects.novo1 = JSON.parse(JSON.stringify(s.projects.abc123)); s.projects.novo1.name='Recente'; s.projects.novo1.deletedAt = Date.now() - 29*86400000;");
    await page.waitForTimeout(300);
    const st = await state(page);
    assert.ok(!st.projects.abc123, 'velha apagada');
    assert.ok(st.projects.novo1, 'recente fica');
    const sub = await page.textContent('#f3-trash-list');
    console.log('      ' + sub);
  });

  await step('Lixeira: muitas metas (40)', async () => {
    await setState(page, "for (var i=0;i<40;i++){ var p=JSON.parse(JSON.stringify(s.projects.novo1)); p.name='Meta '+i; p.deletedAt=Date.now()-i*3600000; s.projects['m'+i]=p; }");
    assert.ok((await page.textContent('#f3-trash-sum')).includes('(41)'));
    const w = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(w <= 360, 'sem rolagem lateral: ' + w);
  });

  await browser.close();
  console.log('arquivos em', OUT);
})();
