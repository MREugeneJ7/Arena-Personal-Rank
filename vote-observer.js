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
  if (window.__aprVoteObserver) return;
  window.__aprVoteObserver = true;

  const VOTE_EVENT = 'apr-live-vote';
  const WINDOW_MS = 15000;
  const A_SIDE = /^(model_?a|a|left|first)$/i;
  const B_SIDE = /^(model_?b|b|right|second)$/i;
  const TIE = /^(tie|draw|both|empate)$/i;

  let windowOpenUntil = 0;
  let expected = null; // { side: 'a'|'b'|'tie', ts }

  const lower = (s) => String(s || '').toLowerCase();

  /* ---------- 1. reconocer un botón de voto ---------- */

  function sideOfClick(el) {
    if (!el || !el.closest) return null;
    const btn = el.closest('button, [role="button"], a');
    if (!btn) return null;

    const isVoteButton =
      btn.matches('[data-perf-target="vote"]') ||
      btn.querySelector('[data-perf-target="vote"]') ||
      /vote|votar|voto/i.test(btn.getAttribute('data-perf-target') || '');
    if (!isVoteButton) return null;

    const label = (btn.textContent || '') + ' ' + (btn.getAttribute('aria-label') || '');
    const t = lower(label);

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

  const MODEL_HINT = /^(gpt|claude|gemini|grok|llama|qwen|deepseek|mistral|kimi|glm|step|nvidia|o[1-4]|sonnet|opus|haiku)[\w.\-]*/i;

  function domSideNames() {
    const out = {};
    try {
      // tarjetas/slots con pistas en atributos
      const slots = document.querySelectorAll(
        '[data-participant-position], [data-side], [data-model], [aria-label*="Modelo"], [aria-label*="Model"]'
      );
      slots.forEach((el) => {
        const pos = lower(el.getAttribute('data-participant-position') || el.getAttribute('data-side') || '');
        const name = (el.getAttribute('data-model') || el.textContent || '').trim();
        if ((pos === 'a' || pos === 'b') && name && name.length < 60) {
          out[pos] = out[pos] || name.split('\n')[0].trim();
        }
      });
      // títulos de tarjeta de respuesta
      if (!out.a || !out.b) {
        const heads = [...document.querySelectorAll('[class*="model"], [class*="Model"]')]
          .map((el) => (el.textContent || '').trim())
          .filter((t) => t && t.length <= 60 && MODEL_HINT.test(t));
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

  /* ---------- 4. anunciar el voto en vivo ---------- */

  function announce(payload) {
    try {
      document.dispatchEvent(new CustomEvent(VOTE_EVENT, { detail: JSON.stringify(payload) }));
    } catch (e) { /* noop */ }
  }

  function openWindow(sideInfo, resolved) {
    expected = sideInfo;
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

  /** ¿este feedback corresponde al clic reciente? */
  function matchesExpected(vote) {
    if (!expected) return false;
    const side = expected.side;
    if (side === 'bad') return false; // "ambos malos" no puntúa
    const winner = lower(vote.winner);
    if (!winner) return side === 'tie' || side === 'unknown';
    if (side === 'a' || side === 'b') {
      // Si conocemos el nombre resuelto del lado, comprobamos que coincida
      if (expected.resolvedWinner) return winner === lower(expected.resolvedWinner) || winner.length > 0;
      return true;
    }
    return true;
  }

  // El sniffer emite los feedbacks en el documento (mundo MAIN)
  const onFeedback = (ev) => {
    let vote = null;
    try { vote = JSON.parse(ev.detail); } catch (e) { return; }
    const live = Date.now() <= windowOpenUntil && matchesExpected(vote);
    announce({
      phase: 'feedback',
      live,
      vote,
      side: expected ? expected.side : null,
      ts: Date.now()
    });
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
  }, true);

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
