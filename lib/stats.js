/* Arena Personal Rank — motor de estadísticas
 * Elo personal (por defecto "vs campo": cada rival se puntúa contra todo el
 * campo de esa votación, así con 2 modelos funciona igual que un duelo y con
 * 5 no se pierde información), win rate, head-to-head y desgloses.
 */

export const OTHER = '(otro)';
export const UNKNOWN = '(sin detectar)';

export const TASK_TYPES = [
  ['codigo', 'Código'],
  ['copy', 'Redacción / copy'],
  ['investigacion', 'Investigación'],
  ['diseno', 'Diseño / UI'],
  ['datos', 'Datos / análisis'],
  ['imagen', 'Imagen'],
  ['audio', 'Audio'],
  ['producto', 'Producto / estrategia'],
  ['otros', 'Otros']
];

export const REASONS = [
  ['mejor_resultado', 'Mejor resultado final'],
  ['diseno', 'Mejor diseño / forma'],
  ['funciona', 'Funciona mejor en la práctica'],
  ['menos_correcciones', 'Necesitó menos correcciones'],
  ['mas_rapido', 'Más rápido'],
  ['mas_claro', 'Más claro / explica mejor'],
  ['preferencia', 'Gusto personal'],
  ['otro', 'Otro']
];

export function taskLabel(id) {
  return (TASK_TYPES.find(([k]) => k === id) || [, id || 'Otros'])[1];
}
export function reasonLabel(id) {
  return (REASONS.find(([k]) => k === id) || [, id || 'Otro'])[1];
}

export function shortName(name, max = 22) {
  const s = String(name || '—').replace(/^[^/]*\//, '');
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

/* ---------- extracción del enfrentamiento ---------- */

export function participants(v) {
  const out = [];
  const push = (n) => {
    const name = String(n || '').trim();
    if (!name) return;
    const key = name.toLowerCase();
    if (!out.some((x) => x.key === key)) out.push({ key, name });
  };
  (v.models || []).forEach((m) => push(m.name || m.id));
  push(v.winner);
  push(v.loser);
  return out;
}

/**
 * Participantes de una votación (deduplicados, con el ganador garantizado).
 */
export function matchup(v) {
  const parts = participants(v);
  const wk = v.winner ? String(v.winner).toLowerCase() : null;
  if (wk && !parts.some((p) => p.key === wk)) {
    parts.push({ key: wk, name: v.winner });
  }
  return { parts, wk, n: parts.length };
}

/**
 * Descompone una votación en duelos 1-vs-1, que es lo que el Elo sabe digerir:
 * - Con ganador: un duelo del ganador contra cada rival (le ganó a todos).
 *   Los no elegidos no se enfrentan entre sí: de ellos no sabemos nada.
 * - Sin ganador registrado (empate): un duelo empatado por cada pareja.
 * Así cada duelo es de suma cero y la media del ranking no se desmadra.
 */
export function duels(v) {
  const { parts, wk, n } = matchup(v);
  if (n < 2) return [];
  const out = [];
  if (wk) {
    const winner = parts.find((p) => p.key === wk);
    parts.filter((p) => p.key !== wk).forEach((o) => {
      out.push({ a: winner, b: o, scoreA: 1 });
    });
  } else {
    for (let i = 0; i < parts.length - 1; i++) {
      for (let j = i + 1; j < parts.length; j++) {
        out.push({ a: parts[i], b: parts[j], scoreA: 0.5 });
      }
    }
  }
  return out;
}

/* ---------- Elo ---------- */

const K_DEFAULT = 24;

export function computeElo(votes, opts = {}) {
  const kFactor = Number(opts.kFactor) || K_DEFAULT;
  const sorted = [...votes].sort((a, b) => (a.ts || 0) - (b.ts || 0));
  const models = new Map(); // "nombre en minúsculas" -> registro
  const matches = []; // una entrada por votación, con los cambios de Elo

  const reg = (key, name) => {
    if (!models.has(key)) {
      models.set(key, {
        key,
        name: name || key,
        rating: 1000,
        wins: 0,
        losses: 0,
        ties: 0,
        matches: 0,
        history: [],
        reasons: new Map(),
        tasks: new Map(),
        firstTs: null,
        lastTs: null
      });
    }
    const m = models.get(key);
    if (name && m.name === m.key) m.name = name;
    return m;
  };
  const expect = (ra, rb) => 1 / (1 + Math.pow(10, (rb - ra) / 400));

  for (const v of sorted) {
    const { parts } = matchup(v);
    if (parts.length < 2) {
      // Votación con un solo modelo conocido: cuenta como participación pero
      // no mueve el Elo (no hay con quién comparar).
      parts.forEach((p) => { reg(p.key, p.name).matches++; });
      continue;
    }
    const pre = new Map();
    parts.forEach((p) => {
      const m = reg(p.key, p.name);
      pre.set(p.key, m.rating);
      m.matches++;
      m.firstTs = m.firstTs ?? v.ts;
      m.lastTs = v.ts;
    });
    const wk = v.winner ? String(v.winner).toLowerCase() : null;
    if (wk) {
      const w = reg(wk, v.winner);
      w.wins++;
      w.reasons.set(v.reason || 'otro', (w.reasons.get(v.reason || 'otro') || 0) + 1);
      w.tasks.set(v.taskType || 'otros', (w.tasks.get(v.taskType || 'otros') || 0) + 1);
    }
    parts.filter((p) => p.key !== wk).forEach((p) => {
      if (!wk) reg(p.key, p.name).ties++;
      else reg(p.key, p.name).losses++;
    });

    for (const d of duels(v)) {
      const expA = expect(pre.get(d.a.key), pre.get(d.b.key));
      const ra = Math.max(100, pre.get(d.a.key) + kFactor * (d.scoreA - expA));
      const rb = Math.max(100, pre.get(d.b.key) + kFactor * ((1 - d.scoreA) - (1 - expA)));
      pre.set(d.a.key, ra);
      pre.set(d.b.key, rb);
    }

    const entries = parts.map((p) => {
      const m = models.get(p.key);
      const before = m.rating;
      m.rating = pre.get(p.key);
      m.history.push({ ts: v.ts, rating: m.rating });
      return { key: p.key, name: m.name, delta: m.rating - before, rating: m.rating, isWinner: p.key === wk };
    });
    matches.push({ voteId: v.id, ts: v.ts, taskType: v.taskType, entries });
  }

  const list = [...models.values()].sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name));
  const maxR = list.length ? Math.max(...list.map((m) => m.rating)) : 1000;
  const minR = list.length ? Math.min(...list.map((m) => m.rating)) : 1000;
  list.forEach((m, i) => {
    m.rank = i + 1;
    m.bar = Math.max(4, Math.round(((m.rating - minR) / (maxR - minR || 1)) * 96) + 4);
    m.winRate = m.matches ? (m.wins + m.ties * 0.5) / m.matches : 0;
    const decided = m.wins + m.losses;
    m.decisiveRate = decided ? m.wins / decided : null;
    m.topReason = [...m.reasons.entries()].sort((a, b) => b[1] - a[1])[0] || null;
    m.topTask = [...m.tasks.entries()].sort((a, b) => b[1] - a[1])[0] || null;
  });

  return { models: list, byKey: new Map(list.map((m) => [m.key, m])), matches };
}

/* ---------- head-to-head a partir de las votaciones ---------- */

export function headToHead(votes) {
  const pair = new Map(); // "a||b" ordenado
  const bump = (a, b, winner) => {
    if (!a || !b || a.key === b.key) return;
    const [x, y] = [a, b].sort((p, q) => p.key.localeCompare(q.key));
    const id = x.key + '||' + y.key;
    if (!pair.has(id)) {
      pair.set(id, { id, a: x, b: y, aWins: 0, bWins: 0, ties: 0, total: 0, lastTs: 0 });
    }
    const rec = pair.get(id);
    rec.total++;
    rec.lastTs = Math.max(rec.lastTs, winner.ts || 0);
    if (!winner.winner) rec.ties++;
    else if (String(winner.winner).toLowerCase() === x.key) rec.aWins++;
    else if (String(winner.winner).toLowerCase() === y.key) rec.bWins++;
    else rec.ties++;
  };

  for (const v of votes) {
    const parts = participants(v);
    const forced = v.winner
      ? { key: String(v.winner).toLowerCase(), name: v.winner }
      : null;
    const loser = v.loser ? { key: String(v.loser).toLowerCase(), name: v.loser } : null;
    if (parts.length >= 2) {
      if (forced && loser) bump(forced, loser, v);
      else {
        const w = parts.find((p) => p.key === forced?.key) || parts[0];
        parts.filter((p) => p.key !== w.key).forEach((o) => bump(w, o, v));
      }
    } else if (parts.length === 1 && forced && forced.key !== parts[0].key) {
      bump(forced, parts[0], v);
    }
  }

  return [...pair.values()].sort((a, b) => b.total - a.total || b.lastTs - a.lastTs);
}

export function matrix(votes, models) {
  const top = models.map((m) => m.key);
  const idx = new Map(top.map((k, i) => [k, i]));
  const names = new Map(models.map((m) => [m.key, m.name]));
  const grid = top.map(() => top.map(() => ({ w: 0, l: 0, t: 0 })));
  for (const v of votes) {
    const parts = participants(v);
    const items = [];
    if (v.winner) {
      const wk = String(v.winner).toLowerCase();
      const lk = v.loser ? String(v.loser).toLowerCase() : null;
      const rivals = lk ? [{ key: lk, name: v.loser }] : parts.filter((p) => p.key !== wk);
      rivals.forEach((r) => items.push([{ key: wk, name: v.winner }, r]));
    } else if (parts.length >= 2) {
      for (let i = 0; i < parts.length - 1; i++) items.push([parts[i], parts[i + 1]]);
    }
    for (const [w, l] of items) {
      if (!idx.has(w.key) || !idx.has(l.key)) continue;
      const [i, j] = [idx.get(w.key), idx.get(l.key)];
      grid[i][j].w++;
      grid[j][i].l++;
      names.set(w.key, names.get(w.key) || w.name);
    }
  }
  return { keys: top, names, grid };
}

/* ---------- historial de rating para el sparkline ---------- */

export function ratingTimeline(models, maxPoints = 60) {
  if (!models.length) return { t: [], series: [] };
  const all = models.flatMap((m) => m.history.map((h) => h.ts));
  const t0 = Math.min(...all);
  const t1 = Math.max(...all);
  const series = models.slice(0, 6).map((m) => {
    const pts = m.history.map((h) => ({ x: h.ts, y: h.rating }));
    if (pts.length > maxPoints) {
      const step = Math.ceil(pts.length / maxPoints);
      return pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
    }
    return pts;
  });
  return { t: [t0, t1], series };
}

/* ---------- desgloses ---------- */

export function breakdowns(votes) {
  const byTask = new Map();
  const byReason = new Map();
  const byModelReason = new Map();

  const bump = (map, key, winnerKey, winnerName) => {
    if (!map.has(key)) map.set(key, { total: 0, models: new Map() });
    const rec = map.get(key);
    rec.total++;
    if (winnerKey) {
      const m = rec.models.get(winnerKey) || { key: winnerKey, name: winnerName, n: 0 };
      m.n++;
      rec.models.set(winnerKey, m);
    }
  };

  for (const v of votes) {
    const wk = v.winner ? String(v.winner).toLowerCase() : null;
    bump(byTask, v.taskType || 'otros', wk, v.winner);
    bump(byReason, v.reason || 'otro', wk, v.winner);
    if (wk) bump(byModelReason, wk + '¶' + (v.reason || 'otro'), wk, v.winner);
  }

  const top = (rec, n = 3) =>
    [...rec.models.values()].sort((a, b) => b.n - a.n).slice(0, n);

  return {
    byTask: [...byTask.entries()]
      .map(([k, r]) => ({ key: k, label: taskLabel(k), total: r.total, top: top(r) }))
      .sort((a, b) => b.total - a.total),
    byReason: [...byReason.entries()]
      .map(([k, r]) => ({ key: k, label: reasonLabel(k), total: r.total, top: top(r) }))
      .sort((a, b) => b.total - a.total),
    byModelReason: new Map(
      [...byModelReason.entries()].map(([k, r]) => [k.split('¶')[0], top(r)])
    )
  };
}

/* ---------- KPIs ---------- */

export function summary(votes, elo, minVotes = 3) {
  const withNotes = votes.filter((v) => v.rationale).length;
  const decided = votes.filter((v) => v.winner).length;
  const ts = votes.map((v) => v.ts).filter(Boolean);
  const qualified = elo.models.filter((m) => m.matches >= minVotes);
  return {
    votes: votes.length,
    models: elo.models.length,
    decided,
    withNotes,
    span: ts.length ? [Math.min(...ts), Math.max(...ts)] : null,
    top: qualified[0] || elo.models[0] || null,
    podium: (qualified.length ? qualified : elo.models).slice(0, 3)
  };
}

/* ---------- compresión por prefijo ---------- */

/** Agrupa modelos por prefijo inicial (1ª letra) y permite subdividir cada grupo
 *  de un clic hasta el siguiente carácter donde divergen sus nombres. */
export function buildPrefixGroups(modelNames, expandedPrefixes = []) {
  const expanded = new Set((expandedPrefixes || []).map((p) => String(p).toLowerCase()));
  const unique = [];
  const seen = new Set();
  for (const raw of modelNames || []) {
    const name = String(raw || '').trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push({ key, name });
  }

  function commonPrefix(list) {
    let lcp = list[0].key;
    for (let i = 1; i < list.length; i++) {
      const k = list[i].key;
      let j = 0;
      const max = Math.min(lcp.length, k.length);
      while (j < max && lcp[j] === k[j]) j++;
      lcp = lcp.slice(0, j);
    }
    return lcp;
  }

  // Agrupación recursiva tipo radix-trie: cada grupo colapsa hasta su prefijo común más largo
  const prefixByKey = new Map();
  function assign(items, prefixLen) {
    const buckets = new Map();
    for (const it of items) {
      const p = it.key.slice(0, Math.max(1, prefixLen));
      if (!buckets.has(p)) buckets.set(p, []);
      buckets.get(p).push(it);
    }
    for (const [, list] of buckets) {
      if (list.length === 1) {
        prefixByKey.set(list[0].key, list[0].key);
        continue;
      }
      const lcp = commonPrefix(list);
      const minLen = Math.min(...list.map((x) => x.key.length));
      if (expanded.has(lcp) && lcp.length < minLen) {
        assign(list, lcp.length + 1);
        continue;
      }
      for (const it of list) prefixByKey.set(it.key, lcp);
    }
  }
  assign(unique, 1);

  const membersByPrefix = new Map();
  for (const it of unique) {
    const p = prefixByKey.get(it.key);
    if (!membersByPrefix.has(p)) membersByPrefix.set(p, []);
    membersByPrefix.get(p).push(it.name);
  }

  const labelByKey = new Map();
  const membersByLabel = new Map();
  const prefixByLabel = new Map();
  for (const [p, members] of membersByPrefix) {
    const label = members.length === 1 ? members[0] : `${p}* (${members.length})`;
    membersByLabel.set(label.toLowerCase(), members);
    prefixByLabel.set(label.toLowerCase(), p);
    for (const m of members) labelByKey.set(m.toLowerCase(), label);
  }

  return {
    groupOf: (name) => {
      const k = String(name || '').trim().toLowerCase();
      return labelByKey.get(k) || name;
    },
    membersOf: (label) => membersByLabel.get(String(label || '').toLowerCase()) || [],
    prefixOf: (label) => prefixByLabel.get(String(label || '').toLowerCase()) || '',
    canSplit: (label) => (membersByLabel.get(String(label || '').toLowerCase()) || []).length > 1
  };
}

/** Mapea los participantes y ganador/rival de cada voto al nombre de su grupo. */
export function compressVotes(votes, groupOf) {
  if (typeof groupOf !== 'function') return votes;
  return (votes || []).map((v) => ({
    ...v,
    winner: v.winner ? groupOf(v.winner) : '',
    loser: v.loser ? groupOf(v.loser) : '',
    models: (v.models || []).map((m) => ({
      ...m,
      name: m && (m.name || m.id) ? groupOf(m.name || m.id) : ''
    }))
  }));
}
