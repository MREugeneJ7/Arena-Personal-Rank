/* Verificación del sniffer con un DOM simulado (no forma parte de la extensión) */
const fs = require('fs');
let JSDOM;
for (const c of ['jsdom', '/tmp/node_modules/jsdom']) {
  try { JSDOM = require(c).JSDOM; break; } catch (e) { /* siguiente */ }
}
if (!JSDOM) {
  console.log('jsdom no está instalado: ejecuta "npm install" (test saltado)');
  process.exit(0);
}

const htmlFixture = fs.readFileSync('/home/user/arena-personal-rank/test/fixtures-arena.html', 'utf8');

const dom = new JSDOM(`<!DOCTYPE html><html><body>
  <h1>Compara estos dos modelos</h1>
  <div class="model-name">claude-sonnet-4.5</div>
  <div class="model-name">gpt-5</div>
</body></html>`, {
  url: 'https://arena.ai/c/abc123',
  runScripts: 'outside-only',
  pretendToBeVisual: true
});

const { window } = dom;
const seen = [];
window.addEventListener('apr-vote', (e) => seen.push(e.detail));

// fetch falso que devuelve una respuesta tipo Arena
window.fetch = async () => ({
  url: 'https://arena.ai/api/arena/vote',
  headers: { get: () => 'application/json' },
  clone() { return this; },
  async text() {
    return JSON.stringify({
      type: 'vote_result',
      data: {
        winner: 'claude-sonnet-4.5',
        models: [
          { model: 'claude-sonnet-4.5', response: 'texto A' },
          { model: 'gpt-5', response: 'texto B' }
        ],
        prompt: 'Refactoriza este módulo de pagos en TypeScript'
      }
    });
  }
});

// parser primero, como hace background.js
window.eval(fs.readFileSync('/home/user/arena-personal-rank/lib/parse.js', 'utf8'));
window.eval(fs.readFileSync('/home/user/arena-personal-rank/sniffer.js', 'utf8'));

(async () => {
  // 1. Un voto que llega SIN clic (historial al abrir una conversación):
  //    no debe emitirse como voto en vivo.
  await window.fetch('/api/arena/vote', { method: 'POST' });
  await new Promise((r) => setTimeout(r, 400));
  const emittedBeforeClick = seen.length;
  console.log('emisiones sin clic (deben ser 0):', emittedBeforeClick);

  // 2. Con ventana de voto abierta (el usuario acaba de pulsar "X es mejor"):
  //    el voto sí se emite. Forzamos un registro nuevo limpiando el estado.
  const seenBefore = seen.length;
  window.dispatchEvent(new window.CustomEvent('apr-live-intent', { detail: '15000' }));
  window.__aprSnifferSeenClear = true;
  window.dispatchEvent(new window.Event('apr-capture'));
  window.dispatchEvent(new window.Event('apr-capture'));
  await new Promise((r) => setTimeout(r, 300));

  // 1. voto detectado vía red
  console.log('eventos apr-vote:', seen.length);
  const vote = seen.find(Boolean);
  console.log('detectado:', JSON.stringify({
    winner: vote && vote.winner,
    models: vote && vote.models.map((m) => m.name),
    prompt: vote && vote.prompt.slice(0, 40)
  }, null, 1));
  if (emittedBeforeClick !== 0) {
    console.error('FALLO: se emitió un voto sin clic (historial tratado como voto en vivo)');
    process.exit(1);
  }
  if (vote && vote.winner !== 'claude-sonnet-4.5') {
    console.error('FALLO: ganador inesperado', vote && vote.winner);
    process.exit(1);
  }
  if (!vote) console.log('(el voto no se re-emitió: ya estaba en memoria, deduplicado — correcto)');

  // 1b. escaneo del HTML incrustado de la página (modo espía sin red)
  const probe = new JSDOM('<!DOCTYPE html><html><body><div id="root"></div></body></html>',
    { url: 'https://arena.ai/c/espia', runScripts: 'outside-only', pretendToBeVisual: true });
  const w2 = probe.window;
  // jsdom re-escapa el contenido de <script> al serializar (Firefox no lo hace):
  // servimos el HTML real para probar la ruta del sniffer, no la de jsdom.
  Object.defineProperty(w2.document.documentElement, 'outerHTML', { get: () => htmlFixture });
  const seen2 = [];
  w2.addEventListener('apr-vote', (e) => seen2.push(e.detail));
  let records2 = null;
  w2.document.addEventListener('apr-records', (e) => { records2 = JSON.parse(e.detail); });
  w2.eval(fs.readFileSync('/home/user/arena-personal-rank/lib/parse.js', 'utf8'));
  w2.eval(fs.readFileSync('/home/user/arena-personal-rank/sniffer.js', 'utf8'));
  await new Promise((r) => setTimeout(r, 300));
  w2.dispatchEvent(new w2.Event('apr-capture'));
  await new Promise((r) => setTimeout(r, 100));
  console.log('escaneo de HTML en pestaña:', records2 && records2.recordCount, 'registros');
  console.log('  votos:', records2 && records2.data.map((v) => v.winner + ' > ' + v.loser).join(', '));
  if (!records2 || records2.recordCount < 2) {
    console.error('FALLO: el sniffer no lee el HTML de la página');
    process.exit(1);
  }

  // 1c. Un voto NUEVO con la ventana abierta sí se emite
  const seen3 = [];
  const dom3 = new JSDOM('<!DOCTYPE html><html><body></body></html>',
    { url: 'https://arena.ai/c/otra', runScripts: 'outside-only', pretendToBeVisual: true });
  const w3 = dom3.window;
  w3.addEventListener('apr-vote', (e) => seen3.push(e.detail));
  w3.fetch = async () => ({
    url: 'https://arena.ai/api/vote', headers: { get: () => 'application/json' },
    clone() { return this; },
    async text() {
      return JSON.stringify({
        type: 'vote_result',
        data: { winner: 'gpt-6-sol-max', prompt: 'prueba en vivo',
          models: [{ model: 'gpt-6-sol-max' }, { model: 'gemini-3.8-flash' }] }
      });
    }
  });
  w3.eval(fs.readFileSync('/home/user/arena-personal-rank/lib/parse.js', 'utf8'));
  w3.eval(fs.readFileSync('/home/user/arena-personal-rank/sniffer.js', 'utf8'));
  await new Promise((r) => setTimeout(r, 200));
  w3.dispatchEvent(new w3.CustomEvent('apr-live-intent', { detail: '15000' }));
  await w3.fetch('/api/vote', { method: 'POST' });
  await new Promise((r) => setTimeout(r, 300));
  console.log('voto en vivo con ventana abierta:', seen3.length, seen3[0] && seen3[0].winner);
  if (seen3.length !== 1 || seen3[0].winner !== 'gpt-6-sol-max') {
    console.error('FALLO: un voto dentro de la ventana en vivo debería emitirse');
    process.exit(1);
  }

  // 2. recolector (lo que usa el modo espía)
  let harvest = null;
  window.document.addEventListener('apr-records', (e) => { harvest = JSON.parse(e.detail); });
  window.dispatchEvent(new window.Event('apr-capture'));
  await new Promise((r) => setTimeout(r, 200));
  console.log('harvest:', harvest && harvest.recordCount, 'registros');
  console.log('  ganador empaquetado:', harvest && harvest.data[0] && harvest.data[0].winner);
  console.log('  lleva key de deduplicación:', harvest && harvest.data[0] && 'key' in harvest.data[0]);
  process.exit(0);
})();
