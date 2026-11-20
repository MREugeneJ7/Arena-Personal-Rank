/* Humo de popup y ajustes */
import fs from 'node:fs';
import { loadJsdom, jsdomHint } from './helpers/jsdom.mjs';
const jsdom = loadJsdom();
if (!jsdom) {
  console.log(jsdomHint + ' (saltado)');
  process.exit(0);
}
const { JSDOM } = jsdom;
const fx = JSON.parse(fs.readFileSync(new URL('./fixtures.json', import.meta.url)));

const fails = [];
const store = {
  'apr.votes.v1': fx.votes,
  'apr.settings.v1': { kFactor: 24, minVotes: 3, autoCapture: true, autoRender: true },
  'apr.pending.v1': { candidates: fx.candidates }
};
const browserMock = {
  storage: {
    local: {
      async get(k) { return typeof k === 'string' ? { [k]: store[k] } : { ...store }; },
      async set(o) { Object.assign(store, o); },
      async remove(k) { (Array.isArray(k) ? k : [k]).forEach((x) => delete store[x]); }
    },
    onChanged: { addListener() {} }
  },
  runtime: { sendMessage: async () => ({ ok: true }), getURL: (p) => 'moz-extension://t/' + p, openOptionsPage: async () => {} },
  tabs: { query: async () => [{ id: 1, url: 'https://arena.ai/c/x' }], create: async () => ({}) }
};

async function mount(file, script, checks) {
  const html = fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8')
    .replace(/<script[^>]*><\/script>/, '');
  const dom = new JSDOM(html, { url: 'moz-extension://t/' + file, pretendToBeVisual: true });
  const { window } = dom;
  for (const k of ['window','document','Event','CustomEvent','HTMLElement','Node','navigator','getComputedStyle']) {
    globalThis[k] = k === 'window' ? window : window[k];
  }
  globalThis.browser = browserMock;
  globalThis.confirm = () => true;
  await import('../' + script + '?v=' + file);
  await new Promise((r) => setTimeout(r, 300));
  const out = checks(window.document);
  console.log(file, JSON.stringify(out));
  Object.entries(out).forEach(([k, v]) => { if (v === false || v === 0) fails.push(file + ': ' + k); });
  return window;
}

await mount('popup.html', 'popup.js', (d) => ({
  top3: d.querySelectorAll('#top3 .rank-row').length,
  tieneUltima: !d.querySelector('#matchCard').classList.contains('hidden'),
  selects: d.querySelectorAll('select option').length > 5,
  hint: !!d.querySelector('#hint').textContent
}));

await mount('options.html', 'options.js', (d) => ({
  kFactor: d.querySelector('#kFactor').value === '24',
  autoCapture: d.querySelector('#autoCapture').checked === true
}));

console.log(fails.length ? 'FALLOS: ' + fails.join(' | ') : 'VISTAS OK');
process.exit(fails.length ? 1 : 0);
