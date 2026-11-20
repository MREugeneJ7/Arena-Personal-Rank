/* Carga jsdom desde node_modules si existe (npm install) o desde /tmp (sandbox).
 * Si no está, los tests de interfaz se saltan con un mensaje claro en vez de fallar. */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export function loadJsdom() {
  const candidates = ['jsdom', '/tmp/node_modules/jsdom'];
  for (const c of candidates) {
    try {
      const mod = require(c);
      if (mod && mod.JSDOM) return mod;
    } catch (e) { /* siguiente */ }
  }
  return null;
}

export const jsdomHint = 'jsdom no está instalado: ejecuta "npm install" para correr los tests de interfaz.';
