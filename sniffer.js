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
    // Tras votar, la web revela los modelos: reparseamos el HTML y el DOM varias veces
    // para pillar el nombre real (tanto en chats viejos SSR como en chats nuevos SPA).
    [300, 900, 1800, 3500, 6000].forEach((d) => setTimeout(() => {
      scanPageHtml(true);
      domScan({ live: true });
    }, d));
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
      // JSON.stringify evita que Firefox bloquee ev.detail por Xray entre MAIN e ISOLATED
      window.dispatchEvent(new CustomEvent(VOTE_EVENT, { detail: JSON.stringify(rec) }));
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
    // Incluimos también empates / ambos malos (sin winner pero con >=2 modelos con nombre real).
    if (!isLive()) {
      const hist = fresh.filter((v) => v.winner || (v.models || []).filter((m) => m && m.name).length >= 2);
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

  let lastVoteAction = null;
  const voteActionsByPath = new Map();

  function parseVoteActionBody(bodyStr, url) {
    if (typeof bodyStr !== 'string' || bodyStr.length < 15) return null;
    if (!/"value"\s*:/.test(bodyStr) || !/"(?:evaluationSessionId|modelAId|messageAId)"\s*:/.test(bodyStr)) return null;
    try {
      const parsed = JSON.parse(bodyStr);
      const item = Array.isArray(parsed) ? parsed[0] : parsed;
      if (!item || typeof item !== 'object') return null;
      const val = lower(item.value || '');
      const side = val === 'model_a' ? 'a' : val === 'model_b' ? 'b' : val === 'tie' ? 'tie' : val === 'both_bad' ? 'bad' : '';
      if (!side) return null;
      return {
        side,
        convId: String(item.evaluationSessionId || ''),
        modelAId: String(item.modelAId || ''),
        modelBId: String(item.modelBId || ''),
        url: String(url || location.href),
        ts: Date.now()
      };
    } catch (e) {
      return null;
    }
  }

  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function (...args) {
      let action = null;
      try {
        const req = args[0];
        const init = args[1];
        const url = typeof req === 'string' ? req : (req && req.url) || '';
        const body = init && typeof init.body === 'string' ? init.body : '';
        action = parseVoteActionBody(body, url);
        if (action) {
          lastVoteAction = action;
          voteActionsByPath.set(location.pathname, action);
          if (action.convId) voteActionsByPath.set('/c/' + action.convId, action);
        }
      } catch (e) { /* noop */ }

      const p = origFetch.apply(this, args);
      try {
        const req = args[0];
        const url = typeof req === 'string' ? req : (req && req.url) || '';
        p.then((res) => {
          try {
            const ct = (res.headers.get('content-type') || '').toLowerCase();
            if (/json|text\/x-component|text\/plain/.test(ct)) {
              res.clone().text().then((t) => harvestText(t, String(res.url || url))).catch(() => {});
            }
            if (action) {
              [250, 900, 2000, 4000].forEach((d) => setTimeout(() => domScan({ action }), d));
            }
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

  /* ---------- 3. DOM (chats nuevos SPA y respaldo) ---------- */

  const MODEL_SLUG = /^(gpt|claude|gemini|grok|llama|qwen|deepseek|mistral|kimi|glm|step|nvidia|flux|uni|imagen|veo|sora|kling|runway|luma|pika|hailuo|wan|seedance|sonar|perplexity|recraft|ideogram|midjourney|dall-e|sdxl|command|ernie|hunyuan|minimax|yi|o[1-4])[\w.\-/:]*$/i;
  const UI_NOISE = /^(copy|copiar|retry|reintentar|expand|expandir|share|compartir|generating|building|thinking|pensando|loading|cargando|regenerar|regenerate|edit|editar|a es mejor|b es mejor|ambos son buenos|ambos son malos|a is better|b is better|both are good|both are bad|tie|empate)/i;
  let domTimer = null;

  function isRealModelLabel(raw) {
    const t = String(raw || '').trim().replace(/[\s·|]+$/, '');
    if (!t || t.length < 2 || t.length > 60) return '';
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t) || /^[0-9a-f]{24,}$/i.test(t)) return '';
    const parser = P();
    if (parser && parser.isPlaceholderName && parser.isPlaceholderName(t)) return '';
    if (parser && parser.isOpaqueId && parser.isOpaqueId(t)) return '';
    if (/^(asistente|assistant|opci[oó]n|option|modelo|model|respuesta|response)\s*[ab12]$/i.test(t)) return '';
    if (UI_NOISE.test(t)) return '';
    if (MODEL_SLUG.test(t)) return t;
    // Slugs genéricos sin espacios con guion/punto/dígito (ej. "nova-pro-v1", "o3-mini")
    if (!/\s/.test(t) && /^[a-z0-9][a-z0-9._:/-]{1,58}$/i.test(t) && /[-.\d]/.test(t)) return t;
    return '';
  }

  function firstModelInNode(root) {
    if (!root) return '';
    try {
      const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = tw.nextNode())) {
        const parent = node.parentElement;
        if (!parent || parent.closest('pre, code, script, style, svg')) continue;
        const line = (node.nodeValue || '').trim().split('\n')[0].trim();
        const valid = isRealModelLabel(line);
        if (valid) return valid;
      }
    } catch (e) { /* noop */ }
    return '';
  }

  function hasWinnerMarker(el) {
    if (!el) return false;
    const cls = String(el.className || '');
    if (/emerald|green|winner|trophy/i.test(cls)) return true;
    return !!el.querySelector('[class*="trophy" i], [class*="emerald" i], [class*="green" i], [data-icon*="trophy" i], [aria-label*="winner" i], [aria-label*="ganador" i]');
  }

  function extractDomModels() {
    let a = '';
    let b = '';
    let domSide = '';
    // 1. Atributos explícitos de posición
    document.querySelectorAll('[data-participant-position], [data-side]').forEach((el) => {
      const pos = lower(el.getAttribute('data-participant-position') || el.getAttribute('data-side') || '');
      if (pos !== 'a' && pos !== 'b') return;
      const nm = isRealModelLabel(el.getAttribute('data-model') || '') || firstModelInNode(el);
      if (pos === 'a' && !a && nm) a = nm;
      if (pos === 'b' && !b && nm) b = nm;
    });

    // 2. Carrusel de Arena (Chat, Search, Image, Video)
    if (!a || !b) {
      const slides = document.querySelectorAll('[aria-roledescription="slide"], [roledescription="slide"]');
      if (slides.length >= 2) {
        const sA = firstModelInNode(slides[0]);
        const sB = firstModelInNode(slides[1]);
        if (!a && sA) a = sA;
        if (!b && sB) b = sB;
        const wA = hasWinnerMarker(slides[0]);
        const wB = hasWinnerMarker(slides[1]);
        if (wA && !wB) domSide = 'a';
        else if (wB && !wA) domSide = 'b';
      }
    }

    // 3. Pestañas de vista previa (modo Code / WebDev)
    if (!a || !b) {
      const tablists = document.querySelectorAll('[role="tablist"]');
      for (const tl of tablists) {
        const tabs = tl.querySelectorAll('[role="tab"]');
        if (tabs.length >= 2) {
          const tA = firstModelInNode(tabs[0]);
          const tB = firstModelInNode(tabs[1]);
          if (tA && tB && lower(tA) !== lower(tB)) {
            a = a || tA;
            b = b || tB;
            const wA = hasWinnerMarker(tabs[0]) || tabs[0].querySelectorAll('svg').length > tabs[1].querySelectorAll('svg').length;
            const wB = hasWinnerMarker(tabs[1]) || tabs[1].querySelectorAll('svg').length > tabs[0].querySelectorAll('svg').length;
            if (wA && !wB) domSide = 'a';
            else if (wB && !wA) domSide = 'b';
            break;
          }
        }
      }
    }

    // 4. Cabeceras genéricas (fallback)
    if (!a || !b) {
      const names = [];
      document.querySelectorAll('[class*="model"], [data-testid*="model"], [class*="Model"]').forEach((el) => {
        const valid = isRealModelLabel((el.textContent || '').split('\n')[0]);
        if (valid && !names.some((n) => lower(n) === lower(valid))) names.push(valid);
      });
      if (names.length >= 2) {
        a = a || names[0];
        b = b || names[1];
      }
    }
    const list = [a, b].filter(Boolean);
    list.domSide = domSide;
    return list;
  }

  function extractDomPrompt() {
    const sels = [
      '[data-message-author-role="user"]',
      '[data-role="user"]',
      '[data-testid*="user-message"]',
      '[data-testid*="prompt"]',
      'h1'
    ];
    for (const s of sels) {
      const el = document.querySelector(s);
      const t = el && (el.textContent || '').trim();
      if (t && t.length >= 1) return t.slice(0, 600);
    }
    return '';
  }

  function domScan(opts = {}) {
    domTimer = null;
    try {
      const names = extractDomModels();
      if (names.length < 2) return;
      const [aName, bName] = names;
      const prompt = extractDomPrompt();
      const act = opts.action
        || voteActionsByPath.get(location.pathname)
        || (lastVoteAction && Date.now() - lastVoteAction.ts < 30000 ? lastVoteAction : null);
      const side = (act ? act.side : '') || names.domSide || '';

      // Si ya tenemos un voto resuelto (ej. por HTML/red) para esta URL/modelos, no crear un duplicado DOM incompleto
      const pairKey = [norm(aName), norm(bName)].sort().join(',');
      if (!side && records.some((r) => !r.unresolved && (r.url === location.href || (r.models || []).map((m) => norm(m.name)).sort().join(',') === pairKey))) {
        return;
      }

      let winner = '';
      let loser = '';
      if (side === 'a') { winner = aName; loser = bName; }
      else if (side === 'b') { winner = bName; loser = aName; }

      const models = [
        { id: (act && act.modelAId) || aName, name: aName, position: 'a' },
        { id: (act && act.modelBId) || bName, name: bName, position: 'b' }
      ];
      const convKey = (act && act.convId) || location.pathname;
      const isDraw = side === 'tie' || side === 'bad';
      const rec = {
        id: 'dom_' + Date.now().toString(36),
        key: 'dom:' + [convKey, norm(aName), norm(bName), side || 'u', lower(prompt).slice(0, 60)].join('|'),
        ts: Date.now(),
        winner,
        loser,
        models,
        prompt,
        url: location.href,
        source: 'capture',
        rawType: side === 'bad' ? 'dom-ambos_malos' : side === 'tie' ? 'dom-empate' : side ? 'dom-vote' : 'dom',
        unresolved: !winner && !isDraw
      };

      if (opts.live || act || opts.harvest) {
        ingest([rec], { notify: !!(opts.live || act) });
      } else {
        pushRecord(rec);
      }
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
      scanPageHtml(true);
      domScan({ harvest: true });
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
      if (models.length < 2) {
        const domModels = extractDomModels();
        if (domModels.length >= 2) {
          models = domModels.map((n, idx) => ({ id: n, name: n, position: idx === 0 ? 'a' : 'b' }));
        }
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
