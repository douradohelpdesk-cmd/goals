// QA 1: o app pede de fato os e-mails do Firebase Authentication (conferido no endpoint oobCodes do Auth Emulator)
// e mostra mensagens úteis quando o envio falha.
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-1-emails.test.js (emuladores e site já no ar)
const { chromium } = require('playwright');
const U = require('./qa-1-util');
const { check, sleep } = U;
const FROM = 'noreply@desafio-2027.firebaseapp.com';

async function toastText(page) { return (await page.textContent('#toast')) || ''; }
async function clearToast(page) { await page.evaluate(() => { document.getElementById('toast').textContent = ''; }); }
async function waitToast(page, re, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const t = await toastText(page); if (re.test(t)) return t; await sleep(150); }
  return toastText(page);
}
async function waitOob(email, type, n, ms = 6000) {
  const end = Date.now() + ms;
  let list = [];
  while (Date.now() < end) { list = await U.oobFor(email, type); if (list.length >= n) return list; await sleep(200); }
  return list;
}
async function failOob(page, how) {
  await page.route(/accounts:sendOobCode/, (r) => {
    if (how === 'net') return r.abort('internetdisconnected');
    return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { code: 400, message: 'TOO_MANY_ATTEMPTS_TRY_LATER', errors: [] } }) });
  });
}
async function openSettings(page) {
  await page.click('#settings-btn');
  await page.waitForSelector('#sheet:not([hidden])');
}
async function signup(page, name, email, pass = 'senha123') {
  await page.click('#login-tabs [data-m=up]');
  await page.fill('#signup-name', name);
  await page.fill('#login-email', email);
  await page.fill('#login-pass', pass);
  await page.click('#login-btn');
}

(async () => {
  await U.clearDb();
  const b = await chromium.launch();
  const stamp = Date.now();
  try {
    // 1. Cadastro pede o e-mail de confirmação, e a mensagem cita o spam e o remetente.
    {
      const ctx = await b.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 1 });
      await ctx.addInitScript(U.SKIP_WELCOME);
      const page = await ctx.newPage();
      await U.preparePage(page);
      await page.goto(U.APP);
      await page.waitForSelector('#login:not([hidden])', { timeout: 20000 });
      const email = 'q1-cad' + stamp + '@exemplo.com';
      await signup(page, 'Ana', email);
      const t = await waitToast(page, /Conta criada/);
      check(/Conta criada! Enviamos um link de confirmação/.test(t) && t.includes(FROM) && /spam/.test(t), 'cadastro: aviso com spam e remetente');
      check((await waitOob(email, 'VERIFY_EMAIL', 1)).length === 1, 'cadastro: pediu 1 e-mail de confirmação (oobCodes)');

      // 2. Linha “E-mail ainda não confirmado” nos Ajustes, com dica; “Reenviar confirmação” pede outro e-mail.
      await openSettings(page);
      check(await page.isVisible('#verify-line'), 'Ajustes: linha “E-mail ainda não confirmado” aparece');
      const hint = await page.textContent('#verify-hint');
      check(hint.includes(email) && hint.includes(FROM) && /spam/.test(hint), 'Ajustes: dica com e-mail, spam e remetente');
      await page.click('#verify-resend');
      const t2 = await waitToast(page, /novo link/);
      check(t2.includes(FROM) && /spam/.test(t2), 'Reenviar (painel): aviso com spam e remetente');
      check((await waitOob(email, 'VERIFY_EMAIL', 2)).length === 2, 'Reenviar (painel): pediu mais 1 e-mail');
      // toque duplo não manda dois
      await page.click('#verify-resend', { force: true }).catch(() => {});
      await sleep(800);
      check((await U.oobFor(email, 'VERIFY_EMAIL')).length === 2, 'Reenviar (painel): segundo toque logo depois é ignorado');

      // 3. Falha no reenvio: motivo claro.
      await sleep(5200);
      await failOob(page, 'many');
      await clearToast(page);
      await page.click('#verify-resend');
      const t3 = await waitToast(page, /Não conseguimos/);
      check(/muitos pedidos/.test(t3) && t3.includes(FROM), 'Reenviar com too-many-requests: motivo + remetente');
      await page.unroute(/accounts:sendOobCode/);
      await sleep(5200);
      await failOob(page, 'net');
      await clearToast(page);
      await page.click('#verify-resend');
      const t4 = await waitToast(page, /Não conseguimos/);
      check(/sem conexão/.test(t4), 'Reenviar sem rede: “sem conexão com a internet”: ' + t4);
      await page.unroute(/accounts:sendOobCode/);

      // 4. Trocar senha pede o e-mail de senha nova.
      await clearToast(page);
      await page.click('#change-pass');
      const t5 = await waitToast(page, /senha nova/);
      check(t5.includes(email) && t5.includes(FROM) && /spam/.test(t5), 'Trocar senha: aviso com spam e remetente');
      check((await waitOob(email, 'PASSWORD_RESET', 1)).length === 1, 'Trocar senha: pediu e-mail de senha nova');

      // 5. Confirmar o e-mail (link do emulador) e reabrir os Ajustes: a linha some.
      const link = (await U.oobFor(email, 'VERIFY_EMAIL')).pop().oobLink;
      await fetch(link.replace('/emulator/action', '/emulator/action'));
      await page.click('#sheet-close');
      await sleep(400);
      await openSettings(page);
      await page.waitForFunction(() => document.getElementById('verify-line').hidden, null, { timeout: 8000 }).catch(() => {});
      check(await page.isHidden('#verify-line'), 'Ajustes: linha some depois de confirmar (reload)');
      await ctx.close();
    }

    // 6. Cadastro com falha no envio da confirmação: mensagem útil (não só “Conta criada!”).
    for (const how of ['many', 'net']) {
      const ctx = await b.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 1 });
      await ctx.addInitScript(U.SKIP_WELCOME);
      const page = await ctx.newPage();
      await U.preparePage(page);
      await page.goto(U.APP);
      await page.waitForSelector('#login:not([hidden])', { timeout: 20000 });
      await failOob(page, how);
      const email = 'q1-cadfail' + how + stamp + '@exemplo.com';
      await signup(page, 'Bia', email);
      const t = await waitToast(page, /Conta criada/);
      check(/Conta criada, mas não conseguimos enviar o e-mail de confirmação agora \(.+\)\. Use “Reenviar confirmação” nos Ajustes\./.test(t),
        'cadastro com falha (' + how + '): ' + t);
      check(await U.canSignIn(email), 'cadastro com falha (' + how + '): a conta foi criada mesmo assim');
      await ctx.close();
    }

    // 7. Esqueci minha senha: vazio, inválido, conta inexistente, conta existente, falha.
    {
      const email = 'q1-esq' + stamp + '@exemplo.com';
      await U.newUser(email);
      const ctx = await b.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      await U.preparePage(page);
      await page.goto(U.APP);
      await page.waitForSelector('#login:not([hidden])', { timeout: 20000 });
      const msg = () => page.textContent('#login-msg');
      await page.click('#login-reset');
      check(/Digite o e-mail/.test(await msg()), 'Esqueci: sem e-mail pede para digitar');
      await page.fill('#login-email', 'q1-invalido');
      await page.click('#login-reset');
      await page.waitForFunction(() => /válido/.test(document.getElementById('login-msg').textContent), null, { timeout: 6000 }).catch(() => {});
      check(/não parece válido/.test(await msg()), 'Esqueci: e-mail inválido: ' + await msg());
      await sleep(5200);
      await page.fill('#login-email', 'q1-ninguem' + stamp + '@exemplo.com');
      await page.click('#login-reset');
      await page.waitForFunction(() => /conta/.test(document.getElementById('login-msg').textContent), null, { timeout: 6000 }).catch(() => {});
      const m3 = await msg();
      check(!/senha incorretos/.test(m3) && /conta/.test(m3), 'Esqueci: conta inexistente não fala em “senha incorreta”: ' + m3);
      await sleep(5200);
      await page.fill('#login-email', '  ' + email + ' ');
      await page.click('#login-reset');
      await page.waitForFunction(() => /enviamos/.test(document.getElementById('login-msg').textContent), null, { timeout: 6000 }).catch(() => {});
      const m4 = await msg();
      check(m4.includes(FROM) && /spam/.test(m4), 'Esqueci: aviso com spam e remetente');
      check((await waitOob(email, 'PASSWORD_RESET', 1)).length === 1, 'Esqueci: pediu e-mail de senha nova (com espaços em volta do e-mail)');
      await sleep(5200);
      await failOob(page, 'many');
      await page.click('#login-reset');
      await page.waitForFunction(() => /Não conseguimos/.test(document.getElementById('login-msg').textContent), null, { timeout: 6000 }).catch(() => {});
      check(/muitos pedidos/.test(await msg()), 'Esqueci com too-many-requests: motivo claro');
      await ctx.close();
    }

    // 8. Cartão de convite: “Reenviar confirmação” pede o e-mail.
    {
      const ownerEmail = 'q1-dono' + stamp + '@exemplo.com';
      const owner = await U.newUser(ownerEmail, 'senha123', true);
      const code = 'convite' + stamp + 'abcdefghij';
      await U.seed({
        ['metas/m' + stamp]: U.meta('m' + stamp, owner, [owner]),
        ['convites/' + code]: { metaId: 'm' + stamp, owner, metaName: 'Viagem', ownerName: 'Dono', createdAt: Date.now(), expiresAt: Date.now() + 86400000 }
      });
      const email = 'q1-conv' + stamp + '@exemplo.com';
      await U.newUser(email);
      const ctx = await b.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 1 });
      await ctx.addInitScript(U.SKIP_WELCOME);
      const page = await ctx.newPage();
      await U.preparePage(page);
      await page.goto(U.APP + '#convite-' + code);
      await page.waitForSelector('#login:not([hidden])', { timeout: 20000 });
      await page.fill('#login-email', email);
      await page.fill('#login-pass', 'senha123');
      await page.click('#login-btn');
      await page.waitForSelector('#inv-verify:not([hidden])', { timeout: 15000 });
      const hint = await page.textContent('#inv-verify-hint');
      check(hint.includes(FROM) && /spam/.test(hint), 'Convite: dica com spam e remetente');
      await page.click('#inv-verify-resend');
      const t = await waitToast(page, /novo link/);
      check(t.includes(FROM), 'Convite: aviso do reenvio com remetente');
      check((await waitOob(email, 'VERIFY_EMAIL', 1)).length === 1, 'Convite: pediu e-mail de confirmação');
      await ctx.close();
    }
  } catch (e) {
    check(false, 'erro inesperado: ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
})();
