// Agente 10: privacidade.html e termos.html (claro/escuro, larguras, links, contato, axe-core).
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-10-paginas.test.js [pasta-capturas]
const fs = require('fs');
const U = require('./qa-10-util');
const SHOTS = process.argv[2] || '';
let fails = 0;
function check(c, msg) { console.log((c ? '  ok   ' : '  FALHOU ') + msg); if (!c) fails++; }

(async () => {
  const browser = await U.launch();
  try {
    const report = {};
    for (const dark of [false, true]) {
      for (const w of [320, 360, 390, 768, 1280]) {
        const c = await U.ctx(browser, { width: w, dark });
        const page = await c.newPage();
        await page.goto(U.BASE + 'privacidade.html');
        await page.waitForTimeout(200);
        const probs = await U.layoutCheck(page);
        if (w === 360) { probs.push(...(await U.axe(page)).map((x) => 'axe: ' + x)); if (!dark) probs.push(...(await U.textCheck(page))); }
        probs.forEach((x) => { (report[x] = report[x] || []).push((dark ? 'escuro ' : 'claro ') + w); });
        if (SHOTS && (w === 360 || w === 1280)) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: SHOTS + '/priv-' + (dark ? 'esc' : 'cla') + '-' + w + '.png', fullPage: true }); }
        if (!dark && w === 360) {
          const info = await page.evaluate(() => ({
            mail: Array.from(document.querySelectorAll('a[href^="mailto:"]')).map((a) => a.getAttribute('href')),
            links: Array.from(document.querySelectorAll('a[href]')).map((a) => a.getAttribute('href')),
            ids: Array.from(document.querySelectorAll('[id]')).map((e) => e.id),
            text: document.body.innerText
          }));
          check(info.mail.some((m) => /@/.test(m)), 'contato por e-mail preenchido: ' + info.mail.join(', '));
          check(!/\[|preencher|seu-email|\bTODO\b|XXX/.test(info.text), 'sem campos por preencher no texto');
          const broken = info.links.filter((h) => h.startsWith('#') && h.length > 1 && info.ids.indexOf(h.slice(1)) === -1);
          check(!broken.length, 'âncoras internas existem' + (broken.length ? ': ' + broken.join(', ') : ''));
          for (const h of info.links.filter((x) => !/^(#|mailto:|https?:)/.test(x))) {
            const r = await page.request.get(U.BASE + h.split('#')[0]);
            check(r.ok(), 'link local responde: ' + h + ' -> ' + r.status());
          }
        }
        await c.close();
      }
    }
    Object.keys(report).forEach((k) => console.log('- ' + k + '\n    em: ' + report[k].join('; ')));
    // termos.html redireciona
    const c = await U.ctx(browser, { width: 360, dark: true });
    const page = await c.newPage();
    await page.goto(U.BASE + 'termos.html');
    await page.waitForURL(/privacidade\.html#termos/, { timeout: 5000 }).catch(() => {});
    check(/privacidade\.html#termos$/.test(page.url()), 'termos.html leva a privacidade.html#termos: ' + page.url());
    const top = await page.evaluate(() => { const t = document.getElementById('termos'); return t ? Math.round(t.getBoundingClientRect().top) : null; });
    check(top !== null && top < 200, 'a página abre já na parte dos termos (topo em ' + top + ' px)');
    await c.close();
  } finally { await browser.close(); }
  console.log(fails ? fails + ' falha(s)' : 'tudo ok');
})();
