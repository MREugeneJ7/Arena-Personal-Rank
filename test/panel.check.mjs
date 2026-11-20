/* Prueba de humo de la interfaz: monta panel.html en jsdom y ejecuta panel.js
 * (solo desarrollo; no forma parte de la extensión) */
import fs from 'node:fs';
import { loadJsdom, jsdomHint } from './helpers/jsdom.mjs';
const jsdom = loadJsdom();
if (!jsdom) {
  console.log(jsdomHint + ' (saltado)');
  process.exit(0);
}
const { JSDOM } = jsdom;

const fx = JSON.parse(fs.readFileSync(new URL('./fixtures.json', import.meta.url)));
const html = fs.readFileSync(new URL('../panel.html', import.meta.url), 'utf8').replace(/<script[^>]*><\/script>/, '');

const dom = new JSDOM(html, { url: 'moz-extension://test/panel.html', pretendToBeVisual: true });
const { window } = dom;

for (const k of ['window', 'document', 'Event', 'CustomEvent', 'HTMLElement', 'Node', 'navigator', 'getComputedStyle']) {
  globalThis[k] = k === 'window' ? window : window[k];
}
globalThis.confirm = () => true;

const store = { 'apr.votes.v1': fx.votes, 'apr.settings.v1': { kFactor: 24, minVotes: 3, autoCapture: true, autoRender: false }, 'apr.pending.v1': { candidates: fx.candidates } };
globalThis.browser = {
  storage: {
    local: {
      async get(key) { return typeof key === 'string' ? { [key]: store[key] } : {}; },
      async set(obj) { Object.assign(store, obj); },
      async remove() {}
    },
    onChanged: { addListener() {} }
  },
  runtime: { sendMessage: async () => ({ ok: true }), getURL: (p) => 'moz-extension://test/' + p, openOptionsPage: async () => {} },
  tabs: { query: async () => [], create: async () => ({}) }
};

await import('../panel.js');
await new Promise((r) => setTimeout(r, 250));

const d = window.document;
const rows = d.querySelectorAll('#ranking .rank-row');
const kpis = d.querySelectorAll('#kpis .kpi');
const spark = d.querySelectorAll('#spark path');

const fail = [];
if (rows.length !== fx.votes.reduce((s, v) => s + (v.models || []).length, 0) - 0 && rows.length < 2) fail.push('no se pintó la clasificación');
if (kpis.length !== 4) fail.push('KPIs incompletos: ' + kpis.length);
if (!spark.length) fail.push('sin gráfico de evolución');

// interacción: seleccionar un modelo
rows[0]?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
await new Promise((r) => setTimeout(r, 60));
const detail = d.querySelector('#detail').textContent;
if (!/Ganados/.test(detail)) fail.push('el detalle del modelo no se pinta');

// pestañas
for (const tab of ['notas', 'espia', 'datos']) {
  d.querySelector(`#tabs button[data-tab="${tab}"]`).dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 60));
  if (d.querySelector(`#view-${tab}`).classList.contains('hidden')) fail.push('pestaña no visible: ' + tab);
}
const notes = d.querySelectorAll('#notesList .item').length;
const cands = d.querySelectorAll('#candidates .item').length;

console.log(JSON.stringify({
  rankingRows: rows.length, kpis: kpis.length, sparkPaths: spark.length,
  notas: notes, candidatos: cands, top: d.querySelector('#kpis .v')?.textContent
}, null, 1));
console.log(fail.length ? 'FALLOS: ' + fail.join(' | ') : 'UI OK');
process.exit(fail.length ? 1 : 0);
