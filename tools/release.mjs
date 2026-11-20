/* Automatiza la publicación: sube la versión, empaqueta, comprueba y (opcional)
 * firma y sube a AMO.
 *
 *   npm run release -- patch              # 1.1.0 -> 1.1.1 (sin firmar)
 *   npm run release -- minor --sign       # 1.1.0 -> 1.2.0 y firmar en AMO
 *   npm run release -- 2.0.0 --tag        # versión concreta + commit y tag git
 *
 * Variables de entorno para firmar:
 *   AMO_JWT_ISSUER, AMO_JWT_SECRET, AMO_CHANNEL (unlisted | listed)
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const target = args.find((a) => !a.startsWith('--'));

if (flags.has('--help') || flags.has('-h')) {
  console.log(`
Uso: npm run release -- [major|minor|patch|X.Y.Z] [opciones]

  --sign     firma en AMO (requiere AMO_JWT_ISSUER y AMO_JWT_SECRET)
  --tag      commit + tag git vX.Y.Z (dispara el workflow de release)
  --help     esta ayuda

Ejemplos:
  npm run release -- patch
  npm run release -- minor --sign
  npm run release -- 2.0.0 --tag
`);
  process.exit(0);
}

const run = (cmd, cmdArgs = [], opts = {}) =>
  execFileSync(cmd, cmdArgs, { cwd: root, stdio: 'inherit', ...opts });

const log = (msg) => console.log(`\n\x1b[1m▸ ${msg}\x1b[0m`);

/* ---------- 1. calcular la nueva versión ---------- */

const manifestPath = path.join(root, 'manifest.json');
const pkgPath = path.join(root, 'package.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const current = manifest.version;
const [maj, min, pat] = current.split('.').map(Number);

let next;
switch (target) {
  case 'major': next = `${maj + 1}.0.0`; break;
  case 'minor': next = `${maj}.${min + 1}.0`; break;
  case 'patch':
  case undefined: next = `${maj}.${min}.${pat + 1}`; break;
  default:
    if (!/^\d+\.\d+\.\d+$/.test(target)) {
      console.error(`Versión no válida: ${target} (usa X.Y.Z, major, minor o patch)`);
      process.exit(1);
    }
    next = target;
}

if (next === current) {
  console.error('La versión nueva es igual a la actual.');
  process.exit(1);
}

/* ---------- 2. añadir entrada al CHANGELOG ---------- */

const changelogPath = path.join(root, 'CHANGELOG.md');
if (fs.existsSync(changelogPath)) {
  const cl = fs.readFileSync(changelogPath, 'utf8');
  if (!cl.includes(`## [${next}]`)) {
    const date = new Date().toISOString().slice(0, 10);
    const entry = `## [${next}] — ${date}\n\n- _(describe aquí los cambios)_\n\n`;
    const marker = cl.indexOf('\n## [');
    const updated = marker === -1
      ? cl + '\n' + entry
      : cl.slice(0, marker + 1) + entry + cl.slice(marker + 1);
    fs.writeFileSync(changelogPath, updated);
    console.log(`CHANGELOG.md: entrada ${next} añadida (edítala antes de publicar)`);
  }
}

/* ---------- 3. escribir versiones ---------- */

log(`Versión ${current} → ${next}`);

manifest.version = next;
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
pkg.version = next;
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');

/* ---------- 4. pruebas, lint y empaquetado ---------- */

log('Tests');
run('npm', ['test']);

log('Lint (web-ext)');
try {
  run('npx', ['web-ext', 'lint', '--source-dir', '.',
    '--ignore-files', 'test/**', 'tools/**', 'amo/**', 'dist/**', 'node_modules/**',
    '--output', 'json'], { stdio: 'pipe' });
} catch (e) {
  console.error('Lint con errores: revisa la salida de web-ext lint');
  process.exit(1);
}

log('Empaquetado');
run('npm', ['run', 'package']);

log('Comprobaciones de AMO');
try {
  run('node', ['tools/amo-checklist.mjs']);
} catch (e) {
  console.error('\nHay comprobaciones de AMO pendientes (normalmente el ID o el ZIP).');
  process.exit(1);
}

/* ---------- 5. firmar en AMO (opcional) ---------- */

if (flags.has('--sign')) {
  const key = process.env.AMO_JWT_ISSUER;
  const secret = process.env.AMO_JWT_SECRET;
  const channel = process.env.AMO_CHANNEL || 'unlisted';
  if (!key || !secret) {
    console.error('\nFaltan AMO_JWT_ISSUER / AMO_JWT_SECRET. No se firma.');
    process.exit(1);
  }
  log(`Firmando en AMO (canal: ${channel})`);
  run('npx', ['web-ext', 'sign',
    '--source-dir', '.',
    '--ignore-files', 'test/**', 'tools/**', 'amo/**', 'dist/**', 'node_modules/**',
    '--artifacts-dir', 'web-ext-artifacts',
    '--channel', channel,
    '--api-key', key,
    '--api-secret', secret,
    '--approval-timeout', '0']);
  console.log('\nFirma solicitada. Revisa web-ext-artifacts/ y el panel de AMO.');
}

/* ---------- 6. commit + tag (opcional) ---------- */

if (flags.has('--tag')) {
  log(`Commit y tag v${next}`);
  try {
    run('git', ['add', 'manifest.json', 'package.json', 'CHANGELOG.md']);
    run('git', ['commit', '-m', `chore(release): v${next}`]);
    run('git', ['tag', '-a', `v${next}`, '-m', `v${next}`]);
    console.log(`Hecho. Para publicar: git push && git push origin v${next}`);
    console.log('El tag dispara .github/workflows/release.yml');
  } catch (e) {
    console.error('No se pudo crear el commit/tag (¿repo limpio y git configurado?)');
  }
}

console.log(`\n✔ Versión ${next} lista en dist/.`);
