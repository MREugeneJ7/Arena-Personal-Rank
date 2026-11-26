# Arena Personal Rank (extensión de Firefox)

**Tu propio leaderboard de modelos, hecho con tus votos de Arena.ai.** Arena te enseña las estadísticas globales de todo el mundo; esta extensión te enseña las **tuyas**: qué modelos prefieres *tú*, en qué tipo de tareas, y por qué.

> Proyecto irónico-autorreferencial: un ranking personal montado encima de Arena para no depender del ranking global de Arena. Nada sale de tu navegador.
>
> **Código abierto (MIT):** Arena.ai cambia a menudo; si encuentras algún fallo o quieres corregirlo, por favor [abre un issue o envía un Pull Request](https://github.com/MREugeneJ7/Arena-Personal-Rank/issues).

---

## 1. Qué hace

| Función | Detalle |
|---|---|
| **Captura tus decisiones** | Sniffer de solo lectura en las pestañas de `arena.ai`: lee la respuesta que la propia web ya recibe cuando votas. No toca la interfaz de Arena. |
| **Anotar por qué y para qué** | Cada voto admite *tipo de tarea* (código, copy, diseño, investigación…) y *motivo* (mejor resultado, mejor diseño, menos correcciones, más rápido, gusto personal…), más una nota libre. Es la sugerencia de la comunidad: así distingues *por qué* te convence cada modelo y evitas quedarte solo con el recuerdo más llamativo. |
| **Leaderboard propio** | Elo personal + win rate + head-to-head + evolución temporal + desgloses por tarea y por motivo. |
| **Ranking por tarea** | Filtra todo el ranking por tipo de tarea: tu mejor modelo *para código* puede no ser tu mejor modelo *para copy*. |
| **Solo votos nuevos** | El modo automático se dispara cuando pulsas un botón de voto («A es mejor», «B es mejor», empate). Abrir una conversación antigua **no** registra nada: su historial solo aparece como candidato en el modo espía. |
| **Tarjeta movible** | La tarjeta flotante se arrastra desde su cabecera y recuerda la posición. La ✕ la cierra de verdad; se reactiva desde el popup. |
| **Modo espía** | Recupera decisiones antiguas por **dos vías**: (a) escaneando tus pestañas abiertas de Arena —red, payload incrustado y DOM—; (b) **importando un HTML guardado** con `Ctrl+S`, sin necesidad de red ni de tener Arena abierto. |
| **Todo editable** | Puedes corregir el ganador, el rival, la tarea, el motivo y la nota de cualquier voto. Cada cambio recalcula el ranking. |
| **Exportable** | JSON (respaldo completo), CSV (Excel) y Markdown (para pegar tu ranking donde quieras). |

Todo se guarda en `browser.storage.local`. Sin servidor, sin telemetría, sin cuentas.

---

## 2. Instalación

### Opción A — temporal (probar ya)
1. Abre Firefox → `about:debugging#/runtime/this-firefox`
2. **Cargar complemento temporal…**
3. Elige `manifest.json` de esta carpeta.

Se desactiva al cerrar Firefox; perfecto para probar. Requiere Firefox **128 o superior**.

### Opción B — permanente (firma unlisted, 2 minutos y gratis)
1. Genera credenciales en <https://addons.mozilla.org/developers/addon/api/key/>.
2. Firma: `npx web-ext sign --source-dir . --channel unlisted --api-key … --api-secret …`
3. Arrastra el `.xpi` de `web-ext-artifacts/` a Firefox. Instalación permanente, sin catálogo público.

### Opción C — publicar en AMO
Guía completa paso a paso (requisitos de manifest, ficha, revisión, errores típicos):
**[`amo/PUBLICAR-EN-AMO.md`](amo/PUBLICAR-EN-AMO.md)**. Textos listos para copiar en
[`amo/listing-es.md`](amo/listing-es.md), política de privacidad en [`amo/PRIVACY.md`](amo/PRIVACY.md)
y notas para el revisor en [`amo/reviewer-notes.txt`](amo/reviewer-notes.txt).

---

## 3. Uso en 30 segundos

1. Entra en `arena.ai` y vota como siempre.
2. Cuando se registre un voto, la extensión muestra un aviso: **Anotar ahora** (por qué / para qué tarea).
   Si no lo anotas en el momento, el voto se guarda igual y lo completas luego.
3. Pulsa el icono de la extensión → **Abrir panel completo**:
   - **Ranking**: tu clasificación, KPIs, evolución del Elo, detalle por modelo (motivos, tareas donde gana, head-to-head).
   - **Notas**: todas tus decisiones, filtrables y editables.
   - **Modo espía**: recuperar votos viejos.
   - **Datos**: exportar / importar / borrar.

### Atajos y detalles útiles
- **Registrar un voto a mano**: en el popup. Útil si la captura falla o para votos de fuera de Arena.
  El borrador se guarda solo: si cierras el popup no pierdes la nota. `Ctrl/Cmd + Enter` guarda.
- **Inyectar captura en esta pestaña**: si abriste Arena antes de instalar la extensión.
- **Tarjeta flotante**: muestra tu top-3 en la esquina de la página de Arena (se puede apagar en Ajustes;
  es lo único que dibuja la extensión sobre la web).
- **Duplicados**: se descartan automáticamente (mismo prompt + ganador + rival + URL).

---

## 4. Formato real de Arena (lo que el parser entiende)

Inspeccionando una conversación real, Arena (Next.js) entrega tus votaciones así:

```json
{
  "id": "01a1b310-…", "title": "Flappy pong game development",
  "messages": [
    { "id": "01a1b310-ae26-…", "role": "user", "evaluationId": "01a1b310-bc3a-…",
      "content": [{ "type": "text", "text": "Create a flappy pong" }],
      "createdAt": "2026-11-06T22:53:00.87478+00:00" },
    { "id": "01a1b310-ae26-7ba4-…", "role": "assistant",
      "evaluationId": "01a1b310-bc3a-…", "modelId": "01a13b91-…",
      "participantPosition": "a" }
  ],
  "pairwiseFeedbacks": [
    { "id": "01a1b317-…", "messageAId": "01a1b310-ae26-7ba4-…", "messageBId": "01a1b310-ae26-7552-…",
      "value": "model_b", "modelAId": "01a13b91-…", "modelBId": "01a0ca79-…",
      "arenaId": "93843eb2-…" }
  ],
  "revealedModels": [
    { "id": "01a0ca79-…", "publicName": "gpt-6-sol-max", "displayName": "gpt-6-sol-max" }
  ]
}
```

De ahí el parser obtiene, por cada voto:

| Dato | De dónde sale |
|---|---|
| **Ganador** | `value: "model_a"` / `"model_b"` / `"tie"` (también acepta `selected`, `preferred`, `winner`…) |
| **Nombres de modelo** | `modelAId` / `modelBId` → resueltos contra `revealedModels[].displayName` (o `messages[].modelId`) |
| **Prompt de esa ronda** | `messages[]` con `role: "user"` cuyo `evaluationId` coincide con el del feedback |
| **Fecha** | `createdAt` de ese mensaje |
| **Conversación** | `id` → enlace `https://arena.ai/c/<id>` |

Y todo eso viene **incrustado en el HTML** como chunks de React Server Components
(`self.__next_f.push([1,"…"])`), por eso también se puede parsear un HTML guardado.

## 5. Modo automático: solo votos nuevos

Abrir una conversación antigua vuelca en la página el historial completo, incluidos votos viejos. Si eso
se capturara como «voto nuevo», el registro automático sería ruido.

Por eso el modo automático funciona así:

1. `vote-observer.js` escucha el clic en los botones de votación. **Los botones no son iguales en todos
   los modos**:
   - **modo chat**: `button[data-perf-target="vote"]`;
   - **modo código (webdev)**: sin `data-perf-target`; solo se distinguen por la etiqueta
     (`aria-label="A es mejor"`, «B es mejor», «Ambos son buenos», «Ambos son malos»).
2. Al detectarlo, abre una **ventana de 15 segundos** y avisa al sniffer (`apr-live-intent`), que además
   reparsea el HTML a los 300 ms, 1,2 s, 3 s y 6 s por si Arena revela los modelos justo después.
3. Solo lo que llega dentro de esa ventana se guarda y se notifica como voto recién emitido.
4. Lo que aparece fuera de la ventana (historial al cargar, votos viejos de la conversación) va al
   **modo espía** como candidato, nunca al registro automático.

### Nombres enmascarados y votos que tardan en resolverse

En **modo código** Arena oculta los modelos: el panel muestra «Opción A» / «Opción B» y
`revealedModels` llega vacío. Los nombres reales aparecen después, a veces tras cambiar de vista.

- El clic se guarda como **voto pendiente** en `apr.pendingVote` (10 minutos, sobrevive a recargas y
  navegación).
- En cuanto aparece un feedback con nombres reales, se resuelve el lado elegido (`position: 'a'|'b'`) y se
  guarda el voto, **aunque la ventana de 15 s ya haya expirado**.
- `APRParse.isPlaceholderName()` detecta «Opción A/B», «Response A/B», «Model A/B», `model_a`… Un voto
  cuyo ganador sea un placeholder **no se guarda**: es mejor no registrar nada que registrar basura.

Si prefieres el comportamiento antiguo (guardar todo lo que se detecte, incluso nombres enmascarados),
desactiva **«Solo capturar votos emitidos en el momento»** en Ajustes.

## 6. Modo espía: tres vías (y sus límites)

Sé honesto con las expectativas, que es lo que haría un buen ranking:

### (a) Escanear pestañas abiertas
1. La extensión inyecta el sniffer en **cada pestaña de Arena** (también las abiertas antes de instalar).
2. Fuentes: respuestas JSON/RSC de la red, **el payload incrustado en el HTML** de la página y, como último recurso, el DOM.
3. Lo encontrado se guarda como **candidatos**: tú confirmas ganador y tarea, e importas.

### (b) Leer el HTML de esas pestañas
Botón aparte que fuerza un reparseo completo del documento actual (`document.documentElement.outerHTML`).
Útil cuando la conversación ya estaba renderizada antes de instalar la extensión.

### (c) Importar un HTML guardado ⭐ la vía más fiable
1. Abre la conversación en Arena → `Ctrl+S` → «página web completa».
2. Panel → **Modo espía** → **Elegir HTML de una conversación**.
3. Te dice cuántos votos ha leído y los deja como candidatos.

No necesita red, ni sesión, ni que Arena esté abierto: el parser trabaja sobre el fichero.

**Límites reales**
- Solo ve lo que **la pestaña tenga cargado**. Si tu historial vive en el servidor de Arena y solo se carga al
  hacer scroll, tendrás que abrir esas conversaciones (o el historial) y volver a escanear.
- Si Arena no expone los nombres de modelo hasta que se revela la votación, es posible que el candidato llegue
  **sin ganador**: la interfaz te deja escribirlo en dos segundos.
- No hace *scraping* de tu cuenta ni pide credenciales: no hay ninguna llamada a dominios de Arena desde la
  extensión. La red la usa la web, y el sniffer solo la escucha.
- Cambios en la web pueden dejarlo ciego: por eso existe el registro manual y la importación de HTML, que no dependen de la red.
- Si un candidato llega **incompleto** (sin ganador), se marca como tal: escribe el ganador con el desplegable o descártalo.
- «Importar todos» ignora los incompletos: un voto sin ganador no puede puntuar.

---

## 7. Cómo se calcula tu ranking

**Duelos 1-vs-1 a partir de tus votaciones.** Cada votación se descompone en duelos:

- Con ganador: el elegido se enfrenta a cada uno de los rivales (si Arena te dio a elegir entre 2, es el duelo clásico; si te dio 4 y elegiste uno, le ganó a los 3).
- Sin ganador (empate registrado): un duelo empatado por cada pareja.
- Los rivales **no** se enfrentan entre sí: de ellos no sabemos nada, así que no se inventan derrotas.

Cada duelo aplica Elo estándar (`K` configurable, 24 por defecto; 1000 de inicio). Al ser duelos de suma cero,
el Elo total del sistema se conserva: el ranking no se "desmadra" cuando acumulas votos.

- **Win rate** = (victorias + ½ empates) / votaciones.
- **Podio** = solo modelos con al menos *N* votos (configurable, 3 por defecto). Los demás aparecen aparte, marcados como "pocos votos".
- **Filtros**: todo el ranking se recalcula con el subconjunto filtrado (por tarea, motivo o búsqueda de texto). Es decir: puedes ver tu liga *solo de código*.

**Con pocos votos el ranking es ruido.** Con 5 votos, el nº1 significa "ganó un par de veces". A partir de ~30–40 votos empieza a decir algo. Por eso el panel muestra el número de enfrentamientos junto a cada modelo.

---

## 8. Modelo de datos (un voto)

```json
{
  "id": "v_m3k2_ab12cd",
  "ts": 1760000000000,
  "source": "capture | import",
  "task": "Refactoriza el módulo de pagos",
  "prompt": "texto del prompt si se pudo capturar",
  "winner": "claude-sonnet-4.5",
  "loser": "gpt-5",
  "models": [{ "id": "claude-sonnet-4.5", "name": "claude-sonnet-4.5" }, { "id": "gpt-5", "name": "gpt-5" }],
  "taskType": "codigo",
  "reason": "menos_correcciones",
  "rationale": "Necesitó menos correcciones y respetó la API existente.",
  "url": "https://arena.ai/c/...",
  "note": ""
}
```

**Importante:** el nombre del modelo es la clave de agrupación. Si Arena lo escribe de dos formas
(`Claude Sonnet 4.5` y `claude-4-5-sonnet`), para el ranking son dos modelos distintos: edita los votos
afectados y unifica el nombre.

---

## 9. Privacidad y permisos

| Permiso | Para qué |
|---|---|
| `storage` | Guardar tus votos localmente. |
| `activeTab` | Inyectar el capturador cuando pulsas "Inyectar" o al abrir Arena. |
| `scripting` | Inyectar `sniffer.js` / `content.js` en pestañas de Arena. |
| `host_permissions: arena.ai` | Único dominio donde puede actuar. |

- Sin `tabs` global, sin `<all_urls>`, sin acceso a otras webs.
- Sin peticiones salientes: la extensión no tiene servidor ni telemetría.
- Borrado total desde el panel (**Datos → Borrar todo**).

---

## 10. Estructura

```
arena-personal-rank/
├── manifest.json          MV3 (Firefox 128+)
├── background.js          service worker: inyección, insignia, única puerta de escritura
├── sniffer.js             mundo MAIN: hooks de fetch/XHR + HTML/RSC + observer DOM (solo lectura)
├── vote-observer.js       mundo ISOLATED: detecta el clic de voto (chat y código) y resuelve el lado
├── content.js             puente hacia la extensión + tarjeta flotante (shadow DOM)
├── popup.html/js          top-3 y registro manual de votos
├── panel.html/js          panel completo (ranking, notas, espía, datos)
├── options.html/js        ajustes (K, mínimos, captura, tarjeta)
├── ui.css                 estilos compartidos
├── lib/
│   ├── parse.js           parser de Arena (pairwiseFeedbacks + RSC + formatos genéricos)
│   ├── storage.js         almacenamiento, normalización, deduplicación, cola de escritura
│   ├── stats.js           Elo por duelos, win rate, head-to-head, matriz, desgloses
│   └── front.js           utilidades de UI, exportadores, borradores
├── icons/
├── LICENSE                La Licencia del Gato de Schrödinger (con LICENSE-MIT de respaldo)
├── CHANGELOG.md
├── .github/workflows/     ci.yml · release.yml · pages.yml
├── test/                  pruebas de desarrollo (no se empaquetan)
├── tools/
│   ├── build-demo.mjs     genera la demo estática
│   └── package.mjs        genera el ZIP de AMO en dist/
└── amo/                   material de publicación
    ├── PUBLICAR-EN-AMO.md paso a paso
    ├── listing-es.md      textos de la ficha (ES/EN) + notas al revisor
    ├── reviewer-notes.txt
    └── PRIVACY.md         política de privacidad
```

### Desarrollo

```bash
npm install         # una vez: jsdom + web-ext
npm test            # 25 pruebas: parser, motor, almacenamiento, sniffer, vistas y flujo HTML
npm run lint        # web-ext lint: 0 errores
npm run package     # dist/arena-personal-rank-1.1.0.zip listo para AMO
npm run amo:check   # auditoría de requisitos de AMO (24 comprobaciones)
npm run release -- patch           # sube versión, testea, empaqueta y audita
npm run release -- minor --sign    # además firma en AMO (AMO_JWT_ISSUER/SECRET)
npm run release -- patch --tag     # además commit + tag vX.Y.Z (dispara el release)
npm run demo        # regenera demo-arena-personal-rank.html
npm run run         # Firefox con la extensión cargada y recarga en caliente
```

Los fixtures de `test/fixtures-arena.html` y `test/fixtures-conv.json` son un recorte de una
conversación real de Arena (con los textos de las respuestas acortados): si algún día el parser se
rompe, los tests lo dicen.

---

## 11. Limitaciones conocidas / siguientes pasos

- **Bradley-Terry** en vez de Elo para clasificación más estable con pocos datos (el Elo ya es una aproximación online).
- **Ranking por motivo**: "mi favorito para diseño" vs "mi favorito para que funcione" — ya se guarda el dato y se muestra en el detalle, falta vista propia.
- **Captura**: los nombres de modelo dependen de cómo los exponga Arena; puede requerir ajustar patrones.
- **Sesgo de recuerdo**: el modo espía y el registro manual conviven con el auto-capturado; el campo `source` te dice de dónde vino cada voto, para que puedas ponderar.
- **Sin sincronización entre equipos** (a propósito). Si algún día se añade, que sea cifrada de extremo a extremo.

---

## 12. Automatización y repositorio

Repositorio: <https://github.com/MREugeneJ7/Arena-Personal-Rank>

| Script | Qué hace |
|---|---|
| `npm test` | 29 pruebas: parser, Elo, almacenamiento, sniffer, modo en vivo, tarjeta, vistas y flujo HTML |
| `npm run lint` | `web-ext lint` (0 errores) |
| `npm run package` | ZIP limpio en `dist/` (sin tests, tools, amo, .github ni package.json) |
| `npm run amo:check` | Auditoría de los 24 requisitos de AMO, incluido el contenido real del ZIP |
| `npm run release -- patch` | Sube la versión en manifest+package+CHANGELOG, testea, empaqueta y audita |
| `npm run release -- patch --sign` | Además firma en AMO (`AMO_JWT_ISSUER`, `AMO_JWT_SECRET`, `AMO_CHANNEL`) |
| `npm run release -- patch --tag` | Además hace commit y crea el tag `vX.Y.Z` |
| `npm run run` | Firefox con la extensión cargada y recarga en caliente |
| `bash tools/setup-github.sh` | Inicializa git, primer commit y remoto correcto |

### GitHub Actions

- **ci.yml** — en cada push a `main` y en cada PR: tests, lint, empaquetado, auditoría de AMO y
  subida del ZIP como artefacto.
- **release.yml** — al empujar un tag `vX.Y.Z`: comprueba que la versión del manifest coincide con
  el tag, testea, empaqueta y **firma y sube a AMO** con los secretos `AMO_JWT_ISSUER` y
  `AMO_JWT_SECRET` (`AMO_CHANNEL` opcional, por defecto `unlisted`).
- **pages.yml** — publica la demo (`demo-arena-personal-rank.html`) como página del repo.

```bash
# flujo típico de publicación
npm run release -- patch --sign   # firma unlisted: .xpi instalable en segundos
npm run release -- minor --tag    # o publica versión nueva vía tag + Actions
```

Secretos en GitHub → Settings → Secrets and variables → Actions:
`AMO_JWT_ISSUER`, `AMO_JWT_SECRET` (y opcionalmente `AMO_CHANNEL=listed`).

---

## 13. Cambios

**1.2.0** — Tarjeta flotante arrastrable y cerrable de verdad (posición persistente, ✕ que no
reaparece), **modo automático solo para votos emitidos en el momento** (observador de clics sobre
`button[data-perf-target="vote"]` + ventana de 15 s), historial de conversaciones viejas desviado a
candidatos, automatización de publicación (`npm run release`, CI/release/Pages con GitHub Actions),
ID definitivo `arena-personal-rank@inbox.00000.fyi` y licencia propia (con `LICENSE-MIT` de respaldo).

**1.1.1 (pendiente)** — Empaquetado y publicación: `npm run package` para el ZIP de AMO,
manifest con `data_collection_permissions: none`, `strict_min_version` 140 (desktop) / 142 (android),
ficha ES/EN, política de privacidad, notas al revisor y guía de publicación paso a paso.

**1.1.0** — Parser reescrito tras inspeccionar el formato real de Arena: `pairwiseFeedbacks`
(`value: model_a|model_b|tie`) + resolución de nombres por `revealedModels`, prompt y fecha por
`evaluationId`, y extracción del payload RSC incrustado en el HTML. Nuevas vías del modo espía:
leer el HTML de las pestañas abiertas e **importar un HTML guardado con Ctrl+S**. Candidatos
incompletos marcados; «importar todos» ya no crea votos sin ganador. Corregido el doble conteo
del walker JSON y el regex de chunks RSC que cortaba en el primer `]`.

**1.0.0** — Captura automática de votos, tarjeta flotante con top-3, ranking Elo por duelos con conservación de suma cero, filtros por tarea/motivo/texto, notas de por qué y para qué, modo espía con cola de candidatos, exportación JSON/CSV/Markdown, K y mínimos configurables, borradores en el popup, 0 errores de lint.
