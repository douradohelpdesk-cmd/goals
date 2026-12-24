// Agente 6: remover pessoa, sair da meta, avisos com nomes, passar a meta, limite de 20 pessoas.
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-6-pessoas.test.js
const U = require('./qa-6-util');
const { check, section, sleep, toast, waitToast } = U;

(async () => {
  const browser = await U.launch();
  try {
    const [A, B, C, D] = await Promise.all(['Ana', 'Beto', 'Caio', 'Dani'].map((n) => U.makeAccount(n)));
    const ana = await U.login(browser, A);
    const beto = await U.login(browser, B);
    const caio = await U.login(browser, C);
    const metaName = 'Carro ' + U.RUN;
    const metaId = await U.createMeta(ana, metaName);
    await U.openMeta(ana, metaId);
    const link = await U.getInviteLink(ana, false);
    const linkOne = await U.getInviteLink(ana, true);
    await U.acceptInvite(beto, link);
    await U.acceptInvite(caio, link);
    await sleep(15000); // quem acabou de entrar não recebe avisos da própria meta por uns segundos

    await section('Lista de pessoas e avisos de entrada', async () => {
      const people = await ana.page.$$eval('#p-people .p-name', (l) => l.map((e) => e.textContent));
      check(people.length === 3 && /^Beto/.test(people[1]) && /^Caio/.test(people[2]), 'Ana vê os 3 nomes: ' + JSON.stringify(people));
      await U.openMeta(beto, metaId);
      const pb = await beto.page.$$eval('#p-people .p-name', (l) => l.map((e) => e.textContent));
      check(/^Ana.*criou a meta/.test(pb[0]) && /^Beto.*você/.test(pb[1]) && /^Caio/.test(pb[2]), 'Beto vê os nomes: ' + JSON.stringify(pb));
      check(await beto.page.$$eval('.p-remove', (l) => l.length) === 0, 'Beto não vê “Remover”');
      check(await beto.page.$eval('#invite-btn', (e) => e.hidden), 'Beto não vê “Convidar”');
      check(!(await beto.page.$eval('#leave-btn', (e) => e.hidden)), 'Beto vê “Sair da meta”');
      check(await ana.page.$eval('#leave-btn', (e) => e.hidden), 'Ana (dona) não vê “Sair da meta”');
    });

    await section('Beto marca, Ana remove Caio', async () => {
      await U.openMeta(caio, metaId);
      await caio.page.click('#grid .tile:nth-child(2)');
      await sleep(5000);
      await ana.page.click('.p-remove[data-uid="' + C.uid + '"]');
      const txt = await ana.page.$eval('#remove-text', (e) => e.textContent);
      check(/Remover Caio de “Carro/.test(txt), 'confirmação: ' + txt);
      check(/links de convite desta meta também serão cancelados/.test(txt), 'confirmação avisa que os links de convite serão cancelados');
      await ana.page.click('#remove-yes');
      await sleep(2000);
      const t = await toast(ana);
      console.log('    aviso para Ana: ' + t);
      check(/Você removeu Caio de/.test(t), 'aviso para Ana: ' + t);
      const meta = await U.dbGet('metas/' + metaId);
      check(!meta.members.includes(C.uid) && meta.members.length === 2, 'banco: Caio fora de members');
      check(meta.marks && meta.marks['2'] && meta.marks['2'].by === C.uid, 'marcação de Caio continua');
      await waitToast(caio, /não está mais/);
      const tc = await toast(caio);
      console.log('    aviso para Caio: ' + tc + ' | tela: ' + (await caio.page.evaluate(() => location.hash + ' home=' + !document.getElementById('view-home').hidden)));
      check(/não está mais na sua lista/.test(tc), 'Caio recebe aviso');
      check(await caio.page.evaluate(() => !document.getElementById('view-home').hidden), 'Caio volta para o início');
      check(await waitToast(beto, /Caio saiu/), 'Beto vê aviso com o nome de Caio: ' + (await toast(beto)));
      // contribuição de quem saiu aparece como “quem saiu”
      const contrib = await ana.page.$eval('.g-contrib', (e) => e.textContent).catch(() => '');
      console.log('    contribuição: ' + contrib);
    });

    await section('Caio tenta voltar com o link antigo; e com uso único', async () => {
      await sleep(4000);
      // 3.8: remover alguém cancela os links da meta, então o link antigo não serve mais
      let t = await U.acceptInvite(caio, link);
      check(!/Agora você participa/.test(t), 'Caio NÃO volta pelo link antigo (cancelado ao remover): ' + t);
      const metaAntes = await U.dbGet('metas/' + metaId);
      check(!metaAntes.members.includes(C.uid), 'banco: Caio continua fora');
      // Ana gera um link novo e Caio entra por ele
      await U.openMeta(ana, metaId);
      const link2 = await U.getInviteLink(ana, false);
      await sleep(1500);
      t = await U.acceptInvite(caio, link2);
      check(/Agora você participa/.test(t), 'Caio entra pelo link novo: ' + t);
      await sleep(1500);
      check(await waitToast(ana, /Caio entrou/), 'Ana vê Caio entrou: ' + (await toast(ana)));
    });

    await section('Beto sai da meta', async () => {
      await U.openMeta(beto, metaId);
      await beto.page.click('#leave-btn');
      const txt = await beto.page.$eval('#leave-text', (e) => e.textContent);
      check(/Sair de “Carro/.test(txt), 'confirmação: ' + txt);
      await beto.page.click('#leave-yes');
      await sleep(2000);
      check(/Você saiu de/.test(await toast(beto)), 'Beto: ' + (await toast(beto)));
      check(await beto.page.evaluate(() => !document.getElementById('view-home').hidden), 'Beto no início');
      const meta = await U.dbGet('metas/' + metaId);
      check(!meta.members.includes(B.uid), 'banco: Beto fora');
      check(await waitToast(ana, /Beto saiu de/), 'Ana: ' + (await toast(ana)));
      check(await waitToast(caio, /Beto saiu de/), 'Caio (entrou há poucos segundos) também vê: ' + (await toast(caio)));
      const homeB = await beto.page.$$eval('#view-home', (l) => l[0].textContent);
      check(homeB.indexOf(metaName) === -1, 'meta some da lista de Beto');
    });

    await section('Passar a meta para Caio', async () => {
      // Caio “só acompanha” antes de virar dono
      await U.openMeta(ana, metaId);
      await ana.page.click('[data-g="role"][data-uid="' + C.uid + '"][data-v="view"]');
      await sleep(1200);
      await ana.page.click('[data-g="transfer"]');
      await ana.page.selectOption('[data-g="to"]', C.uid);
      const ct = await ana.page.$eval('[data-g="transfer-text"]', (e) => e.textContent).catch(() => '');
      check(/Passar “Carro.*para Caio/.test(ct), 'texto de confirmação: ' + ct);
      const invBefore = (await U.dbGet('convites')) || [];
      check(invBefore.filter((i) => i.metaId === metaId).length >= 1, 'antes: convite da meta no banco (o link novo; os antigos foram cancelados ao remover Caio)');
      await ana.page.click('[data-g="transfer-yes"]');
      check(await waitToast(caio, /passou .* para você/), 'Caio: ' + (await toast(caio)));
      await sleep(2500);
      const meta = await U.dbGet('metas/' + metaId);
      check(meta.owner === C.uid && !(meta.roles || {})[C.uid], 'banco: owner = Caio e sem “só acompanha”');
      const invAfter = ((await U.dbGet('convites')) || []).filter((i) => i.metaId === metaId);
      check(invAfter.length === 0, 'convites antigos apagados: ' + invAfter.length);
      check(await ana.page.$eval('#invite-btn', (e) => e.hidden), 'Ana não vê mais “Convidar”');
      check(await ana.page.$eval('.g-owner', (e) => e.hidden), 'Ana não vê mais o painel de quem criou');
      check(!(await ana.page.$eval('#leave-btn', (e) => e.hidden)), 'Ana passa a ver “Sair da meta”');
      check(await ana.page.$eval('.g-oneuse', (e) => e.hidden), 'Ana não vê “Uso único”');
      check(await ana.page.$eval('.g-invites', (e) => e.hidden), 'Ana não vê a lista de convites');
      await U.openMeta(caio, metaId);
      check(!(await caio.page.$eval('.g-owner', (e) => e.hidden)), 'Caio vê o painel de quem criou');
      check(!(await caio.page.$eval('#invite-btn', (e) => e.hidden)), 'Caio vê “Convidar”');
      check(await caio.page.$eval('#leave-btn', (e) => e.hidden), 'Caio não vê “Sair”');
      check(await caio.page.$$eval('.p-remove', (l) => l.length) === 1, 'Caio pode remover Ana');
      const pc = await caio.page.$$eval('#p-people .p-name', (l) => l.map((e) => e.textContent));
      check(/^Caio.*criou a meta/.test(pc.find((x) => /^Caio/.test(x)) || ''), 'lista marca Caio como responsável: ' + JSON.stringify(pc));
      // Caio convida Dani
      const l2 = await U.getInviteLink(caio, false);
      const doc = await U.dbGet('convites/' + l2.split('#convite-')[1]);
      check(doc && doc.owner === C.uid && doc.ownerName === 'Caio', 'convite novo em nome de Caio');
      const dani = await U.login(browser, D);
      // link antigo de Ana não funciona
      let t = await U.openInvite(dani, link);
      check(/não existe mais/.test(t), 'link antigo de Ana: ' + t);
      t = await U.acceptInvite(dani, l2);
      check(/Agora você participa/.test(t), 'Dani entra pelo link de Caio: ' + t);
      check(await waitToast(ana, /Dani entrou/), 'Ana vê Dani entrou: ' + (await toast(ana)));
      await dani.ctx.close();
    });
  } finally {
    await browser.close();
  }
  process.exit(U.summary() ? 1 : 0);
})();
