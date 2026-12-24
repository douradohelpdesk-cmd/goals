// Agente 7: cotas com 3 pessoas (Firestore do emulador).
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-7-cotas.test.js
const U = require('./qa-7-util');
const { check, section, sleep } = U;

async function setQuota(P, uid, text) {
  const sel = '[data-g="quota"][data-uid="' + uid + '"]';
  await P.page.fill(sel, text);
  await P.page.press(sel, 'Enter');
  await sleep(900);
}
const quotaVal = (P, uid) => P.page.$eval('[data-g="quota"][data-uid="' + uid + '"]', (e) => e.value);
const warn = (P) => P.page.evaluate(() => { const w = document.querySelector('.g-owner .g-warn, .g-owner .g-sum-ok'); return w ? w.textContent : ''; });
const mine = (P) => P.page.evaluate(() => { const m = document.querySelector('.g-mine'); return m && !m.hidden ? m.textContent : ''; });

(async () => {
  const browser = await U.launch();
  try {
    const [A, B, C] = await Promise.all(['Ana', 'Beto', 'Caio'].map(U.makeAccount));
    // meta de R$ 1.000 (não divide em 3 sem centavos)
    const id = await U.seedMeta(A, [A, B, C], { values: [100, 100, 100, 100, 100, 100, 100, 100, 100, 100] });
    const ana = await U.person(browser, A);
    const beto = await U.person(browser, B);
    await U.openMeta(ana, id); await U.openMeta(beto, id);

    await section('Ligar cotas: divide igualmente com centavos, soma exata', async () => {
      await U.clearToasts(beto);
      await ana.page.click('[data-g="quotas"]');
      await sleep(1200);
      const db = await U.getDoc('metas/' + id);
      const raw = await U.getRaw('metas/' + id);
      console.log('    banco', JSON.stringify(db.quotas), JSON.stringify(raw.quotas));
      const vals = [db.quotas[A.uid], db.quotas[B.uid], db.quotas[C.uid]];
      check(JSON.stringify(vals) === JSON.stringify([333.34, 333.33, 333.33]), 'cotas 333,34 / 333,33 / 333,33');
      check(Math.round(vals.reduce((a, b) => a + b, 0) * 100) === 100000, 'soma exata de R$ 1.000,00');
      check(/exatamente/.test(await warn(ana)), 'mensagem “somam exatamente”');
      check(await quotaVal(ana, A.uid) === '333,34', 'campo mostra 333,34');
      const ok = await U.waitFor(beto, () => /Sua cota/.test(document.querySelector('.g-mine').textContent), null, 6000);
      check(ok, 'Beto vê o cartão “Sua cota”');
      const m = await mine(beto);
      check(/R\$\s?333,33/.test(m) && /faltam/.test(m), 'cartão de Beto: ' + m);
      const tb = await U.toasts(beto);
      check(tb.some((x) => /Sua cota.*333,33/.test(x)), 'Beto recebe aviso da cota: ' + JSON.stringify(tb));
      const pl = await U.peopleText(ana);
      check(/Cota de R\$\s?333,33: faltam R\$\s?333,33/.test(pl[1]), 'linha de Beto na lista: ' + pl[1]);
    });

    await section('Editar a cota de Beto', async () => {
      const cases = [
        ['250,50', 250.5, '250,5'],
        ['1.250,50', 1250.5, '1250,5'],
        ['250.5', 250.5, '250,5'],
        ['R$ 300', 300, '300'],
        ['1.000', 1000, '1000']
      ];
      for (const [txt, val, shown] of cases) {
        await setQuota(ana, B.uid, txt);
        const db = await U.getDoc('metas/' + id);
        check(db.quotas[B.uid] === val, '“' + txt + '” grava ' + val + ' (banco: ' + db.quotas[B.uid] + ')');
        const v = await quotaVal(ana, B.uid);
        check(v === shown || v === shown + '0', 'campo mostra ' + v);
      }
      await setQuota(ana, B.uid, '1.250,50');
      const w = await warn(ana);
      check(/somam R\$\s?1\.917,17/.test(w) && /Passam R\$\s?917,17/.test(w), 'aviso de soma maior: ' + w);
      const okB = await U.waitFor(beto, () => /1\.250,50/.test(document.querySelector('.g-mine').textContent), null, 6000);
      check(okB, 'Beto vê a nova cota de R$ 1.250,50 (maior que a meta)');
      await setQuota(ana, B.uid, '100');
      const w2 = await warn(ana);
      check(/Faltam R\$\s?233,33/.test(w2), 'aviso de soma menor: ' + w2);
      // inválidos
      await U.clearToasts(ana);
      for (const bad of ['abc', '-5', '250,555', '1,250.50']) {
        await setQuota(ana, B.uid, bad);
        const db = await U.getDoc('metas/' + id);
        check(db.quotas[B.uid] === 100, '“' + bad + '” recusado, banco continua 100');
        check(await quotaVal(ana, B.uid) === '100', 'campo volta a 100');
      }
      check((await U.toasts(ana)).some((x) => /Digite um valor em reais/.test(x)), 'aviso de valor inválido');
      // vazio e zero tiram a cota da pessoa
      await setQuota(ana, B.uid, '');
      let db = await U.getDoc('metas/' + id);
      check(!(B.uid in db.quotas), 'vazio: cota de Beto removida do banco');
      const pl = await U.peopleText(ana);
      check(/Sem cota/.test(pl[1]), 'lista mostra “Sem cota”');
      const okB2 = await U.waitFor(beto, () => !/Sua cota/.test(document.querySelector('.g-mine').textContent) || document.querySelector('.g-mine').hidden, null, 6000);
      check(okB2, 'cartão “Sua cota” some para Beto');
      await setQuota(ana, B.uid, '50');
      await setQuota(ana, B.uid, '0');
      db = await U.getDoc('metas/' + id);
      check(!(B.uid in db.quotas), '0: cota de Beto removida do banco');
      check(await quotaVal(ana, B.uid) === '', 'campo vazio com “sem cota”');
    });

    await section('Beto marca e o cartão atualiza; cota cumprida', async () => {
      await setQuota(ana, B.uid, '150');
      await sleep(800);
      await U.tile(beto, 1);
      await sleep(1200);
      let m = await mine(beto);
      check(/guardou R\$\s?100, faltam R\$\s?50/.test(m), 'Beto: guardou 100, faltam 50: ' + m);
      await U.tile(beto, 2);
      await sleep(1200);
      m = await mine(beto);
      check(/cumpriu a sua parte/.test(m), 'Beto cumpriu: ' + m);
      const pl = await U.peopleText(ana);
      check(/cumprida/.test(pl[1]), 'Ana vê “cumprida”: ' + pl[1]);
    });

    await section('Dividir igualmente de novo', async () => {
      await ana.page.click('[data-g="split"]');
      await sleep(1000);
      const db = await U.getDoc('metas/' + id);
      check(db.quotas[A.uid] === 333.34 && db.quotas[B.uid] === 333.33 && db.quotas[C.uid] === 333.33, 'volta a 333,34/333,33/333,33');
    });

    await section('Quem sai e quem é removido perde a cota', async () => {
      const caio = await U.person(browser, C);
      await U.openMeta(caio, id);
      await caio.page.click('#leave-btn');
      await sleep(300);
      const yes = await caio.page.$('#leave-yes');
      if (yes) await yes.click();
      await sleep(1500);
      let db = await U.getDoc('metas/' + id);
      check(db.members.indexOf(C.uid) === -1, 'Caio saiu (banco)');
      check(!(C.uid in (db.quotas || {})), 'cota de Caio apagada ao sair');
      await caio.ctx.close();
      await sleep(800);
      const w = await warn(ana);
      check(/Faltam R\$\s?333,33/.test(w), 'Ana vê o aviso de que as cotas não fecham: ' + w);
      // Ana remove Beto
      await ana.page.click('.p-remove[data-uid="' + B.uid + '"]');
      await sleep(300);
      const ry = await ana.page.$('#remove-yes');
      if (ry) await ry.click();
      await sleep(1500);
      db = await U.getDoc('metas/' + id);
      check(db.members.indexOf(B.uid) === -1, 'Beto removido (banco)');
      check(!(B.uid in (db.quotas || {})), 'cota de Beto apagada ao remover');
      const hidden = await ana.page.$eval('.g-owner', (e) => e.hidden);
      check(hidden, 'painel de cotas some quando Ana fica sozinha');
      const m = await mine(ana);
      check(!/Sua cota/.test(m), 'Ana sozinha não vê “Sua cota”');
    });

    await section('Desligar as cotas', async () => {
      const id2 = await U.seedMeta(A, [A, B], { quotas: { [A.uid]: 300, [B.uid]: 300 } });
      await sleep(1500);
      await U.openMeta(ana, id2); await U.openMeta(beto, id2);
      await sleep(1200);
      check(/Sua cota/.test(await mine(beto)), 'Beto vê a cota');
      await U.clearToasts(beto);
      await ana.page.click('[data-g="quotas"]');
      await sleep(1500);
      const raw = await U.getRaw('metas/' + id2);
      check(!raw.quotas, 'campo quotas apagado do banco');
      check(!/Sua cota/.test(await mine(beto)), 'cartão some para Beto');
      check((await U.toasts(beto)).some((x) => /não tem mais cota/.test(x)), 'Beto recebe aviso');
      // apagar a única cota restante desliga
      await ana.page.click('[data-g="quotas"]');
      await sleep(1000);
      await setQuota(ana, A.uid, '');
      await setQuota(ana, B.uid, '');
      const raw2 = await U.getRaw('metas/' + id2);
      check(!raw2.quotas || Object.keys(raw2.quotas.mapValue.fields || {}).length === 0, 'sem nenhuma cota, o campo some: ' + JSON.stringify(raw2.quotas));
      const sw = await ana.page.$eval('[data-g="quotas"]', (e) => e.getAttribute('aria-checked'));
      check(sw === 'false', 'chave “Dividir em cotas” desligada');
    });
    await section('Sobra de cota de quem saiu pelo app antigo não liga as cotas', async () => {
      const id3 = await U.seedMeta(A, [A, B], { quotas: { semconta: 300 } });
      await sleep(1500);
      await U.openMeta(ana, id3);
      await sleep(1200);
      const sw = await ana.page.$eval('[data-g="quotas"]', (e) => e.getAttribute('aria-checked'));
      check(sw === 'false', 'chave aparece desligada');
      await ana.page.click('[data-g="quotas"]');
      await sleep(1200);
      const db = await U.getDoc('metas/' + id3);
      check(db.quotas[A.uid] === 300 && db.quotas[B.uid] === 300 && !('semconta' in db.quotas), 'ligar divide entre quem está na meta: ' + JSON.stringify(db.quotas));
    });
  } finally {
    await browser.close();
  }
  process.exit(U.summary() ? 1 : 0);
})();
