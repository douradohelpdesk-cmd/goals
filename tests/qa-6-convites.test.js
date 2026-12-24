// Agente 6: convites (comum e uso único), link do WhatsApp, lista e cancelar, vencido, cancelado,
// uso único usado duas vezes, meta na lixeira, quem já participa, código inválido, “Agora não”.
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-6-convites.test.js
const U = require('./qa-6-util');
const { check, section, sleep, toast, waitToast } = U;

(async () => {
  const browser = await U.launch();
  try {
    const [A, B, C, D] = await Promise.all(['Ana', 'Beto', 'Caio', 'Dani'].map((n) => U.makeAccount(n)));
    const ana = await U.login(browser, A);
    const beto = await U.login(browser, B);
    const caio = await U.login(browser, C);
    const metaName = 'Viagem ' + U.RUN;
    const metaId = await U.createMeta(ana, metaName);
    check(!!metaId, 'Ana cria a meta ' + metaId);
    let linkMany, linkOne;

    await section('Gerar convite comum: link, WhatsApp, banco', async () => {
      await U.openMeta(ana, metaId);
      linkMany = await U.getInviteLink(ana, false);
      check(/^http:\/\/127\.0\.0\.1:5616\/#convite-[a-z0-9]{24}$/.test(linkMany), 'link sem ?emu e com 24 caracteres: ' + linkMany);
      const code = linkMany.split('#convite-')[1];
      const doc = await U.dbGet('convites/' + code);
      check(doc && doc.metaId === metaId && doc.owner === A.uid && doc.metaName === metaName && doc.ownerName === 'Ana' && !doc.oneUse, 'convite gravado: ' + JSON.stringify(doc));
      const days = doc ? (doc.expiresAt - Date.now()) / 86400000 : 0;
      check(days > 6.9 && days <= 7, 'validade de 7 dias: ' + days.toFixed(3));
      const wa = await ana.page.$eval('#invite-wa', (e) => e.href);
      const text = decodeURIComponent(wa.split('?text=')[1] || '');
      check(wa.indexOf('https://wa.me/?text=') === 0 && text === 'Ana convidou você para guardar junto na meta “' + metaName + '” no Goals: ' + linkMany, 'texto do WhatsApp: ' + text);
      const help = await ana.page.$eval('.invite-help', (e) => e.textContent);
      check(/várias|quem entrar/.test(help), 'ajuda do link comum: ' + help);
      // tocar de novo não cria outro convite
      await ana.page.evaluate(() => { document.getElementById('invite-box').hidden = true; });
      await ana.page.evaluate(() => window.dispatchEvent(new Event('hashchange')));
      await sleep(300);
      await ana.page.evaluate(() => { document.getElementById('settings-project').open = true; });
      await ana.page.click('#invite-btn');
      await sleep(800);
      check((await ana.page.$eval('#invite-link', (e) => e.value)) === linkMany, 'reabrir mostra o mesmo link');
      // copiar
      await ana.ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://127.0.0.1:5616' });
      await ana.page.click('#invite-copy');
      await sleep(300);
      const clip = await ana.page.evaluate(() => navigator.clipboard.readText());
      check(clip === linkMany && /copiado/.test(await toast(ana)), 'copiar link: ' + clip);
    });

    await section('Gerar convite de uso único', async () => {
      linkOne = await U.getInviteLink(ana, true);
      check(linkOne !== linkMany, 'link de uso único é outro');
      const doc = await U.dbGet('convites/' + linkOne.split('#convite-')[1]);
      check(doc && doc.oneUse === true, 'convite com oneUse');
      const help = await ana.page.$eval('.invite-help', (e) => e.textContent);
      check(/uma pessoa só/.test(help), 'ajuda do uso único: ' + help);
      await sleep(800);
      const items = await ana.page.$$eval('.g-inv-list li', (l) => l.map((e) => e.textContent));
      check(items.length === 2, 'lista com 2 convites ativos: ' + JSON.stringify(items));
    });

    await section('Compartilhar (navigator.share)', async () => {
      const shared = await ana.page.evaluate(async () => {
        let got = null;
        navigator.share = (d) => { got = d; return Promise.resolve(); };
        document.getElementById('invite-box').hidden = true;
        document.getElementById('invite-btn').click();
        await new Promise((r) => setTimeout(r, 300));
        const btn = document.getElementById('invite-share');
        const visible = !btn.hidden;
        btn.click();
        return { visible, got };
      });
      check(shared.visible, 'botão Compartilhar aparece quando há navigator.share');
      check(shared.got && shared.got.url === linkOne && !/: $/.test(shared.got.text) && /“Viagem/.test(shared.got.text), 'dados do compartilhamento: ' + JSON.stringify(shared.got));
    });

    await section('Quem já participa abre o convite', async () => {
      const r = await U.openInvite(ana, linkMany);
      check(/já participa/.test(r), 'Ana (dona) abrindo o próprio link: ' + r);
    });

    await section('Uso único: Beto entra, Caio é barrado', async () => {
      let t = await U.acceptInvite(beto, linkOne);
      check(/Agora você participa/.test(t), 'Beto entra: ' + t);
      const meta = await U.dbGet('metas/' + metaId);
      check(meta.members.length === 2 && meta.members.includes(B.uid) && meta.lastInvite === linkOne.split('#convite-')[1], 'banco: Beto em members e lastInvite');
      check((await U.dbGet('convites/' + linkOne.split('#convite-')[1])) === null, 'banco: convite de uso único apagado');
      check(await waitToast(ana, /Beto entrou em/), 'Ana é avisada: ' + (await toast(ana)));
      t = await U.openInvite(caio, linkOne);
      check(/não existe mais|já foi usado/.test(t), 'Caio barrado com mensagem: ' + t);
      // Beto de novo com o mesmo link
      t = await U.openInvite(beto, linkMany);
      check(/já participa/.test(t), 'Beto com o link comum (já participa): ' + t);
      await sleep(1000);
      const items = await ana.page.$$eval('.g-inv-list li', (l) => l.map((e) => e.textContent));
      check(items.length === 1 && /várias/.test(items[0]), 'na lista de Ana, só o comum: ' + JSON.stringify(items));
    });

    await section('Uso único com duas pessoas com o cartão aberto ao mesmo tempo', async () => {
      const link = await U.getInviteLink(ana, true);
      const dani = await U.login(browser, D);
      check(!(await U.openInvite(caio, link)), 'Caio vê o cartão');
      check(!(await U.openInvite(dani, link)), 'Dani vê o cartão');
      await caio.page.click('#invite-accept');
      await sleep(2000);
      await dani.page.click('#invite-accept');
      await sleep(2500);
      const t = await toast(dani);
      check(/já foi usado|não existe mais|uso único/.test(t), 'Dani é barrada com mensagem clara: ' + t);
      const meta = await U.dbGet('metas/' + metaId);
      check(meta.members.length === 3 && !meta.members.includes(D.uid), 'banco: Dani não entrou');
      await dani.ctx.close();
    });

    await section('“Agora não” e código inválido', async () => {
      // Caio sai para testar de novo
      const dani = await U.login(browser, D);
      check(!(await U.openInvite(dani, linkMany)), 'Dani vê o cartão do link comum');
      const txt = await dani.page.$eval('#invite-text', (e) => e.textContent);
      check(/Ana convidou você para a meta “Viagem/.test(txt), 'texto do cartão: ' + txt);
      await dani.page.click('#invite-decline');
      await sleep(300);
      check(await dani.page.$eval('#invite-card', (e) => e.hidden), 'Agora não fecha o cartão');
      const stored = await dani.page.evaluate(() => localStorage.getItem('goals-convite'));
      check(!stored, 'convite esquecido no aparelho');
      await dani.page.reload();
      await sleep(3500);
      check(await dani.page.$eval('#invite-card', (e) => e.hidden), 'cartão não volta depois de recarregar');
      let r = await U.openInvite(dani, 'x#convite-abc');
      check(/incompleto/.test(r), 'código curto: ' + r);
      r = await U.openInvite(dani, 'x#convite-' + 'z'.repeat(24));
      check(/não existe|inválido/.test(r), 'código inexistente: ' + r);
      r = await U.openInvite(dani, 'x#convite-' + linkMany.split('#convite-')[1].toUpperCase() + '.');
      check(!r, 'código em maiúsculas e com ponto no fim ainda abre o convite: ' + r);
      if (!r) await dani.page.click('#invite-decline');
      await dani.ctx.close();
    });

    await section('Convite vencido e cancelado', async () => {
      const dani = await U.login(browser, D);
      const link = await U.getInviteLink(ana, false); // mesmo comum
      const code = link.split('#convite-')[1];
      // cancelar pela lista
      await ana.page.evaluate(() => { document.getElementById('invite-box').hidden = true; });
      await sleep(500);
      await ana.page.click('.g-inv-list [data-g="cancel"][data-code="' + code + '"]');
      await sleep(1200);
      check((await U.dbGet('convites/' + code)) === null, 'banco: convite cancelado apagado');
      let r = await U.openInvite(dani, link);
      check(/não existe mais/.test(r), 'convite cancelado: ' + r);
      // vencido: cria um e muda a validade
      const link2 = await U.getInviteLink(ana, false);
      check(link2 !== link, 'novo link depois de cancelar');
      const code2 = link2.split('#convite-')[1];
      await U.dbPatch('convites/' + code2, { expiresAt: Date.now() - 1000 });
      r = await U.openInvite(dani, link2);
      check(/venceu/.test(r), 'convite vencido: ' + r);
      // vencido entre abrir o cartão e aceitar: regra barra
      await U.dbPatch('convites/' + code2, { expiresAt: Date.now() + 86400000 });
      check(!(await U.openInvite(dani, link2)), 'cartão aberto');
      await U.dbPatch('convites/' + code2, { expiresAt: Date.now() - 1000 });
      await dani.page.click('#invite-accept');
      await sleep(2500);
      r = await toast(dani);
      check(/vencido|venceu|Não deu para entrar/.test(r), 'vence com o cartão aberto: ' + r);
      check(!(await U.dbGet('metas/' + metaId)).members.includes(D.uid), 'banco: Dani fora');
      await dani.ctx.close();
    });

    await section('Meta na lixeira: links deixam de valer', async () => {
      const dani = await U.login(browser, D);
      const mid = await U.createMeta(ana, 'Lixo ' + U.RUN);
      await U.openMeta(ana, mid);
      const l1 = await U.getInviteLink(ana, false);
      const l2 = await U.getInviteLink(ana, true);
      // Dani abre o cartão antes de a meta ir para a lixeira
      check(!(await U.openInvite(dani, l1)), 'Dani vê o cartão');
      await ana.page.click('#p-delete');
      await ana.page.click('#p-delete-yes');
      await sleep(2500);
      const left = ((await U.dbGet('convites')) || []).filter((i) => i.metaId === mid);
      check(left.length === 0, 'banco: convites da meta apagados ao ir para a lixeira (' + left.length + ')');
      await dani.page.click('#invite-accept');
      await sleep(2500);
      let t = await toast(dani);
      check(/cancelado|não existe|excluída/.test(t) && !/vencido ou a meta/.test(t), 'aceitar depois da lixeira: ' + t);
      t = await U.openInvite(dani, l2);
      check(/não existe mais/.test(t), 'abrir o link de uso único depois da lixeira: ' + t);
      check(!(await U.dbGet('metas/' + mid)).members.includes(D.uid), 'banco: Dani fora');
      // meta posta na lixeira por um app antigo (convite continua no banco)
      const mid2 = await U.createMeta(ana, 'Velha ' + U.RUN);
      await U.openMeta(ana, mid2);
      const l3 = await U.getInviteLink(ana, false);
      await U.dbPatch('metas/' + mid2, { deletedAt: Date.now() });
      t = await U.acceptInvite(dani, l3);
      check(/excluída/.test(t), 'convite que sobrou de meta na lixeira: ' + t);
      check(!(await U.dbGet('metas/' + mid2)).members.includes(D.uid), 'banco: Dani fora');
      await dani.ctx.close();
    });
  } finally {
    await browser.close();
  }
  process.exit(U.summary() ? 1 : 0);
})();
