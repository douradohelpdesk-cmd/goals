// Ajudantes dos testes da frente 3 (controle da meta). Playwright + servidor do emu.sh (deslocamento 30).
const fs = require('fs');
const path = require('path');
let playwright;
try { playwright = require('playwright'); } catch (e) { playwright = require('/home/claude/tools/node_modules/playwright'); }

const SITE = process.env.SITE || 'http://127.0.0.1:5530';
const FONTS = '/home/claude/tools/node_modules/@fontsource-variable';

// Contexto com fuso de São Paulo e, se pedido, o app sem Firebase (app-config vira {}).
async function newPage(browser, opts = {}) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2,
    timezoneId: 'America/Sao_Paulo', locale: 'pt-BR',
    colorScheme: opts.dark ? 'dark' : 'light', reducedMotion: opts.reducedMotion ? 'reduce' : 'no-preference',
    acceptDownloads: true
  });
  await ctx.route(/fonts\.googleapis\.com|fonts\.gstatic\.com|www\.gstatic\.com/, r => r.abort());
  await ctx.route(SITE + '/__fonts/**', r => {
    const name = r.request().url().split('/').pop();
    const file = name === 'manrope.woff2' ? FONTS + '/manrope/files/manrope-latin-wght-normal.woff2' : FONTS + '/unbounded/files/unbounded-latin-wght-normal.woff2';
    r.fulfill({ body: fs.readFileSync(file), contentType: 'font/woff2' });
  });
  if (opts.local) {
    await ctx.route(u => u.origin === SITE && (u.pathname === '/' || u.pathname === '/index.html'), async r => {
      const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')
        .replace(/<script id="app-config" type="application\/json">[\s\S]*?<\/script>/, '<script id="app-config" type="application/json">{}</script>');
      r.fulfill({ body: html, contentType: 'text/html; charset=utf-8' });
    });
    await ctx.route(SITE + '/sw.js', r => r.abort());
  }
  await ctx.addInitScript(() => { try { const g = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return String(k).indexOf('goals-boas-vindas') === 0 ? '1' : g.call(this, k); }; } catch (e) {} });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_FAILED|fetching the script/.test(m.text())) page.errors.push(m.text()); });
  return page;
}
async function fonts(page) {
  await page.addStyleTag({ content:
    '@font-face{font-family:"Manrope";src:url(/__fonts/manrope.woff2) format("woff2");font-weight:200 800}' +
    '@font-face{font-family:"Unbounded";src:url(/__fonts/unbounded.woff2) format("woff2");font-weight:200 900}' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
}
function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
module.exports = { playwright, SITE, newPage, fonts, ymd };
