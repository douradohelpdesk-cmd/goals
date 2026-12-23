// Firestore de mentira, só para os testes da frente 2 quando o emulador do Firestore não está disponível.
// Substitui /__sdk/firebase-firestore.js (via page.route no Playwright). NÃO aplica as regras do Firestore.
// Os dados ficam em localStorage['__fakefs'] (sobrevivem ao recarregar a página); falhas simuladas em
// localStorage['__fakefail'] = JSON {op, match, code} (vale uma vez).
const KEY = '__fakefs';
function load() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } }
let store = load();
function save() { localStorage.setItem(KEY, JSON.stringify(store)); }
const listeners = new Set();
let dead = false;
const log = (window.__fakeLog = window.__fakeLog || []);

function maybeFail(op, path) {
  let f;
  try { f = JSON.parse(localStorage.getItem('__fakefail') || 'null'); } catch (e) { f = null; }
  if (f && (!f.op || f.op === op) && path.indexOf(f.match || '') !== -1) {
    localStorage.removeItem('__fakefail');
    const err = new Error('falha simulada'); err.code = f.code || 'unavailable';
    return err;
  }
  return null;
}
function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
function snapDoc(path) {
  const id = path.split('/').pop();
  const d = store[path];
  return { id, ref: { type: 'doc', path, id }, exists: () => d !== undefined, data: () => clone(d) };
}
function matches(q, path) {
  const parts = path.split('/');
  if (parts.length !== 2 || parts[0] !== q.coll) return false;
  const d = store[path];
  return (q.wheres || []).every((w) => {
    const v = d[w.f];
    if (w.op === 'array-contains') return Array.isArray(v) && v.indexOf(w.v) !== -1;
    if (w.op === '==') return v === w.v;
    return false;
  });
}
function runQuery(q) {
  const docs = Object.keys(store).filter((p) => matches(q, p)).sort().map(snapDoc);
  return { docs, empty: !docs.length, size: docs.length, metadata: { fromCache: false, hasPendingWrites: false } };
}
function notify() {
  listeners.forEach((l) => setTimeout(() => { if (!dead && listeners.has(l)) l.fire(); }, 0));
}
function resolveVal(cur, v) {
  if (v && v.__op === 'ts') return Date.now();
  if (v && v.__op === 'union') { const a = Array.isArray(cur) ? cur.slice() : []; v.vals.forEach((x) => { if (a.indexOf(x) === -1) a.push(x); }); return a; }
  if (v && v.__op === 'remove') { const a = Array.isArray(cur) ? cur : []; return a.filter((x) => v.vals.indexOf(x) === -1); }
  return clone(v);
}
function setPath(obj, segs, v) {
  let o = obj;
  for (let i = 0; i < segs.length - 1; i++) {
    if (v && v.__op === 'del' && (o[segs[i]] === undefined)) return;
    if (typeof o[segs[i]] !== 'object' || o[segs[i]] === null) o[segs[i]] = {};
    o = o[segs[i]];
  }
  const last = segs[segs.length - 1];
  if (v && v.__op === 'del') delete o[last];
  else o[last] = resolveVal(o[last], v);
}
function deepMerge(dst, src) {
  Object.keys(src).forEach((k) => {
    const v = src[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && !v.__op) {
      if (typeof dst[k] !== 'object' || dst[k] === null) dst[k] = {};
      deepMerge(dst[k], v);
    } else if (v && v.__op === 'del') delete dst[k];
    else dst[k] = resolveVal(dst[k], v);
  });
}
function wrap(op, path, fn) {
  return new Promise((resolve, reject) => setTimeout(() => {
    if (dead) { reject(Object.assign(new Error('terminated'), { code: 'failed-precondition' })); return; }
    const err = maybeFail(op, path);
    if (err) { log.push(op + ' ' + path + ' FALHOU ' + err.code); reject(err); return; }
    try { const r = fn(); log.push(op + ' ' + path); resolve(r); } catch (e) { reject(e); }
  }, 5));
}

export class FieldPath { constructor(...segs) { this.segs = segs; } }
export function initializeFirestore() { return { fake: true }; }
export function getFirestore() { return { fake: true }; }
export function persistentLocalCache() { return {}; }
export function persistentMultipleTabManager() { return {}; }
export function connectFirestoreEmulator() {}
export function collection(db, name) { return { type: 'coll', coll: name, wheres: [] }; }
export function doc(db, col, id) { return { type: 'doc', path: col + '/' + id, id }; }
export function where(f, op, v) { return { f, op, v }; }
export function query(c, ...ws) { return { type: 'query', coll: c.coll, wheres: (c.wheres || []).concat(ws) }; }
export function serverTimestamp() { return { __op: 'ts' }; }
export function arrayUnion(...vals) { return { __op: 'union', vals }; }
export function arrayRemove(...vals) { return { __op: 'remove', vals }; }
export function deleteField() { return { __op: 'del' }; }
export function getDoc(ref) { return wrap('getDoc', ref.path, () => snapDoc(ref.path)); }
export function getDocs(q) { return wrap('getDocs', q.coll, () => runQuery(q)); }
export function getDocsFromServer(q) { return wrap('getDocsFromServer', q.coll, () => runQuery(q)); }
export function setDoc(ref, d, opts) {
  return wrap('setDoc', ref.path, () => {
    if (opts && opts.merge && store[ref.path]) deepMerge(store[ref.path], d);
    else { const n = {}; deepMerge(n, d); store[ref.path] = n; }
    save(); notify();
  });
}
export function updateDoc(ref, ...args) {
  return wrap('updateDoc', ref.path, () => {
    const cur = store[ref.path];
    if (!cur) throw Object.assign(new Error('not found'), { code: 'not-found' });
    if (args.length === 1 && typeof args[0] === 'object') args = Object.entries(args[0]).flat();
    for (let i = 0; i < args.length; i += 2) {
      const f = args[i];
      const segs = f instanceof FieldPath ? f.segs : String(f).split('.');
      setPath(cur, segs, args[i + 1]);
    }
    save(); notify();
  });
}
export function deleteDoc(ref) { return wrap('deleteDoc', ref.path, () => { delete store[ref.path]; save(); notify(); }); }
export function onSnapshot(target, a, b, c) {
  let next = typeof a === 'function' ? a : b;
  let error = typeof a === 'function' ? b : c;
  const l = {
    fire() {
      if (target.type === 'doc') next(snapDoc(target.path));
      else next(runQuery(target));
    }
  };
  listeners.add(l);
  setTimeout(() => { if (listeners.has(l)) l.fire(); }, 10);
  return () => listeners.delete(l);
}
export function writeBatch() {
  const ops = [];
  return {
    set(ref, d, o) { ops.push(() => setDoc(ref, d, o)); return this; },
    update(ref, ...a) { ops.push(() => updateDoc(ref, ...a)); return this; },
    delete(ref) { ops.push(() => deleteDoc(ref)); return this; },
    commit() { return ops.reduce((p, f) => p.then(f), Promise.resolve()); }
  };
}
export function terminate() { dead = true; listeners.clear(); log.push('terminate'); return Promise.resolve(); }
export function clearIndexedDbPersistence() { log.push('clearIndexedDbPersistence'); return Promise.resolve(); }
