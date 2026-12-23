// Lector del catálogo de FTA Tickets (Impact, formato XML "CUSTOM").
// Convierte cada evento al formato común de lib/match.mjs.
//
// Aún no tenemos un XML real en el repositorio, así que el lector busca cada dato
// entre varios nombres de campo posibles. Con `node run.mjs --diagnostico` se ve
// qué campos trae el archivo y cómo se han leído; si alguno no casa, se añade aquí.

import { XMLParser } from 'fast-xml-parser';

const CAMPOS = {
  id: ['id', 'catalogitemid', 'uniquemerchantsku', 'sku', 'productid', 'itemid', 'eventid', 'prodsku'],
  name: ['name', 'title', 'productname', 'eventname'],
  url: ['url', 'trackinglink', 'trackingurl', 'link', 'producturl', 'deeplink', 'affiliateurl'],
  price: ['currentprice', 'price', 'saleprice', 'minprice', 'pricefrom', 'lowestprice', 'originalprice'],
  currency: ['currency', 'currencycode', 'pricecurrency'],
  date: ['matchdate', 'eventdate', 'date', 'startdate', 'eventstartdate', 'fecha'],
  time: ['matchtime', 'eventtime', 'time', 'starttime', 'localtime', 'hora'],
  venue: ['venue', 'venuename', 'stadium', 'estadio'],
  city: ['city', 'venuecity', 'ciudad'],
  country: ['country', 'countrycode', 'venuecountry', 'pais'],
  category: ['category', 'categoria', 'productcategory', 'eventtype', 'type', 'genre', 'subcategory'],
  home: ['teamhome', 'hometeam', 'home', 'localteam', 'team1', 'equipolocal'],
  away: ['teamaway', 'awayteam', 'away', 'visitorteam', 'visitingteam', 'team2', 'equipovisitante'],
};

const k = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const text = v => (v == null ? '' : typeof v === 'object' ? (v['#text'] ?? '') : v).toString().trim();

// Aplana un objeto del XML: { "Home Team": "...", Attr: {...} } → { hometeam: "..." }
export function flat(obj, out = {}) {
  for (const [key, v] of Object.entries(obj || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v) && !('#text' in v)) flat(v, out);
    else if (!Array.isArray(v)) { const kk = k(key.replace(/^@_/, '')); if (!(kk in out)) out[kk] = text(v); }
  }
  return out;
}
const pick = (f, names) => { for (const n of names) if (f[n]) return f[n]; return ''; };

// La lista de eventos es el array de objetos más largo del documento.
function findItems(node) {
  let best = [];
  (function walk(n) {
    if (Array.isArray(n)) { if (n.length > best.length && n.every(x => x && typeof x === 'object')) best = n; n.forEach(walk); }
    else if (n && typeof n === 'object') Object.values(n).forEach(walk);
  })(node);
  return best;
}

export function parseXml(xml) {
  const doc = new XMLParser({ ignoreAttributes: false, parseTagValue: false, trimValues: true }).parse(xml);
  return findItems(doc).map(it => flat(it));
}

// "2026-12-02", "2026-12-02T21:30", "02/12/2026", "Dec 2, 2026"… → "AAAA-MM-DD"
export function isoDate(s) {
  s = String(s || '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/); // día/mes/año
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const t = Date.parse(s);
  return Number.isNaN(t) ? '' : new Date(t).toISOString().slice(0, 10);
}
const isoTime = s => { const m = String(s || '').match(/(\d{1,2}):(\d{2})/); return m ? `${m[1].padStart(2, '0')}:${m[2]}` : null; };
const num = s => { const n = parseFloat(String(s || '').replace(/[^0-9.,]/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.')); return Number.isFinite(n) ? n : null; };

const FUTBOL = /football|soccer|futbol|fútbol|futebol|calcio/i;

// rate: cuántos EUR vale 1 USD
export function toEvents(items, { usdToEur }) {
  return items.map(f => {
    let home = pick(f, CAMPOS.home), away = pick(f, CAMPOS.away);
    const name = pick(f, CAMPOS.name);
    const cat = pick(f, CAMPOS.category);
    // La API de Impact no trae categoría ni equipos: en fútbol el nombre siempre es "Local vs Visitante".
    if ((!home || !away) && (FUTBOL.test(cat) || (!cat && /\s+vs\.?\s+/i.test(name)))) {
      const s = name.split(/\s+(?:vs\.?|v\.?|x)\s+/i);
      if (s.length === 2) { home ||= s[0].replace(/^tickets?\s+/i, '').trim(); away ||= s[1].trim(); }
    }
    const currency = (pick(f, CAMPOS.currency) || 'USD').toUpperCase();
    const orig = num(pick(f, CAMPOS.price));
    const price = orig == null ? null : currency === 'EUR' ? orig : currency === 'USD' ? Math.round(orig * usdToEur * 100) / 100 : null;
    const dateRaw = pick(f, CAMPOS.date);
    return {
      id: pick(f, CAMPOS.id), name, home, away,
      category: FUTBOL.test(cat) || (home && away && !cat) ? 'football' : (cat ? norm(cat) : 'sin categoría (no es "Local vs Visitante")'),
      comp: '', date: isoDate(dateRaw), time: isoTime(pick(f, CAMPOS.time) || dateRaw),
      venue: pick(f, CAMPOS.venue), city: pick(f, CAMPOS.city), country: pick(f, CAMPOS.country),
      price, priceOrig: orig, currency, url: pick(f, CAMPOS.url),
    };
  });
}
const norm = s => String(s).toLowerCase().trim();

// El mismo partido puede venir en varios catálogos del grupo (Argentina, Brazil…):
// se queda el más barato y guarda los demás ID en altIds.
export function dedupeById(events) {
  const by = new Map();
  for (const e of events) { const p = by.get(e.id); if (!p || (e.price != null && (p.price == null || e.price < p.price))) by.set(e.id, e); }
  return [...by.values()];
}

// Página del evento en la web de FTA: el destino va dentro del enlace de afiliado (parámetro u).
export function destino(url) {
  try { return new URL(url).searchParams.get('u') || ''; } catch { return ''; }
}
const MESES = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
// Lee la fecha escrita en la página ("Feb 06, 2027"). Devuelve { date, porConfirmar } o null.
export function fechaDeHtml(html) {
  const txt = String(html || '').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  const m = txt.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2}),?\s+(20\d{2})\b/);
  if (!m) return null;
  const date = `${m[3]}-${String(MESES[m[1].toLowerCase()]).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  const cerca = txt.slice(Math.max(0, m.index - 200), m.index + 250);
  return { date, porConfirmar: /to be confirmed|tbc|a confirmar|por confirmar/i.test(cerca) };
}
// Competición (15 dic): la página lista los próximos partidos del equipo con la competición delante,
// p. ej. «Carioca Championship Flamengo vs Boavista From 47 USD». Se busca el enlace de nuestro partido
// y se toma lo que va antes del local. Si no aparece, '' (Miquel la elige en la pestaña Aprobar).
const plano = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// Si el mismo cruce sale varias veces (Carioca en febrero y Brasileirão en septiembre) se elige el de la fecha
// del evento; si no se puede saber, ''. Si no hay lista, se mira la descripción de la página
// («Buy … tickets at La Bombonera, Apertura Argentina 2027.»).
export function competicionDeHtml(html, home, away, date = '') {
  if (!home || !away) return '';
  const h = plano(home), a = plano(away), src = String(html || ''), vistos = [];
  const limpio = s => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&amp;/g, ' ').replace(/\s+/g, ' ').trim();
  let fin = 0;
  for (const m of src.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) {
    const txt = limpio(m[1]), antes = limpio(src.slice(Math.max(fin, m.index - 400), m.index).replace(/^[^<]*>/, ' '));
    fin = m.index + m[0].length;
    const p = plano(txt), i = p.indexOf(`${h} vs ${a}`);
    if (i < 0 || (i > 0 && p[i - 1] !== ' ')) continue;
    const etiqueta = p.slice(0, i).replace(/\b\d{1,2} [a-z]{3}\b|\btbc\b/g, ' ').replace(/\s+/g, ' ').trim();
    if (!etiqueta) continue;
    // con las mayúsculas originales: se quita la fecha de delante y se cogen las primeras palabras
    const n = etiqueta.split(' ').length;
    const nombre = txt.replace(/^\s*\d{1,2}\s*[/ ]\s*[a-z]{3}\w*\s*[-–(]*\s*(TBC|\d{1,2}:\d{2}(\s*hs)?)?\)?\s*/i, '').split(' ').filter(w => plano(w)).slice(0, n).join(' ').trim() || etiqueta;
    const f = [...`${antes} ${txt}`.matchAll(/\b(\d{1,2})\s*[/ ]\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/gi)].pop();
    vistos.push({ nombre, dia: f ? +f[1] + 31 * MESES[f[2].toLowerCase()] : null });
  }
  if (vistos.length) {
    if (new Set(vistos.map(v => plano(v.nombre))).size === 1) return vistos[0].nombre;
    const d = date ? +date.slice(8, 10) + 31 * +date.slice(5, 7) : null;
    const cerca = d == null ? [] : vistos.filter(v => v.dia != null && Math.abs(v.dia - d) <= 3);
    return new Set(cerca.map(v => plano(v.nombre))).size === 1 ? cerca[0].nombre : '';
  }
  const meta = (src.match(/<meta[^>]*(?:og:description|name=["']description)[^>]*>/i) || [''])[0].match(/content=["']([^"]*?)["']\s*\/?>?/i)?.[1] || '';
  const mm = plano(meta).includes(`${h} vs ${a}`) && meta.match(/tickets? at [^,.]+, ([^.,]+?)(?:\s+20\d\d)?\./i);
  return mm ? mm[1].trim() : '';
}
export async function fechaDesdePagina(url, ev = {}) {
  const u = destino(url);
  if (!u) return { error: 'el enlace no lleva la dirección del evento' };
  try {
    const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; InfoticketsSync/1.0)', 'Accept-Language': 'en' } });
    if (!r.ok) return { error: `la página del evento da HTTP ${r.status}` };
    const html = await r.text();
    const f = fechaDeHtml(html), competicion = competicionDeHtml(html, ev.home, ev.away, f?.date);
    return { ...(f || { error: 'no se encuentra la fecha en la página del evento' }), competicion };
  } catch (e) { return { error: 'no se pudo abrir la página del evento' }; }
}

export function mergeDuplicates(events) {
  const by = new Map(), out = [];
  for (const e of events) {
    const key = e.category === 'football' && e.home && e.away && e.date ? `${norm(e.home)}|${norm(e.away)}|${e.date}` : null;
    if (!key) { out.push(e); continue; }
    const prev = by.get(key);
    if (!prev) { e.altIds = []; by.set(key, e); out.push(e); continue; }
    const cheaper = e.price != null && (prev.price == null || e.price < prev.price);
    if (cheaper) {
      const ids = [prev.id, ...prev.altIds];
      Object.assign(prev, { ...e, altIds: ids.filter(x => x !== e.id) });
    } else if (e.id !== prev.id && !prev.altIds.includes(e.id)) prev.altIds.push(e.id);
  }
  return out;
}

export function diagnostico(items, events) {
  const keys = new Map();
  items.forEach(f => Object.keys(f).forEach(x => keys.set(x, (keys.get(x) || 0) + 1)));
  const usados = Object.fromEntries(Object.entries(CAMPOS).map(([c, ns]) => [c, ns.find(n => items.some(f => f[n])) || '— (no encontrado)']));
  const futbol = events.filter(e => e.category === 'football');
  const partidos = futbol.map(e => `${e.date || '¿?'}${e.porConfirmar ? ' (por confirmar)' : ''} · ${e.home} vs ${e.away} · ${e.price ?? '—'} EUR · ID ${e.id}${e.fechaError ? ' · ' + e.fechaError : ''}`).sort();
  const otros = events.filter(e => e.category !== 'football').map(e => e.name);
  return { elementos: items.length, eventos_tras_quitar_repetidos: events.length, de_futbol: futbol.length, partidos, no_futbol: { total: otros.length, ejemplos: otros.slice(0, 15) }, campo_usado_para: usados, campos_del_xml: Object.fromEntries(keys) };
}
