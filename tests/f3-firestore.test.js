// Frente 3: testes com o Firebase Emulator (Auth + Firestore), duas pessoas numa meta compartilhada.
// Pré-requisito: o .jar do emulador do Firestore em ~/.cache/firebase/emulators/ e o emu.sh no deslocamento 30:
//   /home/claude/tools/emu.sh /home/claude/wt-meta 30 && node tests/f3-firestore.test.js
// Os dados iniciais entram pela API REST do emulador com “Bearer owner” (passa por cima das regras);
// tudo o que o app grava passa pelas regras de firestore.rules. Quando uma gravação é negada, o teste avisa qual foi.
const assert = require('assert');
const { playwright, newPage } = require('./f3-helpers');

const SITE = 'http://127.0.0.1:5530';
const AUTH = 'http://127.0.0.1:9129';
const FS = 'http://127.0.0.1:8110';
const PROJECT = 'demo-goals';
const APP = SITE + '/?emu=1&auth=9129&fs=8110';
const DOCS = FS + '/v1/projects/' + PROJECT + '/databases/(default)/documents';
const ADMIN = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

function toFs(v) {
  if (v === null) return { nullValue: null };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toFs) } };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  const fields = {};
  Object.keys(v).forEach(k => { fields[k] = toFs(v[k]); });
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
  return undefined;
}
async function j(url, opts) {
  const r = await fetch(url, opts);
  const t = await r.text();
  if (!r.ok) throw new Error(url + ' -> ' + r.status + ' ' + t);
  return t ? JSON.parse(t) : {};
}
async function putDoc(path, obj) {
  const fields = toFs(obj).mapValue.fields;
  return j(DOCS + '/' + path, { method: 'PATCH', headers: ADMIN, body: JSON.stringify({ fields }) });
}
async function getDoc(path) {
  const r = await fetch(DOCS + '/' + path, { headers: ADMIN });
  if (r.status === 404) return null;
  const d = await r.json();
  return fromFs({ mapValue: { fields: d.fields || {} } });
}
async function signUp(email, name) {
  const u = await j(AUTH + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'segredo123', returnSecureToken: true }) });
  await j(AUTH + '/identitytoolkit.googleapis.com/v1/projects/' + PROJECT + '/accounts:update', { method: 'POST', headers: ADMIN,
    body: JSON.stringify({ localId: u.localId, emailVerified: true }) });
  await putDoc('usuarios/' + u.localId, { name });
  return u.localId;
}
async function login(page, email) {
  await page.goto(APP);
  await page.waitForSelector('#login-email');
  await page.fill('#login-email', email);
  await page.fill('#login-pass', 'segredo123');
  await page.click('#login-btn');
  await page.waitForSelector('#view-home:not([hidden])');
  await page.waitForFunction(() => document.getElementById('app').getAttribute('data-sync') === 'ok', null, { timeout: 15000 });
}
function ymd(d) { return d.toISOString().slice(0, 10); }
const sum = a => a.reduce((x, y) => x + y, 0);
const denied = [];
function watchDenied(page, who) {
  page.on('console', m => { if (/permission-denied|PERMISSION_DENIED/i.test(m.text())) denied.push(who + ': ' + m.text().slice(0, 160)); });
  page.on('dialog', d => d.dismiss());
}
async function waitDoc(path, test, label) {
  for (let i = 0; i < 40; i++) {
    const d = await getDoc(path);
    if (test(d)) return d;
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('gravação não chegou ao Firestore: ' + label + (denied.length ? ' | negadas: ' + denied.join(' / ') : ''));
}

(async () => {
  await fetch(FS + '/emulator/v1/projects/' + PROJECT + '/databases/(default)/documents', { method: 'DELETE' });
  await fetch(AUTH + '/emulator/v1/projects/' + PROJECT + '/accounts', { method: 'DELETE' });
  const ana = await signUp('ana@exemplo.com', 'Ana');
  const beto = await signUp('beto@exemplo.com', 'Beto');
  const now = Date.now();
  const start = ymd(new Date(now - 20 * 86400000));
  const end = ymd(new Date(now + 200 * 86400000));
  const values = [10, 20, 30, 40, 50, 60, 70, 80, 90, 550];
  await putDoc('metas/compartilhada', { v: 3, name: 'Casa nova', goal: 1000, start, end, freq: 'weekly', values,
    marks: { 2: { t: now - 3 * 86400000, by: ana }, 5: { t: now - 86400000, by: beto } }, owner: ana, members: [ana, beto], createdAt: now - 20 * 86400000 });
  await putDoc('metas/velha', { v: 3, name: 'Velha na lixeira', goal: 100, start, end, freq: 'daily', values: [50, 50], marks: {},
    owner: ana, members: [ana, beto], createdAt: 1, deletedAt: now - 31 * 86400000 });
  await putDoc('metas/recente', { v: 3, name: 'Recente na lixeira', goal: 100, start, end, freq: 'daily', values: [50, 50], marks: {},
    owner: ana, members: [ana, beto], createdAt: 2, deletedAt: now - 2 * 86400000 });

  const browser = await playwright.chromium.launch();
  const pa = await newPage(browser); watchDenied(pa, 'Ana');
  const pb = await newPage(browser); watchDenied(pb, 'Beto');
  await login(pa, 'ana@exemplo.com');
  await login(pb, 'beto@exemplo.com');
  const results = [];
  const step = async (label, fn) => {
    try { await fn(); results.push('ok    ' + label); } catch (e) { results.push('FALHOU ' + label + ': ' + String(e.message).split('\n')[0]); }
  };

  await step('lixeira: com mais de 30 dias, o app de quem criou apaga de vez ao abrir', async () => {
    await waitDoc('metas/velha', d => d === null, 'deleteDoc da meta velha');
  });
  await step('lixeira: os outros participantes não veem a meta na lixeira', async () => {
    const names = await pb.$$eval('#projects .pcard-name', n => n.map(x => x.textContent));
    assert.ok(!names.includes('Recente na lixeira') && names.includes('Casa nova'), JSON.stringify(names));
    assert.ok(await pb.isHidden('#f3-trash-box'));
  });
  await step('lixeira: quem criou vê na área Lixeira', async () => {
    assert.ok((await pa.textContent('#f3-trash-list')).includes('Recente na lixeira'));
  });
  await step('depósito avulso de quem participa (Beto), com centavos', async () => {
    await pb.click('#projects .pcard');
    await pb.click('#f3-extra-btn');
    await pb.fill('#f3-x-value', '25,75');
    await pb.fill('#f3-x-note', 'moedas');
    await pb.click('#f3-x-save');
    const d = await waitDoc('metas/compartilhada', d => d && d.extras && Object.keys(d.extras).length === 1, 'extras.<id> do Beto');
    const x = Object.values(d.extras)[0];
    assert.strictEqual(x.v, 25.75); assert.strictEqual(x.by, beto); assert.strictEqual(x.note, 'moedas');
  });
  await step('histórico com filtro por pessoa (Ana vê o avulso do Beto)', async () => {
    await pa.click('#projects .pcard:has-text("Casa nova")');
    await pa.waitForFunction(() => document.getElementById('total').textContent.includes('95,75'));
    await pa.click('#f3-history-btn');
    assert.ok(await pa.isVisible('#f3-h-filter'));
    assert.strictEqual(await pa.$$eval('#f3-h-list li', l => l.length), 3);
    await pa.click('#f3-h-filter [data-who="' + beto + '"]');
    const items = await pa.$$eval('#f3-h-list li', l => l.map(x => x.textContent));
    assert.strictEqual(items.length, 2);
    assert.ok(items.every(t => t.includes('Beto')));
    assert.ok(await pa.isVisible('#f3-h-list [data-del]'), 'quem criou pode apagar o avulso dos outros');
    await pa.keyboard.press('Escape');
  });
  await step('ajustar a meta (Ana, quem criou): uma gravação com goal, end, freq, payDay, values e marks', async () => {
    await pa.click('#settings-project summary');
    await pa.click('#f3-adjust-btn');
    await pa.fill('#f3-a-goal', '2.000');
    await pa.click('#f3-a-freqs [data-freq="monthly"]');
    await pa.selectOption('#f3-a-day', '10');
    await pa.click('#f3-a-save');
    const d = await waitDoc('metas/compartilhada', d => d && d.goal === 2000, 'ajuste da meta');
    assert.strictEqual(sum(d.values), 2000);
    assert.strictEqual(d.freq, 'monthly'); assert.strictEqual(d.payDay, 10);
    const kept = Object.entries(d.marks).map(([k, m]) => d.values[k - 1] + ':' + m.by).sort();
    assert.deepStrictEqual(kept, ['20:' + ana, '50:' + beto].sort());
  });
  await step('Beto vê o ajuste e não tem o botão de ajustar', async () => {
    await pb.waitForFunction(() => document.getElementById('total-of').textContent.includes('2.000'));
    assert.ok(await pb.isHidden('#f3-adjust-btn'));
    assert.ok(await pb.isHidden('#f3-archive-btn'));
  });
  await step('Beto apaga o próprio avulso', async () => {
    await pb.click('#f3-history-btn');
    await pb.click('#f3-h-list [data-del]');
    await pb.click('#f3-h-list [data-del-yes]');
    await waitDoc('metas/compartilhada', d => d && (!d.extras || !Object.keys(d.extras).length), 'apagar extras.<id>');
    await pb.keyboard.press('Escape');
  });
  await step('arquivar e desarquivar (Ana)', async () => {
    await pa.click('#f3-archive-btn');
    await waitDoc('metas/compartilhada', d => d && d.archivedAt > 0, 'archivedAt');
    await pa.waitForSelector('#f3-arch-box:not([hidden])');
    await pa.click('#f3-arch-sum');
    await pa.click('#f3-arch-list [data-unarchive]');
    await waitDoc('metas/compartilhada', d => d && !('archivedAt' in d), 'apagar archivedAt');
  });
  await step('mandar para a lixeira (Ana): some para o Beto', async () => {
    await pa.click('#projects .pcard:has-text("Casa nova")');
    await pa.click('#p-delete');
    await pa.click('#p-delete-yes');
    await waitDoc('metas/compartilhada', d => d && d.deletedAt > 0, 'deletedAt');
    await pb.waitForSelector('#view-home:not([hidden])');
    await pb.waitForFunction(() => ![...document.querySelectorAll('#projects .pcard-name')].some(n => n.textContent === 'Casa nova'));
  });
  await step('restaurar (Ana): volta para o Beto', async () => {
    await pa.click('#f3-trash-sum');
    await pa.click('#f3-trash-list li:has-text("Casa nova") [data-restore]');
    await waitDoc('metas/compartilhada', d => d && !('deletedAt' in d), 'apagar deletedAt');
    await pb.waitForFunction(() => [...document.querySelectorAll('#projects .pcard-name')].some(n => n.textContent === 'Casa nova'));
  });
  await step('apagar de vez (Ana)', async () => {
    await pa.click('#f3-trash-list li:has-text("Recente") [data-purge]');
    await pa.click('#f3-trash-list [data-purge-yes]');
    await waitDoc('metas/recente', d => d === null, 'deleteDoc');
  });

  console.log(results.join('\n'));
  if (denied.length) console.log('\nGravações negadas pelas regras atuais:\n' + [...new Set(denied)].join('\n'));
  await browser.close();
  if (results.some(r => r.startsWith('FALHOU'))) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
