// QA 5: lembrete na agenda (.ics). Gera os arquivos de cada frequência no app (sem Firebase),
// confere o formato RFC 5545 (CRLF, linhas de até 75 bytes sem partir letras, escape) e as datas da repetição
// contra os dias de depósito do próprio app. Uso: NODE_PATH=/home/claude/tools/node_modules node tests/qa-5-ics.test.js
const PORT = 5615;
const SITE = 'http://127.0.0.1:' + PORT;
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

function unfold(t) { return t.replace(/\r\n[ \t]/g, ''); }
function check(name, t) {
  assert.ok(!/[^\r]\n/.test(t) && !/\r[^\n]/.test(t), name + ': só CRLF');
  assert.ok(t.endsWith('\r\n'), name + ': termina com CRLF');
  for (const line of t.split('\r\n')) {
    const b = Buffer.from(line, 'utf8');
    assert.ok(b.length <= 75, name + ': linha com ' + b.length + ' bytes');
    assert.ok(!line.includes('\uFFFD'), name + ': letra partida');
  }
  const u = unfold(t).split('\r\n');
  const get = k => (u.find(l => l.startsWith(k)) || '').slice(k.length);
  ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'END:VEVENT', 'END:VCALENDAR', 'BEGIN:VALARM', 'END:VALARM'].forEach(x => assert.ok(u.includes(x), name + ': falta ' + x));
  assert.ok(/^PRODID:/.test(u.find(l => l.startsWith('PRODID')) || ''), name + ': PRODID');
  assert.ok(/^\d{8}T\d{6}Z$/.test(get('DTSTAMP:')), name + ': DTSTAMP');
  assert.ok(get('UID:'), name + ': UID');
  // escape: nenhum ; , ou \ solto no texto
  for (const k of ['SUMMARY:', 'DESCRIPTION:']) assert.ok(!/(^|[^\\])[;,]/.test(get(k).replace(/\\\\/g, '')), name + ': escape em ' + k + get(k));
  return { get, lines: u };
}
// dias de depósito a partir de "hoje", segundo a frequência (o mesmo que a cartela usa)
function ymd(d) { return d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0'); }
function expand(rrule, dtstart) {
  const r = Object.fromEntries(rrule.split(';').map(x => x.split('=')));
  const y = +dtstart.slice(0, 4), m = +dtstart.slice(4, 6) - 1, d = +dtstart.slice(6);
  const until = r.UNTIL; const out = [];
  for (let i = 0; i < 4000; i++) {
    let dt;
    if (r.FREQ === 'DAILY') dt = new Date(y, m, d + i);
    else if (r.FREQ === 'WEEKLY' && r.BYDAY) { dt = new Date(y, m, d + i); if ([0, 6].includes(dt.getDay())) continue; }
    else if (r.FREQ === 'WEEKLY') dt = new Date(y, m, d + 7 * i);
    else if (r.FREQ === 'MONTHLY') { dt = new Date(y, m + i, +r.BYMONTHDAY); if (dt.getDate() !== +r.BYMONTHDAY) continue; if (i === 0 && ymd(dt) < dtstart) continue; }
    if (ymd(dt) > until) break;
    out.push(ymd(dt));
  }
  return out;
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ deviceScaleFactor: 1, timezoneId: 'America/Sao_Paulo', acceptDownloads: true });
  await ctx.route(/fonts\.googleapis\.com|fonts\.gstatic\.com|www\.gstatic\.com/, r => r.abort());
  await ctx.route(u => u.origin === SITE && (u.pathname === '/' || u.pathname === '/index.html'), r => {
    r.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')
      .replace(/<script id="app-config" type="application\/json">[\s\S]*?<\/script>/, '<script id="app-config" type="application/json">{}</script>') });
  });
  await ctx.route(SITE + '/sw.js', r => r.abort());
  await ctx.addInitScript(() => { const g = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return String(k).indexOf('goals-boas-vindas') === 0 ? '1' : g.call(this, k); }; });
  const page = await ctx.newPage();
  await page.goto(SITE + '/');
  await page.waitForSelector('#new-btn');
  const res = await page.evaluate(() => {
    const F = window.__goalsF3;
    const pad = n => String(n).padStart(2, '0');
    const t = new Date(); t.setHours(0, 0, 0, 0);
    const plus = n => { const d = new Date(t.getFullYear(), t.getMonth(), t.getDate() + n); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
    const names = { acento: 'Viagem à Bahia: férias, praia; e \\ barra', emoji: '🎉👨‍👩‍👧 Presente da família 💝 com um nome bem comprido ção', curto: 'Casa' };
    const out = {};
    const mk = (freq, o) => Object.assign({ id: 'abc' + freq, name: names.acento, start: plus(-10), end: plus(120), freq, payDay: freq === 'monthly' ? 28 : 0 }, o || {});
    ['daily', 'weekdays', 'weekly', 'monthly', 'seq'].forEach(f => {
      out[f] = F.ics(mk(f));
      out[f + '-emoji'] = F.ics(mk(f, { name: names.emoji }));
      out[f + '-futuro'] = F.ics(mk(f, { start: plus(5), end: plus(400) }));
      out[f + '-hoje'] = F.ics(mk(f, { start: plus(-60), end: plus(0) }));
    });
    out.encerrada = F.ics(mk('daily', { start: plus(-30), end: plus(-1) }));
    out.mensal5 = F.ics(mk('monthly', { payDay: 5 }));
    return out;
  });
  let fails = 0;
  for (const [k, v] of Object.entries(res)) {
    if (k === 'encerrada') { try { assert.strictEqual(v, null); console.log('ok   encerrada: sem arquivo'); } catch (e) { fails++; console.log('FALHA', k); } continue; }
    if (!v) { console.log('info ', k, ': sem arquivo (prazo sem dia de depósito)'); continue; }
    try {
      const { get } = check(k, v.text);
      const rr = get('RRULE:'), ds = get('DTSTART;VALUE=DATE:');
      assert.ok(/UNTIL=\d{8}$/.test(rr), k + ': UNTIL ' + rr);
      const occ = expand(rr, ds);
      assert.ok(occ.length >= 1 && occ[0] === ds, k + ': primeira ocorrência ' + occ[0] + ' vs ' + ds);
      assert.ok(/^goals-[a-z0-9-]+\.ics$/.test(v.name), k + ': nome ' + v.name);
      console.log('ok  ', k.padEnd(18), rr, ds, occ.length + ' lembretes');
    } catch (e) { fails++; console.log('FALHA', e.message); }
  }
  fs.mkdirSync('/tmp/qa5-ics', { recursive: true });
  for (const [k, v] of Object.entries(res)) if (v) fs.writeFileSync('/tmp/qa5-ics/' + k + '.ics', v.text);
  await browser.close();
  if (fails) process.exitCode = 1;
})();
