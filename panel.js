/* Arena Personal Rank — panel lateral */
import { getVotes, getSettings, getPending, setPending, addVotes, patchVote, deleteVote, replaceAll, wipe, newId } from './lib/storage.js';
import { computeElo, summary, headToHead, matrix, ratingTimeline, breakdowns, taskLabel, reasonLabel, participants, buildPrefixGroups, compressVotes } from './lib/stats.js';
import { esc, fmtDate, fmtDay, pct, download, toCSV, rankRow, optionsHTML, APPS, send, safeUrl, copyText, readFileText } from './lib/front.js';
import './lib/parse.js';

const $ = (s) => document.querySelector(s);
const state = {
  votes: [],
  settings: null,
  pending: { candidates: [] },
  elo: null,
  filters: { task: '', reason: '', q: '' },
  noteFilters: { task: '', q: '', sort: 'recent' },
  selected: null,
  tab: 'ranking',
  compress: { enabled: false, expanded: new Set(), grouping: null }
};

const PALETTE = ['#7c5cff', '#22d3a6', '#f0b429', '#f2555a', '#38bdf8', '#e879f9'];

/* ---------- carga ---------- */

async function load() {
  state.votes = await getVotes();
  state.settings = await getSettings();
  state.pending = await getPending();
  recompute();
  renderAll();
}

function activeVotes() {
  const filtered = filteredVotes();
  if (!state.compress.enabled || !state.compress.grouping) return filtered;
  return compressVotes(filtered, state.compress.grouping.groupOf);
}

function recompute() {
  const filtered = filteredVotes();
  if (state.compress.enabled) {
    const allNames = [];
    filtered.forEach((v) => participants(v).forEach((p) => allNames.push(p.name)));
    state.compress.grouping = buildPrefixGroups(allNames, [...state.compress.expanded]);
    state.elo = computeElo(compressVotes(filtered, state.compress.grouping.groupOf), { kFactor: state.settings.kFactor });
  } else {
    state.compress.grouping = null;
    state.elo = computeElo(filtered, { kFactor: state.settings.kFactor });
  }
}

function filteredVotes() {
  const { task, reason, q } = state.filters;
  const needle = q.trim().toLowerCase();
  return state.votes.filter((v) => {
    if (task && v.taskType !== task) return false;
    if (reason && v.reason !== reason) return false;
    if (needle) {
      const hay = [v.task, v.prompt, v.rationale, v.winner, v.loser, (v.models || []).map((m) => m.name).join(' ')]
        .join(' ').toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });
}

/* ---------- render ---------- */

function renderAll() {
  renderStatus();
  renderKpis();
  renderRanking();
  renderSpark();
  renderDetail();
  renderNotes();
  renderCandidates();
  renderDiag();
}

function renderStatus() {
  const pill = $('#statusPill');
  const cand = (state.pending.candidates || []).length;
  if (cand) {
    pill.className = 'pill warn';
    pill.textContent = `${cand} por importar`;
  } else {
    pill.className = 'pill ok';
    pill.textContent = `${state.votes.length} votos`;
  }
  $('#kLabel').textContent = state.settings.kFactor;
}

function renderKpis() {
  const s = summary(state.votes, state.elo, state.settings.minVotes);
  const top = s.top;
  const cards = [
    ['Votos registrados', s.votes],
    ['Modelos medidos', s.models],
    ['Con nota de por qué', s.withNotes],
    ['Tu nº1', top ? esc(top.name) : '—', top ? Math.round(top.rating) + ' Elo' : 'sin datos']
  ];
  $('#kpis').innerHTML = cards.map(([k, v, sub]) => `
    <div class="kpi">
      <div class="v" style="${String(v).length > 12 ? 'font-size:14px' : ''}">${v}</div>
      <div class="k">${k}</div>
      ${sub ? `<div class="note mono">${sub}</div>` : ''}
    </div>`).join('');
}

function renderRanking() {
  const models = state.elo.models;
  const min = state.settings.minVotes;
  const qualified = models.filter((m) => m.matches >= min);
  const rest = models.filter((m) => m.matches < min);
  const box = $('#ranking');
  $('#rankCount').textContent =
    `${qualified.length} modelos con ≥${min} votos · ${state.elo.matches.length} enfrentamientos`;

  if (!models.length) {
    box.innerHTML = `<div class="empty">
      Aún no hay votos.<br>Vota en arena.ai con la extensión activa, o añade uno a mano en <b>Notas</b>.
    </div>`;
    return;
  }
  const grouping = state.compress.enabled ? state.compress.grouping : null;
  const rows = (list, offset = 0) => list.map((m, i) => {
    let html = rankRow(m, i + offset, { activeKey: state.selected });
    if (grouping && grouping.canSplit(m.name)) {
      const p = grouping.prefixOf(m.name);
      const members = grouping.membersOf(m.name);
      html = html.replace(
        `<span class="el mono">`,
        `<button class="btn sm ghost" data-split="${esc(p)}" title="Subdividir: ${esc(members.join(', '))}" style="padding:1px 6px;font-size:10.5px;margin-right:4px">+ Subdividir</button><span class="el mono">`
      );
    }
    return html;
  }).join('');
  box.innerHTML = `
    ${qualified.length ? rows(qualified) : ''}
    ${rest.length ? `
      <div class="hr"></div>
      <div class="note" style="padding:4px 8px">Aún con pocos votos (no entran al podio hasta ${min}):</div>
      ${rows(rest, qualified.length)}` : ''}`;

  box.querySelectorAll('[data-split]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.compress.expanded.add(btn.dataset.split);
      recompute();
      renderKpis();
      renderRanking();
      renderSpark();
      renderDetail();
    });
  });

  box.querySelectorAll('.rank-row').forEach((el) => {
    el.addEventListener('click', () => {
      state.selected = el.dataset.key;
      renderRanking();
      renderDetail();
    });
  });
}

function renderSpark() {
  const models = state.elo.models.slice(0, 6);
  const { series } = ratingTimeline(models, 70);
  const svg = $('#spark');
  const legend = $('#sparkLegend');
  const all = series.flat();
  if (!all.length) {
    svg.innerHTML = '';
    legend.innerHTML = '<span class="muted">Sin datos todavía.</span>';
    return;
  }
  const xs = all.map((p) => p.x);
  const ys = all.map((p) => p.y);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs) || x0 + 1;
  const y0 = Math.min(...ys) - 20;
  const y1 = Math.max(...ys) + 20;
  const X = (x) => 4 + ((x - x0) / (x1 - x0 || 1)) * 312;
  const Y = (y) => 86 - ((y - y0) / (y1 - y0 || 1)) * 82;

  svg.innerHTML = `
    <line x1="0" y1="${Y(1000)}" x2="320" y2="${Y(1000)}" stroke="#25303f" stroke-dasharray="3 3"/>
    ${series.map((pts, i) => {
      if (pts.length < 2) return '';
      const d = pts.map((p, j) => `${j ? 'L' : 'M'}${X(p.x).toFixed(1)} ${Y(p.y).toFixed(1)}`).join(' ');
      return `<path d="${d}" fill="none" stroke="${PALETTE[i % PALETTE.length]}" stroke-width="1.6" stroke-linejoin="round"/>`;
    }).join('')}`;

  legend.innerHTML = models.map((m, i) =>
    `<span><i style="background:${PALETTE[i % PALETTE.length]}"></i>${esc(m.name.length > 18 ? m.name.slice(0, 17) + '…' : m.name)}</span>`
  ).join('');
}

function renderDetail() {
  const box = $('#detail');
  const m = state.selected ? state.elo.byKey.get(state.selected) : null;
  if (!m) {
    box.innerHTML = '<div class="empty">Elige un modelo en la clasificación.</div>';
    return;
  }
  const votes = activeVotes().filter((v) => {
    const names = [v.winner, v.loser, ...(v.models || []).map((x) => x.name)].map((x) => String(x || '').toLowerCase());
    return names.includes(m.key);
  });
  const groupMembers = state.compress.enabled && state.compress.grouping
    ? state.compress.grouping.membersOf(m.name)
    : [];
  const bd = breakdowns(votes);
  const myReasons = new Map();
  votes.forEach((v) => {
    if (String(v.winner || '').toLowerCase() !== m.key) return;
    const k = v.reason || 'otro';
    myReasons.set(k, (myReasons.get(k) || 0) + 1);
  });
  const h2h = headToHead(votes).slice(0, 6);

  box.innerHTML = `
    <div class="row"><h2 title="${esc(m.name)}">${esc(m.name)}</h2><span class="sp"></span>
      <span class="pill ok mono">${Math.round(m.rating)} Elo</span></div>
    ${groupMembers.length > 1 ? `<div class="note" style="margin-top:4px">Grupo: ${esc(groupMembers.join(', '))}</div>` : ''}
    <div class="grid g3" style="margin-top:10px">
      <div class="kpi"><div class="v">${m.wins}</div><div class="k">Ganados</div></div>
      <div class="kpi"><div class="v">${m.losses}</div><div class="k">Perdidos</div></div>
      <div class="kpi"><div class="v">${pct(m.winRate)}</div><div class="k">Win rate</div></div>
    </div>
    <div class="hr"></div>
    <h3>Por qué lo eliges</h3>
    ${myReasons.size ? `<div class="note" style="margin-top:4px">${
      [...myReasons.entries()].sort((a, b) => b[1] - a[1])
        .map(([k, n]) => `<span class="tag" style="margin:2px 4px 0 0">${esc(reasonLabel(k))} · ${n}</span>`).join('')
    }</div>` : '<div class="note">Aún sin notas de motivo.</div>'}
    <div class="hr"></div>
    <h3>Para qué tareas gana</h3>
    ${bd.byTask.length ? `<div class="note" style="margin-top:4px">${
      bd.byTask.slice(0, 5).map((t) => {
        const mine = t.top.find((x) => x.key === m.key);
        return `<span class="tag" style="margin:2px 4px 0 0">${esc(t.label)}${mine ? ' ✓' + mine.n : ''}</span>`;
      }).join('')
    }</div>` : '<div class="note">Sin datos.</div>'}
    <div class="hr"></div>
    <h3>Head-to-head reciente</h3>
    ${h2h.length ? `<table style="margin-top:4px"><tbody>${
      h2h.map((r) => {
        const iAmA = r.a.key === m.key;
        const rival = iAmA ? r.b.name : r.a.name;
        const mine = iAmA ? r.aWins : r.bWins;
        const theirs = iAmA ? r.bWins : r.aWins;
        return `<tr><td>${esc(rival)}</td><td class="num mono"><span class="hl">${mine}</span>–${theirs}</td></tr>`;
      }).join('')
    }</tbody></table>` : '<div class="note">Sin duelos directos.</div>'}
    <div class="hr"></div>
    <div class="note">Primer voto: ${fmtDay(m.firstTs)} · Último: ${fmtDay(m.lastTs)}</div>`;
}

function renderNotes() {
  const box = $('#notesList');
  const { task, q, sort } = state.noteFilters;
  let votes = state.votes.filter((v) => {
    if (task && v.taskType !== task) return false;
    if (q && !`${v.task} ${v.prompt} ${v.rationale} ${v.winner} ${v.loser}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (sort === 'noted' && !v.rationale) return false;
    return true;
  }).sort((a, b) => (sort === 'old' ? a.ts - b.ts : b.ts - a.ts));

  const total = votes.length;
  const shown = votes.slice(0, 80);

  if (!total) {
    box.innerHTML = `<div class="card"><div class="empty">Sin decisiones que coincidan.</div></div>`;
    return;
  }

  box.innerHTML = shown.map((v) => itemHTML(v)).join('') +
    (total > shown.length ? `<div class="note" style="text-align:center">Mostrando 80 de ${total}. Filtra para ver el resto.</div>` : '');

  box.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id;
      const act = btn.dataset.action;
      if (act === 'save') {
        const item = box.querySelector(`[data-item="${id}"]`);
        const val = (sel) => item.querySelector(sel)?.value ?? '';
        await patchVote(id, {
          winner: val('[data-f="winner"]'),
          loser: val('[data-f="loser"]'),
          task: val('[data-f="task"]') || 'Conversación sin contexto',
          taskType: val('[data-f="taskType"]'),
          reason: val('[data-f="reason"]'),
          rationale: val('[data-f="rationale"]')
        });
        toast('Guardado');
      } else if (act === 'delete') {
        if (!confirm('¿Borrar esta decisión?')) return;
        await deleteVote(id);
        toast('Borrada');
      } else if (act === 'toggle') {
        const body = box.querySelector(`[data-body="${id}"]`);
        const isHidden = body.classList.toggle('hidden');
        btn.textContent = isHidden ? 'Editar' : 'Cerrar';
      }
    });
  });
}

function itemHTML(v) {
  const models = (v.models || []).map((m) => m.name);
  const rivals = models.filter((m) => m.toLowerCase() !== String(v.winner || '').toLowerCase());
  return `
  <div class="item" data-item="${v.id}">
    <div class="h">
      <span class="tag ${v.winner ? 'win' : 'lose'}">${esc(v.winner || 'empate')}</span>
      ${rivals.length ? `<span class="muted">vs</span><span class="tag lose">${esc(rivals.join(' · '))}</span>` : ''}
      <span class="sp" style="flex:1"></span>
      <span class="muted" style="font-size:10.5px">${fmtDate(v.ts)}</span>
    </div>
    <div class="t" style="margin-top:6px">${esc(v.task)}</div>
    ${v.prompt ? `<div class="q">“${esc(v.prompt)}”</div>` : ''}
    <div class="h" style="margin-top:6px">
      <span class="tag">${esc(taskLabel(v.taskType))}</span>
      <span class="tag">${esc(reasonLabel(v.reason))}</span>
      ${v.source === 'import' ? '<span class="tag">importado</span>' : ''}
    </div>
    ${v.rationale ? `<div class="note" style="margin-top:6px;color:var(--tx2)">📝 ${esc(v.rationale)}</div>` : ''}
    <div class="actions">
      <button class="btn sm" data-action="toggle" data-id="${v.id}">Editar</button>
      <button class="btn sm danger" data-action="delete" data-id="${v.id}">Borrar</button>
      ${safeUrl(v.url) ? `<a class="btn sm ghost" href="${esc(safeUrl(v.url))}" target="_blank" rel="noreferrer noopener">Abrir en Arena</a>` : ''}
    </div>
    <div class="hidden" data-body="${v.id}" style="margin-top:6px">
      <div class="grid g2">
        <div class="field"><label class="f">Ganó</label><input type="text" data-f="winner" value="${esc(v.winner)}"></div>
        <div class="field"><label class="f">Perdió / rival</label><input type="text" data-f="loser" value="${esc(v.loser)}"></div>
      </div>
      <div class="field"><label class="f">Tarea</label><input type="text" data-f="task" value="${esc(v.task)}"></div>
      <div class="grid g2">
        <div class="field"><label class="f">Para qué</label><select data-f="taskType">${optionsHTML(APPS.TASK_TYPES, v.taskType)}</select></div>
        <div class="field"><label class="f">Por qué</label><select data-f="reason">${optionsHTML(APPS.REASONS, v.reason)}</select></div>
      </div>
      <div class="field"><label class="f">Nota</label><textarea data-f="rationale" maxlength="400">${esc(v.rationale)}</textarea></div>
      <div class="actions"><button class="btn primary sm" data-action="save" data-id="${v.id}">Guardar cambios</button></div>
    </div>
  </div>`;
}

function renderCandidates() {
  const box = $('#candidates');
  const cands = state.pending.candidates || [];
  $('#scanInfo').textContent = state.pending.lastScan
    ? `Último escaneo: ${fmtDate(state.pending.lastScan)}`
    : 'Aún no has escaneado.';

  if (!cands.length) {
    box.innerHTML = `<div class="card"><div class="empty">
      No hay candidatos.<br>
      Abre o recarga una pestaña de arena.ai (con tu historial visible) y pulsa <b>Escanear</b>.
    </div></div>`;
    return;
  }

  const isOpaque = (s) => window.APRParse && window.APRParse.isOpaqueId && window.APRParse.isOpaqueId(s);
  const cleanCands = cands.filter((c) => c.winner || (c.models || []).filter((m) => m && m.name && !isOpaque(m.name)).length >= 2);
  box.innerHTML = cleanCands.slice(0, 60).map((c) => {
    const names = (c.models || []).map((m) => m.name).filter((n) => n && !isOpaque(n));
    const tagText = c.winner
      || (String(c.rawType || '').includes('ambos_malos') ? 'ambos malos (empate)'
        : String(c.rawType || '').includes('empate') ? 'empate (ambos buenos)'
        : 'sin ganador detectado');
    return `
    <div class="item" data-cand="${c.id}">
      <div class="h">
        <span class="tag ${c.winner ? 'win' : ''}">${esc(tagText)}</span>
        ${c.unresolved ? '<span class="tag" title="La captura llegó incompleta: escribe el ganador o descártalo">incompleto</span>' : ''}
        ${names.length ? `<span class="muted">de ${esc(names.slice(0, 4).join(' · '))}</span>` : ''}
        <span style="flex:1"></span>
        <span class="muted" style="font-size:10.5px">${fmtDate(c.ts)}</span>
      </div>
      ${c.prompt ? `<div class="q">“${esc(c.prompt)}”</div>` : ''}
      <div class="grid g2" style="margin-top:8px">
        <div class="field"><label class="f">Ganador</label><input type="text" data-cf="winner" value="${esc(c.winner)}" placeholder="modelo"></div>
        <div class="field"><label class="f">Para qué tarea</label><select data-cf="taskType">${optionsHTML(APPS.TASK_TYPES, 'otros')}</select></div>
      </div>
      <div class="actions">
        <button class="btn primary sm" data-cact="import" data-cid="${c.id}">Importar</button>
        <button class="btn sm" data-cact="drop" data-cid="${c.id}">Descartar</button>
        ${safeUrl(c.url) ? `<a class="btn sm ghost" href="${esc(safeUrl(c.url))}" target="_blank" rel="noreferrer noopener">Ver</a>` : ''}
      </div>
    </div>`;
  }).join('');

  box.querySelectorAll('[data-cact]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const cid = btn.dataset.cid;
      const cand = (state.pending.candidates || []).find((c) => c.id === cid);
      if (!cand) return;
      if (btn.dataset.cact === 'import') {
        const el = box.querySelector(`[data-cand="${cid}"]`);
        await addVotes([{
          winner: el.querySelector('[data-cf="winner"]').value,
          loser: (cand.models || []).map((m) => m.name)
            .find((n) => n.toLowerCase() !== el.querySelector('[data-cf="winner"]').value.toLowerCase()) || '',
          models: cand.models,
          prompt: cand.prompt,
          url: cand.url,
          ts: cand.ts,
          taskType: el.querySelector('[data-cf="taskType"]').value,
          reason: 'otro',
          source: 'import',
          note: 'importado (modo espía)'
        }]);
        await dropCandidate(cid, false);
        await load();
        toast('Importado');
      } else {
        await dropCandidate(cid, true);
      }
    });
  });
}

/** Convierte votos parseados en candidatos pendientes de confirmar. */
async function addParsedAsCandidates(votes, originLabel = 'html') {
  const pending = await getPending();
  const cands = Array.isArray(pending.candidates) ? pending.candidates : [];
  const known = new Set(cands.map((c) => c.key || c.id));
  let added = 0;
  for (const v of votes) {
    if (!v || !v.key || known.has(v.key)) continue;
    known.add(v.key);
    cands.push({
      id: v.id || newId(),
      key: v.key,
      ts: v.ts || Date.now(),
      winner: v.winner || '',
      loser: v.loser || '',
      models: v.models || [],
      prompt: v.prompt || '',
      url: v.url || '',
      rawType: v.rawType || originLabel,
      unresolved: !!v.unresolved,
      imported: false
    });
    added++;
  }
  cands.sort((a, b) => b.ts - a.ts);
  pending.candidates = cands.slice(0, 400);
  pending.lastScan = Date.now();
  await setPending(pending);
  state.pending = pending;
  return added;
}

async function dropCandidate(id, render = true) {
  const pending = await getPending();
  pending.candidates = (pending.candidates || []).filter((c) => c.id !== id);
  await setPending(pending);
  state.pending = pending;
  if (render) renderAll();
}

function renderDiag() {
  const s = state.settings;
  const rows = [
    ['Captura automática', s.autoCapture ? 'activada' : 'desactivada'],
    ['Tarjeta flotante en Arena', s.autoRender ? 'activada' : 'desactivada'],
    ['Votos guardados', String(state.votes.length)],
    ['Candidatos en cola', String((state.pending.candidates || []).length)],
    ['Último escaneo', state.pending.lastScan ? fmtDate(state.pending.lastScan) : '—'],
    ['Parser', window.APRParse ? 'cargado (formato pairwise + RSC)' : 'no disponible'],
    ['K del Elo', String(s.kFactor)],
    ['Mínimo de votos para el podio', String(s.minVotes)]
  ];
  $('#diag').innerHTML = `
    <table><tbody>${rows.map(([k, v]) => `<tr><td>${k}</td><td class="num mono">${esc(v)}</td></tr>`).join('')}</tbody></table>
    <div class="note" style="margin-top:10px">
      Truco: si un voto no se captura, ve a la pestaña de Arena y pulsa el icono de la extensión →
      <b>Inyectar captura en esta pestaña</b>. Si sigue sin funcionar, añade el voto a mano en Notas:
      el ranking funciona igual, solo te cuesta unos segundos.
    </div>`;
}

/* ---------- acciones ---------- */

function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.style.display = 'block';
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (el.style.display = 'none'), 2200);
}

async function scan() {
  const btn = $('#btnScan');
  btn.disabled = true;
  btn.textContent = 'Escaneando…';
  await send({ type: 'apr:requestHarvest' });
  await new Promise((r) => setTimeout(r, 2600));
  state.pending = await getPending();
  btn.disabled = false;
  btn.textContent = '🔍 Escanear pestañas de Arena';
  renderAll();
  const n = (state.pending.candidates || []).length;
  toast(n ? `${n} candidatos` : 'Nada nuevo: prueba «Leer el HTML» o importa un Ctrl+S');
}

function summaryMarkdown() {
  const elo = state.elo;
  const s = summary(state.votes, elo, state.settings.minVotes);
  const lines = [];
  lines.push('# Mi ranking personal en Arena');
  lines.push('');
  lines.push(`_${state.votes.length} votos · ${elo.models.length} modelos · actualizado ${new Date().toLocaleString('es-ES')}_`);
  lines.push('');
  lines.push('| # | Modelo | Elo | Win rate | Votos |');
  lines.push('|---|--------|-----|----------|-------|');
  elo.models.forEach((m, i) => {
    lines.push(`| ${i + 1} | ${m.name} | ${Math.round(m.rating)} | ${pct(m.winRate)} | ${m.matches} |`);
  });
  if (s.top) {
    lines.push('');
    lines.push(`**Mi nº1:** ${s.top.name} (${Math.round(s.top.rating)} Elo).`);
  }
  const bd = breakdowns(state.votes);
  if (bd.byTask.length) {
    lines.push('');
    lines.push('## Por tarea');
    bd.byTask.forEach((t) => {
      lines.push(`- **${t.label}** (${t.total}): ${t.top.map((x) => `${x.name} ×${x.n}`).join(', ') || '—'}`);
    });
  }
  if (bd.byReason.length) {
    lines.push('');
    lines.push('## Por qué elijo');
    bd.byReason.forEach((r) => lines.push(`- ${r.label}: ${r.total}`));
  }
  return lines.join('\n');
}

/* ---------- eventos ---------- */

function wire() {
  // pestañas
  $('#tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]');
    if (!b) return;
    state.tab = b.dataset.tab;
    document.querySelectorAll('#tabs button').forEach((x) => x.classList.toggle('on', x === b));
    ['ranking', 'notas', 'espia', 'datos'].forEach((t) =>
      $('#view-' + t).classList.toggle('hidden', t !== state.tab));
    if (state.tab === 'espia') renderCandidates();
  });

  // filtros ranking
  $('#fTask').innerHTML = `<option value="">Todas las tareas</option>` + optionsHTML(APPS.TASK_TYPES, '');
  $('#fReason').innerHTML = `<option value="">Todos los motivos</option>` + optionsHTML(APPS.REASONS, '');
  $('#fTask').addEventListener('change', (e) => { state.filters.task = e.target.value; recompute(); renderKpis(); renderRanking(); renderSpark(); renderDetail(); });
  $('#fReason').addEventListener('change', (e) => { state.filters.reason = e.target.value; recompute(); renderKpis(); renderRanking(); renderSpark(); renderDetail(); });
  $('#fSearch').addEventListener('input', (e) => { state.filters.q = e.target.value; recompute(); renderRanking(); renderKpis(); renderSpark(); renderDetail(); });
  $('#btnCompress').addEventListener('click', () => {
    state.compress.enabled = !state.compress.enabled;
    $('#btnCompress').classList.toggle('primary', state.compress.enabled);
    $('#btnCompressReset').classList.toggle('hidden', !state.compress.enabled);
    state.selected = null;
    recompute();
    renderKpis();
    renderRanking();
    renderSpark();
    renderDetail();
  });
  $('#btnCompressReset').addEventListener('click', () => {
    state.compress.expanded.clear();
    state.selected = null;
    recompute();
    renderKpis();
    renderRanking();
    renderSpark();
    renderDetail();
  });

  // filtros notas
  $('#nTask').innerHTML = `<option value="">Todas las tareas</option>` + optionsHTML(APPS.TASK_TYPES, '');
  $('#nTask').addEventListener('change', (e) => { state.noteFilters.task = e.target.value; renderNotes(); });
  $('#nSort').addEventListener('change', (e) => { state.noteFilters.sort = e.target.value; renderNotes(); });
  $('#nSearch').addEventListener('input', (e) => { state.noteFilters.q = e.target.value; renderNotes(); });

  // espía
  $('#btnScan').addEventListener('click', scan);
  $('#btnScanHtml').addEventListener('click', async () => {
    const btn = $('#btnScanHtml');
    btn.disabled = true;
    btn.textContent = '📄 Leyendo HTML…';
    await send({ type: 'apr:scanPageHtml' });
    state.pending = await getPending();
    btn.disabled = false;
    btn.textContent = '📄 Leer el HTML de esas pestañas';
    renderAll();
    toast(`${(state.pending.candidates || []).length} candidatos`);
  });
  $('#btnPickHtml').addEventListener('click', () => $('#fileHtml').click());
  $('#fileHtml').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const info = $('#htmlInfo');
    info.textContent = 'Parseando…';
    try {
      const text = await readFileText(file);
      const votes = window.APRParse ? window.APRParse.fromHTML(text, { url: '' }) : [];
      const found = votes.length;
      const added = await addParsedAsCandidates(votes, 'html');
      info.innerHTML = found
        ? `<span class="hl">${found} votos leídos</span> · ${added} nuevos candidatos`
        : 'No se han encontrado votos en ese HTML (¿guardaste la página completa?).';
      renderAll();
    } catch (err) {
      info.textContent = 'No se pudo leer el fichero: ' + err.message;
    } finally {
      e.target.value = '';
    }
  });
  $('#btnReload').addEventListener('click', async () => { state.pending = await getPending(); renderAll(); });
  $('#btnImportAll').addEventListener('click', async () => {
    const cands = (state.pending.candidates || []).filter((c) => c.winner || ((c.models || []).length >= 2 && !c.unresolved));
    if (!cands.length) return toast('Ningún candidato está listo para importar todavía');
    if (!confirm(`¿Importar ${cands.length} candidatos? Después puedes ajustar cada uno en Notas.`)) return;
    const votes = cands.map((c) => ({
      winner: c.winner,
      loser: (c.models || []).map((m) => m.name).find((n) => n.toLowerCase() !== String(c.winner).toLowerCase()) || '',
      models: c.models,
      prompt: c.prompt,
      url: c.url,
      ts: c.ts,
      taskType: 'otros',
      reason: 'otro',
      source: 'import',
      note: 'importado (modo espía)'
    }));
    const r = await addVotes(votes);
    const pending = await getPending();
    pending.candidates = [];
    await setPending(pending);
    state.pending = pending;
    toast(`${r.added} importados · ${r.skipped} duplicados`);
    await load();
  });
  $('#btnDiscardAll').addEventListener('click', async () => {
    if (!confirm('¿Descartar todos los candidatos?')) return;
    const pending = await getPending();
    pending.candidates = [];
    await setPending(pending);
    state.pending = pending;
    renderAll();
  });

  // datos
  $('#btnExpJson').addEventListener('click', () => {
    download(`arena-mis-votos-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify({ app: 'arena-personal-rank', version: 1, exportedAt: Date.now(), votes: state.votes }, null, 2));
    toast('JSON exportado');
  });
  $('#btnExpCsv').addEventListener('click', () => {
    download(`arena-mis-votos-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(state.votes), 'text/csv');
    toast('CSV exportado');
  });
  $('#btnExpMd').addEventListener('click', () => {
    download(`arena-mi-ranking-${new Date().toISOString().slice(0, 10)}.md`, summaryMarkdown(), 'text/markdown');
    toast('Markdown exportado');
  });
  $('#btnCopyMd').addEventListener('click', async () => {
    const ok = await copyText(summaryMarkdown());
    toast(ok ? 'Resumen copiado' : 'No se pudo copiar');
  });
  $('#btnImpJson').addEventListener('click', () => $('#fileImport').click());
  $('#fileImport').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await readFileText(file));
      const list = Array.isArray(data) ? data : data.votes || [];
      const r = await addVotes(list);
      toast(`${r.added} importados · ${r.skipped} duplicados`);
      await load();
    } catch (err) {
      toast('JSON no válido');
    }
  });
  $('#btnWipe').addEventListener('click', async () => {
    if (!confirm('¿Borrar TODOS tus votos y candidatos? Esto no se puede deshacer.')) return;
    await wipe();
    await load();
    toast('Todo borrado');
  });

  $('#btnOptions').addEventListener('click', () => browser.runtime.openOptionsPage());
}

/* ---------- sincronización entre vistas ---------- */

browser.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes['apr.votes.v1'] || changes['apr.settings.v1'] || changes['apr.pending.v1']) {
    clearTimeout(load._t);
    load._t = setTimeout(load, 120);
  }
});

wire();
load();
