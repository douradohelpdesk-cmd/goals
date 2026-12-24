// Firestore de mentira (só para testes): guarda os documentos na memória da página e registra cada gravação
// em window.__mockLog, para conferir o formato do que o app grava quando o emulador do Firestore não está disponível.
// Não confere as regras de segurança.
const store = window.__mockStore = window.__mockStore || {};
const log = window.__mockLog = window.__mockLog || [];
const listeners = new Set();
const DEL = { __mock: 'delete' };
const TS = { __mock: 'serverTimestamp' };
export class FieldPath { constructor(...segs) { this.segs = segs; } }
export function deleteField() { return DEL; }
export function serverTimestamp() { return TS; }
export function arrayUnion(...v) { return { __mock: 'union', v }; }
export function arrayRemove(...v) { return { __mock: 'remove', v }; }
export function initializeFirestore() { return {}; }
export function getFirestore() { return {}; }
export function persistentLocalCache() { return {}; }
export function persistentMultipleTabManager() { return {}; }
export function connectFirestoreEmulator() {}
export function doc(db, col, id) { return { path: col + '/' + id, id }; }
export function collection(db, col) { return { col }; }
export function where(f, op, v) { return { f, op, v }; }
export function query(c, w) { return { col: c.col, where: w }; }
const clone = o => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));
function snapDoc(path) {
  const d = store[path];
  return { id: path.split('/').pop(), exists: () => !!d, data: () => clone(d) };
}
function fire() { listeners.forEach(l => setTimeout(l, 0)); }
export function onSnapshot(target, opts, next, err) {
  if (typeof opts === 'function') { err = next; next = opts; }
  const run = () => {
    if (target.path) { next(snapDoc(target.path)); return; }
    const docs = Object.keys(store).filter(p => p.startsWith(target.col + '/') &&
      (!target.where || (store[p][target.where.f] || []).includes(target.where.v))).map(snapDoc);
    next({ docs, metadata: { fromCache: false, hasPendingWrites: false } });
  };
  listeners.add(run);
  setTimeout(run, 20);
  return () => listeners.delete(run);
}
function show(v) {
  if (v === DEL) return '<apagar>';
  if (v === TS) return '<hora do servidor>';
  if (v instanceof FieldPath) return v.segs.join('.');
  if (v && typeof v === 'object') { const o = Array.isArray(v) ? [] : {}; Object.keys(v).forEach(k => { o[k] = show(v[k]); }); return o; }
  return v;
}
function setPath(obj, segs, val) {
  let o = obj;
  for (let i = 0; i < segs.length - 1; i++) { if (!o[segs[i]] || typeof o[segs[i]] !== 'object') o[segs[i]] = {}; o = o[segs[i]]; }
  const k = segs[segs.length - 1];
  if (val === DEL) delete o[k];
  else if (val === TS) o[k] = Date.now();
  else if (val && val.__mock === 'union') o[k] = Array.from(new Set((o[k] || []).concat(val.v)));
  else if (val && val.__mock === 'remove') o[k] = (o[k] || []).filter(x => !val.v.includes(x));
  else o[k] = clone(val);
}
export async function updateDoc(ref, ...args) {
  log.push({ op: 'update', path: ref.path, args: show(args) });
  if (!store[ref.path]) { const e = new Error('no doc'); e.code = 'permission-denied'; throw e; }
  if (args.length === 1) Object.keys(args[0]).forEach(k => setPath(store[ref.path], k.split('.'), args[0][k]));
  else for (let i = 0; i < args.length; i += 2) setPath(store[ref.path], args[i] instanceof FieldPath ? args[i].segs : String(args[i]).split('.'), args[i + 1]);
  fire();
}
export async function setDoc(ref, data, opts) {
  log.push({ op: 'set', path: ref.path, args: show([data]) });
  const base = opts && opts.merge ? (store[ref.path] || {}) : {};
  Object.keys(data).forEach(k => setPath(base, [k], data[k]));
  store[ref.path] = base;
  fire();
}
export async function deleteDoc(ref) { log.push({ op: 'delete', path: ref.path }); delete store[ref.path]; fire(); }
export async function getDoc(ref) { return snapDoc(ref.path); }
export async function getDocsFromServer() { return { docs: [] }; }
export async function getDocs() { return { docs: [], size: 0, empty: true }; }
export function writeBatch() { const ops = []; return { update() { return this; }, delete() { return this; }, set() { return this; }, commit: async () => {} }; }
// Transação simples (sem concorrência): lê do armazenamento e aplica as gravações no fim, registradas como 'update'.
export async function runTransaction(db, fn) {
  const ops = [];
  const tx = { get: async ref => snapDoc(ref.path), update(ref, ...a) { ops.push([ref, a]); return tx; } };
  const out = await fn(tx);
  for (const [ref, a] of ops) await updateDoc(ref, ...a);
  return out;
}
