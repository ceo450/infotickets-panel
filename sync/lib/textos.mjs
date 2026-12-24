// Textos semanales de colecciones: funciones puras (sin red), con pruebas en test/textos.test.mjs.

// Dólares por millón de tokens [entrada, entrada en caché, salida] y por búsqueda web.
// Fuente: https://developers.openai.com/api/docs/pricing (24 dic 2026). Si cambia, actualizar aquí.
export const PRECIOS = {
  'gpt-6-luna': [0.10, 0.01, 0.50],
  'gpt-6.1-terra': [1.00, 0.05, 5.00],
  'gpt-6.2-sol': [2.00, 0.10, 10.00],
};
export const PRECIO_BUSQUEDA = 0.01;

export function coste(modelo, usage = {}, busquedas = 0) {
  const p = PRECIOS[modelo];
  if (!p) throw new Error(`Modelo sin precio en la tabla: ${modelo}`);
  const cache = usage.input_tokens_details?.cached_tokens || 0;
  const entrada = (usage.input_tokens || 0) - cache;
  return (entrada * p[0] + cache * p[1] + (usage.output_tokens || 0) * p[2]) / 1e6 + busquedas * PRECIO_BUSQUEDA;
}

export const hoyMadrid = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(d);

export const soloTexto = html => String(html || '').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

export function fechaDelTexto(html) {
  const m = [...String(html || '').matchAll(/<!--[^>]*?(\d{4}-\d{2}-\d{2})\s*-->/g)];
  return m.length ? m[m.length - 1][1] : '';
}

const PERMITIDAS = new Set(['h2', 'h3', 'p', 'strong', 'em', 'b', 'i', 'ul', 'ol', 'li', 'br']);

// Deja el HTML listo para la web: sin vallas de código, citas, enlaces ni comentarios del modelo,
// con el titular en h2 (la página ya tiene su h1) y con nuestra marca de fecha al final.
export function limpiar(bruto, fecha, idioma = 'en', caduca = '') {
  let h = String(bruto || '').replace(/^\s*```(?:html)?\s*/i, '').replace(/\s*```\s*$/, '');
  h = h.replace(/<!--[\s\S]*?-->/g, '');
  h = h.replace(/\s*\(\s*\[[^\]]*\]\(https?:[^)]*\)(?:\s*[,;]\s*\[[^\]]*\]\(https?:[^)]*\))*\s*\)/g, ''); // ([web](url))
  h = h.replace(/\[([^\]]*)\]\(https?:[^)]*\)/g, '$1');
  h = h.replace(/\uE200[^\uE201]*\uE201/g, '').replace(/【[^】]*】/g, '');
  h = h.replace(/<\/?a\b[^>]*>/gi, '');
  h = h.replace(/<(\/?)h1\b[^>]*>/gi, '<$1h2>');
  h = h.replace(/<(h2|h3|p|strong|em|b|i|ul|ol|li)\s[^>]*>/gi, '<$1>').trim();
  const marca = idioma === 'es' ? 'Contenido actualizado' : 'Content updated';
  // "valid until" va igual en los dos idiomas: es lo que lee el tema (snippets/ai-texto-vigente.liquid).
  return `${h}\n${caduca ? `<!-- valid until: ${caduca} -->\n` : ''}<!-- ${marca}: ${fecha} -->`;
}

// Regla común 5: Infotickets no vende. La instrucción está en textos-reglas.mjs (PARA_TODAS); esto es el control.
// ¿Alguna frase da a entender que la compra se hace en Infotickets?
export function diceQueVendemos(texto) {
  return soloTexto(texto).replace(/infotickets\.com/gi, 'INFOTICKETS').split(/[.!?;]/).some(f =>
    /INFOTICKETS/.test(f) && /\b(buy|buying|purchas\w*|book|booking|order|secure|compra\w*|comprar|adquirir|reserva\w*)\b/i.test(f));
}

// Devuelve la lista de problemas. Vacía = se puede publicar.
export function problemas(html) {
  const p = [];
  const cuerpo = String(html || '').replace(/<!--[\s\S]*?-->/g, '').trim();
  const t = soloTexto(cuerpo);
  if (t.length < 300) p.push(`demasiado corto (${t.length} caracteres)`);
  if (t.length > 4000) p.push(`demasiado largo (${t.length} caracteres)`);
  if (!/^<h2>/i.test(cuerpo)) p.push('no empieza por el titular');
  if ((cuerpo.match(/<h2>/gi) || []).length !== 1) p.push('no tiene exactamente un titular');
  if (!/<p>/i.test(cuerpo)) p.push('no tiene párrafos');
  if (!/<\/(p|ul|ol)>$/i.test(cuerpo)) p.push('parece cortado al final');
  for (const m of cuerpo.matchAll(/<\/?([a-z0-9]+)/gi)) if (!PERMITIDAS.has(m[1].toLowerCase())) { p.push(`etiqueta no permitida: ${m[1]}`); break; }
  for (const e of ['h2', 'h3', 'p', 'strong', 'em', 'ul', 'ol', 'li']) {
    const a = (cuerpo.match(new RegExp(`<${e}>`, 'gi')) || []).length, c = (cuerpo.match(new RegExp(`</${e}>`, 'gi')) || []).length;
    if (a !== c) { p.push(`etiqueta sin cerrar: ${e}`); break; }
  }
  if (diceQueVendemos(cuerpo)) p.push('da a entender que Infotickets vende entradas');
  if (/https?:\/\//i.test(t)) p.push('contiene una dirección web');
  if (/\b(as an ai|i (?:cannot|can't|could not|couldn't|was unable|am unable)|target entity|yyyy-mm-dd)\b/i.test(t)) p.push('contiene una frase del modelo, no un artículo');
  return p;
}

// La clave no vale o no queda crédito: no tiene sentido seguir con las demás colecciones.
export function errorFatal(status, cuerpo) {
  const e = cuerpo?.error || {};
  const s = `${e.code || ''} ${e.type || ''} ${e.message || ''}`.toLowerCase();
  if (/insufficient_quota|credit balance|billing/.test(s)) return 'Se ha acabado el crédito de OpenAI (o se ha llegado al límite de gasto).';
  if (status === 401) return 'La clave de OpenAI no vale (secreto OPENAI_API_KEY).';
  if (status === 403 || status === 404 || e.code === 'model_not_found') return `OpenAI no deja usar este modelo: ${e.message || status}`;
  return '';
}

export function leerRespuesta(d) {
  const salida = d?.output || [];
  const texto = salida.filter(o => o.type === 'message').flatMap(o => o.content || []).filter(c => c.type === 'output_text').map(c => c.text).join('').trim();
  const busquedas = salida.filter(o => o.type === 'web_search_call' && (o.action?.type || 'search') === 'search').length;
  const citas = salida.filter(o => o.type === 'message').flatMap(o => o.content || []).flatMap(c => c.annotations || []).filter(a => a.type === 'url_citation').map(a => a.url);
  const consultadas = salida.filter(o => o.type === 'web_search_call').flatMap(o => o.action?.sources || []).map(f => f.url || f.name || f.type);
  const fuentes = [...new Set([...citas, ...consultadas].filter(Boolean))].slice(0, 15);
  return { texto, busquedas, fuentes, completa: d?.status === 'completed' };
}

export const sumarDias = (f, n) => new Date(Date.parse(`${f}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const diasEntre = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);

// El modelo acaba con <!-- NEXT MATCH: AAAA-MM-DD -->. Solo vale si es de hoy a 120 días.
export function proximoPartido(bruto, hoy) {
  const f = String(bruto || '').match(/NEXT MATCH:\s*(\d{4}-\d{2}-\d{2})/i)?.[1];
  if (!f || Number.isNaN(Date.parse(f))) return '';
  const d = diasEntre(hoy, f);
  return d >= 0 && d <= 120 ? f : '';
}

// ¿Toca rehacer hoy este texto? Devuelve el motivo, o '' si no toca.
export function toca(c, hoy, R) {
  if (!c.activa || !c.prompt) return '';
  if (c.forzar) return 'forzada';
  const hecho = fechaDelTexto(c.antes);
  if (!hecho) return 'sin texto';
  const edad = diasEntre(hecho, hoy);
  if (edad <= 0) return '';
  if (c.ritmo === 'partidos') {
    if (edad >= R.partidos.maximoDias) return `${edad} días sin renovar`;
    if (c.proximo && c.proximo < hoy && c.proximo >= hecho && edad >= R.partidos.minimoDias) return `jugó el ${c.proximo}`;
    return '';
  }
  return edad >= R.quincenal.maximoDias ? `${edad} días sin renovar` : '';
}

// Lo que se cambia desde la pestaña Textos del panel (tienda, sync.textos_reglas) manda sobre textos-reglas.mjs.
// Lo que falte o no tenga sentido se queda como está en el archivo.
export function aplicarPanel(base, panel) {
  const R = structuredClone(base), o = panel && typeof panel === 'object' ? panel : {};
  const num = (v, min, max) => { const n = Number(v); return v !== '' && v != null && Number.isFinite(n) && n >= min && n <= max ? n : null; };
  const pon = (d, k, v, min, max) => { const n = num(v, min, max); if (n != null) d[k] = n; };
  pon(R.partidos, 'minimoDias', o.partidos?.minimoDias, 1, 7); pon(R.partidos, 'maximoDias', o.partidos?.maximoDias, 2, 30);
  pon(R.quincenal, 'maximoDias', o.quincenal?.maximoDias, 2, 60);
  pon(R.partidos, 'caducaDias', o.partidos?.caducaDias, 2, 40); pon(R.quincenal, 'caducaDias', o.quincenal?.caducaDias, 2, 70);
  for (const x of [R.partidos, R.quincenal]) x.caducaDias = Math.max(x.caducaDias, x.maximoDias + 1); // nunca se oculta antes de que toque rehacerlo
  R.partidos.minimoDias = Math.min(R.partidos.minimoDias, R.partidos.maximoDias);
  pon(R, 'topeDiario', o.topeDiario, 0.5, 30);
  if (PRECIOS[o.modelo]) R.modelo = o.modelo;
  R.textos = {};
  for (const k of ['todas', 'equipos', 'quincenales']) R.textos[k] = typeof o.textos?.[k] === 'string' ? o.textos[k].trim().slice(0, 4000) : '';
  return R;
}
