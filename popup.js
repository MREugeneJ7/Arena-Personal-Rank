/* Arena Personal Rank — popup */
import { getVotes, getSettings, addVotes, getPending } from './lib/storage.js';
import { computeElo, summary } from './lib/stats.js';
import {
  esc, pct, optionsHTML, APPS, send, isArenaUrl, currentTab, openPanel,
  saveDraft, loadDraft, clearDraft, download, toCSV, rankRow, fmtDate
} from './lib/front.js';

const $ = (s) => document.querySelector(s);
let tab = null;
let live = null; // último voto detectado en la página, si la tarjeta lo vio

/* ---------- top 3 ---------- */

async function renderTop() {
  const [votes, settings] = await Promise.all([getVotes(), getSettings()]);
  const elo = computeElo(votes, { kFactor: settings.kFactor });
  const s = summary(votes, elo, settings.minVotes);
  const top = (s.podium.length ? s.podium : elo.models).slice(0, 3);

  $('#voteCount').textContent = `${votes.length} votos`;
  $('#subtitle').textContent = votes.length
    ? `Tu liga personal · ${elo.models.length} modelos · ${s.withNotes} con nota`
    : 'Sin votos todavía';

  $('#top3').innerHTML = top.length
    ? top.map((m, i) => rankRow(m, i)).join('')
    : `<div class="empty">Vota en arena.ai o registra uno a mano abajo.</div>`;

  const cand = (await getPending()).candidates || [];
  const pill = $('#syncPill');
  if (cand.length) {
    pill.className = 'pill warn';
    pill.textContent = `${cand.length} viejos`;
  } else {
    pill.className = 'pill ok';
    pill.textContent = tab && isArenaUrl(tab.url) ? 'en Arena' : 'listo';
  }

  await renderMatchCard(votes, elo);
}

function renderMatchCard(votes, elo) {
  const card = $('#matchCard');
  const last = votes[0];
  if (!last) { card.classList.add('hidden'); return; }
  const parts = [last.winner, last.loser].filter(Boolean).join(' vs ');
  const w = last.winner ? elo.byKey.get(String(last.winner).toLowerCase()) : null;
  card.classList.remove('hidden');
  card.innerHTML = `
    <div class="row"><h3 style="margin:0">Última decisión</h3><span class="sp" style="flex:1"></span>
      <span class="muted" style="font-size:10.5px">${fmtDate(last.ts)}</span></div>
    <div style="margin-top:4px;font-weight:600">${esc(parts || 'empate registrado')}</div>
    ${w ? `<div class="note">${esc(w.name)} → ${Math.round(w.rating)} Elo · ${pct(w.winRate)} win rate</div>` : ''}
    <div class="note" style="margin-top:2px">${esc(last.task || '')}${last.rationale ? ' · 📝 ' + esc(last.rationale.slice(0, 70)) : ''}</div>`;
}

/* ---------- arranque ---------- */

async function boot() {
  tab = await currentTab();
  $('#fTaskType').innerHTML = optionsHTML(APPS.TASK_TYPES, 'otros');
  $('#fReason').innerHTML = optionsHTML(APPS.REASONS, 'otro');

  const inArena = tab && isArenaUrl(tab.url);
  $('#hint').innerHTML = inArena
    ? 'Estás en arena.ai: la captura automática registra tus votos.'
    : 'No estás en arena.ai. Puedes registrar un voto a mano aquí mismo.';

  // borrador
  const draft = await loadDraft();
  if (draft) {
    $('#fWinner').value = draft.winner || '';
    $('#fLoser').value = draft.loser || '';
    $('#fTask').value = draft.task || '';
    $('#fRationale').value = draft.rationale || '';
    if (draft.taskType) $('#fTaskType').value = draft.taskType;
    if (draft.reason) $('#fReason').value = draft.reason;
  }

  ['#fWinner', '#fLoser', '#fTask', '#fRationale', '#fTaskType', '#fReason'].forEach((sel) => {
    $(sel).addEventListener('input', persistDraft);
    $(sel).addEventListener('change', persistDraft);
  });

  await renderTop();
}

let draftTimer = null;
function persistDraft() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    saveDraft({
      winner: $('#fWinner').value,
      loser: $('#fLoser').value,
      task: $('#fTask').value,
      rationale: $('#fRationale').value,
      taskType: $('#fTaskType').value,
      reason: $('#fReason').value
    });
  }, 250);
}

/* ---------- guardar voto manual ---------- */

async function saveVote() {
  const winner = $('#fWinner').value.trim();
  const rivals = $('#fLoser').value.split(',').map((s) => s.trim()).filter(Boolean);
  const rationale = $('#fRationale').value.trim();
  if (!winner && !rationale) {
    $('#fWinner').focus();
    $('#hint').textContent = 'Indica al menos el ganador (o una nota) para guardar.';
    return;
  }
  const btn = $('#btnSave');
  btn.disabled = true;
  const r = await addVotes([{
    winner,
    loser: rivals[0] || '',
    models: [winner, ...rivals].filter(Boolean).map((n) => ({ id: n, name: n })),
    task: $('#fTask').value.trim() || 'Conversación sin contexto',
    taskType: $('#fTaskType').value,
    reason: $('#fReason').value,
    rationale,
    url: tab && isArenaUrl(tab.url) ? tab.url : '',
    source: 'capture'
  }]);
  btn.disabled = false;
  if (r && r.added) {
    $('#hint').textContent = '✓ Guardado. El ranking ya está recalculado.';
    ['#fWinner', '#fLoser', '#fTask', '#fRationale'].forEach((s) => ($(s).value = ''));
    $('#fTaskType').value = 'otros';
    $('#fReason').value = 'otro';
    clearDraft();
    await renderTop();
  } else {
    $('#hint').textContent = 'Ese voto ya estaba registrado (duplicado).';
  }
}

/* ---------- eventos ---------- */

$('#btnSave').addEventListener('click', saveVote);
$('#fRationale').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) saveVote();
});

$('#btnPanel').addEventListener('click', () => { openPanel(); window.close(); });
$('#btnOptions').addEventListener('click', () => { browser.runtime.openOptionsPage(); window.close(); });
$('#btnSpy').addEventListener('click', async () => {
  await openPanel();
  window.close();
});
$('#btnExport').addEventListener('click', async () => {
  const votes = await getVotes();
  download(`arena-mis-votos-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(votes), 'text/csv');
  window.close();
});
$('#btnShowCard').addEventListener('click', async () => {
  await send({ type: 'apr:showCard' });
  $('#hint').textContent = 'Tarjeta flotante reactivada en las pestañas de Arena.';
});

$('#btnInject').addEventListener('click', async () => {
  const r = await send({ type: 'apr:injectCurrent' });
  $('#hint').textContent = r && r.ok
    ? 'Capturador inyectado en esta pestaña.'
    : (r && r.reason) || 'No se pudo inyectar aquí.';
});

boot();
