# Política de privacidad — Arena Personal Rank

**Última actualización:** 20 de noviembre de 2026
**Versión de la extensión:** 1.1.0

## Resumen en una línea

La extensión **no recoge, no transmite y no comparte ningún dato**. Todo lo que registra se queda en tu navegador.

## Qué datos trata la extensión

| Dato | Dónde se guarda | Para qué |
|---|---|---|
| Votos que registras (modelo ganador, rivales, fecha) | `browser.storage.local` de tu navegador | Calcular tu ranking personal |
| Tipo de tarea, motivo y nota libre que tú escribes | `browser.storage.local` | Desgloses por tarea y motivo |
| Texto del prompt asociado a una conversación de Arena | `browser.storage.local` | Contexto del voto |
| Ajustes (K del Elo, mínimos, captura automática) | `browser.storage.local` | Recordar tu configuración |
| Borrador de la nota en el popup | `browser.storage.local` | No perder lo escrito al cerrar el popup |

## Qué NO hace

- **No envía datos a ningún servidor.** La extensión no contiene endpoints remotos ni realiza peticiones de red propias.
- **No usa telemetría ni analítica** de ningún tipo.
- **No crea cuentas**, no pide credenciales y no accede a tu cuenta de Arena.
- **No vende, cede ni comparte datos** con terceros, porque no los recibe nadie.
- **No accede a otros sitios web.** Su único permiso de host es `*://arena.ai/*`.

## Cómo obtiene la información

La extensión inyecta un script de **solo lectura** en las pestañas de `arena.ai`. Ese script observa las
respuestas que la propia página de Arena ya recibe del servidor y el HTML que la propia página ya tiene
cargado, y busca en ellos tus votaciones. No modifica las peticiones, no envía peticiones nuevas y no
altera el funcionamiento de Arena.

Cuando tú lo pides expresamente (Modo espía → «Elegir HTML»), la extensión lee un fichero HTML que tú
seleccionas de tu equipo. Ese contenido se procesa en local y tampoco se envía a ningún sitio.

## Control y borrado

- **Exportar**: panel → pestaña *Datos* → JSON / CSV / Markdown.
- **Importar**: panel → *Datos* → Importar JSON (se deduplica).
- **Borrarlo todo**: panel → *Datos* → **Borrar todo**. Elimina votos, candidatos y borradores de
  `browser.storage.local` de forma inmediata.
- Al desinstalar la extensión, Firefox elimina su almacenamiento local asociado.

## Menores

La extensión no está dirigida a menores y no recoge datos personales de ningún usuario.

## Cambios en esta política

Si una versión futura añadiera cualquier forma de envío de datos (por ejemplo, sincronización opcional),
esta política y la declaración `data_collection_permissions` del manifiesto se actualizarían **antes**
de publicar esa versión, y se indicaría de forma destacada en la ficha de la extensión.

## Contacto

- Responsable: _<tu nombre o alias>_
- Correo: _<tu correo de contacto>_
- Repositorio: _<URL del repositorio>_

---

# Privacy Policy — Arena Personal Rank (English)

**Last updated:** 20 November 2026

## One-line summary

This extension **collects, transmits and shares no data**. Everything it records stays in your browser.

## What it stores (all in `browser.storage.local`)

Your votes (winner, rivals, timestamp), the task type, reason and free-form note you type, the prompt
text associated with an Arena conversation, your settings, and the popup draft. Nothing else.

## What it does not do

No server, no remote endpoints, no telemetry, no analytics, no accounts, no credentials, no data
sharing with third parties, and no access to any site other than `arena.ai`.

## How it obtains information

A read-only script injected into `arena.ai` tabs observes the responses the page already receives and
the HTML it already has loaded, looking for your own votes. It does not modify requests, issue new
requests, or change how Arena works. When you explicitly import an HTML file, it is processed locally.

## Your control

Export (JSON/CSV/Markdown), import, and **Delete everything** are available in the panel's Data tab.
Uninstalling the extension removes its local storage.

## Contact

_<your name / alias>, <your contact email>, <repository URL>_
