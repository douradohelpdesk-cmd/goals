// QA 1: excluir conta de ponta a ponta, com o Firestore Emulator e as regras de verdade.
// Cenário: X tem uma meta só dela, uma compartilhada que ela criou (com Y e Z), uma da lixeira compartilhada,
// participa de uma meta de Y (com papel e cota) e tem convites. Testa senha errada, queda no meio e o resultado no banco.
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-1-excluir-conta.test.js (regras carregadas em demo-q1)
const { chromium } = require('playwright');
const U = require('./qa-1-util');
const { check, sleep } = U;

(async () => {
  await U.clearDb();
  const stamp = Date.now();
  const ex = 'q1-x' + stamp + '@exemplo.com';
  const x = await U.newUser(ex, 'senha123', true);
  const y = await U.newUser('q1-y' + stamp + '@exemplo.com', 'senha123', true);
  const z = await U.newUser('q1-z' + stamp + '@exemplo.com', 'senha123', true);
  const id = (s) => s + stamp;
  await U.seed({
    ['metas/' + id('solo')]: U.meta(id('solo'), x, [x], { name: 'Só da X' }),
    ['metas/' + id('comp')]: U.meta(id('comp'), x, [x, y, z], { name: 'Compartilhada da X', roles: { [y]: 'view' }, quotas: { [x]: 40, [y]: 60 },
      marks: { 1: { t: 1, by: x }, 2: { t: 2, by: y } } }),
    ['metas/' + id('lix')]: U.meta(id('lix'), x, [x, y], { name: 'Lixeira da X', deletedAt: Date.now() }),
    ['metas/' + id('dey')]: U.meta(id('dey'), y, [y, x], { name: 'Meta da Y', roles: { [x]: 'view' }, quotas: { [x]: 30, [y]: 70 } }),
    ['metas/' + id('outra')]: U.meta(id('outra'), y, [y], { name: 'Só da Y' }),
    ['convites/' + id('convitedaxaaaaaaaaaaaaa1')]: { metaId: id('comp'), owner: x, metaName: 'Compartilhada da X', ownerName: 'X', createdAt: Date.now(), expiresAt: Date.now() + 86400000 },
    ['convites/' + id('convitedaxaaaaaaaaaaaaa2')]: { metaId: id('solo'), owner: x, metaName: 'Só da X', ownerName: 'X', createdAt: Date.now(), expiresAt: Date.now() + 86400000, oneUse: true },
    ['convites/' + id('convitedayaaaaaaaaaaaaa1')]: { metaId: id('dey'), owner: y, metaName: 'Meta da Y', ownerName: 'Y', createdAt: Date.now(), expiresAt: Date.now() + 86400000 },
    ['usuarios/' + x]: { name: 'Xênia', welcomeDone: true },
    ['usuarios/' + y]: { name: 'Yara', welcomeDone: true }
  });
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 1 });
    await ctx.addInitScript(U.SKIP_WELCOME);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => check(false, 'erro de script: ' + e.message));
    await U.preparePage(page);
    await page.goto(U.APP);
    await page.waitForSelector('#login:not([hidden])', { timeout: 20000 });
    await page.fill('#login-email', ex);
    await page.fill('#login-pass', 'senha123');
    await page.click('#login-btn');
    await page.waitForFunction(() => /Compartilhada da X/.test(document.body.innerText) && /Meta da Y/.test(document.body.innerText), null, { timeout: 20000 });
    await page.click('#settings-btn');
    await page.waitForSelector('#sheet:not([hidden])');
    await page.click('#del-open');

    // senha errada: nada é apagado
    await page.fill('#del-pass', 'errada9');
    await page.click('#del-yes');
    await page.waitForFunction(() => !document.getElementById('del-msg').hidden, null, { timeout: 15000 });
    check(/Senha incorreta.*Nada foi apagado/.test(await page.textContent('#del-msg')), 'senha errada: aviso e nada apagado');
    let st = await U.store();
    check(Object.keys(st).filter((k) => k.startsWith('metas/')).length === 5 && st['usuarios/' + x], 'senha errada: banco intacto');

    // queda no meio: corta a rede quando começa a cuidar das metas
    await page.fill('#del-pass', 'senha123');
    await page.click('#del-yes');
    await page.waitForFunction(() => /Cuidando das suas metas \(2 de/.test(document.getElementById('del-steps').innerText), null, { timeout: 20000 });
    await ctx.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await page.waitForFunction(() => !document.getElementById('del-msg').hidden, null, { timeout: 70000 });
    const failMsg = await page.textContent('#del-msg');
    check(/conexão falhou/.test(failMsg) && /Parte da exclusão já foi feita/.test(failMsg), 'queda no meio: aviso de falha: ' + failMsg);
    check(await U.canSignIn(ex), 'queda no meio: a conta ainda existe');
    const yesTxt = await page.textContent('#del-yes');
    await ctx.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await sleep(3000);
    check(/Tentar de novo/.test(yesTxt), 'queda no meio: botão para tentar de novo (' + yesTxt + ')');
    if (!(await page.inputValue('#del-pass'))) await page.fill('#del-pass', 'senha123');
    await page.click('#del-yes');
    await page.waitForFunction(() => /excluída/.test(document.body.innerText), null, { timeout: 60000 });
    await page.waitForSelector('#login:not([hidden])', { timeout: 20000 });
    check(/Sua conta foi excluída/.test(await page.textContent('#login-msg')), 'aviso “Sua conta foi excluída” na tela de entrada');
    const ls = await page.evaluate(() => Object.keys(localStorage).filter((k) => /^(goals|desafio)/.test(k) && !/tema|theme|ordem|order/.test(k)));
    check(ls.length === 0 || ls.every((k) => !/espelho|mirror|cache/.test(k)), 'aparelho limpo: ' + JSON.stringify(ls));
    await ctx.close();

    // conferência no banco e no Auth
    st = await U.store();
    check(!(await U.canSignIn(ex)), 'conta da X apagada no Auth');
    check(!st['metas/' + id('solo')], 'meta só da X apagada');
    check(!st['metas/' + id('lix')], 'meta da lixeira da X apagada');
    const comp = st['metas/' + id('comp')];
    check(comp && comp.owner === y && JSON.stringify(comp.members) === JSON.stringify([y, z]), 'compartilhada passou para Y (quem entrou primeiro): ' + JSON.stringify(comp && { o: comp.owner === y, m: comp.members.length }));
    check(comp && !(comp.roles || {})[y] && !(comp.quotas || {})[x] && (comp.quotas || {})[y] === 60, 'compartilhada: Y sem “só acompanha”, cota da X removida, cota da Y mantida');
    check(comp && comp.marks && comp.marks['1'] && comp.marks['2'], 'compartilhada: marcações continuam');
    const dey = st['metas/' + id('dey')];
    check(dey && dey.owner === y && JSON.stringify(dey.members) === JSON.stringify([y]) && !(dey.roles || {})[x] && !(dey.quotas || {})[x], 'meta da Y: X saiu, papel e cota dela removidos');
    check(!!st['metas/' + id('outra')], 'meta só da Y intacta');
    check(!Object.entries(st).some(([k, v]) => k.startsWith('convites/') && v.owner === x), 'convites da X apagados');
    check(!!st['convites/' + id('convitedayaaaaaaaaaaaaa1')], 'convite da Y intacto');
    check(!st['usuarios/' + x] && !!st['usuarios/' + y], 'perfil da X apagado, da Y intacto');
    check(!Object.values(st).some((v) => Array.isArray(v.members) && v.members.includes(x)) && !Object.values(st).some((v) => v.owner === x), 'nenhum documento com a X como dona ou participante');

    // a Y continua com a meta, como dona, no app
    const c2 = await b.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 1 });
    await c2.addInitScript(U.SKIP_WELCOME);
    const p2 = await c2.newPage();
    await U.preparePage(p2);
    await p2.goto(U.APP);
    await p2.waitForSelector('#login:not([hidden])', { timeout: 20000 });
    await p2.fill('#login-email', 'q1-y' + stamp + '@exemplo.com');
    await p2.fill('#login-pass', 'senha123');
    await p2.click('#login-btn');
    await p2.waitForFunction(() => /Compartilhada da X/.test(document.body.innerText), null, { timeout: 20000 }).catch(() => {});
    const t = await p2.evaluate(() => document.body.innerText);
    check(/Compartilhada da X/.test(t) && /Meta da Y/.test(t) && !/Lixeira da X/.test(t), 'Y vê a compartilhada e a dela no app');
    await c2.close();
  } catch (e) {
    check(false, 'erro inesperado: ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
})();
