// Agente 7: sincronização simultânea com 3 pessoas (Firestore do emulador).
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-7-sincronia.test.js
const U = require('./qa-7-util');
const { check, section, sleep } = U;

const isOn = (P, n) => P.page.$eval('#grid .tile[data-n="' + n + '"]', (e) => e.classList.contains('on'));

(async () => {
  const browser = await U.launch();
  try {
    const [A, B, C] = await Promise.all(['Ana', 'Beto', 'Caio'].map(U.makeAccount));
    const id = await U.seedMeta(A, [A, B, C]);
    const ana = await U.person(browser, A);
    const beto = await U.person(browser, B);
    const caio = await U.person(browser, C);
    const all = [ana, beto, caio];
    await Promise.all(all.map((P) => U.openMeta(P, id)));
    await sleep(800);

    await section('Tempo de chegada e aviso “X marcou R$ Y”', async () => {
      await Promise.all(all.map(U.clearToasts));
      const t0 = Date.now();
      await U.tile(ana, 1);
      const w = (P) => U.waitFor(P, () => document.querySelector('#grid .tile[data-n="1"]').classList.contains('on'), null, 8000).then((ok) => ok ? Date.now() - t0 : -1);
      const [tb, tc] = await Promise.all([w(beto), w(caio)]);
      console.log('    chegou em Beto ' + tb + ' ms, Caio ' + tc + ' ms');
      check(tb > 0 && tb < 3000 && tc > 0 && tc < 3000, 'atualização chega em menos de 3 s');
      await sleep(600);
      const [xa, xb, xc] = await Promise.all(all.map(U.toasts));
      console.log('    ', JSON.stringify({ xa, xb, xc }));
      check(xb.some((x) => /^Ana marcou R\$\s?10\.$/.test(x)) && xc.some((x) => /^Ana marcou R\$\s?10\.$/.test(x)), 'Beto e Caio: “Ana marcou R$ 10.”');
      check(!xa.some((x) => /Ana marcou|outro aparelho/.test(x)), 'Ana não recebe aviso da própria ação');
    });

    await section('Duas pessoas marcando quadradinhos diferentes ao mesmo tempo', async () => {
      await Promise.all(all.map(U.clearToasts));
      await Promise.all([U.tile(ana, 2), U.tile(beto, 3), U.tile(caio, 4)]);
      await sleep(2500);
      const db = await U.getDoc('metas/' + id);
      check(db.marks['2'] && db.marks['2'].by === A.uid && db.marks['3'] && db.marks['3'].by === B.uid && db.marks['4'] && db.marks['4'].by === C.uid, 'banco com as três marcações e quem fez');
      for (const P of all) {
        const s = await Promise.all([2, 3, 4].map((n) => isOn(P, n)));
        check(s.every(Boolean), P.acc.name + ' vê os três quadradinhos marcados');
      }
      const xa = await U.toasts(ana);
      console.log('    avisos de Ana', JSON.stringify(xa));
      check(!xa.some((x) => /Ana marcou/.test(x)), 'Ana não é avisada da própria marcação');
      const rows = await U.peopleText(caio);
      check(/R\$\s?30 · /.test(rows[0]) && /R\$\s?30 · /.test(rows[1]) && /R\$\s?40 · /.test(rows[2]), 'contribuição atualizada para Caio: ' + JSON.stringify(rows));
    });

    await section('Duas pessoas marcando o MESMO quadradinho ao mesmo tempo', async () => {
      await Promise.all([U.tile(ana, 5), U.tile(beto, 5)]);
      await sleep(3000);
      const db = await U.getDoc('metas/' + id);
      check(!!db.marks['5'], 'quadradinho 5 marcado no banco (by=' + (db.marks['5'] || {}).by + ')');
      const states = await Promise.all(all.map((P) => isOn(P, 5)));
      check(states.every(Boolean), 'todos veem o 5 marcado');
      const lbl = await Promise.all(all.map((P) => P.page.$eval('#grid .tile[data-n="5"]', (e) => e.getAttribute('aria-label'))));
      const by = db.marks['5'].by === A.uid ? 'Ana' : 'Beto';
      check(lbl.every((l) => l.indexOf(by) !== -1), 'todos mostram “marcado por ' + by + '”: ' + JSON.stringify(lbl));
      const tot = await Promise.all(all.map((P) => P.page.$eval('.g-contrib-total', (e) => e.textContent)));
      check(new Set(tot).size === 1, 'mesmo total de contribuição em todos: ' + tot[0]);
      // os dois desmarcam juntos
      await Promise.all([U.tile(ana, 5), U.tile(beto, 5)]);
      await sleep(2500);
      const db2 = await U.getDoc('metas/' + id);
      check(!db2.marks['5'], 'desmarcado no banco');
      const st2 = await Promise.all(all.map((P) => isOn(P, 5)));
      check(st2.every((x) => !x), 'todos veem o 5 desmarcado');
    });

    await section('Toques duplos rápidos no mesmo quadradinho', async () => {
      await beto.page.dblclick('#grid .tile[data-n="6"]');
      await sleep(2000);
      const db = await U.getDoc('metas/' + id);
      const on = await isOn(beto, 6);
      check(!!db.marks['6'] === on, 'tela e banco iguais depois do toque duplo (marcado=' + on + ')');
      const onA = await isOn(ana, 6);
      check(onA === on, 'Ana vê o mesmo estado');
    });

    // As duas seções abaixo falham na 3.7 (erro da frente 3, “Ajustar a meta”, reportado ao supervisor).
    await section('Beto marca enquanto Ana ajusta a meta', async () => {
      // Ana abre o ajuste e aumenta a meta de 600 para 800
      await ana.page.click('#f3-adjust-btn');
      await ana.page.waitForSelector('#f3-a-goal');
      await ana.page.fill('#f3-a-goal', '800');
      await ana.page.dispatchEvent('#f3-a-goal', 'input');
      await sleep(400);
      // Beto marca o 9 (R$ 90) quase junto com o “Salvar ajustes”
      await Promise.all([U.tile(beto, 9), (async () => { await sleep(30); await ana.page.click('#f3-a-save'); })()]);
      await sleep(3000);
      const db = await U.getDoc('metas/' + id);
      const marked = Object.keys(db.marks).map((k) => [k, db.values[k - 1], db.marks[k].by === B.uid ? 'B' : db.marks[k].by === A.uid ? 'A' : 'C']);
      console.log('    banco', db.goal, JSON.stringify(db.values), JSON.stringify(marked));
      check(db.values.reduce((a, b) => a + b, 0) === 800, 'meta ajustada para 800 no banco');
      check(marked.some((m) => m[2] === 'B' && m[1] === 90), 'o R$ 90 de Beto continua marcado depois do ajuste');
      const tb = await beto.page.$eval('#total', (e) => e.textContent);
      const ta = await ana.page.$eval('#total', (e) => e.textContent);
      check(ta === tb, 'Ana e Beto veem o mesmo total: ' + ta + ' / ' + tb);
    });

    await section('Beto marca sem internet enquanto Ana ajusta a meta', async () => {
      await beto.ctx.setOffline(true);
      await sleep(300);
      // Beto vê a cartela antiga e marca o último quadradinho
      const last = await beto.page.$$eval('#grid .tile', (l) => l.length);
      const lastVal = await beto.page.$eval('#grid .tile[data-n="' + last + '"]', (e) => e.textContent.trim());
      await U.tile(beto, last);
      await ana.page.click('#f3-adjust-btn');
      await ana.page.waitForSelector('#f3-a-goal');
      await ana.page.fill('#f3-a-goal', '700');
      await ana.page.dispatchEvent('#f3-a-goal', 'input');
      await sleep(300);
      const canSave = await ana.page.$eval('#f3-a-save', (e) => !e.disabled);
      await ana.page.click('#f3-a-save');
      await sleep(1500);
      await beto.ctx.setOffline(false);
      await sleep(5000);
      const db = await U.getDoc('metas/' + id);
      const marked = Object.keys(db.marks).map((k) => [Number(k), db.values[k - 1], db.marks[k].by === B.uid ? 'B' : db.marks[k].by === A.uid ? 'A' : 'C']);
      console.log('    Beto marcou o ' + last + ' (' + lastVal + ') sem internet; banco depois', db.goal, JSON.stringify(db.values), JSON.stringify(marked), 'save habilitado', canSave);
      const sum = marked.reduce((a, m) => a + (m[1] || 0), 0);
      // 3.8: se a posição mudou de valor no ajuste, a marcação antiga é recusada (nunca vale outro valor)
      const wrong = marked.some((m) => m[2] === 'B' && m[0] === last && String(m[1]) !== lastVal);
      check(!wrong, 'a marcação de Beto nunca vale outro valor (viu ' + lastVal + ')');
      check(marked.every((m) => m[1] != null), 'nenhuma marcação aponta para quadradinho que não existe');
      const [ta, tb] = await Promise.all([ana, beto].map((P) => P.page.$eval('#total', (e) => e.textContent)));
      check(ta === tb, 'mesmo total nos dois: ' + ta + ' / ' + tb + ' (banco ' + sum + ')');
      const s = await beto.page.evaluate(() => (document.getElementById('banner') || {}).hidden === false ? document.getElementById('banner').textContent : '');
      check(!s, 'app de Beto sem faixa de erro: ' + s);
    });
  } finally {
    await browser.close();
  }
  process.exit(U.summary() ? 1 : 0);
})();
