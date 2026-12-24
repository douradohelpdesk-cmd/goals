// Agente 7: visual dos grupos (claro e escuro, 360 px) e app aberto na virada do dia.
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-7-visual.test.js [pasta-das-capturas]
const U = require('./qa-7-util');
const { check, section, sleep } = U;
const SHOTS = process.argv[2] || '';

(async () => {
  const browser = await U.launch();
  try {
    const [A, B, C] = await Promise.all(['Ana', 'Beto', 'Caio Augusto de Albuquerque'].map(U.makeAccount));
    const t = Date.now() - 3600000;
    const id = await U.seedMeta(A, [A, B, C], {
      marks: { 1: { t, by: A.uid }, 3: { t, by: B.uid }, 4: { t, by: 'saiu' } },
      extras: { x1: { v: 12.5, t, by: C.uid } },
      roles: { [C.uid]: 'view' },
      quotas: { [A.uid]: 200, [B.uid]: 250.5, [C.uid]: 100 }
    });
    for (const dark of [false, true]) {
      await section('Painel de quem criou, ' + (dark ? 'escuro' : 'claro') + ', 360 px', async () => {
        const ana = await U.person(browser, A, { dark, width: 360 });
        await U.openMeta(ana, id);
        await sleep(1500);
        const r = await ana.page.evaluate(() => {
          const over = [...document.querySelectorAll('.g-owner *, #p-people *, .g-contrib *')].filter((e) => {
            const b = e.getBoundingClientRect(); return b.width > 0 && (b.right > window.innerWidth + 1 || b.left < -1);
          }).map((e) => e.className || e.tagName);
          const warn = document.querySelector('.g-owner .g-warn');
          const cs = warn ? getComputedStyle(warn) : null;
          return { over, scroll: document.documentElement.scrollWidth > window.innerWidth, warn: warn && warn.textContent, warnColors: cs && [cs.color, cs.backgroundColor],
            pressed: [...document.querySelectorAll('[data-g="role"][aria-pressed="true"]')].map((b) => b.textContent) };
        });
        console.log('   ', JSON.stringify(r));
        check(!r.scroll && !r.over.length, 'nada passa da largura da tela');
        check(/somam R\$\s?550,50/.test(r.warn || ''), 'aviso de soma diferente: ' + r.warn);
        check(JSON.stringify(r.pressed) === JSON.stringify(['Pode marcar', 'Só acompanha']), 'botões de papel refletem o banco');
        if (SHOTS) {
          const el = await ana.page.$('#settings-project');
          await el.screenshot({ path: SHOTS + '/q7-dono-' + (dark ? 'escuro' : 'claro') + '.png' });
          const pe = await ana.page.$('#p-people');
          await pe.evaluate((e) => e.closest('section, div').scrollIntoView());
          await ana.page.screenshot({ path: SHOTS + '/q7-pessoas-' + (dark ? 'escuro' : 'claro') + '.png', fullPage: true });
        }
        await ana.ctx.close();
      });
    }
    await section('Quem só acompanha, escuro', async () => {
      const caio = await U.person(browser, C, { dark: true, width: 360 });
      await U.openMeta(caio, id);
      await sleep(1200);
      const m = await caio.page.$eval('.g-mine', (e) => [e.hidden, e.textContent]);
      check(!m[0] && /só acompanha/.test(m[1]) && /Sua cota: R\$\s?100\. Você já guardou R\$\s?12,50, faltam R\$\s?87,50/.test(m[1]), 'cartão: ' + m[1]);
      if (SHOTS) await caio.page.screenshot({ path: SHOTS + '/q7-acompanha-escuro.png', fullPage: true });
      await caio.ctx.close();
    });
    await section('App aberto na virada do dia', async () => {
      const now = new Date();
      const late = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 58, 0);
      // relógio controlado: começa às 23h58
      const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 1 });
      await ctx.clock.install({ time: late });
      await ctx.addInitScript(() => { const g = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return String(k).indexOf('goals-boas-vindas') === 0 ? '1' : g.call(this, k); }; });
      const page = await ctx.newPage();
      await page.route((u) => /(^|\.)(google|gstatic|googleapis)\.com$/.test(u.hostname), (r) => r.abort());
      await page.goto(U.SITE);
      await page.waitForSelector('#login-form', { state: 'visible', timeout: 20000 });
      await page.fill('#login-email', A.email); await page.fill('#login-pass', 'senha123'); await page.click('#login-btn');
      await page.waitForFunction(() => document.getElementById('login').hidden, null, { timeout: 20000 });
      await page.evaluate((id) => { location.hash = '#p-' + id; }, id);
      await page.waitForSelector('#view-project:not([hidden])', { timeout: 15000 });
      await sleep(1500);
      const before = await page.evaluate(() => [document.getElementById('s2-value') && document.getElementById('s2-value').textContent, document.getElementById('s3-value') && document.getElementById('s3-value').textContent]);
      await ctx.clock.fastForward('06:00');
      await sleep(1500);
      const after = await page.evaluate(() => [document.getElementById('s2-value') && document.getElementById('s2-value').textContent, document.getElementById('s3-value') && document.getElementById('s3-value').textContent]);
      console.log('    antes ' + JSON.stringify(before) + ' depois ' + JSON.stringify(after));
      // marcação depois da virada continua chegando ao banco
      await page.click('#grid .tile[data-n="2"]');
      await sleep(2500);
      const db = await U.getDoc('metas/' + id);
      check(db.marks['2'] && db.marks['2'].by === A.uid, 'marcação depois da virada gravada no banco');
      const d = db.marks['2'] && new Date(db.marks['2'].t);
      check(d && d.getDate() !== late.getDate(), 'data da marcação já é do dia seguinte');
      check(before[0] !== after[0] || before[1] !== after[1], 'o resumo (ritmo/por dia) se atualiza sozinho depois da meia-noite');
      await ctx.close();
    });
  } finally {
    await browser.close();
  }
  process.exit(U.summary() ? 1 : 0);
})();
