// Núcleo de la sincronización: casa los eventos de un proveedor con las fichas de
// Shopify y decide qué hacer con cada uno. No escribe nada: devuelve el plan.
//
// Evento en formato común (lo devuelve cada lector de proveedor):
//   { id, name, category: 'football'|'concert'|…, home, away, date: 'AAAA-MM-DD' (fecha local),
//     time: 'HH:MM'|null, venue, city, country, price (EUR), priceOrig, currency, url }
//
// Acciones posibles:
//   actualizar  la ficha ya tiene este evento del proveedor (por su ID): precio, enlace, fecha u hora
//   sin cambios la ficha ya tiene este evento y no cambia nada
//   enriquecer  hay ficha del partido pero sin este proveedor: se añade
//   crear       no hay ficha y cumple la regla (dos equipos en la lista y al menos uno con colección)
//   candidato   no hay ficha y no cumple la regla
//   revisar     falta un equipo, hay dudas o algo raro: lo mira Miquel
//   quitar      la ficha tiene el proveedor activo pero el evento ya no está en su catálogo
//   fuera       no se trabaja (no es fútbol, ya jugado…)

import { buildIndex, findParticipant, norm, WOMEN, isFinalOrTbd, esMundialFemenino } from './participants.mjs';
import { horaFiable, objetivo } from './fechas.mjs';

export const VENTANA_DIAS = 7; // margen para detectar un cambio de fecha

const dayDiff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
// Fecha de relleno (Ticombo pone el 1 ene 2030 cuando aún no hay fecha): no es la fecha del calendario
const deRelleno = d => /^(2029|20[3-9]\d)-(01-01|12-31)$/.test(d || '');
const keyDate = k => String(k || '').split('|')[0];

// Título antiguo → [local, visitante] (para fichas aún sin migrar)
const ROUND = /\s+(semi[- ]?finals?( \d)?|quarter[- ]?finals?( \d)?|round of \d+|final|3rd place match)$/i;
export function splitTitle(title, comp) {
  let t = String(title || '').replace(/[\u{1F1E6}-\u{1F1FF}]/gu, '').replace(/\s+/g, ' ').trim();
  t = t.replace(/\s+(tickets?|entradas)$/i, '').trim();
  const c = norm(comp);
  if (c) {
    const w = t.split(' '), k = String(comp).trim().split(/\s+/).length;
    if (w.length > k && norm(w.slice(-k).join(' ')) === c) t = w.slice(0, -k).join(' ');
  }
  const parts = t.replace(ROUND, '').trim().split(/\s+vs\.?\s+/i);
  return parts.length === 2 && parts[0].trim() && parts[1].trim() ? [parts[0].trim(), parts[1].trim()] : null;
}

// Añade a un enlace de afiliado nuestro canal y SKU con los parámetros del Supplier.
export function trackUrl(url, supplier, sku) {
  if (!url) return '';
  if (/partnerize/i.test(supplier.red) || /\/pubref:/.test(url)) {
    let u = url;
    u = /\/ar:[^/]*/.test(u) ? u.replace(/\/ar:[^/]*/, `/ar:${sku}`) : u.replace(/\/pubref:([^/]*)/, `/pubref:$1/ar:${sku}`);
    return u;
  }
  try {
    const u = new URL(url);
    if (supplier.paramCanal) u.searchParams.set(supplier.paramCanal, 'Web');
    if (supplier.paramSku) u.searchParams.set(supplier.paramSku, sku);
    return u.toString();
  } catch { return url; }
}

const moneyAmount = v => { try { return v ? Number(JSON.parse(v).amount) : null; } catch { return null; } };
const fmt = n => (n == null || Number.isNaN(n) ? '—' : Number(n).toFixed(2));

export function prepareProducts(products, participants) {
  const idx = buildIndex(participants);
  const byGid = new Map(participants.map(p => [p.id, p]));
  for (const pr of products) {
    const [l, v] = pr.participants.map(g => byGid.get(g));
    if (l && v) { pr.local = l; pr.visit = v; pr.legacy = false; }
    else {
      pr.legacy = true;
      const s = splitTitle(pr.title, pr.comp);
      if (s) {
        const ctx = `${pr.title} ${pr.comp}`;
        const L = findParticipant(idx, s[0], ctx), V = findParticipant(idx, s[1], ctx);
        if (L.p && V.p) { pr.local = L.p; pr.visit = V.p; }
      }
      const m = String(pr.sku).match(/^(\d{4})(\d{2})(\d{2})/);
      pr.legacyDate = m ? `${m[1]}-${m[2]}-${m[3]}` : (pr.date || '').slice(0, 10);
    }
  }
  return { idx, byGid };
}

// Competición del evento en la lista de Shopify (por nombre o alias). null si no está.
export function buscarCompeticion(competiciones, nombre) {
  const n = norm(nombre);
  if (!n || !competiciones) return null;
  return competiciones.find(c => [c.name, ...(c.alias || [])].some(x => norm(x) === n)) || null;
}

// competiciones (opcional, 21 dic, regla del 11 dic para catálogos grandes como Ticombo): si NO falta
// ningún equipo no cambia nada; si faltan LOS DOS y la competición no está en la lista o no está activa,
// el partido va a «fuera» (competición que no trabajas) en vez de a revisar.
export function plan(events, { supplier, products, participants, today, ventana = VENTANA_DIAS, catalogoCompleto = true, rechazadas = new Set(), competiciones = null, noQuitar = new Set() }) {
  const P = supplier.prefijo;
  const kId = `${P}_event_id`, kUrl = `${P}_url`, kPrice = `${P}_price_from`;
  const { idx } = prepareProducts(products, participants);
  const live = products.filter(p => p.status === 'ACTIVE' || p.status === 'DRAFT');

  const fiable = horaFiable(events, today);
  const byEventId = new Map(), byKey = new Map(), byPair = new Map();
  const push = (m, k, v) => { if (!k) return; if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
  for (const pr of live) {
    push(byEventId, pr.suppliers[kId], pr);
    if (!pr.legacy) push(byKey, pr.matchKey, pr);
    if (pr.local && pr.visit) push(byPair, `${pr.local.codigo}|${pr.visit.codigo}`, pr);
  }
  const isActive = pr => String(pr.suppliers.active || '').includes(supplier.id);
  const ficha = pr => pr && ({ id: pr.id, title: pr.title, handle: pr.handle, status: pr.status, sku: pr.sku });

  // Cambios en una ficha que ya existe (migrada) para dejarla con este evento.
  function cambios(pr, ev) {
    const c = [];
    const url = trackUrl(ev.url, supplier, pr.sku);
    if (pr.suppliers[kId] !== String(ev.id)) c.push({ campo: kId, antes: pr.suppliers[kId] || '', despues: String(ev.id) });
    if ((pr.suppliers[kUrl] || '') !== url) c.push({ campo: kUrl, antes: pr.suppliers[kUrl] || '', despues: url });
    const before = moneyAmount(pr.suppliers[kPrice]);
    if (ev.price != null && (before == null || Math.abs(before - ev.price) > 0.005))
      c.push({ campo: kPrice, antes: fmt(before), despues: fmt(ev.price) });
    if (!isActive(pr)) c.push({ campo: 'active', antes: 'sin ' + supplier.name, despues: '+ ' + supplier.name });
    const fd = keyDate(pr.matchKey);
    // Fecha orientativa (por confirmar): no pisa la de una ficha que también lleva otro proveedor, para que
    // no vaya y venga cada noche. Si este proveedor es el único, sí se sigue.
    const otros = (String(pr.suppliers.active || '').match(/gid:\/\/[^"\]]+/g) || []).some(g => g !== supplier.id);
    if (fd && ev.date && fd !== ev.date && !deRelleno(ev.date) && !(ev.porConfirmar && otros)) c.push({ campo: 'fecha', antes: fd, despues: ev.date });
    // Hora (24 dic, decisión de Miquel: cada noche se corrige también lo que se ve en la web). Solo si el proveedor da horas.
    else if (pr.date && fd && fd === ev.date && (ev.time || ev.horaPorConfirmar)) {
      const o = objetivo(pr.dateReal || pr.date, fd, ev, fiable(ev));
      if (o !== pr.date) c.push({ campo: 'hora', antes: pr.date, despues: o });
    }
    return c;
  }

  const rows = [];
  const add = (accion, ev, extra = {}) => rows.push({
    accion, motivo: '',
    ...(ev?.porConfirmar ? { fechaPorConfirmar: true } : {}), evento: ev && { id: String(ev.id), name: ev.name, date: ev.date, time: ev.time || '', home: ev.home, away: ev.away, price: ev.price, venue: ev.venue || '', city: ev.city || '', country: ev.country || '', competicion: ev.competicion || '' },
    ...extra,
  });

  for (const ev of events) {
    if (ev.category !== 'football') { add('fuera', ev, { motivo: `no es fútbol (${ev.category || 'sin categoría'}); de momento solo fútbol` }); continue; }
    if (ev.date && ev.date < today) { add('fuera', ev, { motivo: 'partido ya jugado' }); continue; }

    // 1) El ID del evento ya está guardado en una ficha
    const hit = [...new Set([ev.id, ...(ev.altIds || [])].flatMap(id => byEventId.get(String(id)) || []))];
    if (hit.length > 1) { add('revisar', ev, { motivo: `el mismo evento está en ${hit.length} fichas`, fichas: hit.map(ficha) }); continue; }
    if (hit.length === 1) {
      const pr = hit[0];
      if (pr.legacy) { add('revisar', ev, { motivo: 'la ficha con este evento no está migrada', ficha: ficha(pr) }); continue; }
      const c = cambios(pr, ev);
      const fecha = c.find(x => x.campo === 'fecha');
      add(c.length ? 'actualizar' : 'sin cambios', ev, { ficha: ficha(pr), cambios: c, motivo: fecha ? `cambio de fecha ${fecha.antes} → ${fecha.despues} (mismo ID del proveedor)` : '' });
      continue;
    }

    if (!ev.date) { add('revisar', ev, { motivo: `sin fecha${ev.fechaError ? ': ' + ev.fechaError : ''}` }); continue; }

    // 2) Equipos
    if (!ev.home || !ev.away) { add('revisar', ev, { motivo: 'el proveedor no da local y visitante' }); continue; }
    const ctx = `${ev.name} ${ev.comp || ''}`;
    const ctxW = esMundialFemenino(ev) ? ctx + ' women' : ctx;
    const L = findParticipant(idx, ev.home, ctxW), V = findParticipant(idx, ev.away, ctxW);
    if (L.err && V.err && competiciones) {
      const c = buscarCompeticion(competiciones, ev.comp);
      if (!c) { add('fuera', ev, { motivo: `competición que no trabajas: ${ev.comp || 'sin competición'}`, competicionFuera: ev.comp || 'sin competición' }); continue; }
      if (!c.activa) { add('fuera', ev, { motivo: `competición desactivada en la lista: ${c.name}` }); continue; }
      add('revisar', ev, { motivo: `faltan los dos equipos en una competición activa (${c.name}): "${ev.home}" y "${ev.away}"`, faltan: [ev.home, ev.away] });
      continue;
    }
    if (L.err || V.err) {
      add('revisar', ev, { motivo: [L.err && 'local: ' + L.err, V.err && 'visitante: ' + V.err].filter(Boolean).join(' · ') + ' (asignar a un equipo existente como alias, o crearlo)', faltan: [L.err && ev.home, V.err && ev.away].filter(Boolean) });
      continue;
    }
    if (L.p.id === V.p.id) { add('revisar', ev, { motivo: 'local y visitante son el mismo participante' }); continue; }
    const women = esMundialFemenino(ev) || WOMEN.test(norm(`${ev.name} ${ev.home} ${ev.away}`));
    const wrong = [L.p, V.p].filter(p => !isFinalOrTbd(p) && (p.codigo || '')[3] !== (women ? 'F' : 'M'));
    if (wrong.length) { add('revisar', ev, { motivo: `partido ${women ? 'femenino' : 'masculino'}, pero ${wrong.map(p => `${p.name} (${p.codigo})`).join(' y ')} es del otro` }); continue; }
    const equipos = { local: `${L.p.name} (${L.p.codigo})`, visitante: `${V.p.name} (${V.p.codigo})` };

    // 3) Misma clave (mismo día, mismo local y visitante)
    const key = `${ev.date}|${L.p.codigo}|${V.p.codigo}`;
    const same = byKey.get(key) || [];
    if (same.length > 1) { add('revisar', ev, { ...equipos, motivo: `hay ${same.length} fichas con la clave ${key}`, fichas: same.map(ficha) }); continue; }
    if (same.length === 1) {
      const pr = same[0];
      if (pr.suppliers[kId] && ![ev.id, ...(ev.altIds || [])].map(String).includes(pr.suppliers[kId])) {
        add('revisar', ev, { ...equipos, ficha: ficha(pr), motivo: `la ficha ya tiene otro evento de ${supplier.name} (ID ${pr.suppliers[kId]}): ¿evento repetido en el proveedor?` });
        continue;
      }
      add('enriquecer', ev, { ...equipos, ficha: ficha(pr), cambios: cambios(pr, ev) });
      continue;
    }

    // 4) Mismo partido en fechas cercanas: cambio de fecha o ficha antigua
    const near = (byPair.get(`${L.p.codigo}|${V.p.codigo}`) || [])
      .filter(pr => {
        const d = pr.legacy ? pr.legacyDate : keyDate(pr.matchKey);
        if (pr.legacy && d >= '2029') return true; // fecha provisional 2029/2030: es el mismo partido aunque la fecha no case
        return d && Math.abs(dayDiff(d, ev.date)) <= ventana;
      });
    const nearLegacy = near.filter(p => p.legacy), nearNew = near.filter(p => !p.legacy);
    if (nearLegacy.length) { add('revisar', ev, { ...equipos, motivo: 'hay una ficha antigua (sin migrar) de este partido en fechas cercanas o con fecha provisional 2029/2030', fichas: nearLegacy.map(ficha) }); continue; }
    if (nearNew.length > 1) { add('revisar', ev, { ...equipos, motivo: `${nearNew.length} fichas del mismo partido en fechas cercanas`, fichas: nearNew.map(ficha) }); continue; }
    if (nearNew.length === 1) {
      const pr = nearNew[0];
      if (pr.suppliers[kId] && pr.suppliers[kId] !== String(ev.id)) {
        add('revisar', ev, { ...equipos, ficha: ficha(pr), motivo: `posible cambio de fecha, pero la ficha ya tiene otro evento de ${supplier.name}` });
        continue;
      }
      add('enriquecer', ev, { ...equipos, ficha: ficha(pr), cambios: cambios(pr, ev), motivo: `cambio de fecha ${keyDate(pr.matchKey)} → ${ev.date} (única ficha del partido en ±${ventana} días)` });
      continue;
    }

    // 5) No hay ficha: ¿se crea?
    if (rechazadas.has(key)) { add('fuera', ev, { ...equipos, motivo: 'ficha rechazada por Miquel en el panel (archivada con la etiqueta "rechazada")' }); continue; }
    const sku = ev.date.replace(/-/g, '') + L.p.codigo + V.p.codigo;
    const propuesta = { sku, matchKey: key, title: V.p.codigo === 'TBDMAXX1' ? L.p.name : `${L.p.name} vs ${V.p.name}`, url: trackUrl(ev.url, supplier, sku), colecciones: [L.p.coleccion, V.p.coleccion].filter(Boolean) };
    // Regla (11 dic): al menos un equipo con colección, o un evento (tipo Final / Evento, p. ej. una despedida);
    // Si no, candidato. Regla de Miquel (23 dic): los calendarios salen con una fecha por defecto (p. ej. domingo)
    // y semanas antes la jornada se reparte de viernes a lunes por la televisión. El partido se crea ya con la
    // fecha inicial, que queda en el SKU para siempre; después solo se vigila y se actualiza la fecha.
    const evento = isFinalOrTbd(L.p) && L.p.codigo !== 'TBDMAXX1';
    if (!(L.p.coleccion || V.p.coleccion || evento)) add('candidato', ev, { ...equipos, propuesta, motivo: 'ninguno de los dos equipos tiene colección' });
    else if (deRelleno(ev.date)) add('candidato', ev, { ...equipos, propuesta, motivo: `${supplier.name} aún no da fecha: se creará cuando la ponga` });
    else add('crear', ev, { ...equipos, propuesta, motivo: ev.porConfirmar ? 'fecha inicial del calendario: puede moverse unos días' : '' });
  }

  // 6) Fichas con el proveedor activo cuyo evento ya no está en el catálogo
  if (catalogoCompleto) {
    const ids = new Set(events.flatMap(e => [e.id, ...(e.altIds || [])].map(String)));
    for (const pr of live) {
      const id = pr.suppliers[kId];
      if (!id || ids.has(id) || noQuitar.has(id) || !isActive(pr)) continue;
      const d = keyDate(pr.matchKey) || pr.legacyDate || '';
      if (d && d < today) continue; // ya jugado: se archiva aparte
      add('quitar', null, { ficha: ficha(pr), motivo: `el evento ${id} ya no está en el catálogo de ${supplier.name}`, cambios: [{ campo: 'active', antes: '+ ' + supplier.name, despues: 'sin ' + supplier.name }] });
    }
  }
  return rows;
}

export const ORDEN = ['crear', 'enriquecer', 'actualizar', 'quitar', 'revisar', 'candidato', 'sin cambios', 'fuera'];
export function resumen(rows) {
  const c = Object.fromEntries(ORDEN.map(a => [a, 0]));
  rows.forEach(r => { c[r.accion] = (c[r.accion] || 0) + 1; });
  return c;
}
