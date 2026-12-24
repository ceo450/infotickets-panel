# Sincronización de proveedores (Bloque 5)

Lee el catálogo de un proveedor, lo casa con las fichas de Shopify y decide qué hacer con cada evento.
Tres modos: **prueba** (solo informe), **escribir** (aplica los cambios) y **deshacer** (vuelve atrás una ejecución).

## Qué decide con cada evento

| Acción | Cuándo |
|---|---|
| actualizar | La ficha ya tiene este evento del proveedor (mismo ID): cambia el precio, el enlace o la fecha |
| enriquecer | Hay ficha del partido (mismo día, local y visitante, o única ficha en ±7 días) sin este proveedor: se añade |
| crear | No hay ficha, los dos equipos están en Participant y al menos uno tiene colección |
| candidato | No hay ficha y ningún equipo tiene colección |
| revisar | Falta un equipo, hay varias fichas posibles, una ficha antigua sin migrar o algo raro |
| quitar | La ficha tiene el proveedor activo, pero su evento ya no está en el catálogo |
| fuera | No es fútbol (de momento) o ya se jugó |

## Qué escribe en Shopify (modo escribir)

- **actualizar / enriquecer** (automático): `suppliers.<prefijo>_event_id`, `_url` (con canal y SKU), `_price_from` (EUR) y el proveedor en `suppliers.active`. Si cambia la fecha: `my_fields.date_and_time` (con la hora y desfase de la ficha) y `event.match_key`. El SKU y la URL nunca cambian.
- **rellenar huecos** (automático): si el proveedor da estadio, ciudad o país y la ficha no los tiene, se rellenan. Nunca se sobrescribe lo que ya hay.
- **quitar** (automático): saca el proveedor de `suppliers.active` (el resto de campos se queda). Freno: si salen más bajas que el 10 % de las fichas con ese proveedor (mínimo 3), no se quita ninguna.
- **crear**: ficha nueva en **borrador** con la etiqueta `pendiente-aprobacion`, plantilla `viagogo-products` (hasta el lanzamiento) y el enlace del proveedor también en `custom.viagogo_url`, participantes, clave, SKU, colecciones de los dos equipos, país, ciudad y SEO. Se aprueba o rechaza en la pestaña **✅ Aprobar** del panel. Las rechazadas se archivan con la etiqueta `rechazada` y no se vuelven a proponer.
- Tope de cambios por ejecución (50 por defecto): primero los de fichas existentes, después las nuevas.
- Cada ejecución guarda `deshacer.json` en el informe: el valor anterior de cada campo y las fichas creadas. El modo **deshacer** lo aplica (los borradores aún sin aprobar se borran; los aprobados no se tocan).

## Cómo lanzarlo

GitHub → Actions → **Sincronización de proveedores** → Run workflow → elige el modo. El resumen sale en la propia ejecución y el informe completo (`informe.csv`, `informe.json`, `resumen.md`) en "Artifacts".

Secretos necesarios (Settings → Secrets and variables → Actions):
- `SHOPIFY_CLIENT_ID` y `SHOPIFY_CLIENT_SECRET`: los mismos de la configuración del panel (app Ticombo Panel).
- `IMPACT_ACCOUNT_SID` e `IMPACT_AUTH_TOKEN`: token de solo lectura de Impact (Settings → Technical → API, permisos Catalogs). Los catálogos de FTA (Argentina, Brazil…) se eligen por nombre; para fijarlos, variable `IMPACT_CATALOGS` = "31734,34642". El mismo partido en dos catálogos se queda con el más barato.

## En local

```
cd sync && npm install
npm test                                              # pruebas con datos simulados
node run.mjs --xml catalogo.xml --diagnostico         # qué campos trae el XML
FX_USD_EUR=0.9 node run.mjs --xml test/datos/fta.xml --datos test/datos --hoy 2026-11-30
```

Archivos: `lib/match.mjs` (núcleo), `lib/escritura.mjs` (escritura y deshacer), `lib/participants.mjs` (equipos y alias), `lib/shopify.mjs` (lectura de Shopify), `suppliers/fta.mjs` (lector de FTA), `run.mjs` (informe).

## Ticombo (21 dic, sin precio)

Proveedor `ticombo` del mismo workflow (secreto `TICOMBO_API_KEY`). Lee todo el fútbol de su API por páginas (`/events?subcategory=football`), sin precio: el precio «desde» no se toca. Enlace con el mismo formato que las fichas migradas (Partnerize, `camref` de la variable `TICOMBO_CAMREF` o el de siempre). Con la lista de competiciones de Shopify: si no está ningún equipo y la competición no está en la lista (o no está activa), el partido va a «fuera» y cuenta en la tabla «Competiciones que no trabajas»; si falta un equipo, o los dos en una competición activa, a «revisar» (tabla «Equipos que faltan»). El fútbol australiano (AFL) queda fuera. De momento solo modo prueba. Lector: `suppliers/ticombo.mjs`.

El listado por páginas de Ticombo se descoloca mientras se lee: si la primera pasada trae repetidos se hace una segunda y se juntan. Antes de proponer una baja («quitar») se mira cada evento por su ID (`/events/{id}`); si sigue a la venta se mantiene y si no se puede comprobar, no se quita.

Cada sincronización de Ticombo (también en prueba) guarda en la tienda el campo `sync.pendientes_ticombo` (JSON, `lib/pendientes.mjs`) con las competiciones que no se trabajan y los equipos que faltan. Lo lee la pestaña **🧩 Pendientes** del panel, donde Miquel decide: competición sí (activa) o no (desactivada, deja de salir), y equipo como alias de uno existente o nuevo con su código.

## Bloque 6: normalizar datos antes del lanzamiento

Workflow **Lanzamiento - normalizar datos** (`.github/workflows/normalizar.yml`, script `sync/normalizar.mjs`). Se lanza a mano desde Actions.

- **paises**: pasa `custom.country` de las fichas activas y en borrador a código ISO (Spain → ES, United Kingdom y UK → GB). Desde el 14 dic la sincronización también guarda el país en ISO (`lib/paises.mjs`).
- **colecciones**: a cada colección enlazada desde un equipo (campo Colección de Participant) le añade la condición «event.participants incluye el equipo», unida con «cualquiera» a su regla por título. Así entran los partidos fuera de casa y la colección ya no depende del título. Las manuales (fichas elegidas a mano) también reciben la regla y conservan sus fichas (probado en Atlético el 14 dic) y las vacías reciben una fuente nueva con la regla. Solo las que tienen varias condiciones que deben cumplirse todas (p. ej. equipo + Champions) salen en «revisar» sin tocarse.
- Modos: **prueba** (solo informe), **escribir** (guarda `deshacer.json` en el informe) y **deshacer** (con el número de la ejecución y la misma tarea).

## Textos de colecciones (`textos.mjs`, workflow «Textos de colecciones»)

Escribe el texto de las colecciones con AI Enabled encendido, con su AI Prompt y la búsqueda web de OpenAI, y lo guarda en `custom.ai_response` (inglés y español). Sustituye al `ai-collection-content` de Innovate Group.

- **Reglas:** `textos-reglas.mjs` (cada cuánto, caducidad, modelo, tope, instrucciones comunes). La hora, en `.github/workflows/textos.yml`.
- **Por colección (metacampos en Shopify):** AI Enabled, AI Prompt, AI Ritmo (`partidos` / `quincenal`), AI Forzar. AI Próximo partido lo rellena el sistema.
- **Ritmo:** `partidos` = el día después de cada partido (mínimo 2 días, máximo 7). `quincenal` = cada 14 días, con textos más amplios.
- **Forzar:** Actions → Textos de colecciones → `actualizar` con la dirección de la colección (al momento), o AI Forzar (siguiente pasada diaria).
- **Control:** si un texto no lo pasa, se queda el anterior y se reintenta al día siguiente. Se para sin crédito o al llegar al tope.
- **Caducidad:** la marca `<!-- valid until: AAAA-MM-DD -->` la lee el tema (`snippets/ai-texto-vigente.liquid`); pasada la fecha, o con AI Enabled apagado, sale la descripción normal.
- **Secretos:** `OPENAI_API_KEY`, los de Shopify y `MAKE_WEBHOOK_URL`.

### Pestaña «Textos» del panel
Hace lo mismo sin entrar en GitHub: encender o apagar, cambiar el ritmo, editar las instrucciones, cambiar las reglas y «Actualizar ahora».
Se entiende con `textos.mjs` por notas en la tienda (namespace `sync`): `textos_reglas` (manda sobre `textos-reglas.mjs`), `textos_peticion` (lo pedido) y `textos_estado` (última pasada y gasto del mes).
