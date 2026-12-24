const { chromium } = require('playwright');
// QA 1: confirmar o e-mail, abrir os Ajustes (que recarrega a conta) e depois entrar por convite.
// Antes da correção, o token continuava sem email_verified e a entrada era recusada pelas regras.
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-1-convite-token.test.js
const U = require('./qa-1-util');
(async () => {
  const st = Date.now();
  const owner = await U.newUser('q1-own' + st + '@exemplo.com', 'senha123', true);
  const email = 'q1-stale' + st + '@exemplo.com'; const uid = await U.newUser(email);
  const code = 'stale' + st + 'abcdefghijklmn';
  await U.seed({ ['metas/s' + st]: U.meta('s' + st, owner, [owner], { name: 'Meta Stale' }),
    ['convites/' + code]: { metaId: 's' + st, owner, metaName: 'Meta Stale', ownerName: 'Dono', createdAt: Date.now(), expiresAt: Date.now() + 86400000 } });
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(U.SKIP_WELCOME);
  const page = await ctx.newPage(); await U.preparePage(page);
  await page.goto(U.APP); await page.waitForSelector('#login:not([hidden])');
  await page.fill('#login-email', email); await page.fill('#login-pass', 'senha123'); await page.click('#login-btn');
  await page.waitForSelector('#login', { state: 'hidden' }); await page.waitForTimeout(2000);
  await U.verify(uid);
  await page.click('#settings-btn'); await page.waitForTimeout(1500);
  U.check(await page.isHidden('#verify-line'), 'linha “E-mail ainda não confirmado” some');
  await page.click('#sheet-close'); await page.waitForTimeout(500);
  await page.evaluate((c) => { location.hash = 'convite-' + c; }, code);
  await page.waitForSelector('#invite-card:not([hidden])', { timeout: 10000 });
  U.check(await page.isVisible('#invite-accept'), 'cartão mostra “Participar”');
  await page.click('#invite-accept'); await page.waitForTimeout(3000);
  U.check(/Agora você participa/.test(await page.textContent('#toast')), 'aviso de entrada na meta');
  const s = await U.store(); U.check(s['metas/s' + st].members.includes(uid), 'entrou na meta no banco');
  await b.close();
})();
