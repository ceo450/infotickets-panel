// Monitor diario de infotickets.com.
// Abre las páginas clave en inglés y español (escritorio y móvil), comprueba que se puede
// llegar a comprar y envía los fallos a Make, que los manda por email.
// Uso: node check.mjs   (variables: MAKE_WEBHOOK_URL, SHOPIFY_TOKEN opcional, MODO, RUN_URL)

import { chromium, devices } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import * as C from './config.mjs';

const MODO = process.env.MODO || 'normal'; // normal | prueba_fallo | semanal
const WEBHOOK = process.env.MAKE_WEBHOOK_URL || '';
const SHOPIFY_TOKEN = process.env.SHOPIFY_TOKEN || '';
const RUN_URL = process.env.RUN_URL || '';
const DIR_CAPTURAS = path.resolve('capturas');
const DIR_ESTADO = path.resolve('state');
const FICHERO_SEMANA = path.join(DIR_ESTADO, 'semana.json');
fs.mkdirSync(DIR_CAPTURAS, { recursive: true });
fs.mkdirSync(DIR_ESTADO, { recursive: true });

const UA_ESCRITORIO =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 InfoticketsMonitor/1.0';

// ---------- utilidades ----------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const ahoraMadrid = () =>
  new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', dateStyle: 'short', timeStyle: 'short' }).format(new Date());
const diaSemanaMadrid = () => {
  const d = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Madrid', weekday: 'short' }).format(new Date());
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(d);
};
const handleDe = (href) => (href || '').match(/\/products\/([^/?#]+)/)?.[1] || null;
const etiquetaAfiliado = (href) => {
  const h = decodeURIComponent(href || '');
  return h.match(/\/ar:([^/\]\s]+)/)?.[1] || h.match(/[?&]subId2=([^&]+)/)?.[1] || null;
};

let browser;
const contextos = {};

async function nuevoContexto(dispositivo, idioma) {
  const clave = dispositivo + idioma.codigo;
  if (contextos[clave]) return contextos[clave];
  const base =
    dispositivo === 'movil'
      ? { ...devices['iPhone 13'] }
      : { viewport: { width: 1366, height: 900 }, userAgent: UA_ESCRITORIO };
  contextos[clave] = await browser.newContext({ ...base, locale: idioma.codigo === 'es' ? 'es-ES' : 'en-GB' });
  return contextos[clave];
}

async function abrir(ctx, url) {
  const page = await ctx.newPage();
  let resp = null;
  try {
    resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
  } catch (e) {
    return { page, resp: null, error: e.message.split('\n')[0] };
  }
  return { page, resp };
}

// Comprobaciones que valen para cualquier página.
async function comunes(page, idioma) {
  const p = [];
  const robots = (await page.locator('meta[name="robots"]').first().getAttribute('content').catch(() => null)) || '';
  if (/noindex/i.test(robots)) p.push({ nivel: 'critico', msg: `La página lleva noindex (meta robots: "${robots}")` });
  const lang = (await page.locator('html').getAttribute('lang')) || '';
  if (!lang.toLowerCase().startsWith(idioma.codigo))
    p.push({ nivel: 'critico', msg: `La página no está en ${idioma.nombre} (html lang="${lang}")` });
  const html = await page.content();
  const errores = [...new Set(html.match(/Liquid error[^<"]{0,100}/g) || [])];
  if (errores.length) p.push({ nivel: 'aviso', msg: `La página tiene ${errores.length === 1 ? 'un error' : 'errores'} de Liquid: ${errores.slice(0, 3).join(' · ')}` });
  if (html.includes('template-password') || page.url().includes('/password'))
    p.push({ nivel: 'critico', msg: 'Aparece la página de contraseña: la tienda no está abierta al público' });
  return p;
}

function errorCarga(resp, error) {
  if (error) return [{ nivel: 'critico', msg: `La página no carga: ${error}` }];
  if (!resp || resp.status() !== 200) return [{ nivel: 'critico', msg: `La página no carga (código ${resp ? resp.status() : 'sin respuesta'})` }];
  return null;
}

// ---------- comprobaciones ----------

const handlesDeListados = new Set();

async function chkTienda(ctx) {
  const p = [];
  const r = await ctx.request.get(C.BASE + '/', { maxRedirects: 5 });
  if (r.status() !== 200) p.push({ nivel: 'critico', msg: `La portada responde con código ${r.status()}` });
  if (r.url().includes('/password') || (await r.text()).includes('template-password'))
    p.push({ nivel: 'critico', msg: 'La tienda muestra la página de contraseña' });
  const rob = await ctx.request.get(C.BASE + '/robots.txt');
  const txt = await rob.text();
  const bloqueTodos = txt.split(/^user-agent:/im).find((b) => /^\s*\*\s*$/m.test(b.split('\n')[0])) || '';
  if (/^\s*disallow:\s*\/\s*$/im.test(bloqueTodos)) p.push({ nivel: 'critico', msg: 'robots.txt bloquea toda la web (Disallow: /)' });
  const sm = await ctx.request.get(C.BASE + '/sitemap.xml');
  if (sm.status() !== 200) p.push({ nivel: 'critico', msg: `sitemap.xml responde con código ${sm.status()}` });
  return { p };
}

async function chkPortada(ctx, idioma) {
  const { page, resp, error } = await abrir(ctx, C.BASE + idioma.prefijo + '/');
  const e = errorCarga(resp, error);
  if (e) return { p: e, page };
  const p = await comunes(page, idioma);
  if ((await page.locator('form[action$="/search"]').count()) === 0) p.push({ nivel: 'critico', msg: 'No hay buscador' });
  if ((await page.locator('slideshow-component, .slideshow, .slider').count()) === 0)
    p.push({ nivel: 'critico', msg: 'No hay carrusel' });
  if ((await page.locator('main a[href*="/collections/"]').count()) === 0)
    p.push({ nivel: 'critico', msg: 'La portada no enlaza a ninguna colección de eventos' });
  return { p, page };
}

async function chkColeccion(ctx, idioma, handle, dispositivo) {
  const { page, resp, error } = await abrir(ctx, `${C.BASE}${idioma.prefijo}/collections/${handle}`);
  const e = errorCarga(resp, error);
  if (e) return { p: e, page };
  const p = await comunes(page, idioma);
  const botones = page.locator('.card-buttons a, .card-buttons button');
  const n = await botones.count();
  if (n === 0) {
    p.push({ nivel: 'critico', msg: 'No hay ninguna tarjeta de evento con botón de compra' });
    return { p, page };
  }
  const datos = await botones.evaluateAll((els) =>
    els.map((b) => ({
      href: b.getAttribute('href'),
      disabled: b.hasAttribute('disabled') || b.getAttribute('aria-disabled') === 'true' || /\bdisabled\b/.test(b.className),
      texto: (b.textContent || '').trim().replace(/\s+/g, ' '),
    })),
  );
  const desactivados = datos.filter((d) => d.disabled).length;
  const sinEnlace = datos.filter((d) => !d.href || d.href === '#' || d.href.startsWith('javascript')).length;
  const noFicha = datos.filter((d) => d.href && d.href !== '#' && !handleDe(d.href)).length;
  if (desactivados) p.push({ nivel: 'critico', msg: `${desactivados} de ${n} botones de compra están desactivados` });
  if (sinEnlace) p.push({ nivel: 'critico', msg: `${sinEnlace} de ${n} botones de compra no tienen enlace` });
  if (noFicha) p.push({ nivel: 'critico', msg: `${noFicha} de ${n} botones no llevan a una ficha (/products/…)` });
  if (idioma.codigo === 'es') {
    const enIngles = datos.filter((d) => /buy ticket/i.test(d.texto)).length;
    if (enIngles) p.push({ nivel: 'critico', msg: `${enIngles} de ${n} botones salen en inglés ("Buy ticket") en la web en español` });
  }
  if (dispositivo === 'movil' && !(await botones.first().isVisible()))
    p.push({ nivel: 'critico', msg: 'En móvil, el primer botón de compra no se ve' });
  if (dispositivo === 'escritorio') datos.forEach((d) => handleDe(d.href) && handlesDeListados.add(handleDe(d.href)));
  return { p, page };
}

const skuRevisado = new Set();

async function skusDeShopify(ctx, handle) {
  const skus = [];
  const r = await ctx.request.get(`${C.BASE}/products/${handle}.js`);
  if (r.ok()) {
    const j = await r.json();
    j.variants.forEach((v) => v.sku && skus.push(v.sku));
    var sinImagen = !j.featured_image;
  }
  let antiguos = null;
  if (SHOPIFY_TOKEN) {
    const q = `{ products(first:1, query:"handle:${handle}") { nodes { metafield(namespace:"event", key:"sku_antiguo"){ value } } } }`;
    const a = await fetch(`https://${C.SHOPIFY_STORE}/admin/api/${C.SHOPIFY_API_VERSION}/graphql.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': SHOPIFY_TOKEN },
      body: JSON.stringify({ query: q }),
    });
    if (a.ok) {
      const v = (await a.json())?.data?.products?.nodes?.[0]?.metafield?.value;
      antiguos = v ? JSON.parse(v) : [];
    }
  }
  return { skus, antiguos, sinImagen };
}

async function chkFicha(ctx, idioma, handle, dispositivo, esFija = false) {
  const { page, resp, error } = await abrir(ctx, `${C.BASE}${idioma.prefijo}/products/${handle}`);
  const e = errorCarga(resp, error);
  if (e) return { p: e, page };
  const p = await comunes(page, idioma);
  const texto = await page.locator('main').innerText().catch(() => '');
  // Plantilla antigua: «… 2027 … - Estadio». Plantilla agregador (desde el lanzamiento, 21 dic 2026):
  // cabecera .ea-meta con un span de fecha (con el año) y otro de estadio.
  const meta = await page.locator('.ea-meta span').allInnerTexts().catch(() => []);
  const okAgregador = meta.length >= 2 && /\b20\d{2}\b/.test(meta[0]) && meta[1].trim() !== '';
  if (!okAgregador && !/\b20\d{2}\b[^\n]*\s[-–]\s*\S/.test(texto)) p.push({ nivel: 'critico', msg: 'No se ve la fecha y el estadio' });
  const enlaces = page.locator('a[href*="prf.hn"], a[href*="sjv.io"]');
  const n = await enlaces.count();
  if (n === 0) {
    // Sin proveedor activo, la ficha muestra a propósito el formulario "Avísame".
    if ((await page.locator('#avisame-form').count()) > 0) {
      if (esFija) p.push({ nivel: 'aviso', msg: 'Ficha fija sin proveedor activo: muestra "Avísame" en lugar del botón de compra. Si no es a propósito, cambiarla en config.mjs.' });
      return { p, page };
    }
    p.push({ nivel: 'critico', msg: 'No hay ningún enlace de afiliado (prf.hn / sjv.io) ni el formulario "Avísame"' });
    return { p, page };
  }
  const hrefs = await enlaces.evaluateAll((els) => els.map((a) => a.getAttribute('href')));
  const etiquetas = hrefs.map(etiquetaAfiliado);
  if (etiquetas.some((t) => !t)) p.push({ nivel: 'critico', msg: 'Un enlace de afiliado no lleva el SKU del evento (ar: / subId2=)' });
  if (dispositivo === 'movil' && !(await enlaces.first().isVisible()))
    p.push({ nivel: 'critico', msg: 'En móvil, el botón de compra no se ve' });

  // SKU y foto: una sola vez por ficha (no depende del idioma).
  if (!skuRevisado.has(handle)) {
    skuRevisado.add(handle);
    const { skus, antiguos, sinImagen } = await skusDeShopify(ctx, handle);
    for (const t of C.COMPROBAR_SKU ? etiquetas.filter(Boolean) : []) {
      if (skus.includes(t) || (antiguos && antiguos.includes(t))) continue;
      if (antiguos === null)
        p.push({ nivel: 'aviso', msg: `El enlace lleva el SKU ${t}, distinto del de la variante (${skus.join(', ')}). Sin clave de Shopify no se puede mirar el SKU antiguo.` });
      else p.push({ nivel: 'aviso', msg: `El enlace lleva el SKU ${t}, que no coincide ni con la variante (${skus.join(', ')}) ni con el SKU antiguo` });
    }
    if (C.AVISAR_FICHAS_SIN_IMAGEN && sinImagen) p.push({ nivel: 'aviso', msg: 'La ficha no tiene imagen' });
  }
  return { p, page };
}

async function chkBuscador(ctx, idioma) {
  const { page, resp, error } = await abrir(ctx, `${C.BASE}${idioma.prefijo}/search?q=${encodeURIComponent(C.BUSQUEDA)}`);
  const e = errorCarga(resp, error);
  if (e) return { p: e, page };
  const p = await comunes(page, idioma);
  if ((await page.locator('main a[href*="/products/"]').count()) === 0)
    p.push({ nivel: 'critico', msg: `Buscar "${C.BUSQUEDA}" no devuelve resultados` });
  return { p, page };
}

async function chkPrueba(ctx, idioma) {
  const { page } = await abrir(ctx, C.BASE + idioma.prefijo + '/');
  return { p: [{ nivel: 'critico', msg: 'PRUEBA: fallo forzado para comprobar que el aviso llega. No hay que hacer nada.' }], page };
}

// ---------- ejecución ----------

async function ejecutar(chk) {
  const ctx = await nuevoContexto(chk.dispositivo, chk.idioma);
  let r;
  try {
    r = await chk.fn(ctx);
  } catch (e) {
    r = { p: [{ nivel: 'critico', msg: `No se pudo comprobar: ${e.message.split('\n')[0]}` }] };
  }
  let captura = null;
  if (r.p.length && r.page) {
    captura = path.join(DIR_CAPTURAS, chk.id.replace(/[^a-z0-9]+/gi, '_') + '.jpg');
    await r.page.screenshot({ path: captura, type: 'jpeg', quality: 60 }).catch(() => (captura = null));
  }
  if (r.page) await r.page.close().catch(() => {});
  return { ...chk, problemas: r.p, captura };
}

function lista() {
  const L = [];
  const add = (id, tipo, url, idioma, dispositivo, fn) => L.push({ id, tipo, url, idioma, dispositivo, fn });
  const [EN] = C.IDIOMAS;
  add('tienda', 'Tienda', C.BASE, EN, 'escritorio', (ctx) => chkTienda(ctx));
  for (const idioma of C.IDIOMAS) {
    const pre = C.BASE + idioma.prefijo;
    add(`portada-${idioma.codigo}`, 'Portada', pre + '/', idioma, 'escritorio', (ctx) => chkPortada(ctx, idioma));
    add(`portada-${idioma.codigo}-movil`, 'Portada', pre + '/', idioma, 'movil', (ctx) => chkPortada(ctx, idioma));
    C.COLECCIONES.forEach((h, i) => {
      add(`listado-${h}-${idioma.codigo}`, 'Listado', `${pre}/collections/${h}`, idioma, 'escritorio', (ctx) => chkColeccion(ctx, idioma, h, 'escritorio'));
      if (i === 0)
        add(`listado-${h}-${idioma.codigo}-movil`, 'Listado', `${pre}/collections/${h}`, idioma, 'movil', (ctx) => chkColeccion(ctx, idioma, h, 'movil'));
    });
    add(`buscador-${idioma.codigo}`, 'Buscador', `${pre}/search?q=${C.BUSQUEDA}`, idioma, 'escritorio', (ctx) => chkBuscador(ctx, idioma));
  }
  return L;
}

function listaFichas() {
  const L = [];
  const fijas = new Set(C.FICHAS_FIJAS);
  const candidatas = [...handlesDeListados].filter((h) => !fijas.has(h));
  const azar = candidatas.sort(() => Math.random() - 0.5).slice(0, C.FICHAS_AL_AZAR);
  for (const idioma of C.IDIOMAS) {
    const pre = C.BASE + idioma.prefijo;
    [...C.FICHAS_FIJAS, ...azar].forEach((h, i) => {
      L.push({ id: `ficha-${h}-${idioma.codigo}`, tipo: i < C.FICHAS_FIJAS.length ? 'Ficha fija' : 'Ficha al azar', url: `${pre}/products/${h}`, idioma, dispositivo: 'escritorio', fn: (ctx) => chkFicha(ctx, idioma, h, 'escritorio', i < C.FICHAS_FIJAS.length) });
      if (i === 0)
        L.push({ id: `ficha-${h}-${idioma.codigo}-movil`, tipo: 'Ficha fija', url: `${pre}/products/${h}`, idioma, dispositivo: 'movil', fn: (ctx) => chkFicha(ctx, idioma, h, 'movil', true) });
    });
  }
  return L;
}

async function pasada(checks) {
  const out = [];
  for (const c of checks) out.push(await ejecutar(c));
  return out;
}

// ---------- informes ----------

function filas(resultados, nivel) {
  const f = [];
  for (const r of resultados)
    for (const p of r.problemas.filter((x) => x.nivel === nivel))
      f.push({ tipo: r.tipo, url: r.url, idioma: r.idioma.nombre, dispositivo: r.dispositivo, msg: p.msg, captura: r.captura });
  return f;
}

function tabla(f) {
  if (!f.length) return '<p>Nada.</p>';
  const td = 'style="border:1px solid #D1D5DB;padding:6px 8px;vertical-align:top;font-size:14px"';
  return (
    `<table style="border-collapse:collapse;font-family:Arial,sans-serif"><tr>` +
    ['Página', 'Idioma', 'Dispositivo', 'Qué ha fallado'].map((h) => `<th ${td} align="left">${h}</th>`).join('') +
    '</tr>' +
    f.map((x) => `<tr><td ${td}><a href="${esc(x.url)}">${esc(x.tipo)}</a><br><span style="color:#6B7280;font-size:12px">${esc(x.url)}</span></td><td ${td}>${esc(x.idioma)}</td><td ${td}>${esc(x.dispositivo)}</td><td ${td}>${esc(x.msg)}</td></tr>`).join('') +
    '</table>'
  );
}

function leerSemana() {
  try {
    return JSON.parse(fs.readFileSync(FICHERO_SEMANA, 'utf8'));
  } catch {
    return { desde: ahoraMadrid(), ejecuciones: 0, criticos: [], avisos: {} };
  }
}

async function enviar(payload) {
  if (!WEBHOOK) throw new Error('Falta el secreto MAKE_WEBHOOK_URL: no se puede enviar el email.');
  const r = await fetch(WEBHOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  if (!r.ok) throw new Error(`Make respondió ${r.status} al enviar el aviso`);
  console.log(`Enviado a Make: ${payload.asunto}`);
}

// ---------- principal ----------

browser = await chromium.launch();
const inicio = Date.now();

let base = lista();
if (MODO === 'prueba_fallo') base.unshift({ id: 'prueba', tipo: 'Prueba', url: C.BASE + '/', idioma: C.IDIOMAS[0], dispositivo: 'escritorio', fn: (ctx) => chkPrueba(ctx, C.IDIOMAS[0]) });
let res = await pasada(base);
res = res.concat(await pasada(listaFichas()));

// Reintento de lo que tenga fallos críticos (salvo la prueba forzada).
const fallidos = res.filter((r) => r.id !== 'prueba' && r.problemas.some((p) => p.nivel === 'critico'));
if (fallidos.length) {
  console.log(`${fallidos.length} comprobaciones con fallos. Reintento en ${C.MINUTOS_REINTENTO} minutos…`);
  await sleep(C.MINUTOS_REINTENTO * 60000);
  const repetidos = await pasada(fallidos);
  const porId = Object.fromEntries(repetidos.map((r) => [r.id, r]));
  res = res.map((r) => porId[r.id] || r);
}
await browser.close();

const criticos = filas(res, 'critico');
const avisos = filas(res, 'aviso');
const minutos = Math.round((Date.now() - inicio) / 60000);
console.log(`Revisadas ${res.length} páginas en ${minutos} min: ${criticos.length} fallos críticos, ${avisos.length} avisos.`);
for (const x of [...criticos, ...avisos]) console.log(`- ${x.tipo} | ${x.idioma} | ${x.dispositivo} | ${x.url} | ${x.msg}`);

const pie = `<p style="color:#6B7280;font-size:12px">Revisadas ${res.length} páginas el ${ahoraMadrid()}. ${RUN_URL ? `<a href="${RUN_URL}">Ejecución y todas las capturas</a>.` : ''}</p>`;

// Resumen para GitHub (pantalla de la ejecución).
if (process.env.GITHUB_STEP_SUMMARY)
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `<h3>Fallos críticos</h3>${tabla(criticos)}<h3>Avisos</h3>${tabla(avisos)}${pie}`);

// Acumular la semana.
const semana = leerSemana();
semana.ejecuciones += 1;
for (const x of criticos) semana.criticos.push({ fecha: ahoraMadrid(), ...x, captura: undefined });
for (const x of avisos) {
  const k = `${x.url}|${x.msg}`;
  semana.avisos[k] = { ...x, captura: undefined, veces: (semana.avisos[k]?.veces || 0) + 1 };
}

// Aviso inmediato.
if (criticos.length) {
  const conCaptura = criticos.find((x) => x.captura && fs.existsSync(x.captura))?.captura;
  await enviar({
    tipo: 'alerta',
    asunto: `[Infotickets] ${criticos.length} ${criticos.length === 1 ? 'fallo crítico' : 'fallos críticos'} en la web`,
    html: `<div style="font-family:Arial,sans-serif;color:#111827"><p>El monitor diario ha encontrado fallos que siguen ahí tras repetir la comprobación ${C.MINUTOS_REINTENTO} minutos después.</p>${tabla(criticos)}${conCaptura ? '<p>Se adjunta la captura del primer fallo.</p>' : ''}${pie}</div>`,
    captura_nombre: conCaptura ? path.basename(conCaptura) : '',
    captura_base64: conCaptura ? fs.readFileSync(conCaptura).toString('base64') : '',
  });
}

// Resumen semanal.
if (MODO === 'semanal' || diaSemanaMadrid() === C.DIA_RESUMEN) {
  const listaAvisos = Object.values(semana.avisos);
  const textoAvisos = listaAvisos.map((a) => ({ ...a, msg: `${a.msg} (visto ${a.veces} ${a.veces === 1 ? 'vez' : 'veces'})` }));
  await enviar({
    tipo: 'resumen',
    asunto: `[Infotickets] Resumen semanal del monitor: ${semana.criticos.length} fallos críticos, ${listaAvisos.length} avisos`,
    html: `<div style="font-family:Arial,sans-serif;color:#111827"><p>Semana desde el ${esc(semana.desde)}: ${semana.ejecuciones} ejecuciones del monitor.</p><h3>Fallos críticos de la semana</h3>${tabla(semana.criticos.map((c) => ({ ...c, msg: `${c.fecha}: ${c.msg}` })))}<h3>Avisos (no urgentes)</h3>${tabla(textoAvisos)}${pie}</div>`,
    captura_nombre: '',
    captura_base64: '',
  });
  fs.writeFileSync(FICHERO_SEMANA, JSON.stringify({ desde: ahoraMadrid(), ejecuciones: 0, criticos: [], avisos: {} }));
} else {
  fs.writeFileSync(FICHERO_SEMANA, JSON.stringify(semana));
}
