// QA 9: o app 3.2 (versão anterior, tirada do histórico do git) e a migração da 2.0 com as regras novas.
// Antes: emuladores no ar, regras carregadas (tools/regras.sh firestore.rules demo-q9) e site no ar (tools/site.sh <pasta> 5619).
// Rodar: NODE_PATH=/home/claude/tools/node_modules node tests/qa-9-compat-migracao.test.js
// O app 3.2 é gravado num arquivo temporário da pasta servida, com o SDK local e ligado ao emulador por uma pequena troca no texto.
'use strict';
const PORTA = 5619;
const PROJETO = 'demo-q9';
const COMMIT_32 = '5cdffa3'; // “Versão 3.2 (publicada)”
const SITE = 'http://127.0.0.1:' + PORTA;
const APP37 = SITE + '/?emu=1&auth=9099&fs=8080&proj=' + PROJETO;
const ARQ32 = 'qa9-v32-temp.html'; // arquivo temporário na pasta servida (apagado no fim)
const APP32 = SITE + '/' + ARQ32;
const AUTH = 'http://127.0.0.1:9099';
const DOCS = 'http://127.0.0.1:8080/v1/projects/' + PROJETO + '/databases/(default)/documents';
const ADMIN = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const SENHA = 'segredo123';
const RUN = Date.now().toString(36);

const path = require('path');
const { execSync } = require('child_process');
const { chromium } = require('playwright');

let ok = 0, falhas = 0;
const negadas = [];
function check(c, msg) { if (c) { ok++; console.log('ok    ' + msg); } else { falhas++; console.log('FALHOU ' + msg); } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function v32Html() {
  let s = execSync('git show ' + COMMIT_32 + ':index.html', { cwd: path.join(__dirname, '..'), maxBuffer: 1 << 26 }).toString();
  const troca = (a, b) => { if (s.indexOf(a) < 0) throw new Error('3.2: trecho não encontrado: ' + a.slice(0, 60)); s = s.replace(a, b); };
  troca("var SDK_BASE = 'https://www.gstatic.com/firebasejs/13.2.0/';", "var SDK_BASE = location.origin + '/__sdk/';");
  troca('var fbApp = appM.initializeApp(FB_CONFIG);\n      var auth = authM.getAuth(fbApp);',
    "var fbApp = appM.initializeApp(Object.assign({}, FB_CONFIG, { projectId: '" + PROJETO + "' }));\n      var auth = authM.getAuth(fbApp);\n      authM.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });");
  troca('        db = fsM.getFirestore(fbApp);\n      }\n      fb = {', '        db = fsM.getFirestore(fbApp);\n      }\n      fsM.connectFirestoreEmulator(db, \'127.0.0.1\', 8080);\n      fb = {');
  return s;
}

function toFs(v) {
  if (v === null) return { nullValue: null };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toFs) } };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  const fields = {}; Object.keys(v).forEach((k) => { fields[k] = toFs(v[k]); });
  return { mapValue: { fields } };
}
function fromFs(x) {
  if ('nullValue' in x) return null;
  if ('booleanValue' in x) return x.booleanValue;
  if ('integerValue' in x) return Number(x.integerValue);
  if ('doubleValue' in x) return x.doubleValue;
  if ('stringValue' in x) return x.stringValue;
  if ('timestampValue' in x) return x.timestampValue;
  if ('arrayValue' in x) return (x.arrayValue.values || []).map(fromFs);
  if ('mapValue' in x) { const o = {}; Object.entries(x.mapValue.fields || {}).forEach(([k, v]) => { o[k] = fromFs(v); }); return o; }
}
async function putDoc(p, obj) {
  const r = await fetch(DOCS + '/' + p, { method: 'PATCH', headers: ADMIN, body: JSON.stringify({ fields: toFs(obj).mapValue.fields }) });
  if (!r.ok) throw new Error('putDoc ' + p + ' ' + r.status);
}
async function getDoc(p) {
  const r = await fetch(DOCS + '/' + p, { headers: ADMIN });
  if (r.status === 404) return null;
  const d = await r.json();
  return fromFs({ mapValue: { fields: d.fields || {} } });
}
async function listar(col) {
  const r = await fetch(DOCS + '/' + col + '?pageSize=300', { headers: ADMIN });
  const d = await r.json();
  return (d.documents || []).map((x) => Object.assign({ _id: x.name.split('/').pop() }, fromFs({ mapValue: { fields: x.fields || {} } })));
}
async function esperar(fn, msg, ms) {
  const fim = Date.now() + (ms || 15000);
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > fim) throw new Error('tempo esgotado: ' + msg + (negadas.length ? ' | negadas: ' + negadas.join(' / ') : ''));
    await sleep(300);
  }
}
async function auth(p, body, owner) {
  const r = await fetch(AUTH + '/identitytoolkit.googleapis.com/v1/' + p, { method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json' }, owner ? { Authorization: 'Bearer owner' } : {}), body: JSON.stringify(body) });
  return r.json();
}
// Cria a conta (ou entra, se já existir) com e-mail confirmado.
async function conta(email) {
  let r = await auth('accounts:signUp?key=x', { email, password: SENHA, returnSecureToken: true });
  if (!r.localId) r = await auth('accounts:signInWithPassword?key=x', { email, password: SENHA, returnSecureToken: true });
  if (!r.localId) throw new Error('não deu para usar a conta ' + email + ': ' + JSON.stringify(r).slice(0, 200));
  for (const proj of ['demo-goals', PROJETO]) await auth('projects/' + proj + '/accounts:update', { localId: r.localId, emailVerified: true }, true);
  return { email, uid: r.localId };
}

let browser, html32;
async function abrir(nome, acc, url) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { const g = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return String(k).indexOf('goals-boas-vindas') === 0 ? '1' : g.call(this, k); }; });
  await ctx.route((u) => /(^|\.)(google|gstatic|googleapis)\.com$/.test(u.hostname), (r) => r.abort());
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.on('console', (m) => { const t = m.text(); if (/permission|insufficient/i.test(t)) negadas.push(nome + ': ' + t.slice(0, 600)); });
  page.on('pageerror', (e) => console.log('  [' + nome + '] erro na página: ' + e.message));
  page.on('dialog', (d) => d.dismiss());
  await page.goto(url);
  await page.waitForSelector('#login-email', { state: 'visible', timeout: 20000 });
  await page.fill('#login-email', acc.email);
  await page.fill('#login-pass', SENHA);
  await page.click('#login-btn');
  await page.waitForSelector('#view-home:not([hidden])', { timeout: 20000 });
  await page.waitForFunction(() => document.getElementById('app').getAttribute('data-sync') === 'ok', null, { timeout: 20000 }).catch(() => {});
  await sleep(1500);
  return { ctx, page };
}
const metasDe = async (uid) => (await listar('metas')).filter((m) => (m.members || []).indexOf(uid) >= 0);

(async () => {
  html32 = v32Html();
  require('fs').writeFileSync(path.join(__dirname, '..', ARQ32), html32);
  await fetch('http://127.0.0.1:8080/emulator/v1/projects/' + PROJETO + '/databases/(default)/documents', { method: 'DELETE' });
  browser = await chromium.launch();
  try {
    // ---------------- Migração da 2.0 ----------------
    console.log('# migração da 2.0');
    const v1 = await conta('seu-email@exemplo.com');
    const v2 = await conta('email-dela@exemplo.com');
    const outro = await conta('q9-outro-' + RUN + '@exemplo.com');
    await putDoc('desafios/2027', { v: 1, goal: 20000, why: 'Nosso desafio', marks: { 1: 1767300000000, 5: 1767400000000 }, who: { 1: v1.uid, 5: v2.uid } });
    await putDoc('desafios/carro2027ab', { v: 2, name: 'Carro', goal: 600, start: '2027-01-01', end: '2027-06-30', freq: 'monthly', payDay: 5,
      values: [50, 100, 150, 300], marks: { 2: { t: 1767500000000, by: v2.uid } }, createdAt: 1767000000000 });
    await putDoc('desafios/_pessoas', { names: { [v1.uid]: 'Everton', [v2.uid]: 'Esposa' } });

    let a = await abrir('antigo1-3.7', v1, APP37);
    const m1 = await esperar(async () => { const l = await metasDe(v1.uid); return l.length >= 2 && l; }, 'metas da 2.0 trazidas para antigo1');
    const q = m1.find((m) => m._id === '2027');
    const c = m1.find((m) => m._id === 'carro2027ab');
    check(m1.length === 2, 'antigo1 (app 3.7): 2 metas trazidas (' + m1.map((m) => m._id).join(', ') + ')');
    check(q && q.owner === v1.uid && q.fromV2 === true && q.values.length === 200 && q.freq === 'seq', 'quadro 2027 (v1) virou meta com 200 quadradinhos, sequência, dono antigo1');
    check(q && q.marks['1'] && q.marks['1'].by === v1.uid && q.marks['5'] && q.marks['5'].by === v2.uid, 'marcações do quadro 2027 com quem marcou');
    check(c && c.name === 'Carro' && c.payDay === 5 && c.values.join() === '50,100,150,300' && c.marks['2'].by === v2.uid && c.createdAt === 1767000000000, 'meta v2 “Carro” com tudo (nome, dia, quadradinhos, marcação, data)');
    const perf = await esperar(() => getDoc('usuarios/' + v1.uid), 'perfil de antigo1');
    check(perf.name === 'Everton', 'perfil de antigo1 com o nome da lista antiga (' + perf.name + ')');
    const cards = await a.page.$$eval('#projects .pcard', (n) => n.length);
    check(cards === 2, 'antigo1 vê 2 metas na tela inicial');
    await a.ctx.close();

    // a segunda pessoa entra com o app 3.2 (versão anterior) e se junta
    a = await abrir('antigo2-3.2', v2, APP32);
    await esperar(async () => { const l = await metasDe(v2.uid); return l.length >= 2; }, 'antigo2 se junta às metas');
    await sleep(1500);
    let todas = await listar('metas');
    check(todas.length === 2, 'nada duplicou depois da segunda pessoa (app 3.2): ' + todas.length + ' metas');
    check(todas.every((m) => m.members.join() === [v1.uid, v2.uid].join() && m.owner === v1.uid), 'as duas pessoas nas duas metas, dono continua antigo1');
    await a.ctx.close();

    // a segunda pessoa abre de novo, agora com o app 3.7 (aparelho novo, sem a marca de “já migrou”)
    a = await abrir('antigo2-3.7', v2, APP37);
    await sleep(2500);
    todas = await listar('metas');
    check(todas.length === 2 && todas.every((m) => m.members.length === 2), 'abrir de novo no 3.7 não duplica nada');
    const cards2 = await a.page.$$eval('#projects .pcard', (n) => n.length);
    check(cards2 === 2, 'antigo2 vê as 2 metas no app 3.7');
    await a.ctx.close();

    // outra conta não vê nada
    a = await abrir('outro-3.7', outro, APP37);
    await sleep(2500);
    const cards3 = await a.page.$$eval('#projects .pcard', (n) => n.length);
    check(cards3 === 0 && (await listar('metas')).length === 2, 'outra conta não vê nem cria nada da 2.0');
    await a.ctx.close();

    // ---------------- App 3.2 com as regras novas ----------------
    console.log('# app 3.2 com as regras novas');
    const ana = await conta('q9-ana32-' + RUN + '@exemplo.com');
    const bia = await conta('q9-bia37-' + RUN + '@exemplo.com');
    const caio = await conta('q9-caio32-' + RUN + '@exemplo.com');
    const pa = await abrir('ana-3.2', ana, APP32);
    await pa.page.click('#new-btn');
    await pa.page.fill('#np-name', 'Viagem 32');
    await pa.page.click('#np-goals button >> nth=0');
    await pa.page.click('#np-create');
    const meta = await esperar(async () => (await metasDe(ana.uid))[0], 'meta criada no 3.2');
    check(meta.owner === ana.uid && meta.members.join() === ana.uid, 'app 3.2 cria meta');
    await pa.page.waitForSelector('#view-project:not([hidden])');
    await pa.page.click('#grid .tile[data-n="1"]');
    await esperar(async () => { const d = await getDoc('metas/' + meta._id); return d.marks['1'] && d.marks['1'].by === ana.uid; }, 'marcação 3.2');
    check(true, 'app 3.2 marca um quadradinho');
    await pa.page.evaluate(() => { document.getElementById('settings-project').open = true; });
    await pa.page.fill('#p-name', 'Viagem 32 nova');
    await pa.page.dispatchEvent('#p-name', 'change');
    await esperar(async () => (await getDoc('metas/' + meta._id)).name === 'Viagem 32 nova', 'renomear 3.2');
    check(true, 'app 3.2 renomeia');
    await pa.page.click('#invite-btn');
    const link = await esperar(async () => pa.page.inputValue('#invite-link'), 'link do convite 3.2');
    const cod = link.split('#convite-')[1];
    await esperar(() => getDoc('convites/' + cod), 'convite gravado pelo 3.2');
    check(true, 'app 3.2 cria convite');

    // Bia entra pelo app 3.7 com o convite do 3.2
    const pb = await abrir('bia-3.7', bia, APP37 + '#convite-' + cod);
    await pb.page.click('#invite-accept');
    await esperar(async () => (await getDoc('metas/' + meta._id)).members.indexOf(bia.uid) >= 0, 'bia entra');
    check(true, 'app 3.7 entra com convite criado no 3.2');
    // Caio entra pelo app 3.2
    const pc = await abrir('caio-3.2', caio, APP32 + '#convite-' + cod);
    await pc.page.click('#invite-accept');
    await esperar(async () => (await getDoc('metas/' + meta._id)).members.indexOf(caio.uid) >= 0, 'caio entra (3.2)');
    check(true, 'app 3.2 entra com convite');
    await pc.page.waitForSelector('#view-project:not([hidden])', { timeout: 5000 }).catch(() => pc.page.click('#projects .pcard'));
    await pc.page.click('#grid .tile[data-n="2"]');
    await esperar(async () => { const d = await getDoc('metas/' + meta._id); return d.marks['2'] && d.marks['2'].by === caio.uid; }, 'caio marca (3.2)');
    check(true, 'participante no app 3.2 marca');
    await pc.page.click('#grid .tile[data-n="1"]');
    await esperar(async () => !(await getDoc('metas/' + meta._id)).marks['1'], 'caio desmarca o de Ana (3.2)');
    check(true, 'participante no app 3.2 desmarca quadradinho de outra pessoa');
    await pc.page.evaluate(() => { document.getElementById('settings-project').open = true; });
    await pc.page.click('#leave-btn');
    await pc.page.click('#leave-yes');
    await esperar(async () => (await getDoc('metas/' + meta._id)).members.indexOf(caio.uid) < 0, 'caio sai (3.2)');
    check(true, 'participante no app 3.2 sai da meta');
    await pc.ctx.close();
    // Ana (3.2) remove Bia
    await pa.page.waitForSelector('#p-people [data-remove], #p-people button', { timeout: 10000 }).catch(() => {});
    const btnRem = await pa.page.$('#p-people button');
    if (btnRem) {
      await btnRem.click();
      await pa.page.click('#remove-yes');
      await esperar(async () => (await getDoc('metas/' + meta._id)).members.indexOf(bia.uid) < 0, 'ana remove bia (3.2)');
      check(true, 'dono no app 3.2 remove participante');
    } else check(false, 'botão de remover participante no 3.2 não apareceu');
    await pb.ctx.close();
    await pa.page.click('#p-delete');
    await pa.page.click('#p-delete-yes');
    await esperar(async () => !(await getDoc('metas/' + meta._id)), 'ana exclui (3.2)');
    check(true, 'dono no app 3.2 exclui a meta');
    await pa.ctx.close();
  } catch (e) {
    falhas++; console.log('FALHOU (parou): ' + String(e.message || e).split('\n')[0]);
  } finally {
    await browser.close();
    try { require('fs').unlinkSync(path.join(__dirname, '..', ARQ32)); } catch (e) { /* já apagado */ }
  }
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)' + (negadas.length ? '\nnegadas: ' + negadas.join('\n  ') : ''));
  process.exit(falhas ? 1 : 0);
})();
