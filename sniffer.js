/* Arena Personal Rank — sniffer de solo lectura (mundo MAIN)
 *
 * Depende de lib/parse.js (se inyecta antes y expone window.APRParse).
 * NO toca la UI de Arena ni manda nada fuera de tu equipo: solo reenvía al
 * content script lo que la propia web ya tiene cargado.
 *
 * Tres fuentes:
 *  1. Red: respuestas JSON/RSC que la web recibe (incluye el historial).
 *  2. HTML de la página: el payload RSC incrustado (votos de conversaciones
 *     ya renderizadas, sin necesidad de haber votado en esta sesión).
 *  3. DOM: último recurso, para el voto en curso.
 */
(() => {
  if (window.__aprSniffer) return;
  window.__aprSniffer = true;

  const CAPTURE_EVENT = 'apr-capture';       // pide los registros en memoria
  const VOTE_EVENT = 'apr-vote';             // un voto nuevo (para guardarlo ya)
  const SCAN_EVENT = 'apr-scan-html';        // pide parsear el HTML de la página
  const SCAN_RESULT = 'apr-scan-result';     // respuesta con los votos del HTML
  const MAX_RECORDS = 200;
  const seen = new Set();
  const records = [];

  // Modo automático: solo votos emitidos AHORA. El historial que llega al abrir
  // una conversación vieja no debe disparar el guardado automático.
  let onlyLive = true;
  let liveUntil = 0;
  window.addEventListener('apr-live-intent', (ev) => {
    let ms = 15000;
    try { ms = Number(ev.detail) || ms; } catch (e) { /* noop */ }
    liveUntil = Date.now() + ms;
    // Tras votar, la web revela los modelos: reparseamos el HTML varias veces
    // para pillar el nombre real (y de paso emitir el feedback en vivo).
    [300, 1200, 3000, 6000].forEach((d) => setTimeout(() => scanPageHtml(true), d));
  });
  const isLive = () => !onlyLive || Date.now() <= liveUntil;

  const P = () => window.APRParse || null;
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const lower = (s) => String(s || '').toLowerCase();

  /* ---------- registros ---------- */

  function pushRecord(rec) {
    if (!rec) return null;
    const key = rec.key ||
      [lower(rec.prompt).slice(0, 120), lower(rec.winner), lower(rec.loser),
        (rec.models || []).map((m) => norm(m.name)).sort().join(',')].join('|');
    if (seen.has(key)) return null;
    seen.add(key);
    const out = { ...rec, key };
    records.unshift(out);
    if (records.length > MAX_RECORDS) records.length = MAX_RECORDS;
    return out;
  }

  function emitVote(rec) {
    if (!rec) return;
    try {
      window.dispatchEvent(new CustomEvent(VOTE_EVENT, { detail: rec }));
    } catch (e) { /* noop */ }
  }

  function announceFeedback(votes) {
    // El observador de clics (mundo aislado) necesita el feedback en crudo para
    // decidir si corresponde a un voto recién emitido.
    (votes || []).slice(0, 5).forEach((v) => {
      try {
        if (v.winner || v.unresolved) {
          document.dispatchEvent(new CustomEvent('apr-live-feedback', {
            detail: JSON.stringify(v)
          }));
        }
      } catch (e) { /* noop */ }
    });
  }

  function ingest(votes, { notify = true } = {}) {
    const fresh = [];
    (votes || []).forEach((v) => {
      const added = pushRecord(v);
      if (added) fresh.push(added);
    });
    announceFeedback(fresh);
    // Solo avisamos/guardamos votos "accionables" (con ganador) y solo si
    // estamos dentro de la ventana de voto recién emitido.
    if (notify && isLive()) {
      fresh.filter((v) => v.winner).slice(0, 3).forEach(emitVote);
    }
    // Fuera de la ventana, los votos del historial quedan como candidatos:
    // el background los recibe por 'apr-harvest-live' (modo espía).
    if (!isLive()) {
      const hist = fresh.filter((v) => v.winner);
      if (hist.length) {
        try {
          document.dispatchEvent(new CustomEvent('apr-harvest-live', {
            detail: JSON.stringify({ data: hist })
          }));
        } catch (e) { /* noop */ }
      }
    }
    return fresh;
  }

  /* ---------- 1. red ---------- */

  function harvestText(body, url) {
    const parser = P();
    if (!parser || typeof body !== 'string' || body.length < 20) return;
    try {
      const votes = parser.fromText(body, { url });
      if (votes.length) ingest(votes);
    } catch (e) { /* nunca romper la página */ }
  }

  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function (...args) {
      const p = origFetch.apply(this, args);
      try {
        const req = args[0];
        const url = typeof req === 'string' ? req : (req && req.url) || '';
        p.then((res) => {
          try {
            const ct = (res.headers.get('content-type') || '').toLowerCase();
            if (!/json|text\/x-component|text\/plain/.test(ct)) return;
            res.clone().text().then((t) => harvestText(t, String(res.url || url))).catch(() => {});
          } catch (e) { /* noop */ }
        }).catch(() => {});
      } catch (e) { /* noop */ }
      return p;
    };
  }

  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__aprUrl = url;
    return origOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    try {
      this.addEventListener('load', () => {
        try {
          if (this.responseType === '' || this.responseType === 'text') {
            harvestText(this.responseText, String(this.__aprUrl || ''));
          } else if (this.responseType === 'json' && this.response) {
            harvestText(JSON.stringify(this.response), String(this.__aprUrl || ''));
          }
        } catch (e) { /* noop */ }
      });
    } catch (e) { /* noop */ }
    return origSend.apply(this, args);
  };

  /* ---------- 2. HTML de la página (payload incrustado) ---------- */

  let lastHtmlLen = 0;
  let lastHtmlAt = 0;

  function scanPageHtml(force = false) {
    const parser = P();
    if (!parser) return 0;
    let html = '';
    try {
      html = document.documentElement.outerHTML || '';
    } catch (e) { return 0; }
    // Evita reparsear el mismo documento (salvo que se pida a propósito).
    // Tras votar, Arena revela los modelos en el HTML: eso cambia su longitud,
    // así que el re-escaneo lo detecta. Con `force` se reparsea siempre.
    if (!force && html.length === lastHtmlLen && Date.now() - lastHtmlAt < 8000) return 0;
    lastHtmlLen = html.length;
    lastHtmlAt = Date.now();
    let votes = [];
    try {
      votes = parser.fromHTML(html, { url: location.href });
    } catch (e) { /* noop */ }
    const fresh = ingest(votes, { notify: false });
    if (fresh.length) {
      try {
        document.dispatchEvent(new CustomEvent(SCAN_RESULT, {
          detail: JSON.stringify({ url: location.href, count: fresh.length,
            votes: fresh })
        }));
      } catch (e) { /* noop */ }
    }
    return fresh.length;
  }

  /* ---------- 3. DOM (último recurso) ---------- */

  const ARENA_NAME = /^(gpt-?[\w.\-]+|claude[\w.\-]*|gemini[\w.\-]*|grok[\w.\-]*|llama[\w.\-]*|qwen[\w.\-]*|deepseek[\w.\-]*|mistral[\w.\-]*|kimi[\w.\-]*|glm[\w.\-]*|step-[\w.\-]+|nvidia[\w.\-]*|o[1-4](?:-mini)?)$/i;
  let domTimer = null;

  function domScan() {
    domTimer = null;
    try {
      const names = [];
      document.querySelectorAll('[class*="model"], [data-testid*="model"], [class*="Model"]').forEach((el) => {
        const t = (el.textContent || '').trim().replace(/[\s·|]+$/, '');
        if (t && t.length <= 60 && ARENA_NAME.test(t) && !names.some((n) => lower(n) === lower(t))) names.push(t);
      });
      if (names.length < 2) return;
      const heading = document.querySelector('h1, [data-testid*="prompt"], [class*="prompt"]');
      pushRecord({
        id: 'dom_' + Date.now().toString(36),
        key: 'dom:' + names.map(norm).sort().join(',') + '|' + (heading ? (heading.textContent || '').slice(0, 60) : ''),
        ts: Date.now(),
        winner: '',
        loser: '',
        models: names.map((n) => ({ id: n, name: n })),
        prompt: heading ? (heading.textContent || '').trim().slice(0, 600) : '',
        url: location.href,
        source: 'capture',
        rawType: 'dom',
        unresolved: true
      });
    } catch (e) { /* noop */ }
  }

  /* ---------- eventos ---------- */

  window.addEventListener('apr-replay-feedback', () => {
    // El observador tiene un voto pendiente y necesita emparejarlo con nombres.
    records.filter((r) => r.winner || r.unresolved).forEach((r) => {
      try {
        document.dispatchEvent(new CustomEvent('apr-live-feedback', { detail: JSON.stringify(r) }));
      } catch (e) { /* noop */ }
    });
  });

  window.addEventListener('apr-config', (ev) => {
    try {
      const cfg = JSON.parse(ev.detail || '{}');
      if (typeof cfg.onlyLive === 'boolean') onlyLive = cfg.onlyLive;
    } catch (e) { /* noop */ }
  });

  window.addEventListener(CAPTURE_EVENT, () => {
    try {
      document.dispatchEvent(new CustomEvent('apr-records', {
        // `key` viaja para que el background pueda deduplicar entre escaneos
        detail: JSON.stringify({ recordCount: records.length, data: records })
      }));
    } catch (e) { /* noop */ }
  });

  window.addEventListener('apr-turn-models', () => {
    let models = [];
    try {
      const parser = window.APRParse;
      const html = document.documentElement.outerHTML || '';
      const votes = parser ? parser.fromHTML(html, { url: location.href }) : [];
      // el turno más reciente es el que tiene el ts mayor
      const last = votes.sort((a, b) => (b.ts || 0) - (a.ts || 0))[0];
      if (last && last.models && last.models.length) {
        models = last.models.map((m) => ({ id: m.id || m.name, name: m.name }));
      }
    } catch (e) { /* noop */ }
    try {
      document.dispatchEvent(new CustomEvent('apr-turn-models-result', {
        detail: JSON.stringify({ models })
      }));
    } catch (e) { /* noop */ }
  });

  window.addEventListener(SCAN_EVENT, (ev) => {
    const force = ev && ev.detail !== 'auto';
    const count = scanPageHtml(force);
    try {
      document.dispatchEvent(new CustomEvent(SCAN_RESULT, {
        detail: JSON.stringify({ url: location.href, count, votes: [] })
      }));
    } catch (e) { /* noop */ }
  });

  /* ---------- arranque ---------- */

  function boot() {
    // El payload incrustado suele estar desde el primer render: parsearlo ya.
    scanPageHtml(true);
    setTimeout(() => scanPageHtml(), 1200);
    setTimeout(() => scanPageHtml(), 4000);

    if (document.body) {
      new MutationObserver(() => {
        if (domTimer) return;
        domTimer = setTimeout(domScan, 900);
      }).observe(document.body, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
