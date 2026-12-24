// Manifesto e ícones: o Chromium considera o Goals instalável?
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-8-manifesto.test.js  (site da pasta qa-8 em PORT)
const PORT = 5618;
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const { APP, sleep, check, summary } = require('./qa-8-util');
function pngSize(f) { const d = fs.readFileSync(path.join(APP, f)); return [d.readUInt32BE(16), d.readUInt32BE(20)]; }
(async () => {
  const m = JSON.parse(fs.readFileSync(path.join(APP, 'manifest.webmanifest'), 'utf8'));
  check('nome e nome curto', m.name === 'Goals' && m.short_name === 'Goals');
  check('start_url, scope e id relativos', m.start_url === './' && m.scope === './' && m.id === './');
  check('display standalone', m.display === 'standalone');
  check('cores de fundo e tema', /^#[0-9A-Fa-f]{6}$/.test(m.background_color) && /^#[0-9A-Fa-f]{6}$/.test(m.theme_color));
  for (const ic of m.icons) {
    const [w, h] = pngSize(ic.src);
    check('ícone ' + ic.src + ' tem o tamanho declarado ' + ic.sizes, ic.sizes === w + 'x' + h, [w, h]);
  }
  check('tem ícone 192, 512 e maskable', ['192x192', '512x512'].every((s) => m.icons.some((i) => i.sizes === s && /any/.test(i.purpose || 'any'))) && m.icons.some((i) => /maskable/.test(i.purpose)));
  check('apple-touch-icon 180x180', JSON.stringify(pngSize('apple-touch-icon.png')) === '[180,180]');
  const html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
  check('index liga manifesto e apple-touch-icon', /<link rel="manifest" href="manifest.webmanifest">/.test(html) && /<link rel="apple-touch-icon" href="apple-touch-icon.png">/.test(html));
  const sw = fs.readFileSync(path.join(APP, 'sw.js'), 'utf8');
  check('sw.js guarda manifesto e todos os ícones', ['manifest.webmanifest'].concat(m.icons.map((i) => i.src), ['apple-touch-icon.png']).every((f) => sw.includes("'./" + f + "'")));

  const b = await chromium.launch();
  try {
    const p = await b.newPage();
    await p.goto('http://127.0.0.1:' + PORT + '/?sw=1');
    await p.evaluate(() => navigator.serviceWorker.ready); await sleep(1000);
    const cdp = await p.context().newCDPSession(p);
    const man = await cdp.send('Page.getAppManifest');
    check('Chromium leu o manifesto sem erros', man.errors.length === 0, man.errors);
    const inst = await cdp.send('Page.getInstallabilityErrors');
    check('Chromium: instalável', inst.installabilityErrors.length === 0, inst.installabilityErrors);
    const ok = await p.evaluate(() => Promise.all(['icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'manifest.webmanifest'].map((f) => fetch(f).then((r) => r.status))));
    check('arquivos respondem 200', ok.every((s) => s === 200), ok);
  } finally { await b.close(); }
  summary();
})().catch((e) => { console.error('ERRO', e); process.exit(1); });
