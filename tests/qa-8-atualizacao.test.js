// Atualização automática (service worker), modo sem Firebase.
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-8-atualizacao.test.js
// Sobe um servidor próprio, na porta PORT, com uma cópia do app (não precisa do emulador).
const PORT = 5628;
const { chromium } = require('playwright');
const { makeCopy, serve, sleep, skipWelcome, verOf, swUpdate, check, summary } = require('./qa-8-util');

const URL0 = 'http://127.0.0.1:' + PORT + '/?sw=1';
async function hide(p, hidden) {
  await p.evaluate((h) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}
// a trava contra laço impede 2 recargas automáticas em menos de 2 minutos na mesma aba; aqui simulamos o tempo passando
const passTime = (p) => p.evaluate(() => sessionStorage.removeItem('goals-atualizado-em'));
async function waitLoads(counter, n, ms) { for (let t = 0; t < ms && counter.n < n; t += 200) await sleep(200); }
async function newPage(ctx) {
  const p = await ctx.newPage(); const c = { n: 0, errs: [] };
  p.on('load', () => c.n++); p.on('pageerror', (e) => c.errs.push(e.message));
  return { p, c };
}

(async () => {
  const { dir, ver } = makeCopy({ local: true });
  const srv = await serve(dir, PORT);
  const b = await chromium.launch();
  try {
    ver('A');
    const ctx = await b.newContext({ viewport: { width: 360, height: 760 }, deviceScaleFactor: 1 });
    await ctx.addInitScript(skipWelcome);
    const { p, c } = await newPage(ctx);
    await p.goto(URL0);
    await p.evaluate(() => navigator.serviceWorker.ready); await sleep(1500);
    check('1. primeira instalação: não recarrega', c.n === 1, c.n);
    check('1. service worker no controle', await p.evaluate(() => !!navigator.serviceWorker.controller));

    // 2. parado na tela inicial
    ver('B'); c.n = 0; await swUpdate(p); await waitLoads(c, 1, 6000); await sleep(1800);
    check('2. parado no início: recarregou', c.n === 1, c.n);
    check('2. versão nova', (await verOf(p)) === 'B');
    check('2. aviso da versão', /versão B/.test(await p.textContent('#toast')), await p.textContent('#toast'));
    await sleep(3000); check('2. sem laço de recarga', c.n === 1, c.n);

    // cria uma meta para os próximos casos
    await p.evaluate(() => { location.hash = 'novo'; }); await sleep(400);
    await p.fill('#np-name', 'Viagem');
    await p.click('#np-goals button >> nth=0');
    await p.click('#np-create'); await sleep(800);
    const pid = await p.evaluate(() => location.hash);
    check('(meta criada para os testes)', /^#p-/.test(pid), pid);

    // 3. digitando numa meta nova
    await p.evaluate(() => { location.hash = 'novo'; }); await sleep(400);
    await p.fill('#np-name', ''); await p.click('#np-name'); await p.type('#np-name', 'Casa');
    await passTime(p); ver('C'); c.n = 0; await swUpdate(p); await sleep(3500);
    check('3. digitando: não recarrega', c.n === 0, c.n);
    check('3. barra "Atualizar"', await p.isVisible('#update-bar'));
    check('3. texto preservado', (await p.inputValue('#np-name')) === 'Casa');
    await p.click('#update-now'); await waitLoads(c, 1, 5000); await sleep(1500);
    check('3. tocou em Atualizar: versão C', (await verOf(p)) === 'C');

    // 4. painel de Ajustes aberto, sem digitar
    await p.evaluate(() => { location.hash = ''; }); await sleep(500);
    await p.click('#settings-btn'); await sleep(600);
    await passTime(p); ver('D'); c.n = 0; await swUpdate(p); await sleep(3500);
    check('4. Ajustes aberto: não recarrega', c.n === 0, c.n);
    check('4. barra "Atualizar"', await p.isVisible('#update-bar'));
    await p.click('#sheet-close'); await waitLoads(c, 1, 5000); await sleep(1200);
    check('4. fechou Ajustes: aplicou', (await verOf(p)) === 'D', c.n);

    // 5. confirmação "Excluir meta" aberta
    await p.evaluate((h) => { location.hash = h; }, pid); await sleep(600);
    await p.evaluate(() => { document.getElementById('settings-project').open = true; }); await sleep(200);
    await p.click('#p-delete'); await sleep(300);
    const confirmShown = await p.isVisible('#p-delete-confirm');
    await passTime(p); ver('E'); c.n = 0; await swUpdate(p); await sleep(3500);
    check('5. confirmação de excluir aberta: não recarrega', confirmShown && c.n === 0, { confirmShown, loads: c.n });
    if (c.n === 0) { await p.click('#p-delete-no'); await waitLoads(c, 1, 5000); await sleep(1200); }
    check('5. depois de cancelar: aplicou', (await verOf(p)) === 'E');

    // 6. digitando e vai para segundo plano (ex.: foi copiar um valor no WhatsApp)
    await p.evaluate(() => { location.hash = 'novo'; }); await sleep(400);
    await p.fill('#np-name', ''); await p.click('#np-name'); await p.type('#np-name', 'Carro');
    await passTime(p); ver('F'); c.n = 0; await swUpdate(p); await sleep(2500);
    await hide(p, true); await sleep(1500);
    const lost6 = c.n > 0;
    if (!lost6) { await hide(p, false); await sleep(800); }
    check('6. digitando + segundo plano: não perde o que digitou', !lost6 && (await p.inputValue('#np-name').catch(() => '')) === 'Carro', c.n);
    if (!lost6) { await p.click('#update-now'); await waitLoads(c, 1, 5000); await sleep(1200); }

    // 7. parado e em segundo plano: aplica escondido; ao voltar está na versão nova
    await p.evaluate(() => { location.hash = ''; }); await sleep(500);
    await passTime(p); await hide(p, true);
    ver('G'); c.n = 0; await swUpdate(p); await waitLoads(c, 1, 6000); await sleep(1200);
    check('7. segundo plano parado: atualizou', (await verOf(p)) === 'G', c.n);

    // 8. sem internet na hora da atualização
    await passTime(p); ver('H'); c.n = 0;
    await ctx.setOffline(true); srv.setDown(true); await sleep(300);
    const r = await swUpdate(p); await sleep(2000);
    check('8. sem internet: não recarrega nem quebra', c.n === 0 && (await verOf(p)) === 'G', { r, n: c.n });
    srv.setDown(false); await ctx.setOffline(false); await waitLoads(c, 1, 8000); await sleep(1500);
    check('8. internet voltou: atualiza sozinho', (await verOf(p)) === 'H', c.n);

    // 9. duas abas: uma parada, outra digitando
    const t2 = await newPage(ctx);
    await t2.p.goto(URL0 + '#novo'); await sleep(1500);
    await t2.p.click('#np-name'); await t2.p.type('#np-name', 'Moto');
    await p.evaluate(() => { location.hash = ''; }); await sleep(400);
    await passTime(p); ver('I'); c.n = 0; t2.c.n = 0; await swUpdate(p); await waitLoads(c, 1, 6000); await sleep(2500);
    check('9. aba parada: atualizou uma vez', c.n === 1 && (await verOf(p)) === 'I', c.n);
    check('9. aba digitando: não recarrega e mostra a barra', t2.c.n === 0 && (await t2.p.isVisible('#update-bar')) && (await t2.p.inputValue('#np-name')) === 'Moto', t2.c.n);
    await sleep(4000);
    check('9. sem laço nas duas abas', c.n === 1 && t2.c.n === 0, [c.n, t2.c.n]);
    await t2.p.close();

    // 10. abrir de novo (como app instalado) não recarrega
    const t3 = await newPage(ctx); await t3.p.goto(URL0); await sleep(3000);
    check('10. abrir de novo: sem recarga e sem aviso', t3.c.n === 1 && !/atualizado/.test(await t3.p.textContent('#toast')), t3.c.n);
    await t3.p.close();

    const errs = c.errs.concat(t2.c.errs, t3.c.errs);
    check('sem erros de JavaScript', errs.length === 0, errs);
  } finally {
    await b.close(); srv.kill();
  }
  summary();
})().catch((e) => { console.error('ERRO', e); process.exit(1); });
