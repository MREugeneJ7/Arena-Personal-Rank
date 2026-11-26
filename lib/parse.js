/* Arena Personal Rank — parser de datos de Arena (sin dependencias)
 *
 * Se carga como script clásico (sniffer en mundo MAIN y páginas de la extensión)
 * y expone globalThis.APRParse.
 *
 * Formato real de Arena (Next.js / RSC, visto en una conversación exportada):
 *   conversación = { id, title, messages:[{id, role, content:[{type,text}],
 *                    evaluationId, modelId, participantPosition:'a'|'b',
 *                    pairwiseFeedbackId, createdAt}],
 *                    maskedEvaluations:[...],
 *                    pairwiseFeedbacks:[{id, messageAId, messageBId,
 *                      value:'model_a'|'model_b'|'tie', modelAId, modelBId, arenaId}],
 *                    revealedModels:[{id, organization, publicName, displayName}] }
 *
 * El ganador está en `value` y los nombres se resuelven por id contra
 * revealedModels / messages[].modelId. Además los datos vienen incrustados en
 * el HTML como chunks `self.__next_f.push([1,"..."])`, así que también se puede
 * parsear un HTML guardado con Ctrl+S.
 */
(function (global) {
  'use strict';

  const LIMITS = { text: 12e6, objects: 600, scanChars: 14e6 };

  const A_SIDE = /^(model_?a|a|left|first|response_?a|1)$/i;
  const B_SIDE = /^(model_?b|b|right|second|response_?b|2)$/i;
  const TIE = /^(tie|draw|both|both_?good|equal|same|empate)$/i;
  const BAD = /^(both_?bad|neither|bad|ambos_?malos?)$/i;
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const HEX_ID_RE = /^[0-9a-f]{24,}$/i;

  function isOpaqueId(s) {
    const t = String(s || '').trim();
    return !!t && (UUID_RE.test(t) || HEX_ID_RE.test(t));
  }

  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const safeJson = (t) => { try { return JSON.parse(t); } catch (e) { return null; } };
  const str = (v) => (typeof v === 'string' ? v : '');

  /* ---------- 0. utilidades de texto ---------- */

  /** Devuelve el trozo de `text[start]` en adelante que forma un array/objeto JSON
   *  completo (respeta cadenas y escapes). Si no se cierra, null. */
  function readBalanced(text, start) {
    const open = text[start];
    if (open !== '[' && open !== '{') return null;
    let depth = 0;
    let inStr = false;
    let esc = false;
    const max = Math.min(text.length, start + LIMITS.text);
    for (let i = start; i < max; i++) {
      const ch = text.charCodeAt(i);
      if (inStr) {
        if (esc) esc = false;
        else if (ch === 92) esc = true;
        else if (ch === 34) inStr = false;
        continue;
      }
      if (ch === 34) inStr = true;
      else if (ch === 91 || ch === 123) depth++;
      else if (ch === 93 || ch === 125) {
        depth--;
        if (depth === 0) return text.slice(start, i + 1);
      }
    }
    return null;
  }

  /** Algunas herramientas (y ciertos serializadores) escapan entidades HTML
   *  dentro del texto del script; las deshacemos antes de parsear. */
  function decodeEntities(t) {
    return String(t)
      .replace(/&quot;|&#34;|&#x22;/gi, '"')
      .replace(/&apos;|&#39;|&#x27;/gi, "'")
      .replace(/&lt;|&#60;/gi, '<')
      .replace(/&gt;|&#62;/gi, '>')
      .replace(/&amp;|&#38;/gi, '&');
  }

  /** El RSC escapa una vez de más: \\" -> ", \\\\ -> \ */
  function unescapeDeep(t) {
    return String(t).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  }

  /* ---------- 1. sacar textos con datos del HTML ---------- */

  function textsFromHTML(html) {
    const out = [];
    const seen = new Set();
    const push = (t) => {
      if (!t || t.length < 40 || t.length > LIMITS.text || seen.has(t)) return;
      seen.add(t);
      out.push(t);
    };
    let m;

    // chunks de React Server Components: self.__next_f.push([1,"..."])
    // (escáner con profundidad: un regex ingenuo se corta en el primer `]`)
    const MARK = 'self.__next_f.push(';
    let from = 0;
    let guard = 0;
    while (guard++ < 5000) {
      const at = html.indexOf(MARK, from);
      if (at === -1) break;
      from = at + MARK.length;
      const slice = readBalanced(html, from);
      if (!slice) continue;
      const arr = safeJson(slice);
      if (Array.isArray(arr)) {
        arr.forEach((part) => { if (typeof part === 'string') push(part); });
      }
    }

    // blobs JSON clásicos
    const reJson = /<script[^>]*type=["']application\/(?:ld\+)?json["'][^>]*>([\s\S]*?)<\/script>/gi;
    while ((m = reJson.exec(html))) push(m[1]);
    const reNext = /<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i;
    if ((m = reNext.exec(html))) push(m[1]);

    // cualquier script inline con pistas (por si cambian el transporte)
    const reAny = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
    while ((m = reAny.exec(html))) {
      const t = m[1];
      if (t.length > 200 && /pairwiseFeedback|revealedModels|"winner"|model_a/.test(t)) push(t);
    }
    return out;
  }

  /* ---------- 2. localizar objetos JSON dentro de un texto ---------- */

  function findObjects(text, needles, limit = LIMITS.objects) {
    const found = [];
    const stack = [];
    let inStr = false;
    let esc = false;
    const max = Math.min(text.length, LIMITS.scanChars);

    for (let i = 0; i < max; i++) {
      const ch = text.charCodeAt(i);
      if (inStr) {
        if (esc) esc = false;
        else if (ch === 92) esc = true; // \
        else if (ch === 34) inStr = false; // "
        continue;
      }
      if (ch === 34) inStr = true;
      else if (ch === 123) stack.push(i); // {
      else if (ch === 125) { // }
        const start = stack.pop();
        if (start === undefined) continue;
        const body = text.slice(start, i + 1);
        if (body.length > 200 && needles.some((n) => body.indexOf(n) !== -1)) {
          const parsed = safeJson(body) || safeJson(unescapeDeep(body)) || safeJson(unescapeDeep(unescapeDeep(body)));
          if (parsed) found.push(parsed);
          if (found.length >= limit) break;
        }
      }
    }
    return found;
  }

  /* ---------- 2b. nombres enmascarados (modo código) ---------- */

  // En modo código/batalla Arena oculta los modelos: «Opción A», «Asistente A», «Model A»…
  const PLACEHOLDER = /^(opci[oó]n|option|respuesta|response|modelo|model|answer|assistant|asistente)\s*[-_#]?\s*([ab12]|[ivx]+)$/i;

  function isPlaceholderName(name) {
    const n = String(name || '').trim();
    if (!n) return false;
    if (PLACEHOLDER.test(n)) return true;
    if (/^(a|b|model_?a|model_?b)$/i.test(n)) return true;
    return false;
  }

  /* ---------- 3. nombres de modelo ---------- */

  function nameOfModel(x) {
    if (typeof x === 'string') return x.trim();
    if (!isObj(x)) return '';
    const names = [x.displayName, x.publicName, x.name, x.slug, x.label, x.title];
    for (const n of names) if (typeof n === 'string' && n.trim()) return n.trim();
    if (isObj(x.model)) return nameOfModel(x.model);
    return '';
  }

  function textOfMessage(m) {
    if (!m) return '';
    const c = m.content;
    if (typeof c === 'string') return c;
    if (Array.isArray(c)) {
      return c
        .map((part) => (typeof part === 'string' ? part : (isObj(part) ? str(part.text) || str(part.content) : '')))
        .filter(Boolean)
        .join(' ');
    }
    return str(m.text) || str(m.prompt);
  }

  function conversationContext(conv) {
    const msgs = Array.isArray(conv.messages) ? conv.messages : [];
    const byId = new Map();
    const names = new Map();
    const sideByModel = new Map();

    msgs.forEach((m) => {
      if (!isObj(m)) return;
      if (m.id) byId.set(String(m.id), m);
      if (m.modelId) {
        const nm = nameOfModel(m);
        if (nm) names.set(String(m.modelId), nm);
      }
      if (m.modelId && (m.participantPosition === 'a' || m.participantPosition === 'b')) {
        sideByModel.set(m.participantPosition, String(m.modelId));
      }
    });
    (conv.revealedModels || []).forEach((rm) => {
      if (!isObj(rm) || !rm.id) return;
      const nm = nameOfModel(rm);
      if (nm) names.set(String(rm.id), nm);
    });

    const userByEval = new Map();
    msgs.forEach((m) => {
      if (!isObj(m) || m.role !== 'user' || !m.evaluationId) return;
      const key = String(m.evaluationId);
      if (!userByEval.has(key)) userByEval.set(key, m);
    });

    return { msgs, byId, names, sideByModel, userByEval, title: str(conv.title), id: str(conv.id) };
  }

  /* ---------- 4. un feedback de Arena -> un voto ---------- */

  function voteFromFeedback(fb, ctx, opts) {
    if (!isObj(fb)) return null;

    const raw = String(fb.value ?? fb.vote ?? fb.choice ?? fb.preference ?? '').trim();
    let side = A_SIDE.test(raw) ? 'a' : B_SIDE.test(raw) ? 'b' : TIE.test(raw) ? 'tie' : BAD.test(raw) ? 'bad' : null;

    const aId = str(fb.modelAId) || str(fb.model_a_id) || str(fb.leftModelId) || ctx.sideByModel.get('a') || '';
    const bId = str(fb.modelBId) || str(fb.model_b_id) || str(fb.rightModelId) || ctx.sideByModel.get('b') || '';

    const aRaw = ctx.names.get(aId) || nameOfModel(fb.modelA) || str(fb.modelAName) || str(fb.model_a_name);
    const bRaw = ctx.names.get(bId) || nameOfModel(fb.modelB) || str(fb.modelBName) || str(fb.model_b_name);
    const aName = isOpaqueId(aRaw) ? '' : aRaw;
    const bName = isOpaqueId(bRaw) ? '' : bRaw;

    // Sin `value`: probamos suertes con ids de mensaje elegidos.
    if (!side) {
      const chosen = str(fb.selectedMessageId) || str(fb.winnerMessageId) || str(fb.chosenMessageId);
      if (chosen && chosen === str(fb.messageAId)) side = 'a';
      else if (chosen && chosen === str(fb.messageBId)) side = 'b';
      else if (fb.isTie || fb.tie) side = 'tie';
    }

    // Contexto: prompt y fecha de la ronda a la que pertenece el feedback.
    const msgA = ctx.byId.get(str(fb.messageAId));
    const msgB = ctx.byId.get(str(fb.messageBId));
    let prompt = '';
    let ts = 0;
    const evalId = (msgA && msgA.evaluationId) || (msgB && msgB.evaluationId) || str(fb.evaluationId);
    if (evalId && ctx.userByEval.has(String(evalId))) {
      const um = ctx.userByEval.get(String(evalId));
      prompt = textOfMessage(um);
      ts = Date.parse(um.createdAt || '') || 0;
    }
    if (!prompt) {
      const firstUser = ctx.msgs.find((m) => isObj(m) && m.role === 'user');
      prompt = textOfMessage(firstUser);
      if (!ts && firstUser) ts = Date.parse(firstUser.createdAt || '') || 0;
    }
    if (!ts) ts = Date.parse((msgA && msgA.createdAt) || (msgB && msgB.createdAt) || '') || 0;

    let winner = side === 'a' ? aName : side === 'b' ? bName : '';
    let loser = side === 'a' ? bName : side === 'b' ? aName : '';
    // Modo código: si los nombres son «Opción A/B» el voto no es utilizable todavía.
    if (isPlaceholderName(winner)) winner = '';
    if (isPlaceholderName(loser)) loser = '';

    // `position` permite resolver el lado elegido sin ambigüedad (modo código).
    // Nunca metemos un UUID como `name`: si no hay nombre real, queda vacío.
    const models = [];
    if (aName || aId) models.push({ id: aId || aName, name: aName, position: 'a' });
    if (bName || bId) models.push({ id: bId || bName, name: bName, position: 'b' });
    if (!models.length && !prompt) return null;

    const isDraw = side === 'tie' || side === 'bad';
    const hasBothNames = !!(aName && bName);
    const tag = side === 'tie' ? '·empate' : side === 'bad' ? '·ambos_malos' : side ? '' : '·sin_lado';
    const id = 'fb_' + (str(fb.id) || (aId + bId + ts).slice(0, 40) || Math.random().toString(36).slice(2));
    return {
      id,
      key: 'fb:' + (str(fb.id) || [prompt.slice(0, 80), aId, bId, raw].join('|')),
      ts: ts || Date.now(),
      winner,
      loser,
      models,
      prompt: prompt.slice(0, 600),
      url: opts.url || (ctx.id ? 'https://arena.ai/c/' + ctx.id : ''),
      source: 'capture',
      rawType: 'pairwise' + tag + (hasBothNames ? '' : '·sin_nombre'),
      unresolved: isDraw ? !hasBothNames : (!winner || !loser)
    };
  }

  /* ---------- 5. detección genérica (otros endpoints de Arena) ---------- */

  const WIN_KEYS = ['winner', 'selected', 'preferred', 'choice', 'picked', 'chosen'];
  const LOSE_KEYS = ['loser', 'rejected', 'discarded'];
  const MODEL_KEYS = ['model', 'modelName', 'modelId', 'modelSlug', 'modelDisplayName'];

  function modelsFromNode(node) {
    const out = [];
    const push = (m) => {
      const nm = nameOfModel(m);
      if (!nm || isOpaqueId(nm) || isPlaceholderName(nm)) return;
      if (!out.some((x) => x.name.toLowerCase() === nm.toLowerCase())) {
        out.push({ id: (isObj(m) && str(m.id)) || nm, name: nm });
      }
    };
    ['models', 'responses', 'outputs', 'candidates', 'generations', 'completions'].forEach((k) => {
      const v = node[k];
      if (Array.isArray(v)) v.slice(0, 8).forEach(push);
      else if (isObj(v) || typeof v === 'string') push(v);
    });
    ['a', 'b', 'left', 'right', 'modelA', 'modelB', 'firstModel', 'secondModel'].forEach((k) => {
      const v = node[k];
      if (isObj(v) || typeof v === 'string') push(v);
    });
    MODEL_KEYS.forEach((k) => {
      const v = node[k];
      if (typeof v === 'string' && v.trim()) push(v);
      else if (isObj(v)) push(v);
    });
    return out;
  }

  function voteFromGenericNode(node, opts) {
    if (!isObj(node)) return null;
    const pick = (keys) => {
      for (const k of keys) {
        const v = node[k];
        const nm = nameOfModel(v);
        if (nm) return nm;
      }
      return '';
    };
    let winner = pick(WIN_KEYS);
    let loser = pick(LOSE_KEYS);
    if (isOpaqueId(winner) || isPlaceholderName(winner)) winner = '';
    if (isOpaqueId(loser) || isPlaceholderName(loser)) loser = '';
    const models = modelsFromNode(node);
    // `winner: 'a'` / `'model_b'`
    if (winner && (A_SIDE.test(winner) || B_SIDE.test(winner) || TIE.test(winner)) && models.length >= 2) {
      const idx = A_SIDE.test(winner) ? 0 : B_SIDE.test(winner) ? 1 : -1;
      loser = idx >= 0 ? models[idx === 0 ? 1 : 0].name : '';
      winner = idx >= 0 ? models[idx].name : '';
    }
    if (!winner && models.length < 2) return null;

    const prompt = str(node.prompt) || str(node.text) || str(node.query) || '';
    const ts = Date.parse(node.createdAt || node.created_at || node.timestamp || '') || Number(node.ts) || 0;
    return {
      id: 'gen_' + Math.random().toString(36).slice(2, 10),
      key: 'gen:' + [prompt.slice(0, 80), winner, loser, models.map((m) => m.name).sort().join(',')].join('|'),
      ts: ts || Date.now(),
      winner,
      loser: loser || (models.find((m) => m.name.toLowerCase() !== winner.toLowerCase()) || {}).name || '',
      models,
      prompt: prompt.slice(0, 600),
      url: opts.url || '',
      source: 'capture',
      rawType: 'genérico',
      unresolved: !winner
    };
  }

  /* ---------- 6. recorrer un árbol JSON ---------- */

  /** Recorre el árbol; si `visit` devuelve false, no baja a los hijos. */
  function walkJson(root, visit, depth = 0) {
    if (depth > 8 || root == null) return;
    if (Array.isArray(root)) {
      root.slice(0, 60).forEach((x) => walkJson(x, visit, depth + 1));
      return;
    }
    if (isObj(root)) {
      const descend = visit(root);
      if (descend === false) return;
      Object.keys(root).slice(0, 120).forEach((k) => walkJson(root[k], visit, depth + 1));
    }
  }

  function votesFromObject(root, opts = {}) {
    const out = [];
    const consumed = new Set(); // ids de feedback ya procesados dentro de su conversación
    const push = (v) => { if (v && (v.winner || v.models.length || v.prompt)) out.push(v); };

    walkJson(root, (node) => {
      // a) conversación completa con feedbacks: se procesa entera de una vez
      if (Array.isArray(node.pairwiseFeedbacks) && node.pairwiseFeedbacks.length) {
        const ctx = conversationContext(node);
        node.pairwiseFeedbacks.forEach((fb) => {
          if (isObj(fb) && fb.id) consumed.add(String(fb.id));
          push(voteFromFeedback(fb, ctx, opts));
        });
        return false; // no bajar: los feedbacks ya están contados
      }
      // b) un feedback suelto (respuesta de la API al votar)
      if (node.value !== undefined && (node.modelAId || node.modelBId || node.messageAId || node.messageBId)) {
        if (node.id && consumed.has(String(node.id))) return false;
        push(voteFromFeedback(node, conversationContext({ messages: [] }), opts));
        return false;
      }
      // c) otros formatos
      push(voteFromGenericNode(node, opts));
      return true;
    });

    return out;
  }

  /* ---------- 7. API pública ---------- */

  function dedupe(list) {
    const seen = new Set();
    const out = [];
    list.forEach((v) => {
      if (!v) return;
      const k = v.key || [v.prompt, v.winner, v.loser].join('|');
      if (seen.has(k)) return;
      seen.add(k);
      out.push(v);
    });
    return out;
  }

  /** Votos encontrados en un texto (JSON, RSC, volcado de red…). */
  function fromText(text, opts = {}) {
    if (typeof text !== 'string' || text.length < 20) return [];
    const out = [];

    const whole = safeJson(text);
    if (whole) out.push(...votesFromObject(whole, opts));

    if (!whole) {
      // objetos sueltos dentro de un texto mayor (chunks RSC, logs…)
      findObjects(text, ['"pairwiseFeedbacks"', '"revealedModels"', '"modelAId"', '"evaluationSessionId"'], 40).forEach((obj) => {
        out.push(...votesFromObject(obj, opts));
      });
    }
    return dedupe(out);
  }

  /** Votos encontrados en un HTML de Arena guardado (Ctrl+S) o pegado. */
  function fromHTML(html, opts = {}) {
    if (typeof html !== 'string' || html.length < 40) return [];
    const out = [];
    textsFromHTML(html).forEach((t) => {
      const variants = [t, decodeEntities(t), unescapeDeep(t), unescapeDeep(decodeEntities(t))];
      const done = new Set();
      variants.forEach((v) => {
        if (!v || done.has(v)) return;
        done.add(v);
        out.push(...fromText(v, opts));
      });
    });
    return dedupe(out);
  }

  global.APRParse = {
    fromHTML,
    fromText,
    votesFromObject,
    textsFromHTML,
    findObjects,
    conversationContext,
    nameOfModel,
    dedupe,
    unescapeDeep,
    decodeEntities,
    isPlaceholderName,
    isOpaqueId,
    readBalanced,
    LIMITS
  };
})(typeof window !== 'undefined' ? window : globalThis);
