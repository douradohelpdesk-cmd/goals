// Testes da frente 2 com conta (Auth Emulator de verdade + Firestore de mentira em tests/fake-firestore.mjs).
// Uso: tools/emu.sh <pasta> 20 ; node tests/frente2-conta.test.js
// Com FS=real, usa o Firestore Emulator (porta 8100) em vez do Firestore de mentira; nesse caso as regras
// de firestore.rules valem, e a semeadura dos dados é feita pelo próprio teste com o SDK de administrador
// do emulador (cabeçalho "Authorization: Bearer owner").
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { BASE, setupPage, addFonts, check } = require('./frente2-util');
const AUTH = 'http://127.0.0.1:9119';
const FSPORT = 8100;
const REAL = process.env.FS === 'real';
const APP = BASE + '/?emu=1&auth=9119&fs=' + FSPORT;
const SHOTS = process.env.SHOTS || '/tmp/frente2-shots';
fs.mkdirSync(SHOTS, { recursive: true });
const FAKE = fs.readFileSync(path.join(__dirname, 'fake-firestore.mjs'), 'utf8');

async function authApi(pathname, body) {
  const res = await fetch(AUTH + '/identitytoolkit.googleapis.com/v1/' + pathname + '?key=fake', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  return res.json();
}
async function newUser(email) {
  const r = await authApi('accounts:signUp', { email, password: 'senha123', returnSecureToken: true });
  if (!r.localId) throw new Error('signUp falhou: ' + JSON.stringify(r));
  return r.localId;
}
async function canSignIn(email) {
  const r = await authApi('accounts:signInWithPassword', { email, password: 'senha123', returnSecureToken: true });
  return !!r.localId;
}
// Firestore Emulator (quando existir): grava e lê como administrador, ignorando as regras.
const FS_REST = 'http://127.0.0.1:' + FSPORT + '/v1/projects/demo-goals/databases/(default)/documents';
function toValue(v) {
  if (v === null) return { nullValue: null };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
  if (typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toValue(x)])) } };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  return { stringValue: String(v) };
}
function fromValue(v) {
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, fromValue(x)]));
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('nullValue' in v) return null;
  return v.stringValue;
}
async function realSeed(seed) {
  await fetch('http://127.0.0.1:' + FSPORT + '/emulator/v1/projects/demo-goals/databases/(default)/documents', { method: 'DELETE' });
  for (const [p, d] of Object.entries(seed)) {
    const [col, id] = p.split('/');
    await fetch(FS_REST + '/' + col + '?documentId=' + id, {
      method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: toValue(d).mapValue.fields })
    });
  }
}
async function realStore() {
  const out = {};
  for (const col of ['metas', 'convites', 'usuarios']) {
    const r = await (await fetch(FS_REST + '/' + col + '?pageSize=300', { headers: { Authorization: 'Bearer owner' } })).json();
    (r.documents || []).forEach((d) => { out[col + '/' + d.name.split('/').pop()] = fromValue({ mapValue: { fields: d.fields || {} } }); });
  }
  return out;
}

async function preparePage(page, seed) {
  await setupPage(page);
  if (!REAL) {
    await page.route(/\/__sdk\/firebase-firestore\.js$/, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: FAKE }));
    await page.addInitScript((s) => {
      if (!localStorage.getItem('__fakeseeded')) { localStorage.setItem('__fakefs', JSON.stringify(s || {})); localStorage.setItem('__fakeseeded', '1'); }
    }, seed || {});
  }
}
async function store(page) {
  if (REAL) return realStore();
  return page.evaluate(() => JSON.parse(localStorage.getItem('__fakefs') || '{}'));
}

(async () => {
  const r = [];
  await fetch(AUTH + '/emulator/v1/projects/demo-goals/accounts', { method: 'DELETE' });
  if (REAL) await realSeed({});
  const browser = await chromium.launch();
  const stamp = Date.now();

  /* ---------- 1. Boas-vindas depois do cadastro ---------- */
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'pt-BR', serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await preparePage(page, {});
    await page.goto(APP);
    await page.waitForSelector('#login:not([hidden])');
    await addFonts(page);
    check(await page.isVisible('.legal-link a'), 'link “Privacidade e termos de uso” na tela de entrada', r);
    check((await page.getAttribute('.legal-link a', 'href')) === 'privacidade.html', 'link aponta para privacidade.html', r);
    await page.screenshot({ path: SHOTS + '/conta-entrada.png' });
    await page.click('#login-tabs [data-m="up"]');
    await page.fill('#signup-name', 'Ana');
    await page.fill('#login-email', 'ana' + stamp + '@exemplo.com');
    await page.fill('#login-pass', 'senha123');
    await page.click('#login-btn');
    await page.waitForSelector('#wl:not([hidden])', { timeout: 15000 });
    check(true, 'boas-vindas aparecem depois do cadastro', r);
    await page.click('#wl-next');
    await page.click('#wl-next');
    check(/convite/.test(await page.textContent('#wl-text')), 'terceiro passo fala de compartilhar com convite', r);
    await page.screenshot({ path: SHOTS + '/conta-wl3.png' });
    await page.click('#wl-next');
    await page.waitForTimeout(400);
    const uid = await page.evaluate(() => Object.keys(localStorage).filter((k) => /^goals-boas-vindas-/.test(k))[0].replace('goals-boas-vindas-', ''));
    const st = await store(page);
    const prof = st['usuarios/' + uid] || {};
    check(prof.welcomeDone === true, 'welcomeDone: true gravado em usuarios/{uid}', r);
    check(prof.name === 'Ana', 'nome continua no perfil (' + prof.name + ')', r);
    check(Object.keys(prof).every((k) => ['name', 'updatedAt', 'welcomeDone'].includes(k)), 'perfil só com name, updatedAt e welcomeDone: ' + Object.keys(prof).join(', '), r);
    await page.reload();
    await page.waitForTimeout(1500);
    check(await page.isHidden('#wl'), 'boas-vindas não aparecem de novo (registro do aparelho)', r);
    await page.evaluate(() => Object.keys(localStorage).filter((k) => /^goals-boas-vindas/.test(k)).forEach((k) => localStorage.removeItem(k)));
    await page.reload();
    await page.waitForTimeout(1500);
    check(await page.isHidden('#wl'), 'boas-vindas não aparecem de novo em outro aparelho (welcomeDone do perfil)', r);
    check(await page.isVisible('#first-goal'), 'conta nova sem metas vê a sugestão de primeira meta', r);
    check(errors.length === 0, 'sem erros de JavaScript ' + errors.join(' | '), r);
    await ctx.close();
  }

  /* ---------- 2. Excluir conta ---------- */
  const eA = 'a' + stamp + '@exemplo.com', eB = 'b' + stamp + '@exemplo.com', eC = 'c' + stamp + '@exemplo.com', eD = 'd' + stamp + '@exemplo.com';
  const A = await newUser(eA), B = await newUser(eB), C = await newUser(eC), D = await newUser(eD);
  const base = { v: 3, goal: 100, start: '2026-01-01', end: '2026-12-31', freq: 'daily', values: [10, 20, 30, 40], createdAt: 1 };
  const seed = {
    'metas/soa': Object.assign({}, base, { name: 'Só da Ana', owner: A, members: [A], marks: { 1: { t: 1, by: A } } }),
    'metas/dela': Object.assign({}, base, { name: 'Criada pela Ana', owner: A, members: [A, C, B], roles: { C: 'view' }, quotas: { [A]: 50, [B]: 50 },
      marks: { 1: { t: 1, by: A }, 2: { t: 2, by: B } } }),
    'metas/dodaniel': Object.assign({}, base, { name: 'Do Daniel', owner: D, members: [D, A], roles: { [A]: 'view' }, quotas: { [A]: 10 }, marks: { 3: { t: 3, by: A } } }),
    'metas/lixeira': Object.assign({}, base, { name: 'Na lixeira', owner: A, members: [A, B], deletedAt: 5 }),
    'metas/outra': Object.assign({}, base, { name: 'Sem a Ana', owner: B, members: [B] }),
    'convites/aaaaaaaaaaaaaaaaaaaaaaaa': { metaId: 'dela', owner: A, metaName: 'Criada pela Ana', ownerName: 'Ana', createdAt: 1, expiresAt: Date.now() + 86400000 },
    'convites/bbbbbbbbbbbbbbbbbbbbbbbb': { metaId: 'soa', owner: A, metaName: 'Só da Ana', ownerName: 'Ana', createdAt: 1, expiresAt: Date.now() + 86400000 },
    'convites/dddddddddddddddddddddddd': { metaId: 'dodaniel', owner: D, metaName: 'Do Daniel', ownerName: 'Daniel', createdAt: 1, expiresAt: Date.now() + 86400000 },
    ['usuarios/' + A]: { name: 'Ana', welcomeDone: true },
    ['usuarios/' + B]: { name: 'Bia' },
    ['usuarios/' + C]: { name: 'Caio' },
    ['usuarios/' + D]: { name: 'Daniel' }
  };
  // a chave literal "C" em roles foi só para montar o objeto; troca pelo uid real
  seed['metas/dela'].roles = { [C]: 'view' };
  if (REAL) await realSeed(seed);
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'pt-BR', serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await preparePage(page, seed);
    await page.goto(APP);
    await page.waitForSelector('#login:not([hidden])');
    await page.evaluate(() => { localStorage.setItem('goals-tema', 'auto'); localStorage.setItem('desafio-2027-estado', '{}'); });
    await page.fill('#login-email', eA);
    await page.fill('#login-pass', 'senha123');
    await page.click('#login-btn');
    await page.waitForSelector('.pcard', { timeout: 15000 });
    await page.waitForTimeout(800);
    check(await page.isHidden('#wl'), 'conta com welcomeDone não vê as boas-vindas', r);
    await addFonts(page);
    await page.click('#settings-btn');
    await page.waitForTimeout(400);
    check(await page.isVisible('#del-open'), '“Excluir conta” aparece no grupo Conta', r);
    await page.click('#del-open');
    check(await page.evaluate(() => document.activeElement.id === 'del-pass'), 'foco vai para o campo de senha', r);
    await page.evaluate(() => document.getElementById('del-box').scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: SHOTS + '/conta-excluir-light.png' });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await page.screenshot({ path: SHOTS + '/conta-excluir-dark.png' });
    await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
    // senha vazia
    await page.click('#del-yes');
    check(/Digite sua senha/.test(await page.textContent('#del-msg')), 'sem senha: pede a senha', r);
    // senha errada
    const before = JSON.stringify(await store(page));
    await page.fill('#del-pass', 'errada999');
    await page.click('#del-yes');
    await page.waitForFunction(() => !document.getElementById('del-msg').hidden && !document.getElementById('del-yes').disabled, null, { timeout: 15000 });
    check(/Senha incorreta/.test(await page.textContent('#del-msg')), 'senha errada: “' + (await page.textContent('#del-msg')) + '”', r);
    check(JSON.stringify(await store(page)) === before, 'senha errada: nada foi apagado', r);
    // falha no meio (convites), depois tentar de novo
    if (!REAL) await page.evaluate(() => localStorage.setItem('__fakefail', JSON.stringify({ op: 'getDocsFromServer', match: 'convites', code: 'unavailable' })));
    await page.fill('#del-pass', 'senha123');
    await page.click('#del-yes');
    if (!REAL) {
      await page.waitForFunction(() => !document.getElementById('del-msg').hidden && !document.getElementById('del-yes').disabled, null, { timeout: 15000 });
      const msg = await page.textContent('#del-msg');
      check(/Tentar de novo/.test(msg) && /continua existindo/.test(msg), 'falha no meio: avisa e oferece tentar de novo: “' + msg + '”', r);
      check((await page.textContent('#del-yes')) === 'Tentar de novo', 'botão vira “Tentar de novo”', r);
      check(await canSignIn(eA), 'falha no meio: a conta continua existindo', r);
      await page.evaluate(() => document.getElementById('del-box').scrollIntoView({ block: 'center' }));
      await page.screenshot({ path: SHOTS + '/conta-excluir-falha.png' });
      await page.click('#del-yes');
    }
    await page.waitForSelector('#login:not([hidden])', { timeout: 20000 });
    await page.waitForFunction(() => /excluída/.test(document.getElementById('login-msg').textContent), null, { timeout: 15000 });
    check(true, 'depois de excluir, a tela de entrada mostra: “' + (await page.textContent('#login-msg')) + '”', r);
    await addFonts(page);
    await page.screenshot({ path: SHOTS + '/conta-excluida.png' });
    const st = await store(page);
    check(!st['metas/soa'], 'meta só da pessoa: apagada', r);
    const dela = st['metas/dela'] || {};
    check(dela.owner === C, 'meta compartilhada que criou: passou para quem entrou primeiro (owner=' + (dela.owner === C ? 'C' : dela.owner) + ')', r);
    check(JSON.stringify(dela.members) === JSON.stringify([C, B]), 'meta compartilhada que criou: saiu de members', r);
    check(!dela.roles || !dela.roles[C], 'novo dono deixa de ser “só acompanha”', r);
    check(!dela.quotas || (dela.quotas[A] === undefined && dela.quotas[B] === 50), 'cota da pessoa removida, as outras ficam', r);
    check(dela.marks && dela.marks[1] && dela.marks[2], 'marcações continuam na meta passada', r);
    const dd = st['metas/dodaniel'] || {};
    check(JSON.stringify(dd.members) === JSON.stringify([D]) && dd.owner === D, 'meta de outra pessoa: saiu', r);
    check(!dd.roles || dd.roles[A] === undefined, 'meta de outra pessoa: papel removido', r);
    check(!dd.quotas || dd.quotas[A] === undefined, 'meta de outra pessoa: cota removida', r);
    check(!st['metas/lixeira'], 'meta compartilhada na lixeira que criou: apagada de vez', r);
    check(!!st['metas/outra'], 'meta sem a pessoa: intacta', r);
    check(!st['convites/aaaaaaaaaaaaaaaaaaaaaaaa'] && !st['convites/bbbbbbbbbbbbbbbbbbbbbbbb'], 'convites da pessoa: apagados', r);
    check(!!st['convites/dddddddddddddddddddddddd'], 'convite de outra pessoa: intacto', r);
    check(!st['usuarios/' + A], 'perfil usuarios/{uid}: apagado', r);
    check(!!st['usuarios/' + B], 'perfis dos outros: intactos', r);
    check(!(await canSignIn(eA)), 'conta apagada no Auth (não entra mais)', r);
    const keys = await page.evaluate(() => Object.keys(localStorage).filter((k) => /^(goals|desafio)/.test(k)));
    check(keys.length === 0, 'dados locais do app apagados (' + keys.join(', ') + ')', r);
    if (!REAL) {
      const flog = await page.evaluate(() => window.__fakeLog || []);
      check(true, 'registro do Firestore de mentira após recarregar: ' + (flog.length ? flog.join('; ') : '(página recarregada)'), r);
    }
    check(errors.length === 0, 'sem erros de JavaScript ' + errors.join(' | '), r);
    await ctx.close();
  }
  await browser.close();
  console.log(r.join('\n'));
})().catch((e) => { console.error(e); process.exit(1); });
