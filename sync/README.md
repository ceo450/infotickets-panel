# Sincronización de proveedores (Bloque 5)

Lee el catálogo de un proveedor, lo casa con las fichas de Shopify y decide qué hacer con cada evento.
**De momento solo en modo prueba:** no escribe nada en Shopify, solo deja un informe.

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

## Cómo lanzarlo

GitHub → Actions → **Sincronización de proveedores (prueba)** → Run workflow. El resumen sale en la propia ejecución y el informe completo (`informe.csv`, `informe.json`, `resumen.md`) en "Artifacts".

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

Archivos: `lib/match.mjs` (núcleo), `lib/participants.mjs` (equipos y alias), `lib/shopify.mjs` (lectura de Shopify), `suppliers/fta.mjs` (lector de FTA), `run.mjs` (informe).
