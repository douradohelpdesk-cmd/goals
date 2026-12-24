// Atualização automática no modo conectado (Auth e Firestore Emulator).
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-8-atualizacao-nuvem.test.js
// Sobe um servidor próprio na porta PORT com uma cópia do app; precisa dos emuladores no ar.
const PORT = 5628, PROJ = 'demo-q8';
const { chromium } = require('playwright');
const { makeCopy, serve, sleep, skipWelcome, verOf, swUpdate, check, summary } = require('./qa-8-util');
const BASE = 'http://127.0.0.1:' + PORT + '/?emu=1&auth=9099&fs=8080&proj=' + PROJ + '&sw=1';
const sync = (p) => p.evaluate(() => document.getElementById('app').getAttribute('data-sync'));
async function waitSync(p, ms) { for (let t = 0; t < (ms || 15000); t += 250) { if ((await sync(p)) === 'ok' && !/Salvando|Conectando/.test(await p.textContent('#save-text'))) return true; await sleep(250); } return false; }
const passTime = (p) => p.evaluate(() => sessionStorage.removeItem('goals-atualizado-em'));

(async () => {
  const { ver } = (() => { const c = makeCopy(); global.__dir = c.dir; return c; })();
  const srv = await serve(global.__dir, PORT);
  const b = await chromium.launch(); const errs = [];
  try {
    ver('N1');
    const ctx = await b.newContext({ viewport: { width: 360, height: 760 }, deviceScaleFactor: 1 });
    await ctx.addInitScript(skipWelcome);
    const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(e.message));
    let loads = 0; p.on('load', () => loads++);
    await p.goto(BASE); await p.waitForSelector('#login-form', { state: 'visible', timeout: 20000 });
    // 1. atualização chega na tela de login com e-mail digitado
    await p.click('#login-tabs [data-m="up"]'); await p.fill('#signup-name', 'Bia'); await p.fill('#login-email', 'q8-upd' + Date.now() + '@exemplo.com');
    await p.click('#login-pass'); await p.type('#login-pass', 'senha123');
    ver('N2'); loads = 0; await swUpdate(p); await sleep(3000);
    check('login sendo digitado: não recarrega', loads === 0, loads);
    check('login: barra "Atualizar"', await p.isVisible('#update-bar'));
    await p.click('#login-btn');
    check('entrou e sincronizou', await waitSync(p, 20000));
    for (let i = 0; i < 40 && !loads; i++) await sleep(250); await sleep(2500);
    check('depois de entrar (sem nada aberto): aplicou a atualização', (await verOf(p)) === 'N2', loads);
    check('continua conectado depois de recarregar', await waitSync(p, 20000) && !(await p.isVisible('#login-form')));

    // 2. parado com metas, conectado
    await p.click('#new-btn'); await p.fill('#np-name', 'Nuvem'); await p.click('#np-goals button >> nth=0'); await p.click('#np-create'); await waitSync(p);
    await p.click('#grid .tile[data-n="1"]'); await waitSync(p);
    await passTime(p); ver('N3'); loads = 0; await swUpdate(p); for (let i = 0; i < 40 && !loads; i++) await sleep(250); await sleep(2500);
    check('conectado e parado numa meta: recarregou na versão nova', loads === 1 && (await verOf(p)) === 'N3', loads);
    check('aviso da versão', /versão N3/.test(await p.textContent('#toast')), await p.textContent('#toast'));
    check('meta e marcação continuam', await waitSync(p) && (await p.evaluate(() => document.querySelector('#grid .tile[data-n="1"]').classList.contains('on'))));

    // 3. Ajustar meta (painel f3) aberto
    const adj = await p.$('#f3-adjust-btn');
    if (adj) {
      await p.evaluate(() => { const d = document.getElementById('settings-project'); if (d) d.open = true; });
      await adj.click().catch(() => {}); await sleep(600);
      const open = await p.evaluate(() => !document.getElementById('f3-sheet').hidden);
      await passTime(p); ver('N4'); loads = 0; await swUpdate(p); await sleep(3500);
      check('painel "Ajustar meta" aberto: não recarrega', open && loads === 0, { open, loads });
      await p.keyboard.press('Escape'); // fecha pelo Esc (sem perder foco num campo): a conferência periódica aplica
      for (let i = 0; i < 40 && !loads; i++) await sleep(250); await sleep(2000);
      check('fechou o painel: aplicou', (await verOf(p)) === 'N4', loads);
    } else check('botão "Ajustar meta" encontrado', false);

    // 4. sem internet com marcação pendente, internet volta junto com a versão nova
    await waitSync(p); await passTime(p);
    await ctx.setOffline(true); await sleep(300);
    await p.click('#grid .tile[data-n="2"]'); await sleep(300);
    ver('N5'); loads = 0;
    await ctx.setOffline(false); await sleep(6000);
    check('internet voltou: atualizou e não perdeu a marcação', await waitSync(p) && (await p.evaluate(() => document.querySelector('#grid .tile[data-n="2"]').classList.contains('on'))), [await verOf(p), loads]);
    check('sem erros de JavaScript', errs.length === 0, errs);
  } finally { await b.close(); srv.kill(); }
  summary();
})().catch((e) => { console.error('ERRO', e); process.exit(1); });
