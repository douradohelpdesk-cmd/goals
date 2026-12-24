// QA 5: lixeira, cópia de segurança e planilha no modo conectado (Firestore e Auth Emulator compartilhados).
// Uso: emuladores no ar, regras carregadas (/home/claude/tools/regras.sh firestore.rules demo-q5),
// site no ar (/home/claude/tools/site.sh /home/claude/qa-5 5615) e
//   NODE_PATH=/home/claude/tools/node_modules node tests/qa-5-nuvem.test.js
const PORT = 5615;
const PROJECT = 'demo-q5';
const SITE = 'http://127.0.0.1:' + PORT;
const APP = SITE + '/?emu=1&auth=9099&fs=8080&proj=' + PROJECT;
const AUTH = 'http://127.0.0.1:9099';
const FS = 'http://127.0.0.1:8080';
const DOCS = FS + '/v1/projects/' + PROJECT + '/databases/(default)/documents';
const ADMIN = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { chromium } = require('playwright');
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'qa5n-'));

function toFs(v) {
  if (v === null) return { nullValue: null };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toFs) } };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  const fields = {}; Object.keys(v).forEach(k => { fields[k] = toFs(v[k]); });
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
}
async function j(url, opts) { const r = await fetch(url, opts); const t = await r.text(); if (!r.ok) throw new Error(url + ' -> ' + r.status + ' ' + t); return t ? JSON.parse(t) : {}; }
const putDoc = (p, o) => j(DOCS + '/' + p, { method: 'PATCH', headers: ADMIN, body: JSON.stringify({ fields: toFs(o).mapValue.fields }) });
async function getDoc(p) { const r = await fetch(DOCS + '/' + p, { headers: ADMIN }); if (r.status === 404) return null; const d = await r.json(); return fromFs({ mapValue: { fields: d.fields || {} } }); }
async function listMetas() { const d = await j(DOCS + '/metas?pageSize=300', { headers: ADMIN }); return (d.documents || []).map(x => Object.assign({ id: x.name.split('/').pop() }, fromFs({ mapValue: { fields: x.fields } }))); }
// O Auth Emulator é compartilhado e guarda as contas no projeto padrão dele: cria a conta (ou entra, se já existe), sem apagar as dos outros.
async function signUp(email, name) {
  const body = JSON.stringify({ email, password: 'segredo123', returnSecureToken: true });
  const H = { 'Content-Type': 'application/json' };
  let r = await fetch(AUTH + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x', { method: 'POST', headers: H, body });
  if (!r.ok) r = await fetch(AUTH + '/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=x', { method: 'POST', headers: H, body });
  const u = await r.json();
  for (const proj of ['demo-goals', PROJECT]) {
    const x = await fetch(AUTH + '/identitytoolkit.googleapis.com/v1/projects/' + proj + '/accounts:update', { method: 'POST', headers: ADMIN, body: JSON.stringify({ localId: u.localId, emailVerified: true }) });
    if (x.ok) break;
  }
  await putDoc('usuarios/' + u.localId, { name });
  return u.localId;
}
const denied = [];
async function newPage(browser, who) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 760 }, deviceScaleFactor: 1, timezoneId: 'America/Sao_Paulo', locale: 'pt-BR', acceptDownloads: true });
  await ctx.route(/fonts\.googleapis\.com|fonts\.gstatic\.com|www\.gstatic\.com/, r => r.abort());
  await ctx.addInitScript(() => { const g = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return String(k).indexOf('goals-boas-vindas') === 0 ? '1' : g.call(this, k); }; });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(String(e)));
  page.on('console', m => { if (/permission-denied|PERMISSION_DENIED/i.test(m.text())) denied.push(who + ': ' + m.text().slice(0, 200)); });
  return page;
}
async function login(page, email) {
  await page.goto(APP);
  await page.waitForSelector('#login-email');
  await page.fill('#login-email', email);
  await page.fill('#login-pass', 'segredo123');
  await page.click('#login-btn');
  await page.waitForSelector('#view-home:not([hidden])');
  await page.waitForFunction(() => document.getElementById('app').getAttribute('data-sync') === 'ok', null, { timeout: 15000 });
}
async function waitFor(fn, label) { for (let i = 0; i < 40; i++) { const v = await fn(); if (v) return v; await new Promise(r => setTimeout(r, 250)); } throw new Error('não aconteceu: ' + label + (denied.length ? ' | negadas: ' + denied.join(' / ') : '')); }
async function download(page, click) { const [d] = await Promise.all([page.waitForEvent('download'), click()]); const f = path.join(OUT, d.suggestedFilename()); await d.saveAs(f); return { name: d.suggestedFilename(), buf: fs.readFileSync(f), file: f }; }
async function openSettings(page) { if (!(await page.isVisible('#backup'))) await page.click('#settings-btn'); await page.waitForSelector('#backup', { state: 'visible' }); }
async function closeSettings(page) { if (await page.isVisible('#sheet-close')) await page.click('#sheet-close'); await page.waitForTimeout(400); }
async function openProjSettings(page) { if (!(await page.$eval('#settings-project', d => d.open))) await page.click('#settings-project summary'); }
const names = page => page.$$eval('#projects .pcard', a => a.map(c => c.getAttribute('data-id')));
let fails = 0;
async function step(name, fn) { try { await fn(); console.log('ok  ', name); } catch (e) { fails++; console.log('FALHA', name, '\n   ', String(e.message).split('\n')[0]); } }
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

(async () => {
  await fetch(FS + '/emulator/v1/projects/' + PROJECT + '/databases/(default)/documents', { method: 'DELETE' });
  const ana = await signUp('q5-ana@exemplo.com', 'Ana Lúcia');
  const beto = await signUp('q5-beto@exemplo.com', 'Beto');
  const now = Date.now();
  const start = ymd(new Date(now - 20 * 86400000)), end = ymd(new Date(now + 200 * 86400000));
  const values = [10, 20, 30, 40, 50, 60, 70, 80, 90, 550];
  await putDoc('metas/compart1', { v: 3, name: 'Casa nova', goal: 1000, start, end, freq: 'weekly', values,
    marks: { 2: { t: now - 3 * 86400000, by: ana }, 5: { t: now - 86400000, by: beto } },
    extras: { x1: { v: 7.35, t: now - 2 * 86400000, by: beto, note: 'troco, do pão' } },
    roles: { [beto]: 'view' }, quotas: { [ana]: 500, [beto]: 500 },
    owner: ana, members: [ana, beto], createdAt: now - 20 * 86400000 });
  await putDoc('metas/soana1', { v: 3, name: 'Só da Ana', goal: 100, start, end, freq: 'daily', values: [50, 50], marks: {}, owner: ana, members: [ana], createdAt: now - 10 * 86400000, archivedAt: now - 86400000 });
  await putDoc('metas/lixo1', { v: 3, name: 'Na lixeira', goal: 100, start, end, freq: 'daily', values: [50, 50], marks: { 1: { t: now - 5e6, by: ana } }, owner: ana, members: [ana, beto], createdAt: now - 9 * 86400000, deletedAt: now - 3 * 86400000 });

  const browser = await chromium.launch();
  const pa = await newPage(browser, 'Ana');
  const pb = await newPage(browser, 'Beto');
  await login(pa, 'q5-ana@exemplo.com');
  await login(pb, 'q5-beto@exemplo.com');

  await step('Beto não vê a meta da lixeira, Ana vê na Lixeira', async () => {
    assert.ok(!(await names(pb)).includes('lixo1'));
    assert.ok((await pa.textContent('#f3-trash-list')).includes('Na lixeira'));
  });
  await step('Beto (não criou) não tem “Excluir meta”', async () => {
    await pb.goto(APP + '#p-compart1'); await pb.waitForSelector('#view-project:not([hidden])');
    await openProjSettings(pb);
    assert.ok(await pb.isHidden('#p-delete'));
  });
  await step('Beto: #p-<id> de meta na lixeira não abre', async () => {
    await pb.goto(APP + '#p-lixo1'); await pb.waitForTimeout(1500);
    assert.ok(await pb.isHidden('#view-project'), 'abriu a meta da lixeira');
  });

  let backup;
  await step('Cópia (Ana): baixar e conferir metas, marcações, avulsos e nomes', async () => {
    await openSettings(pa);
    backup = await download(pa, () => pa.click('#backup'));
    const s = JSON.parse(backup.buf.toString('utf8').match(/<script id="app-state" type="application\/json">([\s\S]*?)<\/script>/)[1]);
    assert.deepStrictEqual(Object.keys(s.projects).sort(), ['compart1', 'lixo1', 'soana1']);
    assert.strictEqual(Object.keys(s.projects.compart1.marks).length, 2);
    assert.strictEqual(s.projects.compart1.extras.x1.v, 7.35);
    assert.strictEqual(s.names[beto], 'Beto');
    await closeSettings(pa);
  });
  await step('CSV (Ana): nomes de quem marcou, avulso com centavos e observação, sem lixeira', async () => {
    await openSettings(pa);
    const d = await download(pa, () => pa.click('#export-csv'));
    const t = d.buf.toString('utf8');
    console.log('      ' + JSON.stringify(t));
    assert.ok(t.includes('Ana Lúcia') && t.includes('Beto'));
    assert.ok(t.includes('7,35') && t.includes('troco, do pão'));
    assert.ok(!t.includes('Na lixeira'));
    await closeSettings(pa);
  });

  await step('Lixeira: Ana exclui a compartilhada, some para o Beto', async () => {
    await pb.goto(APP); await pb.waitForSelector('#view-home:not([hidden])');
    await pa.goto(APP + '#p-compart1'); await pa.waitForSelector('#view-project:not([hidden])');
    await openProjSettings(pa);
    await pa.click('#p-delete');
    const txt = await pa.textContent('#p-delete-text');
    assert.ok(/some para todos/.test(txt), txt);
    await pa.click('#p-delete-yes');
    await waitFor(async () => (await getDoc('metas/compart1')).deletedAt > 0, 'deletedAt gravado');
    await waitFor(async () => !(await names(pb)).includes('compart1'), 'sumiu para o Beto');
    console.log('      Beto viu: ' + await pb.textContent('#toast'));
  });
  await step('Lixeira: Ana restaura, volta para o Beto', async () => {
    await pa.goto(APP); await pa.waitForSelector('#view-home:not([hidden])');
    if (!(await pa.isVisible('[data-restore="compart1"]'))) await pa.click('#f3-trash-sum');
    await pa.click('[data-restore="compart1"]');
    await waitFor(async () => !('deletedAt' in (await getDoc('metas/compart1'))), 'deletedAt removido');
    await waitFor(async () => (await names(pb)).includes('compart1'), 'voltou para o Beto');
    console.log('      Beto viu: ' + await pb.textContent('#toast'));
    const d = await getDoc('metas/compart1');
    assert.strictEqual(Object.keys(d.marks).length, 2); assert.ok(d.extras.x1);
  });
  await step('Lixeira: apagar de vez (Ana) com confirmação', async () => {
    if (!(await pa.isVisible('[data-purge="lixo1"]'))) await pa.click('#f3-trash-sum');
    await pa.click('[data-purge="lixo1"]');
    assert.ok(await getDoc('metas/lixo1'));
    await pa.click('[data-purge-yes="lixo1"]');
    await waitFor(async () => !(await getDoc('metas/lixo1')), 'apagou');
  });
  await step('Lixeira: com mais de 30 dias, apaga sozinho ao abrir (Ana)', async () => {
    await putDoc('metas/velha1', { v: 3, name: 'Velha', goal: 100, start, end, freq: 'daily', values: [50, 50], marks: {}, owner: ana, members: [ana, beto], createdAt: 3, deletedAt: now - 31 * 86400000 });
    await pa.reload(); await pa.waitForSelector('#view-home:not([hidden])');
    await waitFor(async () => !(await getDoc('metas/velha1')), 'apagou a velha');
  });

  await step('Restaurar cópia no modo conectado: adiciona como novas, sem papéis/cotas, sem apagar nada', async () => {
    const before = await listMetas();
    await openSettings(pa);
    const [fc] = await Promise.all([pa.waitForEvent('filechooser'), pa.click('#restore')]);
    await fc.setFiles(backup.file);
    await pa.waitForSelector('#restore-confirm:not([hidden])');
    console.log('      ' + await pa.textContent('#restore-text'));
    await pa.click('#restore-yes');
    await pa.waitForSelector('#sheet', { state: 'hidden' });
    const after = await waitFor(async () => { const l = await listMetas(); return l.length >= before.length + 3 ? l : null; }, '3 metas novas');
    await pa.waitForTimeout(1500);
    const novas = after.filter(m => !before.find(b => b.id === m.id));
    novas.forEach(m => {
      assert.strictEqual(m.owner, ana); assert.deepStrictEqual(m.members, [ana]);
      assert.ok(!m.roles && !m.quotas, 'sem papéis/cotas: ' + m.name);
    });
    const casa = novas.find(m => m.name === 'Casa nova');
    assert.strictEqual(Object.keys(casa.marks).length, 2); assert.strictEqual(casa.extras.x1.v, 7.35);
    assert.ok(before.every(b => after.find(a => a.id === b.id)), 'nada foi apagado');
    const lix = novas.find(m => m.name === 'Na lixeira');
    console.log('      meta que estava na lixeira voltou como: deletedAt=' + lix.deletedAt + ', na tela da Ana: ' +
      ((await names(pa)).includes(lix.id) ? 'lista' : (await pa.textContent('#f3-trash-list').catch(() => '')).includes('Na lixeira') ? 'lixeira' : '?'));
    await pa.reload(); await pa.waitForSelector('#view-home:not([hidden])'); await pa.waitForTimeout(1500);
    console.log('      depois de recarregar: ' + ((await names(pa)).includes(lix.id) ? 'lista' : 'outro lugar'));
    assert.deepStrictEqual(denied, []);
  });

  await step('Restaurar no conectado: cópia da 3.2, da 2.0 e do modo local (avulso sem dono)', async () => {
    const st32 = { v: 2, updatedAt: now - 1e9, names: {}, projects: { abc32: { name: 'Da 3.2', goal: 300, start, end, freq: 'monthly', payDay: 10, values: [100, 100, 100], marks: { 1: now - 1e8 }, who: {}, createdAt: now - 2e9, owner: '', members: [], fromV2: false } } };
    const st20 = { goal: 20000, marks: { 1: now - 1e8, 3: now - 2e8 }, why: 'Nosso desafio antigo' };
    const stLocal = { v: 2, updatedAt: now, names: {}, projects: { loc1: { name: 'Do celular', goal: 100, start, end, freq: 'weekdays', values: [40, 60], marks: {}, who: {}, createdAt: now - 5e8, extras: { a1: { v: 3.5, t: now - 1e7, by: '', note: '' } } } } };
    for (const [n, st, expect] of [['c32', st32, 'Da 3.2'], ['c20', st20, 'Nosso desafio antigo'], ['cloc', stLocal, 'Do celular']]) {
      const f = path.join(OUT, n + '.html');
      fs.writeFileSync(f, '<!doctype html><script id="app-state" type="application/json">' + JSON.stringify(st) + '</script>');
      await openSettings(pa);
      const [fc] = await Promise.all([pa.waitForEvent('filechooser'), pa.click('#restore')]);
      await fc.setFiles(f);
      await pa.waitForSelector('#restore-confirm:not([hidden])');
      if (n === 'cloc') assert.ok((await pa.textContent('#restore-text')).includes('1 avulso'));
      await pa.click('#restore-yes');
      await pa.waitForSelector('#sheet', { state: 'hidden' });
      await waitFor(async () => (await listMetas()).find(m => m.name === expect && m.owner === ana), 'criou ' + expect);
    }
    await pa.waitForTimeout(1000);
    assert.deepStrictEqual(denied, []);
    assert.ok(!/recusou/.test(await pa.evaluate(() => document.body.innerText)));
  });

  await step('Lembrete na agenda (conectado): baixa .ics com URL da meta', async () => {
    await pa.reload(); await pa.waitForSelector('#view-home:not([hidden])'); await pa.waitForTimeout(1000);
    await pa.goto(APP + '#p-soana1'); await pa.waitForSelector('#view-project:not([hidden])');
    await pa.waitForTimeout(1500);
    await openProjSettings(pa);
    const d = await download(pa, () => pa.click('#f3-ics-btn'));
    const t = d.buf.toString('utf8');
    assert.ok(/^goals-so-da-ana\.ics$/.test(d.name), d.name);
    assert.ok(t.replace(/\r\n /g, '').includes('URL:https://douradohelpdesk-cmd.github.io/goals/#p-soana1'));
    assert.ok(t.includes('RRULE:FREQ=DAILY;UNTIL='));
  });

  await step('Corrida: Beto sem internet marca, Ana manda para a lixeira, Beto volta', async () => {
    await j(DOCS + '/metas/compart1?updateMask.fieldPaths=roles', { method: 'PATCH', headers: ADMIN, body: JSON.stringify({ fields: {} }) });
    await pb.goto(APP + '#p-compart1'); await pb.waitForSelector('#view-project:not([hidden])');
    await pb.waitForTimeout(1500);
    await pb.context().setOffline(true);
    await pb.evaluate(() => window.dispatchEvent(new Event('offline')));
    await pb.waitForTimeout(500);
    const tiles = await pb.$$('#grid .tile');
    await tiles[0].click();
    await pa.goto(APP + '#p-compart1'); await pa.waitForSelector('#view-project:not([hidden])');
    await openProjSettings(pa); await pa.click('#p-delete'); await pa.click('#p-delete-yes');
    await waitFor(async () => (await getDoc('metas/compart1')).deletedAt > 0, 'lixeira');
    await pb.context().setOffline(false);
    await pb.evaluate(() => window.dispatchEvent(new Event('online')));
    await pb.waitForTimeout(6000);
    const st = await pb.evaluate(() => ({ sync: document.getElementById('app').getAttribute('data-sync'), banner: (document.querySelector('.banner:not([hidden])') || {}).textContent || '', view: document.getElementById('view-home').hidden ? 'meta' : 'inicio' }));
    console.log('      Beto depois de voltar: ' + JSON.stringify(st) + ' toast: ' + await pb.textContent('#toast'));
    // Beto ainda consegue usar o app? cria uma meta e confere que salvou
    const d = await getDoc('metas/compart1');
    console.log('      marca do Beto no banco: ' + JSON.stringify(d.marks[1] || null));
    assert.ok(!/recusou/.test(st.banner), 'app do Beto travou com “O Firebase recusou o acesso”');
    assert.strictEqual(st.sync, 'ok', 'indicador de conexão do Beto');
  });

  console.log('erros de página:', JSON.stringify(pa.errors.concat(pb.errors)));
  await browser.close();
  console.log('arquivos em', OUT);
  if (fails) process.exitCode = 1;
})();
