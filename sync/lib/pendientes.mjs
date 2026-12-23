// Pendientes para la pestaña 🧩 Pendientes del panel (21 dic): lo que la sincronización deja fuera
// por competición y los equipos que faltan en la lista, para que Miquel decida sí o no.
// Se guarda en un campo de la tienda: shop.metafield sync.pendientes_<proveedor> (JSON).
import { WOMEN, norm, esRelleno, esMundialFemenino } from './participants.mjs';
import { buscarCompeticion } from './match.mjs';

const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(x => x[0]);
const inc = (m, k) => k && m.set(k, (m.get(k) || 0) + 1);
const ejemplo = e => `${e.date || ''} · ${e.home} vs ${e.away}`;

export function tipoCompeticion(nombre) {
  const n = String(nombre || '').toLowerCase();
  if (/qualif|nations league|world cup|euro\b|euro \d|champions league|europa league|conference|libertadores|sudamericana|concacaf|afc |caf |international|friendl|olympic/.test(n)) return 'Internacional';
  if (/\bcup\b|copa|coupe|pokal|coppa|trophy|shield|taça|beker|super ?cup/.test(n)) return 'Copa';
  return 'Liga';
}

// lista (23 dic): lista de competiciones. Las que no están y tienen partidos con tus equipos salen también
// (conEquipos): sus eventos se crean pero se quedan sin competición, y sin ella no se pueden aprobar.
export function pendientes(rows, { proveedor, ejecucion, fecha, lista = null }) {
  const comps = new Map(), equipos = new Map();
  for (const r of rows) {
    const e = r.evento || {};
    if (r.competicionFuera) {
      const c = comps.get(r.competicionFuera) || { nombre: r.competicionFuera, partidos: 0, paises: new Map(), ejemplos: [] };
      c.partidos++; inc(c.paises, e.country);
      if (c.ejemplos.length < 4) c.ejemplos.push(ejemplo(e));
      comps.set(r.competicionFuera, c);
    }
    if (lista && e.competicion && (r.ficha || r.propuesta) && ['crear', 'enriquecer', 'actualizar', 'sin cambios'].includes(r.accion) && !buscarCompeticion(lista, e.competicion)) {
      const k = 'eq|' + e.competicion;
      const c = comps.get(k) || { nombre: e.competicion, partidos: 0, paises: new Map(), ejemplos: [], conEquipos: true, fichas: [] };
      if (r.ficha?.status === 'DRAFT') c.fichas.push(+String(r.ficha.id).split('/').pop()); // borradores que ya están en Aprobar: el panel les pone la competición al momento
      c.partidos++; inc(c.paises, e.country || (String(r.local || '').match(/\([A-Z]{3}[MF][ABC]([A-Z]{2})\d\)$/) || [])[1]);
      if (c.ejemplos.length < 4) c.ejemplos.push(ejemplo(e));
      comps.set(k, c);
    }
    if (r.accion === 'revisar') for (const nombre of r.faltan || []) {
      const mundial = esMundialFemenino(e), comp = e.competicion || (mundial ? 'Mundial femenino 2027' : '');
      const k = norm(nombre) + (mundial ? '|F' : '');
      if (!norm(nombre) || esRelleno(nombre)) continue;
      const q = equipos.get(k) || { nombre, partidos: 0, paises: new Map(), otros: new Map(), ciudades: new Map(), comps: new Map(), ejemplos: [], femenino: mundial || WOMEN.test(norm(`${nombre} ${e.competicion || ''}`)) };
      q.partidos++; inc(q.comps, comp);
      if (nombre === e.home) { inc(q.paises, e.country); inc(q.ciudades, e.city); } else inc(q.otros, e.country); // país: donde juega en casa (si no, donde juega)
      if (q.ejemplos.length < 3) q.ejemplos.push(ejemplo(e));
      equipos.set(k, q);
    }
  }
  return {
    proveedor, ejecucion, fecha,
    competiciones: [...comps.values()].sort((a, b) => !!b.conEquipos - !!a.conEquipos || b.partidos - a.partidos).map(c => ({ ...(c.conEquipos ? { conEquipos: true, ...(c.fichas.length ? { fichas: c.fichas } : {}) } : {}), nombre: c.nombre, partidos: c.partidos, pais: top(c.paises, 1)[0] || '', tipo: tipoCompeticion(c.nombre), ejemplos: c.ejemplos })),
    equipos: [...equipos.values()].sort((a, b) => b.partidos - a.partidos).slice(0, 600).map(q => ({ nombre: q.nombre, partidos: q.partidos, pais: top(q.paises, 1)[0] || top(q.otros, 1)[0] || '', sexo: q.femenino ? 'F' : 'M', competiciones: top(q.comps, 3), ejemplos: q.ejemplos, ...(q.ciudades.size ? { ciudad: top(q.ciudades, 1)[0] } : {}) })),
  };
}

// Guarda el JSON en el campo de la tienda. Devuelve los bytes guardados.
export async function guardarPendientes(gql, handle, pend) {
  let p = { ...pend }, txt = JSON.stringify(p);
  while (txt.length > 120000 && p.equipos.length > 50) { p = { ...p, equipos: p.equipos.slice(0, Math.floor(p.equipos.length * 0.8)) }; txt = JSON.stringify(p); }
  const shop = await gql(`{ shop { id } }`);
  const key = 'pendientes_' + String(handle).replace(/[^a-z0-9]+/gi, '_');
  const d = await gql(`mutation($m:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$m){ userErrors{ field message } } }`,
    { m: [{ ownerId: shop.shop.id, namespace: 'sync', key, type: 'json', value: txt }] });
  const err = d.metafieldsSet?.userErrors || [];
  if (err.length) throw new Error(err.map(e => e.message).join('; '));
  return txt.length;
}
