// QA 4: “Ajustar valor e prazo” clicando no app, no modo sem Firebase (só neste aparelho).
// Uso: /home/claude/tools/site.sh /home/claude/qa-4 5614 && NODE_PATH=/home/claude/tools/node_modules node tests/qa-4-ajuste-local.test.js
const assert = require('assert');
const U = require('./qa-4-util');

const DAY = 86400000;
function meta(over) {
  return Object.assign({ name: 'Teste', goal: 1000, start: U.plus(-10), end: U.plus(60), freq: 'weekly', values: [10, 20, 30, 40, 50, 60, 70, 80, 90, 550],
    marks: {}, who: {}, createdAt: 1, owner: '', members: [], payDay: 0, extras: {}, roles: {}, quotas: {}, archivedAt: 0, deletedAt: 0 }, over);
}
function stateOf(projects) { return { v: 2, names: {}, updatedAt: 1, projects }; }
async function load(page) { return page.evaluate(() => JSON.parse(localStorage.getItem('desafio-projetos'))); }
function markedList(p) { return Object.keys(p.marks).map(k => p.values[k - 1] + '|' + p.marks[k]).sort(); }

async function openAdjust(page) {
  if (!(await page.$eval('#settings-project', d => d.open))) await page.click('#settings-project summary');
  await page.click('#f3-adjust-btn');
  await page.waitForSelector('#f3-sheet.open');
  await page.waitForSelector('#f3-a-goal');
}
async function setInputs(page, o) {
  if (o.goal !== undefined) await page.fill('#f3-a-goal', String(o.goal));
  if (o.end) await page.fill('#f3-a-end', o.end);
  if (o.freq) await page.click('#f3-a-freqs [data-freq="' + o.freq + '"]');
  if (o.day) await page.selectOption('#f3-a-day', String(o.day));
  await page.waitForTimeout(50);
}
async function preview(page) { return U.txt(await page.textContent('#f3-a-preview')); }
async function saveDisabled(page) { return page.$eval('#f3-a-save', b => b.disabled); }

(async () => {
  const browser = await U.playwright.chromium.launch();
  let ok = 0;
  const T = Date.now();
  const projects = {
    a: meta({ marks: { 2: T - 3 * DAY, 5: T - DAY }, extras: { x1: { v: 12.5, t: T - 2 * DAY, by: '', note: '' } } }),
    fut: meta({ name: 'Futura', start: U.plus(10), end: U.plus(100), marks: {} }),
    full: meta({ name: 'Cheia', marks: { 1: T - 9, 2: T - 8, 3: T - 7, 4: T - 6, 5: T - 5, 6: T - 4, 7: T - 3, 8: T - 2, 9: T - 1, 10: T } }),
    seq: meta({ name: 'Seq', freq: 'seq', goal: 55, values: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], marks: { 3: T - 5, 10: T } }),
    mon: meta({ name: 'Mensal', freq: 'monthly', payDay: 10, values: [100, 200, 300, 400], goal: 1000, end: U.plus(120), marks: { 1: T - 5 } })
  };
  projects.ex = meta({ name: 'Avulsos', marks: { 2: T - 5 }, extras: { e1: { v: 30, t: T - 4, by: '', note: '' } } });
  // meta com 1995 quadradinhos marcados (para o limite de 2000)
  const big = []; const bigMarks = {};
  for (let i = 1; i <= 1995; i++) { big.push(1); bigMarks[i] = T - i; }
  projects.big = meta({ name: 'Grande', freq: 'daily', goal: 1995 + 5, values: big.concat([1, 1, 1, 1, 1]), marks: bigMarks, end: U.plus(30) });

  const page = await U.newPage(browser, { local: true, state: stateOf(projects) });
  await page.goto(U.SITE + '/#p-a');
  await page.waitForSelector('#view-project:not([hidden])');

  // 1. aumentar: prévia igual ao resultado, marcados mantidos, soma exata
  let before = (await load(page)).projects.a;
  await openAdjust(page);
  assert.ok(await saveDisabled(page), 'sem mudança, salvar desligado');
  await setInputs(page, { goal: '2.000' });
  let pv = await preview(page);
  const m = /Ficam (\d+) quadradinhos: 2 já marcados \(R\$ 70\) e (\d+) novos/.exec(pv);
  assert.ok(m, pv);
  assert.ok(/depósitos avulsos \(R\$ 12,50\)/.test(pv), pv);
  await page.click('#f3-a-save');
  await page.waitForSelector('#f3-sheet', { state: 'hidden' });
  let after = (await load(page)).projects.a;
  assert.strictEqual(U.sum(after.values), 2000);
  assert.strictEqual(after.goal, 2000);
  assert.strictEqual(after.values.length, Number(m[1]), 'prévia = resultado');
  assert.deepStrictEqual(markedList(after), markedList(before));
  assert.deepStrictEqual(after.extras, before.extras);
  ok++;

  // 2. diminuir até o mínimo (guardado 82,50 => mínimo 83)
  await openAdjust(page);
  await setInputs(page, { goal: '82' });
  assert.ok(/já guardou R\$ 82,50.*pelo menos R\$ 83/.test(await preview(page)), await preview(page));
  assert.ok(await saveDisabled(page));
  await setInputs(page, { goal: '83' });
  assert.ok(!(await saveDisabled(page)), await preview(page));
  await page.click('#f3-a-save');
  await page.waitForSelector('#f3-sheet', { state: 'hidden' });
  after = (await load(page)).projects.a;
  assert.strictEqual(U.sum(after.values), 83);
  assert.deepStrictEqual(markedList(after), markedList(before));
  ok++;

  // 3. datas: passado, hoje, mais de 5 anos
  await openAdjust(page);
  await setInputs(page, { goal: '500', end: U.plus(-1) });
  assert.ok(/hoje ou depois/.test(await preview(page)), await preview(page));
  await setInputs(page, { end: U.plus(365 * 5 + 5) });
  assert.ok(/5 anos/.test(await preview(page)), await preview(page));
  await setInputs(page, { end: U.plus(0), freq: 'daily' });
  pv = await preview(page);
  assert.ok(/e 1 novo/.test(pv), pv);
  await page.click('#f3-a-save');
  await page.waitForSelector('#f3-sheet', { state: 'hidden' });
  after = (await load(page)).projects.a;
  assert.strictEqual(after.end, U.plus(0));
  assert.strictEqual(after.values.length, 3);
  assert.strictEqual(U.sum(after.values), 500);
  assert.deepStrictEqual(markedList(after), markedList(before));
  ok++;

  // 4. mudar para mensal, trocar o dia
  await openAdjust(page);
  await setInputs(page, { end: U.plus(200), freq: 'monthly', day: 5 });
  pv = await preview(page);
  assert.ok(/todo dia 5/.test(pv), pv);
  await page.click('#f3-a-save');
  await page.waitForSelector('#f3-sheet', { state: 'hidden' });
  after = (await load(page)).projects.a;
  assert.strictEqual(after.freq, 'monthly');
  assert.strictEqual(after.payDay, 5);
  assert.deepStrictEqual(markedList(after), markedList(before));
  // só o dia muda
  await openAdjust(page);
  await setInputs(page, { day: 20 });
  assert.ok(!(await saveDisabled(page)), 'trocar só o dia deve permitir salvar');
  await page.click('#f3-a-save');
  await page.waitForSelector('#f3-sheet', { state: 'hidden' });
  after = (await load(page)).projects.a;
  assert.strictEqual(after.payDay, 20);
  ok++;

  // 5. meta que ainda não começou
  await page.goto(U.SITE + '/#p-fut');
  await page.waitForSelector('#view-project:not([hidden])');
  await openAdjust(page);
  assert.strictEqual(await page.$eval('#f3-a-end', i => i.min), U.plus(10));
  await setInputs(page, { goal: '3000', end: U.plus(5) });
  assert.ok(/depois do início/.test(await preview(page)), await preview(page));
  await setInputs(page, { end: U.plus(100), freq: 'weekly' });
  pv = await preview(page);
  await page.click('#f3-a-save');
  await page.waitForSelector('#f3-sheet', { state: 'hidden' });
  after = (await load(page)).projects.fut;
  assert.strictEqual(U.sum(after.values), 3000);
  assert.strictEqual(after.values.length, 13, 'semanal de 91 dias = 13 depósitos: ' + after.values.length + ' / ' + pv);
  ok++;

  // 6. meta concluída: aumentar
  await page.goto(U.SITE + '/#p-full');
  await page.waitForSelector('#view-project:not([hidden])');
  if (await page.isVisible('#f3-party')) await page.click('#f3-party-ok');
  before = (await load(page)).projects.full;
  await openAdjust(page);
  await setInputs(page, { goal: '1500' });
  await page.click('#f3-a-save');
  await page.waitForSelector('#f3-sheet', { state: 'hidden' });
  after = (await load(page)).projects.full;
  assert.strictEqual(U.sum(after.values), 1500);
  assert.deepStrictEqual(markedList(after), markedList(before));
  assert.ok(await page.isHidden('#f3-badge'), 'deixa de estar concluída');
  // voltar ao valor guardado: concluída de novo, sem quadradinhos novos
  await openAdjust(page);
  await setInputs(page, { goal: '1000' });
  assert.ok(/a meta fica concluída/.test(await preview(page)), await preview(page));
  await page.click('#f3-a-save');
  await page.waitForSelector('#f3-sheet', { state: 'hidden' });
  after = (await load(page)).projects.full;
  assert.strictEqual(after.values.length, 10);
  assert.strictEqual(Object.keys(after.marks).length, 10);
  ok++;

  // 7. meta em sequência: aumentar e trocar para semanal
  await page.goto(U.SITE + '/#p-seq');
  await page.waitForSelector('#view-project:not([hidden])');
  before = (await load(page)).projects.seq;
  await openAdjust(page);
  await setInputs(page, { goal: '100' });
  await page.click('#f3-a-save');
  await page.waitForSelector('#f3-sheet', { state: 'hidden' });
  after = (await load(page)).projects.seq;
  assert.strictEqual(U.sum(after.values), 100);
  assert.deepStrictEqual(markedList(after), markedList(before));
  ok++;

  // 8. limite de 2000 quadradinhos
  await page.goto(U.SITE + '/#p-big');
  await page.waitForSelector('#view-project:not([hidden])');
  if (await page.isVisible('#f3-party')) await page.click('#f3-party-ok');
  before = (await load(page)).projects.big;
  await openAdjust(page);
  await setInputs(page, { goal: '50000', end: U.plus(365), freq: 'daily' });
  pv = await preview(page);
  await page.click('#f3-a-save');
  await page.waitForSelector('#f3-sheet', { state: 'hidden' });
  after = (await load(page)).projects.big;
  assert.ok(after.values.length <= 2000, 'até 2000: ' + after.values.length);
  assert.strictEqual(U.sum(after.values), 50000);
  assert.deepStrictEqual(markedList(after), markedList(before));
  await openAdjust(page);
  await setInputs(page, { goal: '60000', freq: 'seq' });
  assert.ok(/demais|máximo/.test(await preview(page)), await preview(page));
  assert.ok(await saveDisabled(page));
  await page.click('#f3-a-cancel');
  ok++;

  // 9. mensal: trocar o dia na meta mensal existente
  await page.goto(U.SITE + '/#p-mon');
  await page.waitForSelector('#view-project:not([hidden])');
  before = (await load(page)).projects.mon;
  await openAdjust(page);
  assert.strictEqual(await page.$eval('#f3-a-day', s => s.value), '10');
  await setInputs(page, { day: 25 });
  await page.click('#f3-a-save');
  await page.waitForSelector('#f3-sheet', { state: 'hidden' });
  after = (await load(page)).projects.mon;
  assert.strictEqual(after.payDay, 25);
  assert.strictEqual(U.sum(after.values), 1000);
  assert.deepStrictEqual(markedList(after), markedList(before));
  ok++;

  // 10. diminuir até o guardado com avulsos: a prévia diz que fica concluída
  await page.goto(U.SITE + '/#p-ex');
  await page.waitForSelector('#view-project:not([hidden])');
  await openAdjust(page);
  await setInputs(page, { goal: '50' });
  assert.ok(/Com os depósitos avulsos, você já chegou a R\$ 50: a meta fica concluída/.test(await preview(page)), await preview(page));
  await page.click('#f3-a-save');
  await page.waitForSelector('#f3-sheet', { state: 'hidden' });
  assert.ok(await page.isVisible('#f3-badge'), 'selo Concluída');
  ok++;

  assert.deepStrictEqual(page.errors, []);
  console.log('ajuste (sem Firebase): ' + ok + ' grupos passaram');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
