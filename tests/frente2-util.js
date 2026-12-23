// Utilidades dos testes da frente 2 (Playwright). Porta do site: 5520 (deslocamento 20).
const fs = require('fs');
const path = require('path');
const BASE = process.env.SITE || 'http://127.0.0.1:5520';
const FONTS = '/home/claude/tools/node_modules/@fontsource-variable/';
function fontCss() {
  const f = (p) => 'data:font/woff2;base64,' + fs.readFileSync(path.join(FONTS, p)).toString('base64');
  return '@font-face{font-family:"Manrope";font-weight:200 800;src:url(' + f('manrope/files/manrope-latin-wght-normal.woff2') + ') format("woff2");}' +
    '@font-face{font-family:"Unbounded";font-weight:200 900;src:url(' + f('unbounded/files/unbounded-latin-wght-normal.woff2') + ') format("woff2");}';
}
// Bloqueia servidores externos e, no modo local, serve o index.html sem a configuração do Firebase.
async function setupPage(page, { local = false } = {}) {
  await page.route(/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|www\.gstatic\.com)\//, (r) => r.abort());
  if (local) {
    await page.route(/127\.0\.0\.1:\d+\/(\?.*)?$|index\.html/, async (r) => {
      const res = await r.fetch();
      let body = await res.text();
      body = body.replace(/<script id="app-config" type="application\/json">[\s\S]*?<\/script>/, '<script id="app-config" type="application/json">{}</script>');
      r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body });
    });
  }
}
async function addFonts(page) {
  await page.addStyleTag({ content: fontCss() });
  await page.evaluate(() => document.fonts.ready);
}
function check(cond, msg, results) {
  results.push((cond ? 'OK   ' : 'FALHA') + ' ' + msg);
  if (!cond) process.exitCode = 1;
}
module.exports = { BASE, setupPage, addFonts, check, fontCss };
