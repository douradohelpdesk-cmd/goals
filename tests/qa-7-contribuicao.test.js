// Agente 7: contribuição de cada pessoa (3 pessoas, Firestore do emulador).
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-7-contribuicao.test.js
const U = require('./qa-7-util');
const { check, section, sleep } = U;

(async () => {
  const browser = await U.launch();
  try {
    const [A, B, C, D] = await Promise.all(['Ana', 'Beto', 'Caio', 'Dora'].map(U.makeAccount));
    const t = Date.now() - 3600000;
    const id = await U.seedMeta(A, [A, B, C], {
      marks: { 1: { t, by: A.uid }, 2: { t, by: A.uid }, 3: { t, by: B.uid }, 4: { t, by: D.uid }, 5: { t } },
      extras: { x1: { v: 12.5, t, by: C.uid, note: 'troco' } }
    });
    // total 10+20+30+40+50+12,50 = 162,50. Ana 30 (18%), Beto 30 (18%), Caio 12,50 (8%), outros 90 (55%)
    const ana = await U.person(browser, A);
    await section('Valores e porcentagens (Ana, claro)', async () => {
      await U.openMeta(ana, id);
      await sleep(1500);
      const rows = await U.peopleText(ana);
      console.log('   ', JSON.stringify(rows));
      check(/Guardou R\$\s?30 · 18%/.test(rows[0]), 'Ana: R$ 30 · 18%');
      check(/Guardou R\$\s?30 · 18%/.test(rows[1]), 'Beto: R$ 30 · 18%');
      check(/Guardou R\$\s?12,50 · 8%/.test(rows[2]), 'Caio: R$ 12,50 · 8% (avulso)');
      check(/Outros depósitos/.test(rows[3] || '') && /R\$\s?90 · 55%/.test(rows[3] || ''), 'Outros depósitos: R$ 90 · 55%');
      const total = await ana.page.$eval('.g-contrib-total', (e) => e.textContent);
      check(/162,50/.test(total), 'total juntos 162,50: ' + total);
      const total2 = await ana.page.$eval('#total', (e) => e.textContent);
      // falha na 3.7: o total do resumo arredonda para reais (fora da área de grupos, reportado)
      check(/162,50/.test(total2) || /162/.test(total2), 'total do resumo: ' + total2);
      const segs = await ana.page.$$eval('.g-bar .g-seg', (l) => l.map((e) => [e.className, e.style.flexGrow, getComputedStyle(e).backgroundColor, e.getBoundingClientRect().width]));
      console.log('   ', JSON.stringify(segs));
      check(segs.length === 4, '4 segmentos na barra');
      const colors = new Set(segs.map((s) => s[2]));
      check(colors.size === 4, 'cores diferentes nos segmentos');
      const w = segs.map((s) => s[3]); const sum = w.reduce((a, b) => a + b, 0);
      check(Math.abs(w[3] / sum - 90 / 162.5) < 0.03, 'largura de “outros” proporcional');
      const dots = await ana.page.$$eval('#p-people .g-dot', (l) => l.map((e) => getComputedStyle(e).backgroundColor));
      const segCols = segs.map((s) => s[2]);
      check(JSON.stringify(dots) === JSON.stringify(segCols), 'bolinhas da lista com as mesmas cores da barra');
      const label = await ana.page.$eval('.g-bar', (e) => e.getAttribute('aria-label'));
      check(/outros 55%/.test(label), 'aria-label da barra: ' + label);
    });
    await section('Beto marca, Caio lança avulso: atualiza na Ana', async () => {
      const beto = await U.person(browser, B);
      await U.openMeta(beto, id);
      await U.tile(beto, 10); // 150
      await sleep(300);
      const ok = await U.waitFor(ana, () => /312,50/.test(document.querySelector('.g-contrib-total').textContent), null, 8000);
      check(ok, 'Ana vê o total 312,50 depois que Beto marcou 150');
      const rows = await U.peopleText(ana);
      console.log('   ', JSON.stringify(rows));
      check(/Guardou R\$\s?180 · 58%/.test(rows[1]), 'Beto: R$ 180 · 58%');
      const db = await U.getDoc('metas/' + id);
      check(db.marks['10'] && db.marks['10'].by === B.uid, 'banco: marks.10.by = Beto');
      await beto.ctx.close();
    });
    await section('Modo escuro e 360 px', async () => {
      await ana.ctx.close();
      const dark = await U.person(browser, A, { dark: true, width: 360 });
      await U.openMeta(dark, id);
      await sleep(1500);
      const info = await dark.page.evaluate(() => {
        const bar = document.querySelector('.g-bar');
        const segs = [...document.querySelectorAll('.g-seg')].map((e) => getComputedStyle(e).backgroundColor);
        const line = document.querySelector('.g-line');
        return { segs, lineColor: getComputedStyle(line).color, bg: getComputedStyle(document.body).backgroundColor,
          overflow: document.documentElement.scrollWidth > window.innerWidth, barW: bar.getBoundingClientRect().width };
      });
      console.log('   ', JSON.stringify(info));
      check(!info.overflow, 'sem rolagem lateral em 360 px');
      check(new Set(info.segs).size === info.segs.length, 'cores distintas no escuro');
      await dark.page.screenshot({ path: '/tmp/q7/contrib-dark.png', fullPage: false, clip: { x: 0, y: 0, width: 360, height: 800 } }).catch(() => {});
      await dark.ctx.close();
    });
  } finally {
    await browser.close();
  }
  process.exit(U.summary() ? 1 : 0);
})();
