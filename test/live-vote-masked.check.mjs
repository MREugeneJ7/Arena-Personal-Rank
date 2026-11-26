/* Caso duro del modo código: los nombres YA revelados son "Opción A / Opción B"
 * (placeholders) y el nombre real del modelo solo llega por el feedback.
 *
 * Debe guardarse un voto con el nombre REAL, no con el placeholder.
 */
import fs from 'node:fs';
import { loadJsdom, jsdomHint } from './helpers/jsdom.mjs';

const jsdom = loadJsdom();
if (!jsdom) {
  console.log(jsdomHint + ' (test saltado)');
  process.exit(0);
}
const { JSDOM } = jsdom;

const votebar = fs.readFileSync(new URL('./fixtures-votebar-code.html', import.meta.url), 'utf8')
  .replace(/^.*<body>/s, '')
  .replace(/<\/body>.*$/s, '');

const dom = new JSDOM(`<!DOCTYPE html><html><body>${votebar}</body></html>`, {
  url: 'https://arena.ai/c/01a21754-8158-7e5d-94fc-ced4db5c0432',
  runScripts: 'outside-only',
  pretendToBeVisual: true
});
const w = dom.window;

const saved = [];
const store = new Map();
w.browser = {
  runtime: {
    sendMessage: async (msg) => {
      if (msg.type === 'apr:capture') { saved.push(msg.payload); return { ok: true, added: 1 }; }
      if (msg.type === 'apr:state') return { ok: true, enabled: true, onlyLive: true, total: 0, top: [] };
      return { ok: true };
    },
    onMessage: { addListener() {} }
  },
  storage: {
    local: {
      async get(k) { return typeof k === 'string' ? { [k]: store.get(k) } : {}; },
      async set(o) { Object.entries(o).forEach(([k, v]) => store.set(k, v)); },
      async remove(k) { (Array.isArray(k) ? k : [k]).forEach((x) => store.delete(x)); }
    },
    onChanged: { addListener() {} }
  }
};
// sin payload histórico: solo el DOM
Object.defineProperty(w.document.documentElement, 'outerHTML', {
  get: () => '<!DOCTYPE html><html><body>' + votebar + '</body></html>'
});
for (const k of ['window', 'document', 'Event', 'CustomEvent', 'HTMLElement', 'Node', 'navigator', 'getComputedStyle']) {
  globalThis[k] = k === 'window' ? w : w[k];
}
w.eval(fs.readFileSync(new URL('../lib/parse.js', import.meta.url), 'utf8'));
w.eval(fs.readFileSync(new URL('../sniffer.js', import.meta.url), 'utf8'));
w.eval(fs.readFileSync(new URL('../vote-observer.js', import.meta.url), 'utf8'));
w.eval(fs.readFileSync(new URL('../content.js', import.meta.url), 'utf8'));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(350);
const fails = [];

const aBtn = [...w.document.querySelectorAll('button')]
  .find((b) => (b.getAttribute('aria-label') || '') === 'A es mejor');
aBtn.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
await wait(120);

// Llega el feedback con el ganador ya resuelto y nombres reales
w.document.dispatchEvent(new w.CustomEvent('apr-live-feedback', {
  detail: JSON.stringify({
    winner: 'Opción A', // placeholder en el HTML
    loser: '',
    models: [{ id: 'A', name: 'Opción A', position: 'a' }, { id: 'B', name: 'Opción B', position: 'b' }],
    ts: Date.now()
  })
}));
await wait(200);

// Y después, la web revela el nombre real del lado A
w.document.dispatchEvent(new w.CustomEvent('apr-live-feedback', {
  detail: JSON.stringify({
    winner: 'claude-sonnet-4.5',
    loser: 'gpt-6-sol-max',
    models: [
      { id: 'A', name: 'claude-sonnet-4.5', position: 'a' },
      { id: 'B', name: 'gpt-6-sol-max', position: 'b' }
    ],
    ts: Date.now() + 1000
  })
}));
await wait(200);

const last = saved[saved.length - 1];
if (saved.length > 1) fails.push(`se guardaron ${saved.length} votos (debería ser 1, solo el resuelto)`);
if (!last) fails.push('no se guardó ningún voto');
else {
  if (/^Opción/.test(last.winner)) {
    fails.push(`se guardó el placeholder "${last.winner}" en vez del nombre real`);
  }
  if (last.winner !== 'claude-sonnet-4.5') fails.push(`ganador inesperado: ${last.winner}`);
}

console.log(JSON.stringify({ guardados: saved.map((v) => `${v.winner} > ${v.loser}`) }, null, 1));
console.log(fails.length ? 'FALLOS: ' + fails.join(' | ') : 'NOMBRES ENMASCARADOS OK');
process.exit(fails.length ? 1 : 0);
