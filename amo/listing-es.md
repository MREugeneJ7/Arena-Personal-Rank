# Ficha en AMO — textos listos para copiar

> Los campos de AMO están en inglés y en español por separado. Rellena los dos.

---

## Name (máx. 50 caracteres)

```
Arena Personal Rank
```

## Summary / Resumen (máx. 250 caracteres)

**ES**
```
Tu propio leaderboard de modelos con TUS votos de Arena.ai: Elo personal, win rate y head-to-head, con notas de por qué y para qué tarea elegiste cada uno. Todo local, sin cuentas ni servidores.
```

**EN**
```
Your own model leaderboard built from YOUR Arena.ai votes: personal Elo, win rate and head-to-head, with notes on why you picked each one and for which task. All local, no accounts, no servers.
```

---

## Description / Descripción

**ES**

```
Arena.ai te enseña las estadísticas globales. Esta extensión te enseña las tuyas.

Arena Personal Rank registra tus decisiones y te construye un ranking personal de modelos:
Elo calculado solo con tus votos, win rate, duelos directos (head-to-head) y evolución en el
tiempo. La idea es sencilla: el gusto de cada persona influye, así que tu ranking no tiene por
qué coincidir con el global.

QUÉ HACE
• Captura tus votos en Arena sin tocar su interfaz: lee en local los datos que la propia web ya
  recibe cuando votas.
• Anota el POR QUÉ y el PARA QUÉ: cada voto guarda tipo de tarea (código, copy, diseño,
  investigación, datos…) y motivo (mejor resultado, mejor diseño, funciona mejor en la práctica,
  menos correcciones, más rápido, gusto personal…), más una nota libre.
• Leaderboard propio: Elo personal, win rate, head-to-head, gráfico de evolución y desgloses por
  tarea y por motivo.
• Ranking por tarea: filtra por tipo de tarea y recalcula todo el Elo con ese subconjunto. Tu
  mejor modelo para código puede no ser tu mejor modelo para copy.
• Modo espía para decisiones antiguas: escanea tus pestañas abiertas de Arena, o importa un HTML
  de conversación guardado con Ctrl+S. Los votos encontrados se muestran como candidatos que tú
  confirmas antes de guardar.
• Todo editable: corrige ganador, rival, tarea, motivo y nota de cualquier voto. Cada cambio
  recalcula el ranking.
• Exporta a JSON, CSV (Excel) y Markdown; importa con deduplicación.

PRIVACIDAD
Todo se guarda en el almacenamiento local del navegador (browser.storage.local). La extensión no
tiene servidor, no envía datos a ninguna parte, no usa telemetría, no pide cuentas y no recoge
estadísticas de uso. No tiene permisos sobre ningún dominio que no sea arena.ai.

CÓMO FUNCIONA EL RANKING
Cada votación se descompone en duelos 1 contra 1 y se aplica Elo estándar (K configurable, 1000
de inicio). Si la web te ofreció varios modelos y elegiste uno, el elegido se enfrenta a cada
rival; los rivales no se enfrentan entre sí porque de ellos no sabemos nada. Al ser duelos de suma
cero, el Elo total se conserva y el ranking no se desmadra con el tiempo.

AVISO
Proyecto personal e independiente, sin relación con Arena.ai ni con sus responsables. No está
afiliado ni patrocinado por Arena. Los nombres de modelos y las marcas pertenecen a sus dueños.

Código abierto (MIT): Arena.ai cambia con frecuencia, así que si encuentras algún fallo o quieres
ayudar a mejorarlo, por favor repórtalo o envía un Pull Request en:
https://github.com/MREugeneJ7/Arena-Personal-Rank/issues
```

**EN**

```
Arena.ai shows you global statistics. This extension shows you your own.

Arena Personal Rank records your decisions and builds a personal model leaderboard: Elo computed
only from your votes, win rate, head-to-head duels and rating history. The idea is simple:
personal taste matters, so your ranking does not have to match the global one.

WHAT IT DOES
• Captures your Arena votes without touching its interface: it reads, locally, the data the web
  page itself already receives when you vote.
• Captures the WHY and the WHAT FOR: every vote stores a task type (code, copy, design,
  research, data…) and a reason (better result, better design, works better in practice, needed
  fewer corrections, faster, personal preference…), plus a free-form note.
• Your own leaderboard: personal Elo, win rate, head-to-head, rating history chart and breakdowns
  by task and by reason.
• Per-task ranking: filter by task type and re-compute the whole Elo on that subset.
• Spy mode for old decisions: scan your open Arena tabs, or import a conversation HTML saved with
  Ctrl+S. Found votes are shown as candidates you confirm before saving.
• Everything editable: fix the winner, rival, task, reason and note of any vote.
• Export to JSON, CSV and Markdown; import with deduplication.

PRIVACY
Everything is stored in your browser's local storage (browser.storage.local). The extension has
no server, sends no data anywhere, has no telemetry, no accounts and no usage analytics. It has
host permissions for arena.ai only.

HOW THE RANKING WORKS
Each vote is broken down into 1-vs-1 duels and standard Elo is applied (configurable K, starting
at 1000). If the site offered several models and you picked one, the winner is matched against
each rival; rivals are not matched against each other because we know nothing about them. Duels
are zero-sum, so total Elo is preserved and the ranking stays stable over time.

NOTICE
Independent personal project, not affiliated with or endorsed by Arena.ai. Model names and
trademarks belong to their respective owners.

Open source (MIT): Arena.ai changes frequently, so if you spot any bug or want to help improve it,
please report it or submit a Pull Request at:
https://github.com/MREugeneJ7/Arena-Personal-Rank/issues
```

---

## Categoría y etiquetas

- **Categoría**: Productivity (Productividad) — si AMO ofrece "Developer Tools", también encaja.
- **Tags**: `leaderboard`, `ai`, `models`, `elo`, `notes`, `privacy`, `arena`
- **Soporte (Support site)**: https://github.com/MREugeneJ7/Arena-Personal-Rank
- **Support email**: arena-personal-rank@inbox.00000.fyi
- **Privacy policy**: URL pública de `PRIVACY.md` (o la página de GitHub renderizada)

## Licencia del código

El repositorio incluye `LICENSE` (La Licencia del Gato de Schrödinger) y `LICENSE-MIT` como
respaldo. En la ficha de AMO, si el formulario solo admite licencias de una lista cerrada,
elige **MIT** y añade una nota: el código se ofrece además bajo MIT en `LICENSE-MIT`.
Si prefieres evitar preguntas en la revisión, usa MIT como licencia declarada y deja la otra
como curiosidad del repo.

---

## Notas para el revisor / Reviewer notes

Copia esto en el campo **Notes to Reviewer** de la ficha (y otra vez en el comentario de cada
versión que subas):

```
Thanks for reviewing. This extension builds a personal leaderboard from the user's own votes.

1) NO NETWORK TRAFFIC OF ITS OWN
   The extension never sends requests to any server. It declares no remote endpoints, no
   analytics, no telemetry, and no data_collection_permissions beyond "none". Everything is
   stored in browser.storage.local and can be exported or deleted by the user at any time
   (panel → Data tab → Export / Delete everything).

2) WHAT scripts DO
   - background.js (MV3 event page, ES module): injects the two MAIN/ISOLATED scripts into tabs
     whose URL matches the declared host permission (*://arena.ai/*), keeps the toolbar badge
     up to date, and is the only writer to storage.
   - lib/parse.js (injected in world: MAIN): a pure JSON parser. It takes JSON/HTML text and
     returns vote records. No DOM access, no network, no eval.
   - sniffer.js (world: MAIN): READ-ONLY observation of the page. It wraps window.fetch,
     XMLHttpRequest.prototype.open/send to copy the *responses the page already receives*, and
     parses the RSC payload embedded in the page's own HTML. It does not modify requests, does
     not inject UI, and never calls the network itself.
   - content.js (ISOLATED): forwards what the sniffer found to the extension and renders ONE
     optional floating card in a closed shadow root (can be disabled in Options).
   - panel.html / popup.html / options.html: local extension pages only. The HTML import feature
     reads a file the user explicitly selects with Ctrl+S; nothing is uploaded.

3) WHY THE HOST PERMISSION IS NEEDED
   *://arena.ai/* is the only site the extension can act on. There is no <all_urls>, no tabs
     permission, and no broad web access. Scripting is used only on that single origin.

4) HOW TO TEST WITHOUT AN ARENA ACCOUNT
   Download any page from arena.ai, or use the bundled test fixture: open the extension panel →
   "Spy mode" tab → "Choose conversation HTML" and select test/fixtures-arena.html from the
   source zip. It should read votes and show them as candidates.

5) NO OBFUSCATION
   All code is plain, readable JavaScript. The package is built only by zipping source files;
   there is no bundler, minifier or transpiler step.
```

---

## Checklist antes de pulsar «Submit»

- [x] `manifest.json` → `browser_specific_settings.gecko.id` = `arena-personal-rank@inbox.00000.fyi`
      (definitivo: AMO no permite cambiarlo después).
- [ ] `data_collection_permissions: { required: ["none"] }` presente (AMO lo exige desde 2025-11-03).
- [ ] `npx web-ext lint` → 0 errores.
- [ ] ZIP generado con `npm run package` (sin `test/`, `tools/`, `amo/` ni `package.json`).
- [ ] Iconos 48/96/128 PNG en `icons/`.
- [ ] Ficha rellenada en ES y EN.
- [ ] Privacy policy publicada y enlazada (puede ser la página de GitHub Pages o la vista raw del repo).
- [ ] Reviewer notes pegadas.
