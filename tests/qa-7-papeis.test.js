// Agente 7: papéis “Pode marcar” / “Só acompanha” com 3 pessoas (Firestore do emulador).
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-7-papeis.test.js
const U = require('./qa-7-util');
const { check, section, sleep } = U;

async function roState(P) {
  return P.page.evaluate(() => ({
    ro: document.getElementById('grid').classList.contains('g-ro'),
    dis: document.querySelectorAll('#grid .tile[aria-disabled="true"]').length,
    tiles: document.querySelectorAll('#grid .tile').length,
    extra: (document.getElementById('f3-extra') || document.querySelector('[id*="extra"][type="button"], button[id*="extra"]') || {}).disabled,
    nameRO: document.getElementById('p-name').readOnly,
    mine: (document.querySelector('.g-mine') || {}).hidden === false ? document.querySelector('.g-mine').textContent : '',
    banner: (document.getElementById('banner') || {}).hidden === false ? document.getElementById('banner').textContent : '',
    sync: document.getElementById('app').getAttribute('data-sync')
  }));
}

(async () => {
  const browser = await U.launch();
  try {
    const [A, B, C] = await Promise.all(['Ana', 'Beto', 'Caio'].map(U.makeAccount));
    const id = await U.seedMeta(A, [A, B, C]);
    const ana = await U.person(browser, A);
    const beto = await U.person(browser, B);
    const caio = await U.person(browser, C);
    await Promise.all([ana, beto, caio].map((P) => U.openMeta(P, id)));
    await sleep(1000);

    await section('Ana muda Beto para “Só acompanha”', async () => {
      await Promise.all([ana, beto, caio].map(U.clearToasts));
      const t0 = Date.now();
      await ana.page.click('[data-g="role"][data-uid="' + B.uid + '"][data-v="view"]');
      const ok = await U.waitFor(beto, () => document.getElementById('grid').classList.contains('g-ro'), null, 8000);
      console.log('    chegou em ' + (Date.now() - t0) + ' ms');
      check(ok, 'Beto fica sem poder marcar');
      const db = await U.getDoc('metas/' + id);
      check(db.roles && db.roles[B.uid] === 'view', 'banco: roles.Beto = view');
      await sleep(800);
      const s = await roState(beto);
      console.log('   ', JSON.stringify(s));
      check(s.dis === s.tiles && s.tiles > 0, 'todos os quadradinhos com aria-disabled');
      check(s.extra === true, 'botão de depósito avulso desativado');
      check(s.nameRO, 'nome da meta só leitura');
      check(/só acompanha/.test(s.mine), 'aviso “Você só acompanha” na tela');
      const tb = await U.toasts(beto); const tc = await U.toasts(caio); const ta = await U.toasts(ana);
      console.log('    toasts', JSON.stringify({ ta, tb, tc }));
      check(tb.some((x) => /Agora você só acompanha/.test(x)), 'Beto recebe aviso');
      check(tc.some((x) => /Beto agora só acompanha/.test(x)), 'Caio recebe aviso');
      check(!ta.some((x) => /Beto agora só acompanha “/.test(x)), 'Ana não recebe aviso da própria ação');
      const peopleA = await U.peopleText(caio);
      check(/só acompanha/.test(peopleA[1]), 'lista de pessoas mostra “só acompanha” para Beto');
    });

    await section('Beto (só acompanha) tenta marcar, lançar avulso e renomear', async () => {
      await U.clearToasts(beto);
      await beto.page.click('#grid .tile[data-n="1"]', { force: true });
      await sleep(800);
      const db = await U.getDoc('metas/' + id);
      check(!db.marks['1'], 'banco sem marcação');
      const tb = await U.toasts(beto);
      check(tb.some((x) => /só acompanha/.test(x)), 'aviso ao tocar: ' + JSON.stringify(tb));
      await beto.page.fill('#p-name', 'Hack').catch(() => {});
      await beto.page.dispatchEvent('#p-name', 'change');
      await sleep(1200);
      const db2 = await U.getDoc('metas/' + id);
      check(db2.name !== 'Hack', 'nome não muda no banco');
      const s = await roState(beto);
      check(!s.banner && s.sync !== 'bad', 'app de Beto não trava com “recusou o acesso” (sync=' + s.sync + ', banner=' + s.banner.slice(0, 60) + ')');
    });

    await section('Volta para “Pode marcar”', async () => {
      await Promise.all([ana, beto, caio].map(U.clearToasts));
      await ana.page.click('[data-g="role"][data-uid="' + B.uid + '"][data-v="mark"]');
      const ok = await U.waitFor(beto, () => !document.getElementById('grid').classList.contains('g-ro'), null, 8000);
      check(ok, 'Beto volta a poder marcar');
      const db = await U.getDoc('metas/' + id);
      check(!db.roles || !db.roles[B.uid], 'banco: papel de Beto removido');
      await sleep(600);
      const s = await roState(beto);
      check(s.dis === 0 && s.extra === false && !s.nameRO && !/só acompanha/.test(s.mine), 'controles reativados: ' + JSON.stringify(s));
      const tb = await U.toasts(beto); const tc = await U.toasts(caio);
      check(tb.some((x) => /Agora você pode marcar/.test(x)), 'Beto recebe aviso');
      check(tc.some((x) => /Beto agora pode marcar/.test(x)), 'Caio recebe aviso');
      await U.tile(beto, 2);
      await sleep(1000);
      const db2 = await U.getDoc('metas/' + id);
      check(db2.marks['2'] && db2.marks['2'].by === B.uid, 'Beto marca de novo (banco)');
    });

    await section('Janela do depósito avulso aberta quando vira “Só acompanha”; tocar no nome', async () => {
      await beto.page.click('#f3-extra-btn');
      await beto.page.waitForSelector('#f3-x-value');
      await beto.page.fill('#f3-x-value', '25');
      await U.clearToasts(beto);
      await ana.page.click('[data-g="role"][data-uid="' + B.uid + '"][data-v="view"]');
      await U.waitFor(beto, () => document.getElementById('grid').classList.contains('g-ro'), null, 8000);
      await sleep(800);
      const open = await beto.page.evaluate(() => { const x = document.getElementById('f3-x-save'); return !!x && x.offsetParent !== null; });
      check(!open, 'a janela do depósito avulso fecha sozinha');
      const db = await U.getDoc('metas/' + id);
      check(!db.extras || Object.keys(db.extras).length === 0, 'nenhum avulso gravado');
      await U.clearToasts(beto);
      await beto.page.focus('#p-name');
      await sleep(300);
      check((await U.toasts(beto)).some((x) => /não pode mudar o nome/.test(x)), 'tocar no nome explica por que não dá para mudar');
      await ana.page.click('[data-g="role"][data-uid="' + B.uid + '"][data-v="mark"]');
      await U.waitFor(beto, () => !document.getElementById('grid').classList.contains('g-ro'), null, 8000);
      await sleep(500);
    });

    await section('Corrida: Beto marca sem internet enquanto vira “Só acompanha”', async () => {
      await beto.ctx.setOffline(true);
      await sleep(300);
      await U.patchFields('metas/' + id, { roles: { [B.uid]: 'view' } });
      await U.tile(beto, 3);
      await sleep(500);
      await beto.ctx.setOffline(false);
      await sleep(6000);
      const db = await U.getDoc('metas/' + id);
      check(!db.marks['3'], 'marcação recusada no banco');
      const s = await roState(beto);
      console.log('   ', JSON.stringify(s), JSON.stringify(await U.toasts(beto)));
      check(!s.banner, 'sem a faixa “O Firebase recusou o acesso desta conta” (o app continua usável)');
      check(s.ro, 'Beto agora vê “só acompanha”');
      const tile3 = await beto.page.$eval('#grid .tile[data-n="3"]', (e) => e.classList.contains('on'));
      check(!tile3, 'quadradinho 3 volta a ficar desmarcado');
      await U.patchFields('metas/' + id, { roles: {} });
      await sleep(1500);
      await U.tile(beto, 4);
      await sleep(1500);
      const db2 = await U.getDoc('metas/' + id);
      check(db2.marks['4'] && db2.marks['4'].by === B.uid, 'depois de voltar a marcar, a gravação funciona sem recarregar');
    });

    await section('Corrida: Beto renomeia sem internet enquanto vira “Só acompanha”', async () => {
      await beto.ctx.setOffline(true);
      await sleep(300);
      await U.patchFields('metas/' + id, { roles: { [B.uid]: 'view' } });
      await beto.page.fill('#p-name', 'Nome do Beto');
      await beto.page.press('#p-name', 'Tab');
      await sleep(300);
      await beto.ctx.setOffline(false);
      await sleep(6000);
      const db = await U.getDoc('metas/' + id);
      check(db.name !== 'Nome do Beto', 'nome recusado no banco');
      const s = await roState(beto);
      const nm = await beto.page.$eval('#p-name', (e) => e.value);
      check(!s.banner, 'sem a faixa de acesso recusado');
      check(nm === db.name, 'o campo volta ao nome do banco: ' + nm);
      await U.patchFields('metas/' + id, { roles: {} });
    });
    await section('Corrida: Caio marca sem internet enquanto é removido da meta', async () => {
      await caio.ctx.setOffline(true);
      await sleep(300);
      await U.tile(caio, 7);
      const db0 = await U.getDoc('metas/' + id);
      await U.patchFields('metas/' + id, { members: db0.members.filter((u) => u !== C.uid) });
      await caio.ctx.setOffline(false);
      await sleep(6000);
      const db = await U.getDoc('metas/' + id);
      check(!db.marks['7'], 'marcação de Caio recusada');
      const st = await caio.page.evaluate(() => ({ banner: (document.getElementById('banner') || {}).hidden === false ? document.getElementById('banner').textContent : '', hash: location.hash }));
      console.log('   ', JSON.stringify(st), JSON.stringify(await U.toasts(caio)));
      check(!st.banner, 'app de Caio sem a faixa de acesso recusado');
    });
  } finally {
    await browser.close();
  }
  process.exit(U.summary() ? 1 : 0);
})();
