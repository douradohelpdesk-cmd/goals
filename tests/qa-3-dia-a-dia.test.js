// Agente de teste 3: o dia a dia dentro de uma meta (marcar, sortear, filtros, voltar, concluída, arquivar,
// ordem, tema, renomear), sem Firebase e com o emulador (projeto demo-q3).
// Uso (site e emuladores no ar): NODE_PATH=/home/claude/tools/node_modules node tests/qa-3-dia-a-dia.test.js
const assert = require('assert');
const U = require('./qa-3-util');
const wait = ms => new Promise(r => setTimeout(r, ms));
let okCount = 0;
function ok(cond, msg) { assert.ok(cond, msg); okCount++; console.log('  ok   ' + msg); }
const onTiles = page => page.$$eval('#grid .tile.on', t => t.map(x => Number(x.dataset.n)));

async function local(browser) {
  console.log('# Sem Firebase');
  const ctx = await U.newCtx(browser, { local: true, width: 360, touch: true });
  const page = await U.newPage(ctx);
  await page.goto(U.SITE + '/');
  await page.waitForSelector('#new-btn');
  await U.createGoal(page, 'Teste', { goal: 15, freq: 'seq' });
  // voltar depois de criar
  await page.goBack(); await page.waitForTimeout(300);
  ok(await page.isVisible('#view-home') && !(await page.isVisible('#view-new')), 'voltar depois de criar leva à tela inicial, não ao formulário');
  await page.click('#projects .pcard');
  await page.waitForSelector('#view-project:not([hidden])');
  // toque duplo
  await page.dblclick('#grid .tile >> nth=0');
  ok(JSON.stringify(await onTiles(page)) === '[1]', 'toque duplo marca uma vez (não desmarca)');
  await wait(500);
  await page.click('#tabs [data-filter="todo"]'); await wait(500);
  const box = await (await page.$('#grid .tile:not(.on)')).boundingBox();
  await page.touchscreen.tap(box.x + 10, box.y + 10); await wait(90); await page.touchscreen.tap(box.x + 10, box.y + 10);
  ok(JSON.stringify(await onTiles(page)) === '[1,2]', 'toque duplo em “A fazer” não marca o vizinho que escorrega para baixo do dedo');
  await wait(500);
  await page.click('#tabs [data-filter="all"]'); await wait(400);
  // toques deliberados (com intervalo) continuam alternando
  await page.click('#grid .tile >> nth=1'); await wait(450);
  ok(JSON.stringify(await onTiles(page)) === '[1]', 'toque no marcado desmarca');
  ok((await U.txt(page, '#toast')).includes('R$ 2 desmarcado'), 'aviso de desmarcado');
  await page.click('#grid .tile >> nth=1'); await wait(450);
  ok((await U.txt(page, '#toast')).includes('R$ 2 marcado!'), 'aviso “R$ 2 marcado!”');
  // sortear
  await page.click('#draw');
  ok((await U.txt(page, '#draw-label')) === 'Sortear outro' && /Hoje: R\$ [345]\./.test(await U.txt(page, '#draw-result')), 'sorteio só entre os que faltam');
  const pick = await page.$eval('#grid .tile.pick', t => Number(t.dataset.n));
  await page.click('#draw');
  ok(await page.$eval('#grid .tile.pick', t => Number(t.dataset.n)) !== pick, '“Sortear outro” troca o quadradinho');
  // filtros
  await page.click('#tabs [data-filter="done"]');
  ok((await page.$$eval('#grid .tile', t => t.filter(x => getComputedStyle(x).display !== 'none').length)) === 2, 'filtro Feitos');
  await page.click('#tabs [data-filter="all"]');
  // completar: comemoração, sem confete quando pede menos movimento? (aqui com movimento)
  for (let i = 3; i <= 5; i++) { if (!(await onTiles(page)).includes(i)) { await page.click('#grid .tile >> nth=' + (i - 1)); await wait(400); } }
  await page.waitForSelector('#f3-party:not([hidden])');
  ok((await page.$$eval('#f3-confetti span', s => s.length)) > 0, 'comemoração com confete');
  await page.click('#f3-party-ok');
  ok(await page.isVisible('#f3-badge') && await page.isHidden('#draw'), 'selo “Concluída” e sem sortear com tudo marcado');
  // quadros do resumo não cortados em 360 px
  ok(await page.$eval('#s2-value', e => e.scrollWidth <= e.clientWidth), '“Completa!” cabe no quadro em 360 px');
  await page.click('#grid .tile >> nth=4'); await wait(400);
  ok(await page.isHidden('#f3-badge') && await page.isVisible('#draw'), 'desmarcar depois de concluir tira o selo');
  await page.click('#grid .tile >> nth=4'); await wait(400);
  ok(await page.isHidden('#f3-party'), 'não comemora de novo na mesma meta e aparelho');
  // endereço inválido
  await page.evaluate(() => { location.hash = '#p-naoexiste'; }); await wait(300);
  ok(await page.isVisible('#view-home') && (await page.evaluate(() => location.hash)) === '', '#p- inválido volta ao início e limpa o endereço');
  // ordem, tema, arquivar
  await U.createGoal(page, 'Longe', { goal: 5000, freq: 'daily', end: '2027-12-01' });
  await page.click('#back');
  await page.click('#settings-btn'); await wait(400);
  await page.click('#order-seg [data-v="progress"]');
  await page.click('#theme-seg [data-v="dark"]');
  await page.reload(); await page.waitForSelector('#projects .pcard');
  const names = await page.$$eval('#projects .pcard-name', n => n.map(x => x.textContent));
  ok(names[0] === 'Teste' && await page.evaluate(() => document.documentElement.getAttribute('data-theme')) === 'dark', 'ordem por progresso e tema escuro guardados');
  await page.click('#projects .pcard:has-text("Teste")');
  await page.click('#f3-done-archive'); await wait(300);
  ok((await page.$$eval('#projects .pcard', c => c.length)) === 1 && (await U.txt(page, '#h-sub')).includes('1 meta'), 'arquivada sai da lista e do resumo do topo');
  await page.click('#f3-arch-sum'); await page.click('#f3-arch-list [data-unarchive]'); await wait(300);
  ok((await page.$$eval('#projects .pcard', c => c.length)) === 2, 'desarquivar pela lista');
  ok(!page.errors.length, 'sem erros de JavaScript: ' + page.errors.join(' | '));
  await ctx.close();
  // pouco movimento: sem confete
  const ctx2 = await U.newCtx(browser, { local: true, reducedMotion: true });
  const p2 = await U.newPage(ctx2);
  await p2.goto(U.SITE + '/'); await p2.waitForSelector('#new-btn');
  await U.createGoal(p2, 'Calma', { goal: 15, freq: 'seq' });
  for (let i = 0; i < 5; i++) { await p2.click('#grid .tile >> nth=' + i); await wait(400); }
  await p2.waitForSelector('#f3-party:not([hidden])');
  ok((await p2.$$eval('#f3-confetti span', s => s.length)) === 0, 'com “reduzir movimento”: comemoração sem confete');
  await ctx2.close();
}

async function cloud(browser) {
  console.log('# Com o emulador');
  await U.clean();
  const A = await U.newPage(await U.newCtx(browser));
  const B = await U.newPage(await U.newCtx(browser));
  const t = Date.now();
  await U.account(A, 'q3-a' + t + '@exemplo.com', 'Ana');
  const uidB = await U.account(B, 'q3-b' + t + '@exemplo.com', 'Beto');
  const id = await U.createGoal(A, 'Juntos', { goal: 15, freq: 'seq' });
  await A.waitForTimeout(800);
  await A.evaluate(() => { document.querySelector('#settings-project').open = true; });
  await U.invite(A, B);
  // marcações gravadas = tela
  for (const i of [0, 2]) { await A.click('#grid .tile >> nth=' + i); await wait(400); }
  await A.dblclick('#grid .tile >> nth=3'); await wait(1500);
  let d = await U.dbDoc(id);
  ok(JSON.stringify(Object.keys(d.marks).map(Number).sort()) === JSON.stringify(await onTiles(A)) && Object.values(d.marks).every(m => m.t > 0 && typeof m.by === 'string' && m.by.length > 5), 'marks.N = {t, by} no banco batem com a tela (com toque duplo)');
  ok(JSON.stringify(await onTiles(B)) === JSON.stringify(await onTiles(A)), 'a outra pessoa vê as mesmas marcações');
  // sorteio de B some quando A marca o sorteado
  await B.click('#draw');
  const pick = await B.$eval('#grid .tile.pick', x => Number(x.dataset.n));
  await A.click('#grid .tile >> nth=' + (pick - 1)); await wait(1500);
  ok((await U.txt(B, '#draw-result')) === '' && (await U.txt(B, '#draw-label')) === 'Sortear o depósito de hoje', 'sorteado marcado por outra pessoa some do “Hoje: R$ X”');
  // renomear: B vê
  await A.fill('#p-name', 'Viagem 🏖️'); await A.dispatchEvent('#p-name', 'change'); await wait(1500);
  ok((await U.txt(B, '#title')) === 'Viagem 🏖️' && (await U.dbDoc(id)).name === 'Viagem 🏖️', 'renomear com emoji: banco e a outra pessoa');
  await A.fill('#p-name', '  '); await A.dispatchEvent('#p-name', 'change');
  ok((await A.inputValue('#p-name')) === 'Viagem 🏖️', 'nome vazio volta ao anterior');
  // completar: comemora para os dois
  await B.click('#back'); await wait(500);
  for (let i = 0; i < 5; i++) if (!(await onTiles(A)).includes(i + 1)) { await A.click('#grid .tile >> nth=' + i); await wait(400); }
  await wait(1500);
  ok(await A.isVisible('#f3-party') && await B.isVisible('#f3-party'), 'comemoração para quem marcou e para quem estava na tela inicial');
  ok(await B.isHidden('#f3-party-archive'), 'quem não criou não tem “Arquivar esta meta”');
  await A.click('#f3-party-ok'); await B.click('#f3-party-ok');
  // arquivar: some da tela inicial do Beto
  await A.click('#f3-done-archive'); await wait(1500);
  d = await U.dbDoc(id);
  ok(d.archivedAt > 0 && (await B.$$eval('#projects .pcard', c => c.length)) === 0 && await B.isVisible('#f3-arch-box'), 'arquivada: grava archivedAt e vai para “Metas arquivadas” do Beto');
  await A.click('#f3-arch-sum'); await A.click('#f3-arch-list [data-unarchive]'); await wait(1500);
  ok((await U.dbDoc(id)).archivedAt === undefined, 'desarquivar apaga archivedAt');
  // marcação recusada (virou “só acompanha” sem internet) não trava o app
  await A.click('#projects .pcard'); await B.click('#projects .pcard'); await wait(500);
  await A.click('#grid .tile >> nth=0'); await wait(1200);
  await B.context().setOffline(true);
  await fetch('http://127.0.0.1:8080/v1/projects/' + U.PROJ + '/databases/(default)/documents/metas/' + id + '?updateMask.fieldPaths=roles', { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: { roles: { mapValue: { fields: { [uidB]: { stringValue: 'view' } } } } } }) });
  await B.click('#grid .tile >> nth=0'); await wait(400);
  await B.context().setOffline(false); await wait(4000);
  ok(await B.isHidden('#banner') && (await B.$eval('#app', a => a.dataset.sync)) === 'ok', 'marcação recusada não trava o app com o aviso de acesso recusado');
  ok(!(await onTiles(B)).includes(1) && !(await U.dbDoc(id)).marks['1'], 'a marcação recusada sai da tela');
  ok(!A.errors.length && !B.errors.length, 'sem erros de JavaScript: ' + A.errors.concat(B.errors).join(' | '));
}

(async () => {
  const browser = await U.playwright.chromium.launch();
  try { await local(browser); await cloud(browser); console.log('\n' + okCount + ' ok, 0 falha(s)'); }
  catch (e) { console.error('FALHA:', e.message); process.exitCode = 1; }
  finally { await browser.close(); }
})();
