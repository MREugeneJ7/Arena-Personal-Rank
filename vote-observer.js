/* Arena Personal Rank — observador de clics de voto (mundo aislado)
 *
 * POR QUÉ EXISTE
 * Cuando abres una conversación antigua, Arena vuelca en el HTML el historial
 * completo (incluidos tus votos viejos). Parsear eso es lo correcto para el
 * modo espía, pero NO debe disparar la captura automática: el modo automático
 * es solo para votos que estás emitiendo AHORA.
 *
 * CÓMO
 * 1. Detecta el clic en los botones reales de votación de Arena
 *    (`button[data-perf-target="vote"]`, con etiquetas «A es mejor»,
 *    «B es mejor», «Ambos son buenos», «Ambos son malos»).
 * 2. Resuelve qué modelo corresponde al lado A o B:
 *    - por la URL de la conversación (permite consultar el turno exacto),
 *    - por las tarjetas de respuesta en el DOM,
 *    - o por el feedback que llega después, emparejando `messageAId`/`messageBId`
 *      (el mensaje del usuario padre del turno suele llevar el modelId).
 * 3. Abre una ventana "en vivo" de 15 s: lo que capte el sniffer en ese margen
 *    es un voto recién emitido y se guarda y se notifica; el resto solo cuenta
 *    como candidato para el modo espía.
 */
(() => {
  if (!globalThis.browser && globalThis.chrome) globalThis.browser = globalThis.chrome;
  if (window.__aprVoteObserver) return;
  window.__aprVoteObserver = true;

  const VOTE_EVENT = 'apr-live-vote';
  const WINDOW_MS = 15000;
  const A_SIDE = /^(model_?a|a|left|first)$/i;
  const B_SIDE = /^(model_?b|b|right|second)$/i;
  const TIE = /^(tie|draw|both|empate)$/i;

  let windowOpenUntil = 0;
  let expected = null; // { side: 'a'|'b'|'tie', ts }

  /* ---- "pending": voto pulsado que aún no sabemos a qué modelos corresponde ----
   * En modo código los nombres están enmascarados hasta después de votar, así que
   * el clic y el nombre pueden estar separados por un cambio de vista (varios
   * segundos o incluso una navegación). Lo guardamos en storage.local para que
   * sobreviva a la navegación y lo resuelva quien llegue primero.
   */
  const PENDING_KEY = 'apr.pendingVote';
  const PENDING_TTL = 10 * 60 * 1000; // 10 min
  let pendingVote = null;
  let saveTimer = null;

  async function loadPending() {
    try {
      const r = await browser.storage.local.get(PENDING_KEY);
      const p = r[PENDING_KEY];
      if (p && Date.now() - (p.ts || 0) < PENDING_TTL) pendingVote = p;
    } catch (e) { /* noop */ }
  }

  function savePending() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        if (pendingVote) browser.storage.local.set({ [PENDING_KEY]: pendingVote });
        else browser.storage.local.remove(PENDING_KEY);
      } catch (e) { /* noop */ }
    }, 80);
  }

  function setPending(side, label) {
    pendingVote = {
      side,
      label: label || '',
      ts: Date.now(),
      convId: conversationId(),
      url: location.href
    };
    savePending();
  }

  function clearPending() {
    pendingVote = null;
    savePending();
  }

  const lower = (s) => String(s || '').toLowerCase();

  /* ---------- 1. reconocer un botón de voto ---------- */

  function sideOfClick(el) {
    if (!el || !el.closest) return null;
    const btn = el.closest('button, [role="button"], a');
    if (!btn) return null;

    const label = (btn.textContent || '') + ' ' + (btn.getAttribute('aria-label') || '');
    const t = lower(label);

    // Modo chat: los botones llevan data-perf-target="vote".
    // Modo código (webdev): NO lo llevan; solo se distinguen por su etiqueta
    // (aria-label="A es mejor" / "B es mejor" / "Ambos son...").
    const hasPerfTarget =
      btn.matches('[data-perf-target="vote"]') ||
      !!btn.querySelector('[data-perf-target="vote"]') ||
      /vote|votar|voto/i.test(btn.getAttribute('data-perf-target') || '');

    const isVoteLabel = /\b(a|b) es mejor\b|\b(a|b) is better\b|ambos son (buenos|malos)\b|both (are )?(good|bad)\b|\bes un empate\b|\bit'?s a tie\b/.test(t);
    if (!hasPerfTarget && !isVoteLabel) return null;

    if (/\bempate\b|\btie\b|ambos son buenos|both (are )?(good|great)|both same/.test(t)) {
      return { side: 'tie', label: 'empate' };
    }
    if (/\ba es mejor\b|\ba is better\b|mejor (la )?(respuesta )?a\b/.test(t)) {
      return { side: 'a', label: 'A' };
    }
    if (/\bb es mejor\b|\bb is better\b|mejor (la )?(respuesta )?b\b/.test(t)) {
      return { side: 'b', label: 'B' };
    }
    if (/ambos son malos|both (are )?bad|neither/.test(t)) {
      return { side: 'bad', label: 'ambos malos' };
    }
    // Botón de voto sin etiqueta conocida: al menos abre la ventana
    return { side: 'unknown', label: (btn.textContent || '').trim().slice(0, 30) };
  }

  /* ---------- 2. nombres de modelo desde el DOM ---------- */

  const MODEL_HINT = /^(gpt|claude|gemini|grok|llama|qwen|deepseek|mistral|kimi|glm|step|nvidia|flux|uni|imagen|veo|sora|kling|runway|luma|pika|hailuo|wan|seedance|sonar|perplexity|recraft|ideogram|midjourney|dall-e|sdxl|command|ernie|hunyuan|minimax|yi|o[1-4]|sonnet|opus|haiku)[\w.\-/:]*/i;

  const isOpaqueId = (name) => {
    const P = window.APRParse;
    if (P && P.isOpaqueId && P.isOpaqueId(name)) return true;
    const t = String(name || '').trim();
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t) || /^[0-9a-f]{24,}$/i.test(t);
  };

  function pickModelText(root) {
    if (!root) return '';
    try {
      const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = tw.nextNode())) {
        const parent = node.parentElement;
        if (!parent || parent.closest('pre, code, script, style, svg')) continue;
        const t = (node.nodeValue || '').trim().split('\n')[0].trim();
        if (!t || t.length < 2 || t.length > 60 || isPlaceholder(t) || isOpaqueId(t)) continue;
        if (MODEL_HINT.test(t) || (!/\s/.test(t) && /^[a-z0-9][a-z0-9._:/-]{1,58}$/i.test(t) && /[-.\d]/.test(t))) {
          return t;
        }
      }
    } catch (e) { /* noop */ }
    return '';
  }

  function domSideNames() {
    const out = {};
    try {
      // tarjetas/slots con pistas en atributos
      const slots = document.querySelectorAll(
        '[data-participant-position], [data-side], [data-model], [aria-label*="Modelo"], [aria-label*="Model"]'
      );
      slots.forEach((el) => {
        const pos = lower(el.getAttribute('data-participant-position') || el.getAttribute('data-side') || '');
        const name = (el.getAttribute('data-model') || el.textContent || '').trim().split('\n')[0].trim();
        if ((pos === 'a' || pos === 'b') && name && name.length < 60 && !isPlaceholder(name)) {
          out[pos] = out[pos] || name;
        }
      });
      // carrusel (chat, search, image, video)
      if (!out.a || !out.b) {
        const slides = document.querySelectorAll('[aria-roledescription="slide"], [roledescription="slide"]');
        if (slides.length >= 2) {
          const a = pickModelText(slides[0]);
          const b = pickModelText(slides[1]);
          if (a) out.a = out.a || a;
          if (b) out.b = out.b || b;
        }
      }
      // pestañas de vista previa (modo code)
      if (!out.a || !out.b) {
        const tablists = document.querySelectorAll('[role="tablist"]');
        for (const tl of tablists) {
          const tabs = tl.querySelectorAll('[role="tab"]');
          if (tabs.length >= 2) {
            const a = pickModelText(tabs[0]);
            const b = pickModelText(tabs[1]);
            if (a && b && lower(a) !== lower(b)) {
              out.a = out.a || a;
              out.b = out.b || b;
              break;
            }
          }
        }
      }
      // títulos de tarjeta de respuesta
      if (!out.a || !out.b) {
        const heads = [...document.querySelectorAll('[class*="model"], [class*="Model"]')]
          .map((el) => (el.textContent || '').trim().split('\n')[0].trim())
          .filter((t) => t && t.length <= 60 && !isPlaceholder(t) && MODEL_HINT.test(t));
        if (heads.length >= 2) {
          out.a = out.a || heads[0];
          out.b = out.b || heads[1];
        }
      }
    } catch (e) { /* noop */ }
    return out;
  }

  /* ---------- 3. turno actual y nombres vía background ---------- */

  function conversationId() {
    const m = location.pathname.match(/\/c\/([\w-]+)/);
    return m ? m[1] : null;
  }

  async function askBackground(sideInfo) {
    try {
      const res = await browser.runtime.sendMessage({
        type: 'apr:resolveVote',
        side: sideInfo ? sideInfo.side : 'unknown',
        convId: conversationId(),
        dom: domSideNames()
      });
      return res || {};
    } catch (e) {
      return {};
    }
  }

  /** Convierte {models:[A,B], winner, loser} + lado elegido -> voto explícito. */
  const isPlaceholder = (name) => {
    const P = window.APRParse;
    if (P && P.isPlaceholderName && P.isPlaceholderName(name)) return true;
    return /^(asistente|assistant|opci[oó]n|option|respuesta|response|modelo|model|answer)\s*[-_#]?\s*([ab12]|[ivx]+)$/i.test(String(name || '').trim());
  };

  /* ---------- 4. anunciar el voto en vivo ---------- */

  function announce(payload) {
    try {
      document.dispatchEvent(new CustomEvent(VOTE_EVENT, { detail: JSON.stringify(payload) }));
    } catch (e) { /* noop */ }
  }

  function openWindow(sideInfo, resolved) {
    expected = sideInfo;
    if (sideInfo && sideInfo.side && sideInfo.side !== 'unknown') {
      setPending(sideInfo.side, sideInfo.label);
    }
    windowOpenUntil = Date.now() + WINDOW_MS;
    announce({
      phase: 'intent',
      side: sideInfo ? sideInfo.side : 'unknown',
      label: sideInfo ? sideInfo.label : '',
      winner: resolved && resolved.winner ? resolved.winner : '',
      loser: resolved && resolved.loser ? resolved.loser : '',
      models: (resolved && resolved.models) || [],
      convId: conversationId(),
      url: location.href,
      ts: Date.now()
    });
  }

  /** Convierte {models, winner, loser} + lado elegido -> voto explícito.
   *  Rechaza placeholders («Opción A», «Response B») y nombres inventados:
   *  es mejor no guardar nada que guardar un voto con nombre falso. */
  function resolveBySide(side, vote) {
    const raw = (vote.models || []).filter((m) => m && m.name);
    const models = raw.filter((m) => !isPlaceholder(m.name) && !isOpaqueId(m.name));
    if (models.length < 2) return null;

    const winnerName = lower(vote.winner);
    if (winnerName) {
      const match = models.find((m) => lower(m.name) === winnerName);
      if (match) {
        const other = models.find((m) => m !== match);
        return { ...vote, winner: match.name, loser: other ? other.name : '' };
      }
    }
    if (side === 'tie') return { ...vote, winner: '', loser: '' };

    // Orden por posición de participante si viene en los modelos
    const byPos = (pos) => models.find((m) => lower(m.position || m.side || '') === pos);
    const a = byPos('a') || models[0];
    const b = byPos('b') || models[1];
    if (side === 'a') return { ...vote, winner: a.name, loser: b.name };
    if (side === 'b') return { ...vote, winner: b.name, loser: a.name };
    if (side === 'unknown') {
      // No sabemos el lado: el nombre del ganador ya revelado desempata
      if (winnerName) {
        const match = models.find((m) => lower(m.name) === winnerName);
        if (match) {
          const other = models.find((m) => m !== match);
          return { ...vote, winner: match.name, loser: other ? other.name : '' };
        }
      }
      return null;
    }
    return null;
  }

  /* ---------- 4. anunciar el voto en vivo ---------- */

  function announce(payload) {
    try {
      document.dispatchEvent(new CustomEvent(VOTE_EVENT, { detail: JSON.stringify(payload) }));
    } catch (e) { /* noop */ }
  }

  function openWindow(sideInfo, resolved) {
    expected = sideInfo;
    if (sideInfo && sideInfo.side && sideInfo.side !== 'unknown') {
      setPending(sideInfo.side, sideInfo.label);
    }
    windowOpenUntil = Date.now() + WINDOW_MS;
    announce({
      phase: 'intent',
      side: sideInfo ? sideInfo.side : 'unknown',
      label: sideInfo ? sideInfo.label : '',
      winner: resolved && resolved.winner ? resolved.winner : '',
      loser: resolved && resolved.loser ? resolved.loser : '',
      models: (resolved && resolved.models) || [],
      convId: conversationId(),
      url: location.href,
      ts: Date.now()
    });
  }

  /** Un solo camino para todos los votos: ventana en vivo o pending persistido. */
  const onFeedback = (ev) => {
    let vote = null;
    try { vote = JSON.parse(ev.detail); } catch (e) { return; }

    const side = (expected && expected.side) || (pendingVote && pendingVote.side) || null;
    const withinWindow = Date.now() <= windowOpenUntil;
    const hasPending = !!pendingVote;

    // «Ambos son malos» no puntúa
    if (side === 'bad') return;

    // ¿Hay un clic de voto al que asociar este feedback?
    if (side && (withinWindow || hasPending)) {
      const resolved = resolveBySide(side, vote);
      if (!resolved) return; // placeholders o nombres incompletos: seguimos esperando
      clearPending();
      expected = null;
      announce({
        phase: 'feedback',
        live: true,
        vote: resolved,
        side,
        resolvedLate: !withinWindow && hasPending,
        ts: Date.now()
      });
      return;
    }

    // Sin clic asociado: nunca se guarda como voto en vivo (es historial).
    announce({ phase: 'feedback', live: false, vote, side: side || null, ts: Date.now() });
  };

  document.addEventListener('apr-live-feedback', onFeedback);
  window.addEventListener('apr-live-feedback', onFeedback);

  /* ---------- 5. captura del clic ---------- */

  document.addEventListener('click', (ev) => {
    let info = null;
    try { info = sideOfClick(ev.target); } catch (e) { info = null; }
    if (!info) return;
    // Abrimos la ventana ya (sin esperar a red): el feedback puede llegar en ms.
    openWindow(info, null);
    askBackground(info).then((resolved) => {
      if (resolved && (resolved.winner || resolved.models)) {
        expected = { ...info, resolvedWinner: resolved.winner || '' };
        // Reanunciamos con los nombres ya resueltos
        announce({
          phase: 'intent',
          side: info.side,
          label: info.label,
          winner: resolved.winner || '',
          loser: resolved.loser || '',
          models: resolved.models || [],
          convId: conversationId(),
          url: location.href,
          ts: Date.now()
        });
      }
    });
    // Si los nombres estaban ocultos ("Asistente A/B", "Opción A/B"), Arena los revela
    // en el DOM tras votar: comprobamos periódicamente por si el sniffer no los captó.
    if (info.side !== 'bad' && info.side !== 'unknown') {
      [450, 1200, 2500, 4500].forEach((d) => setTimeout(() => {
        if (!expected || Date.now() > windowOpenUntil) return;
        const dom = domSideNames();
        if (dom.a && dom.b && !isPlaceholder(dom.a) && !isPlaceholder(dom.b)) {
          onFeedback({
            detail: JSON.stringify({
              models: [
                { id: dom.a, name: dom.a, position: 'a' },
                { id: dom.b, name: dom.b, position: 'b' }
              ],
              url: location.href,
              ts: Date.now()
            })
          });
        }
      }, d));
    }
  }, true);

  /* ---------- 6. arranque: resolver pendientes al cargar ---------- */

  loadPending().then(() => {
    if (!pendingVote) return;
    // Pedimos al sniffer que reemita sus feedbacks en memoria; si alguno encaja
    // con el lado pendiente, onFeedback lo resolverá y lo guardará.
    try {
      window.dispatchEvent(new Event('apr-replay-feedback'));
    } catch (e) { /* noop */ }
  });

  // Teclado: algunos flujos votan con atajos (1/2/3)
  document.addEventListener('keydown', (ev) => {
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const map = { '1': 'a', '2': 'b', '3': 'tie' };
    const side = map[ev.key];
    if (!side) return;
    const active = document.activeElement;
    if (active && /input|textarea|select/i.test(active.tagName)) return;
    if (!document.querySelector('[data-perf-target="vote"]')) return;
    openWindow({ side, label: ev.key }, null);
  }, true);
})();
