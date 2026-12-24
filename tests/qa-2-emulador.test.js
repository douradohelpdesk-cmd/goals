// QA 2: criação de metas e indicadores no modo conectado (Auth e Firestore Emulator, projeto demo-q2).
// Antes: regras carregadas (/home/claude/tools/regras.sh /home/claude/qa-2/firestore.rules demo-q2) e site no ar na porta 5612.
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-2-emulador.test.js
const U = require('./qa-2-util');

const AUTH = 'http://127.0.0.1:9099';
const FS = 'http://127.0.0.1:8080/v1/projects/' + U.PROJ + '/databases/(default)/documents';
const RUN = Date.now().toString(36);
const TODAY = '2026-12-23';
let ok = 0, bad = 0;
function check(cond, msg) { if (cond) ok++; else { bad++; console.log('  FALHOU ' + msg); } }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const nb = t => String(t).replace(/\u00a0|\u202f/g, ' ');

async function makeAccount(name) {
  const email = 'q2-' + name + '-' + RUN + '@exemplo.com';
  const r = await fetch(AUTH + '/identitytoolkit.googleapis.com/v1/projects/demo-goals/accounts', { // as contas do Auth Emulator ficam em demo-goals
    method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'senha123', emailVerified: true, displayName: name })
  }).then(x => x.json());
  return { email, uid: r.localId };
}
function val(v) {
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(val);
  if ('mapValue' in v) { const o = {}; Object.entries(v.mapValue.fields || {}).forEach(([k, x]) => { o[k] = val(x); }); return o; }
  if ('timestampValue' in v) return v.timestampValue;
  return v;
}
async function metasOf(uid) {
  const r = await fetch(FS + '/metas?pageSize=300', { headers: { Authorization: 'Bearer owner' } }).then(x => x.json());
  return (r.documents || []).map(d => Object.assign({ id: d.name.split('/').pop() }, val({ mapValue: { fields: d.fields } }))).filter(m => m.owner === uid);
}
async function patch(id, fields) {
  const mask = Object.keys(fields).map(k => 'updateMask.fieldPaths=' + k).join('&');
  const body = { fields: {} };
  Object.entries(fields).forEach(([k, v]) => { body.fields[k] = { integerValue: String(v) }; });
  await fetch(FS + '/metas/' + id + '?' + mask, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

async function login(b, acc) {
  const page = await U.newPage(b, {});
  await page.clock.setFixedTime(new Date('2026-12-23T10:00:00-03:00')); // só o relógio; os temporizadores do Firebase seguem normais
  await page.goto(U.EMU_URL);
  await page.waitForSelector('#login-email', { state: 'visible', timeout: 20000 });
  await page.fill('#login-email', acc.email);
  await page.fill('#login-pass', 'senha123');
  await page.click('#login-btn');
  await page.waitForFunction(() => document.getElementById('login').hidden, null, { timeout: 20000 });
  await page.waitForFunction(() => document.getElementById('app').getAttribute('data-sync') === 'ok', null, { timeout: 20000 });
  return page;
}
async function create(page, o) {
  await page.evaluate(() => { location.hash = '#novo'; });
  await page.waitForSelector('#np-create', { state: 'visible' });
  if (o.tpl) await page.click(`#np-tpls [data-tpl="${o.tpl}"]`);
  if (o.name) await page.fill('#np-name', o.name);
  if (o.goal) await page.click(`#np-goals [data-goal="${o.goal}"]`);
  if (o.custom) { await page.click('#np-goals [data-goal="custom"]'); await page.fill('#np-custom', o.custom); }
  if (o.end) await page.click(`#np-ends [data-end="${o.end}"]`);
  if (o.date) await page.fill('#np-end', o.date);
  if (o.freq) await page.click(`#np-freqs [data-freq="${o.freq}"]`);
  if (o.day) await page.selectOption('#np-day', String(o.day));
  const prev = nb(await page.textContent('#np-preview'));
  if (o.dbl) await page.evaluate(() => { const x = document.getElementById('np-create'); x.click(); x.click(); });
  else await page.click('#np-create');
  await page.waitForSelector('#view-project:not([hidden])');
  return prev;
}

(async () => {
  const b = await U.playwright.chromium.launch();
  try {
    const acc = await makeAccount('ana');
    const page = await login(b, acc);
    console.log('# criação no modo conectado');
    const plans = [
      { name: 'Diária', goal: 10000, end: '3m', freq: 'daily', expEnd: U.addMonthsIso(TODAY, 3) },
      { name: 'Úteis', custom: '7.777', end: '6m', freq: 'weekdays', expEnd: U.addMonthsIso(TODAY, 6), g: 7777 },
      { name: 'Semanal', goal: 20000, end: 'eoy', freq: 'weekly', expEnd: '2027-12-31' },
      { name: 'Mensal', goal: 30000, end: '1y', freq: 'monthly', day: 28, expEnd: U.addMonthsIso(TODAY, 12) },
      { name: 'Sequência', custom: '1000000', date: '2031-12-23', freq: 'seq', expEnd: '2031-12-23', g: 1000000 },
      { name: 'Dupla 🎯', goal: 5000, end: '3m', freq: 'daily', dbl: true, expEnd: U.addMonthsIso(TODAY, 3) },
      { tpl: 'casa', expEnd: U.addMonthsIso(TODAY, 36), g: 50000, freq: 'monthly', nameT: 'Entrada da casa' }
    ];
    for (const o of plans) await create(page, o);
    await sleep(2500);
    const metas = await metasOf(acc.uid);
    check(metas.length === plans.length, metas.length + ' metas no banco, esperado ' + plans.length + ' (toque duplo não duplica)');
    for (const o of plans) {
      const nm = o.name || o.nameT;
      const m = metas.find(x => x.name === nm);
      if (!check(!!m, nm + ' gravada') && !m) continue;
      const g = o.g || o.goal;
      U.checkValues(m.values, g, nm).forEach(e => check(false, e));
      check(m.goal === g && m.start === TODAY && m.end === o.expEnd && m.freq === o.freq, `${nm}: campos (${m.goal} ${m.start} ${m.end} ${m.freq})`);
      if (o.freq !== 'seq') check(m.values.length === U.expectedCount(o.freq, TODAY, o.expEnd, o.day || 23), `${nm}: ${m.values.length} quadradinhos`);
      check(o.freq === 'monthly' ? m.payDay === (o.day || 23) : !m.payDay, nm + ': payDay ' + m.payDay);
      check(m.members.length === 1 && m.members[0] === acc.uid && typeof m.createdAt === 'number', nm + ': dona e membros');
    }
    console.log('# indicadores e resumo no modo conectado');
    const d = metas.find(x => x.name === 'Diária');
    await page.evaluate(id => { location.hash = '#p-' + id; }, d.id);
    await page.waitForSelector('#view-project:not([hidden])');
    for (const n of [1, 2, 90]) await page.click(`.tile[data-n="${n}"]`);
    await sleep(1500);
    const marked = d.values[0] + d.values[1] + d.values[89];
    check(nb(await page.textContent('#count')) === '3 de 90 depósitos', 'contagem 3 de 90');
    check(nb(await page.textContent('#left')) === 'faltam ' + U.brl(10000 - marked), 'faltam');
    check(nb(await page.textContent('#s1-value')) === U.brl(marked), 'Em dezembro = marcados');
    // previsto no 1º dia = 10000/90 = 111,11
    const diff = marked - 10000 / 90;
    check(nb(await page.textContent('#s2-value')) === (diff >= 0 ? '+' + U.brl(diff) : U.brl(-diff)), 'Ritmo');
    check(nb(await page.textContent('#s3-value')) === 'R$ ' + ((10000 - marked) / 90 >= 100 ? Math.round((10000 - marked) / 90).toLocaleString('pt-BR') : ((10000 - marked) / 90).toFixed(2).replace('.', ',')), 'Por dia');
    const after = (await metasOf(acc.uid)).find(x => x.id === d.id);
    check(Object.keys(after.marks).sort().join() === '1,2,90', 'marcas gravadas: ' + Object.keys(after.marks));
    // Arquivar a semanal pelo banco: sai do resumo.
    const s = metas.find(x => x.name === 'Semanal');
    await patch(s.id, { archivedAt: Date.now() });
    await sleep(1500);
    await page.evaluate(() => { location.hash = ''; });
    await page.waitForSelector('.pcard');
    await sleep(500);
    const homeGoals = metas.filter(x => x.id !== s.id).reduce((a, x) => a + x.goal, 0);
    check(nb(await page.textContent('#h-total')) === U.brl(marked), 'resumo: guardado ' + nb(await page.textContent('#h-total')));
    check(nb(await page.textContent('#h-sub')) === 'em ' + (plans.length - 1) + ' metas, de ' + U.brl(homeGoals) + ' no total', 'resumo sem a arquivada: ' + nb(await page.textContent('#h-sub')));
    check(nb(await page.textContent('#h-left')) === 'faltam ' + U.brl(homeGoals - marked), 'resumo faltam');
    check((await page.$$('.pcard')).length === plans.length - 1, 'cartões sem a arquivada');
    // Recarregar: tudo igual
    await page.reload();
    await page.waitForSelector('.pcard', { timeout: 20000 });
    await sleep(1500);
    check(nb(await page.textContent('#h-left')) === 'faltam ' + U.brl(homeGoals - marked), 'depois de recarregar, resumo igual');
    check(!page.errors.length, 'sem erros: ' + page.errors.join(' | '));
    await page.context().close();
  } catch (e) { bad++; console.log('  FALHOU (parou): ' + String(e.message || e).split('\n')[0]); }
  await b.close();
  console.log(bad ? 'FALHAS: ' + bad + ' (ok: ' + ok + ')' : 'tudo certo: ' + ok + ' verificações');
  process.exit(bad ? 1 : 0);
})();
