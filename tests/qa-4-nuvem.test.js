// QA 4: ajustar a meta, depósito avulso e histórico no modo conectado (Auth + Firestore Emulator), com três pessoas.
// Ana cria a meta, Bia pode marcar, Caio só acompanha. Confere o que foi gravado no banco.
// Uso: regras carregadas (/home/claude/tools/regras.sh tests/../firestore.rules demo-q4), site em 5614, e:
//   NODE_PATH=/home/claude/tools/node_modules node tests/qa-4-nuvem.test.js
const assert = require('assert');
const U = require('./qa-4-util');

const DAY = 86400000;
function marksOf(d, names) {
  return Object.keys(d.marks).map(k => d.values[k - 1] + '|' + d.marks[k].t + '|' + (names[d.marks[k].by] || d.marks[k].by || '')).sort();
}
async function openProject(page, id) {
  await page.goto(U.APP + '#p-' + id);
  await page.waitForSelector('#view-project:not([hidden])');
  await page.waitForFunction(() => document.querySelector('#app').getAttribute('data-sync') === 'ok', null, { timeout: 20000 });
}
async function openAdjust(page) {
  if (!(await page.$eval('#settings-project', d => d.open))) await page.click('#settings-project summary');
  await page.click('#f3-adjust-btn');
  await page.waitForSelector('#f3-a-goal');
}
async function addExtra(page, value, note) {
  await page.click('#f3-extra-btn');
  await page.waitForSelector('#f3-sheet.open #f3-x-value');
  await page.fill('#f3-x-value', value);
  if (note) await page.fill('#f3-x-note', note);
  await page.click('#f3-x-save');
}
async function waitDb(fn, what) {
  for (let i = 0; i < 40; i++) { const d = await U.getDoc('metas/' + what); if (fn(d)) return d; await new Promise(r => setTimeout(r, 250)); }
  throw new Error('banco não chegou ao estado esperado: ' + what);
}

(async () => {
  const A = await U.signUp('q4-ana@exemplo.com', 'Ana');
  const B = await U.signUp('q4-bia@exemplo.com', 'Bia');
  const C = await U.signUp('q4-caio@exemplo.com', 'Caio');
  const D = await U.signUp('q4-davi@exemplo.com', 'Davi'); // saiu da meta
  const names = { [A]: 'A', [B]: 'B', [C]: 'C', [D]: 'D' };
  const T = Date.now();
  const id = 'qa4n' + T.toString(36);
  await U.putDoc('metas/' + id, { v: 3, name: 'Casa', goal: 1000, start: U.plus(-10), end: U.plus(60), freq: 'weekly', values: [10, 20, 30, 40, 50, 60, 70, 80, 90, 550],
    marks: { 2: { t: T - DAY, by: B }, 5: { t: T - 3600000, by: A }, 7: { t: T - 2 * DAY, by: D }, 1: { t: T - 3 * DAY } }, owner: A, members: [A, B, C], roles: { [C]: 'view' }, createdAt: T,
    extras: { saiu1: { v: 5.25, t: T - 7200000, by: D, note: 'de quem saiu' } } });
  let ok = 0;
  const browser = await U.playwright.chromium.launch();
  const pa = await U.newPage(browser);
  const pb = await U.newPage(browser);
  await U.login(pa, 'q4-ana@exemplo.com');
  await U.login(pb, 'q4-bia@exemplo.com');
  await openProject(pa, id);
  await openProject(pb, id);

  // 1. Ajuste pela dona; a Bia vê na hora e não tem o botão
  assert.strictEqual(await pb.$eval('#f3-adjust-btn', x => x.hidden), true, 'Bia não vê “Ajustar”');
  await pb.click('#draw');
  await pb.waitForSelector('#grid .tile.pick');
  let before = await U.getDoc('metas/' + id);
  await openAdjust(pa);
  await pa.fill('#f3-a-goal', '2000');
  await pa.waitForTimeout(100);
  const pv = U.txt(await pa.textContent('#f3-a-preview'));
  const n = Number(/Ficam (\d+) quadradinhos/.exec(pv)[1]);
  await pa.click('#f3-a-save');
  await pa.waitForSelector('#f3-sheet', { state: 'hidden' });
  let d = await waitDb(x => x.goal === 2000, id);
  assert.strictEqual(U.sum(d.values), 2000);
  assert.strictEqual(d.values.length, n, 'prévia = resultado');
  assert.deepStrictEqual(marksOf(d, names), marksOf(before, names), 'marcações mantidas com valor, data e quem marcou');
  assert.deepStrictEqual(d.extras, before.extras);
  await pb.waitForFunction(n => document.querySelectorAll('#grid .tile').length === n, n, { timeout: 10000 });
  assert.ok(U.txt(await pb.textContent('#total-of')).includes('R$ 2.000'));
  assert.strictEqual(await pb.$$eval('#grid .tile.pick', l => l.length), 0, 'sorteio da Bia apontava para a posição antiga');
  assert.strictEqual(await pb.textContent('#draw-result'), '');
  ok++;

  // 2. Avulso com centavos e emoji (Bia); total e “Em <mês>” com centavos
  await addExtra(pb, '12,50', '😀'.repeat(30));
  d = await waitDb(x => Object.keys(x.extras || {}).length === 2, id);
  const bx = Object.entries(d.extras).find(([, x]) => x.by === B);
  assert.strictEqual(bx[1].v, 12.5);
  assert.strictEqual(bx[1].note, '😀'.repeat(30));
  assert.strictEqual(await pb.evaluate(() => document.querySelector('#app').getAttribute('data-sync')), 'ok', 'gravação aceita pelas regras');
  // total = 10 + 20 + 50 + 70 (marcados) + 5,25 + 12,50 = 167,75; no mês: 50 (hoje) + 20 (ontem, se no mesmo mês) + avulsos de hoje
  await pa.waitForFunction(() => document.querySelector('#total').textContent.includes('167,75'), null, { timeout: 10000 });
  assert.ok(/,\d\d/.test(U.txt(await pa.textContent('#s1-value'))), 'Em <mês> com centavos');
  ok++;

  // 3. Toque duplo no salvar: só um avulso
  await pb.click('#f3-extra-btn');
  await pb.waitForSelector('#f3-sheet.open #f3-x-value');
  await pb.fill('#f3-x-value', '7');
  await pb.evaluate(() => { const b = document.querySelector('#f3-x-save'); b.click(); b.click(); });
  d = await waitDb(x => Object.keys(x.extras || {}).length >= 3, id);
  await pb.waitForTimeout(800);
  d = await U.getDoc('metas/' + id);
  assert.strictEqual(Object.values(d.extras).filter(x => x.v === 7).length, 1, 'toque duplo não duplica');
  ok++;

  // 4. Histórico: ordem, quem fez, filtro, soma, quem saiu
  await pa.click('#f3-history-btn');
  await pa.waitForSelector('#f3-h-list li');
  await pa.waitForFunction(() => /Davi/.test(document.querySelector('#f3-h-filter').textContent), null, { timeout: 10000 });
  const chips = await pa.$$eval('#f3-h-filter .chip', l => l.map(x => x.textContent));
  assert.deepStrictEqual(chips, ['Todos', 'Você', 'Bia', 'Caio', 'Davi']);
  const items = (await pa.$$eval('#f3-h-list li', l => l.map(x => x.textContent))).map(U.txt);
  assert.strictEqual(items.length, 7);
  assert.ok(items[0].startsWith('R$ 7') && items[0].includes('Bia'), items[0]);
  assert.ok(items[items.length - 2].startsWith('R$ 70') && items[items.length - 2].includes('Davi'), items[items.length - 2]);
  assert.ok(items[items.length - 1].startsWith('R$ 10') && !items[items.length - 1].includes('·'), 'sem registro de quem fez: ' + items[items.length - 1]);
  await pa.click('#f3-h-filter .chip:has-text("Bia")');
  assert.strictEqual(U.txt(await pa.textContent('#f3-h-sum')), '3 depósitos de Bia, somando R$ 39,50.');
  await pa.click('#f3-h-filter .chip:has-text("Davi")');
  assert.strictEqual(U.txt(await pa.textContent('#f3-h-sum')), '2 depósitos de Davi, somando R$ 75,25.');
  // a dona apaga o avulso de quem saiu
  await pa.click('#f3-h-list [data-del]');
  await pa.click('#f3-h-list [data-del-yes]');
  d = await waitDb(x => !x.extras.saiu1, id);
  await pa.click('#f3-sheet-close');
  ok++;

  // 5. Bia só apaga o que ela lançou (tela e regras)
  await pb.click('#f3-history-btn');
  await pb.waitForSelector('#f3-h-list li');
  const dels = await pb.$$eval('#f3-h-list [data-del]', l => l.length);
  assert.strictEqual(dels, 2, 'Bia vê “Apagar” só nos dois avulsos dela');
  await pb.click('#f3-sheet-close');
  await addExtra(pa, '100', 'da Ana');
  d = await waitDb(x => Object.values(x.extras).some(e => e.by === A), id);
  const aId = Object.keys(d.extras).find(k => d.extras[k].by === A);
  const tb = await U.idToken('q4-bia@exemplo.com');
  assert.strictEqual(await U.patchAs(tb, 'metas/' + id, {}, ['extras.' + aId]), 403, 'Bia não apaga avulso da Ana');
  const tc = await U.idToken('q4-caio@exemplo.com');
  assert.strictEqual(await U.patchAs(tc, 'metas/' + id, { extras: { caio1: { v: 10, t: Date.now(), by: C } } }, ['extras.caio1']), 403, 'Caio (só acompanha) não lança');
  assert.strictEqual(await U.patchAs(tb, 'metas/' + id, { goal: 5 }, ['goal']), 403, 'Bia não ajusta a meta');
  ok++;

  // 6. Caio só acompanha: botão desligado
  const pc = await U.newPage(browser);
  await U.login(pc, 'q4-caio@exemplo.com');
  await openProject(pc, id);
  assert.strictEqual(await pc.$eval('#f3-extra-btn', x => x.disabled), true);
  assert.strictEqual(await pc.$eval('#f3-adjust-btn', x => x.hidden), true);
  await pc.context().close();
  ok++;

  // 7. Dona sem internet não ajusta (senão apagaria marcações feitas enquanto isso)
  await pa.context().setOffline(true);
  await pa.waitForTimeout(1500);
  await openAdjust(pa);
  await pa.fill('#f3-a-goal', '3000');
  await pa.waitForTimeout(100);
  await pa.click('#f3-a-save');
  await pa.waitForTimeout(300);
  assert.ok(/Sem conexão/.test(U.txt(await pa.textContent('#f3-a-preview'))), U.txt(await pa.textContent('#f3-a-preview')));
  await pb.click('#grid .tile:not(.on)');
  await pa.context().setOffline(false);
  await pa.waitForFunction(() => document.querySelector('#app').getAttribute('data-sync') === 'ok', null, { timeout: 30000 });
  d = await waitDb(x => Object.keys(x.marks).length === 5, id);
  // de volta à internet: o ajuste grava em transação, mantendo a marcação nova da Bia
  before = d;
  await pa.waitForTimeout(500);
  await pa.fill('#f3-a-goal', '3001');
  await pa.waitForTimeout(100);
  await pa.click('#f3-a-save');
  await pa.waitForSelector('#f3-sheet', { state: 'hidden' });
  d = await waitDb(x => x.goal === 3001, id);
  assert.strictEqual(U.sum(d.values), 3001);
  assert.deepStrictEqual(marksOf(d, names), marksOf(before, names));
  ok++;

  assert.deepStrictEqual(pa.errors, []);
  assert.deepStrictEqual(pb.errors, []);
  console.log('nuvem: ' + ok + ' grupos passaram');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
