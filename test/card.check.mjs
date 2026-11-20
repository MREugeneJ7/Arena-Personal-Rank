/* Tarjeta flotante: existe, se arrastra y la ✕ la cierra de verdad. */
import fs from 'node:fs';
import { loadJsdom, jsdomHint } from './helpers/jsdom.mjs';

const jsdom = loadJsdom();
if (!jsdom) {
  console.log(jsdomHint + ' (test saltado)');
  process.exit(0);
}
const { JSDOM } = jsdom;

const dom = new JSDOM('<!DOCTYPE html><html><body><div id="root"></div></body></html>', {
  url: 'https://arena.ai/c/x',
  runScripts: 'outside-only',
  pretendToBeVisual: true
});
const w = dom.window;

const store = new Map();
const msgLog = [];
w.browser = {
  runtime: {
    sendMessage: async (msg) => {
      msgLog.push(msg.type);
      if (msg.type === 'apr:state') {
        return {
          ok: true, enabled: true, onlyLive: true, total: 12,
          top: [{ key: 'a', name: 'claude-sonnet-4.5', rating: 1042, bar: 90, winRate: 0.7 },
                { key: 'b', name: 'gpt-5', rating: 1010, bar: 60, winRate: 0.5 },
                { key: 'c', name: 'grok-4', rating: 980, bar: 30, winRate: 0.4 }]
        };
      }
      return { ok: true };
    },
    onMessage: { addListener() {} }
  },
  storage: {
    local: {
      async get(k) {
        if (typeof k === 'string') return { [k]: store.get(k) };
        if (Array.isArray(k)) return Object.fromEntries(k.map((x) => [x, store.get(x)]));
        return Object.fromEntries(store);
      },
      async set(o) { Object.entries(o).forEach(([k, v]) => store.set(k, v)); },
      async remove(k) { (Array.isArray(k) ? k : [k]).forEach((x) => store.delete(x)); }
    },
    onChanged: { addListener() {} }
  }
};

for (const k of ['window', 'document', 'Event', 'CustomEvent', 'HTMLElement', 'Node', 'navigator', 'getComputedStyle']) {
  globalThis[k] = k === 'window' ? w : w[k];
}
w.eval(fs.readFileSync(new URL('../content.js', import.meta.url), 'utf8'));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(300);

const fails = [];
const host = w.document.getElementById('apr-host');
if (!host) fails.push('no se creó la tarjeta');
const root = host && host.shadowRoot;
const card = root && root.querySelector('.card');
if (!card) fails.push('no hay tarjeta en el shadow root');

// --- arrastre ---
const handle = root.querySelector('[data-drag]');
const before = { left: card.style.left, top: card.style.top };
const down = new w.Event('pointerdown', { bubbles: true, cancelable: true });
down.clientX = 100; down.clientY = 100; down.button = 0; down.pointerId = 1; down.pointerType = 'mouse';
handle.dispatchEvent(down);
const move = new w.Event('pointermove', { bubbles: true, cancelable: true });
move.clientX = 260; move.clientY = 220; move.pointerId = 1;
handle.dispatchEvent(move);
const up = new w.Event('pointerup', { bubbles: true, cancelable: true });
up.pointerId = 1;
handle.dispatchEvent(up);
await wait(60);

if (card.style.left === before.left && card.style.top === before.top) {
  fails.push('la tarjeta no se movió al arrastrar');
}
const savedPos = store.get('apr.cardPos');
if (!savedPos) fails.push('la posición no se guardó');
else if (savedPos.left === 0 && savedPos.top === 0) fails.push('se guardó una posición inútil (0,0)');

// --- la ✕ cierra ---
const closeBtn = root.querySelector('[data-act="close"]');
if (!closeBtn) fails.push('no hay botón de cerrar');
closeBtn.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
await wait(150);
if (!card.classList.contains('hidden')) fails.push('la ✕ no ocultó la tarjeta');
if (!store.get('apr.cardClosed')) fails.push('el cierre no se persistió');

// no debe reaparecer al refrescar
w.document.dispatchEvent(new w.CustomEvent('apr-live-vote', { detail: JSON.stringify({ phase: 'intent' }) }));
await wait(200);
if (!card.classList.contains('hidden')) fails.push('la tarjeta reapareció tras cerrarla');

// --- reactivar (como hace el popup) ---
await store.delete('apr.cardClosed');
w.browser.storage.local.set({});
store.delete('apr.cardClosed');
// el mensaje apr:showCard lo gestiona el background; aquí emulamos su efecto
store.delete('apr.cardClosed');

console.log(JSON.stringify({
  posicionInicial: before,
  posicionFinal: { left: card.style.left, top: card.style.top },
  guardada: store.get('apr.cardPos') || null,
  cerrada: card.classList.contains('hidden'),
  mensajes: [...new Set(msgLog)]
}, null, 1));
console.log(fails.length ? 'FALLOS: ' + fails.join(' | ') : 'TARJETA OK');
process.exit(fails.length ? 1 : 0);
