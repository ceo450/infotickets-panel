// Bloque 6 (lanzamiento): dos cambios de datos que se planifican aquí (sin tocar Shopify) y se aplican en normalizar.mjs.
//
// 1) Países: custom.country pasa de nombre en inglés ("Spain", "United Kingdom", "UK"…) a código ISO ("ES", "GB").
// 2) Colecciones de equipo: además de su regla por título, cada colección enlazada desde un equipo (campo
//    "Colección" de Participant) incluye las fichas cuyo event.participants contiene ese equipo. Las condiciones
//    se unen con "cualquiera" (OR), así entran también los partidos fuera de casa y la colección deja de
//    depender del título. Probado a mano el 14 dic con Celta Tickets (14 → 24 fichas). Las colecciones manuales
//    (fichas elegidas a mano) también reciben la regla y conservan sus fichas; las vacías reciben una fuente nueva.

import { aISO, PERMITIDOS } from './paises.mjs';

// ---------- Países ----------
// products: [{ id, title, status, country }]
export function planPaises(products) {
  const filas = products.map(p => {
    const antes = String(p.country ?? '').trim();
    if (!antes) return { ...p, antes, despues: '', accion: 'sin país' };
    const iso = aISO(antes);
    if (!iso || iso === 'XX') return { ...p, antes, despues: '', accion: 'desconocido' };
    if (!PERMITIDOS.has(iso)) return { ...p, antes, despues: iso, accion: 'fuera del desplegable' };
    if (iso === antes) return { ...p, antes, despues: iso, accion: 'ya ISO' };
    return { ...p, antes, despues: iso, accion: 'cambiar' };
  });
  const porValor = {};
  for (const f of filas) {
    const k = f.antes || '(vacío)';
    porValor[k] ??= { valor: k, iso: f.despues, accion: f.accion, fichas: 0 };
    porValor[k].fichas++;
  }
  return { filas, porValor: Object.values(porValor).sort((a, b) => b.fichas - a.fichas) };
}

// ---------- Colecciones ----------
const TIPO_PARTICIPANTES = 'CollectionSourceInclusionConditionMetafieldMetaobjectList';

// participants: [{ id, name, codigo, coleccion }] · colecciones: Map(id → colección leída de Shopify o null)
export function planColecciones(participants, colecciones, definitionId) {
  const grupos = new Map();
  for (const p of participants) {
    if (!p.coleccion) continue;
    if (!grupos.has(p.coleccion)) grupos.set(p.coleccion, []);
    grupos.get(p.coleccion).push(p);
  }
  const filas = [];
  for (const [colId, equipos] of grupos) {
    const c = colecciones.get(colId);
    const base = { coleccionId: colId, equipos: equipos.map(e => `${e.name} (${e.codigo})`), valores: equipos.map(e => e.id) };
    if (!c) { filas.push({ ...base, titulo: '', accion: 'revisar', motivo: 'la colección no existe' }); continue; }
    const fuentes = (c.sources || []).filter(s => s.__typename === 'CollectionConditionsSource');
    const fila = { ...base, titulo: c.title };
    // Sin ninguna fuente: colección vacía o manual sin fichas. Se le crea una fuente con la regla de participantes.
    if (!fuentes.length && !(c.sources || []).length) { filas.push({ ...fila, accion: 'crear regla', condiciones: 0 }); continue; }
    if (!fuentes.length) { filas.push({ ...fila, accion: 'revisar', motivo: 'fuente de otro tipo (subcolecciones o compartida)' }); continue; }
    if (fuentes.length > 1) { filas.push({ ...fila, accion: 'revisar', motivo: 'tiene varias fuentes de reglas' }); continue; }
    const f = fuentes[0], conds = f.inclusion?.conditions || [];
    const yaPart = conds.find(x => x.__typename === TIPO_PARTICIPANTES && x.definition?.id === definitionId);
    if (yaPart) {
      const tiene = new Set((yaPart.values || []).map(v => v.id));
      filas.push(base.valores.every(v => tiene.has(v))
        ? { ...fila, accion: 'ya hecha' }
        : { ...fila, accion: 'revisar', motivo: 'ya tiene una regla de participantes con otros equipos' });
      continue;
    }
    // Sin reglas pero con fichas elegidas a mano: se añade la regla y las elegidas a mano se conservan
    // (probado el 14 dic en Atlético de Madrid: 16 → 29 fichas, con las 16 de antes).
    if (conds.length > 1 && f.inclusion.matchType === 'ALL') {
      filas.push({ ...fila, accion: 'revisar', motivo: `${conds.length} condiciones que deben cumplirse todas (p. ej. equipo + competición)` });
      continue;
    }
    filas.push({ ...fila, accion: 'añadir', sourceId: f.id, matchTypeAntes: f.inclusion.matchType, condiciones: conds.length });
  }
  return filas.sort((a, b) => a.accion.localeCompare(b.accion) || a.titulo.localeCompare(b.titulo));
}

export const condicionParticipantes = (definitionId, valores) => ({
  metafieldMetaobjectList: { definitionId, matchType: 'ANY', relation: 'INCLUDES', values: valores },
});
export { TIPO_PARTICIPANTES };
