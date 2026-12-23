// Testes da frente 2 no modo "só neste aparelho" (sem Firebase).
// Uso: node tests/frente2-local.test.js   (com o servidor de testes no ar: tools/emu.sh <pasta> 20)
const { chromium } = require('playwright');
const { BASE, setupPage, addFonts, check } = require('./frente2-util');
const SHOTS = process.env.SHOTS || '/tmp/frente2-shots';
require('fs').mkdirSync(SHOTS, { recursive: true });

(async () => {
  const r = [];
  const browser = await chromium.launch();
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme, locale: 'pt-BR', serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await setupPage(page, { local: true });
    await page.goto(BASE + '/');
    await addFonts(page);
    // Boas-vindas na primeira vez
    await page.waitForSelector('#wl:not([hidden])', { timeout: 3000 });
    check(true, scheme + ': boas-vindas aparecem na primeira abertura (modo local)', r);
    check(await page.evaluate(() => document.getElementById('page').inert === true), scheme + ': resto da tela fica inerte com as boas-vindas', r);
    check(await page.evaluate(() => document.activeElement && document.activeElement.id === 'wl-title'), scheme + ': foco vai para o título das boas-vindas', r);
    await page.screenshot({ path: SHOTS + '/local-wl1-' + scheme + '.png' });
    await page.click('#wl-next');
    await page.screenshot({ path: SHOTS + '/local-wl2-' + scheme + '.png' });
    await page.click('#wl-next');
    check((await page.textContent('#wl-next')) === 'Começar', scheme + ': último passo mostra “Começar”', r);
    check(await page.isHidden('#wl-skip'), scheme + ': “Pular” some no último passo', r);
    await page.screenshot({ path: SHOTS + '/local-wl3-' + scheme + '.png' });
    await page.click('#wl-next');
    check(await page.isHidden('#wl'), scheme + ': “Começar” fecha as boas-vindas', r);
    check(await page.evaluate(() => localStorage.getItem('goals-boas-vindas') === '1'), scheme + ': registro guardado no aparelho', r);
    check(await page.evaluate(() => document.getElementById('page').inert === false), scheme + ': tela volta a responder', r);
    // Tela vazia com modelos
    check(await page.isVisible('#first-goal'), scheme + ': tela inicial vazia mostra a sugestão de primeira meta', r);
    check(await page.isHidden('#empty-home'), scheme + ': texto antigo de tela vazia fica escondido', r);
    check(await page.evaluate(() => document.activeElement && document.activeElement.id === 'first-goal-title'), scheme + ': foco vai para “Sua primeira meta”', r);
    await page.screenshot({ path: SHOTS + '/local-home-vazia-' + scheme + '.png', fullPage: true });
    // Recarregar: não aparece de novo
    await page.reload();
    await page.waitForTimeout(300);
    check(await page.isHidden('#wl'), scheme + ': boas-vindas não aparecem de novo', r);
    // Atalho de modelo leva à Nova meta preenchida
    await addFonts(page);
    await page.click('#first-goal [data-tpl="viagem"]');
    await page.waitForSelector('#view-new:not([hidden])');
    check((await page.inputValue('#np-name')) === 'Viagem', scheme + ': atalho “Viagem” preenche o nome', r);
    check(await page.getAttribute('#np-goals [data-goal="5000"]', 'aria-pressed') === 'true', scheme + ': valor R$ 5 mil selecionado', r);
    check(await page.getAttribute('#np-ends [data-end="6m"]', 'aria-pressed') === 'true', scheme + ': prazo 6 meses selecionado', r);
    check(await page.getAttribute('#np-freqs [data-freq="weekly"]', 'aria-pressed') === 'true', scheme + ': frequência semanal selecionada', r);
    check(await page.getAttribute('#np-tpls [data-tpl="viagem"]', 'aria-pressed') === 'true', scheme + ': modelo marcado na lista de modelos', r);
    await page.screenshot({ path: SHOTS + '/local-novo-viagem-' + scheme + '.png', fullPage: true });
    // Outro modelo com valor fora dos atalhos (Entrada da casa: R$ 50 mil, 3 anos, todo mês)
    await page.click('#np-tpls [data-tpl="casa"]');
    check((await page.inputValue('#np-name')) === 'Entrada da casa', scheme + ': modelo “casa” troca o nome', r);
    check(await page.isVisible('#np-custom'), scheme + ': valor fora dos atalhos usa “Outro valor”', r);
    check((await page.inputValue('#np-custom')) === '50.000', scheme + ': valor 50.000 preenchido', r);
    check(await page.isVisible('#np-day'), scheme + ': frequência mensal mostra o dia do depósito', r);
    const prev = await page.textContent('#np-preview');
    check(/36 quadradinhos/.test(prev), scheme + ': prévia mostra 36 quadradinhos (' + prev.slice(0, 60) + '…)', r);
    // Tudo editável: muda o nome e o valor e cria
    await page.fill('#np-name', 'Minha casa');
    await page.fill('#np-custom', '40.000');
    await page.click('#np-create');
    await page.waitForSelector('#view-project:not([hidden])');
    check((await page.textContent('#title')) === 'Minha casa', scheme + ': meta criada com o nome editado', r);
    check(/40\.000/.test(await page.textContent('#total-of')), scheme + ': meta criada com o valor editado', r);
    // Nomes acessíveis dos quadradinhos
    const l1 = await page.getAttribute('#grid .tile:nth-child(1)', 'aria-label');
    check(/^R\$\s?[\d.]+, não marcado$/.test(l1), scheme + ': quadradinho não marcado: “' + l1 + '”', r);
    await page.click('#grid .tile:nth-child(1)');
    const l2 = await page.getAttribute('#grid .tile:nth-child(1)', 'aria-label');
    check(/^R\$\s?[\d.]+, marcado em /.test(l2), scheme + ': quadradinho marcado: “' + l2 + '”', r);
    await page.click('#draw');
    const picked = await page.$eval('#grid .tile.pick', (t) => t.getAttribute('aria-label'));
    check(/sorteado para hoje$/.test(picked), scheme + ': quadradinho sorteado avisa: “' + picked + '”', r);
    check(!!(await page.getAttribute('#track', 'aria-valuetext')), scheme + ': barra de progresso com texto: ' + (await page.getAttribute('#track', 'aria-valuetext')), r);
    await page.screenshot({ path: SHOTS + '/local-meta-' + scheme + '.png' });
    // Ajustes: link de privacidade, sem “Excluir conta” no modo local
    await page.click('#settings-btn');
    await page.waitForTimeout(400);
    check(await page.isVisible('.sheet-legal a'), scheme + ': link de privacidade nos Ajustes', r);
    check(await page.isHidden('#del-open'), scheme + ': “Excluir conta” não aparece sem Firebase', r);
    await page.screenshot({ path: SHOTS + '/local-ajustes-' + scheme + '.png', fullPage: false });
    await page.keyboard.press('Escape');
    // Excluir meta: foco vai para Cancelar
    await page.click('#settings-project summary');
    await page.focus('#p-delete');
    await page.keyboard.press('Enter');
    check(await page.evaluate(() => document.activeElement.id === 'p-delete-no'), scheme + ': ao pedir para excluir a meta, o foco vai para “Cancelar”', r);
    await page.keyboard.press('Enter');
    check(await page.evaluate(() => document.activeElement.id === 'p-delete'), scheme + ': ao cancelar, o foco volta para “Excluir meta”', r);
    // Home com meta: cartão com porcentagem no nome acessível
    await page.click('#back');
    const card = await page.getAttribute('.pcard', 'aria-label');
    check(/% da meta$/.test(card), scheme + ': cartão da meta inclui a porcentagem: “' + card + '”', r);
    check(await page.isHidden('#first-goal'), scheme + ': sugestão some quando já há meta', r);
    check(errors.length === 0, scheme + ': sem erros de JavaScript ' + errors.join(' | '), r);
    await ctx.close();
  }
  await browser.close();
  console.log(r.join('\n'));
})();
