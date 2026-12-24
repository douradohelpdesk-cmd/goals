// Teste da frente 4 (grupos) com 4 contas de verdade no Firebase Emulator (Auth + Firestore).
// Antes: /home/claude/tools/emu.sh /home/claude/wt-grupos 40   (auth 9139, firestore 8120, site 5540)
// Uso:   node tests/grupos-emulador.test.js [pasta-das-capturas]
// Cada pessoa usa um contexto de navegador próprio. As contas são criadas pela API do emulador já com e-mail
// confirmado (as regras exigem e-mail confirmado para entrar por convite).
// Gravações negadas pelas regras aparecem como “NEGADO” no resultado: servem de lista para a frente 1.
const fs = require('fs');
const path = require('path');
let playwright;
try { playwright = require('/home/claude/tools/node_modules/playwright'); } catch (e) { playwright = require('playwright'); }

const AUTH = 'http://127.0.0.1:9139';
const SITE = 'http://127.0.0.1:5540/?emu=1&auth=9139&fs=8120';
const SHOTS = process.argv[2] || '';
const RUN = Date.now().toString(36);
let passes = 0;
let failures = 0;
const denied = [];
function check(cond, msg) {
  if (cond) { passes++; console.log('  ok   ' + msg); } else { failures++; console.log('  FALHOU ' + msg); }
}
async function section(title, fn) {
  console.log('\n# ' + title);
  try { await fn(); } catch (e) { failures++; console.log('  FALHOU (parou a seção): ' + String(e.message || e).split('\n')[0]); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(pathname, body, owner) {
  const r = await fetch(AUTH + '/identitytoolkit.googleapis.com/v1/' + pathname, {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json' }, owner ? { Authorization: 'Bearer owner' } : {}),
    body: JSON.stringify(body)
  });
  return r.json();
}
async function makeAccount(name) {
  const email = name.toLowerCase() + '.' + RUN + '@exemplo.com';
  const r = await api('accounts:signUp?key=fake-api-key', { email, password: 'senha123', returnSecureToken: true });
  await api('projects/demo-goals/accounts:update', { localId: r.localId, emailVerified: true, displayName: name }, true);
  return { name, email, uid: r.localId };
}

async function person(browser, acc) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(() => { try { const g = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return String(k).indexOf('goals-boas-vindas') === 0 ? '1' : g.call(this, k); }; } catch (e) {} });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => console.log('  [' + acc.name + '] erro na página: ' + e.message));
  page.on('console', (m) => {
    const t = m.text();
    if (/permission|PERMISSION_DENIED|Missing or insufficient/i.test(t)) { denied.push(acc.name + ': ' + t.slice(0, 200)); }
  });
  await page.route((u) => /(^|\.)(google|gstatic|googleapis)\.com$/.test(u.hostname), (r) => r.abort());
  await page.goto(SITE);
  await page.waitForSelector('#login-form', { state: 'visible', timeout: 20000 });
  await page.fill('#login-email', acc.email);
  await page.fill('#login-pass', 'senha123');
  await page.click('#login-btn');
  await page.waitForFunction(() => document.getElementById('login').hidden, null, { timeout: 20000 });
  await sleep(1500);
  return { ctx, page, acc };
}
const toast = (p) => p.page.$eval('#toast', (e) => e.textContent);
async function waitToast(p, re, ms) {
  try { await p.page.waitForFunction((src) => new RegExp(src).test(document.getElementById('toast').textContent), re.source, { timeout: ms || 8000 }); return true; } catch (e) { return false; }
}
async function openMeta(p, id) {
  await p.page.evaluate((id) => { location.hash = '#p-' + id; }, id);
  await p.page.waitForSelector('#view-project:not([hidden])', { timeout: 10000 });
  await p.page.evaluate(() => { document.getElementById('settings-project').open = true; });
  await sleep(300);
}
async function getInviteLink(p, oneUse) {
  await p.page.evaluate(() => { document.getElementById('invite-box').hidden = true; });
  await p.page.evaluate(() => window.dispatchEvent(new Event('hashchange')));
  await sleep(200);
  await p.page.evaluate(() => { document.getElementById('settings-project').open = true; });
  const box = await p.page.$('#g-oneuse');
  if (box) { if (oneUse) await box.check(); else await box.uncheck(); }
  await p.page.click('#invite-btn');
  await sleep(1500);
  return p.page.$eval('#invite-link', (e) => e.value);
}
async function acceptInvite(p, link) {
  const code = link.split('#convite-')[1];
  await p.page.evaluate((code) => { location.hash = '#convite-' + code; }, code);
  try {
    await p.page.waitForSelector('#invite-card:not([hidden])', { timeout: 8000 });
  } catch (e) { return 'sem cartão: ' + (await toast(p)); }
  await p.page.click('#invite-accept');
  await sleep(2500);
  return toast(p);
}

(async () => {
  const browser = await playwright.chromium.launch();
  try {
    const [A, B, C, D] = await Promise.all(['Ana', 'Beto', 'Caio', 'Dani'].map(makeAccount));
    const ana = await person(browser, A);
    const beto = await person(browser, B);
    const caio = await person(browser, C);
    const dani = await person(browser, D);

    console.log('\n# Ana cria a meta');
    await ana.page.evaluate(() => { location.hash = '#novo'; });
    await ana.page.waitForSelector('#np-name');
    await ana.page.fill('#np-name', 'Viagem ' + RUN);
    await ana.page.click('#np-goals [data-goal]:not([data-goal="custom"])');
    await ana.page.click('#np-ends [data-date]');
    const weekly = await ana.page.$('#np-freqs [data-freq="weekly"]');
    if (weekly) await weekly.click();
    await ana.page.click('#np-create');
    await ana.page.waitForFunction(() => /^#p-/.test(location.hash), null, { timeout: 10000 });
    const metaId = await ana.page.evaluate(() => location.hash.slice(3));
    await sleep(1500);
    check(!!metaId, 'meta criada: ' + metaId);

    await section('Convites', async () => {
      await openMeta(ana, metaId);
      const linkMany = await getInviteLink(ana, false);
      const linkOne = await getInviteLink(ana, true);
      check(linkMany !== linkOne, 'link comum e link de uso único são diferentes');
      await sleep(1000);
      const invItems = await ana.page.$$eval('.g-inv-list li', (l) => l.map((e) => e.textContent));
      check(invItems.length === 2, 'Ana vê 2 convites ativos (consulta where owner == uid): ' + JSON.stringify(invItems));

      let t = await acceptInvite(beto, linkMany);
      check(/Agora você participa/.test(t), 'Beto entra pelo link comum: ' + t);
      t = await acceptInvite(caio, linkOne);
      check(/Agora você participa/.test(t), 'Caio entra pelo link de uso único (gravação em lote): ' + t);
      t = await acceptInvite(dani, linkOne);
      check(/não existe mais/.test(t), 'Dani não consegue usar o mesmo link de uso único: ' + t);
      await sleep(2000);
      await openMeta(ana, metaId);
      await sleep(1500);
      const invAfter = await ana.page.$$eval('.g-inv-list li', (l) => l.map((e) => e.textContent));
      check(invAfter.length === 1 && /várias/.test(invAfter[0]), 'o convite de uso único some da lista de Ana: ' + JSON.stringify(invAfter));
      // cancelar o comum: Dani não entra mais
      await ana.page.click('.g-inv-list [data-g="cancel"]');
      await sleep(1500);
      t = await acceptInvite(dani, linkMany);
      check(/não existe mais/.test(t), 'convite cancelado não funciona: ' + t);
    });
    await section('Contribuição', async () => {
      await openMeta(beto, metaId);
      await beto.page.click('#grid .tile:nth-child(2)');
      await openMeta(caio, metaId);
      await caio.page.click('#grid .tile:nth-child(3)');
      await ana.page.click('#grid .tile:nth-child(1)');
      await sleep(2500);
      const segs = await ana.page.$$('.g-bar .g-seg');
      check(segs.length === 3, 'barra de Ana com 3 cores');
      const lines = await ana.page.$$eval('#p-people li', (l) => l.map((e) => e.textContent));
      check(lines.length === 3 && lines.every((x) => /Guardou/.test(x)), 'cada pessoa com quanto guardou: ' + JSON.stringify(lines));
      if (SHOTS) await ana.page.screenshot({ path: path.join(SHOTS, 'emu-ana.png'), fullPage: true });
    });
    await section('Papéis', async () => {
      await ana.page.click('[data-g="role"][data-uid="' + B.uid + '"][data-v="view"]');
      check(await waitToast(beto, /Agora você só acompanha/), 'Beto recebe o aviso do novo papel: ' + (await toast(beto)));
      check(await waitToast(caio, /Beto agora só acompanha/), 'Caio recebe o aviso do papel de Beto: ' + (await toast(caio)));
      await beto.page.click('#grid .tile:nth-child(4)', { force: true });
      check(/Você só acompanha/.test(await toast(beto)), 'Beto não consegue marcar');
    });
    await section('Cotas', async () => {
      await ana.page.click('[data-g="quotas"]');
      await sleep(2500);
      const caioMine = await caio.page.$eval('.g-mine', (e) => (e.hidden ? '' : e.textContent));
      check(/Sua cota/.test(caioMine), 'Caio vê a própria cota: ' + caioMine);
    });
    await section('Passar a meta', async () => {
      await ana.page.click('[data-g="transfer"]');
      await ana.page.selectOption('[data-g="to"]', C.uid);
      await ana.page.click('[data-g="transfer-yes"]');
      check(await waitToast(caio, /passou .* para você/), 'Caio é avisado que agora é responsável: ' + (await toast(caio)));
      check(await waitToast(beto, /Caio agora é responsável/), 'Beto é avisado da troca: ' + (await toast(beto)));
      await sleep(1500);
      check(!(await caio.page.$eval('.g-owner', (e) => e.hidden)), 'Caio passa a ver o painel de quem criou');
    });
    await section('Remover e sair (limpando papel e cota)', async () => {
      await caio.page.click('.p-remove[data-uid="' + B.uid + '"]');
      await caio.page.click('#remove-yes');
      check(await waitToast(caio, /removeu Beto|saiu de/), 'Caio remove Beto (com roles e quotas limpos): ' + (await toast(caio)));
      await openMeta(ana, metaId);
      await ana.page.click('#leave-btn');
      await ana.page.click('#leave-yes');
      check(await waitToast(ana, /Você saiu/), 'Ana sai da meta (limpando a própria cota): ' + (await toast(ana)));
    });
  } finally {
    await browser.close();
  }
  console.log('\n' + passes + ' ok, ' + failures + ' falha(s)');
  if (denied.length) { console.log('\nNEGADO pelas regras (mensagens do console):'); denied.forEach((d) => console.log('  ' + d)); }
  process.exit(failures ? 1 : 0);
})();
