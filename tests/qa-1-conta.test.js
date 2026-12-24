// QA 1: cadastro, login, erros de entrada, sair, trocar de conta no mesmo aparelho, nome nos Ajustes e boas-vindas.
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-1-conta.test.js (emuladores e site já no ar)
const { chromium } = require('playwright');
const U = require('./qa-1-util');
const { check, sleep } = U;

async function open(b, { skipWelcome = true } = {}) {
  const ctx = await b.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 1 });
  if (skipWelcome) await ctx.addInitScript(U.SKIP_WELCOME);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => check(false, 'erro de script: ' + e.message));
  await U.preparePage(page);
  await page.goto(U.APP);
  await page.waitForSelector('#login:not([hidden])', { timeout: 20000 });
  return { ctx, page };
}
async function login(page, email, pass = 'senha123') {
  await page.click('#login-tabs [data-m=in]');
  await page.fill('#login-email', email);
  await page.fill('#login-pass', pass);
  await page.click('#login-btn');
}
async function waitMsg(page, re, ms = 6000) {
  await page.waitForFunction((src) => new RegExp(src).test(document.getElementById('login-msg').textContent), re.source, { timeout: ms }).catch(() => {});
  return page.textContent('#login-msg');
}
async function signedIn(page, ms = 15000) {
  await page.waitForSelector('#login', { state: 'hidden', timeout: ms });
}
async function logout(page) {
  await page.click('#settings-btn');
  await page.waitForSelector('#sheet:not([hidden])');
  await page.click('#logout');
  await page.waitForSelector('#login:not([hidden])', { timeout: 10000 });
}
async function homeText(page) { return page.evaluate(() => document.getElementById('view-home').innerText); }

(async () => {
  await U.clearDb();
  const b = await chromium.launch();
  const stamp = Date.now();
  try {
    // 1. Erros de cadastro e de login.
    {
      const existing = 'q1-ja' + stamp + '@exemplo.com';
      await U.newUser(existing);
      const { ctx, page } = await open(b);
      await page.click('#login-tabs [data-m=up]');
      await page.fill('#signup-name', 'Caio');
      await page.fill('#login-email', existing.toUpperCase());
      await page.fill('#login-pass', 'outra123');
      await page.click('#login-btn');
      check(/Já existe uma conta/.test(await waitMsg(page, /Já existe/)), 'cadastro com e-mail repetido (maiúsculas)');
      await page.fill('#login-email', 'q1 espaco@exemplo.com');
      await page.click('#login-btn');
      check(/não parece válido/.test(await waitMsg(page, /válido/)), 'cadastro com espaço no meio do e-mail');
      await page.fill('#login-email', 'q1-semponto@exemplo');
      await page.click('#login-btn');
      check(/não parece válido/.test(await waitMsg(page, /válido/)), 'cadastro com e-mail sem domínio completo');
      await page.click('#login-tabs [data-m=in]');
      await page.fill('#login-email', existing);
      await page.fill('#login-pass', 'errada1');
      await page.click('#login-btn');
      check(/E-mail ou senha incorretos/.test(await waitMsg(page, /incorretos/)), 'login com senha errada');
      check(await page.isEnabled('#login-btn') && (await page.textContent('#login-btn')) === 'Entrar', 'botão volta ao normal depois do erro');
      await page.fill('#login-pass', '');
      await page.click('#login-btn');
      check(/Digite a senha/.test(await page.textContent('#login-msg')), 'login sem senha');
      // muitas tentativas (simuladas: o emulador não limita)
      await page.route(/accounts:signInWithPassword/, (r) => r.fulfill({ status: 400, contentType: 'application/json',
        body: JSON.stringify({ error: { code: 400, message: 'TOO_MANY_ATTEMPTS_TRY_LATER : Access to this account has been temporarily disabled', errors: [] } }) }));
      await page.fill('#login-pass', 'errada2');
      await page.click('#login-btn');
      check(/Muitas tentativas/.test(await waitMsg(page, /Muitas/)), 'login com too-many-requests');
      await page.unroute(/accounts:signInWithPassword/);
      await page.route(/accounts:signInWithPassword/, (r) => r.abort('internetdisconnected'));
      await page.click('#login-btn');
      check(/Sem conexão/.test(await waitMsg(page, /conexão/)), 'login sem rede');
      await page.unroute(/accounts:signInWithPassword/);
      // e-mail com espaços em volta entra normalmente
      await login(page, '  ' + existing + '  ');
      await signedIn(page);
      check(true, 'login com espaços em volta do e-mail');
      await ctx.close();
    }

    // 2. Trocar de conta no mesmo aparelho: dados de uma não aparecem para a outra.
    {
      const ea = 'q1-ana' + stamp + '@exemplo.com';
      const eb = 'q1-beto' + stamp + '@exemplo.com';
      const ua = await U.newUser(ea);
      const ub = await U.newUser(eb);
      await U.seed({
        ['metas/a' + stamp]: U.meta('a' + stamp, ua, [ua], { name: 'Segredo da Ana' }),
        ['metas/b' + stamp]: U.meta('b' + stamp, ub, [ub], { name: 'Carro do Beto' }),
        ['usuarios/' + ua]: { name: 'Ana Secreta' },
        ['usuarios/' + ub]: { name: 'Beto' }
      });
      const { ctx, page } = await open(b);
      await login(page, ea);
      await signedIn(page);
      await page.waitForFunction(() => /Segredo da Ana/.test(document.body.innerText), null, { timeout: 15000 });
      check(true, 'Ana vê a meta dela');
      await logout(page);
      check(!/Segredo da Ana|Ana Secreta/.test(await page.evaluate(() => document.body.innerText)), 'depois de sair, nada da Ana na tela');
      const ls = await page.evaluate(() => JSON.stringify(localStorage));
      check(!/Segredo da Ana/.test(ls), 'depois de sair, nada da Ana no localStorage');
      await login(page, eb);
      await signedIn(page);
      await page.waitForFunction(() => /Carro do Beto/.test(document.body.innerText), null, { timeout: 15000 });
      await sleep(1000);
      const txt = await page.evaluate(() => document.body.innerText);
      check(!/Segredo da Ana|Ana Secreta/.test(txt), 'Beto não vê nada da Ana');
      await page.click('#settings-btn');
      await page.waitForSelector('#sheet:not([hidden])');
      check((await page.textContent('#who-name')) === 'Beto' && (await page.textContent('#account-text')) === eb, 'Ajustes mostram o Beto');
      // 3. Editar o nome nos Ajustes (com espaços, vazio, longo).
      await page.click('#name-edit');
      await page.fill('#my-name', '   ');
      await page.click('#name-save');
      check(/Digite um nome/.test(await page.textContent('#toast')), 'nome vazio é recusado');
      await page.fill('#my-name', 'Roberto Carlos da Silva Sauro Junior');
      await page.click('#name-save');
      await sleep(1500);
      const st = await U.store();
      check(st['usuarios/' + ub].name === 'Roberto Carlos da Silva Sauro', 'nome salvo no perfil sem espaços e com até 30 letras: ' + st['usuarios/' + ub].name);
      check((await page.textContent('#who-name')) === 'Roberto Carlos da Silva Sauro', 'Ajustes mostram o nome novo');
      await page.click('#sheet-close');
      // sair e entrar de novo: o nome continua
      await logout(page);
      await login(page, eb);
      await signedIn(page);
      await page.click('#settings-btn');
      await page.waitForFunction(() => document.getElementById('who-name').textContent === 'Roberto Carlos da Silva Sauro', null, { timeout: 10000 }).catch(() => {});
      check((await page.textContent('#who-name')) === 'Roberto Carlos da Silva Sauro', 'entrar de novo: nome continua');
      await ctx.close();
    }

    // 4. Boas-vindas: aparecem uma vez depois do cadastro, “Pular” grava welcomeDone, não voltam em outro aparelho.
    {
      const email = 'q1-wl' + stamp + '@exemplo.com';
      const { ctx, page } = await open(b, { skipWelcome: false });
      await page.click('#login-tabs [data-m=up]');
      await page.fill('#signup-name', '  Dora  ');
      await page.fill('#login-email', email);
      await page.fill('#login-pass', 'senha123');
      await page.click('#login-btn');
      await page.waitForSelector('#wl-skip', { state: 'visible', timeout: 15000 });
      check(true, 'boas-vindas aparecem depois do cadastro');
      await page.click('#wl-skip');
      await page.waitForSelector('#wl-skip', { state: 'hidden' });
      await sleep(1500);
      const st = await U.store();
      const prof = Object.entries(st).find(([k, v]) => k.startsWith('usuarios/') && v.name === 'Dora');
      check(prof && prof[1].welcomeDone === true, 'perfil com nome “Dora” e welcomeDone: ' + JSON.stringify(prof && prof[1]));
      await page.reload();
      await signedIn(page);
      await sleep(2500);
      check(!(await page.isVisible('#wl-skip')), 'mesmo aparelho, recarregado: não aparecem de novo');
      await ctx.close();
      const o = await open(b, { skipWelcome: false });
      await login(o.page, email);
      await signedIn(o.page);
      await sleep(3000);
      check(!(await o.page.isVisible('#wl-skip')), 'outro aparelho: não aparecem de novo');
      await o.ctx.close();
    }
  } catch (e) {
    check(false, 'erro inesperado: ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
})();
