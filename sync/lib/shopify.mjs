// Acceso a Shopify (Admin GraphQL) desde GitHub Actions o desde la terminal.
// Credenciales por variables de entorno (secretos de GitHub, nunca en el repositorio):
//   SHOPIFY_STORE          infoticket.myshopify.com (por defecto)
//   SHOPIFY_CLIENT_ID + SHOPIFY_CLIENT_SECRET   (app "Ticombo Panel", como el panel)
//   o SHOPIFY_TOKEN        (token de acceso ya hecho)

import { leerAntigua } from './fechas.mjs';
export const STORE = process.env.SHOPIFY_STORE || 'infoticket.myshopify.com';
const API = '2025-01';
const sleep = ms => new Promise(r => setTimeout(r, ms));

let token = process.env.SHOPIFY_TOKEN || '';

async function getToken() {
  if (token) return token;
  const id = process.env.SHOPIFY_CLIENT_ID, secret = process.env.SHOPIFY_CLIENT_SECRET;
  if (!id || !secret) throw new Error('Faltan los secretos de Shopify (SHOPIFY_CLIENT_ID y SHOPIFY_CLIENT_SECRET, o SHOPIFY_TOKEN)');
  const res = await fetch(`https://${STORE}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: id, client_secret: secret, grant_type: 'client_credentials' }),
  });
  const raw = await res.text();
  let d; try { d = JSON.parse(raw); } catch { throw new Error(`Shopify no ha dado clave (HTTP ${res.status})`); }
  if (!d.access_token) throw new Error(`Shopify no ha dado clave: ${d.error_description || d.error || raw.slice(0, 200)}`);
  token = d.access_token;
  return token;
}

// opts.version: otra versión de la API (las reglas de colección por "sources" necesitan 2026-10 o posterior)
export async function gql(query, variables = {}, opts = {}) {
  for (let t = 1; ; t++) {
    const res = await fetch(`https://${STORE}/admin/api/${opts.version || API}/graphql.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': await getToken() },
      body: JSON.stringify({ query, variables }),
    }).catch(e => ({ ok: false, status: 0, text: async () => String(e) }));
    const raw = await res.text();
    let d; try { d = JSON.parse(raw); } catch { d = null; }
    const throttled = res.status === 429 || d?.errors?.some?.(e => e.extensions?.code === 'THROTTLED');
    if ((throttled || res.status >= 500 || res.status === 0) && t <= 6) { await sleep(1500 * t); continue; }
    if (!res.ok || !d) throw new Error(`Shopify HTTP ${res.status}: ${raw.slice(0, 300)}`);
    if (d.errors) throw new Error(`Shopify: ${JSON.stringify(d.errors).slice(0, 400)}`);
    const avail = d.extensions?.cost?.throttleStatus?.currentlyAvailable;
    if (avail != null && avail < 300) await sleep(1000);
    return d.data;
  }
}

async function paged(query, pick, log) {
  const out = []; let after = null;
  do {
    const d = await gql(query, { a: after });
    const conn = pick(d);
    out.push(...conn.nodes);
    after = conn.pageInfo.hasNextPage ? conn.pageInfo.endCursor : null;
    if (log) log(out.length);
  } while (after);
  return out;
}

const fieldsOf = n => Object.fromEntries((n.fields || []).map(f => [f.key, f.value]));
const jsonList = v => { try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };

export async function loadParticipants(log) {
  const nodes = await paged(
    `query($a:String){ metaobjects(type:"participant", first:250, after:$a){ pageInfo{hasNextPage endCursor} nodes{ id handle fields{ key value } } } }`,
    d => d.metaobjects, log);
  return nodes.map(n => {
    const f = fieldsOf(n);
    return {
      id: n.id, name: f.name || '', codigo: (f.codigo || n.handle || '').toUpperCase(),
      alias: jsonList(f.alias), coleccion: f.coleccion || null, tipo: f.tipo || '', pais: f.pais || '', ciudad: f.ciudad || '',
      nombreWeb: f.nombre_web || '',
    };
  });
}

export async function loadSuppliers() {
  const d = await gql(`{ metaobjects(type:"supplier", first:100){ nodes{ id handle fields{ key value } } } }`);
  return d.metaobjects.nodes.map(n => {
    const f = fieldsOf(n);
    return {
      id: n.id, handle: n.handle, name: f.name || n.handle, prefijo: f.prefijo || n.handle,
      tipo: f.tipo || '', red: f.red || '', paramCanal: f.param_canal || '', paramSku: f.param_sku || '',
      activo: f.activo !== 'false',
    };
  });
}

// Fichas activas y en borrador (las archivadas no cuentan).
export async function loadProducts(log) {
  const nodes = await paged(
    `query($a:String){ products(first:40, after:$a, query:"status:active OR status:draft"){ pageInfo{hasNextPage endCursor}
      nodes{ id title handle status templateSuffix
        variants(first:1){ nodes{ sku } }
        pa: metafield(namespace:"event", key:"participants"){ value }
        mk: metafield(namespace:"event", key:"match_key"){ value }
        dt: metafield(namespace:"my_fields", key:"date_and_time"){ value updatedAt }
        comp: metafield(namespace:"custom", key:"competicion"){ value }
        est: metafield(namespace:"custom", key:"estadio"){ value }
        ubi: metafield(namespace:"custom", key:"ubicacion"){ value }
        pais: metafield(namespace:"custom", key:"country"){ value }
        compe: metafield(namespace:"event", key:"competition"){ value }
        sup: metafields(namespace:"suppliers", first:30){ nodes{ key value } }
      } } }`,
    d => d.products, log);
  return nodes.map(n => ({
    id: n.id, title: n.title, handle: n.handle, status: n.status, template: n.templateSuffix || '',
    sku: n.variants.nodes[0]?.sku || '',
    participants: jsonList(n.pa?.value), matchKey: n.mk?.value || '',
    date: n.dt?.value || '', dateReal: n.dt ? leerAntigua(n.dt.value, n.dt.updatedAt) : '', dtGuardada: n.dt?.updatedAt || '', comp: n.comp?.value || '',
    estadio: n.est?.value || '', ubicacion: n.ubi?.value || '', country: n.pais?.value || '', competition: n.compe?.value || '',
    suppliers: Object.fromEntries(n.sup.nodes.map(m => [m.key, m.value])),
  }));
}

// Lista de competiciones (metaobject competition, 15 dic): nombre, alias por proveedor, activa y colección de liga
export async function loadCompetitions() {
  const nodes = await paged(`query($a:String){ metaobjects(type:"competition", first:250, after:$a){ pageInfo{hasNextPage endCursor} nodes{ id handle fields{ key value } } } }`, d => d.metaobjects);
  return nodes.map(n => { const f = fieldsOf(n); return { id: n.id, handle: n.handle, name: f.name || n.handle, alias: jsonList(f.alias), activa: f.activa !== 'false', coleccion: f.coleccion || null }; });
}

// Lista de ciudades (metaobject city, 18 dic): para poner event.city a las fichas nuevas
export async function loadCities() {
  const nodes = await paged(`query($a:String){ metaobjects(type:"city", first:250, after:$a){ pageInfo{hasNextPage endCursor} nodes{ id handle fields{ key value } } } }`, d => d.metaobjects);
  return nodes.map(n => { const f = fieldsOf(n); return { id: n.id, handle: n.handle, name: f.name || n.handle, pais: f.pais || '', alias: jsonList(f.alias), coleccion: f.coleccion || null }; });
}

// Claves (match_key) de las fichas que Miquel rechazó en el panel: no se vuelven a proponer.
export async function loadRechazadas() {
  const nodes = await paged(
    `query($a:String){ products(first:100, after:$a, query:"status:archived AND tag:rechazada"){ pageInfo{hasNextPage endCursor}
      nodes{ mk: metafield(namespace:"event", key:"match_key"){ value } } } }`,
    d => d.products);
  return new Set(nodes.map(n => n.mk?.value).filter(Boolean));
}
