// Testes da frente 4 (grupos) sem Firebase: o app roda com um Firestore de mentira, que só registra as gravações.
// Uso: node tests/grupos-harness.test.js [pasta-das-capturas]
// Precisa do Playwright (procura em /home/claude/tools/node_modules ou no require padrão).
// O index.html é servido com uma pequena troca no fim do script (só no teste) que expõe as variáveis internas
// em window.__t e liga o app no modo local; o teste então muda para o modo conectado com dados simulados.
const fs = require('fs');
const path = require('path');
let playwright;
try { playwright = require('/home/claude/tools/node_modules/playwright'); } catch (e) { playwright = require('playwright'); }

const ROOT = path.resolve(__dirname, '..');
const SHOTS = process.argv[2] || '';
const FONTS = '/home/claude/tools/node_modules/@fontsource-variable/';

function pageHtml() {
  let s = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const start = "  if (mode === 'cloud') startCloud();\n  else startLocal();";
  if (!s.includes(start)) throw new Error('ponto de partida do app não encontrado');
  s = s.replace(start, "  window.__t = { get: function (k) { return eval(k); }, set: function (k, v) { eval(k + ' = v'); } };\n  mode = 'local';\n  startLocal();");
  return s;
}

// Firestore de mentira: registra cada chamada em window.__w
const MOCK = `
(function () {
  window.__w = [];
  window.__inv = [];      // convites devolvidos pela consulta
  window.__docs = {};     // documentos lidos por getDoc (caminho -> dados)
  function FieldPath() { this.segs = Array.prototype.slice.call(arguments); }
  FieldPath.prototype.toString = function () { return this.segs.join('.'); };
  function ser(v) {
    if (v instanceof FieldPath) return v.toString();
    if (v && v.__op) return v.__op + (v.v !== undefined ? '(' + v.v + ')' : '');
    return v;
  }
  function pairs(args) {
    var out = {};
    if (args.length === 1 && typeof args[0] === 'object') { Object.keys(args[0]).forEach(function (k) { out[k] = ser(args[0][k]); }); return out; }
    for (var i = 0; i < args.length; i += 2) out[ser(args[i])] = ser(args[i + 1]);
    return out;
  }
  var fsM = {
    FieldPath: FieldPath,
    deleteField: function () { return { __op: 'delete' }; },
    arrayRemove: function (v) { return { __op: 'arrayRemove', v: v }; },
    arrayUnion: function (v) { return { __op: 'arrayUnion', v: v }; },
    serverTimestamp: function () { return { __op: 'ts' }; },
    doc: function (db, col, id) { return { path: col + '/' + id, id: id }; },
    collection: function (db, col) { return { col: col }; },
    where: function (a, op, b) { return { where: [a, op, b] }; },
    query: function (c, w) { return { col: c.col, where: w.where }; },
    updateDoc: function (ref) { window.__w.push({ op: 'update', path: ref.path, data: pairs([].slice.call(arguments, 1)) }); return Promise.resolve(); },
    setDoc: function (ref, d) { window.__w.push({ op: 'set', path: ref.path, data: JSON.parse(JSON.stringify(d)) }); return Promise.resolve(); },
    deleteDoc: function (ref) { window.__w.push({ op: 'delete', path: ref.path }); return Promise.resolve(); },
    getDoc: function (ref) { var d = window.__docs[ref.path]; return Promise.resolve({ exists: function () { return !!d; }, data: function () { return d; } }); },
    getDocs: function (q) {
      window.__w.push({ op: 'query', col: q.col, where: q.where });
      return Promise.resolve({ docs: window.__inv.filter(function (x) { return x.owner === q.where[2]; }).map(function (x) {
        return { id: x.code, ref: { path: 'convites/' + x.code }, data: function () { return x; } };
      }) });
    },
    writeBatch: function () {
      var ops = [];
      return {
        update: function (ref) { ops.push({ op: 'update', path: ref.path, data: pairs([].slice.call(arguments, 1)) }); },
        delete: function (ref) { ops.push({ op: 'delete', path: ref.path }); },
        commit: function () { window.__w.push({ op: 'batch', ops: ops }); return Promise.resolve(); }
      };
    }
  };
  window.__fb = { fsM: fsM, db: {}, auth: { currentUser: null }, authM: {} };
})();`;

let failures = 0;
let passes = 0;
function check(cond, msg) {
  if (cond) { passes++; console.log('  ok   ' + msg); } else { failures++; console.log('  FALHOU ' + msg); }
}

async function openApp(browser, opts) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: opts.dark ? 'dark' : 'light' });
  await ctx.addInitScript(() => { try { const g = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return String(k).indexOf('goals-boas-vindas') === 0 ? '1' : g.call(this, k); }; } catch (e) {} });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { failures++; console.log('  ERRO NA PÁGINA: ' + e.message); });
  await page.route('http://goals.test/**', (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === '/' || u.pathname === '/index.html') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: pageHtml() });
    if (u.pathname.startsWith('/fonts/')) return route.fulfill({ status: 200, contentType: 'font/woff2', body: fs.readFileSync(path.join(FONTS, u.pathname.slice(7))) });
    return route.fulfill({ status: 404, body: '' });
  });
  await page.route((u) => /(^|\.)(google|gstatic|googleapis)\.com$/.test(u.hostname), (r) => r.abort());
  await page.goto('http://goals.test/');
  await page.addStyleTag({ content: "@font-face{font-family:'Manrope';src:url(/fonts/manrope/files/manrope-latin-wght-normal.woff2) format('woff2');font-weight:200 800}" +
    "@font-face{font-family:'Unbounded';src:url(/fonts/unbounded/files/unbounded-latin-wght-normal.woff2) format('woff2');font-weight:200 900}" });
  await page.evaluate(MOCK);
  // muda para o modo conectado com a conta simulada
  await page.evaluate((o) => {
    const t = window.__t;
    t.set('mode', 'cloud');
    t.set('fb', window.__fb);
    t.set('me', { uid: o.uid, email: o.uid + '@exemplo.com', verified: true });
    t.set('gotServer', true);
    t.set('firstSnap', true);
    t.set('ready', true);
    t.set('cloudStatus', 'synced');
    const names = t.get('data').names;
    Object.assign(names, o.names);
  }, opts);
  return { ctx, page };
}

// Entrega um “retrato” do servidor com as metas dadas (como o onSnapshot faria)
async function snap(page, metas) {
  await page.evaluate((metas) => {
    const docs = Object.keys(metas).map((id) => ({ id, data: () => JSON.parse(JSON.stringify(metas[id])) }));
    window.__t.get('onSnap')({ metadata: { fromCache: false, hasPendingWrites: false }, docs });
  }, metas);
}
const writes = (page) => page.evaluate(() => window.__w.splice(0));
const toastText = (page) => page.$eval('#toast', (e) => e.textContent);
const NAMES = { ana: 'Ana', beto: 'Beto', caio: 'Caio', dani: 'Dani' };

function baseMeta(extra) {
  return Object.assign({
    v: 3, name: 'Viagem', goal: 1000, start: '2026-12-01', end: '2027-06-30', freq: 'weekly',
    values: [100, 200, 300, 400], createdAt: 1, owner: 'ana', members: ['ana', 'beto', 'caio'],
    marks: { 1: { t: 1766000000000, by: 'ana' }, 2: { t: 1766000000000, by: 'beto' }, 3: { t: 1766000000000, by: 'zed' } },
    extras: { x1: { v: 50.5, t: 1766000000000, by: 'caio', note: '' } }
  }, extra || {});
}

async function shot(page, name) {
  if (!SHOTS) return;
  await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true });
}
async function openPanel(page) {
  await page.evaluate(() => { const d = document.getElementById('settings-project'); d.open = true; });
  await page.waitForTimeout(50);
}

async function testOwner(browser, dark) {
  console.log('\n# Quem criou (Ana)' + (dark ? ' — escuro' : ''));
  const { ctx, page } = await openApp(browser, { uid: 'ana', names: NAMES, dark });
  const now = Date.now();
  await page.evaluate((now) => {
    window.__inv = [
      { code: 'aaaaaaaaaaaaaaaaaaaaaaa1', metaId: 'm1', owner: 'ana', createdAt: now - 1000, expiresAt: now + 5 * 86400000 },
      { code: 'bbbbbbbbbbbbbbbbbbbbbbb2', metaId: 'm1', owner: 'ana', createdAt: now - 500, expiresAt: now + 6 * 86400000, oneUse: true },
      { code: 'ccccccccccccccccccccccc3', metaId: 'm1', owner: 'ana', createdAt: now - 9e8, expiresAt: now - 1000 },
      { code: 'ddddddddddddddddddddddd4', metaId: 'outra', owner: 'ana', createdAt: now, expiresAt: now + 86400000 }
    ];
  }, now);
  await snap(page, { m1: baseMeta() });
  await page.evaluate(() => { location.hash = '#p-m1'; });
  await page.waitForTimeout(100);
  await openPanel(page);
  await page.waitForTimeout(100);

  // 1. contribuição
  const bar = await page.$$eval('.g-bar .g-seg', (s) => s.map((e) => e.className + ' ' + e.style.flexGrow));
  check(bar.length === 4, 'barra com 4 partes (Ana, Beto, Caio e outros): ' + JSON.stringify(bar));
  const total = await page.$eval('.g-contrib-total', (e) => e.textContent);
  check(/650,50/.test(total), 'total guardado junto inclui avulso: ' + total);
  const lines = await page.$$eval('#p-people li', (l) => l.map((e) => e.textContent));
  check(/Ana.*Guardou R\$\s?100 · 15%/.test(lines[0]), 'linha de Ana: ' + lines[0]);
  check(/Beto.*Guardou R\$\s?200 · 31%/.test(lines[1]), 'linha de Beto: ' + lines[1]);
  check(/Caio.*Guardou R\$\s?50,50 · 8%/.test(lines[2]), 'linha de Caio (só avulso): ' + lines[2]);
  check(/Outros depósitos.*300.*46%/.test(lines[3]), 'outros (quem saiu): ' + lines[3]);
  const aria = await page.$eval('.g-bar', (e) => e.getAttribute('aria-label'));
  check(/Ana 15%.*Beto 31%/.test(aria), 'barra com descrição para leitor de tela');

  // 4. convites ativos (o vencido é apagado em silêncio, o de outra meta não aparece)
  await page.waitForTimeout(100);
  let w = await writes(page);
  check(w.some((x) => x.op === 'query' && x.col === 'convites' && x.where.join() === 'owner,==,ana'), 'consulta convites com where owner == uid');
  check(w.some((x) => x.op === 'delete' && x.path === 'convites/ccccccccccccccccccccccc3'), 'convite vencido apagado');
  const inv = await page.$$eval('.g-inv-list li', (l) => l.map((e) => e.textContent));
  check(inv.length === 2 && /uso único/.test(inv.join()) && /várias pessoas/.test(inv.join()), 'lista com 2 convites ativos: ' + JSON.stringify(inv));
  await shot(page, 'dono-' + (dark ? 'escuro' : 'claro'));

  await page.click('.g-inv-list li:first-child [data-g="cancel"]');
  w = await writes(page);
  check(w.some((x) => x.op === 'delete' && x.path === 'convites/bbbbbbbbbbbbbbbbbbbbbbb2'), 'Cancelar apaga o convite (deleteDoc)');
  check((await page.$$('.g-inv-list li')).length === 1, 'convite cancelado sai da lista');

  // uso único ao gerar
  await page.check('#g-oneuse');
  await page.click('#invite-btn');
  await page.waitForTimeout(50);
  w = await writes(page);
  const created = w.find((x) => x.op === 'set' && x.path.startsWith('convites/'));
  check(created && created.data.oneUse === true && created.data.metaId === 'm1', 'convite de uso único gravado com oneUse: true');
  const help = await page.$eval('.invite-help', (e) => e.textContent);
  check(/uma pessoa só/.test(help), 'texto de ajuda fala de uso único');
  const link1 = await page.$eval('#invite-link', (e) => e.value);
  // trocar para várias pessoas gera outro link, sem oneUse
  await page.uncheck('#g-oneuse');
  await page.waitForTimeout(50);
  w = await writes(page);
  const created2 = w.find((x) => x.op === 'set' && x.path.startsWith('convites/'));
  const link2 = await page.$eval('#invite-link', (e) => e.value);
  check(created2 && created2.data.oneUse === undefined && link1 !== link2, 'desmarcar “Uso único” troca para um link comum (sem oneUse)');
  // o link de uso único continua guardado enquanto existir; se sumir do servidor, é esquecido
  await page.evaluate(() => { window.__inv = window.__inv.filter((x) => !x.oneUse); });
  await page.evaluate(() => { window.__t.get('gLoadInvites')(); });
  await page.waitForTimeout(80);
  await page.check('#g-oneuse');
  await page.waitForTimeout(50);
  w = await writes(page);
  const link3 = await page.$eval('#invite-link', (e) => e.value);
  check(link3 !== link1 && w.some((x) => x.op === 'set' && x.data.oneUse === true), 'link de uso único usado/cancelado não é reaproveitado');
  await page.uncheck('#g-oneuse');
  await page.evaluate(() => { document.getElementById('invite-box').hidden = true; window.__t.get('render')(); });
  await writes(page);

  // 2. papéis
  await page.click('[data-g="role"][data-uid="beto"][data-v="view"]');
  w = await writes(page);
  check(w.length === 1 && w[0].op === 'update' && w[0].path === 'metas/m1' && w[0].data['roles.beto'] === 'view', 'Só acompanha grava roles.beto = view: ' + JSON.stringify(w));
  check(/só acompanha/.test(await page.$eval('#p-people li:nth-child(2)', (e) => e.textContent)), 'Beto aparece como “só acompanha”');
  check(await page.$eval('[data-g="role"][data-uid="beto"][data-v="view"]', (e) => e.getAttribute('aria-pressed')) === 'true', 'botão “Só acompanha” marcado');
  await page.click('[data-g="role"][data-uid="beto"][data-v="mark"]');
  w = await writes(page);
  check(w.length === 1 && w[0].data['roles.beto'] === 'delete', 'Pode marcar apaga a chave (deleteField)');
  await page.click('[data-g="role"][data-uid="beto"][data-v="view"]');
  await writes(page);

  // 3. cotas
  await page.click('[data-g="quotas"]');
  w = await writes(page);
  check(w.length === 1 && JSON.stringify(w[0].data.quotas) === JSON.stringify({ ana: 333.34, beto: 333.33, caio: 333.33 }), 'Dividir em cotas grava cotas iguais com soma exata: ' + JSON.stringify(w[0] && w[0].data));
  check((await page.$$('.g-q-row input')).length === 3, 'um campo de cota por pessoa');
  check(/somam exatamente/.test(await page.$eval('.g-owner', (e) => e.textContent)), 'avisa que as cotas fecham o valor');
  check(/Cota de R\$\s?333,34: faltam R\$\s?233,34/.test(await page.$eval('#p-people li:first-child', (e) => e.textContent)), 'Ana vê cota e quanto falta na lista');
  await page.fill('.g-q-row input[data-uid="ana"]', '500');
  await page.press('.g-q-row input[data-uid="ana"]', 'Enter');
  await page.waitForTimeout(50);
  w = await writes(page);
  check(w.length === 1 && w[0].data['quotas.ana'] === 500, 'ajuste da cota grava quotas.ana = 500');
  const warn = await page.$eval('.g-warn', (e) => e.textContent).catch(() => '');
  check(/somam R\$\s?1\.166,66.*Passam R\$\s?166,66/.test(warn), 'aviso de soma diferente: ' + warn);
  check(/Sua cota: R\$\s?500\. Você já guardou R\$\s?100, faltam R\$\s?400/.test(await page.$eval('.g-mine', (e) => e.textContent)), 'cartão “Sua cota” na meta');
  await page.fill('.g-q-row input[data-uid="caio"]', '1.234,5x');
  await page.press('.g-q-row input[data-uid="caio"]', 'Enter');
  await page.waitForTimeout(50);
  w = await writes(page);
  check(w.length === 0 && /Digite um valor/.test(await toastText(page)), 'valor inválido não grava e avisa');
  await shot(page, 'cotas-' + (dark ? 'escuro' : 'claro'));
  await page.click('[data-g="split"]');
  w = await writes(page);
  check(w.length === 1 && w[0].data.quotas.ana === 333.34, 'Dividir igualmente de novo');

  // remover pessoa limpa papel e cota (as regras não aceitam cota de quem não participa)
  await page.click('.p-remove[data-uid="beto"]');
  await page.click('#remove-yes');
  w = await writes(page);
  // 3.8: depois de remover, os convites desta meta são cancelados (só consulta e apagar convites vêm depois)
  check(w.length >= 1 && w[0].data.members === 'arrayRemove(beto)' && w[0].data['roles.beto'] === 'delete' && w[0].data['quotas.beto'] === 'delete' && w.slice(1).every((x) => x.op === 'query' || (x.op === 'delete' && /^convites\//.test(x.path))), 'remover tira members, roles e quotas (e cancela os convites da meta): ' + JSON.stringify(w));
  // servidor confirma
  const after = baseMeta({ members: ['ana', 'caio'], quotas: { ana: 333.34, caio: 333.33 } });
  await snap(page, { m1: after });
  check(/somam R\$\s?666,67/.test(await page.$eval('.g-owner', (e) => e.textContent)), 'depois de remover, avisa que as cotas não fecham');
  await writes(page);

  // 5. passar a meta
  await page.click('[data-g="transfer"]');
  check(/Passar “Viagem” para Caio\?/.test(await page.$eval('.g-transfer', (e) => e.textContent)), 'confirmação clara com o nome');
  await shot(page, 'passar-' + (dark ? 'escuro' : 'claro'));
  await page.click('[data-g="transfer-yes"]');
  await page.waitForTimeout(80);
  w = await writes(page);
  const up = w.find((x) => x.op === 'update');
  check(up && up.data.owner === 'caio', 'grava owner = caio');
  check(w.some((x) => x.op === 'delete' && x.path === 'convites/aaaaaaaaaaaaaaaaaaaaaaa1'), 'apaga os convites antigos da meta');
  check(!w.some((x) => x.op === 'delete' && x.path === 'convites/ddddddddddddddddddddddd4'), 'não apaga convites de outras metas');
  check(await page.$eval('.g-owner', (e) => e.hidden) && await page.$eval('#invite-btn', (e) => e.hidden), 'Ana deixa de ver o painel de quem criou e o botão de convite');
  check(!(await page.$eval('#leave-btn', (e) => e.hidden)), 'Ana passa a ver “Sair desta meta”');
  // sem aviso da própria ação quando o servidor confirma
  await page.evaluate(() => { document.getElementById('toast').textContent = ''; });
  await snap(page, { m1: Object.assign({}, after, { owner: 'caio' }) });
  check((await toastText(page)) === '', 'quem passou a meta não recebe aviso da própria ação');
  await ctx.close();
}

async function testViewer(browser, dark) {
  console.log('\n# Quem só acompanha (Beto)' + (dark ? ' — escuro' : ''));
  const { ctx, page } = await openApp(browser, { uid: 'beto', names: NAMES, dark });
  await snap(page, { m1: baseMeta({ roles: { beto: 'view' }, quotas: { ana: 500, beto: 250, caio: 250 } }) });
  await page.evaluate(() => { location.hash = '#p-m1'; });
  await page.waitForTimeout(100);
  const mine = await page.$eval('.g-mine', (e) => (e.hidden ? '' : e.textContent));
  check(/Você só acompanha esta meta/.test(mine), 'aviso de “só acompanha” na meta');
  check(/Sua cota: R\$\s?250\. Você já guardou R\$\s?200, faltam R\$\s?50/.test(mine), 'Beto vê a própria cota e quanto falta: ' + mine);
  check(await page.$eval('#grid', (e) => e.classList.contains('g-ro')), 'quadradinhos com visual desativado');
  check(await page.$eval('#grid .tile', (e) => e.getAttribute('aria-disabled')) === 'true', 'aria-disabled nos quadradinhos');
  await shot(page, 'acompanha-' + (dark ? 'escuro' : 'claro'));
  await page.click('#grid .tile:nth-child(4)', { force: true });
  const w = await writes(page);
  check(!w.some((x) => x.op === 'update'), 'tocar no quadradinho não grava nada');
  check(/Você só acompanha esta meta/.test(await toastText(page)), 'tocar mostra o aviso');
  check(await page.$eval('#p-name', (e) => e.readOnly), 'nome da meta só leitura');
  await openPanel(page);
  check(await page.$eval('.g-owner', (e) => e.hidden) && await page.$eval('.g-oneuse', (e) => e.hidden), 'não vê o painel de quem criou nem a opção de uso único');
  check(/Cota de R\$\s?250: faltam R\$\s?50/.test(await page.$eval('#p-people li:nth-child(2)', (e) => e.textContent)), 'lista mostra a cota de cada pessoa');
  // sair limpa o próprio papel e a própria cota
  await page.click('#leave-btn');
  await page.click('#leave-yes');
  await page.waitForTimeout(50);
  const w2 = await writes(page);
  check(w2.length === 1 && w2[0].data.members === 'arrayRemove(beto)' && w2[0].data['roles.beto'] === 'delete' && w2[0].data['quotas.beto'] === 'delete', 'sair tira members, roles e quotas da própria pessoa');
  await ctx.close();
}

async function testAnnounce(browser) {
  console.log('\n# Avisos');
  for (const who of ['beto', 'caio']) {
    const { ctx, page } = await openApp(browser, { uid: who, names: NAMES });
    const m = baseMeta();
    await snap(page, { m1: m });
    await snap(page, { m1: Object.assign({}, m, { roles: { beto: 'view' } }) });
    const t1 = await toastText(page);
    if (who === 'beto') check(/Agora você só acompanha “Viagem”/.test(t1), 'Beto é avisado do novo papel: ' + t1);
    else check(/Beto agora só acompanha “Viagem”/.test(t1), 'Caio é avisado do papel de Beto: ' + t1);
    await snap(page, { m1: Object.assign({}, m, { roles: {} }) });
    const t2 = await toastText(page);
    if (who === 'beto') check(/Agora você pode marcar/.test(t2), 'Beto é avisado que pode marcar: ' + t2);
    await snap(page, { m1: Object.assign({}, m, { owner: 'beto' }) });
    const t3 = await toastText(page);
    if (who === 'beto') check(/Ana passou “Viagem” para você/.test(t3), 'novo responsável é avisado: ' + t3);
    else check(/Beto agora é responsável por “Viagem”/.test(t3), 'os outros são avisados da troca: ' + t3);
    await snap(page, { m1: Object.assign({}, m, { owner: 'beto', quotas: { ana: 400, beto: 300, caio: 300 } }) });
    const t4 = await toastText(page);
    if (who === 'caio') check(/Sua cota em “Viagem” agora é de R\$\s?300/.test(t4), 'aviso da própria cota: ' + t4);
    await ctx.close();
  }
}

async function testOneUseJoin(browser) {
  console.log('\n# Entrar com convite de uso único (Dani)');
  const { ctx, page } = await openApp(browser, { uid: 'dani', names: NAMES });
  await snap(page, {});
  const code = 'eeeeeeeeeeeeeeeeeeeeeee5';
  await page.evaluate((code) => {
    window.__docs['convites/' + code] = { metaId: 'm1', owner: 'ana', metaName: 'Viagem', ownerName: 'Ana', expiresAt: Date.now() + 86400000, oneUse: true };
    location.hash = '#convite-' + code;
  }, code);
  await page.waitForTimeout(150);
  check(!(await page.$eval('#invite-card', (e) => e.hidden)), 'cartão do convite aparece');
  await page.click('#invite-accept');
  await page.waitForTimeout(50);
  const w = await writes(page);
  const b = w.find((x) => x.op === 'batch');
  check(b && b.ops.length === 2 && b.ops[0].path === 'metas/m1' && b.ops[0].data.members === 'arrayUnion(dani)' && b.ops[0].data.lastInvite === code &&
    b.ops[1].op === 'delete' && b.ops[1].path === 'convites/' + code, 'entrada e exclusão do convite na mesma gravação em lote: ' + JSON.stringify(w));
  // convite comum continua com updateDoc simples
  const code2 = 'fffffffffffffffffffffff6';
  await page.evaluate((code) => {
    window.__docs['convites/' + code] = { metaId: 'm2', owner: 'ana', metaName: 'Casa', ownerName: 'Ana', expiresAt: Date.now() + 86400000 };
    location.hash = '#convite-' + code;
  }, code2);
  await page.waitForTimeout(150);
  await page.click('#invite-accept');
  await page.waitForTimeout(50);
  const w2 = await writes(page);
  check(w2.length === 1 && w2[0].op === 'update' && w2[0].data.members === 'arrayUnion(dani)', 'convite comum: só updateDoc na meta');
  await ctx.close();
}

async function testLocal(browser) {
  console.log('\n# Modo “só neste aparelho”');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(() => { try { const g = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return String(k).indexOf('goals-boas-vindas') === 0 ? '1' : g.call(this, k); }; } catch (e) {} });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { failures++; console.log('  ERRO NA PÁGINA: ' + e.message); });
  await page.route((u) => /(^|\.)(google|gstatic|googleapis)\.com$/.test(u.hostname), (r) => r.abort());
  await page.route('http://goals.test/**', (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === '/') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: pageHtml() });
    return route.fulfill({ status: 404, body: '' });
  });
  await page.goto('http://goals.test/');
  await page.evaluate(() => {
    const t = window.__t;
    const d = t.get('data');
    d.projects.l1 = t.get('normalizeProject')('l1', { name: 'Local', goal: 1000, start: '2026-12-01', end: '2027-06-30', freq: 'weekly', values: [100, 200, 300, 400], createdAt: 1 });
    location.hash = '#p-l1';
  });
  await page.waitForTimeout(100);
  await page.click('#grid .tile:first-child');
  check(await page.$eval('#grid .tile:first-child', (e) => e.classList.contains('on')), 'marcar funciona no modo local');
  check(await page.$eval('.g-mine', (e) => e.hidden) && await page.$eval('#p-people-box', (e) => e.hidden), 'nada de grupos no modo local');
  check(!(await page.$eval('#grid', (e) => e.classList.contains('g-ro'))), 'quadradinhos ativos no modo local');
  await ctx.close();
}

(async () => {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await playwright.chromium.launch();
  try {
    await testOwner(browser, false);
    await testOwner(browser, true);
    await testViewer(browser, false);
    await testViewer(browser, true);
    await testAnnounce(browser);
    await testOneUseJoin(browser);
    await testLocal(browser);
  } finally {
    await browser.close();
  }
  console.log('\n' + passes + ' ok, ' + failures + ' falha(s)');
  process.exit(failures ? 1 : 0);
})();
