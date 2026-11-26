# Changelog

Todas las versiones notables de Arena Personal Rank. Formato basado en
[Keep a Changelog](https://keepachangelog.com/es-ES/1.0.0/) y versionado
[SemVer](https://semver.org/lang/es/).

## [1.3.0] — 2026-11-26

### Corregido
- **Modo código (webdev) no detectaba votos**: en ese modo los botones no llevan
  `data-perf-target="vote"` y solo se identifican por su etiqueta (`aria-label="A es mejor"`,
  «B es mejor», «Ambos son buenos/malos»). El observador ahora acepta ambos formatos.
- Los nombres en modo código están **enmascarados** («Opción A/B») hasta después de votar. Nuevo
  `APRParse.isPlaceholderName()`: un voto cuyo ganador sea un placeholder **no se guarda**.
- La resolución del voto ya no se pierde si el cambio de vista tarda: el clic se persiste en
  `apr.pendingVote` (10 min) y se resuelve en cuanto aparecen los nombres reales, aunque la
  ventana en vivo de 15 s haya expirado.

### Añadido
- El parser propaga la posición de cada modelo (`position: 'a'|'b'`), lo que permite resolver el
  lado elegido sin ambigüedad.
- El sniffer reparsea el HTML varias veces tras el clic (300 ms, 1,2 s, 3 s, 6 s) para pillar el
  momento en que Arena revela los modelos.
- Evento `apr-replay-feedback`: al cargar una pestaña con un voto pendiente, se reintenta el
  emparejamiento con lo que haya en memoria.
- 3 tests nuevos con fixtures reales de modo código: botones sin `data-perf-target`, revelado
  posterior y nombres placeholder.

## [1.2.0] — 2026-11-20

### Añadido
- `vote-observer.js`: detecta el clic en los botones reales de votación de Arena
  (`button[data-perf-target="vote"]`: «A es mejor», «B es mejor», «Ambos son buenos»,
  «Ambos son malos») y abre una ventana de 15 s para el voto en curso.
- La tarjeta flotante es **arrastrable** desde su cabecera y **recuerda su posición**
  (`apr.cardPos`). Se mantiene dentro de la ventana al redimensionar.
- La **✕ cierra la tarjeta** de verdad (`apr.cardClosed`): no reaparece hasta que la
  reactivas desde el popup → «Mostrar tarjeta flotante en Arena».
- Ajuste **«Solo capturar votos emitidos en el momento»** (`onlyLive`, activado por defecto).
- Navegación por teclado (1/2/3) como pista para abrir la ventana de voto.

### Corregido
- Abrir una conversación antigua ya **no** registra su último voto como voto nuevo:
  el historial que llega al cargar la página solo se ofrece como candidato en el modo espía.
- Los votos que llegan por red sin un clic previo ya no disparan el guardado automático.
- El aviso de captura ya no se amontona con la tarjeta y se cierra solo.

### Cambios internos
- `data_collection_permissions: { required: ["none"] }` en el manifiesto (obligatorio en AMO
  desde 2025-11-03) y `strict_min_version` 140.0 (142.0 en Android).
- ID de add-on definitivo: `arena-personal-rank@inbox.00000.fyi`.
- Empaquetado reproducible (`npm run package`), auditoría de AMO (`npm run amo:check`) y
  automatización de versiones (`npm run release`).
- CI en GitHub Actions: tests, lint, empaquetado y comprobaciones de AMO en cada push.
- Workflow de release por tag `vX.Y.Z` que firma y sube a AMO con `web-ext sign`.

## [1.1.0] — 2026-11-20

### Añadido
- Parser del formato real de Arena: `pairwiseFeedbacks` (`value: model_a|model_b|tie`) con
  resolución de nombres por `revealedModels`, prompt y fecha por `evaluationId`.
- Extracción del payload RSC incrustado en el HTML (`self.__next_f.push`), lo que permite
  importar conversaciones guardadas con `Ctrl+S` sin red ni sesión.
- Modo espía con tres vías: escanear pestañas, leer el HTML de las pestañas e importar un fichero.
- Candidatos marcados como incompletos cuando falta el ganador.

### Corregido
- El regex de chunks RSC cortaba en el primer `]` interno.
- Doble conteo de votos en el recorrido del árbol JSON.
- `file.text()` sustituido por un lector con respaldo a `FileReader`.

## [1.0.0] — 2026-11-20

### Añadido
- Captura automática de votos en arena.ai con sniffer de solo lectura.
- Ranking Elo personal por duelos 1-vs-1 con conservación de suma cero.
- Win rate, head-to-head, evolución del Elo y desgloses por tarea y motivo.
- Notas de «por qué» y «para qué tarea» en cada voto.
- Exportación a JSON, CSV y Markdown e importación con deduplicación.
