// QA 2: cálculo dos quadradinhos, sem navegador. Tira as funções do index.html e confere com um cálculo próprio.
// Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-2-calculos.test.js
process.env.TZ = 'America/Sao_Paulo';
const fs = require('fs');
const path = require('path');
const U = require('./qa-2-util');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const a = html.indexOf('/* ---------- Números e datas');
const b = html.indexOf('/* ---------- Formato dos dados');
const src = 'var MAX_SQUARES = 2000, MAX_GOAL = 1000000; var FREQS = ' + html.match(/var FREQS = (\[[\s\S]*?\]);/)[1] + ';' +
  html.slice(a, b) + '; return { planValues, rampValues, seqValues, countDeposits, monthlyDates, parseAmount, ymd };';
const C = new Function(src)();

let ok = 0, bad = 0;
function check(cond, msg) { if (cond) ok++; else { bad++; if (bad <= 30) console.log('  FALHOU ' + msg); } }

// 1. Todas as combinações: soma exata, inteiros >= 1, crescentes, quantidade igual ao cálculo próprio.
const goals = [10, 11, 13, 50, 99, 100, 365, 500, 999, 1000, 1234, 5000, 9999, 10000, 15000, 20000, 25000, 30000, 50000, 77777, 123457, 500000, 999999, 1000000];
const starts = ['2026-12-23', '2026-12-31', '2027-01-01', '2027-01-31', '2027-02-28', '2028-02-29', '2026-10-01', '2026-12-26', '2027-12-31'];
const lens = [0, 1, 2, 6, 13, 27, 30, 59, 89, 180, 364, 365, 366, 730, 1095, 1826];
let runs = 0;
for (const g of goals) for (const s of starts) for (const L of lens) for (const f of ['daily', 'weekdays', 'weekly', 'monthly', 'seq']) {
  for (const day of (f === 'monthly' ? [1, 15, 23, 28] : [1])) {
    const e = U.iso(U.addD(U.fromIso(s), L));
    const v = C.planValues(g, f, s, e, day);
    runs++;
    const tag = [g, f, s, e, day].join(' ');
    U.checkValues(v, g, tag).forEach(m => check(false, m));
    if (f === 'seq') {
      // 1, 2, …, n-1 e mais um quadradinho que fecha a conta (fica no meio depois de ordenar)
      const n = v.length, rest = g - (n - 1) * n / 2;
      const exp = Array.from({ length: n - 1 }, (_, i) => i + 1).concat([rest]).sort((x, y) => x - y);
      check(rest >= 1 && rest <= n && v.join() === exp.join(), tag + ': sequência');
    } else {
      const exp = Math.min(U.expectedCount(f, s, e, day), 2000, g);
      check(v.length === exp, tag + ': ' + v.length + ' quadradinhos, esperado ' + exp);
    }
  }
}
console.log('combinações: ' + runs);

// 2. Limite de 2000 quadradinhos.
check(C.rampValues(1000000, 5000).length === 2000, 'rampValues limita a 2000');
check(C.rampValues(1000000, 5000).reduce((x, y) => x + y, 0) === 1000000, 'soma com 2000');
check(C.planValues(1000000, 'daily', '2026-12-23', '2031-12-23', 1).length === 1827, '5 anos todo dia = 1827 (abaixo de 2000)');
check(C.seqValues(1000000).length <= 2000, 'sequência de 1 milhão cabe em 2000');

// 3. Dias úteis e meses curtos, conferidos à mão.
check(C.planValues(1000, 'weekdays', '2026-12-26', '2026-12-27', 1).length === 1, 'fim de semana sem dia útil = 1 depósito');
check(C.planValues(1000, 'weekdays', '2026-12-21', '2027-01-03', 1).length === 10, '2 semanas = 10 dias úteis');
check(C.planValues(1000, 'monthly', '2027-01-31', '2027-03-30', 28).length === 2, 'dia 28: fev e mar');
check(C.monthlyDates(new Date(2027, 0, 29), new Date(2027, 2, 29), 28).map(C.ymd).join() === '2027-02-28,2027-03-28', 'datas do dia 28');
check(C.planValues(1000, 'monthly', '2026-12-23', '2026-12-24', 1).length === 1, 'prazo sem dia de depósito = 1 quadradinho');
check(C.planValues(1000, 'weekly', '2026-12-23', '2027-12-22', 1).length === 53, '1 ano toda semana = 53');
check(C.planValues(1000, 'daily', '2027-12-31', '2028-12-30', 1).length === 366, 'ano bissexto = 366 dias');

// 4. Valor digitado em “Outro valor”.
const amounts = { '': 0, '0': 0, '9': 9, '10': 10, '1.000.000': 1000000, '1000000': 1000000, '1.000.001': 1000001, '10,5': 10, '10.5': 10,
  '1500.00': 1500, '1.500': 1500, 'R$ 2.500,00': 2500, '  300  ': 300, '00010': 10, '2.50': 2 };
Object.keys(amounts).forEach(k => check(C.parseAmount(k) === amounts[k], 'parseAmount(' + JSON.stringify(k) + ') = ' + C.parseAmount(k) + ', esperado ' + amounts[k]));

console.log(bad ? 'FALHAS: ' + bad + ' (ok: ' + ok + ')' : 'tudo certo: ' + ok + ' verificações');
process.exit(bad ? 1 : 0);
