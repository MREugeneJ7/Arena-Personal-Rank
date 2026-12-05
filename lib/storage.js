/* Arena Personal Rank — capa de almacenamiento
 * Todo vive en browser.storage.local (nada sale de tu máquina).
 */
if (!globalThis.browser && globalThis.chrome) globalThis.browser = globalThis.chrome;

export const KEYS = {
  votes: 'apr.votes.v1',
  settings: 'apr.settings.v1',
  pending: 'apr.pending.v1',
  queue: 'apr.queue.v1',
  ui: 'apr.ui.v1'
};

export const DEFAULT_SETTINGS = {
  autoCapture: true,        // inyectar el sniffer al abrir pestañas de Arena
  autoRender: true,         // mostrar la tarjeta flotante con el top-3
  onlyLive: true,           // modo automático = solo votos emitidos AHORA (no historial)
  kFactor: 24,              // sensibilidad del Elo personal
  minVotes: 3,              // mínimo de votos para entrar en la clasificación
  autoCloseMs: 3000         // auto-cierre del aviso dentro de la página
};

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

export async function getVotes() {
  const r = await browser.storage.local.get(KEYS.votes);
  const v = r[KEYS.votes];
  return Array.isArray(v) ? v : [];
}

export async function setVotes(votes) {
  await browser.storage.local.set({ [KEYS.votes]: votes });
}

export async function getSettings() {
  const r = await browser.storage.local.get(KEYS.settings);
  return { ...DEFAULT_SETTINGS, ...(isObj(r[KEYS.settings]) ? r[KEYS.settings] : {}) };
}

export async function setSettings(patch) {
  const next = { ...(await getSettings()), ...patch };
  await browser.storage.local.set({ [KEYS.settings]: next });
  return next;
}

export async function getPending() {
  const r = await browser.storage.local.get(KEYS.pending);
  return isObj(r[KEYS.pending]) ? r[KEYS.pending] : {};
}

export async function setPending(obj) {
  await browser.storage.local.set({ [KEYS.pending]: obj });
}

export async function getUiPrefs() {
  const r = await browser.storage.local.get(KEYS.ui);
  return isObj(r[KEYS.ui]) ? r[KEYS.ui] : {};
}

export async function setUiPrefs(patch) {
  const next = { ...(await getUiPrefs()), ...patch };
  await browser.storage.local.set({ [KEYS.ui]: next });
  return next;
}

export function newId() {
  return 'v_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
}

/* ---------- la cola de escritura: el content script y la UI no compiten ---------- */

let chain = Promise.resolve();
export function mutate(fn) {
  const run = async () => {
    const votes = await getVotes();
    const result = await fn(votes);
    await setVotes(votes);
    return result;
  };
  chain = chain.then(run, run);
  return chain;
}

/* ---------- de mensaje crudo del content script a voto normalizado ---------- */

export const NOTE_MAX = 400;

function cleanText(s, max) {
  return String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function normalize(raw = {}) {
  const winner = raw.winner ?? raw.pick ?? null;
  const models = Array.isArray(raw.models) ? raw.models : [];
  const fromList =
    winner && (models.find((m) => m && m.id === winner) ||
               models.find((m) => m && (m.name === winner || m.slug === winner)))?.name;

  return {
    id: raw.id || newId(),
    ts: Number(raw.ts) || Date.now(),
    source: raw.source === 'import' ? 'import' : 'capture',
    task: cleanText(raw.task, 160) || 'Conversación sin contexto',
    prompt: cleanText(raw.prompt, 600),
    winner: cleanText(raw.winner ?? raw.pick, 80) || null,
    loser: cleanText(raw.loser, 80) || null,
    models: models
      .filter((m) => m && (m.name || m.id))
      .map((m) => ({
        id: cleanText(m.id ?? m.name, 80),
        name: cleanText(m.name ?? m.id, 80),
        position: m.position === 'a' || m.position === 'b' ? m.position : undefined
      })),
    taskType: cleanText(raw.taskType, 40) || 'otros',
    reason: cleanText(raw.reason, 40) || 'otro',
    rationale: cleanText(raw.rationale, NOTE_MAX),
    url: cleanText(raw.url, 400),
    note: cleanText(raw.note, 200) || (fromList ? 'capturado en vivo' : '')
  };
}

export function dedupeKey(v) {
  return [v.prompt || v.task, v.winner || '', v.loser || '', v.url || '']
    .join('|')
    .toLowerCase()
    .slice(0, 400);
}

/** Inserta votos evitando duplicados. Devuelve { added, skipped }. */
export async function addVotes(list) {
  const incoming = (Array.isArray(list) ? list : [list]).map(normalize).filter((v) => v.winner || v.rationale);
  if (!incoming.length) return { added: 0, skipped: 0 };
  return mutate((votes) => {
    const seen = new Set(votes.map(dedupeKey));
    let added = 0;
    let skipped = 0;
    for (const v of incoming) {
      const k = dedupeKey(v);
      if (seen.has(k)) {
        skipped++;
        continue;
      }
      seen.add(k);
      votes.push(v);
      added++;
    }
    votes.sort((a, b) => b.ts - a.ts);
    return { added, skipped };
  });
}

export async function patchVote(id, patch) {
  return mutate((votes) => {
    const v = votes.find((x) => x.id === id);
    if (!v) return null;
    if (patch.task !== undefined) v.task = cleanText(patch.task, 160);
    if (patch.winner !== undefined) v.winner = cleanText(patch.winner, 80);
    if (patch.loser !== undefined) v.loser = cleanText(patch.loser, 80);
    if (patch.taskType !== undefined) v.taskType = cleanText(patch.taskType, 40);
    if (patch.reason !== undefined) v.reason = cleanText(patch.reason, 40);
    if (patch.rationale !== undefined) v.rationale = cleanText(patch.rationale, NOTE_MAX);
    if (patch.note !== undefined) v.note = cleanText(patch.note, 200);
    return v;
  });
}

export async function deleteVote(id) {
  return mutate((votes) => {
    const i = votes.findIndex((x) => x.id === id);
    if (i >= 0) votes.splice(i, 1);
    return i >= 0;
  });
}

export async function replaceAll(votes) {
  const clean = (Array.isArray(votes) ? votes : []).map(normalize);
  await setVotes(clean.sort((a, b) => b.ts - a.ts));
  return clean.length;
}

export async function wipe() {
  await browser.storage.local.remove([KEYS.votes, KEYS.pending, KEYS.queue]);
}
