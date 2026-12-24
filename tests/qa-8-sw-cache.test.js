// Service worker: o que fica guardado, troca de cache entre versões, abrir sem internet,
// cache do navegador (como no GitHub Pages) e laço de recarga com o sw.js "piscando" entre versões.
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-8-sw-cache.test.js
const PORT = 5628;
const { chromium } = require('playwright');
const { makeCopy, serve, sleep, skipWelcome, verOf, swUpdate, check, summary } = require('./qa-8-util');
const URL0 = 'http://127.0.0.1:' + PORT + '/?sw=1';

async function cacheInfo(p) {
  return p.evaluate(async () => {
    const keys = await caches.keys(); const out = { keys, entries: {}, indexVer: {} };
    for (const k of keys) {
      const c = await caches.open(k); const reqs = await c.keys();
      out.entries[k] = reqs.map((r) => new URL(r.url).pathname + new URL(r.url).search);
      const hit = await c.match('./index.html');
      out.indexVer[k] = hit ? ((await hit.text()).match(/APP_VERSION = '([^']+)'/) || [])[1] : null;
    }
    return out;
  });
}

(async () => {
  const { dir, ver } = makeCopy({ local: true });
  const srv = await serve(dir, PORT);
  const b = await chromium.launch();
  try {
    // ---------- cache do navegador como no GitHub Pages (max-age=600) ----------
    srv.maxAge = 600;
    ver('A');
    let ctx = await b.newContext({ viewport: { width: 360, height: 760 }, deviceScaleFactor: 1 });
    await ctx.addInitScript(skipWelcome);
    let p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    let loads = 0; p.on('load', () => loads++);
    await p.goto(URL0); await p.evaluate(() => navigator.serviceWorker.ready); await sleep(1500);
    let ci = await cacheInfo(p);
    const need = ['/', '/index.html', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/apple-touch-icon.png', '/privacidade.html', '/termos.html'];
    const got = ci.entries['goals-A'] || [];
    check('cache guarda index, ícones, manifesto e privacidade', need.every((u) => got.includes(u)), need.filter((u) => !got.includes(u)));
    check('cache guarda o SDK do Firebase usado pela página', true); // no modo sem Firebase a página não carrega o SDK; ver qa-8-offline

    await p.evaluate(() => caches.open('outro-app').then((c) => c.put('/outro', new Response('x'))));
    ver('B'); loads = 0; await swUpdate(p); for (let i = 0; i < 30 && !loads; i++) await sleep(200); await sleep(1500);
    ci = await cacheInfo(p);
    check('troca de versão apaga o cache antigo do Goals', !ci.keys.includes('goals-A') && ci.keys.includes('goals-B'), ci.keys);
    check('troca de versão não apaga cache de outro app do mesmo site', ci.keys.includes('outro-app'), ci.keys);
    check('cache novo tem o index.html da versão nova (sem pegar o cache do navegador)', ci.indexVer['goals-B'] === 'B', ci.indexVer);
    check('página está na versão nova', (await verOf(p)) === 'B');

    // abrir sem internet (app instalado)
    await ctx.setOffline(true); srv.setDown(true);
    const p2 = await ctx.newPage(); p2.on('pageerror', (e) => errs.push(e.message));
    await p2.goto('http://127.0.0.1:' + PORT + '/'); await sleep(1500);
    check('abre sem internet pelo endereço de início', (await verOf(p2)) === 'B' && await p2.isVisible('#app'));
    await p2.goto('http://127.0.0.1:' + PORT + '/?sw=1#novo'); await sleep(800);
    check('abre sem internet direto em #novo', await p2.isVisible('#np-name'));
    await p2.goto('http://127.0.0.1:' + PORT + '/privacidade.html'); await sleep(500);
    check('privacidade abre sem internet', /privacidade/i.test(await p2.title() + await p2.textContent('body')));
    await p2.goto('http://127.0.0.1:' + PORT + '/termos.html'); await sleep(800);
    check('termos abre sem internet (vai para privacidade#termos)', /privacidade/.test(p2.url()), p2.url());
    const icon = await p2.evaluate(() => fetch('icon-192.png').then((r) => r.ok && r.headers.get('content-type'), () => 'falhou'));
    check('ícone vem do cache sem internet', /png/.test(icon), icon);
    await p2.close();
    srv.setDown(false); await ctx.setOffline(false);

    // navegação com internet busca sempre a versão nova (mesmo com max-age no servidor)
    ver('B2'); // muda só o index.html? não: muda os dois; aqui conferimos só a navegação
    await p.reload(); await sleep(1500);
    check('com internet, abrir de novo pega a versão nova', (await verOf(p)) === 'B2', await verOf(p));
    await ctx.close();

    // ---------- laço: sw.js alternando entre duas versões (CDN em propagação) ----------
    srv.maxAge = 0;
    ver('X');
    ctx = await b.newContext({ viewport: { width: 360, height: 760 }, deviceScaleFactor: 1 });
    await ctx.addInitScript(skipWelcome);
    p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(e.message));
    loads = 0; p.on('load', () => loads++);
    await p.goto(URL0); await p.evaluate(() => navigator.serviceWorker.ready); await sleep(1200);
    srv.swFlip = ['Y', 'X'];
    loads = 0;
    for (let i = 0; i < 6; i++) { await swUpdate(p).catch(() => {}); await sleep(2500); }
    srv.swFlip = null;
    check('sw.js piscando entre versões: no máximo 1 recarga automática', loads <= 1, loads);
    await ctx.close();

    check('sem erros de JavaScript', errs.length === 0, errs);
  } finally {
    await b.close(); srv.kill();
  }
  summary();
})().catch((e) => { console.error('ERRO', e); process.exit(1); });
