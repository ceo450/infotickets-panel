// Escritura real en Shopify (Bloque 5, paso 5).
//
// Convierte las filas del plan (lib/match.mjs) en cambios y los aplica:
//   actualizar, enriquecer, quitar  → automáticos (campos de la ficha)
//   + rellenar huecos: estadio, ciudad y país que la ficha no tenga, si el proveedor los da (nunca sobrescribe)
//   crear                           → ficha nueva en BORRADOR con la etiqueta "pendiente-aprobacion";
//                                     Miquel la aprueba o rechaza en la pestaña Aprobar del panel
//   revisar, candidato, fuera       → no se toca nada (solo informe)
//
// Seguridad: tope de cambios por ejecución, freno si salen demasiadas bajas y un archivo
// deshacer.json con el valor anterior de cada campo tocado y las fichas creadas.

import { norm } from './participants.mjs';

export const ETIQUETA_PENDIENTE = 'pendiente-aprobacion';
export const ETIQUETA_RECHAZADA = 'rechazada';
export const PLANTILLA_ANTIGUA = 'viagogo-products'; // hasta el lanzamiento (Bloque 6) las fichas nuevas salen como las migradas
const AVISO_AFILIACION = 'Some links on this page may lead to affiliate sites, which means Infotickets could earn a commission if you make a purchase, at no extra cost to you.';
const MESES_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Zona horaria del país del partido, para guardar date_and_time con su desfase real.
const ZONAS = {
  AR: 'America/Argentina/Buenos_Aires', BR: 'America/Sao_Paulo', CO: 'America/Bogota', UY: 'America/Montevideo',
  CL: 'America/Santiago', PE: 'America/Lima', PY: 'America/Asuncion', EC: 'America/Guayaquil', MX: 'America/Mexico_City',
  US: 'America/New_York', ES: 'Europe/Madrid', GB: 'Europe/London', IT: 'Europe/Rome', DE: 'Europe/Berlin', FR: 'Europe/Paris',
  PT: 'Europe/Lisbon', NL: 'Europe/Amsterdam', BE: 'Europe/Brussels',
};
export function desfase(pais, fecha) {
  const tz = ZONAS[pais];
  if (!tz) return '-04:00'; // mismo criterio que el panel (ver Bloqueos: desfase -04:00)
  try {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' }).formatToParts(new Date(`${fecha}T12:00:00Z`));
    const v = p.find(x => x.type === 'timeZoneName')?.value || '';
    const m = v.match(/GMT([+-]\d{2}):?(\d{2})?/);
    return m ? `${m[1]}:${m[2] || '00'}` : '+00:00';
  } catch { return '-04:00'; }
}

const paisDe = p => (p?.pais || (p?.codigo || '').slice(5, 7) || '').toUpperCase();
const bandera = cc => (/^[A-Z]{2}$/.test(cc) && cc !== 'XX' ? cc.replace(/./g, c => String.fromCodePoint(127397 + c.charCodeAt(0))) : '');
const nombrePais = cc => { try { return cc && cc !== 'XX' ? new Intl.DisplayNames(['en'], { type: 'region' }).of(cc) : ''; } catch { return ''; } };
const slug = s => norm(s).replace(/\s+/g, '-');
const dinero = n => JSON.stringify({ amount: Number(n).toFixed(2), currency_code: 'EUR' });
const lista = v => { try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };

// Fecha y hora con el desfase: si la ficha ya tiene fecha, conserva su hora y desfase salvo que el proveedor dé hora.
export function fechaHora(fecha, hora, anterior, pais) {
  const m = String(anterior || '').match(/T(\d{2}:\d{2})(?::\d{2})?([+-]\d{2}:\d{2}|Z)?$/);
  const h = hora || m?.[1] || '00:00';
  const off = m?.[2] && m[2] !== 'Z' ? m[2] : desfase(pais, fecha);
  return `${fecha}T${h}:00${off}`;
}

// Cambios en una ficha existente. Devuelve { productId, title, accion, set: [metafields], antes: [{namespace,key,value|null}] }
export function cambiosFicha(row, { supplier, productos }) {
  const pr = productos.get(row.ficha.id);
  if (!pr) return null;
  const P = supplier.prefijo, ev = row.evento;
  const set = [], antes = [];
  const pon = (namespace, key, type, value, previo) => {
    set.push({ ownerId: pr.id, namespace, key, type, value });
    antes.push({ namespace, key, type, value: previo ?? null });
  };
  for (const c of row.cambios || []) {
    if (c.campo === `${P}_event_id`) pon('suppliers', c.campo, 'single_line_text_field', c.despues, pr.suppliers[c.campo]);
    else if (c.campo === `${P}_url`) pon('suppliers', c.campo, 'url', c.despues, pr.suppliers[c.campo]);
    else if (c.campo === `${P}_price_from` && ev?.price != null) pon('suppliers', c.campo, 'money', dinero(ev.price), pr.suppliers[c.campo]);
    else if (c.campo === 'active') {
      const act = lista(pr.suppliers.active);
      const nuevo = row.accion === 'quitar' ? act.filter(g => g !== supplier.id) : [...new Set([...act, supplier.id])];
      pon('suppliers', 'active', 'list.metaobject_reference', JSON.stringify(nuevo), pr.suppliers.active);
    } else if (c.campo === 'fecha' && ev?.date) {
      const [, l, v] = String(pr.matchKey).split('|');
      if (l && v) pon('event', 'match_key', 'single_line_text_field', `${ev.date}|${l}|${v}`, pr.matchKey);
      pon('my_fields', 'date_and_time', 'date_time', fechaHora(ev.date, ev.time, pr.date, paisDe(pr.local)), pr.date || null);
    }
  }
  // Rellenar huecos (11 dic): estadio, ciudad y país solo si la ficha no los tiene. Nunca se sobrescribe.
  if (ev && row.accion !== 'quitar') {
    const pais = /^[A-Za-z]{2}$/.test(ev.country || '') ? nombrePais(ev.country.toUpperCase()) : (ev.country || '');
    if (!pr.estadio && ev.venue) pon('custom', 'estadio', 'single_line_text_field', ev.venue, null);
    if (!pr.ubicacion && ev.city) pon('custom', 'ubicacion', 'single_line_text_field', ev.city, null);
    if (!pr.country && pais) pon('custom', 'country', 'single_line_text_field', pais, null);
  }
  // Cuando no hay cambio de fecha pero el proveedor da una hora distinta, no se toca: la hora la confirma Miquel.
  const accion = row.accion === 'sin cambios' ? 'rellenar' : row.accion;
  return set.length ? { productId: pr.id, title: pr.title, accion, set, antes } : null;
}

// Ficha nueva (borrador pendiente de aprobación).
export function fichaNueva(row, { supplier, porCodigo }) {
  const ev = row.evento, pr = row.propuesta;
  const [cl, cv] = pr.matchKey.split('|').slice(1);
  const L = porCodigo.get(cl), V = porCodigo.get(cv);
  const pais = paisDe(L) !== 'XX' ? paisDe(L) : paisDe(V);
  const flag = bandera(pais);
  const titulo = flag ? `${pr.title} ${flag}` : pr.title; // hasta el Bloque 6 los títulos llevan bandera, como el resto
  const ciudad = L?.ciudad || '';
  const d = new Date(`${ev.date}T12:00:00Z`);
  const cuando = `${MESES_EN[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
  const P = supplier.prefijo;
  const mf = [
    ['my_fields', 'date_and_time', 'date_time', fechaHora(ev.date, ev.time, '', pais)],
    ['custom', 'tipo', 'single_line_text_field', 'Tickets'],
    ['custom', 'ubicacion', 'single_line_text_field', ciudad],
    ['custom', 'estadio', 'single_line_text_field', ev.venue || ''],
    ['custom', 'country', 'single_line_text_field', nombrePais(pais)],
    ['custom', 'additional_information', 'multi_line_text_field', AVISO_AFILIACION],
    ['custom', 'viagogo_url', 'url', pr.url], // botón de la plantilla antigua (decidido 11 dic, opción A)
    ['event', 'participants', 'list.metaobject_reference', JSON.stringify([L?.id, V?.id])],
    ['event', 'match_key', 'single_line_text_field', pr.matchKey],
    ['suppliers', `${P}_event_id`, 'single_line_text_field', String(ev.id)],
    ['suppliers', `${P}_url`, 'url', pr.url],
    ...(ev.price != null ? [['suppliers', `${P}_price_from`, 'money', dinero(ev.price)]] : []),
    ['suppliers', 'active', 'list.metaobject_reference', JSON.stringify([supplier.id])],
  ].filter(x => x[3] !== '').map(([namespace, key, type, value]) => ({ namespace, key, type, value }));
  return {
    accion: 'crear', sku: pr.sku, matchKey: pr.matchKey,
    product: {
      title: titulo, handle: `${slug(pr.title)}-tickets`, status: 'DRAFT', vendor: 'Infotickets', productType: 'Tickets',
      tags: ['Tickets', ETIQUETA_PENDIENTE, `sync-${supplier.handle}`, ...(ev.time ? [] : ['hora-por-confirmar'])],
      templateSuffix: PLANTILLA_ANTIGUA,
      seo: {
        title: `Buy ${pr.title} tickets | Infotickets.com`,
        description: `Find tickets for ${pr.title}${ciudad ? ` in ${ciudad}` : ''} on ${cuando}. Compare official and resale sellers and buy on their website.`,
      },
      metafields: mf,
      collectionsToJoin: (pr.colecciones || []).filter(Boolean),
    },
    handleAlt: `${slug(pr.title)}-tickets-${d.getUTCDate()}-${MESES_EN[d.getUTCMonth()].toLowerCase()}-${d.getUTCFullYear()}`,
  };
}

// Prepara la lista de operaciones aplicando los topes. No escribe nada.
export function preparar(rows, { supplier, products, participants, max = 50, maxBajasPct = 10 }) {
  const productos = new Map(products.map(p => [p.id, p]));
  const porCodigo = new Map(participants.map(p => [p.codigo, p]));
  const avisos = [];
  const auto = rows.filter(r => ['actualizar', 'enriquecer', 'quitar', 'sin cambios'].includes(r.accion) && r.ficha);
  const conProveedor = products.filter(p => String(p.suppliers.active || '').includes(supplier.id)).length;
  const bajas = auto.filter(r => r.accion === 'quitar').length;
  const topeBajas = Math.max(3, Math.floor(conProveedor * maxBajasPct / 100));
  let usar = auto;
  if (bajas > topeBajas) {
    avisos.push(`Freno de seguridad: salen ${bajas} bajas de ${supplier.name} (de ${conProveedor} fichas con el proveedor; tope ${topeBajas}). No se quita ninguna: revisa el catálogo.`);
    usar = auto.filter(r => r.accion !== 'quitar');
  }
  const ops = [];
  for (const r of usar) { const c = cambiosFicha(r, { supplier, productos }); if (c) ops.push(c); }
  for (const r of rows.filter(r => r.accion === 'crear')) ops.push(fichaNueva(r, { supplier, porCodigo }));
  if (ops.length > max) {
    avisos.push(`Tope de ${max} cambios por ejecución: se aplican ${max} de ${ops.length}. El resto entra en la siguiente ejecución.`);
    // Primero lo automático (precios y enlaces de fichas que ya están a la venta), después las fichas nuevas.
    return { ops: ops.slice(0, max), pendientes: ops.length - max, avisos };
  }
  return { ops, pendientes: 0, avisos };
}

// Aplica las operaciones. gql: función (query, variables) → data. Devuelve { hechas, errores, deshacer }.
export async function aplicar(ops, { gql, log = () => {} }) {
  const deshacer = { fecha: new Date().toISOString(), campos: [], creadas: [] };
  const hechas = [], errores = [];
  // 1) Campos de fichas existentes, de 5 en 5 fichas (metafieldsSet admite 25 campos por llamada)
  const fichas = ops.filter(o => o.set);
  for (let i = 0; i < fichas.length; i += 5) {
    const lote = fichas.slice(i, i + 5);
    try {
      const d = await gql(`mutation($m:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$m){ userErrors{ field message } } }`, { m: lote.flatMap(o => o.set) });
      const err = d.metafieldsSet.userErrors || [];
      if (err.length) { lote.forEach(o => errores.push({ ...resumenOp(o), error: err.map(e => e.message).join('; ') })); continue; }
      lote.forEach(o => { hechas.push(resumenOp(o)); deshacer.campos.push({ productId: o.productId, title: o.title, antes: o.antes }); log(`✅ ${o.accion}: ${o.title}`); });
    } catch (e) { lote.forEach(o => errores.push({ ...resumenOp(o), error: e.message })); }
  }
  // 2) Fichas nuevas, una a una
  for (const o of ops.filter(o => o.product)) {
    try {
      let d = await crearProducto(gql, o.product);
      let err = d.productCreate.userErrors || [];
      if (err.some(e => /handle/i.test((e.field || []).join('.') + e.message))) {
        d = await crearProducto(gql, { ...o.product, handle: o.handleAlt });
        err = d.productCreate.userErrors || [];
      }
      if (err.length) { errores.push({ ...resumenOp(o), error: err.map(e => e.message).join('; ') }); continue; }
      const p = d.productCreate.product;
      deshacer.creadas.push({ id: p.id, title: p.title, sku: o.sku });
      const v = p.variants.nodes[0];
      const d2 = await gql(`mutation($p:ID!,$v:[ProductVariantsBulkInput!]!){ productVariantsBulkUpdate(productId:$p, variants:$v){ userErrors{ field message } } }`,
        { p: p.id, v: [{ id: v.id, price: '0.00', inventoryPolicy: 'CONTINUE', inventoryItem: { sku: o.sku, tracked: false, requiresShipping: false } }] });
      const e2 = d2.productVariantsBulkUpdate.userErrors || [];
      if (e2.length) errores.push({ ...resumenOp(o), error: 'ficha creada, pero el SKU no: ' + e2.map(e => e.message).join('; ') });
      else { hechas.push({ ...resumenOp(o), id: p.id, handle: p.handle }); log(`🆕 borrador: ${p.title} (${o.sku})`); }
    } catch (e) { errores.push({ ...resumenOp(o), error: e.message }); }
  }
  return { hechas, errores, deshacer };
}

const crearProducto = (gql, product) => gql(
  `mutation($p:ProductCreateInput!){ productCreate(product:$p){ product{ id title handle variants(first:1){ nodes{ id } } } userErrors{ field message } } }`,
  { p: product });

const resumenOp = o => o.product
  ? { accion: 'crear', ficha: o.product.title, sku: o.sku }
  : { accion: o.accion, ficha: o.title, campos: o.set.map(s => s.key).join(', ') };

// Deshace una ejecución: devuelve los campos a su valor anterior y borra las fichas creadas que sigan en borrador.
export async function revertir(deshacer, { gql, log = () => {} }) {
  let ok = 0, ko = 0;
  for (const f of deshacer.campos || []) {
    const poner = f.antes.filter(a => a.value != null).map(a => ({ ownerId: f.productId, namespace: a.namespace, key: a.key, type: a.type, value: a.value }));
    const borrar = f.antes.filter(a => a.value == null).map(a => ({ ownerId: f.productId, namespace: a.namespace, key: a.key }));
    try {
      if (poner.length) { const d = await gql(`mutation($m:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$m){ userErrors{ message } } }`, { m: poner }); if (d.metafieldsSet.userErrors.length) throw new Error(d.metafieldsSet.userErrors[0].message); }
      if (borrar.length) { const d = await gql(`mutation($m:[MetafieldIdentifierInput!]!){ metafieldsDelete(metafields:$m){ userErrors{ message } } }`, { m: borrar }); if (d.metafieldsDelete.userErrors.length) throw new Error(d.metafieldsDelete.userErrors[0].message); }
      ok++; log(`↩️ ${f.title}`);
    } catch (e) { ko++; log(`❌ ${f.title}: ${e.message}`); }
  }
  for (const c of deshacer.creadas || []) {
    try {
      const s = await gql(`query($id:ID!){ product(id:$id){ status } }`, { id: c.id });
      if (!s.product) { log(`· ${c.title}: ya no existe`); continue; }
      if (s.product.status !== 'DRAFT') { log(`⚠️ ${c.title}: ya está aprobada (${s.product.status}); no se borra`); continue; }
      const d = await gql(`mutation($id:ID!){ productDelete(input:{ id:$id }){ userErrors{ message } } }`, { id: c.id });
      if (d.productDelete.userErrors.length) throw new Error(d.productDelete.userErrors[0].message);
      ok++; log(`🗑️ borrador borrado: ${c.title}`);
    } catch (e) { ko++; log(`❌ ${c.title}: ${e.message}`); }
  }
  return { ok, ko };
}
