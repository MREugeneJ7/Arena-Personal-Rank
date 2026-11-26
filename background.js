/* Arena Personal Rank — background (MV3, service worker en Firefox)
 * Inyecta el sniffer en las pestañas de Arena si el modo automático está
 * activo, y actúa como única puerta de escritura al almacenamiento.
 */
import { KEYS, getSettings, getVotes, addVotes, mutate, getPending, setPending, newId } from './lib/storage.js';
import { computeElo, summary } from './lib/stats.js';
import './lib/parse.js';

const APR = globalThis.APRParse;

const ARENA_TAB = /^https?:\/\/([^/]*\.)?arena\.ai\//i;
const QUEUE_MAX = 400;

function isArena(url) {
  return ARENA_TAB.test(String(url || ''));
}

/* ---------- inyección ---------- */

async function inject(tabId) {
  try {
    // El parser va primero: el sniffer lo necesita (window.APRParse).
    await browser.scripting.executeScript({
      target: { tabId },
      files: ['lib/parse.js'],
      world: 'MAIN',
      injectImmediately: true
    });
  } catch (e) {
    // Sin parser el sniffer no puede funcionar, pero la tarjeta flotante sí
  }
  try {
    await browser.scripting.executeScript({
      target: { tabId },
      files: ['sniffer.js'],
      world: 'MAIN',
      injectImmediately: true
    });
  } catch (e) {
    // sniffer.js es opcional: si falla (CSP, versión de Firefox), seguimos
  }
  try {
    await browser.scripting.executeScript({
      target: { tabId },
      files: ['vote-observer.js'],
      world: 'ISOLATED',
      injectImmediately: true
    });
  } catch (e) {
    /* el observador de clics es opcional */
  }
  try {
    await browser.scripting.executeScript({
      target: { tabId },
      files: ['content.js'],
      world: 'ISOLATED',
      injectImmediately: true
    });
  } catch (e) {
    /* la tarjeta flotante es opcional */
  }
}

async function injectIfArena(tabId, url) {
  if (!isArena(url)) return;
  const settings = await getSettings();
  if (!settings.autoCapture && !settings.autoRender) return;
  inject(tabId);
}

browser.tabs.onUpdated.addListener((tabId, info, tab) => {
  if ((info.status === 'complete' || info.url) && tab) injectIfArena(tabId, info.url || tab.url);
});

/* ---------- insignia ---------- */

async function updateBadge() {
  try {
    const [votes, pending] = await Promise.all([getVotes(), getPending()]);
    const cand = Array.isArray(pending.candidates) ? pending.candidates.length : 0;
    const text = cand ? String(cand) : votes.length ? String(votes.length) : '';
    await browser.action.setBadgeText({ text: text.slice(0, 4) });
    await browser.action.setBadgeBackgroundColor({ color: cand ? '#d97706' : '#7c5cff' });
    await browser.action.setTitle({
      title: cand
        ? `Arena Personal Rank — ${cand} votos viejos por importar`
        : `Arena Personal Rank — ${votes.length} votos guardados`
    });
  } catch (e) { /* noop */ }
}

browser.runtime.onStartup.addListener(updateBadge);
browser.runtime.onInstalled.addListener(updateBadge);
updateBadge();

/* ---------- cola de candidatos del modo espía ---------- */

async function enqueueRecords(list) {
  if (!Array.isArray(list) || !list.length) return { queued: 0 };
  const raw = await browser.storage.local.get(KEYS.queue);
  const queue = Array.isArray(raw[KEYS.queue]) ? raw[KEYS.queue] : [];
  const pending = await getPending();
  const cands = Array.isArray(pending.candidates) ? pending.candidates : [];
  const seen = new Set(cands.map((c) => c.key || c.id));
  let queued = 0;
  const pairOf = (r) => (r.models || []).map((m) => String(m && m.name || '').toLowerCase()).filter(Boolean).sort().join(',');
  for (const rec of list) {
    const key = String(rec.key || rec.id || '');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const isBadName = (s) => !s || (APR && ((APR.isOpaqueId && APR.isOpaqueId(s)) || (APR.isPlaceholderName && APR.isPlaceholderName(s))));
    const realModels = (rec.models || []).filter((m) => m && !isBadName(m.name));
    const winner = isBadName(rec.winner) ? '' : rec.winner;
    const loser = isBadName(rec.loser) ? '' : rec.loser;
    // Un candidato vale si tiene ganador real, o al menos dos modelos con nombre real
    if (!winner && realModels.length < 2) continue;

    const pk = realModels.map((m) => String(m.name).toLowerCase()).sort().join(',');
    // No añadir un DOM incompleto si ya existe un candidato resuelto para la misma URL o pareja
    if (!winner && rec.unresolved && cands.some((c) => !c.unresolved && ((rec.url && c.url === rec.url) || (pk && pairOf(c) === pk)))) {
      continue;
    }
    // Si llega uno resuelto, quitar posibles duplicados DOM incompletos previos de esa misma URL/pareja
    if (winner || !rec.unresolved) {
      for (let i = cands.length - 1; i >= 0; i--) {
        if (cands[i].unresolved && ((rec.url && cands[i].url === rec.url) || (pk && pairOf(cands[i]) === pk))) {
          cands.splice(i, 1);
        }
      }
    }
    cands.push({
      id: rec.id || newId(),
      key,
      ts: Number(rec.ts) || Date.now(),
      winner,
      loser,
      models: realModels,
      prompt: rec.prompt || '',
      url: rec.url || '',
      rawType: rec.rawType || '',
      unresolved: !!rec.unresolved,
      imported: false
    });
    queued++;
  }
  cands.sort((a, b) => b.ts - a.ts);
  pending.candidates = cands.slice(0, 300);
  pending.lastScan = Date.now();
  await setPending(pending);
  await browser.storage.local.set({ [KEYS.queue]: [] });
  await updateBadge();
  return { queued, total: pending.candidates.length };
}

/* ---------- mensajes ---------- */

browser.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || !msg.type) return;

  switch (msg.type) {
    case 'apr:capture': {
      const p = msg.payload || {};
      if (APR && APR.isPlaceholderName && (APR.isPlaceholderName(p.winner) || APR.isPlaceholderName(p.loser))) {
        // Nombres enmascarados (Opción A/B): no se guarda basura.
        return Promise.resolve({ ok: false, reason: 'placeholder' });
      }
      return addVotes([p]).then((r) => {
        updateBadge();
        return { ok: true, ...r };
      });
    }

    case 'apr:harvest':
      return enqueueRecords(msg.payload).then((r) => ({ ok: true, ...r }));

    case 'apr:requestHarvest': {
      return (async () => {
        const tabs = await browser.tabs.query({});
        const arena = tabs.filter((t) => isArena(t.url));
        // 1. Aseguramos sniffer + content script en cada pestaña de Arena
        //    (aunque se abrieran antes de instalar la extensión).
        for (const t of arena) await inject(t.id);
        await new Promise((r) => setTimeout(r, 700));
        // 2. Pedimos a cada pestaña: (a) registros en memoria, (b) parsear su HTML.
        for (const t of arena) {
          browser.tabs.sendMessage(t.id, { type: 'apr:requestHarvest' }).catch(() => {});
          browser.tabs.sendMessage(t.id, { type: 'apr:scanPageHtml' }).catch(() => {});
        }
        await new Promise((r) => setTimeout(r, 900));
        return { ok: true, tabs: arena.length };
      })();
    }

    case 'apr:scanPageHtml': {
      return (async () => {
        const tabs = await browser.tabs.query({});
        const arena = tabs.filter((t) => isArena(t.url));
        for (const t of arena) {
          await inject(t.id);
        }
        await new Promise((r) => setTimeout(r, 800));
        for (const t of arena) {
          browser.tabs.sendMessage(t.id, { type: 'apr:requestHarvest' }).catch(() => {});
          browser.tabs.sendMessage(t.id, { type: 'apr:scanPageHtml' }).catch(() => {});
        }
        await new Promise((r) => setTimeout(r, 2000));
        return { ok: true, tabs: arena.length };
      })();
    }

    case 'apr:resolveVote': {
      return (async () => {
        const side = msg.side || 'unknown';
        const dom = msg.dom || {};
        // 1. Lo que ya sepamos por el DOM (nombres visibles en las tarjetas)
        let aName = dom.a || '';
        let bName = dom.b || '';

        // 2. Si la pestaña tiene el parser, pedirle el último turno de la conversación
        if ((!aName || !bName) && msg.convId && APR) {
          try {
            const tabs = await browser.tabs.query({});
            const tab = tabs.find((t) => isArena(t.url) && String(t.url).includes(msg.convId));
            if (tab) {
              const resp = await browser.tabs.sendMessage(tab.id, { type: 'apr:turnModels' }).catch(() => null);
              if (resp && resp.models && resp.models.length >= 2) {
                aName = aName || resp.models[0].name;
                bName = bName || resp.models[1].name;
              }
            }
          } catch (e) { /* noop */ }
        }

        const models = [aName, bName].filter(Boolean).map((n) => ({ id: n, name: n }));
        let winner = '';
        let loser = '';
        if (side === 'a' && models[0]) { winner = aName; loser = bName; }
        else if (side === 'b' && models[1]) { winner = bName; loser = aName; }

        // 3. Si no hay nombres aún, dejamos el lado esperado para emparejarlo
        //    cuando llegue el feedback (incluye modelAId/modelBId).
        return { ok: true, side, models, winner, loser, aName, bName };
      })();
    }

    case 'apr:state': {
      return (async () => {
        const [votes, settings] = await Promise.all([getVotes(), getSettings()]);
        const elo = computeElo(votes, { kFactor: settings.kFactor });
        const s = summary(votes, elo, settings.minVotes);
        const top = (s.podium.length ? s.podium : elo.models).slice(0, 3);
        return {
          enabled: settings.autoRender,
          canShowCard: settings.autoRender,
          onlyLive: settings.onlyLive,
          total: votes.length,
          top
        };
      })();
    }

    case 'apr:injectCurrent': {
      return (async () => {
        const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
        if (!tab || !isArena(tab.url)) return { ok: false, reason: 'No es una pestaña de arena.ai' };
        await inject(tab.id);
        return { ok: true };
      })();
    }

    case 'apr:openPanel': {
      const url = browser.runtime.getURL('panel.html');
      return browser.tabs.create({ url }).then(() => ({ ok: true }));
    }

    case 'apr:openOptions':
      return browser.runtime.openOptionsPage().then(() => ({ ok: true }));

    case 'apr:showCard': {
      return (async () => {
        await browser.storage.local.remove('apr.cardClosed');
        const tabs = await browser.tabs.query({});
        tabs.filter((t) => isArena(t.url)).forEach((t) => {
          browser.tabs.sendMessage(t.id, { type: 'apr:showCard' }).catch(() => {});
        });
        return { ok: true };
      })();
    }

    case 'apr:hideCard':
      return browser.storage.local.set({ 'apr.cardHidden': true }).then(() => ({ ok: true }));

    default:
      return;
  }
});

browser.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes[KEYS.votes] || changes[KEYS.pending]) updateBadge();
});
