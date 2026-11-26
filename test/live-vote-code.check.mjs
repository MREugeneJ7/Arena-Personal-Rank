/* Modo CÓDIGO (webdev): los botones no llevan data-perf-target y los nombres
 * están enmascarados ("Opción A/B") hasta después de votar.
 *
 * Escenario real:
 *  1. Se abre una conversación vieja -> no debe guardarse nada.
 *  2. El usuario pulsa «B es mejor» (botón sin data-perf-target).
 *  3. Pasan varios segundos (cambio de vista) y entonces se revelan los modelos.
 *  4. El voto debe guardarse con el modelo correcto (lado B), aunque la ventana
 *     "en vivo" inicial ya haya expirado.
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
const htmlFixture = fs.readFileSync(new URL('./fixtures-arena.html', import.meta.url), 'utf8');

const dom = new JSDOM(`<!DOCTYPE html><html><body>${votebar}</body></html>`, {
  url: 'https://arena.ai/c/01a21754-8158-7e5d-94fc-ced4db5c0432',
  runScripts: 'outside-only',
  pretendToBeVisual: true
});
const w = dom.window;

const saved = [];
const harvested = [];
const store = new Map();

w.browser = {
  runtime: {
    sendMessage: async (msg) => {
      if (msg.type === 'apr:capture') { saved.push(msg.payload); return { ok: true, added: 1 }; }
      if (msg.type === 'apr:harvest') { harvested.push(...(msg.payload || [])); return { ok: true }; }
      if (msg.type === 'apr:state') return { ok: true, enabled: true, onlyLive: true, total: 0, top: [] };
      if (msg.type === 'apr:resolveVote') return { ok: true, side: msg.side, models: [], winner: '', loser: '' };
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

Object.defineProperty(w.document.documentElement, 'outerHTML', { get: () => htmlFixture });
for (const k of ['window', 'document', 'Event', 'CustomEvent', 'HTMLElement', 'Node', 'navigator', 'getComputedStyle']) {
  globalThis[k] = k === 'window' ? w : w[k];
}
w.eval(fs.readFileSync(new URL('../lib/parse.js', import.meta.url), 'utf8'));
w.eval(fs.readFileSync(new URL('../sniffer.js', import.meta.url), 'utf8'));
w.eval(fs.readFileSync(new URL('../vote-observer.js', import.meta.url), 'utf8'));
w.eval(fs.readFileSync(new URL('../content.js', import.meta.url), 'utf8'));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(400);
const fails = [];

// 1. abrir historial: nada guardado
if (saved.length !== 0) fails.push(`al abrir el historial se guardaron ${saved.length} votos`);

// 2. pulsar el botón real «B es mejor» (sin data-perf-target)
const bBtn = [...w.document.querySelectorAll('button')]
  .find((b) => (b.getAttribute('aria-label') || '') === 'B es mejor' || /^B es mejor/.test((b.textContent || '').trim()));
if (!bBtn) {
  fails.push('no se encontró el botón «B es mejor» en el fixture real de modo código');
} else {
  console.log('botón pulsado:', bBtn.getAttribute('aria-label') || bBtn.textContent.trim(),
    '| data-perf-target:', bBtn.getAttribute('data-perf-target'));
  bBtn.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await wait(150);
}

// el pending debe haberse guardado (nombres aún desconocidos)
const pending = store.get('apr.pendingVote');
if (!pending) fails.push('no se guardó el voto pendiente al pulsar (modo código)');
else if (pending.side !== 'b') fails.push(`lado pendiente incorrecto: ${pending.side}`);

// 3. pasa el tiempo: la ventana en vivo expira
await wait(50);

// 4. Arena revela los modelos -> llega el feedback con los nombres
w.document.dispatchEvent(new w.CustomEvent('apr-live-feedback', {
  detail: JSON.stringify({
    winner: '', // enmascarado: aún sin ganador explícito
    loser: '',
    models: [
      { id: 'A', name: 'claude-sonnet-4.5', position: 'a' },
      { id: 'B', name: 'gpt-6-sol-max', position: 'b' }
    ],
    prompt: 'juego de naves',
    ts: Date.now()
  })
}));
await wait(400);

const vote = saved[saved.length - 1];
if (!vote) fails.push('el voto de modo código NO se guardó tras revelarse los modelos');
else {
  if (vote.winner !== 'gpt-6-sol-max') fails.push(`ganador incorrecto: ${vote.winner} (esperado gpt-6-sol-max, lado B)`);
  if (vote.loser !== 'claude-sonnet-4.5') fails.push(`rival incorrecto: ${vote.loser}`);
}

// 5. el pending debe haberse limpiado
if (store.get('apr.pendingVote')) fails.push('el voto pendiente no se limpió después de resolverse');

// 6. el historial sigue yendo a candidatos, no a votos
if (harvested.length === 0) fails.push('el historial no llegó al modo espía');

console.log(JSON.stringify({
  votosGuardados: saved.length,
  votos: saved.map((v) => `${v.winner} > ${v.loser}`),
  pendingAlPulsar: pending ? pending.side : null,
  pendingFinal: store.get('apr.pendingVote') || null,
  candidatosHistorial: harvested.length
}, null, 1));
console.log(fails.length ? 'FALLOS: ' + fails.join(' | ') : 'MODO CÓDIGO OK');
process.exit(fails.length ? 1 : 0);
