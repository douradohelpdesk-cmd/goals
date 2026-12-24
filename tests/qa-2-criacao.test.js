// QA 2: tela “Nova meta”, prévia, criação e indicadores, no app sem Firebase (“só neste aparelho”).
// Fuso America/Sao_Paulo e relógio falso do Playwright. Site no ar: /home/claude/tools/site.sh /home/claude/qa-2 5612
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-2-criacao.test.js
const U = require('./qa-2-util');

let ok = 0, bad = 0;
function check(cond, msg) { if (cond) ok++; else { bad++; console.log('  FALHOU ' + msg); } }
const T0 = new Date('2026-12-23T10:00:00-03:00'); // quarta-feira
const TODAY = '2026-12-23';

async function openNew(page) {
  await page.goto(U.SITE + '/#novo');
  await page.waitForSelector('#np-create', { state: 'visible' });
}
function fmtC(v) { return v >= 100 || Math.abs(v - Math.round(v)) < 0.005 ? U.brl(v) : 'R$ ' + v.toFixed(2).replace('.', ','); }
const nb = (t) => String(t).replace(/\u00a0|\u202f/g, ' ');
const tc = (page, sel) => page.textContent(sel).then(nb);
const preview = (page) => tc(page, '#np-preview').then(t => t.trim());
function squaresIn(text) { const m = /fica(?:m)? (\d+) quadradinhos?/.exec(text); return m ? +m[1] : null; }
async function stored(page) {
  const st = await page.evaluate(() => JSON.parse(localStorage.getItem('desafio-projetos') || '{"projects":{}}'));
  return Object.values(st.projects);
}

async function presets(b) {
  console.log('# atalhos de valor, prazo e frequência (prévia x cálculo próprio)');
  const page = await U.newPage(b, { local: true, time: T0 });
  await openNew(page);
  const ends = await page.$$eval('#np-ends button', bs => bs.map(x => [x.dataset.end, x.dataset.date, x.textContent]));
  const expEnds = { '3m': U.addMonthsIso(TODAY, 3), '6m': U.addMonthsIso(TODAY, 6), '1y': U.addMonthsIso(TODAY, 12), eoy: '2027-12-31' };
  ends.forEach(([id, d]) => check(d === expEnds[id], 'prazo ' + id + ' = ' + d + ', esperado ' + expEnds[id]));
  check(ends[3][2] === 'Fim de 2027', 'em dezembro o atalho é “Fim de 2027”');
  check(await page.inputValue('#np-end') === expEnds['1y'], 'prazo padrão de 1 ano');
  for (const g of [5000, 10000, 15000, 20000, 25000, 30000]) {
    await page.click(`#np-goals [data-goal="${g}"]`);
    for (const [eid, end] of ends) {
      await page.click(`#np-ends [data-end="${eid}"]`);
      for (const f of ['daily', 'weekdays', 'weekly', 'monthly', 'seq']) {
        await page.click(`#np-freqs [data-freq="${f}"]`);
        const t = await preview(page);
        const n = squaresIn(t) || +(/São (\d+) quadradinhos/.exec(t) || [])[1];
        const days = Math.round((U.fromIso(end) - U.fromIso(TODAY)) / 86400000) + 1;
        if (f !== 'seq') {
          const exp = U.expectedCount(f, TODAY, end, 23);
          check(n === exp, `${g} ${eid} ${f}: ${n} quadradinhos, esperado ${exp}`);
        }
        if (f === 'monthly') {
          check(t.includes('no dia 23') && t.includes('O primeiro depósito é em 23/12/2026'), `${g} ${eid} mensal: dia e primeiro depósito`);
          check(t.includes('guarde em média ' + fmtC(g / n) + ' por mês'), `${g} ${eid} mensal: média por mês`);
        } else {
          check(t.includes(f === 'seq' ? 'Em ' + days + ' dias' : 'São ' + days + ' dias até ' + U.br(end)), `${g} ${eid} ${f}: dias`);
          const pdTxt = fmtC(g / days);
          check(t.includes('guarde uns ' + pdTxt + ' por dia'), `${g} ${eid} ${f}: por dia (${pdTxt}) em “${t}”`);
        }
      }
    }
  }
  // Criar algumas e conferir o que foi salvo com a prévia.
  const combos = [[10000, '3m', 'daily'], [5000, '6m', 'weekdays'], [20000, '1y', 'weekly'], [30000, 'eoy', 'monthly'], [15000, '1y', 'seq'], [25000, '6m', 'monthly']];
  for (const [g, eid, f] of combos) {
    await openNew(page);
    await page.fill('#np-name', `M ${g} ${eid} ${f}`);
    await page.click(`#np-goals [data-goal="${g}"]`);
    await page.click(`#np-ends [data-end="${eid}"]`);
    await page.click(`#np-freqs [data-freq="${f}"]`);
    if (f === 'monthly') await page.selectOption('#np-day', '5');
    const t = await preview(page);
    await page.click('#np-create');
    await page.waitForSelector('#view-project:not([hidden])');
    const p = (await stored(page)).find(x => x.name === `M ${g} ${eid} ${f}`);
    U.checkValues(p.values, g, p.name).forEach(m => check(false, m));
    check(p.goal === g && p.start === TODAY && p.end === expEnds[eid] && p.freq === f, p.name + ': campos salvos');
    check(t.includes(U.brl(p.values[0])) && t.includes(U.brl(p.values[p.values.length - 1])), p.name + ': menor e maior iguais à prévia');
    if (f !== 'seq') check(p.values.length === U.expectedCount(f, TODAY, p.end, 5), p.name + ': quantidade');
    if (f === 'monthly') check(p.payDay === 5 && t.includes('O primeiro depósito é em 05/01/2027'), p.name + ': dia 5 e primeiro depósito em janeiro');
    check((await tc(page, '#count')) === '0 de ' + p.values.length + ' depósitos', p.name + ': contagem');
    check((await tc(page, '#left')) === 'faltam ' + U.brl(g), p.name + ': faltam');
  }
  check(!page.errors.length, 'sem erros na página: ' + page.errors.join(' | '));
  await page.context().close();
}

async function monthlyDays(b) {
  console.log('# todo mês, dia 1 a 28');
  const page = await U.newPage(b, { local: true, time: T0 });
  await openNew(page);
  await page.click('#np-goals [data-goal="10000"]');
  await page.fill('#np-end', '2027-03-15');
  await page.click('#np-freqs [data-freq="monthly"]');
  check(await page.inputValue('#np-day') === '23', 'dia padrão = dia de hoje');
  check((await page.$$('#np-day option')).length === 28, '28 opções de dia');
  for (let d = 1; d <= 28; d++) {
    await page.selectOption('#np-day', String(d));
    const t = await preview(page);
    const exp = U.expectedCount('monthly', TODAY, '2027-03-15', d);
    check(squaresIn(t) === exp, `dia ${d}: ${squaresIn(t)} quadradinhos, esperado ${exp}`);
    const first = d >= 23 ? '2026-12-' + String(d).padStart(2, '0') : '2027-01-' + String(d).padStart(2, '0');
    check(t.includes('O primeiro depósito é em ' + U.br(first)), `dia ${d}: primeiro depósito ${U.br(first)}`);
  }
  await page.context().close();
}

async function customAndDates(b) {
  console.log('# “Outro valor”, datas, nome e toque duplo');
  const page = await U.newPage(b, { local: true, time: T0 });
  await openNew(page);
  await page.click('#np-goals [data-goal="custom"]');
  check(await page.evaluate(() => document.activeElement.id) === 'np-custom', 'foco vai para o valor');
  const cases = [
    ['', /Escolha quanto/], ['0', /Escolha quanto/], ['9', /pelo menos R\$ 10/], ['10', /fica(m)? 10 quadradinhos de R\$ 1 cada/],
    ['1.000.000', /R\$ 1\.000\.000/], ['1000000', /R\$ 1\.000\.000/], ['1.000.001', /até R\$ 1\.000\.000/],
    ['10,5', /Para chegar a R\$ 10,/], ['10.5', /Para chegar a R\$ 10,/], ['1500.00', /Para chegar a R\$ 1\.500,/],
    ['R$ 2.500,00', /Para chegar a R\$ 2\.500,/], ['abc', /só com números/], ['5 mil', /só com números/], ['1e6', /só com números/],
    ['-500', /só com números/]
  ];
  for (const [v, re] of cases) { await page.fill('#np-custom', v); const t = await preview(page); check(re.test(t), `valor ${JSON.stringify(v)}: “${t}”`); }
  // colar texto
  await page.fill('#np-custom', '');
  await page.evaluate(() => { const i = document.getElementById('np-custom'); i.value = 'Valor: R$ 3.000'; i.dispatchEvent(new Event('input')); });
  check(/só com números/.test(await preview(page)), 'colar “Valor: R$ 3.000” pede só números');
  await page.fill('#np-custom', '1000');
  check(/fica(m)? 365 quadradinhos/.test(await preview(page)), 'R$ 1.000 em 1 ano todo dia = 365');
  // Datas
  const dates = [['2026-12-23', /É só hoje, 23\/12\/2026.*fica 1 quadradinho de R\$ 1\.000\./], ['2026-12-22', /hoje ou depois/],
    ['2026-12-24', /São 2 dias até 24\/12\/2026.*ficam 2 quadradinhos/], ['2031-12-23', /São 1827 dias/],
    ['2031-12-24', /até 5 anos/], ['2028-02-29', /São 434 dias até 29\/02\/2028/], ['', /Escolha até quando/]];
  for (const [d, re] of dates) { await page.fill('#np-end', d); const t = await preview(page); check(re.test(t), `data ${d}: “${t}”`); }
  await page.fill('#np-end', '2031-12-23');
  check(/fica(m)? 1\.?000 quadradinhos de R\$ 1 cada.*não dá para um depósito por dia/.test(await preview(page)), 'meta pequena para 5 anos avisa');
  await page.fill('#np-end', '2026-12-23');
  await page.click('#np-freqs [data-freq="seq"]');
  check(/só hoje/.test(await preview(page)), 'sequência com prazo de hoje');
  await page.click('#np-freqs [data-freq="monthly"]');
  check(/fica 1 quadradinho de R\$ 1\.000\./.test(await preview(page)), 'mensal com prazo de hoje: 1 quadradinho');
  // sábado e domingo sem dia útil
  await page.fill('#np-end', '2026-12-27');
  await page.click('#np-freqs [data-freq="weekdays"]');
  check(/ficam 3 quadradinhos/.test(await preview(page)), 'qua a dom: 3 dias úteis');
  // Nome
  await page.fill('#np-name', '   ');
  await page.click('#np-create');
  check(await tc(page, '#np-msg') === 'Dê um nome à meta.', 'nome vazio');
  await page.fill('#np-name', '');
  await page.type('#np-name', '😀'.repeat(25));
  check((await page.inputValue('#np-name')).length === 40, 'nome com emoji para em 40');
  await page.fill('#np-name', '');
  await page.type('#np-name', 'Meta 🏖️ praia ' + 'x'.repeat(40));
  // Toque duplo e triplo
  await page.evaluate(() => { const x = document.getElementById('np-create'); x.click(); x.click(); x.click(); });
  await page.waitForTimeout(300);
  let list = await stored(page);
  check(list.length === 1, 'três toques em “Criar meta” = 1 meta (' + list.length + ')');
  check(list[0].name.length <= 40 && list[0].name.startsWith('Meta 🏖️ praia'), 'nome longo cortado: ' + list[0].name);
  U.checkValues(list[0].values, 1000, 'meta criada').forEach(m => check(false, m));
  await openNew(page);
  await page.click('#np-goals [data-goal="5000"]');
  await page.fill('#np-name', 'Dupla');
  await page.dblclick('#np-create');
  await page.waitForTimeout(300);
  list = await stored(page);
  check(list.filter(p => p.name === 'Dupla').length === 1, 'toque duplo = 1 meta');
  check(!page.errors.length, 'sem erros: ' + page.errors.join(' | '));
  await page.context().close();
}

async function templates(b) {
  console.log('# modelos prontos');
  const page = await U.newPage(b, { local: true, time: T0 });
  const exp = { reserva: ['Reserva de emergência', 10000, 12, 'monthly'], viagem: ['Viagem', 5000, 6, 'weekly'], presente: ['Presente', 500, 3, 'daily'],
    divida: ['Quitar dívida', 3000, 6, 'monthly'], carro: ['Carro', 30000, 24, 'monthly'], casa: ['Entrada da casa', 50000, 36, 'monthly'] };
  for (const id of Object.keys(exp)) {
    const [name, goal, months, freq] = exp[id];
    await openNew(page);
    await page.click(`#np-tpls [data-tpl="${id}"]`);
    check(await page.inputValue('#np-name') === name, id + ': nome');
    check(await page.inputValue('#np-end') === U.addMonthsIso(TODAY, months), id + ': prazo');
    check(await page.$eval('#np-freqs [aria-pressed=true]', e => e.dataset.freq) === freq, id + ': frequência');
    const t = await preview(page);
    check(t.includes('Para chegar a ' + U.brl(goal)), id + ': valor na prévia');
    await page.click('#np-create');
    await page.waitForSelector('#view-project:not([hidden])');
    const p = (await stored(page)).find(x => x.name === name);
    U.checkValues(p.values, goal, id).forEach(m => check(false, m));
    check(p.values.length === U.expectedCount(freq, TODAY, p.end, 23), id + ': quantidade ' + p.values.length);
  }
  // Pela tela inicial vazia
  await page.evaluate(() => localStorage.clear());
  await page.goto(U.SITE + '/');
  await page.waitForSelector('#first-goal:not([hidden])');
  await page.click('#first-goal [data-tpl="viagem"]');
  await page.waitForSelector('#np-create', { state: 'visible' });
  check(await page.inputValue('#np-name') === 'Viagem', 'modelo pela tela inicial abre preenchido');
  await page.context().close();
}

async function midnight(b) {
  console.log('# meia-noite e virada do ano');
  const page = await U.newPage(b, { local: true, time: new Date('2026-12-31T23:59:30-03:00') });
  await openNew(page);
  check(await page.$eval('#np-ends [data-end="3m"]', e => e.dataset.date) === '2027-03-30', '31/12: 3 meses até 30/03');
  await page.click('#np-goals [data-goal="10000"]');
  await page.click('#np-ends [data-end="3m"]');
  await page.fill('#np-name', 'Virada');
  await page.clock.runFor(60000); // passa da meia-noite com a tela aberta
  await page.click('#np-create');
  await page.waitForSelector('#view-project:not([hidden])');
  const p = (await stored(page))[0];
  check(p.start === '2027-01-01' && p.end === '2027-03-31' && p.values.length === 90, `criada depois da meia-noite: ${p.start} a ${p.end}, ${p.values.length} (esperado 01/01 a 31/03, 90)`);
  await page.clock.setSystemTime(new Date('2027-01-31T23:59:50-03:00'));
  await page.click('.tile[data-n="1"]');
  check(await tc(page, '#s1-label') === 'Em janeiro' && await tc(page, '#s1-value') === U.brl(p.values[0]), 'marcado às 23:59 de 31/01 conta em janeiro');
  await page.clock.runFor(5 * 60 * 1000 + 1000);
  check(await tc(page, '#s1-label') === 'Em fevereiro' && await tc(page, '#s1-value') === 'R$ 0', 'depois da meia-noite a tela muda para fevereiro sozinha');
  await page.goto(U.SITE + '/#novo');
  await page.waitForSelector('#np-create', { state: 'visible' });
  check(await page.$eval('#np-ends [data-end="eoy"]', e => e.textContent) === 'Fim de 2027', 'em fevereiro: “Fim de 2027”');
  await page.context().close();
  // Fuso: 22:30 em São Paulo já é dia 24 em UTC, mas a meta começa no dia 23.
  const p2 = await U.newPage(b, { local: true, time: new Date('2026-12-23T22:30:00-03:00') });
  await openNew(p2);
  await p2.fill('#np-name', 'Noite');
  await p2.click('#np-goals [data-goal="5000"]');
  await p2.click('#np-create');
  await p2.waitForSelector('#view-project:not([hidden])');
  check((await stored(p2))[0].start === '2026-12-23', 'às 22:30 de São Paulo a meta começa em 23/12');
  await p2.context().close();
}

async function indicators(b) {
  console.log('# indicadores da meta e resumo da tela inicial');
  const t = s => new Date(s).getTime();
  const rep = (n, v) => Array(n).fill(v);
  const P = o => Object.assign({ owner: '', members: [], who: {}, extras: {}, roles: {}, quotas: {}, archivedAt: 0, deletedAt: 0, payDay: 0, createdAt: 1, marks: {} }, o);
  const dec5 = t('2026-12-05T12:00:00-03:00');
  const seed = { v: 2, updatedAt: t('2026-12-23T00:00:00Z'), names: {}, projects: {
    aaaa: P({ name: 'A diária', goal: 3650, start: '2026-12-01', end: '2027-11-30', freq: 'daily', values: rep(365, 10), createdAt: 1,
      marks: { 1: dec5, 2: dec5, 3: dec5, 4: dec5, 5: dec5, 6: t('2026-11-30T23:30:00-03:00') }, extras: { x1: { v: 12.5, t: t('2026-12-20T12:00:00-03:00'), by: '', note: '' } } }),
    bbbb: P({ name: 'B mensal', goal: 1200, start: '2026-10-10', end: '2027-10-09', freq: 'monthly', payDay: 10, values: rep(12, 100), createdAt: 2,
      marks: { 1: t('2026-11-10T12:00:00-03:00'), 2: t('2026-11-11T12:00:00-03:00') } }),
    cccc: P({ name: 'C arquivada', goal: 1000, start: '2026-01-01', end: '2026-12-31', freq: 'weekly', values: rep(10, 100), createdAt: 3, archivedAt: t('2026-12-01'), marks: { 1: t('2026-06-01') } }),
    dddd: P({ name: 'D futura', goal: 600, start: '2027-01-10', end: '2027-03-10', freq: 'daily', values: rep(60, 10), createdAt: 4 }),
    eeee: P({ name: 'E encerrada', goal: 500, start: '2026-06-01', end: '2026-12-01', freq: 'weekly', values: rep(5, 100), createdAt: 5, marks: { 1: t('2026-07-01') } }),
    ffff: P({ name: 'F passou', goal: 100, start: '2026-12-01', end: '2027-01-31', freq: 'weekly', values: rep(10, 10), createdAt: 6, extras: { y1: { v: 500, t: t('2026-12-10T12:00:00-03:00'), by: '', note: '' } } }),
    gggg: P({ name: 'G lixeira', goal: 100, start: '2026-12-01', end: '2027-01-31', freq: 'weekly', values: rep(10, 10), createdAt: 7, marks: { 1: 1 }, deletedAt: t('2026-12-10') }),
    hhhh: P({ name: 'H em dia', goal: 1000, start: '2026-12-14', end: '2027-12-13', freq: 'daily', values: rep(1000, 1), createdAt: 8 })
  } };
  // H: 10 dias de 365 → previsto 27,40; marcados 27 → menos de R$ 0,50 atrás = em dia.
  seed.projects.hhhh.values = rep(1000, 1);
  seed.projects.hhhh.marks = {};
  for (let i = 1; i <= 27; i++) seed.projects.hhhh.marks[i] = dec5;
  const page = await U.newPage(b, { local: true, seed, time: T0 });
  await page.goto(U.SITE + '/');
  await page.waitForSelector('.pcard');
  // Cálculo próprio do resumo (sem arquivada e sem lixeira):
  // guardado = 72,50 + 200 + 0 + 100 + 500 + 27 = 899,50 ; metas = 3650+1200+600+500+100+1000 = 7050
  // falta de verdade = 3577,50 + 1000 + 600 + 400 + 0 + 973 = 6550,50 (o que passou em F não cobre as outras)
  check(await tc(page, '#h-total') === 'R$ 899,50', 'resumo: guardado R$ 899,50 (' + await tc(page, '#h-total') + ')');
  check(await tc(page, '#h-sub') === 'em 6 metas, de R$ 7.050 no total', 'resumo: ' + await tc(page, '#h-sub'));
  check(await tc(page, '#h-left') === 'faltam R$ 6.551', 'resumo faltam: ' + await tc(page, '#h-left'));
  check(await tc(page, '#h-pct') === Math.floor((7050 - 6550.5) / 7050 * 100) + '%', 'resumo %: ' + await tc(page, '#h-pct'));
  // por dia: A 3577,5/343 + B 1000/291 + D 600/60 + H 973/356
  const pd = 3577.5 / 343 + 1000 / 291 + 10 + 973 / 356;
  check((await tc(page, '#h-day')).includes('R$ ' + pd.toFixed(2).replace('.', ',') + ' por dia'), 'resumo por dia ' + pd.toFixed(2) + ': ' + await tc(page, '#h-day'));
  const cards = await page.$$eval('.pcard', cs => cs.map(c => c.innerText.replace(/\n/g, ' | '))).then(l => l.map(nb));
  check(cards.length === 6 && !cards.some(c => /arquivada|lixeira/.test(c)), 'arquivada e lixeira fora da lista');
  check(cards[0] === 'A diária | 1% | R$ 72,50 de R$ 3.650 | Até 30/11/2027 | R$ 10,43 por dia', 'cartão A: ' + cards[0]);
  check(cards[1] === 'B mensal | 16% | R$ 200 de R$ 1.200 | Até 09/10/2027 | R$ 111 por mês', 'cartão B: ' + cards[1]);
  check(cards[2] === 'D futura | 0% | R$ 0 de R$ 600 | Começa em 10/01/2027 | R$ 10 por dia', 'cartão D: ' + cards[2]);
  check(cards[3] === 'E encerrada | 20% | R$ 100 de R$ 500 | Prazo encerrado em 01/12/2026 | faltam R$ 400', 'cartão E: ' + cards[3]);
  check(/^F passou \| Concluída \| R\$ 500 de R\$ 100 \| Meta batida!/.test(cards[4]), 'cartão F: ' + cards[4]);
  const stats = async () => page.evaluate(() => ['s1-label', 's1-value', 's1-sub', 's2-label', 's2-value', 's2-sub', 's3-label', 's3-value', 's3-sub', 'count', 'left', 'pct'].map(i => document.getElementById(i).textContent).join(' | ')).then(nb);
  const want = {
    // A: dezembro = 5×10 + 12,50 (o de 30/11 23:30 fica em novembro); previsto 3650×23/365 = 230; 72,5 − 230 = −157,5
    aaaa: 'Em dezembro | R$ 62,50 | ideal: R$ 317 no mês | Ritmo | R$ 158 | para entrar no ritmo | Por dia | R$ 10,43 | até 30/11/2027 | 6 de 365 depósitos | faltam R$ 3.577,50 | 1%',
    // B: vencidos 10/10, 10/11, 10/12 → previsto 300; faltam 1000 em 9 meses (jan a set)
    bbbb: 'Em dezembro | R$ 0 | ideal: R$ 111 no mês | Ritmo | R$ 100 | para entrar no ritmo | Por mês | R$ 111 | próximo: 10/01 | 2 de 12 depósitos | faltam R$ 1.000 | 16%',
    dddd: 'Em dezembro | R$ 0 | ideal: R$ 304 no mês | Começa em | 18 dias | adiantar só ajuda | Por dia | R$ 10 | até 10/03/2027 | 0 de 60 depósitos | faltam R$ 600 | 0%',
    eeee: 'Em dezembro | R$ 0 | depositados no mês | Prazo | Encerrado | dá para completar | Faltam | R$ 400 | para fechar a meta | 1 de 5 depósitos | faltam R$ 400 | 20%',
    ffff: 'Em dezembro | R$ 500 | depositados no mês | Cartela | Completa! | parabéns! | Guardado | R$ 500 | no total | 0 de 10 depósitos | meta batida! | 500%',
    hhhh: 'Em dezembro | R$ 27 | ideal: R$ 83 no mês | Ritmo | +R$ 0 | à frente do previsto | Por dia | R$ 2,73 | até 13/12/2027 | 27 de 1.000 depósitos | faltam R$ 973 | 2%'
  };
  for (const id of Object.keys(want)) {
    await page.goto(U.SITE + '/#p-' + id);
    await page.waitForSelector('#view-project:not([hidden])');
    const got = await stats();
    check(got === want[id], id + ':\n     veio     ' + got + '\n     esperado ' + want[id]);
  }
  check(!page.errors.length, 'sem erros: ' + page.errors.join(' | '));
  await page.context().close();
}

async function smallScreen(b) {
  console.log('# celular de 360 px, escuro');
  const page = await U.newPage(b, { local: true, time: T0, width: 360, dark: true });
  await openNew(page);
  await page.click('#np-goals [data-goal="custom"]');
  await page.fill('#np-custom', '1.000.000');
  await page.click('#np-freqs [data-freq="monthly"]');
  const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(!over, 'sem rolagem lateral em 360 px');
  await page.context().close();
}

(async () => {
  const b = await U.playwright.chromium.launch();
  for (const fn of [presets, monthlyDays, customAndDates, templates, midnight, indicators, smallScreen]) {
    try { await fn(b); } catch (e) { bad++; console.log('  FALHOU (parou): ' + String(e.message || e).split('\n')[0]); }
  }
  await b.close();
  console.log(bad ? 'FALHAS: ' + bad + ' (ok: ' + ok + ')' : 'tudo certo: ' + ok + ' verificações');
  process.exit(bad ? 1 : 0);
})();
