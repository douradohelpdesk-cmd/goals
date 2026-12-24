// Ajudantes do agente de teste 10 (visual, acessibilidade, textos).
// Supõe o site da pasta no ar em PORT e os emuladores em 9099/8080.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const PORT = 5620;
const PROJ = 'demo-q10';
const BASE = 'http://127.0.0.1:' + PORT + '/';
const EMU_URL = BASE + '?emu=1&auth=9099&fs=8080&proj=' + PROJ;
const TOOLS = '/home/claude/tools/node_modules';
const ROOT = path.join(__dirname, '..');

function fontCSS() {
  const f = (pkg, file) => fs.readFileSync(path.join(TOOLS, '@fontsource-variable', pkg, 'files', file)).toString('base64');
  return '@font-face{font-family:"Manrope";font-weight:200 800;src:url(data:font/woff2;base64,' + f('manrope', 'manrope-latin-wght-normal.woff2') + ') format("woff2");}' +
    '@font-face{font-family:"Manrope";font-weight:200 800;unicode-range:U+0100-024F;src:url(data:font/woff2;base64,' + f('manrope', 'manrope-latin-ext-wght-normal.woff2') + ') format("woff2");}' +
    '@font-face{font-family:"Unbounded";font-weight:200 900;src:url(data:font/woff2;base64,' + f('unbounded', 'unbounded-latin-wght-normal.woff2') + ') format("woff2");}';
}
let FONT = null;

const SKIP_WELCOME = () => {
  const g = Storage.prototype.getItem;
  Storage.prototype.getItem = function (k) { return String(k).indexOf('goals-boas-vindas') === 0 ? '1' : g.call(this, k); };
};

async function launch() { return chromium.launch(); }

// Cria um contexto. opts: { width, dark, local, state, skipWelcome }
async function ctx(browser, opts) {
  opts = opts || {};
  const c = await browser.newContext({
    viewport: { width: opts.width || 360, height: opts.height || 740 },
    deviceScaleFactor: 1,
    colorScheme: opts.dark ? 'dark' : 'light',
    reducedMotion: 'reduce', locale: 'pt-BR', timezoneId: 'America/Sao_Paulo'
  });
  if (!FONT) FONT = fontCSS();
  await c.addInitScript((css) => {
    const add = () => { const s = document.createElement('style'); s.textContent = css; (document.head || document.documentElement).appendChild(s); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add); else add();
  }, FONT);
  await c.route(/(fonts\.googleapis|fonts\.gstatic|www\.gstatic)\.com/, (r) => r.abort());
  if (opts.skipWelcome !== false) await c.addInitScript(SKIP_WELCOME);
  if (opts.local) {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')
      .replace(/<script id="app-config" type="application\/json">[\s\S]*?<\/script>/, '<script id="app-config" type="application/json">{}</script>');
    await c.route(BASE + 'local.html', (r) => r.fulfill({ contentType: 'text/html', body: html }));
    if (opts.state) {
      await c.addInitScript((st) => { if (!localStorage.getItem('qa-seeded')) { localStorage.setItem('desafio-projetos', st); localStorage.setItem('qa-seeded', '1'); } }, JSON.stringify(opts.state));
    }
  }
  return c;
}

function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function addDays(n) { const d = new Date(); d.setHours(12); d.setDate(d.getDate() + n); return d; }

// Problemas de layout: rolagem lateral, elementos fora da tela, texto cortado.
async function layoutCheck(page) {
  return page.evaluate(() => {
    const out = [];
    const W = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > W + 1) out.push('rolagem lateral: ' + document.documentElement.scrollWidth + ' > ' + W);
    const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    document.querySelectorAll('button, a, input, select, summary, label, p, span, h1, h2, h3, li').forEach((el) => {
      if (!vis(el)) return;
      if (el.closest('.tpl-box .chips, .sr-only, .mini:not(.show), .toast-wrap')) return;
      const r = el.getBoundingClientRect();
      if (r.right > W + 1 || r.left < -1) out.push('fora da tela: ' + el.tagName + '.' + el.className + ' "' + (el.innerText || el.value || '').slice(0, 40) + '" ' + Math.round(r.left) + '..' + Math.round(r.right));
      const cs = getComputedStyle(el);
      if ((cs.overflow === 'hidden' || cs.textOverflow === 'ellipsis') && el.scrollWidth > el.clientWidth + 1 && el.innerText) out.push('cortado: ' + el.tagName + '.' + el.className + ' "' + el.innerText.slice(0, 50) + '"');
    });
    // alvos de toque pequenos
    document.querySelectorAll('button, a[href], input:not([type=hidden]), select, summary, [role=button]').forEach((el) => {
      if (!vis(el)) return;
      if (el.closest('.sr-only, .mini:not(.show)')) return;
      const r = el.getBoundingClientRect();
      if ((r.width < 44 || r.height < 44) && !el.classList.contains('tile')) out.push('toque pequeno ' + Math.round(r.width) + 'x' + Math.round(r.height) + ': ' + el.tagName + (el.id ? '#' + el.id : '') + '.' + el.className + ' "' + (el.getAttribute('aria-label') || el.innerText || '').slice(0, 30) + '"');
    });
    return Array.from(new Set(out));
  });
}

// Textos visíveis: aspas retas, palavras em inglês, datas/valores fora do padrão.
async function textCheck(page) {
  return page.evaluate(() => {
    const out = [];
    const t = document.body.innerText + '\n' + Array.from(document.querySelectorAll('[aria-label],[title],[placeholder]')).map((e) => [e.getAttribute('aria-label'), e.getAttribute('title'), e.getAttribute('placeholder')].filter(Boolean).join('\n')).join('\n');
    t.split('\n').forEach((line) => {
      if (/"/.test(line)) out.push('aspas retas: ' + line);
      if (/\b(the|and|loading|error|cancel|save|delete|undefined|null|NaN|Infinity|object Object|share|email)\b/i.test(line) && !/e-mail/.test(line)) out.push('suspeito: ' + line);
      if (/R\$\s?\d+\.\d{2}\b(?!\d)/.test(line)) out.push('valor com ponto decimal: ' + line);
      if (/\b\d{4}-\d{2}-\d{2}\b/.test(line)) out.push('data ISO: ' + line);
      if (/\bR\$\d/.test(line)) out.push('R$ sem espaço: ' + line);
      if (/vocês dois|os dois\b/i.test(line)) out.push('vocês dois: ' + line);
      if (/\s{2,}\S/.test(line.trim())) out.push('espaço duplo: ' + line);
    });
    return Array.from(new Set(out));
  });
}

let AXE = null;
async function axe(page, extra) {
  if (!AXE) AXE = fs.readFileSync(path.join(TOOLS, 'axe-core/axe.min.js'), 'utf8');
  await page.addScriptTag({ content: AXE });
  return page.evaluate(async (ex) => {
    const r = await window.axe.run(document, { resultTypes: ['violations'], rules: Object.assign({}, ex || {}) });
    return r.violations.map((v) => v.id + ' (' + v.impact + '): ' + v.nodes.slice(0, 6).map((n) => n.target.join(' ') + (n.any[0] ? ' [' + n.any[0].message.slice(0, 120) + ']' : '')).join(' | '));
  }, extra);
}

module.exports = { PORT, PROJ, BASE, EMU_URL, ROOT, launch, ctx, ymd, addDays, layoutCheck, textCheck, axe };
