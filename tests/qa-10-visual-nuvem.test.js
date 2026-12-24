// Agente 10: telas do modo conectado (emulador) em várias larguras, claro e escuro:
// entrada, criar conta, erros, boas-vindas, início, meta sozinha, convite, meta compartilhada (dono e membro),
// painel de Ajustes com conta, excluir conta, barra “Atualizar”, faixa de modo de teste.
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-10-visual-nuvem.test.js [pasta-capturas] [larguras]
const fs = require('fs');
const U = require('./qa-10-util');

const SHOTS = process.argv[2] || '';
const WIDTHS = (process.argv[3] || '320,360,390,768,1280').split(',').map(Number);
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-goals'; // o Auth Emulator guarda as contas em demo-goals
const RUN = Date.now().toString(36);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = {};
let fails = 0;
function check(c, msg) { console.log((c ? '  ok   ' : '  FALHOU ') + msg); if (!c) fails++; }

async function makeAccount(name) {
  const email = 'q10-' + name.toLowerCase() + '-' + RUN + '@exemplo.com';
  const r = await (await fetch(AUTH + '/accounts', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ email, password: 'senha123', emailVerified: true, displayName: name }) })).json();
  return { name, email, uid: r.localId };
}

// Percorre larguras e temas na mesma página, guardando os achados.
async function sweep(page, name, opts) {
  opts = opts || {};
  const orig = page.viewportSize();
  for (const dark of [false, true]) {
    await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' });
    for (const w of WIDTHS) {
      await page.setViewportSize({ width: w, height: 740 });
      await sleep(150);
      const probs = await U.layoutCheck(page);
      if (!dark && w === 360) probs.push(...(await U.textCheck(page)));
      if (w === 360 && !opts.noAxe) probs.push(...(await U.axe(page)).map((x) => 'axe: ' + x));
      probs.forEach((x) => { (report[x] = report[x] || []).push(name + (dark ? ' escuro ' : ' claro ') + w); });
      if (SHOTS && (w === 360 || (w === 1280 && !dark) || (w === 320 && !dark))) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: SHOTS + '/n-' + name + '-' + (dark ? 'esc' : 'cla') + '-' + w + '.png', fullPage: !opts.viewport });
      }
    }
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize(orig);
}

async function person(browser, skipWelcome) {
  const c = await U.ctx(browser, { width: 360, skipWelcome });
  const page = await c.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', (e) => console.log('  erro na página: ' + e.message));
  await page.goto(U.EMU_URL);
  await page.waitForSelector('#login-form', { state: 'visible', timeout: 20000 });
  return { c, page };
}
async function login(page, acc) {
  await page.fill('#login-email', acc.email);
  await page.fill('#login-pass', 'senha123');
  await page.click('#login-btn');
  await page.waitForFunction(() => document.getElementById('login').hidden, null, { timeout: 20000 });
  await sleep(1500);
}

(async () => {
  const browser = await U.launch();
  try {
    const B = await makeAccount('Beto');
    // ---------- Ana: entrada, criar conta, boas-vindas ----------
    const ana = await person(browser, false);
    const pa = ana.page;
    await sweep(pa, 'entrada');
    await pa.click('#login-btn');
    await sleep(300);
    const msgVazio = await pa.$eval('#login-msg', (e) => e.textContent);
    check(/e-mail/i.test(msgVazio), 'erro sem e-mail é útil: ' + msgVazio);
    await pa.fill('#login-email', B.email);
    await pa.fill('#login-pass', 'errada1');
    await pa.click('#login-btn');
    await sleep(1500);
    const msgErr = await pa.$eval('#login-msg', (e) => e.textContent);
    console.log('  mensagem de senha errada: ' + msgErr);
    await sweep(pa, 'entrada-erro');
    await pa.click('#login-reset');
    await sleep(1200);
    console.log('  esqueci a senha: ' + (await pa.$eval('#login-msg', (e) => e.textContent)) + ' | aviso: ' + (await pa.$eval('#toast', (e) => e.textContent)));
    await pa.click('[data-m="up"]');
    await sweep(pa, 'criar-conta');
    await pa.fill('#signup-name', 'Ana');
    await pa.fill('#login-email', 'q10-ana-' + RUN + '@exemplo.com');
    await pa.fill('#login-pass', '123');
    await pa.click('#login-btn');
    await sleep(500);
    console.log('  senha curta: ' + (await pa.$eval('#login-msg', (e) => e.textContent)));
    await pa.fill('#login-pass', 'senha123');
    await pa.click('#login-btn');
    await pa.waitForFunction(() => document.getElementById('login').hidden, null, { timeout: 20000 });
    await sleep(2000);
    const wl = await pa.$('.wl:not([hidden])');
    check(!!wl, 'boas-vindas aparece depois de criar a conta');
    if (wl) {
      for (let i = 1; i <= 3; i++) {
        await sweep(pa, 'boas-vindas-' + i, { viewport: true });
        const nx = await pa.$('.wl .wl-actions .btn-solid');
        if (nx) await nx.click();
        await sleep(400);
      }
    }
    await sleep(500);
    await sweep(pa, 'inicio-vazio-nuvem');
    await pa.click('#settings-btn');
    await sleep(500);
    await sweep(pa, 'ajustes-conta', { viewport: true });
    await pa.click('#name-edit');
    await sweep(pa, 'ajustes-nome', { viewport: true, noAxe: true });
    await pa.click('#name-cancel');
    await pa.click('#del-open');
    await sleep(300);
    await pa.evaluate(() => document.getElementById('del-box').scrollIntoView());
    await sweep(pa, 'excluir-conta', { viewport: true });
    // foco preso no painel
    for (let i = 0; i < 50; i++) await pa.keyboard.press('Tab');
    const inside = await pa.evaluate(() => document.getElementById('sheet').contains(document.activeElement));
    check(inside, 'Tab fica preso dentro do painel de Ajustes');
    await pa.keyboard.press('Escape');
    await sleep(400);
    const closed = await pa.evaluate(() => document.getElementById('sheet').hidden);
    check(closed, 'Esc fecha o painel de Ajustes');
    const back = await pa.evaluate(() => document.activeElement && document.activeElement.id);
    check(back === 'settings-btn', 'foco volta para o botão de Ajustes: ' + back);

    // ---------- Ana cria a meta pelo teclado ----------
    await pa.evaluate(() => { location.hash = '#novo'; });
    await pa.waitForSelector('#np-name');
    await pa.fill('#np-name', 'Viagem com o Beto');
    await pa.click('#np-goals [data-goal="5000"]');
    await pa.click('#np-ends [data-end="6m"]');
    await pa.click('#np-freqs [data-freq="weekly"]');
    await pa.focus('#np-create');
    await pa.keyboard.press('Enter');
    await pa.waitForFunction(() => /^#p-/.test(location.hash), null, { timeout: 10000 });
    const metaId = await pa.evaluate(() => location.hash.slice(3));
    await sleep(1500);
    await pa.evaluate(() => { document.getElementById('settings-project').open = true; });
    await sweep(pa, 'meta-sozinha');
    await pa.click('#invite-btn');
    await sleep(1500);
    const link = await pa.$eval('#invite-link', (e) => e.value);
    await pa.evaluate(() => document.getElementById('invite-box').scrollIntoView());
    await sweep(pa, 'convite-criado');

    // ---------- Beto recebe o convite ----------
    const beto = await person(browser, true);
    const pb = beto.page;
    await pb.evaluate((code) => { location.hash = '#convite-' + code; }, link.split('#convite-')[1]);
    await sleep(800);
    await sweep(pb, 'entrada-com-convite');
    await login(pb, B);
    await pb.waitForSelector('#invite-card:not([hidden])', { timeout: 10000 });
    await sweep(pb, 'convite-recebido');
    await pb.click('#invite-accept');
    await sleep(2500);
    console.log('  aviso ao entrar: ' + (await pb.$eval('#toast', (e) => e.textContent)));
    await pb.evaluate((id) => { location.hash = '#p-' + id; }, metaId);
    await sleep(1500);
    await pb.click('#grid .tile:nth-child(3)');
    await sleep(1500);
    await pb.evaluate(() => { document.getElementById('settings-project').open = true; });
    await sweep(pb, 'meta-membro');

    // ---------- Ana vê a meta compartilhada ----------
    await pa.click('#grid .tile:nth-child(1)');
    await sleep(2000);
    await pa.evaluate(() => { document.getElementById('settings-project').open = true; });
    await sweep(pa, 'meta-compartilhada');
    // ícones e textos dos quadradinhos
    const tl = await pa.$eval('#grid .tile:nth-child(3)', (e) => e.getAttribute('aria-label'));
    console.log('  nome do quadradinho marcado pelo Beto: ' + tl);
    await pa.evaluate(() => { location.hash = ''; });
    await sleep(800);
    await sweep(pa, 'inicio-compartilhada');
    // barra de atualização (mesmo HTML do app) e aviso
    await pa.evaluate(() => {
      const bar = document.createElement('div');
      bar.id = 'update-bar'; bar.className = 'update-bar'; bar.setAttribute('role', 'status');
      bar.innerHTML = '<span>Tem uma versão nova do Goals.</span><button type="button" class="btn-solid btn-small" id="update-now">Atualizar</button>';
      document.body.appendChild(bar);
    });
    await sweep(pa, 'barra-atualizar', { viewport: true });
    await pa.close();
    await pb.close();
  } finally { await browser.close(); }
  const keys = Object.keys(report);
  keys.forEach((k) => { const v = report[k]; console.log('- ' + k + '\n    em: ' + (v.length > 6 ? v.slice(0, 6).join('; ') + ' …(+' + (v.length - 6) + ')' : v.join('; '))); });
  console.log(keys.length + ' achados, ' + fails + ' falha(s)');
})();
