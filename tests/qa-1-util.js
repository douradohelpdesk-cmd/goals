// Utilidades dos testes do agente de QA 1 (entrada e conta), com os emuladores compartilhados.
// Supõe: Firestore Emulator em 8080, Auth Emulator em 9099 e o site servido em PORT.
const PORT = Number(process.env.PORT || 5611);
const PROJ = process.env.PROJ || 'demo-q1';
const BASE = 'http://127.0.0.1:' + PORT;
const APP = BASE + '/?emu=1&auth=9099&fs=8080&proj=' + PROJ;
const AUTH = 'http://127.0.0.1:9099';
// O Auth Emulator roda num projeto só (demo-goals), compartilhado pelos agentes: por isso os e-mails têm prefixo.
const AUTH_PROJ = process.env.AUTH_PROJ || 'demo-goals';
const FS_REST = 'http://127.0.0.1:8080/v1/projects/' + PROJ + '/databases/(default)/documents';
const SKIP_WELCOME = () => {
  const g = Storage.prototype.getItem;
  Storage.prototype.getItem = function (k) { return String(k).indexOf('goals-boas-vindas') === 0 ? '1' : g.call(this, k); };
};

async function authApi(pathname, body, bearer) {
  const headers = { 'Content-Type': 'application/json' };
  if (bearer) headers.Authorization = 'Bearer owner';
  const res = await fetch(AUTH + '/identitytoolkit.googleapis.com/v1/' + pathname + (bearer ? '' : '?key=fake'), {
    method: 'POST', headers, body: JSON.stringify(body)
  });
  return res.json();
}
async function newUser(email, password = 'senha123', verified = false) {
  const r = await authApi('accounts:signUp', { email, password, returnSecureToken: true });
  if (!r.localId) throw new Error('signUp falhou: ' + JSON.stringify(r));
  if (verified) await verify(r.localId);
  return r.localId;
}
async function verify(uid) {
  return authApi('projects/' + AUTH_PROJ + '/accounts:update', { localId: uid, emailVerified: true }, true);
}
async function canSignIn(email, password = 'senha123') {
  const r = await authApi('accounts:signInWithPassword', { email, password, returnSecureToken: true });
  return !!r.localId;
}
async function oobCodes() {
  const r = await (await fetch(AUTH + '/emulator/v1/projects/' + AUTH_PROJ + '/oobCodes')).json();
  return r.oobCodes || [];
}
async function oobFor(email, type) {
  return (await oobCodes()).filter((c) => c.email === email && (!type || c.requestType === type));
}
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
async function clearDb() {
  await fetch('http://127.0.0.1:8080/emulator/v1/projects/' + PROJ + '/databases/(default)/documents', { method: 'DELETE' });
}
async function seed(docs) {
  for (const [p, d] of Object.entries(docs)) {
    const [col, id] = p.split('/');
    const r = await fetch(FS_REST + '/' + col + '?documentId=' + id, {
      method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: toValue(d).mapValue.fields })
    });
    if (!r.ok) throw new Error('seed ' + p + ': ' + (await r.text()));
  }
}
async function store() {
  const out = {};
  for (const col of ['metas', 'convites', 'usuarios']) {
    const r = await (await fetch(FS_REST + '/' + col + '?pageSize=300', { headers: { Authorization: 'Bearer owner' } })).json();
    (r.documents || []).forEach((d) => { out[col + '/' + d.name.split('/').pop()] = fromValue({ mapValue: { fields: d.fields || {} } }); });
  }
  return out;
}
async function preparePage(page) {
  await page.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|www\.gstatic\.com)\//, (r) => r.abort());
}
function meta(id, owner, members, extra) {
  return Object.assign({ v: 3, name: 'Meta ' + id, goal: 100, start: '2026-01-01', end: '2026-12-31', freq: 'seq',
    values: [10, 20, 30, 40], marks: {}, owner, members, createdAt: Date.now() }, extra || {});
}
const results = [];
function check(cond, msg) {
  results.push((cond ? 'OK   ' : 'FALHA') + ' ' + msg);
  console.log((cond ? 'OK   ' : 'FALHA') + ' ' + msg);
  if (!cond) process.exitCode = 1;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
module.exports = { PORT, PROJ, BASE, APP, AUTH, FS_REST, SKIP_WELCOME, authApi, newUser, verify, canSignIn, oobCodes, oobFor,
  clearDb, seed, store, preparePage, meta, check, results, sleep };
