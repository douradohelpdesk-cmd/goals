// Marcação feita sem internet + ajuste da meta pela dona: a marcação não pode cair num valor errado.
const { chromium } = require('playwright');
const fs = require('fs');
const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');
const { doc, setDoc, getDoc, updateDoc } = require('firebase/firestore');
// Supõe os emuladores em 8080/9099 e o site em 5690 (tools/site.sh <pasta> 5690).
const PROJ = 'demo-sup', SITE = 'http://127.0.0.1:5690';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake';
async function signUp(email) { return (await (await fetch(AUTH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'senha-123', returnSecureToken: true }) })).json()).localId; }
async function ler(env) { let out; await env.withSecurityRulesDisabled(async c => { out = (await getDoc(doc(c.firestore(), 'metas/m1'))).data(); }); return out; }
(async () => {
  const env = await initializeTestEnvironment({ projectId: PROJ, firestore: { host: '127.0.0.1', port: 8080, rules: fs.readFileSync('/home/claude/goals/firestore.rules', 'utf8') } });
  await env.clearFirestore();
  const tag = Date.now();
  const ana = await signUp('sup-ana-' + tag + '@exemplo.com'), bia = await signUp('sup-bia-' + tag + '@exemplo.com');
  const base = { v: 3, name: 'Viagem', goal: 1000, start: '2026-12-01', end: '2027-12-01', freq: 'weekly',
    values: [10, 20, 30, 40, 50, 60, 70, 80, 90, 550], marks: {}, createdAt: 1, owner: ana, members: [ana, bia] };
  await env.withSecurityRulesDisabled(async c => {
    await setDoc(doc(c.firestore(), 'metas/m1'), base);
    await setDoc(doc(c.firestore(), 'usuarios/' + ana), { name: 'Ana' });
    await setDoc(doc(c.firestore(), 'usuarios/' + bia), { name: 'Bia' });
  });
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(() => { const g = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return String(k).indexOf('goals-boas-vindas') === 0 ? '1' : g.call(this, k); }; });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(SITE + '/?emu=1&auth=9099&fs=8080&proj=' + PROJ);
  await p.waitForSelector('#login:not([hidden])');
  await p.fill('#login-email', 'sup-bia-' + tag + '@exemplo.com'); await p.fill('#login-pass', 'senha-123'); await p.click('#login-btn');
  await p.waitForFunction(() => document.querySelectorAll('.pcard').length === 1, null, { timeout: 20000 });
  await p.click('.pcard'); await sleep(500);
  // 1) marcação normal com internet: aceita e grava o valor
  await p.click('.tile[data-n="3"]'); await sleep(1500);
  let d = await ler(env);
  console.log('1) Bia marca R$ 30 com internet -> gravado:', JSON.stringify({ by: d.marks['3'] && d.marks['3'].by === bia, v: d.marks['3'] && d.marks['3'].v }));
  // 2) Bia sem internet marca o R$ 90 (posição 9)
  await ctx.setOffline(true); await sleep(300);
  await p.click('.tile[data-n="9"]'); await sleep(400);
  // Ana ajusta a meta: a posição 9 passa a valer 130
  await env.withSecurityRulesDisabled(async c => updateDoc(doc(c.firestore(), 'metas/m1'), { goal: 1440, values: [10, 20, 30, 40, 50, 60, 70, 80, 130, 950] }));
  await p.evaluate(() => { window.__t = []; const t = document.getElementById('toast'); new MutationObserver(() => { if (t.textContent) window.__t.push(t.textContent); }).observe(t, { childList: true, characterData: true, subtree: true }); });
  await ctx.setOffline(false);
  await sleep(6000);
  d = await ler(env);
  const toasts = await p.evaluate(() => window.__t);
  console.log('2) depois do ajuste, a marcação antiga da Bia -> posição 9 marcada no banco:', !!d.marks['9'], '(esperado: false)');
  console.log('   aviso:', JSON.stringify(toasts.filter(x => /ajustada/.test(x))));
  console.log('   tela da Bia -> quadradinho 9 marcado:', await p.evaluate(() => !!document.querySelector('.tile[data-n="9"].done, .tile[data-n="9"][aria-pressed="true"]')), '| logo:', await p.evaluate(() => document.getElementById('app').getAttribute('data-sync')));
  // 3) Bia marca de novo (agora R$ 130) com internet: aceita
  await p.click('.tile[data-n="9"]'); await sleep(1500);
  d = await ler(env);
  console.log('3) Bia marca de novo com internet -> gravado com v =', d.marks['9'] && d.marks['9'].v);
  // 4) desmarcar continua funcionando
  await p.click('.tile[data-n="9"]'); await sleep(1500);
  d = await ler(env);
  console.log('4) desmarcar -> posição 9 marcada:', !!d.marks['9'], '| erros de script:', errs.length ? errs : 'nenhum');
  await b.close(); await env.cleanup();
})().catch(e => { console.error('FALHOU', e); process.exit(1); });
