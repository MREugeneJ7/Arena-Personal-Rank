/* Comprobaciones automáticas antes de subir a AMO:  node tools/amo-checklist.mjs */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const m = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const g = m.browser_specific_settings?.gecko || {};
const checks = [];
const ok = (label, pass, hint = '') => checks.push({ label, pass, hint });

ok('manifest_version es 3', m.manifest_version === 3, 'AMO acepta MV2 y MV3, pero MV3 es lo recomendado');

const id = g.id || '';
ok('ID de add-on declarado', !!id, 'MV3 en AMO lo exige (browser_specific_settings.gecko.id)');
ok('ID no es el de ejemplo', !/cambia-este-id/i.test(id), `cambia "${id}" por uno tuyo y definitivo`);
ok('ID parece válido (email o GUID)',
  /^[^@\s]+@[^@\s]+$/.test(id) || /^\{[0-9a-f-]{36}\}$/i.test(id),
  'usa formato correo (nombre@dominio) o GUID ({...})');

const dcp = g.data_collection_permissions;
ok('data_collection_permissions presente', !!dcp,
  'obligatorio en extensiones nuevas desde 2025-11-03: { "required": ["none"] }');
ok('declara no recoger datos', !!dcp && Array.isArray(dcp.required) && dcp.required.includes('none'),
  'esta extensión no transmite nada: debe ser ["none"]');

ok('strict_min_version >= 140', parseFloat(g.strict_min_version) >= 140,
  'necesario para el consentimiento de datos integrado');
ok('gecko_android >= 142 (si está)', !m.browser_specific_settings?.gecko_android ||
  parseFloat(m.browser_specific_settings.gecko_android.strict_min_version) >= 142,
  'data_collection_permissions no existe en Android antes de 142');

ok('versión con formato X.Y.Z', /^\d+\.\d+\.\d+$/.test(m.version), `actual: ${m.version}`);
ok('versión sin ceros a la izquierda', !m.version.split('.').some((p) => /^0\d/.test(p)),
  'AMO rechaza "1.01.0"');

ok('sin <all_urls>', !JSON.stringify(m.host_permissions || []).includes('<all_urls>'),
  'reduce superficie de revisión');
ok('sin permiso "tabs"', !(m.permissions || []).includes('tabs'),
  'activeTab basta para lo que hace');
ok('host_permissions limitado a arena.ai',
  (m.host_permissions || []).every((h) => /arena\.ai/.test(h)),
  'la extensión solo debe tocar arena.ai');

for (const icon of ['icons/icon-48.png', 'icons/icon-96.png', 'icons/icon-128.png']) {
  ok(`icono ${icon}`, fs.existsSync(path.join(root, icon)), 'AMO pide 48/96/128');
}

for (const doc of ['amo/listing-es.md', 'amo/PRIVACY.md', 'amo/reviewer-notes.txt', 'amo/PUBLICAR-EN-AMO.md']) {
  ok(doc, fs.existsSync(path.join(root, doc)), 'material de publicación');
}

const distDir = path.join(root, 'dist');
const zips = fs.existsSync(distDir) ? fs.readdirSync(distDir).filter((f) => f.endsWith('.zip')) : [];
ok('ZIP empaquetado en dist/', zips.length > 0, 'ejecuta "npm run package"');
if (zips.length) {
  // comprobar de verdad el contenido del ZIP más reciente
  const zipPath = path.join(distDir, zips.sort().pop());
  let listing = '';
  try {
    listing = execFileSync('unzip', ['-Z1', zipPath], { encoding: 'utf8' });
  } catch (e) { listing = ''; }
  const files = listing.split('\n').filter(Boolean);
  ok('el ZIP no lleva test/ ni tools/ ni amo/',
    files.length > 0 && !files.some((f) => /^(test|tools|amo)\//.test(f)),
    'revisa las exclusiones de tools/package.mjs');
  ok('el ZIP no lleva package.json',
    !files.includes('package.json'),
    'package.json es solo para desarrollo: no debe viajar dentro');
  ok('el ZIP incluye manifest.json y lib/parse.js',
    files.includes('manifest.json') && files.includes('lib/parse.js'),
    'contenido incompleto');
}

const failed = checks.filter((c) => !c.pass);
for (const c of checks) {
  console.log(`${c.pass ? '✔' : '✖'} ${c.label}${c.pass ? '' : '\n     → ' + c.hint}`);
}
console.log(`\n${checks.length - failed.length}/${checks.length} comprobaciones OK`);
if (failed.length) {
  console.log('\nCorrige lo marcado con ✖ antes de subir a AMO.');
  process.exit(1);
}
console.log('Listo para subir: npm run package → addons.mozilla.org/developers/addon/submit/');
