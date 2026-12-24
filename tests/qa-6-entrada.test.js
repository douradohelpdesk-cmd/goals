// Agente 6: convite aberto sem conta (criar conta pelo app), e-mail não confirmado (bloqueio, reenviar,
// “Já confirmei”), convite aberto com o app já aberto em outra tela, e boas-vindas no meio.
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-6-entrada.test.js
const U = require('./qa-6-util');
const { check, section, sleep, toast, waitToast } = U;

async function oob(email) {
  const r = await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-goals/oobCodes');
  const j = await r.json();
  return (j.oobCodes || []).filter((c) => c.email === email);
}

(async () => {
  const browser = await U.launch();
  try {
    const A = await U.makeAccount('Ana');
    const ana = await U.login(browser, A);
    const metaId = await U.createMeta(ana, 'Casa ' + U.RUN);
    await U.openMeta(ana, metaId);
    const link = await U.getInviteLink(ana, false);
    const code = link.split('#convite-')[1];

    await section('Sem conta: aviso na entrada, criar conta, e-mail não confirmado, Já confirmei', async () => {
      const p = await U.newPage(browser, 'Edu', { welcome: true });
      await p.page.goto(U.SITE + '#convite-' + code);
      await p.page.waitForSelector('#login-form', { state: 'visible', timeout: 20000 });
      await sleep(500);
      const note = await p.page.$eval('#invite-note', (e) => (e.hidden ? '' : e.textContent));
      check(/convite/.test(note), 'aviso do convite na tela de entrada: ' + note);
      check(!/convite-/.test(await p.page.evaluate(() => location.hash)), 'código some do endereço');
      // criar conta
      await p.page.click('#login-tabs [data-m="up"]');
      const email = 'q6-edu.' + U.RUN + '@exemplo.com';
      await p.page.fill('#signup-name', 'Eduarda');
      await p.page.fill('#login-email', email);
      await p.page.fill('#login-pass', 'senha123');
      await p.page.click('#login-btn');
      await p.page.waitForFunction(() => document.getElementById('login').hidden, null, { timeout: 20000 });
      await sleep(3000);
      const state = await p.page.evaluate(() => {
        const vis = (id) => { const e = document.getElementById(id); return !!e && !e.hidden && e.offsetParent !== null; };
        const welcome = Array.from(document.querySelectorAll('[class*="welcome"], [id*="welcome"], [id*="boas"], [class*="boas"]')).filter((e) => !e.hidden && e.offsetParent !== null).map((e) => e.id || e.className);
        return { card: vis('invite-card'), verify: vis('inv-verify'), accept: vis('invite-accept'), text: document.getElementById('invite-text').textContent, welcome };
      });
      console.log('    estado depois do cadastro: ' + JSON.stringify(state));
      check(state.card && state.verify && !state.accept, 'cartão com aviso de confirmar e-mail, sem botão Participar');
      check(/Ana convidou você/.test(state.text), 'texto do cartão: ' + state.text);
      // boas-vindas: não deve esconder o cartão; fecha com “Pular”
      const skip = await p.page.$('button:has-text("Pular")');
      if (skip && await skip.isVisible()) { console.log('    (boas-vindas aberta por cima; tocando Pular)'); await skip.click(); await sleep(800); }
      check(await p.page.$eval('#invite-card', (e) => !e.hidden && e.offsetParent !== null), 'cartão continua visível depois das boas-vindas');
      // reenviar
      const before = (await oob(email)).length;
      await p.page.click('#inv-verify-resend');
      await sleep(1500);
      const after = (await oob(email)).length;
      check(after === before + 1 && /Enviamos um novo link/.test(await toast(p)), 'reenviar confirmação: ' + before + '→' + after + ' ' + (await toast(p)));
      check(await p.page.$eval('#inv-verify-resend', (e) => e.disabled), 'botão reenviar desativado por uns segundos');
      // Já confirmei sem confirmar
      await p.page.click('#inv-verify-check');
      await sleep(1500);
      check(/Ainda não recebemos/.test(await toast(p)), 'Já confirmei sem confirmar: ' + (await toast(p)));
      // tentar burlar: chamar o clique do botão escondido
      await p.page.evaluate(() => document.getElementById('invite-accept').click());
      await sleep(1500);
      let meta = await U.dbGet('metas/' + metaId);
      check(meta.members.length === 1, 'banco: sem confirmação ninguém entra');
      // confirma de verdade abrindo o link do e-mail
      const codes = await oob(email);
      const last = codes[codes.length - 1];
      await fetch(last.oobLink);
      await p.page.click('#inv-verify-check');
      await sleep(3500);
      check(/Agora você participa/.test(await toast(p)), 'Já confirmei entra na meta: ' + (await toast(p)));
      meta = await U.dbGet('metas/' + metaId);
      check(meta.members.length === 2, 'banco: Eduarda entrou');
      check(await p.page.evaluate((id) => location.hash === '#p-' + id, metaId), 'abre a meta depois de entrar');
      check(await waitToast(ana, /Eduarda entrou/), 'Ana vê “Eduarda entrou”: ' + (await toast(ana)));
      const people = await ana.page.$$eval('#p-people .p-name', (l) => l.map((e) => e.textContent));
      check(people.some((x) => /^Eduarda/.test(x)), 'nome na lista de pessoas de Ana: ' + JSON.stringify(people));
      const profile = await U.dbGet('usuarios/' + meta.members.find((u) => u !== A.uid));
      check(profile && profile.name === 'Eduarda', 'perfil gravado com o nome do cadastro');
      await p.ctx.close();
    });

    await section('Conta existente sem confirmação: entrar pela tela de login com convite pendente', async () => {
      const F = await U.makeAccount('Fabi', false);
      const p = await U.newPage(browser, 'Fabi');
      await p.page.goto(U.SITE + '#convite-' + code);
      await p.page.waitForSelector('#login-form', { state: 'visible', timeout: 20000 });
      await p.page.fill('#login-email', F.email);
      await p.page.fill('#login-pass', 'senha123');
      await p.page.click('#login-btn');
      await p.page.waitForFunction(() => document.getElementById('login').hidden, null, { timeout: 20000 });
      await sleep(3000);
      check(await p.page.$eval('#inv-verify', (e) => !e.hidden), 'aviso de confirmar e-mail');
      await U.verify(F.uid);
      // voltar ao app (visibilitychange) confere sozinho
      await p.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await sleep(2500);
      check(/E-mail confirmado/.test(await toast(p)), 'ao voltar ao app: ' + (await toast(p)));
      check(await p.page.$eval('#invite-accept', (e) => !e.hidden), 'botão Participar aparece');
      await p.page.click('#invite-accept');
      await sleep(2500);
      check(/Agora você participa/.test(await toast(p)), 'entra: ' + (await toast(p)));
      await p.ctx.close();
    });

    await section('Link aberto com o app já aberto numa meta', async () => {
      const G = await U.makeAccount('Gabi');
      const p = await U.login(browser, G);
      const own = await U.createMeta(p, 'Minha ' + U.RUN);
      await U.openMeta(p, own);
      await p.page.evaluate((c) => { location.hash = '#convite-' + c; }, code);
      await sleep(2500);
      const st = await p.page.evaluate(() => ({ hash: location.hash, card: !document.getElementById('invite-card').hidden, home: !document.getElementById('view-home').hidden }));
      check(st.card && st.home && st.hash === '', 'vai para o início com o cartão: ' + JSON.stringify(st));
      // abrir o mesmo link duas vezes rápido (toque duplo)
      await p.page.evaluate((c) => { location.hash = '#convite-' + c; setTimeout(() => { location.hash = '#convite-' + c; }, 50); }, code);
      await sleep(2000);
      await p.page.dblclick('#invite-accept');
      await sleep(3000);
      const meta = await U.dbGet('metas/' + metaId);
      check(meta.members.filter((u) => u === G.uid).length === 1, 'toque duplo: Gabi entra uma vez só');
      await p.ctx.close();
    });
    await section('Participar sem internet', async () => {
      const H = await U.makeAccount('Hugo');
      const p = await U.login(browser, H);
      check(!(await U.openInvite(p, link)), 'cartão aberto');
      await p.ctx.setOffline(true);
      await p.page.evaluate(() => window.dispatchEvent(new Event('offline')));
      await p.page.click('#invite-accept');
      await sleep(1500);
      check(/Sem internet agora/.test(await toast(p)), 'aviso sem internet: ' + (await toast(p)));
      await p.ctx.setOffline(false);
      await p.page.evaluate(() => window.dispatchEvent(new Event('online')));
      check(await waitToast(p, /Agora você participa/, 15000), 'entra quando a conexão volta: ' + (await toast(p)));
      check((await U.dbGet('metas/' + metaId)).members.includes(H.uid), 'banco: Hugo entrou');
      await p.ctx.close();
    });
  } finally {
    await browser.close();
  }
  process.exit(U.summary() ? 1 : 0);
})();
