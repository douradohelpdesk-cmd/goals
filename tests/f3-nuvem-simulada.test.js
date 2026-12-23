// Frente 3: modo conectado com o Auth do emulador e um Firestore de mentira (tests/mock-firestore.js).
// Confere o formato exato de cada gravação no Firestore (não confere as regras; para isso, tests/f3-firestore.test.js).
// Uso: /home/claude/tools/emu.sh <pasta> 30 && node tests/f3-nuvem-simulada.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { playwright, newPage } = require('./f3-helpers');
const SITE = 'http://127.0.0.1:5530';
const AUTH = 'http://127.0.0.1:9129';

async function signUp(email) {
  const r = await fetch(AUTH + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'segredo123', returnSecureToken: true }) });
  return (await r.json()).localId;
}
const sum = a => a.reduce((x, y) => x + y, 0);

(async () => {
  await fetch(AUTH + '/emulator/v1/projects/demo-goals/accounts', { method: 'DELETE' });
  const me = await signUp('ana@exemplo.com');
  const other = 'outrapessoa123';
  const browser = await playwright.chromium.launch();
  const page = await newPage(browser);
  await page.context().route(SITE + '/__sdk/firebase-firestore.js', r =>
    r.fulfill({ body: fs.readFileSync(path.join(__dirname, 'mock-firestore.js')), contentType: 'text/javascript' }));
  const now = Date.now();
  const day = 86400000;
  const d = n => new Date(now + n * day).toISOString().slice(0, 10);
  const seed = {
    ['usuarios/' + me]: { name: 'Ana' },
    ['usuarios/' + other]: { name: 'Beto' },
    'metas/casa': { v: 3, name: 'Casa', goal: 1000, start: d(-20), end: d(200), freq: 'weekly', values: [10, 20, 30, 40, 50, 60, 70, 80, 90, 550],
      marks: { 2: { t: now - 3 * day, by: me }, 5: { t: now - day, by: other } }, owner: me, members: [me, other], createdAt: 1 },
    'metas/dobeto': { v: 3, name: 'Do Beto na lixeira', goal: 100, start: d(-5), end: d(50), freq: 'daily', values: [50, 50], marks: {},
      owner: other, members: [other, me], createdAt: 2, deletedAt: now - day },
    'metas/velha': { v: 3, name: 'Velha', goal: 100, start: d(-5), end: d(50), freq: 'daily', values: [50, 50], marks: {}, owner: me, members: [me], createdAt: 3, deletedAt: now - 31 * day },
    'metas/recente': { v: 3, name: 'Recente', goal: 100, start: d(-5), end: d(50), freq: 'daily', values: [50, 50], marks: {}, owner: me, members: [me], createdAt: 4, deletedAt: now - 2 * day }
  };
  await page.addInitScript(s => { if (!window.__mockStore) window.__mockStore = s; window.__mockLog = []; }, seed);
  await page.goto(SITE + '/?emu=1&auth=9129&fs=8110');
  await page.fill('#login-email', 'ana@exemplo.com');
  await page.fill('#login-pass', 'segredo123');
  await page.click('#login-btn');
  await page.waitForSelector('#projects .pcard');
  await page.waitForTimeout(400);
  const logOf = () => page.evaluate(() => window.__mockLog.filter(x => x.path && x.path.startsWith('metas/')));
  const last = async () => (await logOf()).slice(-1)[0];

  // lixeira: apagou a velha, esconde a do Beto, mostra a recente
  assert.ok((await logOf()).some(x => x.op === 'delete' && x.path === 'metas/velha'), 'apaga de vez depois de 30 dias');
  assert.ok(!(await logOf()).some(x => x.op === 'delete' && x.path !== 'metas/velha'));
  const names = await page.$$eval('#projects .pcard-name', n => n.map(x => x.textContent));
  assert.deepStrictEqual(names, ['Casa']);
  const trash = await page.textContent('#f3-trash-list');
  assert.ok(trash.includes('Recente') && !trash.includes('Do Beto'), trash);

  // avulso
  await page.click('#projects .pcard');
  await page.click('#f3-extra-btn');
  await page.fill('#f3-x-value', '123,45');
  await page.click('#f3-x-save');
  let w = await last();
  assert.strictEqual(w.op, 'update');
  assert.ok(/^extras\.[a-z0-9]{10}$/.test(w.args[0]), w.args[0]);
  assert.deepStrictEqual(Object.keys(w.args[1]).sort(), ['by', 'note', 't', 'v']);
  assert.strictEqual(w.args[1].v, 123.45); assert.strictEqual(w.args[1].by, me); assert.strictEqual(w.args[1].note, '');
  assert.deepStrictEqual(w.args.slice(2), ['updatedAt', '<hora do servidor>']);
  const extraId = w.args[0].split('.')[1];

  // histórico com filtro por pessoa
  await page.click('#f3-history-btn');
  assert.ok(await page.isVisible('#f3-h-filter'));
  const chips = await page.$$eval('#f3-h-filter .chip', c => c.map(x => x.textContent));
  assert.deepStrictEqual(chips, ['Todos', 'Você', 'Beto']);
  await page.click('#f3-h-filter [data-who="' + other + '"]');
  assert.strictEqual(await page.$$eval('#f3-h-list li', l => l.length), 1);
  await page.click('#f3-h-filter [data-who=""]');
  assert.strictEqual(await page.$$eval('#f3-h-list li', l => l.length), 3);
  await page.keyboard.press('Escape');

  // ajustar: uma única gravação
  await page.click('#settings-project summary');
  await page.click('#f3-adjust-btn');
  await page.fill('#f3-a-goal', '3000');
  await page.click('#f3-a-freqs [data-freq="weekdays"]');
  const n0 = (await logOf()).length;
  await page.click('#f3-a-save');
  const ws = (await logOf()).slice(n0);
  assert.strictEqual(ws.length, 1, 'uma única gravação no ajuste');
  w = ws[0];
  assert.deepStrictEqual(Object.keys(w.args[0]).sort(), ['end', 'freq', 'goal', 'marks', 'payDay', 'updatedAt', 'values']);
  assert.strictEqual(w.args[0].goal, 3000);
  assert.strictEqual(w.args[0].freq, 'weekdays');
  assert.strictEqual(w.args[0].payDay, '<apagar>');
  assert.strictEqual(sum(w.args[0].values), 3000);
  const kept = Object.entries(w.args[0].marks).map(([k, m]) => w.args[0].values[k - 1] + ':' + m.by + ':' + typeof m.t).sort();
  assert.deepStrictEqual(kept, ['20:' + me + ':number', '50:' + other + ':number']);
  const doc = await page.evaluate(() => window.__mockStore['metas/casa']);
  assert.ok(doc.extras[extraId], 'o avulso continua depois do ajuste');

  // mensal grava payDay
  await page.click('#f3-adjust-btn');
  await page.click('#f3-a-freqs [data-freq="monthly"]');
  await page.selectOption('#f3-a-day', '28');
  await page.click('#f3-a-save');
  w = await last();
  assert.strictEqual(w.args[0].payDay, 28);

  // apagar o próprio avulso
  await page.click('#f3-history-btn');
  await page.click('#f3-h-list [data-del]');
  await page.click('#f3-h-list [data-del-yes]');
  w = await last();
  assert.deepStrictEqual(w.args, ['extras.' + extraId, '<apagar>', 'updatedAt', '<hora do servidor>']);
  await page.keyboard.press('Escape');

  // arquivar / desarquivar
  await page.click('#f3-archive-btn');
  w = await last();
  assert.strictEqual(w.args[0], 'archivedAt'); assert.strictEqual(typeof w.args[1], 'number');
  await page.waitForSelector('#f3-arch-box:not([hidden])');
  await page.click('#f3-arch-sum');
  await page.click('#f3-arch-list [data-unarchive]');
  w = await last();
  assert.deepStrictEqual(w.args.slice(0, 2), ['archivedAt', '<apagar>']);

  // lixeira: mandar, restaurar, apagar de vez
  await page.click('#projects .pcard');
  await page.click('#p-delete');
  await page.click('#p-delete-yes');
  w = await last();
  assert.strictEqual(w.path, 'metas/casa'); assert.strictEqual(w.args[0], 'deletedAt'); assert.strictEqual(typeof w.args[1], 'number');
  await page.waitForSelector('#f3-trash-box:not([hidden])');
  if (!(await page.$eval('#f3-trash-box', x => x.open))) await page.click('#f3-trash-sum');
  await page.click('#f3-trash-list li:has-text("Casa") [data-restore]');
  w = await last();
  assert.deepStrictEqual(w.args.slice(0, 2), ['deletedAt', '<apagar>']);
  await page.click('#f3-trash-list li:has-text("Recente") [data-purge]');
  await page.click('#f3-trash-list [data-purge-yes]');
  w = await last();
  assert.deepStrictEqual([w.op, w.path], ['delete', 'metas/recente']);

  // nenhuma gravação em metas de outra pessoa
  assert.ok(!(await logOf()).some(x => x.path === 'metas/dobeto'));
  assert.deepStrictEqual(page.errors.filter(e => !/Firestore|offline/.test(e)), []);
  console.log('nuvem simulada: ok (' + (await logOf()).length + ' gravações conferidas)');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
