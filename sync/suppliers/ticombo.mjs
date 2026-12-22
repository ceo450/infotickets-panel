// Lector del catálogo de Ticombo (Bloque 5, 21 dic). Sin precio: la API no lo da (decidido 11 dic).
// Lee por páginas /events?subcategory=football (unos 10.400 partidos, ~105 peticiones de 100) a través
// del mismo proxy que usa el panel, y convierte cada evento al formato común de lib/match.mjs.
// Secreto: TICOMBO_API_KEY. Variable opcional: TICOMBO_CAMREF (por defecto, el de los enlaces actuales).
//
// Lo que sabemos de la API (sondeo del 11 dic y panel): eventId, name, category ("sports"),
// subcategory ("football"), safeUrlName, date.localStart, venue.name, venue.location.city/country,
// performers (el local primero), competición y marcas tbdDate / tbdTime. Como no tenemos una
// respuesta real guardada, cada dato se busca entre varios nombres posibles y la primera prueba
// deja una muestra en el informe para confirmar los nombres.

import { mergeDuplicates } from './fta.mjs';

const PROXY = 'https://ticombo-proxy.ceo-aed.workers.dev';
const API = 'https://api.ticombo.com/v1';
const CAMREF = () => (process.env.TICOMBO_CAMREF || '1011l4ZQWz').trim();
const sleep = ms => new Promise(r => setTimeout(r, ms));

export const hasCredentials = () => !!(process.env.TICOMBO_API_KEY || '').trim();

async function get(ep) {
  const key = (process.env.TICOMBO_API_KEY || '').trim();
  const url = `${PROXY}/?url=${encodeURIComponent(API + ep)}&apikey=${encodeURIComponent(key)}`;
  for (let t = 1; ; t++) {
    const r = await fetch(url);
    if ((r.status === 429 || r.status >= 500) && t <= 5) { await sleep(2000 * t); continue; }
    const txt = await r.text();
    if (!r.ok) throw new Error(`Ticombo HTTP ${r.status} en ${ep}: ${txt.slice(0, 200)}`);
    return JSON.parse(txt);
  }
}

// Una pasada por todas las páginas.
async function pasada(limite, log) {
  const items = [];
  let total = null, page = 1;
  while (true) {
    const d = await get(`/events?subcategory=football&limit=${limite}&page=${page}`);
    const batch = Array.isArray(d?.data) ? d.data : Array.isArray(d) ? d : [];
    total ??= d?.meta?.total ?? d?.pagination?.total ?? null;
    items.push(...batch);
    log(items.length, total);
    if (!batch.length || batch.length < limite || (total != null && items.length >= total)) break;
    if (++page > 400) throw new Error('Más de 400 páginas: algo raro en la paginación de Ticombo');
    await sleep(150);
  }
  return { items, total, paginas: page };
}

// Descarga el catálogo completo de fútbol. El listado por páginas se descoloca mientras se lee
// (21 dic: 51 repetidos en 9.982, y partidos a la venta que no salían, como Milan vs Torino), así que
// si en la primera pasada hay repetidos se hace una segunda y se juntan las dos.
export async function leerCatalogo({ limite = 100, log = () => {} } = {}) {
  const a = await pasada(limite, log);
  const by = new Map(a.items.map(it => [s(it.eventId ?? it.id), it]));
  const repetidos = a.items.length - by.size;
  let nuevosSegunda = 0, paginas = a.paginas;
  if (repetidos > 0) {
    const b = await pasada(limite, log);
    paginas += b.paginas;
    for (const it of b.items) { const k = s(it.eventId ?? it.id); if (!by.has(k)) { by.set(k, it); nuevosSegunda++; } }
  }
  return { items: [...by.values()], total: a.total, paginas, repetidos, nuevosSegunda, pasadas: repetidos > 0 ? 2 : 1 };
}

// Comprueba uno a uno eventos que no han salido en el listado (posibles bajas).
// Devuelve { vivos: [eventos de la API], muertos: [ids], dudosos: [ids] }.
export async function comprobarIds(ids, hoy) {
  const vivos = [], muertos = [], dudosos = [];
  for (const id of ids) {
    try {
      const d = await get(`/events/${encodeURIComponent(id)}`);
      const ev = d?.data && !Array.isArray(d.data) ? d.data : d;
      const fecha = s(ev?.date?.localStart).slice(0, 10);
      const activo = !ev?.status || /active|on ?sale|published/i.test(s(ev.status));
      if (ev?.eventId || ev?.id) { if (activo && (!fecha || fecha >= hoy)) vivos.push(ev); else muertos.push(id); }
      else dudosos.push(id);
    } catch (e) {
      (/HTTP (404|410)/.test(e.message) ? muertos : dudosos).push(id);
    }
    await sleep(150);
  }
  return { vivos, muertos, dudosos };
}

// ── Lectura de cada campo ─────────────────────────────────────────────────────
const s = v => (v == null ? '' : String(v)).trim();
const nombre = v => (v && typeof v === 'object' ? s(v.name ?? v.title ?? v.displayName) : s(v));
const primero = (...vs) => vs.map(nombre).find(Boolean) || '';
const verdad = v => v === true || v === 'true' || v === 1;

function equipos(ev) {
  const lista = ev.performers || ev.performer || ev.teams || ev.participants || ev.entities || [];
  const arr = (Array.isArray(lista) ? lista : [lista]).filter(Boolean);
  // Si traen marca de local/visitante se usa; si no, el orden (el local primero).
  const rol = p => s(p?.role ?? p?.type ?? p?.side ?? (p?.isHome === true ? 'home' : p?.isHome === false ? 'away' : '')).toLowerCase();
  let home = arr.find(p => /home|local/.test(rol(p))), away = arr.find(p => /away|visit|guest/.test(rol(p)));
  const sinCompeticion = arr.filter(p => !/competition|tournament|league/.test(rol(p)));
  home ||= sinCompeticion[0]; away ||= sinCompeticion.find(p => p !== home);
  let h = nombre(home), a = nombre(away);
  if (!h || !a) {
    const p = s(ev.name).split(/\s+(?:vs\.?|v\.?)\s+/i);
    if (p.length === 2) { h ||= p[0].trim(); a ||= p[1].replace(/\s+[-–|·]\s+.*$/, '').trim(); }
  }
  return { home: h, away: a, nPerformers: arr.length };
}

function fechaHora(ev) {
  const d = ev.date && typeof ev.date === 'object' ? ev.date : {};
  const raw = s(d.localStart ?? d.local ?? d.start ?? ev.localStart ?? ev.startDate ?? (typeof ev.date === 'string' ? ev.date : ''));
  const m = raw.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2}))?/);
  const tbdDate = verdad(ev.tbdDate ?? d.tbdDate ?? d.tbd ?? ev.dateTbd);
  const tbdTime = verdad(ev.tbdTime ?? d.tbdTime ?? ev.timeTbd);
  return { date: m ? m[1] : '', time: m && m[2] && !tbdTime ? `${m[2]}:${m[3]}` : null, tbdDate, tbdTime, zona: s(d.timezone ?? d.timeZone ?? ev.timezone) };
}

function competicion(ev) {
  return primero(ev.competition, ev.tournament, ev.league, ev.competitionName,
    (Array.isArray(ev.performers) ? ev.performers : []).find(p => /competition|tournament|league/i.test(s(p?.role ?? p?.type))));
}

const AFL = /\bafl\b|australian football|aussie rules/i;
const NO_PARTIDO = /additional payment|payment for order|gift ?card|voucher/i;
// Ticombo pone el 1 ene 2030 (a veces sin la marca tbdDate) cuando aún no hay fecha: es fecha por confirmar.
export const FECHA_RELLENO = d => !!d && d >= '2029-12-31';

// Enlace de afiliado igual que los de las fichas migradas; trackUrl (lib/match.mjs) añade /ar:SKU.
export function enlace(ev) {
  const id = s(ev.eventId ?? ev.id);
  const cat = (s(ev.category) || 'sports').toLowerCase(), sub = (s(ev.subcategory) || 'football').toLowerCase();
  const dest = `https://www.ticombo.com/en/${cat}-tickets/${sub}-tickets/${s(ev.safeUrlName)}/${id}`;
  return `https://ticombo.prf.hn/click/camref:${CAMREF()}/pubref:Web/[p_id:${id}]/destination:${encodeURIComponent(dest)}`;
}

export function toEvents(items) {
  return items.map(ev => {
    const { home, away } = equipos(ev);
    const f = fechaHora(ev);
    const comp = competicion(ev);
    const loc = ev.venue?.location || {};
    const sub = s(ev.subcategory).toLowerCase();
    const esAfl = AFL.test(`${comp} ${ev.name}`);
    return {
      id: s(ev.eventId ?? ev.id), name: s(ev.name), home, away,
      category: NO_PARTIDO.test(ev.name) ? 'no es un partido' : esAfl ? 'fútbol australiano (AFL)' : (sub === 'football' || sub === 'soccer' || !sub) ? 'football' : sub,
      comp, competicion: comp,
      date: f.date, time: f.time, porConfirmar: f.tbdDate || FECHA_RELLENO(f.date), horaPorConfirmar: f.tbdTime,
      venue: nombre(ev.venue), city: primero(loc.city, ev.venue?.city, ev.city), country: primero(loc.country, loc.countryCode, ev.venue?.country, ev.country),
      price: null, priceOrig: null, currency: 'EUR', url: ev.safeUrlName ? enlace(ev) : '',
      sinSlug: !ev.safeUrlName,
    };
  });
}

export const dedupeById = events => { const by = new Map(); events.forEach(e => { if (!by.has(e.id)) by.set(e.id, e); }); return [...by.values()]; };
export { mergeDuplicates };

// Muestra para el informe: los nombres de campo que trae la API y un evento recortado.
export function muestra(items) {
  const keys = new Map();
  items.forEach(it => Object.keys(it || {}).forEach(k => keys.set(k, (keys.get(k) || 0) + 1)));
  const recorta = (o, n = 0) => {
    if (Array.isArray(o)) return o.slice(0, 3).map(x => recorta(x, n + 1));
    if (o && typeof o === 'object') return n > 3 ? '{…}' : Object.fromEntries(Object.entries(o).filter(([k]) => !/ticketCategories|ticketSections|ticketTypes|restrictions|description|images?/i.test(k)).slice(0, 30).map(([k, v]) => [k, recorta(v, n + 1)]));
    return typeof o === 'string' && o.length > 120 ? o.slice(0, 120) + '…' : o;
  };
  const conDos = items.find(it => Array.isArray(it?.performers) && it.performers.length >= 2) || items[0];
  return { campos: Object.fromEntries([...keys].sort((a, b) => b[1] - a[1])), ejemplo: recorta(conDos) };
}

export function diagnostico(items, events) {
  const futbol = events.filter(e => e.category === 'football');
  const porCat = {}; events.forEach(e => { porCat[e.category] = (porCat[e.category] || 0) + 1; });
  return {
    elementos: items.length, eventos: events.length, por_categoria: porCat,
    sin_local_o_visitante: futbol.filter(e => !e.home || !e.away).length,
    sin_fecha: futbol.filter(e => !e.date).length, fecha_por_confirmar: futbol.filter(e => e.porConfirmar).length,
    hora_por_confirmar: futbol.filter(e => e.horaPorConfirmar).length, sin_enlace: futbol.filter(e => e.sinSlug).length,
    con_competicion: futbol.filter(e => e.comp).length,
    ejemplos: futbol.slice(0, 15).map(e => `${e.date} ${e.time || 'TBA'} · ${e.home} vs ${e.away} · ${e.comp || 'sin competición'} · ${e.venue}, ${e.city} (${e.country})`),
    ...muestra(items),
    // 22 dic: ¿trae la API si hay entradas a la venta? Muestra de los campos de entradas.
    crudo: items.filter(it => Array.isArray(it?.performers) && it.performers.length >= 2).slice(0, 2).map(it => ({
      name: it.name, status: it.status, config: it.config, groups: it.groups,
      ticketTypes: JSON.stringify(it.ticketTypes)?.slice(0, 600),
      ticketCategories: JSON.stringify(it.ticketCategories)?.slice(0, 800),
      ticketSections: JSON.stringify(it.ticketSections)?.slice(0, 800),
    })),
  };
}
