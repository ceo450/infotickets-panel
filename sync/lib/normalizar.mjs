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

// ---------- Competiciones (inventario, solo lectura) ----------
// products: [{ title, comp, futbol, cols: [ids de sus colecciones] }]
// colecciones: [{ id, title, tipo: 'automática'|'manual', valores: [textos de sus reglas por título] }]
// equipos: Set de ids de colecciones enlazadas desde Participant (no son de liga)
// Para cada competición se propone la colección que mejor encaja con sus fichas (manual o automática):
// la que más fichas suyas tiene y menos de otras (índice de Jaccard), así no ganan colecciones de ciudad
// ni colecciones generales. Cobertura = % de las fichas de la competición que ya están en esa colección.
const bajo = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function inventarioCompeticiones(products, colecciones, equipos = new Set()) {
  const porId = new Map(colecciones.map(c => [c.id, c]));
  const tam = new Map();
  for (const p of products) for (const id of p.cols || []) tam.set(id, (tam.get(id) || 0) + 1);
  const grupos = new Map();
  for (const p of products) {
    const k = String(p.comp || '').trim() || '(sin competición)';
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(p);
  }
  const filas = [];
  for (const [comp, ps] of grupos) {
    const cuenta = new Map();
    for (const p of ps) for (const id of p.cols || []) if (!equipos.has(id) && porId.has(id)) cuenta.set(id, (cuenta.get(id) || 0) + 1);
    let mejor = null;
    for (const [id, dentro] of cuenta) {
      const jac = dentro / (ps.length + tam.get(id) - dentro);
      if (!mejor || jac > mejor.jac) mejor = { id, dentro, jac };
    }
    const c = mejor && porId.get(mejor.id);
    filas.push({
      competicion: comp, fichas: ps.length, futbol: ps.filter(p => p.futbol).length,
      ejemplos: ps.slice(0, 3).map(p => p.title),
      coleccion: c?.title || '', coleccionId: c?.id || '', tipo: c?.tipo || '', regla: c ? (c.valores.join(' | ') || '(elegidas a mano)') : '',
      cobertura: mejor ? Math.round(mejor.dentro / ps.length * 100) : 0,
      ajenas: mejor ? tam.get(mejor.id) - mejor.dentro : 0,
    });
  }
  const clave = s => bajo(s).replace(/[^a-z0-9]/g, '');
  for (const f of filas) {
    const k = clave(f.competicion);
    f.parecidas = filas.filter(g => g !== f && k.length > 3 && (clave(g.competicion) === k || clave(g.competicion).includes(k) || k.includes(clave(g.competicion)))).map(g => g.competicion);
  }
  return filas.sort((a, b) => b.fichas - a.fichas);
}

// ---------- Competición de cada ficha (event.competition) ----------
// competiciones: [{ id, name, alias: [..] }] · products: [{ id, title, status, comp (texto custom.competicion), actual (gid o '') }]
const claveComp = s => String(s || '').trim().toLowerCase();
export function mapaAlias(competiciones) {
  const m = new Map();
  for (const c of competiciones) for (const a of [c.name, ...(c.alias || [])]) if (a) m.set(claveComp(a), c);
  return m;
}
export function planCompeticionFichas(products, competiciones) {
  const mapa = mapaAlias(competiciones);
  const filas = products.map(p => {
    const c = mapa.get(claveComp(p.comp));
    if (!p.comp) return { ...p, accion: 'sin competición' };
    if (!c) return { ...p, accion: 'no está en la lista' };
    if (p.actual === c.id) return { ...p, competicion: c.name, nuevo: c.id, accion: 'ya hecha' };
    return { ...p, competicion: c.name, nuevo: c.id, accion: p.actual ? 'cambiar' : 'poner' };
  });
  const fuera = {};
  for (const f of filas) if (f.accion === 'no está en la lista') fuera[f.comp] = (fuera[f.comp] || 0) + 1;
  return { filas, fuera: Object.entries(fuera).sort((a, b) => b[1] - a[1]) };
}

// ---------- Colecciones de liga por competición ----------
export const TIPO_COMPETICION = 'CollectionSourceInclusionConditionMetafieldMetaobject';
// competiciones: [{ id, name, coleccion }] · colecciones: Map(id → colección leída o null)
export function planColeccionesCompeticion(competiciones, colecciones, definitionId) {
  const filas = [];
  for (const comp of competiciones) {
    if (!comp.coleccion) continue;
    const c = colecciones.get(comp.coleccion);
    const base = { coleccionId: comp.coleccion, competicion: comp.name, valor: comp.id };
    if (!c) { filas.push({ ...base, titulo: '', accion: 'revisar', motivo: 'la colección no existe' }); continue; }
    const fila = { ...base, titulo: c.title };
    const todas = c.sources || [];
    const fuentes = todas.filter(s => s.__typename === 'CollectionConditionsSource');
    if (!todas.length) { filas.push({ ...fila, accion: 'crear regla' }); continue; }
    if (!fuentes.length || fuentes.length > 1) { filas.push({ ...fila, accion: 'revisar', motivo: 'fuentes de reglas raras' }); continue; }
    const f = fuentes[0], conds = f.inclusion?.conditions || [];
    if (conds.some(x => x.__typename === TIPO_COMPETICION && x.definition?.id === definitionId)) { filas.push({ ...fila, accion: 'ya hecha' }); continue; }
    if (conds.length > 1 && f.inclusion.matchType === 'ALL') {
      // Reglas por título que deben cumplirse todas (p. ej. «Champions League» y no «Women's»): no se puede añadir
      // otra con «cualquiera», así que se sustituyen por la de competición, que ya separa bien (decidido 15 dic).
      const soloTitulo = conds.every(x => x.__typename === 'CollectionSourceInclusionConditionProductTitle');
      filas.push(soloTitulo
        ? { ...fila, accion: 'sustituir', sourceId: f.id, matchTypeAntes: 'ALL', antes: conds.map(x => ({ id: x.id, relation: x.relation, values: x.values, matchType: x.matchType })),
            aviso: `sus ${conds.length} reglas por título se sustituyen por la de competición` }
        : { ...fila, accion: 'revisar', motivo: `${conds.length} condiciones que deben cumplirse todas` });
      continue;
    }
    const aviso = conds.length > 1 ? `tiene ${conds.length} reglas por título más; revisa que no metan partidos de otras competiciones` : '';
    filas.push({ ...fila, accion: 'añadir', sourceId: f.id, matchTypeAntes: f.inclusion.matchType, aviso });
  }
  return filas;
}
export const condicionCompeticion = (definitionId, valor) => ({ metafieldMetaobject: { definitionId, relation: 'EQUALS', value: valor } });

// Un campo de código cuya traducción española no es igual que el valor original (n: ficha leída; campo: 'pais' | 'estado')
export function codigosCambiados(n, campo) {
  const m = n[campo], es = m?.translations?.find(t => t.key === 'value')?.value;
  return m?.value && es != null && es !== m.value ? [{ id: m.id, title: n.title, status: n.status, campo, valor: m.value, antes: es }] : [];
}

// Equipos sin colección y las colecciones libres que se llaman igual (o empiezan igual por palabras enteras)
export function equiposSinEnlazar(participants, colecciones) {
  const n = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\btickets?\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
  const usadas = new Set(participants.map(p => p.coleccion).filter(Boolean));
  const libres = colecciones.filter(c => !usadas.has(c.id)).map(c => ({ ...c, k: n(c.title) })).filter(c => c.k);
  const fem = s => /\b(women|fem|femenino|femeni|ladies)\b/.test(s);
  const out = [];
  for (const p of participants) {
    if (p.coleccion || !/^[A-Z]{3}[MF][ABC][A-Z]{2}\d$/.test(p.codigo) || /XX\d$/.test(p.codigo)) continue;
    const ks = [...new Set([p.name, p.nombreWeb, ...(p.alias || [])].map(n).filter(k => k.length >= 4))];
    const ok = libres.filter(c => fem(c.k) === (p.codigo[3] === 'F'));
    const igual = ok.filter(c => ks.includes(c.k));
    const parecidas = igual.length ? igual : ok.filter(c => ks.some(k => c.k.startsWith(k + ' ') || k.startsWith(c.k + ' ')));
    if (parecidas.length) out.push({ equipo: p.name, codigo: p.codigo, id: p.id, seguro: !!igual.length, colecciones: parecidas.map(c => c.title), ids: parecidas.map(c => c.id) });
  }
  return out.sort((a, b) => b.seguro - a.seguro || a.codigo.slice(5).localeCompare(b.codigo.slice(5)));
}
