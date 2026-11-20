/* Empaqueta la extensión para AMO en dist/arena-personal-rank-<version>.zip
 *
 *   npm run package
 *
 * Excluye tests, tooling y borradores de la ficha (amo/) que no deben viajar
 * dentro del XPI. El ZIP resultante es lo que se sube a addons.mozilla.org.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
fs.mkdirSync(dist, { recursive: true });

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const version = manifest.version;
const out = path.join(dist, `arena-personal-rank-${version}.zip`);

if (fs.existsSync(out)) fs.rmSync(out);

const EXCLUDE = [
  'test/**', 'tools/**', 'amo/**', 'dist/**', 'node_modules/**', '.github/**',
  'icons/icon-512.png', 'package.json', 'package-lock.json', 'CHANGELOG.md',
  'web-ext-artifacts/**', '*.zip', '*.xpi', '*.log', '.DS_Store', '**/.DS_Store',
  '.git/**', '.gitignore'
];

const globs = fs.readdirSync(root, { withFileTypes: true })
  .map((e) => e.name)
  .filter((name) => !EXCLUDE.some((x) => x.replace('/**', '') === name));

execFileSync('zip', ['-r', '-X', out, ...globs, '-x', ...EXCLUDE, '--'], {
  cwd: root, stdio: 'inherit'
});

const size = (fs.statSync(out).size / 1024).toFixed(1);
console.log(`\n✔ ${path.relative(root, out)} (${size} KB) — versión ${version}`);
console.log('  Sube este ZIP en https://addons.mozilla.org/developers/addon/submit/');
