/* Arena Personal Rank — puente + tarjeta flotante (mundo aislado)
 *
 * Este script NO modifica la interfaz de Arena salvo una tarjeta flotante
 * opcional (arrastrable, con X para cerrarla) y un aviso tras capturar un voto.
 */
(() => {
  if (!globalThis.browser && globalThis.chrome) globalThis.browser = globalThis.chrome;
  if (window.__aprContent) return;
  window.__aprContent = true;

  const send = (msg) => {
    try {
      return browser.runtime.sendMessage(msg).catch(() => null);
    } catch (e) {
      return Promise.resolve(null);
    }
  };

  /* ---------- 1. reenvío de lo que captura el sniffer ---------- */

  window.addEventListener('apr-vote', (ev) => {
    let detail = ev.detail;
    if (typeof detail === 'string') {
      try { detail = JSON.parse(detail); } catch (e) { detail = null; }
    }
    if (!detail) return;
    send({ type: 'apr:capture', payload: detail }).then((res) => {
      if (res && res.added) {
        toast(`Voto registrado · ${detail.winner || 'sin ganador'}`, detail);
        refreshCard();
      }
    });
  });

  document.addEventListener('apr-scan-result', (ev) => {
    try {
      const parsed = JSON.parse(ev.detail);
      if (parsed.count) toast(`Escaneo de la página: ${parsed.count} voto(s) encontrados`, null, 'warn');
    } catch (e) { /* noop */ }
  });

  // El observador avisa de un clic de voto: abrimos la ventana "en vivo" del
  // sniffer para que lo siguiente que llegue se trate como voto recién emitido.
  document.addEventListener('apr-live-vote', async (ev) => {
    let payload = null;
    try { payload = JSON.parse(ev.detail); } catch (e) { return; }

    if (payload.phase === 'intent') {
      try {
        window.dispatchEvent(new CustomEvent('apr-live-intent', { detail: '15000' }));
      } catch (e) { /* noop */ }
      pendingIntent = payload;
      return;
    }

    if (payload.phase === 'feedback') {
      if (!payload.live) return; // histórico: aquí no se guarda nada
      const v = payload.vote || {};
      const payload2 = {
        winner: v.winner || (pendingIntent && pendingIntent.winner) || '',
        loser: v.loser || (pendingIntent && pendingIntent.loser) || '',
        models: v.models && v.models.length
          ? v.models
          : (pendingIntent && pendingIntent.models) || [],
        prompt: v.prompt || '',
        url: v.url || location.href,
        ts: v.ts || Date.now(),
        source: 'capture'
      };
      const res = await send({ type: 'apr:capture', payload: payload2 });
      if (res && res.added) {
        toast(`Voto registrado · ${payload2.winner || 'sin ganador'}`, payload2);
        refreshCard();
      }
      pendingIntent = null;
    }
  });

  document.addEventListener('apr-harvest-live', (ev) => {
    try {
      const parsed = JSON.parse(ev.detail);
      send({ type: 'apr:harvest', payload: parsed.data || [] });
    } catch (e) { /* noop */ }
  });

  document.addEventListener('apr-records', (ev) => {
    try {
      const parsed = JSON.parse(ev.detail);
      send({ type: 'apr:harvest', payload: parsed.data || [] });
    } catch (e) { /* noop */ }
  });

  /* ---------- 2. estilos (shadow DOM: no contaminamos la web) ---------- */

  let pendingIntent = null;

  const HOST_ID = 'apr-host';
  let shadow = null;
  let card = null;

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
    .card {
      position: fixed; z-index: 2147483000; width: 258px;
      border-radius: 14px; overflow: hidden;
      background: #0e1117; color: #e8edf6; border: 1px solid #263042;
      box-shadow: 0 12px 40px rgba(0,0,0,.45); font-size: 12px;
    }
    .hd { display:flex; align-items:center; gap:6px; padding:8px 10px; background:#141a24;
      border-bottom:1px solid #263042; cursor: grab; user-select: none; }
    .hd.dragging { cursor: grabbing; }
    .dot { width:14px; height:14px; border-radius:4px; background:linear-gradient(135deg,#7c5cff,#22d3a6); flex:0 0 auto; }
    .hd b { font-size:12px; letter-spacing:.02em; }
    .hd .sp { flex:1; }
    .btn { cursor:pointer; border:1px solid #2c3648; background:#1b2330; color:#cbd5e1;
      border-radius:7px; padding:3px 7px; font-size:11px; font-family:inherit; }
    .btn:hover { background:#243044; color:#fff; }
    .btn.close { padding:3px 8px; font-size:12px; line-height:1; }
    .btn.close:hover { background:#3a1d20; border-color:#5b2b2f; color:#ffb4b6; }
    .rows { padding:8px 10px; display:flex; flex-direction:column; gap:6px; }
    .row { display:grid; grid-template-columns: 16px 1fr auto; gap:6px; align-items:center; }
    .rk { color:#7c8aa5; font-variant-numeric: tabular-nums; }
    .nm { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .el { color:#9fb3d1; font-variant-numeric: tabular-nums; }
    .bar { height:4px; border-radius:3px; background:#1c2534; grid-column: 1 / -1; overflow:hidden; }
    .bar > i { display:block; height:100%; background:linear-gradient(90deg,#7c5cff,#22d3a6); }
    .ft { display:flex; gap:6px; padding:0 10px 9px; }
    .ft .btn { flex:1; text-align:center; }
    .toast {
      position: fixed; left: 16px; bottom: 16px; z-index: 2147483000;
      max-width: 258px; background:#111827; color:#e8edf6; border:1px solid #22d3a6;
      border-radius: 10px; padding:8px 10px; font-size:11.5px; box-shadow: 0 10px 30px rgba(0,0,0,.4);
    }
    .toast b { color:#22d3a6; }
    .form { display:flex; flex-direction:column; gap:6px; }
    label { font-size:10.5px; color:#8ea2bd; text-transform:uppercase; letter-spacing:.05em; }
    input, select, textarea { width:100%; background:#141a24; color:#e8edf6; border:1px solid #2c3648;
      border-radius:7px; padding:5px 7px; font-size:11.5px; font-family:inherit; }
    textarea { resize:vertical; min-height:44px; }
    .muted { color:#7c8aa5; font-size:10.5px; }
    .hidden { display:none !important; }
  `;

  function ensureHost() {
    if (shadow) return shadow;
    const old = document.getElementById(HOST_ID);
    if (old) old.remove();
    const host = document.createElement('div');
    host.id = HOST_ID;
    const root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CSS;
    root.append(style);
    (document.body || document.documentElement).append(host);
    shadow = root;
    return shadow;
  }

  /* ---------- 3. posición: arrastrable y persistente ---------- */

  const POS_KEY = 'apr.cardPos';

  async function loadPos() {
    try {
      const r = await browser.storage.local.get(POS_KEY);
      const p = r[POS_KEY];
      if (p && Number.isFinite(p.left) && Number.isFinite(p.top)) return p;
    } catch (e) { /* noop */ }
    return null;
  }

  function savePos(left, top) {
    try {
      browser.storage.local.set({ [POS_KEY]: { left: Math.round(left), top: Math.round(top) } });
    } catch (e) { /* noop */ }
  }

  function clampToViewport(left, top, el) {
    const w = el.offsetWidth || 258;
    const h = el.offsetHeight || 120;
    const maxLeft = Math.max(0, window.innerWidth - w - 8);
    const maxTop = Math.max(0, window.innerHeight - h - 8);
    return { left: Math.min(Math.max(8, left), maxLeft), top: Math.min(Math.max(8, top), maxTop) };
  }

  function applyPos(el, pos) {
    if (!pos) {
      // por defecto: abajo a la izquierda, con un hueco para no tapar el composer
      const d = clampToViewport(16, window.innerHeight - (el.offsetHeight || 120) - 90, el);
      el.style.left = d.left + 'px';
      el.style.top = d.top + 'px';
      el.style.bottom = 'auto';
      return;
    }
    const d = clampToViewport(pos.left, pos.top, el);
    el.style.left = d.left + 'px';
    el.style.top = d.top + 'px';
    el.style.bottom = 'auto';
  }

  /** Posición real de la tarjeta: el rect si hay layout, si no el estilo inline. */
  function currentPos(el) {
    const rect = el.getBoundingClientRect();
    if (rect.width || rect.height) return { left: rect.left, top: rect.top };
    const left = parseFloat(el.style.left);
    const top = parseFloat(el.style.top);
    return {
      left: Number.isFinite(left) ? left : 16,
      top: Number.isFinite(top) ? top : 16
    };
  }

  function makeDraggable(el, handle) {
    let startX = 0;
    let startY = 0;
    let originX = 0;
    let originY = 0;
    let dragging = false;

    const onDown = (ev) => {
      // No arrastrar si se pulsa un botón del header
      if (ev.target.closest('button')) return;
      if (ev.button !== 0 && ev.pointerType === 'mouse') return;
      const rect = currentPos(el);
      startX = ev.clientX;
      startY = ev.clientY;
      originX = rect.left;
      originY = rect.top;
      dragging = true;
      handle.classList.add('dragging');
      try { handle.setPointerCapture(ev.pointerId); } catch (e) { /* noop */ }
      ev.preventDefault();
    };

    const onMove = (ev) => {
      if (!dragging) return;
      const next = clampToViewport(originX + (ev.clientX - startX), originY + (ev.clientY - startY), el);
      el.style.left = next.left + 'px';
      el.style.top = next.top + 'px';
      ev.preventDefault();
    };

    const onUp = (ev) => {
      if (!dragging) return;
      dragging = false;
      handle.classList.remove('dragging');
      try { handle.releasePointerCapture(ev.pointerId); } catch (e) { /* noop */ }
      const pos = currentPos(el);
      savePos(pos.left, pos.top);
    };

    handle.addEventListener('pointerdown', onDown);
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);

    // Respaldo con ratón para navegadores/entornos sin Pointer Events
    if (!window.PointerEvent) {
      handle.addEventListener('mousedown', (ev) => {
        if (ev.target.closest('button')) return;
        const rect = currentPos(el);
        const sx = ev.clientX;
        const sy = ev.clientY;
        const move = (e2) => {
          const next = clampToViewport(rect.left + (e2.clientX - sx), rect.top + (e2.clientY - sy), el);
          el.style.left = next.left + 'px';
          el.style.top = next.top + 'px';
        };
        const up = () => {
          document.removeEventListener('mousemove', move);
          document.removeEventListener('mouseup', up);
          const r2 = currentPos(el);
          savePos(r2.left, r2.top);
        };
        document.addEventListener('mousemove', move);
        document.addEventListener('mouseup', up);
        ev.preventDefault();
      });
    }
  }

  window.addEventListener('resize', () => {
    if (!card) return;
    const rect = currentPos(card);
    const next = clampToViewport(rect.left, rect.top, card);
    card.style.left = next.left + 'px';
    card.style.top = next.top + 'px';
  });

  /* ---------- 4. tarjeta flotante con tu top-3 ---------- */

  async function refreshCard() {
    // Si el usuario la ha cerrado, no reaparece hasta que la vuelva a pedir.
    const local = await browser.storage.local.get(['apr.cardClosed', 'apr.cardPos']);
    if (local['apr.cardClosed']) {
      if (card) card.classList.add('hidden');
      return;
    }
    const st = await send({ type: 'apr:state' });
    if (!st || !st.enabled) {
      if (card) card.classList.add('hidden');
      return;
    }

    const firstBuild = !card;
    const root = ensureHost();
    if (!card) {
      card = document.createElement('div');
      card.className = 'card';
      root.append(card);
    }
    card.classList.remove('hidden');

    const top = (st.top || []).slice(0, 3);
    const rows = top.length
      ? top.map((m, i) => `
        <div class="row">
          <span class="rk">${i + 1}</span>
          <span class="nm" title="${esc(m.name)}">${esc(m.name)}</span>
          <span class="el">${Math.round(m.rating)}</span>
          <span class="bar"><i style="width:${m.bar}%"></i></span>
        </div>`).join('')
      : `<div class="muted">Aún sin votos capturados aquí.</div>`;

    card.innerHTML = `
      <div class="hd" data-drag title="Arrastra para mover">
        <span class="dot"></span><b>Mi ranking</b>
        <span class="sp"></span>
        <span class="muted" data-count>${st.total} votos</span>
        <button class="btn close" data-act="close" title="Cerrar (puedes recuperarla en el popup)" aria-label="Cerrar">✕</button>
      </div>
      <div class="rows">${rows}</div>
      <div class="ft">
        <button class="btn" data-act="panel">Abrir panel</button>
        <button class="btn" data-act="note">Anotar</button>
      </div>`;

    const handle = card.querySelector('[data-drag]');
    if (firstBuild) makeDraggable(card, handle);
    applyPos(card, local['apr.cardPos'] || null);

    card.querySelectorAll('[data-act]').forEach((b) => {
      b.addEventListener('click', async (e) => {
        e.stopPropagation();
        e.preventDefault();
        const act = b.dataset.act;
        if (act === 'close') {
          card.classList.add('hidden');
          await browser.storage.local.set({ 'apr.cardClosed': true });
        } else if (act === 'panel') {
          send({ type: 'apr:openPanel' });
        } else if (act === 'note') {
          showNoteForm({});
        }
      });
    });
  }

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /* ---------- 5. aviso tras capturar ---------- */

  let toastTimer = null;
  function toast(text, detail, kind) {
    const root = ensureHost();
    const old = root.querySelector('.toast');
    if (old) old.remove();
    const el = document.createElement('div');
    el.className = 'toast';
    if (kind === 'warn') el.style.borderColor = '#f0b429';
    el.innerHTML = `<div><b>${kind === 'warn' ? '🔍' : '✓'}</b> ${esc(text)}</div>
      <div class="muted" style="margin-top:4px">${kind === 'warn'
        ? 'Ábrelo en el panel → Modo espía para confirmarlos.'
        : 'Añade el por qué y la tarea para que el ranking tenga sentido.'}</div>
      <div class="form" style="margin-top:6px;flex-direction:row;gap:6px">
        <button class="btn" data-act="note" style="flex:1">Anotar ahora</button>
        <button class="btn" data-act="close">Luego</button>
      </div>`;
    root.append(el);
    el.querySelector('[data-act="note"]').addEventListener('click', () => {
      showNoteForm(detail);
      el.remove();
    });
    el.querySelector('[data-act="close"]').addEventListener('click', () => el.remove());
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.remove(), 9000);
  }

  /* ---------- 6. mini-formulario de nota en la propia página ---------- */

  function showNoteForm(detail) {
    const root = ensureHost();
    const old = root.querySelector('.toast');
    if (old) old.remove();
    const models = (detail && detail.models ? detail.models : []).map((m) => m.name);
    const guessed = models.find((m) => m !== (detail && detail.winner)) || '';
    const box = document.createElement('div');
    box.className = 'toast';
    box.innerHTML = `
      <div class="form">
        <b style="font-size:12px">Anotar decisión</b>
        <label>Ganó</label>
        <input id="w" value="${esc((detail && detail.winner) || '')}" placeholder="modelo ganador">
        <label>Perdió / rival</label>
        <input id="l" value="${esc((detail && detail.loser) || guessed)}" placeholder="rival">
        <label>Para qué tarea</label>
        <select id="t">
          <option value="codigo">Código</option>
          <option value="copy">Redacción / copy</option>
          <option value="investigacion">Investigación</option>
          <option value="diseno">Diseño / UI</option>
          <option value="datos">Datos / análisis</option>
          <option value="imagen">Imagen</option>
          <option value="audio">Audio</option>
          <option value="producto">Producto / estrategia</option>
          <option value="otros" selected>Otros</option>
        </select>
        <label>Por qué</label>
        <select id="r">
          <option value="mejor_resultado">Mejor resultado final</option>
          <option value="diseno">Mejor diseño / forma</option>
          <option value="funciona">Funciona mejor en la práctica</option>
          <option value="menos_correcciones">Necesitó menos correcciones</option>
          <option value="mas_rapido">Más rápido</option>
          <option value="mas_claro">Más claro / explica mejor</option>
          <option value="preferencia">Gusto personal</option>
          <option value="otro" selected>Otro</option>
        </select>
        <label>Nota</label>
        <textarea id="n" maxlength="400" placeholder="Qué te hizo decidir..."></textarea>
        <div style="display:flex;gap:6px">
          <button class="btn" id="save" style="flex:1">Guardar</button>
          <button class="btn" id="cancel">Cancelar</button>
        </div>
      </div>`;
    root.append(box);
    box.querySelector('#cancel').addEventListener('click', () => box.remove());
    box.querySelector('#save').addEventListener('click', async () => {
      const payload = {
        winner: box.querySelector('#w').value,
        loser: box.querySelector('#l').value,
        taskType: box.querySelector('#t').value,
        reason: box.querySelector('#r').value,
        rationale: box.querySelector('#n').value,
        models,
        prompt: (detail && detail.prompt) || '',
        url: (detail && detail.url) || location.href,
        ts: (detail && detail.ts) || Date.now(),
        source: 'capture'
      };
      await send({ type: 'apr:capture', payload });
      box.remove();
      refreshCard();
    });
  }

  /* ---------- 7. mensajes desde el background ---------- */

  browser.runtime.onMessage.addListener((msg, _sender, respond) => {
    if (!msg || !msg.type) return;
    if (msg.type === 'apr:turnModels') {
      // Pregunta al sniffer por los modelos del último turno de esta conversación
      const onResult = (ev) => {
        document.removeEventListener('apr-turn-models-result', onResult);
        try {
          respond(JSON.parse(ev.detail));
        } catch (e) {
          respond({ models: [] });
        }
      };
      document.addEventListener('apr-turn-models-result', onResult);
      window.dispatchEvent(new Event('apr-turn-models'));
      setTimeout(() => {
        document.removeEventListener('apr-turn-models-result', onResult);
        respond({ models: [] });
      }, 900);
      return true;
    }
    if (msg.type === 'apr:requestHarvest') {
      window.dispatchEvent(new Event('apr-capture'));
      respond({ ok: true });
      return true;
    }
    if (msg.type === 'apr:scanPageHtml') {
      window.dispatchEvent(new CustomEvent('apr-scan-html', { detail: 'force' }));
      setTimeout(() => window.dispatchEvent(new Event('apr-capture')), 1200);
      respond({ ok: true });
      return true;
    }
    if (msg.type === 'apr:refresh') {
      refreshCard();
      respond({ ok: true });
      return true;
    }
    if (msg.type === 'apr:showCard') {
      browser.storage.local.remove('apr.cardClosed').then(() => refreshCard());
      respond({ ok: true });
      return true;
    }
    if (msg.type === 'apr:noteHere') {
      showNoteForm({});
      respond({ ok: true });
      return true;
    }
  });

  /* ---------- 8. arranque ---------- */

  send({ type: 'apr:state' }).then((st) => {
    if (!st) return;
    // Configura el sniffer: modo automático = solo votos emitidos ahora
    try {
      window.dispatchEvent(new CustomEvent('apr-config', {
        detail: JSON.stringify({ onlyLive: st.onlyLive !== false })
      }));
    } catch (e) { /* noop */ }
    if (st.enabled) refreshCard();
  });

  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes['apr.cardClosed'] || changes['apr.cardPos']) return;
    refreshCard();
  });
})();
