# Monitor diario de infotickets.com

Revisa cada día a las 7:00 (hora de Madrid) las páginas clave en inglés y español, en escritorio y móvil,
y avisa por email (vía Make) si algo impide llegar a comprar. Lista de comprobaciones: BRIEF_MONITORIZACION_WEB,
apartado 7 (carpeta Infotickets HQ).

- `config.mjs`: colecciones, fichas fijas, número de fichas al azar, día del resumen semanal.
- `check.mjs`: las comprobaciones.
- `.github/workflows/monitor.yml`: la tarea diaria.

Lanzarlo a mano: pestaña Actions → "Monitor web diario" → Run workflow
(`prueba_fallo` manda un aviso de prueba; `semanal` envía también el resumen).

Secretos del repositorio (Settings → Secrets and variables → Actions):
- `MAKE_WEBHOOK_URL` (obligatorio): webhook del escenario de Make que envía los emails.
- `SHOPIFY_TOKEN` (opcional): clave Admin de Shopify, solo para comprobar el SKU antiguo de las fichas migradas.

Niveles: **crítico** = email en el momento (si el fallo se repite al reintentar 4 minutos después);
**aviso** = va al resumen de los lunes.
