/* Flujo real del panel: subir un HTML de Arena -> candidatos -> importar */
import fs from 'node:fs';
import { loadJsdom, jsdomHint } from './helpers/jsdom.mjs';
const jsdom = loadJsdom();
if (!jsdom) {
  console.log(jsdomHint + ' (saltado)');
  process.exit(0);
}
const { JSDOM } = jsdom;

const htmlFixture = fs.readFileSync(new URL('./fixtures-arena.html', import.meta.url), 'utf8');
const pageHtml = fs.readFileSync(new URL('../panel.html', import.meta.url), 'utf8').replace(/<script[^>]*><\/script>/, '');
const dom = new JSDOM(pageHtml, { url: 'moz-extension://t/panel.html', pretendToBeVisual: true });
const { window } = dom;
for (const k of ['window','document','Event','CustomEvent','HTMLElement','Node','navigator','getComputedStyle','File','FileReader']) {
  globalThis[k] = k === 'window' ? window : window[k];
}
globalThis.confirm = () => true;

const store = { 'apr.settings.v1': { kFactor: 24, minVotes: 3 }, 'apr.pending.v1': { candidates: [] } };
globalThis.browser = {
  storage: {
    local: {
      async get(k) { return typeof k === 'string' ? { [k]: store[k] } : { ...store }; },
      async set(o) { Object.assign(store, o); },
      async remove(k) { (Array.isArray(k) ? k : [k]).forEach((x) => delete store[x]); }
    },
    onChanged: { addListener() {} }
  },
  runtime: { async sendMessage() { return { ok: true }; }, getURL: (p) => p, async openOptionsPage() {} },
  tabs: { async query() { return []; }, async create() {} }
};

await import('../panel.js');
await new Promise((r) => setTimeout(r, 200));
const d = window.document;

// pestaña espía
d.querySelector('#tabs button[data-tab="espia"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
await new Promise((r) => setTimeout(r, 80));

// simular el input file con el HTML de Arena
// jsdom 25 no implementa Blob.text(): el panel usa FileReader como respaldo.
// Simulamos un File con text() como el de Firefox.
const file = { name: 'Arena.html', size: htmlFixture.length, type: 'text/html',
  text: async () => htmlFixture };
const input = d.querySelector('#fileHtml');
Object.defineProperty(input, 'files', { value: [file], configurable: true });
input.dispatchEvent(new window.Event('change', { bubbles: true }));
await new Promise((r) => setTimeout(r, 600));

const candidatos = d.querySelectorAll('#candidates .item').length;
const info = d.querySelector('#htmlInfo').textContent;
console.log('candidatos tras subir HTML:', candidatos);
console.log('info:', info.trim());

// importar el primero
const btn = d.querySelector('#candidates [data-cact="import"]');
btn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
await new Promise((r) => setTimeout(r, 400));
const votes = (store['apr.votes.v1'] || []);
console.log('votos guardados:', votes.length, votes[0] && (votes[0].winner + ' > ' + votes[0].loser));

// volver a ranking
d.querySelector('#tabs button[data-tab="ranking"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
await new Promise((r) => setTimeout(r, 200));
const rows = d.querySelectorAll('#ranking .rank-row').length;
console.log('filas en el ranking:', rows);

const fail = [];
if (candidatos !== 2) fail.push('esperaba 2 candidatos');
if (votes.length !== 1) fail.push('el voto no se guardó');
if (!votes[0] || !votes[0].winner) fail.push('voto sin ganador');
if (rows < 2) fail.push('el ranking no se actualizó (' + rows + ' filas)');
console.log(fail.length ? 'FALLOS: ' + fail.join(' | ') : 'FLUJO HTML OK');
process.exit(fail.length ? 1 : 0);
