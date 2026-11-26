/* Verifica captura en vivo y modo espía en chats nuevos SPA (sin SSR)
 * para los modos Chat, Search, Image y Video con nombres ocultos "Asistente A/B". */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { loadJsdom, jsdomHint } from './helpers/jsdom.mjs';

const jsdom = loadJsdom();
if (!jsdom) {
  console.log(jsdomHint + ' (test saltado)');
  process.exit(0);
}
const { JSDOM } = jsdom;

const dom = new JSDOM(`<!DOCTYPE html><html><body>
  <div data-message-author-role="user">a red apple</div>
  <div role="region" aria-roledescription="carousel">
    <div>
      <div role="group" aria-roledescription="slide">
        <div><div>Asistente A</div></div>
      </div>
      <div role="group" aria-roledescription="slide">
        <div><div>Asistente B</div></div>
      </div>
    </div>
  </div>
  <div id="votebar">
    <button type="button">A es mejor</button>
    <button type="button">Ambos son buenos</button>
    <button type="button">Ambos son malos</button>
    <button type="button">B es mejor</button>
  </div>
</body></html>`, {
  url: 'https://arena.ai/c/01a21792-e381-7016-a741-127e457da86b',
  runScripts: 'outside-only',
  pretendToBeVisual: true
});
const w = dom.window;

const saved = [];
const harvested = [];
w.browser = {
  runtime: {
    sendMessage: async (msg) => {
      if (msg.type === 'apr:capture') { saved.push(msg.payload); return { ok: true, added: 1 }; }
      if (msg.type === 'apr:harvest') { harvested.push(...(msg.payload || [])); return { ok: true }; }
      if (msg.type === 'apr:state') return { ok: true, enabled: true, onlyLive: true, total: saved.length, top: [] };
      if (msg.type === 'apr:resolveVote') return { ok: true, side: msg.side, models: [], winner: '', loser: '' };
      return { ok: true };
    },
    onMessage: { addListener() {} }
  },
  storage: {
    local: { async get() { return {}; }, async set() {}, async remove() {} },
    onChanged: { addListener() {} }
  }
};

// Simula Server Action POST al votar
w.fetch = async () => ({
  url: 'https://arena.ai/c/01a21792-e381-7016-a741-127e457da86b',
  headers: { get: () => 'text/x-component' },
  clone() { return this; },
  async text() { return '0:{"a":"$@1"}\n'; }
});

for (const k of ['window', 'document', 'Event', 'CustomEvent', 'HTMLElement', 'Node', 'navigator', 'getComputedStyle']) {
  globalThis[k] = k === 'window' ? w : w[k];
}
w.eval(fs.readFileSync(new URL('../lib/parse.js', import.meta.url), 'utf8'));
w.eval(fs.readFileSync(new URL('../sniffer.js', import.meta.url), 'utf8'));
w.eval(fs.readFileSync(new URL('../vote-observer.js', import.meta.url), 'utf8'));
w.eval(fs.readFileSync(new URL('../content.js', import.meta.url), 'utf8'));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(150);

// 1. Antes de votar, "Asistente A/B" NO debe guardarse
assert.equal(saved.length, 0, 'no debe guardar placeholders antes de votar');

// 2. Usuario pulsa "A es mejor" y se envía el Server Action
const btnA = [...w.document.querySelectorAll('button')].find((b) => /A es mejor/.test(b.textContent));
btnA.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));

await w.fetch('https://arena.ai/c/01a21792-e381-7016-a741-127e457da86b', {
  method: 'POST',
  body: JSON.stringify([{
    evaluationSessionId: '01a21792-e381-7016-a741-127e457da86b',
    modelAId: 'id-a',
    modelBId: 'id-b',
    value: 'model_a'
  }])
});

// Arena revela los modelos de imagen en el carrusel tras votar (nodos de texto en <div>)
const slides = w.document.querySelectorAll('[aria-roledescription="slide"]');
slides[0].querySelector('div > div').textContent = 'flux-2-dev';
slides[1].querySelector('div > div').textContent = 'uni-1.1';

await wait(1100);

assert.ok(saved.length >= 1, 'debe capturar el voto en vivo en chat nuevo SPA (modo image)');
assert.equal(saved[0].winner, 'flux-2-dev');
assert.equal(saved[0].loser, 'uni-1.1');
assert.equal(saved[0].prompt, 'a red apple');

// 3. Modo espía en chat nuevo SPA (apr-capture)
let records = null;
w.document.addEventListener('apr-records', (e) => { records = JSON.parse(e.detail); });
w.dispatchEvent(new w.Event('apr-capture'));
await wait(100);

assert.ok(records && records.recordCount >= 1, 'modo espía debe devolver el voto del chat nuevo SPA');
assert.equal(records.data[0].winner, 'flux-2-dev');

console.log('OK live-spa-modes:', saved[0].winner, '>', saved[0].loser, '| harvest:', records.recordCount);
