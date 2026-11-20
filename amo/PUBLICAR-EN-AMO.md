# Subir Arena Personal Rank a AMO (addons.mozilla.org), paso a paso

Guía con los requisitos vigentes en noviembre de 2026. Tiempo estimado: **40–60 minutos** + la espera
de revisión. Coste: **0 €**.

> Avisos que cambian respecto a guías viejas:
> - Desde el **3 de noviembre de 2025**, AMO **exige** `browser_specific_settings.gecko.data_collection_permissions`
>   en toda extensión nueva, aunque sea `["none"]`. Sin esa clave, la subida se rechaza.
> - **MV3 en AMO requiere un ID de add-on** en `browser_specific_settings.gecko.id`.
> - El ID es **permanente**: no se puede cambiar después. Elígelo bien antes de subir.
> - Existe un **paso de consentimiento de datos** en la instalación desde Firefox 140, así que
>   `strict_min_version` conviene fijarlo en **140.0** como mínimo (aquí ya está).

---

## Paso 0 — Decide cómo lo vas a distribuir

| Canal | Qué es | Para qué te sirve |
|---|---|---|
| **listed** | Listado público en AMO, cualquiera lo busca e instala | Publicar de verdad |
| **unlisted** | Firmado por Mozilla, pero no aparece en el catálogo | Instalarlo tú en Firefox normal / repartir el `.xpi` |

Puedes empezar por **unlisted** (2 minutos, te da un `.xpi` firmado y sin cola) y pasar a **listed**
cuando la ficha esté lista. El paso 6 cubre los dos.

---

## Paso 1 — Elige tu ID de add-on (irreversible)

En `manifest.json`:

```json
"browser_specific_settings": {
  "gecko": {
    "id": "arena-personal-rank@inbox.00000.fyi",
    ...
  }
}
```

Ya está fijado a tu ID definitivo. Dos formatos válidos:

- estilo correo: `arena-personal-rank@tudominio.com` o `arena-personal-rank@tunombre.dev`
- estilo GUID: `{8f4e1c2a-...-...}`

**Ojo**: el ID es permanente. Si algún día quisieras mover la extensión a otra cuenta de AMO,
`inbox.00000.fyi` debería seguir siendo tuyo (o el correo debe poder verificarse).

```bash
grep -n '"id"' manifest.json   # debe mostrar tu ID definitivo
```

---

## Paso 2 — Confirma el manifest que AMO espera

Debería quedar así (ya está aplicado en el proyecto):

```json
{
  "manifest_version": 3,
  "name": "Arena Personal Rank",
  "version": "1.2.0",
  "browser_specific_settings": {
    "gecko": {
      "id": "TU-ID-AQUI",
      "strict_min_version": "140.0",
      "data_collection_permissions": { "required": ["none"] }
    },
    "gecko_android": {
      "strict_min_version": "142.0"
    }
  },
  "permissions": ["storage", "activeTab", "scripting"],
  "host_permissions": ["*://arena.ai/*", "*://*.arena.ai/*"]
}
```

Notas:

- `data_collection_permissions: none` es correcto **solo si la extensión no transmite nada**. Es el caso:
  no hay servidor ni telemetría. Si algún día añades sincronización, tendrás que declararlo aquí *y*
  actualizar la política de privacidad.
- `gecko_android` está a 142.0 porque `data_collection_permissions` no se soporta en Android hasta esa
  versión (si no, `web-ext lint` avisa).
- **Versión**: usa `X.Y.Z` sin ceros a la izquierda (`1.1.0` sí, `1.01.0` no). Cada subida consume el
  número para siempre, también en unlisted.

---

## Paso 3 — Verifica antes de empaquetar

```bash
cd arena-personal-rank

npm install                 # una vez: jsdom + web-ext (devDependencies)
npm test                    # 25 tests, deben pasar todos
npm run lint                # web-ext lint: 0 errores (20 avisos de innerHTML, ver abajo)
npm run package             # genera dist/arena-personal-rank-1.2.0.zip
npm run amo:check           # auditoría de los requisitos de AMO (24 comprobaciones)
```

`npm run amo:check` te avisa de lo que falta: ID de ejemplo, `data_collection_permissions`, versión con
ceros a la izquierda, permisos de más, iconos, contenido del ZIP… La única que fallará al principio es la
del ID, hasta que pongas el tuyo.

Sobre los **20 avisos `UNSAFE_VAR_ASSIGNMENT`**: son el linter avisando de que se asigna `innerHTML` con
plantillas. En esta extensión **todo lo dinámico pasa por `esc()`** (escape de `& < > " '`) y las URLs por
`safeUrl()` (solo `http:`/`https:`), y las páginas son de la propia extensión (sin scripts de terceros).
Son avisos, **no errores**: no bloquean la firma. Si prefieres cero avisos, se puede migrar a `textContent`
y `template`, pero no es necesario para publicar.

Comprobación rápida del ZIP:

```bash
unzip -l dist/arena-personal-rank-1.2.0.zip | tail -30
```

De dentro **no** deben salir `test/`, `tools/`, `amo/` ni `package.json`. El script `tools/package.mjs`
ya los excluye.

Y una prueba real en Firefox antes de subir nada:

```bash
npm run run     # abre un Firefox temporal con la extensión cargada y recarga al guardar
```

Prueba el flujo mínimo: entrar en `arena.ai` → votar → ver que aparece el aviso → abrir el panel → ver el
ranking. Y en **Modo espía → Elegir HTML**, sube `test/fixtures-arena.html`: debe leer votos y listarlos
como candidatos.

---

## Paso 4 — Crea la cuenta de desarrollador y acepta el acuerdo

1. Entra en <https://addons.mozilla.org/developers/> e inicia sesión con tu cuenta de Firefox.
2. Acepta el **Add-on Developer Agreement** (política de extensiones de AMO).
3. Completa tu perfil público de desarrollador (nombre, correo). Aparecerá como autor en la ficha.

No hay que pagar nada. No hay verificación por pago.

---

## Paso 5 — Rellena la ficha (con los textos ya escritos)

Todo el copy está en **`amo/listing-es.md`** (versión ES y EN) y las notas para el revisor en
**`amo/reviewer-notes.txt`**. Campos que te va a pedir el formulario:

- **Name**: `Arena Personal Rank`
- **Summary**: cópialo del fichero (máx. 250 caracteres)
- **Description**: ES + EN
- **Category**: Productivity. Si te deja, añade *Developer Tools* como secundaria.
- **Tags**: `leaderboard`, `ai`, `models`, `elo`, `notes`, `arena`
- **License**: MIT (el repo incluye `LICENSE` propio y `LICENSE-MIT`; ver `amo/listing-es.md`)
- **Privacy policy**: URL pública de `amo/PRIVACY.md`
- **Support site / email**: `https://github.com/MREugeneJ7/Arena-Personal-Rank` y `arena-personal-rank@inbox.00000.fyi`
- **Notes to Reviewer**: pega `amo/reviewer-notes.txt` íntegro
- **Iconos**: 48, 96 y 128 px ya incluidos en `icons/`
- **Capturas** (recomendadas, no obligatorias): 2–3 imágenes de 1200×900 px o 1280×800 del panel.
  Tienes `demo-arena-personal-rank.html`: ábrelo, haz captura del ranking y de la pestaña Modo espía.

---

## Paso 6A — Subir como **unlisted** (rápido, para uso propio)

Con `web-ext`, sin pasar por el formulario web:

1. Genera credenciales: <https://addons.mozilla.org/developers/addon/api/key/> →
   **Generate new credentials**. Te da dos cadenas:
   - *JWT issuer* (tipo `user:123456:78`)
   - *JWT secret* (una tirada larga hexadecimal)
2. Firma sin publicar:

```bash
export AMO_JWT_ISSUER='user:123456:78'
export AMO_JWT_SECRET='...'          # nunca lo subas a un repositorio

npx web-ext sign \
  --source-dir . \
  --ignore-files "test/**" "tools/**" "amo/**" "dist/**" "package.json" \
  --channel unlisted \
  --api-key "$AMO_JWT_ISSUER" \
  --api-secret "$AMO_JWT_SECRET"
```

3. Aparece `web-ext-artifacts/arena_personal_rank-1.2.0-an+fx.xpi`. Ese `.xpi` **sí** se instala en
   Firefox normal y Beta arrastrándolo a la ventana o desde `about:addons` → engranaje →
   *Instalar complemento desde archivo*.

> Recuerda: cada firma consume el número de versión. Para re-firmar, sube la versión: `npm run release -- patch --sign`.

---

## Paso 6B — Subir como **listed** (público)

### Opción 1: desde la web (más simple)

1. <https://addons.mozilla.org/developers/addon/submit/>
2. **On this site** (listed).
3. Sube `dist/arena-personal-rank-1.2.0.zip`.
4. Elige «**Upload your own source code?**» → **No**. Nuestro paquete **es** el código fuente: no hay
   bundler, ni minificador, ni transpilación. Si algún día añades un paso de build, tendrás que subir
   también un ZIP con las fuentes y las instrucciones.
5. Rellena la ficha del paso 5 y envía a revisión.

### Opción 2: por línea de comandos

```bash
npx web-ext sign \
  --source-dir . \
  --ignore-files "test/**" "tools/**" "amo/**" "dist/**" "package.json" \
  --channel listed \
  --api-key "$AMO_JWT_ISSUER" \
  --api-secret "$AMO_JWT_SECRET" \
  --approval-timeout 0
```

`--approval-timeout 0` devuelve el control al terminar la subida en vez de esperar la revisión (que puede
tardar). El resultado de la revisión llega por correo y se ve en el panel de desarrollador.

---

## Paso 7 — La revisión: qué miran y cuánto tarda

- **Cola automática** (minutos): valida el paquete, el manifest y el lint.
- **Cola manual** (días, a veces más): un revisor humano lee el código. Cosas que comprueban en este caso:
  1. Que los permisos cuadren con lo que hace. Aquí: solo `arena.ai`, `storage`, `activeTab`, `scripting`.
  2. Que **no haya código remoto** ni llamadas a servidores propios. No las hay.
  3. Que la **declaración de datos** coincida con el comportamiento (`none`).
  4. Que el `sniffer.js` en `world: "MAIN"` no altere la web ni robe datos: está documentado en las
     reviewer notes que solo **lee** lo que la página ya recibe.
- Si el revisor pregunta algo, responde en el mismo hilo con detalle técnico; suele resolverlo rápido.
- Un rechazo típico en extensiones así es «explica mejor para qué necesitas el permiso X». Por eso las
  notas del revisor ya van escritas y con la sección de permisos.

**Expectativa realista**: extensiones pequeñas y sin red suelen pasar la revisión sin incidencias, pero
el paso manual es el cuello de botella. No prometas una fecha de publicación a nadie.

---

## Paso 8 — Después de la aprobación

1. La ficha queda pública en `https://addons.mozilla.org/firefox/addon/<slug>/`.
2. Para actualizar: sube la versión en `manifest.json`, `npm test && npm run package` y repite el paso 6.
3. En AMO puedes definir **canales de actualización** (beta, etc.) si quieres publicar versiones previas.
4. Añade al README el enlace de instalación oficial. Es la vía que usará la gente: **no** hace falta que
   nadie active `xpinstall.signatures.required`.

---

## Checklist final imprimible

```
[ ] ID de add-on cambiado y definitivo
[ ] data_collection_permissions: required ["none"]
[ ] strict_min_version 140.0 (desktop) / 142.0 (android)
[ ] versión X.Y.Z sin ceros a la izquierda
[ ] npm test -> 24/24
[ ] npm run lint -> 0 errores
[ ] npm run package -> dist/...zip sin test/, tools/, amo/, package.json
[ ] probado en Firefox con npm run
[ ] cuenta de desarrollador creada y acuerdo aceptado
[ ] ficha ES + EN rellenada
[ ] privacy policy publicada y enlazada
[ ] reviewer notes pegadas
[ ] capturas subidas (opcional pero recomendable)
[ ] subido a unlisted (para probar) o listed (para publicar)
```

---

## Problemas frecuentes

| Error de AMO | Causa | Solución |
|---|---|---|
| `MISSING_DATA_COLLECTION_PERMISSIONS` | Falta la clave en el manifest | Añadir `data_collection_permissions: { required: ["none"] }` |
| `KEY_FIREFOX_UNSUPPORTED_BY_MIN_VERSION` | `strict_min_version` menor que la versión que introdujo una clave | Subir a `140.0` (desktop) y `142.0` (android) |
| `VERSION_FORMAT_INVALID` | Ceros a la izquierda o formato raro | `1.1.0` bien, `1.01.0` mal |
| `ADDON_ID_REQUIRED` | MV3 sin `gecko.id` | Añadir el ID (paso 1) |
| «The add-on ID is already in use» | Ese ID pertenece a otro add-on | Elige otro ID |
| La revisión pide «source code» | Crees que empaquetas con build | Declara «No» en el formulario; aquí el ZIP es la fuente |
| El revisor pregunta por el permiso `scripting` | No está claro el alcance | Enlaza las reviewer notes, sección 3 |

---

## Anexo — ¿Y si no quieres pasar por AMO?

Tienes dos vías sin revisión pública, aunque con fricción:

1. **Complemento temporal**: `about:debugging#/runtime/this-firefox` → *Cargar complemento temporal…* →
   `manifest.json`. Requiere hacerlo en cada arranque de Firefox.
2. **Firma unlisted** (paso 6A): instalación permanente en Firefox normal, sin figurar en el catálogo y
   sin ficha pública. Es lo que la mayoría usa para uso personal o para repartir entre pocas personas.
