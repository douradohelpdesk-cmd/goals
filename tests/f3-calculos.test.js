// Frente 3: testes dos cálculos (ajuste da meta, valores com centavos, lembrete .ics), no app sem Firebase.
// Uso: suba o servidor (/home/claude/tools/emu.sh <pasta> 30) e rode: node tests/f3-calculos.test.js
const assert = require('assert');
const { playwright, SITE, newPage } = require('./f3-helpers');

(async () => {
  const browser = await playwright.chromium.launch();
  const page = await newPage(browser, { local: true });
  await page.goto(SITE + '/');
  await page.waitForFunction(() => window.__goalsF3);
  let ok = 0;

  // 1. Valores digitados do jeito brasileiro
  const money = await page.evaluate(() => {
    const f = window.__goalsF3.parseMoney;
    return ['50', '12,50', '12,5', '1.234,56', '1.500', 'R$ 1.500,00', '0,99', '12.50', '1.5', ',5', 'abc', '1,2,3', '1,234', '', '10.000.000', '1.2.3'].map(s => [s, f(s)]);
  });
  const expMoney = { '50': 50, '12,50': 12.5, '12,5': 12.5, '1.234,56': 1234.56, '1.500': 1500, 'R$ 1.500,00': 1500, '0,99': 0.99, '12.50': 12.5, '1.5': 1.5, ',5': 0.5, 'abc': NaN, '1,2,3': NaN, '1,234': NaN, '': 0, '10.000.000': 10000000, '1.2.3': NaN };
  money.forEach(([s, v]) => {
    const e = expMoney[s];
    if (Number.isNaN(e)) assert.ok(v === null || Number.isNaN(v), 'parseMoney(' + s + ') deveria ser inválido, veio ' + v);
    else assert.strictEqual(v, e, 'parseMoney(' + s + ')');
  });
  ok++;

  // 2. Ajuste: muitas combinações aleatórias. Soma exata, inteiros >= 1, marcados preservados, ordem crescente, até 2000.
  const res = await page.evaluate(() => {
    const F = window.__goalsF3;
    const freqs = ['daily', 'weekdays', 'weekly', 'monthly', 'seq'];
    function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
    const t = new Date(); const today = new Date(t.getFullYear(), t.getMonth(), t.getDate());
    const fails = [];
    let runs = 0;
    let seed = 7;
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    for (let i = 0; i < 600; i++) {
      const goal = Math.round(10 + rnd() * (i % 10 === 0 ? 999990 : 30000));
      const freq = freqs[i % 5];
      const startOff = -Math.floor(rnd() * 400) + (i % 13 === 0 ? 20 : 0);
      const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() + startOff);
      const end = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 30 + Math.floor(rnd() * 700));
      const values = F.planValues(goal, freq, ymd(start), ymd(end), 10);
      const p = { id: 'x', goal: goal, start: ymd(start), end: ymd(end), freq: freq, payDay: freq === 'monthly' ? 10 : 0, values: values, marks: {}, who: {}, extras: {} };
      values.forEach((v, k) => { if (rnd() < 0.35) { p.marks[k + 1] = 1700000000000 + k; p.who[k + 1] = 'u' + (k % 3); } });
      if (rnd() < 0.3) p.extras.a1 = { v: Math.round(rnd() * 5000) / 100, t: 1, by: 'u1', note: '' };
      const keptSum = Object.keys(p.marks).reduce((a, k) => a + p.values[k - 1], 0);
      const extras = p.extras.a1 ? p.extras.a1.v : 0;
      const nf = freqs[Math.floor(rnd() * 5)];
      const ng = Math.round(Math.max(10, keptSum + extras) + rnd() * 50000);
      const ne = ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1 + Math.floor(rnd() * 1500)));
      const r = F.replan(p, ng, ne, nf, 1 + Math.floor(rnd() * 28));
      runs++;
      if (r.problem) {
        if (!/quadradinhos demais|máximo/.test(r.problem) && !(ng < keptSum + extras)) fails.push([i, 'problema inesperado', r.problem, ng, keptSum, extras]);
        continue;
      }
      const sum = r.values.reduce((a, b) => a + b, 0);
      if (sum !== ng) fails.push([i, 'soma', sum, ng]);
      if (r.values.some(v => !Number.isInteger(v) || v < 1)) fails.push([i, 'valor não inteiro']);
      if (r.values.length > 2000) fails.push([i, 'mais de 2000']);
      for (let k = 1; k < r.values.length; k++) if (r.values[k] < r.values[k - 1]) { fails.push([i, 'fora de ordem']); break; }
      const before = Object.keys(p.marks).map(k => p.values[k - 1] + '|' + p.marks[k] + '|' + p.who[k]).sort();
      const after = Object.keys(r.marks).map(k => r.values[k - 1] + '|' + r.marks[k] + '|' + r.who[k]).sort();
      if (JSON.stringify(before) !== JSON.stringify(after)) fails.push([i, 'marcados mudaram']);
      if (Object.keys(r.marks).some(k => +k < 1 || +k > r.values.length)) fails.push([i, 'posição inválida']);
    }
    return { fails: fails.slice(0, 10), nfails: fails.length, runs };
  });
  assert.strictEqual(res.nfails, 0, JSON.stringify(res.fails));
  ok++;

  // 3. Casos específicos do ajuste
  const cases = await page.evaluate(() => {
    const F = window.__goalsF3;
    function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
    const t = new Date(); const today = new Date(t.getFullYear(), t.getMonth(), t.getDate());
    const plus = n => ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() + n));
    const base = { id: 'x', goal: 100, start: plus(-10), end: plus(20), freq: 'daily', payDay: 0, values: [10, 20, 30, 40], marks: { 2: 111, 4: 222 }, who: { 2: 'a', 4: 'b' }, extras: { e1: { v: 5.5, t: 1, by: 'a', note: '' } } };
    const out = {};
    out.menor = F.replan(base, 65, plus(20), 'daily', 0).problem;           // guardado 65,50
    out.igual66 = F.replan(base, 66, plus(20), 'daily', 0);                 // 66: sobra 6 para os que faltam
    out.exato60 = F.replan(base, 60, plus(20), 'daily', 0).problem;         // 60 < 65,50
    out.mesmo = F.replan(base, 100, plus(20), 'daily', 0).same;
    out.passado = F.replan(base, 200, plus(-1), 'daily', 0).problem;
    out.longe = F.replan(base, 200, plus(2000), 'daily', 0).problem;
    out.mensal = F.replan(base, 1000, plus(95), 'monthly', 5);
    out.semMarcas = F.replan(Object.assign({}, base, { marks: {}, who: {}, extras: {} }), 10, plus(5), 'seq', 0);
    // todos marcados e valor = soma: meta fica concluída sem quadradinhos novos
    const cheia = Object.assign({}, base, { marks: { 1: 1, 2: 2, 3: 3, 4: 4 }, who: {}, extras: {} });
    out.cheia = F.replan(cheia, 100, plus(30), 'weekly', 0);
    // meta antiga, sem campos novos (sem extras, sem payDay, sem who)
    const antiga = { id: 'y', goal: 5000, start: plus(-30), end: plus(300), freq: 'weekly', values: F.planValues(5000, 'weekly', plus(-30), plus(300), 0), marks: { 1: 5, 3: 6 }, who: {} };
    out.antiga = F.replan(antiga, 8000, plus(300), 'weekdays', 0);
    return out;
  });
  assert.ok(/já guardou R\$\s?65,50/.test(cases.menor), cases.menor);
  assert.ok(cases.exato60);
  assert.strictEqual(cases.igual66.problem, '');
  assert.strictEqual(cases.igual66.values.reduce((a, b) => a + b, 0), 66);
  assert.strictEqual(cases.mesmo, true);
  assert.ok(/hoje ou depois/.test(cases.passado));
  assert.ok(/5 anos/.test(cases.longe));
  assert.strictEqual(cases.mensal.values.reduce((a, b) => a + b, 0), 1000);
  assert.strictEqual(cases.mensal.day, 5);
  assert.ok(cases.mensal.fresh.length >= 3 && cases.mensal.fresh.length <= 4, 'mensal ~3-4 depósitos: ' + cases.mensal.fresh.length);
  assert.deepStrictEqual(cases.semMarcas.values, [1, 2, 3, 4]);
  assert.strictEqual(cases.cheia.problem, '');
  assert.strictEqual(cases.cheia.fresh.length, 0);
  assert.deepStrictEqual(cases.cheia.values, [10, 20, 30, 40]);
  assert.strictEqual(cases.antiga.values.reduce((a, b) => a + b, 0), 8000);
  assert.strictEqual(Object.keys(cases.antiga.marks).length, 2);
  ok++;

  // 4. Lembrete .ics
  const ics = await page.evaluate(() => {
    const F = window.__goalsF3;
    function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
    const t = new Date(); const today = new Date(t.getFullYear(), t.getMonth(), t.getDate());
    const plus = n => ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() + n));
    const now = new Date(Date.UTC(2026, 11, 23, 15, 4, 5));
    const mk = (freq, extra) => Object.assign({ id: 'abc123', name: 'Viagem à Bahia; “férias”, 2027 — com um nome bem comprido para dobrar a linha do arquivo', goal: 5000, start: plus(-3), end: plus(200), freq: freq, payDay: freq === 'monthly' ? 15 : 0, values: [1] }, extra || {});
    const out = {};
    ['daily', 'weekdays', 'weekly', 'monthly', 'seq'].forEach(f => { out[f] = F.ics(mk(f), now); out[f + 'First'] = ymd(F.firstDue(mk(f))); });
    out.ended = F.ics(mk('daily', { start: plus(-30), end: plus(-1) }), now);
    out.futureStart = ymd(F.firstDue(mk('weekly', { start: plus(10) })));
    out.futureStartExp = plus(10);
    out.weeklyStart = mk('weekly').start;
    out.today = ymd(today);
    out.slug = F.slug('Viagem à Bahia; “férias”');
    return out;
  });
  const enc = new TextEncoder();
  ['daily', 'weekdays', 'weekly', 'monthly', 'seq'].forEach(f => {
    const txt = ics[f].text;
    assert.ok(txt.endsWith('\r\n'));
    assert.ok(!/[^\r]\n/.test(txt), 'todas as quebras devem ser CRLF');
    const raw = txt.split('\r\n'); raw.pop();
    raw.forEach(l => assert.ok(enc.encode(l).length <= 75, 'linha com mais de 75 bytes: ' + l));
    const lines = txt.replace(/\r\n /g, '').split('\r\n');
    ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'END:VEVENT', 'END:VCALENDAR', 'BEGIN:VALARM', 'TRIGGER:PT9H', 'UID:goals-abc123@goals', 'DTSTAMP:20261223T150405Z']
      .forEach(x => assert.ok(lines.includes(x), f + ': falta ' + x));
    const until = ics.today; // conferido abaixo pela data final
    const rr = lines.find(l => l.startsWith('RRULE:'));
    const exp = { daily: 'FREQ=DAILY', seq: 'FREQ=DAILY', weekdays: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', weekly: 'FREQ=WEEKLY', monthly: 'FREQ=MONTHLY;BYMONTHDAY=15' }[f];
    assert.ok(rr.startsWith('RRULE:' + exp + ';UNTIL='), f + ': ' + rr);
    assert.ok(/UNTIL=\d{8}$/.test(rr));
    const ds = lines.find(l => l.startsWith('DTSTART;VALUE=DATE:'));
    assert.strictEqual(ds, 'DTSTART;VALUE=DATE:' + ics[f + 'First'].replace(/-/g, ''));
    assert.ok(lines.some(l => l.startsWith('SUMMARY:Goals: depósito da meta “Viagem à Bahia\\; “férias”\\, 2027')), f + ' SUMMARY escapado');
    assert.strictEqual(ics[f].name, 'goals-viagem-a-bahia-ferias-2027-com-um-nome-b.ics');
    void until;
  });
  // Primeiro depósito: dia útil não cai em fim de semana; semanal alinhado ao dia da semana do início; mensal no dia 15
  const wd = new Date(ics.weekdaysFirst + 'T12:00:00').getDay();
  assert.ok(wd >= 1 && wd <= 5);
  const diff = Math.round((new Date(ics.weeklyFirst + 'T12:00:00') - new Date(ics.weeklyStart + 'T12:00:00')) / 86400000);
  assert.strictEqual(diff % 7, 0);
  assert.ok(ics.weeklyFirst >= ics.today);
  assert.ok(ics.monthlyFirst.endsWith('-15'));
  assert.strictEqual(ics.dailyFirst, ics.today);
  assert.strictEqual(ics.ended, null);
  assert.strictEqual(ics.futureStart, ics.futureStartExp);
  assert.strictEqual(ics.slug, 'viagem-a-bahia-ferias');
  ok++;

  assert.deepStrictEqual(page.errors, []);
  console.log('cálculos: ' + ok + ' grupos de testes passaram');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
