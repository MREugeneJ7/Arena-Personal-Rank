/* Modo automático = solo votos emitidos AHORA.
 * Simula el DOM real de Arena (botones data-perf-target="vote") y comprueba:
 *  1. Abrir una conversación antigua NO guarda nada (solo candidatos).
 *  2. Pulsar «B es mejor» SÍ guarda el voto en vivo, con el modelo correcto.
 */
import fs from 'node:fs';
import { loadJsdom, jsdomHint } from './helpers/jsdom.mjs';

const jsdom = loadJsdom();
if (!jsdom) {
  console.log(jsdomHint + ' (test saltado)');
  process.exit(0);
}
const { JSDOM } = jsdom;

const fixtureConv = JSON.parse(fs.readFileSync(new URL('./fixtures-conv.json', import.meta.url)));
const htmlFixture = fs.readFileSync(new URL('./fixtures-arena.html', import.meta.url), 'utf8');

// Barra de votación recortada de una página real de Arena (test/fixtures-votebar.html)
const REAL_VOTEBAR = fs.readFileSync(new URL('./fixtures-votebar.html', import.meta.url), 'utf8')
  .replace(/^.*<body>/, '')
  .replace(/<\/body>.*$/s, '');

const VOTE_BUTTONS = `
<div id="responses">
  <div data-participant-position="a" class="model-card">grok-4.7-xhigh</div>
  <div data-participant-position="b" class="model-card">gemini-3.8-flash</div>
</div>
<div id="votebar">
  <button type="button" data-perf-target="vote"><span>A es mejor</span></button>
  <button type="button" data-perf-target="vote"><span>Ambos son buenos</span></button>
  <button type="button" data-perf-target="vote"><span>Ambos son malos</span></button>
  <button type="button" data-perf-target="vote"><span>B es mejor</span></button>
</div>
<h3 class="real-marker">Barra real de Arena</h3>
${REAL_VOTEBAR}`;

const dom = new JSDOM(`<!DOCTYPE html><html><body>${VOTE_BUTTONS}</body></html>`, {
  url: 'https://arena.ai/c/01a1b310-a6d0-7a22-a59c-c362ee5fa37e',
  runScripts: 'outside-only',
  pretendToBeVisual: true
});
const w = dom.window;

// mensajes al background: registramos lo que se guarda
const saved = [];
const harvested = [];
let onlyLive = true;

w.browser = {
  runtime: {
    sendMessage: async (msg) => {
      if (msg.type === 'apr:capture') { saved.push(msg.payload); return { ok: true, added: 1 }; }
      if (msg.type === 'apr:harvest') { harvested.push(...(msg.payload || [])); return { ok: true }; }
      if (msg.type === 'apr:state') {
        return { ok: true, enabled: true, onlyLive, total: 0, top: [] };
      }
      if (msg.type === 'apr:resolveVote') {
        const dom2 = msg.dom || {};
        const models = [dom2.a, dom2.b].filter(Boolean).map((n) => ({ id: n, name: n }));
        const winner = msg.side === 'a' ? dom2.a : msg.side === 'b' ? dom2.b : '';
        const loser = msg.side === 'a' ? dom2.b : msg.side === 'b' ? dom2.a : '';
        return { ok: true, side: msg.side, models, winner, loser };
      }
      return { ok: true };
    },
    onMessage: { addListener() {} }
  },
  storage: {
    local: new Map(),
    onChanged: { addListener() {} }
  }
};
w.browser.storage.local = {
  async get(k) { return {}; },
  async set() {},
  async remove() {}
};

// jsdom re-serializa scripts: servimos el HTML real para la ruta del sniffer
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

// --- 1. abrir una conversación vieja no debe guardar nada ---
if (saved.length !== 0) fails.push(`al abrir el historial se guardaron ${saved.length} votos (debería ser 0)`);

// --- 2. pulsar «B es mejor» sí guarda ---
// Usamos la barra REAL de Arena (la del fixture), no la sintética
const realBar = w.document.querySelector('.real-marker').nextElementSibling;
const buttons = [...realBar.querySelectorAll('[data-perf-target="vote"]')];
console.log('botones reales detectados:', buttons.length,
  buttons.map((b) => (b.textContent || '').trim().replace(/\s+/g, ' ')).filter(Boolean));
const bButton = buttons.find((b) => /B es mejor/.test(b.textContent));
bButton.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
await wait(120);

// El sniffer anunciará el feedback del historial; el observador decide si es live
w.document.dispatchEvent(new w.CustomEvent('apr-live-feedback', {
  detail: JSON.stringify({
    winer: undefined,
    winner: 'gemini-3.8-flash',
    loser: 'grok-4.7-xhigh',
    models: [{ id: 'gemini-3.8-flash', name: 'gemini-3.8-flash' }, { id: 'grok-4.7-xhigh', name: 'grok-4.7-xhigh' }],
    prompt: 'x',
    ts: Date.now()
  })
}));
await wait(300);

const live = saved[saved.length - 1];
if (!live) fails.push('el clic en «B es mejor» no guardó ningún voto');
else {
  if (live.winner !== 'gemini-3.8-flash') fails.push(`ganador inesperado: ${live.winner}`);
  if (live.loser !== 'grok-4.7-xhigh') fails.push(`rival inesperado: ${live.loser}`);
}

// --- 3. el historial viejo acaba como candidato, no como voto ---
if (harvested.length === 0) fails.push('el historial no llegó al modo espía como candidato');

console.log(JSON.stringify({
  votosGuardados: saved.length,
  votos: saved.map((v) => `${v.winner} > ${v.loser}`),
  candidatosHistorial: harvested.length
}, null, 1));
console.log(fails.length ? 'FALLOS: ' + fails.join(' | ') : 'MODO EN VIVO OK');
process.exit(fails.length ? 1 : 0);
