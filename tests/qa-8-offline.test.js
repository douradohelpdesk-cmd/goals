// Sem internet no modo conectado (Firestore e Auth Emulator, service worker ligado).
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-8-offline.test.js
// Precisa: emuladores no ar e o site da pasta qa-8 em PORT (tools/site.sh /home/claude/qa-8 5618).
const PORT = 5618, PROJ = 'demo-q8';
const { chromium } = require('playwright');
const { sleep, skipWelcome, check, summary } = require('./qa-8-util');
const BASE = 'http://127.0.0.1:' + PORT + '/?emu=1&auth=9099&fs=8080&proj=' + PROJ + '&sw=1';
const DB = 'http://127.0.0.1:8080/v1/projects/' + PROJ + '/databases/(default)/documents/metas';

async function dbMetas() {
  const r = await fetch(DB + '?pageSize=300', { headers: { Authorization: 'Bearer owner' } }).then((x) => x.json());
  return (r.documents || []).map((d) => ({ id: d.name.split('/').pop(), name: d.fields.name.stringValue, marks: Object.keys((d.fields.marks && d.fields.marks.mapValue.fields) || {}).map(Number).sort((a, b) => a - b), members: (d.fields.members.arrayValue.values || []).map((v) => v.stringValue) }));
}
const sync = (p) => p.evaluate(() => document.getElementById('app').getAttribute('data-sync'));
const color = (p) => p.evaluate(() => getComputedStyle(document.querySelector('.top .wordmark')).color);
async function waitSync(p, want, ms) { for (let t = 0; t < (ms || 15000); t += 250) { if ((await sync(p)) === want && !(await p.textContent('#save-text').catch(() => '')).includes('Salvando')) return true; await sleep(250); } return false; }
const marked = (p) => p.evaluate(() => Array.prototype.filter.call(document.querySelectorAll('#grid .tile'), (t) => t.classList.contains('on')).map((t) => Number(t.getAttribute('data-n'))));

(async () => {
  const email = 'q8-off' + Date.now() + '@exemplo.com';
  const b = await chromium.launch();
  const errs = [];
  try {
    const ctx = await b.newContext({ viewport: { width: 360, height: 760 }, deviceScaleFactor: 1 });
    await ctx.addInitScript(skipWelcome);
    const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(BASE); await p.waitForSelector('#login-form', { state: 'visible', timeout: 20000 });
    await sleep(500);
    check('desconectado: selo cinza', (await sync(p)) === 'muted', await sync(p));
    await p.click('#login-tabs [data-m="up"]');
    await p.fill('#signup-name', 'Ana'); await p.fill('#login-email', email); await p.fill('#login-pass', 'senha123');
    await p.click('#login-btn');
    check('entrou e sincronizou', await waitSync(p, 'ok', 20000), await sync(p));
    const okColor = await color(p);
    await p.evaluate(() => navigator.serviceWorker.ready); await sleep(800);
    // No primeiro acesso a página carrega o SDK antes do service worker assumir. Em produção o sw.js
    // guarda o SDK do gstatic ao ativar (saveSdk); no emulador o SDK vem de /__sdk/, então abrimos de novo.
    await p.reload(); await waitSync(p, 'ok', 20000);
    const sdkCached = await p.evaluate(() => caches.keys().then((k) => caches.open(k.find((x) => x.indexOf('goals-') === 0))).then((c) => c.keys()).then((r) => r.filter((x) => /__sdk\/firebase-(app|auth|firestore)\.js/.test(x.url)).length));
    check('SDK do Firebase guardado no cache', sdkCached === 3, sdkCached);

    // meta com internet
    await p.click('#new-btn'); await p.fill('#np-name', 'Com rede'); await p.click('#np-goals button >> nth=0'); await p.click('#np-create');
    await sleep(500); check('meta criada e sincronizada', await waitSync(p, 'ok'));
    const pid = (await p.evaluate(() => location.hash)).slice(3);

    // ---- sem internet ----
    await ctx.setOffline(true); await sleep(600);
    check('sem internet: selo vermelho', (await sync(p)) === 'bad' && (await color(p)) !== okColor, [await sync(p), await color(p)]);
    check('sem internet: texto “Sem internet”', /Sem internet/.test(await p.textContent('#save-text')), await p.textContent('#save-text'));
    await p.click('#grid .tile[data-n="1"]'); await p.click('#grid .tile[data-n="2"]'); await p.click('#grid .tile[data-n="3"]');
    await p.click('#grid .tile[data-n="2"]'); // desmarca
    await sleep(300);
    check('marcar e desmarcar sem internet na tela', JSON.stringify(await marked(p)) === '[1,3]', await marked(p));
    const toastTxt = await p.textContent('#toast');
    check('sem aviso de erro ao marcar sem internet', !/Não foi possível/.test(toastTxt), toastTxt);
    // meta nova sem internet
    await p.evaluate(() => { location.hash = 'novo'; }); await sleep(300);
    await p.fill('#np-name', 'Sem rede'); await p.click('#np-goals button >> nth=1'); await p.click('#np-create'); await sleep(600);
    check('criar meta sem internet abre a meta', /^#p-/.test(await p.evaluate(() => location.hash)));
    const pid2 = (await p.evaluate(() => location.hash)).slice(3);
    await p.click('#grid .tile[data-n="1"]'); await sleep(200);

    // fecha e abre de novo, ainda sem internet (app instalado)
    await p.reload(); await sleep(3500);
    check('abre sem internet depois de fechar', await p.isVisible('#app') && !(await p.isVisible('#login-form')));
    check('abre sem internet: selo vermelho', (await sync(p)) === 'bad', await sync(p));
    await p.evaluate((id) => { location.hash = 'p-' + id; }, pid); await sleep(800);
    check('marcações feitas sem internet continuam lá depois de reabrir', JSON.stringify(await marked(p)) === '[1,3]', await marked(p));
    await p.evaluate(() => { location.hash = ''; }); await sleep(400);
    const homeNames = await p.evaluate(() => document.getElementById('projects').textContent);
    check('meta criada sem internet continua na lista', /Sem rede/.test(homeNames) && /Com rede/.test(homeNames));
    // mais uma marcação depois de reabrir sem internet
    await p.evaluate((id) => { location.hash = 'p-' + id; }, pid); await sleep(500);
    await p.click('#grid .tile[data-n="5"]'); await sleep(300);

    // ---- internet volta ----
    await ctx.setOffline(false);
    check('internet voltou: sincroniza (selo verde)', await waitSync(p, 'ok', 25000), [await sync(p), await p.textContent('#save-text')]);
    await sleep(1500);
    const all = await dbMetas(); const uid = (all.find((m) => m.id === pid) || { members: [] }).members[0];
    const metas = all.filter((m) => m.members.includes(uid));
    const a = metas.filter((m) => m.name === 'Com rede'), c = metas.filter((m) => m.name === 'Sem rede');
    check('banco: nenhuma meta duplicada', a.length === 1 && c.length === 1, metas.map((m) => m.name));
    check('banco: marcações certas na meta com rede', a[0] && JSON.stringify(a[0].marks) === '[1,3,5]', a[0] && a[0].marks);
    check('banco: meta criada sem internet subiu com a marcação', c[0] && c[0].id === pid2 && JSON.stringify(c[0].marks) === '[1]', c[0]);

    // outro aparelho da mesma pessoa vê tudo
    const ctx2 = await b.newContext({ viewport: { width: 360, height: 760 }, deviceScaleFactor: 1 });
    await ctx2.addInitScript(skipWelcome);
    const q = await ctx2.newPage(); q.on('pageerror', (e) => errs.push(e.message));
    await q.goto(BASE); await q.waitForSelector('#login-form', { state: 'visible', timeout: 20000 });
    await q.fill('#login-email', email); await q.fill('#login-pass', 'senha123'); await q.click('#login-btn');
    await waitSync(q, 'ok', 20000);
    await q.evaluate((id) => { location.hash = 'p-' + id; }, pid); await sleep(800);
    check('outro aparelho vê as marcações feitas sem internet', JSON.stringify(await marked(q)) === '[1,3,5]', await marked(q));

    // toques rápidos sem internet no mesmo quadradinho, depois volta
    await ctx.setOffline(true); await sleep(300);
    for (let i = 0; i < 5; i++) await p.click('#grid .tile[data-n="7"]'); // 5 toques = marcado
    await ctx.setOffline(false); await waitSync(p, 'ok', 20000); await sleep(1500);
    const a2 = (await dbMetas()).find((m) => m.id === pid);
    check('5 toques sem internet: fica marcado uma vez', JSON.stringify(a2.marks) === '[1,3,5,7]', a2.marks);
    await sleep(1000);
    check('outro aparelho recebe a marcação', JSON.stringify(await marked(q)) === '[1,3,5,7]', await marked(q));

    check('sem erros de JavaScript', errs.length === 0, errs);
  } finally { await b.close(); }
  summary();
})().catch((e) => { console.error('ERRO', e); process.exit(1); });
