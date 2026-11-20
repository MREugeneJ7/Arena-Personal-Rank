/* Arena Personal Rank — utilidades compartidas de interfaz */

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const fmtDate = (ts) => {
  if (!ts) return '—';
  const d = new Date(ts);
  return d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' }) +
    ' · ' + d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
};

export const fmtDay = (ts) => (ts ? new Date(ts).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: '2-digit' }) : '—');

export const pct = (x) => (x == null ? '—' : Math.round(x * 100) + '%');

export const send = (msg) => {
  try { return browser.runtime.sendMessage(msg).catch(() => null); } catch (e) { return Promise.resolve(null); }
};

/* Solo http(s): evita que un JSON importado meta javascript: en un href */
export function safeUrl(u) {
  try {
    const url = new URL(String(u || ''));
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
  } catch (e) { return ''; }
}

export const isArenaUrl = (url) => /^https?:\/\/([^/]*\.)?arena\.ai\//i.test(String(url || ''));

export async function currentTab() {
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    return tab || null;
  } catch (e) { return null; }
}

export function openPanel() {
  return browser.tabs.create({ url: browser.runtime.getURL('panel.html') });
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

/* ---------- borradores (para no perder la nota si cierras el popup) ---------- */

const DRAFT_KEY = 'apr.draft.v1';

export async function saveDraft(draft) {
  try { await browser.storage.local.set({ [DRAFT_KEY]: draft }); } catch (e) { /* noop */ }
}

export async function loadDraft() {
  try {
    const r = await browser.storage.local.get(DRAFT_KEY);
    return r[DRAFT_KEY] || null;
  } catch (e) { return null; }
}

export async function clearDraft() {
  try { await browser.storage.local.remove(DRAFT_KEY); } catch (e) { /* noop */ }
}

/* ---------- lectura de ficheros (con respaldo para navegadores sin Blob.text) ---------- */

export function readFileText(file) {
  if (file && typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result || ''));
    fr.onerror = () => reject(fr.error || new Error('No se pudo leer el fichero'));
    fr.readAsText(file);
  });
}

/* ---------- descarga de ficheros ---------- */

export function download(name, text, mime = 'application/json') {
  const blob = new Blob([text], { type: mime + ';charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function toCSV(votes) {
  const cols = ['ts', 'fecha', 'task', 'winner', 'loser', 'models', 'taskType', 'reason', 'rationale', 'prompt', 'url', 'source'];
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
  const rows = votes.map((v) => [
    v.ts, new Date(v.ts).toISOString(), v.task, v.winner, v.loser,
    (v.models || []).map((m) => m.name).join(' / '),
    v.taskType, v.reason, v.rationale, v.prompt, v.url, v.source
  ].map(cell).join(','));
  return [cols.join(','), ...rows].join('\n');
}

/* ---------- fila de ranking reutilizable ---------- */

export function rankRow(m, i, opts = {}) {
  const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '';
  const active = opts.activeKey === m.key ? ' sel' : '';
  return `
    <div class="rank-row${active}" data-key="${esc(m.key)}">
      <span class="n">${medal || (i + 1)}</span>
      <span class="nm" title="${esc(m.name)}">${esc(m.name)}</span>
      <span class="el mono">${Math.round(m.rating)}</span>
      <span class="wr mono">${pct(m.winRate)}</span>
      <span class="bar"><i style="width:${m.bar}%"></i></span>
    </div>`;
}

export const APPS = {
  TASK_TYPES: [
    ['codigo', 'Código'], ['copy', 'Redacción / copy'], ['investigacion', 'Investigación'],
    ['diseno', 'Diseño / UI'], ['datos', 'Datos / análisis'], ['imagen', 'Imagen'],
    ['audio', 'Audio'], ['producto', 'Producto / estrategia'], ['otros', 'Otros']
  ],
  REASONS: [
    ['mejor_resultado', 'Mejor resultado final'], ['diseno', 'Mejor diseño / forma'],
    ['funciona', 'Funciona mejor en la práctica'], ['menos_correcciones', 'Necesitó menos correcciones'],
    ['mas_rapido', 'Más rápido'], ['mas_claro', 'Más claro / explica mejor'],
    ['preferencia', 'Gusto personal'], ['otro', 'Otro']
  ]
};

export function optionsHTML(pairs, selected) {
  return pairs.map(([v, l]) =>
    `<option value="${v}"${v === selected ? ' selected' : ''}>${esc(l)}</option>`).join('');
}
