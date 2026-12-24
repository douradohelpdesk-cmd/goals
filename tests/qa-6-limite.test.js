// Agente 6: limite de 20 pessoas numa meta (interface e banco).
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-6-limite.test.js
const U = require('./qa-6-util');
const { check, section, sleep, toast } = U;

(async () => {
  const browser = await U.launch();
  try {
    const [A, B, C] = await Promise.all(['Ana', 'Beto', 'Caio'].map((n) => U.makeAccount(n)));
    const ana = await U.login(browser, A);
    const metaId = await U.createMeta(ana, 'Festa ' + U.RUN);
    await U.openMeta(ana, metaId);
    const link = await U.getInviteLink(ana, false);
    const fake = []; for (let i = 1; i <= 18; i++) fake.push('pessoa' + i + U.RUN);
    await U.dbPatch('metas/' + metaId, { members: [A.uid].concat(fake) });
    await sleep(1500);

    await section('19 → 20 pessoas', async () => {
      const beto = await U.login(browser, B);
      const t = await U.acceptInvite(beto, link);
      check(/Agora você participa/.test(t), 'Beto é a 20ª pessoa: ' + t);
      check((await U.dbGet('metas/' + metaId)).members.length === 20, 'banco: 20 pessoas');
      await beto.ctx.close();
    });

    await section('21ª pessoa', async () => {
      await sleep(1000);
      await U.openMeta(ana, metaId);
      const inv = await ana.page.evaluate(() => ({ btn: !document.getElementById('invite-btn').hidden, txt: document.getElementById('p-people-box').textContent }));
      check(!inv.btn && /20 pessoas/.test(inv.txt), 'Ana: sem “Convidar por link” e com aviso do limite');
      const caio = await U.login(browser, C);
      const t = await U.acceptInvite(caio, link);
      check(/20 pessoas/.test(t), 'Caio barrado com mensagem que cita o limite: ' + t);
      check((await U.dbGet('metas/' + metaId)).members.length === 20, 'banco: continua com 20');
      await caio.ctx.close();
    });
  } finally {
    await browser.close();
  }
  process.exit(U.summary() ? 1 : 0);
})();
