/* Empaqueta la extensión para Chrome MV3 en dist/chrome/ (cargar descomprimida en chrome://extensions)
 *
 *   npm run package:chrome
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const outDir = path.join(root, 'dist', 'chrome');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const EXCLUDE = new Set([
  'test', 'tools', 'amo', 'dist', 'node_modules', '.github',
  'package.json', 'package-lock.json', 'CHANGELOG.md',
  'web-ext-artifacts', '.git', '.gitignore'
]);

function copyRecursive(src, dst) {
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const e of entries) {
    if (EXCLUDE.has(e.name) || e.name.endsWith('.zip') || e.name.endsWith('.xpi')) continue;
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isDirectory()) {
      fs.mkdirSync(d, { recursive: true });
      copyRecursive(s, d);
    } else {
      fs.copyFileSync(s, d);
    }
  }
}

copyRecursive(root, outDir);

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
delete manifest.browser_specific_settings;
manifest.background = { service_worker: 'background.js', type: 'module' };
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

console.log(`✔ dist/chrome/ listo para cargar en chrome://extensions (versión ${manifest.version})`);
