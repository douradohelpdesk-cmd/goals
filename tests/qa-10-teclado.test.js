// Agente 10: navegação só pelo teclado no modo “só neste aparelho”.
// Foco visível em cada parada do Tab, foco preso nos diálogos, Esc fecha e devolve o foco, avisos com aria-live.
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-10-teclado.test.js
const U = require('./qa-10-util');

let fails = 0;
function check(c, msg) { console.log((c ? '  ok   ' : '  FALHOU ') + msg); if (!c) fails++; }
const now = Date.now();
function ramp(n, total) { const out = []; let s = 0; for (let i = 1; i <= n; i++) { const v = i === n ? total - s : Math.round(total * i / (n * (n + 1) / 2)); out.push(v); s += v; } return out; }
const vB = ramp(6, 600);
const STATE = { v: 2, names: {}, updatedAt: now, projects: {
  a: { name: 'Viagem', goal: 1000, start: U.ymd(U.addDays(-5)), end: U.ymd(U.addDays(100)), freq: 'weekly', values: ramp(15, 1000), marks: { 1: now }, createdAt: now - 9e6 },
  b: { name: 'Quase lá', goal: 600, start: U.ymd(U.addDays(-5)), end: U.ymd(U.addDays(100)), freq: 'daily', values: vB, marks: { 1: now, 2: now, 3: now, 4: now, 5: now }, createdAt: now - 8e6 }
} };

async function focusInfo(page) {
  return page.evaluate(() => {
    const a = document.activeElement;
    if (!a || a === document.body) return null;
    const cs = getComputedStyle(a);
    const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 1) || (cs.boxShadow && cs.boxShadow !== 'none');
    const r = a.getBoundingClientRect();
    return { id: a.id, tag: a.tagName, cls: a.className, txt: (a.getAttribute('aria-label') || a.innerText || a.value || '').slice(0, 30), ring, visible: r.width > 0 && r.height > 0,
      inDialog: !!a.closest('[role=dialog]'), bs: cs.boxShadow + '|' + cs.outlineStyle + '|' + a.matches(':focus') };
  });
}
async function tabWalk(page, n, label) {
  const bad = [];
  for (let i = 0; i < n; i++) {
    await page.keyboard.press('Tab');
    const f = await focusInfo(page);
    if (!f) continue;
    if (!f.ring || !f.visible) bad.push(f.tag + '#' + f.id + '.' + f.cls + ' "' + f.txt + '"' + (f.visible ? '' : ' (invisível)') + ' ' + f.bs);
  }
  check(!bad.length, label + ': foco visível em todas as paradas' + (bad.length ? ' — sem anel: ' + Array.from(new Set(bad)).join(' | ') : ''));
}

(async () => {
  const browser = await U.launch();
  try {
    for (const dark of [false, true]) {
      console.log('\n# ' + (dark ? 'escuro' : 'claro'));
      const c = await U.ctx(browser, { width: 360, dark, local: true, state: STATE });
      const page = await c.newPage();
      page.on('pageerror', (e) => console.log('  ERRO JS: ' + e.message));
      await page.goto(U.BASE + 'local.html');
      await page.waitForTimeout(400);
      await tabWalk(page, 12, 'início');
      // abrir uma meta pelo teclado
      await page.focus('.pcard[data-id="a"]');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(400);
      check(await page.evaluate(() => location.hash === '#p-a'), 'Enter no cartão abre a meta');
      await tabWalk(page, 40, 'meta');
      // marcar quadradinho pelo teclado e aviso falado
      await page.focus('#grid .tile:nth-child(2)');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(300);
      const t = await page.evaluate(() => { const e = document.getElementById('toast'); return [e.textContent, e.getAttribute('aria-live') || e.getAttribute('role')]; });
      check(!!t[0] && !!t[1], 'Enter marca o quadradinho e o aviso é anunciado (' + t.join(' / ') + ')');
      const pressed = await page.$eval('#grid .tile:nth-child(2)', (e) => e.getAttribute('aria-pressed'));
      check(pressed === 'true', 'quadradinho marcado com aria-pressed=true');
      // diálogos da frente 3
      for (const [btn, name] of [['#f3-history-btn', 'Histórico'], ['#f3-extra-btn', 'Depósito avulso']]) {
        await page.focus(btn);
        await page.keyboard.press('Enter');
        await page.waitForTimeout(400);
        const first = await page.evaluate(() => document.activeElement && document.activeElement.closest('[role=dialog]') ? 'dentro' : 'fora');
        check(first === 'dentro', name + ': foco vai para dentro do diálogo ao abrir');
        let out = 0;
        const outs = [];
        for (let i = 0; i < 25; i++) { await page.keyboard.press('Tab'); const f = await focusInfo(page); if (f && !f.inDialog) { out++; outs.push(f.tag + '#' + f.id + '.' + f.cls); } }
        check(out === 0, name + ': Tab fica preso no diálogo (' + out + ' saídas' + (outs.length ? ': ' + Array.from(new Set(outs)).join(', ') : '') + ')');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(400);
        const back = await page.evaluate((b) => document.activeElement === document.querySelector(b), btn);
        const closed = await page.evaluate(() => document.getElementById('f3-sheet').hidden);
        check(closed && back, name + ': Esc fecha e o foco volta ao botão');
      }
      // ajustes da meta: summary por teclado
      await page.focus('#settings-project summary');
      await page.keyboard.press('Enter');
      check(await page.evaluate(() => document.getElementById('settings-project').open), 'Enter abre “Ajustes da meta”');
      await page.focus('#f3-adjust-btn');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(400);
      await tabWalk(page, 14, 'Ajustar a meta');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      // festa: completar a meta b
      await page.evaluate(() => { location.hash = '#p-b'; });
      await page.waitForTimeout(400);
      await page.focus('#grid .tile:nth-child(6)');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(700);
      const party = await page.evaluate(() => { const d = document.getElementById('f3-party'); return d && !d.hidden; });
      check(party, 'meta completa abre a comemoração');
      if (party) {
        const inside = await page.evaluate(() => document.getElementById('f3-party').contains(document.activeElement));
        check(inside, 'comemoração: foco dentro do diálogo');
        let out = 0;
        const outs = [];
        for (let i = 0; i < 8; i++) { await page.keyboard.press('Tab'); const f = await page.evaluate(() => { const a = document.activeElement; return a === document.body || document.getElementById('f3-party').contains(a) ? '' : a.tagName + '#' + a.id + '.' + a.className; }); if (f) { out++; outs.push(f); } }
        check(out === 0, 'comemoração: Tab fica preso (' + out + ' saídas ' + Array.from(new Set(outs)).join(', ') + ')');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(400);
        check(await page.evaluate(() => document.getElementById('f3-party').hidden), 'comemoração: Esc fecha');
      }
      // painel de Ajustes
      await page.focus('#settings-btn');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(400);
      await tabWalk(page, 16, 'painel de Ajustes');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      check(await page.evaluate(() => document.activeElement.id === 'settings-btn'), 'painel de Ajustes: foco volta ao botão');
      // aria-live dos avisos fixos
      const live = await page.evaluate(() => ['toast', 'banner', 'np-preview', 'draw-result'].map((id) => { const e = document.getElementById(id); return id + '=' + (e ? (e.getAttribute('aria-live') || e.getAttribute('role')) : 'falta'); }));
      check(live.every((x) => !/=(null|falta)$/.test(x)), 'avisos com aria-live/role: ' + live.join(', '));
      await c.close();
    }
    // boas-vindas pelo teclado
    const c2 = await U.ctx(browser, { width: 360, local: true, state: { v: 2, projects: {}, names: {}, updatedAt: now }, skipWelcome: false });
    const p2 = await c2.newPage();
    await p2.goto(U.BASE + 'local.html');
    await p2.waitForTimeout(600);
    const wl = await p2.$('.wl:not([hidden])');
    if (wl) {
      const inside = await p2.evaluate(() => !!document.activeElement.closest('.wl'));
      check(inside, 'boas-vindas: foco começa dentro');
      await tabWalk(p2, 6, 'boas-vindas');
      await p2.focus('#wl-next');
      await p2.keyboard.press('Escape');
      await p2.waitForTimeout(300);
      console.log('  boas-vindas depois do Esc: ' + (await p2.evaluate(() => { const w = document.querySelector('.wl'); return w && !w.hidden ? 'continua aberta' : 'fechou'; })));
    } else console.log('  (boas-vindas não aparece no modo só neste aparelho)');
    await c2.close();
  } finally { await browser.close(); }
  console.log('\n' + (fails ? fails + ' falha(s)' : 'tudo ok'));
  process.exit(fails ? 1 : 0);
})();
