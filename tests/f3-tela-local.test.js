// Frente 3: fluxo na tela, app sem Firebase (modo “só neste aparelho”).
// Uso: suba o servidor (/home/claude/tools/emu.sh <pasta> 30) e rode: node tests/f3-tela-local.test.js [--fotos]
const assert = require('assert');
const fs = require('fs');
const { playwright, SITE, newPage, fonts } = require('./f3-helpers');
const SHOTS = process.argv.includes('--fotos') ? '/tmp/f3-fotos' : '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

async function shot(page, name) {
  if (!SHOTS) return;
  await fonts(page);
  await page.waitForTimeout(400);
  await page.screenshot({ path: SHOTS + '/' + name + '.png' });
}
function state(page) { return page.evaluate(() => JSON.parse(localStorage.getItem('desafio-projetos'))); }
function onlyProject(st) { const ids = Object.keys(st.projects); return st.projects[ids[0]]; }
async function openSettings(page) { if (!(await page.$eval('#settings-project', d => d.open))) await page.click('#settings-project summary'); }
async function txt(page, sel) { return (await page.textContent(sel)).replace(/\u00a0/g, ' '); }
const sum = a => a.reduce((x, y) => x + y, 0);

async function createGoal(page, name, goalChip, freq) {
  await page.click('#new-btn');
  await page.fill('#np-name', name);
  if (typeof goalChip === 'number') {
    await page.click('#np-goals [data-goal="custom"]');
    await page.fill('#np-custom', String(goalChip));
  } else await page.click('#np-goals [data-goal="' + goalChip + '"]');
  await page.click('#np-ends [data-end="3m"]');
  await page.click('#np-freqs [data-freq="' + freq + '"]');
  await page.click('#np-create');
  await page.waitForSelector('#view-project:not([hidden])');
}

async function run(dark) {
  const browser = await playwright.chromium.launch();
  const page = await newPage(browser, { local: true, dark });
  const sfx = dark ? '-escuro' : '-claro';
  await page.goto(SITE + '/');
  await page.waitForSelector('#new-btn');

  // --- criar meta e marcar 3 quadradinhos ---
  await createGoal(page, 'Viagem', '5000', 'weekly');
  const tiles = await page.$$('#grid .tile');
  for (const i of [0, 3, tiles.length - 1]) await tiles[i].click();
  let p = onlyProject(await state(page));
  assert.strictEqual(Object.keys(p.marks).length, 3);
  const markedVals = Object.keys(p.marks).map(k => p.values[k - 1]).sort((a, b) => a - b);
  const markedTimes = Object.keys(p.marks).map(k => p.marks[k]).sort();

  // --- depósito avulso com centavos ---
  await page.click('#f3-extra-btn');
  await page.waitForSelector('#f3-sheet.open');
  await page.fill('#f3-x-value', 'abc');
  await page.click('#f3-x-save');
  assert.ok(await page.isVisible('#f3-x-msg'));
  await page.fill('#f3-x-value', '12,50');
  await page.fill('#f3-x-note', 'troco do mercado');
  await shot(page, 'avulso' + sfx);
  await page.click('#f3-x-save');
  await page.waitForSelector('#f3-sheet', { state: 'hidden' });
  p = onlyProject(await state(page));
  const ex = Object.values(p.extras);
  assert.strictEqual(ex.length, 1);
  assert.strictEqual(ex[0].v, 12.5);
  assert.strictEqual(ex[0].note, 'troco do mercado');
  const savedTiles = sum(markedVals);
  // total da tela inclui o avulso, com os centavos
  const totalTxt = await txt(page, '#total');
  assert.ok(totalTxt.replace(/\D/g, '') === (savedTiles + 12.5).toFixed(2).replace('.', ''), totalTxt + ' vs ' + (savedTiles + 12.5));
  assert.strictEqual((await txt(page, '#s1-value')).replace(/\D/g, ''), (savedTiles + 12.5).toFixed(2).replace('.', ''), 'Em <mês> inclui o avulso');

  // --- histórico ---
  await page.click('#f3-history-btn');
  await page.waitForSelector('#f3-sheet.open');
  const items = await page.$$eval('#f3-h-list li', lis => lis.map(li => li.textContent.replace(/\u00a0/g, ' ')));
  assert.strictEqual(items.length, 4);
  assert.ok(items[0].includes('R$ 12,50') && items[0].includes('avulso') && items[0].includes('troco do mercado'), 'mais recente primeiro: ' + items[0]);
  assert.ok(await page.isHidden('#f3-h-filter'), 'sem filtro por pessoa fora de meta compartilhada');
  await shot(page, 'historico' + sfx);
  // apagar o avulso pelo histórico
  await page.click('#f3-h-list [data-del]');
  await page.click('#f3-h-list [data-del-yes]');
  assert.strictEqual(await page.$$eval('#f3-h-list li', l => l.length), 3);
  assert.strictEqual(Object.keys(onlyProject(await state(page)).extras).length, 0);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#f3-sheet', { state: 'hidden' });

  // --- ajustar a meta ---
  await openSettings(page);
  assert.ok(!(await txt(page, '#p-plan')).includes('crie uma meta nova'));
  await page.click('#f3-adjust-btn');
  await page.waitForSelector('#f3-sheet.open');
  assert.ok(await page.isDisabled('#f3-a-save'), 'sem mudança, salvar fica desligado');
  await page.fill('#f3-a-goal', '10');
  assert.ok(await page.isDisabled('#f3-a-save'));
  assert.ok((await txt(page, '#f3-a-preview')).includes('já guardou'), 'bloqueia valor menor que o guardado');
  await page.fill('#f3-a-goal', '7.500');
  await page.click('#f3-a-freqs [data-freq="monthly"]');
  await page.selectOption('#f3-a-day', '5');
  const prev = await txt(page, '#f3-a-preview');
  assert.ok(/3 já marcados/.test(prev) && /por mês/.test(prev), prev);
  assert.ok(await page.isEnabled('#f3-a-save'));
  await shot(page, 'ajustar' + sfx);
  await page.click('#f3-a-save');
  await page.waitForSelector('#f3-sheet', { state: 'hidden' });
  p = onlyProject(await state(page));
  assert.strictEqual(p.goal, 7500);
  assert.strictEqual(sum(p.values), 7500);
  assert.strictEqual(p.freq, 'monthly');
  assert.strictEqual(p.payDay, 5);
  assert.deepStrictEqual(Object.keys(p.marks).map(k => p.values[k - 1]).sort((a, b) => a - b), markedVals);
  assert.deepStrictEqual(Object.keys(p.marks).map(k => p.marks[k]).sort(), markedTimes);
  assert.strictEqual(await page.$$eval('#grid .tile', t => t.length), p.values.length, 'cartela redesenhada');
  assert.strictEqual(await page.$$eval('#grid .tile.on', t => t.length), 3);
  const labels = await page.$$eval('#grid .tile', t => t.map(x => Number(x.textContent.replace(/\./g, ''))));
  assert.deepStrictEqual(labels, p.values);
  await shot(page, 'meta' + sfx);

  // --- lembrete na agenda ---
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#f3-ics-btn')]);
  assert.strictEqual(dl.suggestedFilename(), 'goals-viagem.ics');
  const icsTxt = fs.readFileSync(await dl.path(), 'utf8');
  assert.ok(icsTxt.includes('RRULE:FREQ=MONTHLY;BYMONTHDAY=5;UNTIL=' + p.end.replace(/-/g, '')));
  assert.ok(icsTxt.includes('\r\n') && !/[^\r]\n/.test(icsTxt));
  if (SHOTS) fs.writeFileSync(SHOTS + '/lembrete.ics', icsTxt);

  // --- concluir: meta pequena, marcar tudo ---
  await page.click('#back');
  await page.waitForSelector('#view-home:not([hidden])');
  await createGoal(page, 'Presente', 30, 'seq');
  const n = await page.$$eval('#grid .tile', t => t.length);
  for (let i = 0; i < n; i++) await page.click('#grid .tile >> nth=' + i);
  await page.waitForSelector('#f3-party:not([hidden])');
  assert.ok((await txt(page, '#f3-party-text')).includes('R$ 30'));
  await shot(page, 'comemoracao' + sfx);
  await page.click('#f3-party-ok');
  assert.ok(await page.isHidden('#f3-party'));
  assert.ok(await page.isVisible('#f3-badge'));
  assert.ok(await page.isVisible('#f3-done'));
  assert.ok(await page.isHidden('#draw'), 'sem sortear quando a cartela está completa');
  await shot(page, 'concluida' + sfx);
  // desmarcar e marcar de novo: não comemora outra vez; recarregar também não
  await page.click('#grid .tile >> nth=0');
  await page.waitForTimeout(600); // dois toques seguidos no mesmo lugar contam como toque duplo (ignorado)
  await page.click('#grid .tile >> nth=0');
  await page.waitForTimeout(200);
  assert.ok(await page.isHidden('#f3-party'));
  await page.reload();
  await page.waitForSelector('#view-project:not([hidden])');
  await page.waitForTimeout(200);
  assert.ok(await page.isHidden('#f3-party'), 'uma vez por meta e por aparelho');

  // --- tela inicial: selo, arquivar, resumo sem arquivadas ---
  await page.click('#back');
  await page.waitForSelector('#projects .pcard');
  const cards = await page.$$eval('#projects .pcard', c => c.map(x => x.textContent));
  assert.ok(cards.some(t => t.includes('Presente') && t.includes('Concluída')), JSON.stringify(cards));
  await shot(page, 'inicio' + sfx);
  const heroBefore = await txt(page, '#h-sub');
  assert.ok(heroBefore.includes('2 metas'));
  await page.click('#projects .pcard:has-text("Presente")');
  await page.click('#f3-done-archive');
  await page.waitForSelector('#view-home:not([hidden])');
  assert.ok((await txt(page, '#h-sub')).includes('1 meta,'), 'arquivada sai do resumo');
  assert.ok(await page.isVisible('#f3-arch-box'));
  assert.ok((await txt(page, '#f3-arch-sum')).includes('(1)'));
  assert.strictEqual(await page.$$eval('#projects .pcard', c => c.length), 1);

  // --- lixeira ---
  await page.click('#projects .pcard');
  await openSettings(page);
  await page.click('#p-delete');
  assert.ok((await txt(page, '#p-delete-text')).includes('lixeira'));
  await page.click('#p-delete-yes');
  await page.waitForSelector('#view-home:not([hidden])');
  assert.ok(await page.isVisible('#f3-trash-box'));
  let st = await state(page);
  const trashed = Object.values(st.projects).find(x => x.name === 'Viagem');
  assert.ok(trashed.deletedAt > 0);
  assert.ok(await page.isVisible('#empty-home') || await page.isVisible('#first-goal'));
  await page.click('#f3-arch-sum');
  await page.click('#f3-trash-sum');
  await shot(page, 'arquivadas-lixeira' + sfx);
  // meta na lixeira não abre pelo endereço
  const vid = Object.keys(st.projects).find(k => st.projects[k].name === 'Viagem');
  await page.evaluate(id => { location.hash = 'p-' + id; }, vid);
  await page.waitForTimeout(150);
  assert.ok(await page.isVisible('#view-home'));
  await page.evaluate(() => { location.hash = ''; });
  await page.waitForTimeout(100);
  await page.click('#f3-trash-list [data-restore]');
  assert.strictEqual(await page.$$eval('#projects .pcard', c => c.length), 1);
  assert.ok(!(onlyProjectBy(await state(page), 'Viagem')).deletedAt);
  // mandar de novo e apagar de vez
  await page.click('#projects .pcard');
  await openSettings(page);
  await page.click('#p-delete');
  await page.click('#p-delete-yes');
  await page.waitForSelector('#view-home:not([hidden])');
  if (!(await page.$eval('#f3-trash-box', d => d.open))) await page.click('#f3-trash-sum');
  await page.click('#f3-trash-list [data-purge]');
  assert.ok((await txt(page, '#f3-trash-list')).includes('de vez'));
  await page.click('#f3-trash-list [data-purge-yes]');
  st = await state(page);
  assert.ok(!Object.values(st.projects).some(x => x.name === 'Viagem'));
  assert.ok(await page.isHidden('#f3-trash-box'));
  // desarquivar
  await page.click('#f3-arch-list [data-unarchive]');
  assert.strictEqual(await page.$$eval('#projects .pcard', c => c.length), 1);
  assert.ok(await page.isHidden('#f3-arch-box'));

  assert.deepStrictEqual(page.errors, []);
  await browser.close();
}
function onlyProjectBy(st, name) { return Object.values(st.projects).find(x => x.name === name); }

// Apagar de vez depois de 30 dias e meta antiga sem campos novos
async function runOld() {
  const browser = await playwright.chromium.launch();
  const page = await newPage(browser, { local: true, reducedMotion: true });
  await page.goto(SITE + '/');
  await page.waitForSelector('#new-btn');
  await page.evaluate(() => {
    const day = 86400000;
    function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
    const t = new Date();
    const s = ymd(new Date(t.getFullYear(), t.getMonth() - 2, 1));
    const e = ymd(new Date(t.getFullYear() + 1, t.getMonth(), 1));
    const proj = (name, extra) => Object.assign({ name: name, goal: 100, start: s, end: e, freq: 'daily', values: [10, 20, 30, 40], marks: {}, createdAt: Date.now() }, extra);
    localStorage.setItem('desafio-projetos', JSON.stringify({ v: 2, updatedAt: Date.now(), names: {}, projects: {
      velha31: proj('Velha 31 dias', { deletedAt: Date.now() - 31 * day }),
      velha29: proj('Velha 29 dias', { deletedAt: Date.now() - 29 * day }),
      antiga: { name: 'Antiga', goal: 100, start: s, end: e, freq: 'daily', values: [10, 20, 30, 40], marks: { 1: Date.now() - day, 4: Date.now() } },
      feita: proj('Feita', { marks: { 1: 1, 2: 2, 3: 3, 4: 4 } })
    } }));
  });
  await page.reload();
  await page.waitForSelector('#new-btn');
  await page.waitForTimeout(200);
  const st = await state(page);
  assert.ok(!st.projects.velha31, 'mais de 30 dias: apagada de vez ao abrir');
  assert.ok(st.projects.velha29, '29 dias: continua na lixeira');
  assert.ok((await txt(page, '#f3-trash-list')).includes('Velha 29 dias'));
  assert.ok(await page.isHidden('#f3-party'), 'não comemora na tela inicial uma meta que já estava concluída');
  // meta antiga abre, histórico e ajuste funcionam
  await page.evaluate(() => { location.hash = 'p-antiga'; });
  await page.waitForSelector('#view-project:not([hidden])');
  await page.click('#f3-history-btn');
  assert.strictEqual(await page.$$eval('#f3-h-list li', l => l.length), 2);
  assert.ok((await txt(page, '#f3-h-list li >> nth=0')).includes('R$ 40'));
  await page.keyboard.press('Escape');
  await openSettings(page);
  await page.click('#f3-adjust-btn');
  await page.fill('#f3-a-goal', '500');
  await page.click('#f3-a-save');
  const a = (await state(page)).projects.antiga;
  assert.strictEqual(sum(a.values), 500);
  assert.strictEqual(Object.keys(a.marks).length, 2);
  // meta já concluída comemora ao abrir (uma vez), sem confete com movimento reduzido
  await page.evaluate(() => { location.hash = 'p-feita'; });
  await page.waitForSelector('#f3-party:not([hidden])');
  assert.strictEqual(await page.$$eval('#f3-confetti span', s => s.length), 0, 'sem confete com movimento reduzido');
  await page.keyboard.press('Escape');
  assert.ok(await page.isHidden('#f3-party'));
  assert.deepStrictEqual(page.errors, []);
  await browser.close();
}

(async () => {
  await run(false);
  console.log('tela (claro): ok');
  await run(true);
  console.log('tela (escuro): ok');
  await runOld();
  console.log('lixeira de 30 dias e meta antiga: ok');
})().catch(e => { console.error(e); process.exit(1); });
