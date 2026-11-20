/* Genera demo-arena-personal-rank.html: el panel real, con datos de ejemplo y un
 * mock de WebExtension, en un único fichero autocontenido (sin red, sin instalar).
 *
 *   node tools/build-demo.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// 1. empaquetar panel.js + libs en un solo script
const bundle = execFileSync('npx', ['--yes', 'esbuild@0.23.1', 'panel.js', '--bundle', '--format=iife',
  '--target=firefox128'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 24 });

// 2. datos de ejemplo
const data = read('test/fixtures.json');

// 3. mock de browser.*
const mock = `
<script>
const DEMO = window.__DEMO_DATA__;
const mem = new Map(Object.entries({
  'apr.votes.v1': DEMO.votes,
  'apr.settings.v1': { kFactor: 24, minVotes: 3, autoCapture: true, autoRender: true },
  'apr.pending.v1': { candidates: DEMO.candidates, lastScan: Date.now() - 86400000 }
}));
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
window.browser = {
  storage: {
    local: {
      async get(k) {
        if (typeof k === 'string') return { [k]: clone(mem.get(k)) };
        if (Array.isArray(k)) return Object.fromEntries(k.map((x) => [x, clone(mem.get(x))]));
        return Object.fromEntries([...mem].map(([a, b]) => [a, clone(b)]));
      },
      async set(o) { Object.entries(o).forEach(([k, v]) => mem.set(k, clone(v))); },
      async remove(k) { (Array.isArray(k) ? k : [k]).forEach((x) => mem.delete(x)); }
    },
    onChanged: { addListener() {} }
  },
  runtime: {
    async sendMessage(m) { if (m && m.type === 'apr:requestHarvest') { /* demo: nada que escanear */ } return { ok: true }; },
    getURL: (p) => p,
    async openOptionsPage() { alert('En la extensión real, esto abre los Ajustes.'); }
  },
  tabs: { async query() { return [{ id: 1, url: 'https://arena.ai/c/demo' }]; }, async create() {} }
};
</script>`;

const banner = `
<div style="background:#141a24;border-bottom:1px solid #232c3c;padding:8px 16px;font-size:11.5px;color:#a4b3c9;text-align:center">
  DEMO estática del panel · datos de ejemplo · nada se guarda · la extensión real vive en tu barra de Firefox
</div>`;

let html = read('panel.html')
  .replace('<link rel="stylesheet" href="ui.css">', `<style>\n${read('ui.css')}\n</style>`)
  .replace('<body class="panel">', '<body class="panel">' + banner)
  .replace('<script type="module" src="panel.js"></script>',
    `<script>window.__DEMO_DATA__ = ${data};</script>${mock}\n<script>\n${bundle}\n</script>`);

const outPath = path.join(root, '..', 'demo-arena-personal-rank.html');
fs.writeFileSync(outPath, html);
console.log('demo escrita:', outPath, Math.round(html.length / 1024) + ' KB');
