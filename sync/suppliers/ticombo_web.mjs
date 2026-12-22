// Lector de la página del evento en ticombo.com (22 dic). La API de Ticombo no dice si hay entradas ni
// el precio; la página sí, en sus datos estructurados (JSON-LD, sin JavaScript):
//   con entradas  → offers: { price: 23, priceCurrency: "EUR", availability: "…/OnlineOnly" }
//   sin entradas  → offers: { availability: "https://schema.org/SoldOut" } (sin precio)
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Dirección de la página a partir del enlace de afiliado guardado (…/destination:URL-codificada)
export function paginaDesdeEnlace(enlace) {
  const m = String(enlace || '').match(/destination:([^/]+)$/) || String(enlace || '').match(/destination:(.+)$/);
  if (m) { try { return decodeURIComponent(m[1]); } catch { return ''; } }
  return /^https:\/\/www\.ticombo\.com\//.test(enlace || '') ? enlace : '';
}

// Saca la oferta del HTML. Devuelve { estado: 'disponible' | 'agotado' | 'desconocido', precio, moneda }
export function leerOfertaHtml(html) {
  const bloques = [...String(html).matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
  for (const b of bloques) {
    let j; try { j = JSON.parse(b); } catch { continue; }
    const nodos = Array.isArray(j) ? j : j['@graph'] ? j['@graph'] : [j];
    const ev = nodos.find(n => /Event/.test(String(n?.['@type'])) && n.offers);
    if (!ev) continue;
    const ofs = Array.isArray(ev.offers) ? ev.offers : [ev.offers];
    const precios = ofs.map(o => Number(o.price ?? o.lowPrice)).filter(n => Number.isFinite(n) && n > 0);
    if (precios.length) return { estado: 'disponible', precio: Math.min(...precios), moneda: ofs.find(o => o.priceCurrency)?.priceCurrency || 'EUR' };
    if (ofs.some(o => /SoldOut|OutOfStock/i.test(String(o.availability)))) return { estado: 'agotado', precio: null, moneda: null };
    return { estado: 'desconocido', precio: null, moneda: null };
  }
  return { estado: 'desconocido', precio: null, moneda: null };
}

export async function leerOferta(url) {
  for (let t = 1; t <= 3; t++) {
    const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en' }, redirect: 'follow' }).catch(e => ({ ok: false, status: 0, text: async () => String(e) }));
    if (r.status === 429 || r.status >= 500 || r.status === 0) { await sleep(3000 * t); continue; }
    if (r.status === 404 || r.status === 410) return { estado: 'no existe', precio: null, moneda: null, http: r.status };
    if (!r.ok) return { estado: 'desconocido', precio: null, moneda: null, http: r.status };
    return { ...leerOfertaHtml(await r.text()), http: r.status };
  }
  return { estado: 'desconocido', precio: null, moneda: null, http: 'reintentos' };
}
