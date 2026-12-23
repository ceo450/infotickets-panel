// Bloque 6 (lanzamiento): normalizar datos antes de publicar la plantilla nueva.
//
//   node normalizar.mjs --tarea paises                     prueba: informe de qué cambiaría (no toca nada)
//   node normalizar.mjs --tarea paises --escribir          aplica (custom.country a código ISO)
//   node normalizar.mjs --tarea colecciones                prueba
//   node normalizar.mjs --tarea colecciones --escribir     añade la regla de participantes a las colecciones de equipo
//   node normalizar.mjs --tarea ciudades                   inventario de ciudades (solo prueba, no cambia nada)
//   node normalizar.mjs --tarea titulos-es [--escribir]   traducción española del título = título limpio
//   node normalizar.mjs --deshacer informe/deshacer.json   devuelve lo cambiado por una ejecución "escribir"
//   --max N   tope de cambios (por defecto, sin tope)
//
// Deja en sync/informe/: informe.json, informe.csv, resumen.md y, si escribe, deshacer.json.

import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gql, loadParticipants } from './lib/shopify.mjs';
import { cargarPermitidos } from './lib/paises.mjs';
import { proponerNombres, tituloLimpio } from './lib/titulos.mjs';
import { planReglasTitulo, T_TITULO, T_LISTA, T_OBJETO } from './lib/reglas.mjs';
import { inventarioCiudades, listaCiudades, planCiudadFichas, planColeccionesCiudad, condicionCiudad, TIPO_CIUDAD, TIPO_LISTA, TIPO_TITULO, COLECCIONES_CIUDAD } from './lib/ciudades.mjs';
import { codigosCambiados, equiposSinEnlazar, planPaises, planColecciones, condicionParticipantes, TIPO_PARTICIPANTES, inventarioCompeticiones, planCompeticionFichas, planColeccionesCompeticion, condicionCompeticion, TIPO_COMPETICION } from './lib/normalizar.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(DIR, 'informe');
const V2026 = { version: '2026-10' }; // las reglas de colección por "sources" no existen en 2025-01
const args = process.argv.slice(2);
const arg = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const tarea = arg('--tarea');
const escribir = args.includes('--escribir');
const deshacerArchivo = arg('--deshacer');
const max = Number(arg('--max')) || Infinity;
const log = (...a) => console.log(...a);
const resumen = md => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.appendFileSync(path.join(OUT, 'resumen.md'), md);
  console.log('\n===== RESUMEN =====\n' + md); // también en el registro, para leerlo sin descargar el informe
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
};
const guardar = (nombre, datos) => { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, nombre), typeof datos === 'string' ? datos : JSON.stringify(datos, null, 2)); };
const csv = (cab, filas) => '﻿' + [cab, ...filas].map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');

// ---------- Países ----------
async function cargarFichas() {
  const out = []; let after = null;
  do {
    const d = await gql(`query($a:String){ products(first:250, after:$a, query:"status:active OR status:draft"){ pageInfo{ hasNextPage endCursor }
      nodes{ id title status c: metafield(namespace:"custom", key:"country"){ value } } } }`, { a: after });
    out.push(...d.products.nodes.map(n => ({ id: n.id, title: n.title, status: n.status, country: n.c?.value ?? '' })));
    after = d.products.pageInfo.hasNextPage ? d.products.pageInfo.endCursor : null;
    if (out.length % 1000 < 250) log(`… ${out.length} fichas leídas`);
  } while (after);
  return out;
}

async function paises() {
  await cargarPermitidos(gql);
  const fichas = await cargarFichas();
  const { filas, porValor } = planPaises(fichas);
  const n = a => filas.filter(f => f.accion === a).length;
  const cambiar = filas.filter(f => f.accion === 'cambiar').slice(0, max);
  guardar('informe.json', { tarea: 'paises', escribir, fichas: fichas.length, porValor, filas });
  guardar('informe.csv', csv(['Ficha', 'Estado', 'País antes', 'País después', 'Acción', 'ID'], filas.map(f => [f.title, f.status, f.antes, f.despues, f.accion, f.id])));
  let md = `## Países a código ISO (${escribir ? 'ESCRIBIR' : 'prueba'})\n\n`;
  md += `Fichas activas y en borrador: **${fichas.length}** · a cambiar **${n('cambiar')}** · ya en ISO **${n('ya ISO')}** · sin país **${n('sin país')}** · valor desconocido **${n('desconocido')}**\n\n`;
  md += `| Valor actual | Código ISO | Fichas | Acción |\n|---|---|---|---|\n` + porValor.map(v => `| ${v.valor} | ${v.iso || '—'} | ${v.fichas} | ${v.accion} |`).join('\n') + '\n\n';
  const raras = filas.filter(f => f.accion === 'sin país' || f.accion === 'desconocido');
  if (raras.length) md += `### Para revisar a mano\n\n` + raras.slice(0, 50).map(f => `- ${f.title} (${f.status.toLowerCase()}): ${f.antes || 'sin país'}`).join('\n') + '\n\n';
  if (!escribir) { resumen(md + '_Modo prueba: no se ha cambiado nada._\n'); return; }

  const deshacer = { tarea: 'paises', fecha: new Date().toISOString(), campos: [] };
  let ok = 0, ko = 0;
  for (let i = 0; i < cambiar.length; i += 25) {
    const lote = cambiar.slice(i, i + 25);
    try {
      const d = await gql(`mutation($m:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$m){ userErrors{ field message } } }`,
        { m: lote.map(f => ({ ownerId: f.id, namespace: 'custom', key: 'country', type: 'single_line_text_field', value: f.despues })) });
      const err = d.metafieldsSet.userErrors || [];
      if (err.length) { ko += lote.length; log(`❌ lote ${i / 25 + 1}: ${err.map(e => e.message).join('; ')}`); continue; }
      lote.forEach(f => deshacer.campos.push({ id: f.id, title: f.title, antes: f.antes }));
      ok += lote.length;
    } catch (e) { ko += lote.length; log(`❌ lote ${i / 25 + 1}: ${e.message}`); }
    guardar('deshacer.json', deshacer); // se guarda en cada lote por si la ejecución se corta
    if ((i / 25) % 20 === 0) log(`… ${ok} cambiadas`);
  }
  resumen(md + `### Resultado\n\n✅ ${ok} fichas cambiadas · ❌ ${ko} con error${cambiar.length < n('cambiar') ? ` · tope de ${max}: quedan ${n('cambiar') - cambiar.length}` : ''}\n\nPara deshacer: lanza el workflow en modo **deshacer** con el número de esta ejecución.\n`);
  if (ko) process.exitCode = 1;
}

// ---------- Colecciones ----------
async function definicionParticipantes() {
  const d = await gql(`{ metafieldDefinitions(first:1, ownerType:PRODUCT, namespace:"event", key:"participants"){ nodes{ id capabilities{ smartCollectionCondition{ enabled } } } } }`, {}, V2026);
  const def = d.metafieldDefinitions.nodes[0];
  if (!def) throw new Error('No existe la definición event.participants');
  if (!def.capabilities.smartCollectionCondition.enabled) throw new Error('event.participants no está activado como condición de colección');
  return def.id;
}

const COL = `id title sources{ __typename ... on CollectionConditionsSource{ id inclusion{ matchType conditions{ __typename
  ... on ${TIPO_PARTICIPANTES}{ id definition{ id } values{ id } } } } } }`;

async function cargarColecciones(ids) {
  const m = new Map();
  for (let i = 0; i < ids.length; i += 50) {
    const d = await gql(`query($ids:[ID!]!){ nodes(ids:$ids){ ... on Collection{ ${COL} } } }`, { ids: ids.slice(i, i + 50) }, V2026);
    d.nodes.forEach((n, k) => m.set(ids[i + k], n && n.id ? n : null));
  }
  return m;
}

async function colecciones() {
  const defId = await definicionParticipantes();
  const participants = await loadParticipants();
  const ids = [...new Set(participants.map(p => p.coleccion).filter(Boolean))];
  log(`${participants.length} participantes, ${ids.length} colecciones enlazadas`);
  const filas = planColecciones(participants, await cargarColecciones(ids), defId);
  const n = a => filas.filter(f => f.accion === a).length;
  guardar('informe.json', { tarea: 'colecciones', escribir, filas });
  guardar('informe.csv', csv(['Colección', 'Equipos', 'Acción', 'Motivo', 'ID'], filas.map(f => [f.titulo, f.equipos.join(' / '), f.accion, f.motivo || '', f.coleccionId])));
  let md = `## Colecciones de equipo por participantes (${escribir ? 'ESCRIBIR' : 'prueba'})\n\n`;
  md += `Colecciones enlazadas desde equipos: **${filas.length}** · a cambiar **${n('añadir') + n('crear regla')}** (${n('crear regla')} vacías, con fuente nueva) · ya hechas **${n('ya hecha')}** · para revisar **${n('revisar')}**\n\n`;
  const rev = filas.filter(f => f.accion === 'revisar');
  if (rev.length) md += `### Para revisar (no se tocan)\n\n` + rev.map(f => `- ${f.titulo || f.coleccionId} — ${f.equipos.join(' / ')}: ${f.motivo}`).join('\n') + '\n\n';
  if (!escribir) { resumen(md + '_Modo prueba: no se ha cambiado nada. Lista completa en informe.csv._\n'); return; }

  const deshacer = { tarea: 'colecciones', fecha: new Date().toISOString(), colecciones: [] };
  let ok = 0, ko = 0;
  for (const f of filas.filter(x => x.accion === 'añadir' || x.accion === 'crear regla').slice(0, max)) {
    try {
      const cond = condicionParticipantes(defId, f.valores);
      const cambio = f.accion === 'crear regla'
        ? { sourcesToCreate: [{ source: { title: 'Participantes', targetType: 'PRODUCTS', inclusion: { matchType: 'ANY', conditions: [cond] } } }] }
        : { sourcesToUpdate: [{ condition: { id: f.sourceId, inclusion: { matchType: 'ANY', conditionsToCreate: [cond] } } }] };
      const d = await gql(`mutation($c:CollectionUpdateInput!){ collectionUpdate(collection:$c){ collection{ ${COL} } userErrors{ field message } } }`, {
        c: { id: f.coleccionId, ...cambio },
      }, V2026);
      const r = d.collectionUpdate;
      if (r.userErrors?.length) throw new Error(r.userErrors.map(e => e.message).join('; '));
      const fuentes = r.collection.sources.filter(s => s.__typename === 'CollectionConditionsSource');
      const src = f.accion === 'crear regla' ? fuentes[0] : fuentes.find(s => s.id === f.sourceId);
      const nueva = src?.inclusion?.conditions?.find(x => x.__typename === TIPO_PARTICIPANTES && x.definition?.id === defId);
      deshacer.colecciones.push(f.accion === 'crear regla'
        ? { id: f.coleccionId, title: f.titulo, sourceCreado: src?.id || null }
        : { id: f.coleccionId, title: f.titulo, sourceId: f.sourceId, matchTypeAntes: f.matchTypeAntes, conditionId: nueva?.id || null });
      ok++; log(`✅ ${f.titulo}`);
    } catch (e) { ko++; log(`❌ ${f.titulo}: ${e.message}`); }
    guardar('deshacer.json', deshacer);
  }
  resumen(md + `### Resultado\n\n✅ ${ok} colecciones cambiadas · ❌ ${ko} con error\n\nPara deshacer: lanza el workflow en modo **deshacer** con el número de esta ejecución.\n`);
  if (ko) process.exitCode = 1;
}

// ---------- Competiciones (solo inventario, no cambia nada) ----------
async function competiciones() {
  const products = []; let after = null;
  do {
    // 25 fichas por página con hasta 30 colecciones cada una: así la consulta no pasa del coste máximo de Shopify
    const d = await gql(`query($a:String){ products(first:25, after:$a, query:"status:active OR status:draft"){ pageInfo{ hasNextPage endCursor }
      nodes{ title c: metafield(namespace:"custom", key:"competicion"){ value } p: metafield(namespace:"event", key:"participants"){ value }
        collections(first:30){ nodes{ id } } } } }`, { a: after }, V2026);
    products.push(...d.products.nodes.map(n => ({ title: n.title, comp: n.c?.value || '', futbol: !!n.p?.value, cols: n.collections.nodes.map(c => c.id) })));
    after = d.products.pageInfo.hasNextPage ? d.products.pageInfo.endCursor : null;
  } while (after);
  const cols = []; after = null;
  do {
    const d = await gql(`query($a:String){ collections(first:100, after:$a){ pageInfo{ hasNextPage endCursor }
      nodes{ id title sources{ ... on CollectionConditionsSource{ inclusion{ conditions{ __typename ... on CollectionSourceInclusionConditionProductTitle{ values } } } } } } } }`, { a: after }, V2026);
    cols.push(...d.collections.nodes.map(c => {
      const conds = (c.sources || []).flatMap(s => s.inclusion?.conditions || []);
      return { id: c.id, title: c.title, tipo: conds.length ? 'automática' : 'manual', valores: conds.flatMap(x => x.values || []) };
    }));
    after = d.collections.pageInfo.hasNextPage ? d.collections.pageInfo.endCursor : null;
  } while (after);
  const equipos = new Set((await loadParticipants()).map(p => p.coleccion).filter(Boolean));
  const filas = inventarioCompeticiones(products, cols, equipos);
  guardar('informe.json', { tarea: 'competiciones', fichas: products.length, filas });
  guardar('informe.csv', csv(['Competición', 'Fichas', 'De fútbol (con equipos)', 'Colección que mejor encaja', 'Tipo de colección', 'Regla actual (título contiene)', '% de sus fichas que ya están en la colección', 'Fichas de otras competiciones en esa colección', 'Parecidas', 'Ejemplos', 'ID colección'],
    filas.map(f => [f.competicion, f.fichas, f.futbol, f.coleccion, f.tipo, f.regla, f.cobertura, f.ajenas, f.parecidas.join(' / '), f.ejemplos.join(' / '), f.coleccionId])));
  let md = `## Competiciones (inventario, no cambia nada)\n\nFichas activas y en borrador: **${products.length}** · competiciones distintas: **${filas.length}** · sin colección de liga encontrada: **${filas.filter(f => !f.coleccion).length}**\n\n`;
  md += `| Competición | Fichas | Con equipos | Colección que mejor encaja | Tipo | Ya dentro | De otras competiciones |\n|---|---|---|---|---|---|---|\n`;
  md += filas.map(f => `| ${f.competicion} | ${f.fichas} | ${f.futbol} | ${f.coleccion || '—'} | ${f.tipo} | ${f.coleccion ? f.cobertura + ' %' : ''} | ${f.coleccion ? f.ajenas : ''} |`).join('\n') + '\n';
  resumen(md);
}

// ---------- Competición de cada ficha y colecciones de liga (Bloque 6, 15 dic) ----------
async function cargarCompeticiones() {
  const out = []; let after = null;
  do {
    const d = await gql(`query($a:String){ metaobjects(type:"competition", first:100, after:$a){ pageInfo{ hasNextPage endCursor } nodes{ id handle fields{ key value } } } }`, { a: after });
    for (const n of d.metaobjects.nodes) {
      const f = Object.fromEntries(n.fields.map(x => [x.key, x.value]));
      let alias = []; try { alias = JSON.parse(f.alias || '[]'); } catch {}
      out.push({ id: n.id, handle: n.handle, name: f.name || n.handle, alias, coleccion: f.coleccion || null, activa: f.activa !== 'false' });
    }
    after = d.metaobjects.pageInfo.hasNextPage ? d.metaobjects.pageInfo.endCursor : null;
  } while (after);
  if (!out.length) throw new Error('La lista de competiciones (metaobject competition) está vacía');
  return out;
}
async function definicionCompeticion() {
  const d = await gql(`{ metafieldDefinitions(first:1, ownerType:PRODUCT, namespace:"event", key:"competition"){ nodes{ id capabilities{ smartCollectionCondition{ enabled } } } } }`, {}, V2026);
  const def = d.metafieldDefinitions.nodes[0];
  if (!def) throw new Error('No existe el campo event.competition');
  if (!def.capabilities.smartCollectionCondition.enabled) throw new Error('event.competition no está activado como condición de colección');
  return def.id;
}

async function competicionFichas() {
  const competiciones = await cargarCompeticiones();
  const products = []; let after = null;
  do {
    const d = await gql(`query($a:String){ products(first:250, after:$a, query:"status:active OR status:draft"){ pageInfo{ hasNextPage endCursor }
      nodes{ id title status c: metafield(namespace:"custom", key:"competicion"){ value } e: metafield(namespace:"event", key:"competition"){ value } } } }`, { a: after });
    products.push(...d.products.nodes.map(n => ({ id: n.id, title: n.title, status: n.status, comp: (n.c?.value || '').trim(), actual: n.e?.value || '' })));
    after = d.products.pageInfo.hasNextPage ? d.products.pageInfo.endCursor : null;
  } while (after);
  const { filas, fuera } = planCompeticionFichas(products, competiciones);
  const n = a => filas.filter(f => f.accion === a).length;
  const hacer = filas.filter(f => f.accion === 'poner' || f.accion === 'cambiar').slice(0, max);
  guardar('informe.json', { tarea: 'competicion-fichas', escribir, fichas: products.length, fuera, filas });
  guardar('informe.csv', csv(['Ficha', 'Estado', 'Competición escrita', 'Competición de la lista', 'Acción', 'ID'], filas.map(f => [f.title, f.status, f.comp, f.competicion || '', f.accion, f.id])));
  const porComp = {};
  for (const f of filas) if (f.competicion) porComp[f.competicion] = (porComp[f.competicion] || 0) + 1;
  let md = `## Competición de cada ficha (${escribir ? 'ESCRIBIR' : 'prueba'})\n\nFichas activas y en borrador: **${products.length}** · a poner **${n('poner')}** · a cambiar **${n('cambiar')}** · ya hechas **${n('ya hecha')}** · sin competición **${n('sin competición')}** · con una competición que no está en la lista **${n('no está en la lista')}**\n\n`;
  md += `### Fichas por competición de la lista\n\n| Competición | Fichas |\n|---|---|\n` + Object.entries(porComp).sort((a, b) => b[1] - a[1]).map(([k, v]) => `| ${k} | ${v} |`).join('\n') + '\n\n';
  if (fuera.length) md += `### Competiciones escritas que no están en la lista (no se tocan; conciertos y otros deportes van en el Bloque 8)\n\n` + fuera.map(([k, v]) => `- ${k}: ${v}`).join('\n') + '\n\n';
  if (!escribir) { resumen(md + '_Modo prueba: no se ha cambiado nada._\n'); return; }

  const deshacer = { tarea: 'competicion-fichas', fecha: new Date().toISOString(), campos: [] };
  let ok = 0, ko = 0;
  for (let i = 0; i < hacer.length; i += 25) {
    const lote = hacer.slice(i, i + 25);
    try {
      const d = await gql(`mutation($m:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$m){ userErrors{ field message } } }`,
        { m: lote.map(f => ({ ownerId: f.id, namespace: 'event', key: 'competition', type: 'metaobject_reference', value: f.nuevo })) });
      const err = d.metafieldsSet.userErrors || [];
      if (err.length) { ko += lote.length; log(`❌ lote ${i / 25 + 1}: ${err.map(e => e.message).join('; ')}`); continue; }
      lote.forEach(f => deshacer.campos.push({ id: f.id, title: f.title, antes: f.actual || null }));
      ok += lote.length;
    } catch (e) { ko += lote.length; log(`❌ lote ${i / 25 + 1}: ${e.message}`); }
    guardar('deshacer.json', deshacer);
  }
  resumen(md + `### Resultado\n\n✅ ${ok} fichas con su competición · ❌ ${ko} con error\n\nPara deshacer: modo **deshacer** con el número de esta ejecución.\n`);
  if (ko) process.exitCode = 1;
}

const COL_COMP = `id title sources{ __typename ... on CollectionConditionsSource{ id inclusion{ matchType conditions{ __typename
  ... on ${TIPO_COMPETICION}{ id definition{ id } }
  ... on CollectionSourceInclusionConditionProductTitle{ id relation values matchType } } } } }`;

async function competicionColecciones() {
  const defId = await definicionCompeticion();
  const competiciones = await cargarCompeticiones();
  const ids = [...new Set(competiciones.map(c => c.coleccion).filter(Boolean))];
  const cols = new Map();
  for (let i = 0; i < ids.length; i += 50) {
    const d = await gql(`query($ids:[ID!]!){ nodes(ids:$ids){ ... on Collection{ ${COL_COMP} } } }`, { ids: ids.slice(i, i + 50) }, V2026);
    d.nodes.forEach((x, k) => cols.set(ids[i + k], x && x.id ? x : null));
  }
  const filas = planColeccionesCompeticion(competiciones, cols, defId);
  const n = a => filas.filter(f => f.accion === a).length;
  guardar('informe.json', { tarea: 'competicion-colecciones', escribir, filas });
  guardar('informe.csv', csv(['Colección', 'Competición', 'Acción', 'Motivo / aviso', 'ID'], filas.map(f => [f.titulo, f.competicion, f.accion, f.motivo || f.aviso || '', f.coleccionId])));
  let md = `## Colecciones de liga por competición (${escribir ? 'ESCRIBIR' : 'prueba'})\n\nColecciones: **${filas.length}** · a cambiar **${n('añadir') + n('crear regla')}** · ya hechas **${n('ya hecha')}** · para revisar **${n('revisar')}**\n\n`;
  md += `| Colección | Competición | Acción | Aviso |\n|---|---|---|---|\n` + filas.map(f => `| ${f.titulo} | ${f.competicion} | ${f.accion} | ${f.motivo || f.aviso || ''} |`).join('\n') + '\n\n';
  if (!escribir) { resumen(md + '_Modo prueba: no se ha cambiado nada._\n'); return; }

  const deshacer = { tarea: 'colecciones', fecha: new Date().toISOString(), colecciones: [] };
  let ok = 0, ko = 0;
  for (const f of filas.filter(x => ['añadir', 'crear regla', 'sustituir'].includes(x.accion)).slice(0, max)) {
    try {
      const cond = condicionCompeticion(defId, f.valor);
      const cambio = f.accion === 'crear regla'
        ? { sourcesToCreate: [{ source: { title: 'Competición', targetType: 'PRODUCTS', inclusion: { matchType: 'ANY', conditions: [cond] } } }] }
        : { sourcesToUpdate: [{ condition: { id: f.sourceId, inclusion: { matchType: 'ANY', conditionsToCreate: [cond],
            ...(f.accion === 'sustituir' ? { conditionsToDelete: f.antes.map(x => x.id) } : {}) } } }] };
      const d = await gql(`mutation($c:CollectionUpdateInput!){ collectionUpdate(collection:$c){ collection{ ${COL_COMP} } userErrors{ field message } } }`, { c: { id: f.coleccionId, ...cambio } }, V2026);
      const r = d.collectionUpdate;
      if (r.userErrors?.length) throw new Error(r.userErrors.map(e => e.message).join('; '));
      const fuentes = r.collection.sources.filter(s => s.__typename === 'CollectionConditionsSource');
      const src = f.accion === 'crear regla' ? fuentes[0] : fuentes.find(s => s.id === f.sourceId);
      const nueva = src?.inclusion?.conditions?.find(x => x.__typename === TIPO_COMPETICION && x.definition?.id === defId);
      deshacer.colecciones.push(f.accion === 'crear regla'
        ? { id: f.coleccionId, title: f.titulo, sourceCreado: src?.id || null }
        : { id: f.coleccionId, title: f.titulo, sourceId: f.sourceId, matchTypeAntes: f.matchTypeAntes, conditionId: nueva?.id || null,
            ...(f.accion === 'sustituir' ? { reglasAntes: f.antes.map(({ relation, values, matchType }) => ({ relation, values, matchType })) } : {}) });
      ok++; log(`✅ ${f.titulo}`);
    } catch (e) { ko++; log(`❌ ${f.titulo}: ${e.message}`); }
    guardar('deshacer.json', deshacer);
  }
  resumen(md + `### Resultado\n\n✅ ${ok} colecciones cambiadas · ❌ ${ko} con error\n\nPara deshacer: modo **deshacer** con el número de esta ejecución.\n`);
  if (ko) process.exitCode = 1;
}

// ---------- Ciudades (solo inventario, no cambia nada; decidido el 18 dic: lista de ciudades por área metropolitana) ----------
async function cargarInventarioCiudades() {
  const products = []; let after = null;
  do {
    const d = await gql(`query($a:String){ products(first:250, after:$a, query:"status:active OR status:draft"){ pageInfo{ hasNextPage endCursor }
      nodes{ title u: metafield(namespace:"custom", key:"ubicacion"){ value } e: metafield(namespace:"custom", key:"estadio"){ value }
        c: metafield(namespace:"custom", key:"country"){ value } p: metafield(namespace:"event", key:"participants"){ value } } } }`, { a: after });
    products.push(...d.products.nodes.map(n => ({ title: n.title, ubicacion: n.u?.value || '', estadio: n.e?.value || '', pais: (n.c?.value || '').trim(), futbol: !!n.p?.value })));
    after = d.products.pageInfo.hasNextPage ? d.products.pageInfo.endCursor : null;
    if (products.length % 1000 < 250) log(`… ${products.length} fichas leídas`);
  } while (after);
  const cols = []; after = null;
  do {
    const d = await gql(`query($a:String){ collections(first:100, after:$a){ pageInfo{ hasNextPage endCursor } nodes{ id title productsCount{ count } } } }`, { a: after }, V2026);
    cols.push(...d.collections.nodes.map(c => ({ id: c.id, title: c.title, n: c.productsCount?.count ?? '' })));
    after = d.collections.pageInfo.hasNextPage ? d.collections.pageInfo.endCursor : null;
  } while (after);
  return { products, inv: inventarioCiudades(products, cols) };
}

async function ciudades() {
  const { products, inv } = await cargarInventarioCiudades();
  const { filas, porCiudad, coleccionesSueltas } = inv;
  const n = c => filas.filter(f => f.como === c).reduce((s, f) => s + f.fichas, 0);
  guardar('informe.json', { tarea: 'ciudades', fichas: products.length, porCiudad, filas, coleccionesSueltas });
  guardar('informe.csv', csv(['Valor escrito en la ficha (Ubicación)', 'País', 'Ciudad propuesta', 'Cómo', 'Fichas', 'De fútbol', 'Estadios', 'Ejemplos'],
    filas.map(f => [f.escrito, f.pais || '(sin país)', f.ciudad, f.como, f.fichas, f.futbol, f.estadios.join(' / '), f.ejemplos.join(' / ')])));
  guardar('ciudades.csv', csv(['Ciudad propuesta', 'País', 'Fichas', 'De fútbol', 'Valores que agrupa', 'Colección de ciudad que ya existe', 'Fichas hoy en esa colección', 'ID colección'],
    porCiudad.map(c => [c.ciudad, c.pais, c.fichas, c.futbol, c.valores.join(' / '), c.coleccion, c.coleccionFichas, c.coleccionId])));
  let md = `## Ciudades (inventario, no cambia nada)\n\nFichas activas y en borrador: **${products.length}** · valores distintos de Ubicación: **${filas.length}** · ciudades propuestas: **${porCiudad.length}**\n\n`;
  md += `Fichas por cómo se ha propuesto la ciudad: igual **${n('igual')}** · escrita de otra forma o de varias **${n('escrita de otra forma') + n('escrita de varias formas')}** · área metropolitana **${n('área metropolitana')}** · a revisar **${n('revisar (¿área metropolitana?)')}** · sin ubicación **${n('sin ubicación')}**\n\n`;
  const metro = filas.filter(f => f.como === 'área metropolitana' || f.como.startsWith('revisar'));
  if (metro.length) md += `### Área metropolitana (revisar)\n\n| Escrito en la ficha | País | Ciudad propuesta | Fichas | Cómo |\n|---|---|---|---|---|\n` + metro.map(f => `| ${f.escrito} | ${f.pais} | ${f.ciudad} | ${f.fichas} | ${f.como} |`).join('\n') + '\n\n';
  md += `### Ciudades con colección de ciudad\n\n| Ciudad | País | Fichas propuestas | Colección | Fichas hoy en la colección |\n|---|---|---|---|---|\n` + porCiudad.filter(c => c.coleccion).map(c => `| ${c.ciudad} | ${c.pais} | ${c.fichas} | ${c.coleccion} | ${c.coleccionFichas} |`).join('\n') + '\n\n';
  if (coleccionesSueltas.length) md += `### Colecciones de ciudad sin ninguna ficha propuesta\n\n` + coleccionesSueltas.map(c => `- ${c.title} (${c.n} fichas hoy)`).join('\n') + '\n\n';
  md += `### Las 40 ciudades con más fichas\n\n| Ciudad | País | Fichas | Valores que agrupa |\n|---|---|---|---|\n` + porCiudad.slice(0, 40).map(c => `| ${c.ciudad} | ${c.pais} | ${c.fichas} | ${c.valores.join(' / ')} |`).join('\n') + '\n\n';
  const sinUb = filas.filter(f => f.como === 'sin ubicación');
  if (sinUb.length) md += `### Sin ubicación\n\n` + sinUb.map(f => `- ${f.pais || 'sin país'}: ${f.fichas} fichas (p. ej. ${f.ejemplos.join(' / ')})`).join('\n') + '\n\n';
  resumen(md + '_Lista completa: informe.csv (por valor escrito) y ciudades.csv (por ciudad propuesta)._\n');
}

// ---------- Lista de ciudades en Shopify (metaobject city) ----------
async function cargarCiudades() {
  const out = []; let after = null;
  do {
    const d = await gql(`query($a:String){ metaobjects(type:"city", first:250, after:$a){ pageInfo{ hasNextPage endCursor } nodes{ id handle fields{ key value } } } }`, { a: after });
    for (const n of d.metaobjects.nodes) {
      const f = Object.fromEntries(n.fields.map(x => [x.key, x.value]));
      let alias = []; try { alias = JSON.parse(f.alias || '[]'); } catch {}
      out.push({ id: n.id, handle: n.handle, name: f.name || n.handle, pais: f.pais || '', alias, coleccion: f.coleccion || null });
    }
    after = d.metaobjects.pageInfo.hasNextPage ? d.metaobjects.pageInfo.endCursor : null;
  } while (after);
  return out;
}

async function ciudadesLista() {
  const { inv } = await cargarInventarioCiudades();
  const lista = listaCiudades(inv);
  const existentes = new Map((await cargarCiudades()).map(c => [c.handle, c]));
  const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const filas = lista.map(c => {
    const e = existentes.get(c.handle);
    if (!e) return { ...c, accion: 'crear' };
    return igual([e.name, e.pais, e.alias, e.coleccion], [c.name, c.pais, c.alias, c.coleccion]) ? { ...c, id: e.id, accion: 'ya está' } : { ...c, id: e.id, antes: e, accion: 'actualizar' };
  });
  const n = a => filas.filter(f => f.accion === a).length;
  guardar('informe.json', { tarea: 'ciudades-lista', escribir, filas });
  guardar('informe.csv', csv(['Ciudad', 'País', 'Handle', 'Otros nombres', 'Colección de ciudad', 'Acción'], filas.map(f => [f.name, f.pais, f.handle, f.alias.join(' / '), f.coleccion || '', f.accion])));
  let md = `## Lista de ciudades en Shopify (${escribir ? 'ESCRIBIR' : 'prueba'})\n\nCiudades: **${filas.length}** · a crear **${n('crear')}** · a actualizar **${n('actualizar')}** · ya están **${n('ya está')}** · con colección de ciudad **${filas.filter(f => f.coleccion).length}**\n\n`;
  md += `### Ciudades con colección de ciudad\n\n| Ciudad | País | Otros nombres |\n|---|---|---|\n` + filas.filter(f => f.coleccion).map(f => `| ${f.name} | ${f.pais} | ${f.alias.join(', ')} |`).join('\n') + '\n\n';
  const faltan = Object.entries(COLECCIONES_CIUDAD).filter(([id]) => !filas.some(f => f.coleccion === id)).map(([, [p, c]]) => `${c} (${p})`);
  if (faltan.length) md += `### Colecciones de ciudad sin ninguna ficha (no se enlazan todavía)\n\n${faltan.join(' · ')}\n\n`;
  if (!escribir) { resumen(md + '_Modo prueba: no se ha cambiado nada. Lista completa en informe.csv._\n'); return; }

  const deshacer = { tarea: 'ciudades-lista', fecha: new Date().toISOString(), creadas: [], actualizadas: [] };
  let ok = 0, ko = 0;
  const hacer = filas.filter(f => f.accion !== 'ya está').slice(0, max);
  for (let i = 0; i < hacer.length; i += 10) {
    const lote = hacer.slice(i, i + 10);
    const q = lote.map((f, k) => `m${k}: metaobjectUpsert(handle:{ type:"city", handle:$h${k} }, metaobject:{ fields:$f${k} }){ metaobject{ id } userErrors{ field message } }`).join('\n');
    const vars = {}, decl = [];
    lote.forEach((f, k) => {
      decl.push(`$h${k}:String!`, `$f${k}:[MetaobjectFieldInput!]!`);
      vars[`h${k}`] = f.handle;
      vars[`f${k}`] = [{ key: 'name', value: f.name }, { key: 'pais', value: f.pais }, { key: 'alias', value: JSON.stringify(f.alias) }, ...(f.coleccion ? [{ key: 'coleccion', value: f.coleccion }] : [])];
    });
    try {
      const d = await gql(`mutation(${decl.join(', ')}){ ${q} }`, vars);
      lote.forEach((f, k) => {
        const r = d[`m${k}`];
        if (r.userErrors?.length) { ko++; log(`❌ ${f.name}: ${r.userErrors.map(e => e.message).join('; ')}`); return; }
        ok++;
        if (f.accion === 'crear') deshacer.creadas.push({ id: r.metaobject.id, name: f.name });
        else deshacer.actualizadas.push({ id: f.id, name: f.name, antes: { name: f.antes.name, pais: f.antes.pais, alias: f.antes.alias, coleccion: f.antes.coleccion } });
      });
    } catch (e) { ko += lote.length; log(`❌ lote ${i / 10 + 1}: ${e.message}`); }
    guardar('deshacer.json', deshacer);
  }
  resumen(md + `### Resultado\n\n✅ ${ok} ciudades creadas o actualizadas · ❌ ${ko} con error\n\nPara deshacer: modo **deshacer** con el número de esta ejecución.\n`);
  if (ko) process.exitCode = 1;
}

async function definicionCiudad() {
  const d = await gql(`{ metafieldDefinitions(first:1, ownerType:PRODUCT, namespace:"event", key:"city"){ nodes{ id capabilities{ smartCollectionCondition{ enabled } } } } }`, {}, V2026);
  const def = d.metafieldDefinitions.nodes[0];
  if (!def) throw new Error('No existe el campo event.city');
  if (!def.capabilities.smartCollectionCondition.enabled) throw new Error('event.city no está activado como condición de colección');
  return def.id;
}

async function ciudadFichas() {
  const ciudades = await cargarCiudades();
  if (!ciudades.length) throw new Error('La lista de ciudades está vacía: lanza antes la tarea ciudades-lista en modo escribir');
  const products = []; let after = null;
  do {
    const d = await gql(`query($a:String){ products(first:250, after:$a, query:"status:active OR status:draft"){ pageInfo{ hasNextPage endCursor }
      nodes{ id title status u: metafield(namespace:"custom", key:"ubicacion"){ value } e: metafield(namespace:"custom", key:"estadio"){ value }
        c: metafield(namespace:"custom", key:"country"){ value } x: metafield(namespace:"event", key:"city"){ value } } } }`, { a: after });
    products.push(...d.products.nodes.map(n => ({ id: n.id, title: n.title, status: n.status, ubicacion: n.u?.value || '', estadio: n.e?.value || '', pais: (n.c?.value || '').trim(), actual: n.x?.value || '' })));
    after = d.products.pageInfo.hasNextPage ? d.products.pageInfo.endCursor : null;
  } while (after);
  const filas = planCiudadFichas(products, ciudades);
  const n = a => filas.filter(f => f.accion === a).length;
  const hacer = filas.filter(f => f.accion === 'poner' || f.accion === 'cambiar').slice(0, max);
  guardar('informe.json', { tarea: 'ciudad-fichas', escribir, fichas: products.length, filas });
  guardar('informe.csv', csv(['Ficha', 'Estado', 'Ubicación escrita', 'País', 'Ciudad de la lista', 'Acción', 'ID'], filas.map(f => [f.title, f.status, f.ubicacion, f.pais, f.ciudad || '', f.accion, f.id])));
  let md = `## Ciudad de cada ficha (${escribir ? 'ESCRIBIR' : 'prueba'})\n\nFichas activas y en borrador: **${products.length}** · a poner **${n('poner')}** · a cambiar **${n('cambiar')}** · ya hechas **${n('ya hecha')}** · sin ciudad **${n('sin ciudad')}** · con una ubicación que no está en la lista **${n('no está en la lista')}**\n\n`;
  const raras = filas.filter(f => f.accion === 'sin ciudad' || f.accion === 'no está en la lista');
  if (raras.length) md += `### Sin ciudad (no se tocan)\n\n` + raras.slice(0, 40).map(f => `- ${f.title} (${f.status.toLowerCase()}): ${f.ubicacion || 'sin ubicación'}${f.pais ? '' : ', sin país'}`).join('\n') + '\n\n';
  if (!escribir) { resumen(md + '_Modo prueba: no se ha cambiado nada._\n'); return; }

  const deshacer = { tarea: 'ciudad-fichas', clave: 'city', fecha: new Date().toISOString(), campos: [] };
  let ok = 0, ko = 0;
  for (let i = 0; i < hacer.length; i += 25) {
    const lote = hacer.slice(i, i + 25);
    try {
      const d = await gql(`mutation($m:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$m){ userErrors{ field message } } }`,
        { m: lote.map(f => ({ ownerId: f.id, namespace: 'event', key: 'city', type: 'metaobject_reference', value: f.nuevo })) });
      const err = d.metafieldsSet.userErrors || [];
      if (err.length) { ko += lote.length; log(`❌ lote ${i / 25 + 1}: ${err.map(e => e.message).join('; ')}`); continue; }
      lote.forEach(f => deshacer.campos.push({ id: f.id, title: f.title, antes: f.actual || null }));
      ok += lote.length;
    } catch (e) { ko += lote.length; log(`❌ lote ${i / 25 + 1}: ${e.message}`); }
    guardar('deshacer.json', deshacer);
  }
  resumen(md + `### Resultado\n\n✅ ${ok} fichas con su ciudad · ❌ ${ko} con error\n\nPara deshacer: modo **deshacer** con el número de esta ejecución.\n`);
  if (ko) process.exitCode = 1;
}

const COL_CIUDAD = `id title sources{ __typename ... on CollectionConditionsSource{ id inclusion{ matchType conditions{ __typename
  ... on ${TIPO_CIUDAD}{ id definition{ id } }
  ... on ${TIPO_LISTA}{ id definition{ id } values{ id } }
  ... on ${TIPO_TITULO}{ id relation values matchType } } } } }`;

async function ciudadColecciones() {
  const defId = await definicionCiudad();
  const ciudades = await cargarCiudades();
  const ids = [...new Set(ciudades.map(c => c.coleccion).filter(Boolean))];
  const cols = new Map();
  for (let i = 0; i < ids.length; i += 50) {
    const d = await gql(`query($ids:[ID!]!){ nodes(ids:$ids){ ... on Collection{ ${COL_CIUDAD} } } }`, { ids: ids.slice(i, i + 50) }, V2026);
    d.nodes.forEach((x, k) => cols.set(ids[i + k], x && x.id ? x : null));
  }
  const filas = planColeccionesCiudad(ciudades, cols, defId);
  const n = a => filas.filter(f => f.accion === a).length;
  guardar('informe.json', { tarea: 'ciudad-colecciones', escribir, filas });
  guardar('informe.csv', csv(['Colección', 'Ciudad', 'Acción', 'Motivo / aviso', 'ID'], filas.map(f => [f.titulo, f.ciudad, f.accion, f.motivo || f.aviso || '', f.coleccionId])));
  let md = `## Colecciones de ciudad por ciudad (${escribir ? 'ESCRIBIR' : 'prueba'})\n\nColecciones: **${filas.length}** · a añadir **${n('añadir') + n('crear regla')}** · a sustituir **${n('sustituir')}** · ya hechas **${n('ya hecha')}** · para revisar **${n('revisar')}**\n\n`;
  md += `| Colección | Ciudad | Acción | Aviso |\n|---|---|---|---|\n` + filas.map(f => `| ${f.titulo} | ${f.ciudad} | ${f.accion} | ${f.motivo || f.aviso || ''} |`).join('\n') + '\n\n';
  const textos = filas.filter(f => (f.aviso || '').includes('REESCRIBIR'));
  if (textos.length) md += `### ⚠️ Pendiente al cerrar este paso\n\nReescribir como texto de ciudad: ${textos.map(f => f.titulo).join(', ')}.\n\n`;
  if (!escribir) { resumen(md + '_Modo prueba: no se ha cambiado nada._\n'); return; }

  const deshacer = { tarea: 'colecciones', fecha: new Date().toISOString(), colecciones: [] };
  let ok = 0, ko = 0;
  for (const f of filas.filter(x => ['añadir', 'crear regla', 'sustituir'].includes(x.accion)).slice(0, max)) {
    try {
      const cond = condicionCiudad(defId, f.valor);
      const cambio = f.accion === 'crear regla'
        ? { sourcesToCreate: [{ source: { title: 'Ciudad', targetType: 'PRODUCTS', inclusion: { matchType: 'ANY', conditions: [cond] } } }] }
        : { sourcesToUpdate: [{ condition: { id: f.sourceId, inclusion: { matchType: 'ANY', conditionsToCreate: [cond],
            ...(f.accion === 'sustituir' ? { conditionsToDelete: f.antes.map(x => x.id) } : {}) } } }] };
      const d = await gql(`mutation($c:CollectionUpdateInput!){ collectionUpdate(collection:$c){ collection{ ${COL_CIUDAD} } userErrors{ field message } } }`, { c: { id: f.coleccionId, ...cambio } }, V2026);
      const r = d.collectionUpdate;
      if (r.userErrors?.length) throw new Error(r.userErrors.map(e => e.message).join('; '));
      const fuentes = r.collection.sources.filter(s => s.__typename === 'CollectionConditionsSource');
      const src = f.accion === 'crear regla' ? fuentes[0] : fuentes.find(s => s.id === f.sourceId);
      const nueva = src?.inclusion?.conditions?.find(x => x.__typename === TIPO_CIUDAD && x.definition?.id === defId);
      deshacer.colecciones.push(f.accion === 'crear regla'
        ? { id: f.coleccionId, title: f.titulo, sourceCreado: src?.id || null }
        : { id: f.coleccionId, title: f.titulo, sourceId: f.sourceId, matchTypeAntes: f.matchTypeAntes, conditionId: nueva?.id || null,
            ...(f.accion === 'sustituir' ? { condicionesAntes: f.antes.map(x => x.entrada) } : {}) });
      ok++; log(`✅ ${f.titulo}`);
    } catch (e) { ko++; log(`❌ ${f.titulo}: ${e.message}`); }
    guardar('deshacer.json', deshacer);
  }
  resumen(md + `### Resultado\n\n✅ ${ok} colecciones cambiadas · ❌ ${ko} con error\n\nPara deshacer: modo **deshacer** con el número de esta ejecución.\n`);
  if (ko) process.exitCode = 1;
}

// ---------- Nombres en la web y títulos limpios (Bloque 6, opción C del 18 dic) ----------
async function cargarFichasEquipos() {
  const out = []; let after = null;
  do {
    const d = await gql(`query($a:String){ products(first:250, after:$a, query:"status:active OR status:draft"){ pageInfo{ hasNextPage endCursor }
      nodes{ id title status c: metafield(namespace:"custom", key:"competicion"){ value } p: metafield(namespace:"event", key:"participants"){ value } } } }`, { a: after });
    for (const n of d.products.nodes) {
      let ps = []; try { ps = JSON.parse(n.p?.value || '[]'); } catch {}
      out.push({ id: n.id, title: n.title, status: n.status, comp: n.c?.value || '', participants: ps });
    }
    after = d.products.pageInfo.hasNextPage ? d.products.pageInfo.endCursor : null;
  } while (after);
  return out;
}

async function nombresWeb() {
  const [products, participants] = [await cargarFichasEquipos(), await loadParticipants()];
  let competiciones = [];
  try { competiciones = (await cargarCompeticiones()).flatMap(c => [c.name.replace(/\s*\(.*\)$/, ''), ...c.alias]); } catch {}
  const filas = proponerNombres(products.filter(p => p.participants.length), participants, competiciones)
    .map(f => ({ ...f, accion: f.actual ? (f.actual === f.propuesta ? 'ya tiene' : 'ya tiene (otro)') : 'poner' }))
    .sort((a, b) => b.fichas - a.fichas || a.name.localeCompare(b.name));
  const n = a => filas.filter(f => f.accion === a).length;
  guardar('informe.json', { tarea: 'nombres-web', escribir, filas });
  guardar('informe.csv', csv(['Equipo (nombre de la lista)', 'Nombre en la web propuesto', 'Nombre en la web actual', 'De dónde sale', 'Cómo sale hoy en los títulos', 'Fichas', 'Acción', 'ID'],
    filas.map(f => [f.name, f.propuesta, f.actual, f.fuente, f.variantes.join(' / '), f.fichas, f.accion, f.id])));
  let md = `## Nombre en la web de cada equipo (${escribir ? 'ESCRIBIR' : 'prueba'})\n\nEquipos: **${filas.length}** · a poner **${n('poner')}** · ya tienen **${n('ya tiene') + n('ya tiene (otro)')}** (no se tocan nunca) · con fichas **${filas.filter(f => f.fichas).length}**\n\n`;
  md += `### Los 60 equipos con más fichas\n\n| Lista | Propuesta | Cómo sale hoy |\n|---|---|---|\n` + filas.filter(f => f.fichas).slice(0, 60).map(f => `| ${f.name} | **${f.propuesta}** | ${f.variantes.join(' / ')} |`).join('\n') + '\n\n';
  if (!escribir) { resumen(md + '_Modo prueba: no se ha cambiado nada. Lista completa en informe.csv._\n'); return; }

  const hacer = filas.filter(f => f.accion === 'poner').slice(0, max);
  const deshacer = { tarea: 'nombres-web', fecha: new Date().toISOString(), equipos: [] };
  let ok = 0, ko = 0;
  for (let i = 0; i < hacer.length; i += 10) {
    const lote = hacer.slice(i, i + 10);
    const q = lote.map((f, k) => `m${k}: metaobjectUpdate(id:"${f.id}", metaobject:{ fields:[{ key:"nombre_web", value:$v${k} }] }){ userErrors{ message } }`).join('\n');
    const vars = Object.fromEntries(lote.map((f, k) => [`v${k}`, f.propuesta]));
    try {
      const d = await gql(`mutation(${lote.map((_, k) => `$v${k}:String!`).join(', ')}){ ${q} }`, vars);
      lote.forEach((f, k) => {
        if (d[`m${k}`].userErrors.length) { ko++; log(`❌ ${f.name}: ${d[`m${k}`].userErrors[0].message}`); return; }
        ok++; deshacer.equipos.push({ id: f.id, name: f.name });
      });
    } catch (e) { ko += lote.length; log(`❌ lote: ${e.message}`); }
    guardar('deshacer.json', deshacer);
  }
  resumen(md + `### Resultado\n\n✅ ${ok} equipos con nombre en la web · ❌ ${ko} con error\n`);
  if (ko) process.exitCode = 1;
}

async function titulos() {
  const [products, participants] = [await cargarFichasEquipos(), await loadParticipants()];
  const porId = new Map(participants.map(p => [p.id, p]));
  const filas = products.filter(p => p.participants.length).map(p => {
    const { titulo, motivo } = tituloLimpio(p.participants.map(id => porId.get(id)));
    if (!titulo) return { ...p, nuevo: '', accion: 'revisar', motivo };
    return { ...p, nuevo: titulo, accion: titulo === p.title ? 'ya limpio' : 'cambiar' };
  });
  const n = a => filas.filter(f => f.accion === a).length;
  guardar('informe.json', { tarea: 'titulos', escribir, filas });
  guardar('informe.csv', csv(['Título actual', 'Título limpio', 'Estado', 'Acción', 'Motivo', 'ID'], filas.map(f => [f.title, f.nuevo, f.status, f.accion, f.motivo || '', f.id])));
  let md = `## Títulos limpios «Local vs Visitante» (${escribir ? 'ESCRIBIR' : 'prueba'})\n\nFichas con equipos: **${filas.length}** · a cambiar **${n('cambiar')}** · ya limpias **${n('ya limpio')}** · para revisar **${n('revisar')}** (no se tocan)\n\n`;
  md += `> Se lanza en escribir solo el día del lanzamiento, DESPUÉS de publicar la copia del tema (es la que pinta la bandera y añade «Tickets» en el H1).\n\n`;
  md += `### Ejemplos\n\n| Antes | Después |\n|---|---|\n` + filas.filter(f => f.accion === 'cambiar').slice(0, 25).map(f => `| ${f.title} | **${f.nuevo}** |`).join('\n') + '\n\n';
  const rev = filas.filter(f => f.accion === 'revisar');
  if (rev.length) md += `### Para revisar\n\n` + rev.slice(0, 40).map(f => `- ${f.title}: ${f.motivo}`).join('\n') + '\n\n';
  if (!escribir) { resumen(md + '_Modo prueba: no se ha cambiado nada._\n'); return; }

  const hacer = filas.filter(f => f.accion === 'cambiar').slice(0, max);
  const deshacer = { tarea: 'titulos', fecha: new Date().toISOString(), fichas: [] };
  let ok = 0, ko = 0;
  for (let i = 0; i < hacer.length; i += 10) {
    const lote = hacer.slice(i, i + 10);
    const q = lote.map((f, k) => `m${k}: productUpdate(product:{ id:"${f.id}", title:$t${k} }){ userErrors{ message } }`).join('\n');
    const vars = Object.fromEntries(lote.map((f, k) => [`t${k}`, f.nuevo]));
    try {
      const d = await gql(`mutation(${lote.map((_, k) => `$t${k}:String!`).join(', ')}){ ${q} }`, vars);
      lote.forEach((f, k) => {
        if (d[`m${k}`].userErrors.length) { ko++; log(`❌ ${f.title}: ${d[`m${k}`].userErrors[0].message}`); return; }
        ok++; deshacer.fichas.push({ id: f.id, antes: f.title });
      });
    } catch (e) { ko += lote.length; log(`❌ lote: ${e.message}`); }
    guardar('deshacer.json', deshacer);
    if ((i / 10) % 20 === 0) log(`… ${ok} títulos cambiados`);
  }
  resumen(md + `### Resultado\n\n✅ ${ok} títulos cambiados · ❌ ${ko} con error\n\nPara deshacer: modo **deshacer** con el número de esta ejecución.\n`);
  if (ko) process.exitCode = 1;
}

// ---------- Traducción española del título (tras «titulos») ----------
// Shopify guarda una traducción al español de cada título; tras limpiar los títulos sigue mostrando la antigua
// («Entradas Real Madrid CF vs FC Barcelona 🇪🇸»). En las fichas con equipos, la traducción pasa a ser el título limpio
// (los nombres de equipo son iguales en los dos idiomas); la plantilla añade «Entradas» delante en español.
async function titulosEs() {
  const sc = await gql(`{ currentAppInstallation{ accessScopes{ handle } } }`);
  const scopes = sc.currentAppInstallation.accessScopes.map(a => a.handle);
  if (!scopes.includes('write_translations')) throw new Error(`A la app le falta el permiso write_translations (tiene: ${scopes.filter(x => /transl/.test(x)).join(', ') || 'ninguno de traducciones'})`);
  const products = (await cargarFichasEquipos()).filter(p => p.participants.length);
  const filas = [];
  for (let i = 0; i < products.length; i += 50) {
    const lote = products.slice(i, i + 50);
    const d = await gql(`query($ids:[ID!]!){ translatableResourcesByIds(resourceIds:$ids, first:50){ nodes{ resourceId translatableContent{ key value digest } translations(locale:"es"){ key value } } } }`, { ids: lote.map(p => p.id) });
    for (const n of d.translatableResourcesByIds.nodes) {
      const c = n.translatableContent.find(x => x.key === 'title');
      const t = n.translations.find(x => x.key === 'title');
      if (!c) continue;
      const digest = c.digest || crypto.createHash('sha256').update(c.value).digest('hex');
      filas.push({ id: n.resourceId, title: c.value, digest, antes: t?.value ?? '', accion: t?.value === c.value ? 'ya bien' : 'cambiar' });
    }
  }
  const n = a => filas.filter(f => f.accion === a).length;
  guardar('informe.json', { tarea: 'titulos-es', escribir, filas });
  guardar('informe.csv', csv(['Título (inglés)', 'Traducción española actual', 'Acción', 'ID'], filas.map(f => [f.title, f.antes, f.accion, f.id])));
  let md = `## Traducción española del título (${escribir ? 'ESCRIBIR' : 'prueba'})\n\nFichas con equipos: **${filas.length}** · a cambiar **${n('cambiar')}** · ya bien **${n('ya bien')}**\n\n`;
  md += `### Ejemplos\n\n| Traducción actual | Nueva |\n|---|---|\n` + filas.filter(f => f.accion === 'cambiar').slice(0, 15).map(f => `| ${f.antes || '(sin traducción)'} | **${f.title}** |`).join('\n') + '\n\n';
  if (!escribir) { resumen(md + '_Modo prueba: no se ha cambiado nada._\n'); return; }
  const hacer = filas.filter(f => f.accion === 'cambiar').slice(0, max);
  const deshacer = { tarea: 'titulos-es', fecha: new Date().toISOString(), fichas: [] };
  let ok = 0, ko = 0;
  for (let i = 0; i < hacer.length; i += 10) {
    const lote = hacer.slice(i, i + 10);
    const q = lote.map((f, k) => `m${k}: translationsRegister(resourceId:"${f.id}", translations:[{ key:"title", locale:"es", value:$t${k}, translatableContentDigest:"${f.digest}" }]){ userErrors{ message } }`).join('\n');
    try {
      const d = await gql(`mutation(${lote.map((_, k) => `$t${k}:String!`).join(', ')}){ ${q} }`, Object.fromEntries(lote.map((f, k) => [`t${k}`, f.title])));
      lote.forEach((f, k) => {
        if (d[`m${k}`].userErrors.length) { ko++; log(`❌ ${f.title}: ${d[`m${k}`].userErrors[0].message}`); return; }
        ok++; deshacer.fichas.push({ id: f.id, digest: f.digest, antes: f.antes });
      });
    } catch (e) { ko += lote.length; log(`❌ lote: ${e.message}`); }
    guardar('deshacer.json', deshacer);
    if ((i / 10) % 20 === 0) log(`… ${ok} traducciones cambiadas`);
  }
  resumen(md + `### Resultado\n\n✅ ${ok} traducciones cambiadas · ❌ ${ko} con error\n\nPara deshacer: modo **deshacer** con el número de esta ejecución.\n`);
  if (ko) process.exitCode = 1;
}

// ---------- Códigos que Shopify «traduce» solo (23 dic) ----------
// Shopify traduce al español hasta los códigos (AD → AN en Andorra). Aquí la traducción vuelve a ser el valor original.
// Mira el país (custom.country) y el estado de Ticombo (suppliers.ticombo_estado), que la ficha lee tal cual.
async function codigosEs() {
  const filas = []; let after = null, fichas = 0;
  do {
    const d = await gql(`query($a:String){ products(first:100, after:$a, query:"status:active OR status:draft"){ pageInfo{ hasNextPage endCursor }
      nodes{ title status pais: metafield(namespace:"custom", key:"country"){ id value translations(locale:"es"){ key value } }
        estado: metafield(namespace:"suppliers", key:"ticombo_estado"){ id value translations(locale:"es"){ key value } } } } }`, { a: after }, V2026);
    for (const n of d.products.nodes) {
      fichas++;
      for (const campo of ['pais', 'estado']) filas.push(...codigosCambiados(n, campo));
    }
    after = d.products.pageInfo.hasNextPage ? d.products.pageInfo.endCursor : null;
  } while (after);
  const grupos = {};
  for (const f of filas) { const k = `${f.campo}|${f.valor}|${f.antes}`; (grupos[k] ||= { ...f, activas: 0, borrador: 0 })[f.status === 'ACTIVE' ? 'activas' : 'borrador']++; }
  guardar('informe.json', { tarea: 'codigos-es', escribir, filas });
  let md = `## Códigos cambiados por la traducción (${escribir ? 'ESCRIBIR' : 'prueba'})\n\nFichas leídas: **${fichas}** · mal traducidas: **${filas.length}**\n\n| Campo | Correcto | En español sale | Activas | Borrador |\n|---|---|---|---|---|\n`
    + Object.values(grupos).sort((x, y) => y.activas - x.activas).map(g => `| ${g.campo} | ${g.valor} | ${g.antes} | ${g.activas} | ${g.borrador} |`).join('\n') + '\n\n';
  const fin = m => { resumen(m); if (process.env.GITHUB_ACTIONS) console.log(`::notice title=Códigos en español::${m.slice(0, 3800).replace(/%/g, '%25').replace(/\n/g, '%0A')}`); };
  if (!escribir) { fin(md + '_Modo prueba: no se ha cambiado nada._\n'); return; }
  const hacer = filas.slice(0, max), deshacer = { tarea: 'codigos-es', fecha: new Date().toISOString(), campos: [] };
  let ok = 0, ko = 0;
  for (let i = 0; i < hacer.length; i += 10) {
    const lote = hacer.slice(i, i + 10);
    try {
      const d = await gql(`mutation(${lote.map((_, k) => `$t${k}:String!`).join(', ')}){ ${lote.map((f, k) => `m${k}: translationsRegister(resourceId:"${f.id}", translations:[{ key:"value", locale:"es", value:$t${k}, translatableContentDigest:"${crypto.createHash('sha256').update(f.valor).digest('hex')}" }]){ userErrors{ message } }`).join('\n')} }`,
        Object.fromEntries(lote.map((f, k) => [`t${k}`, f.valor])), V2026);
      lote.forEach((f, k) => { const e = d[`m${k}`].userErrors; if (e.length) { ko++; log(`❌ ${f.title}: ${e[0].message}`); } else { ok++; deshacer.campos.push({ id: f.id, valor: f.valor, antes: f.antes }); } });
    } catch (e) { ko += lote.length; log(`❌ lote: ${e.message}`); }
    guardar('deshacer.json', deshacer);
  }
  fin(md + `### Resultado\n\n✅ ${ok} corregidas · ❌ ${ko} con error\n`);
  if (ko) process.exitCode = 1;
}

// ---------- Equipos sin colección enlazada que quizá ya la tienen (23 dic, solo lectura) ----------
async function coleccionesSinEnlazar() {
  // Permisos de la app del panel (23 dic): para publicar colecciones hace falta read/write_publications.
  const sc = await gql(`{ currentAppInstallation{ accessScopes{ handle } } }`);
  log('PERMISOS: ' + sc.currentAppInstallation.accessScopes.map(a => a.handle).join(', '));
  const participants = await loadParticipants();
  const cols = []; let after = null;
  do {
    const d = await gql(`query($a:String){ collections(first:250, after:$a){ pageInfo{ hasNextPage endCursor } nodes{ id title handle } } }`, { a: after });
    cols.push(...d.collections.nodes); after = d.collections.pageInfo.hasNextPage ? d.collections.pageInfo.endCursor : null;
  } while (after);
  { const us = new Set(participants.map(p => p.coleccion).filter(Boolean)); log('LIBRES: ' + JSON.stringify(cols.filter(c => !us.has(c.id)).map(c => c.title))); for (let i = 0; i < participants.length; i += 200) log('EQUIPOS: ' + JSON.stringify(participants.slice(i, i + 200).map(p => [p.name, p.codigo, p.alias || [], p.coleccion ? 1 : 0]))); }
  const filas = equiposSinEnlazar(participants, cols);
  guardar('informe.json', { tarea: 'colecciones-sin-enlazar', filas });
  const md = `## Equipos sin colección enlazada con una colección parecida\n\nSin colección: ${participants.filter(p => !p.coleccion).length} · con posible colección: **${filas.length}**\n\n`
    + filas.map(f => `${f.seguro ? 'IGUAL' : 'PARECIDA'} | ${f.equipo} (${f.codigo}) | ${f.colecciones.join(' / ')}`).join('\n') + '\n';
  resumen(md);
}

// ---------- Reglas por título de las colecciones (simulación antes de limpiar títulos) ----------
async function reglasTitulo() {
  // 1) fichas con lo que hace falta para evaluar reglas y su título limpio
  const products = []; let after = null;
  do {
    const d = await gql(`query($a:String){ products(first:25, after:$a, query:"status:active OR status:draft"){ pageInfo{ hasNextPage endCursor }
      nodes{ id title status c: metafield(namespace:"custom", key:"competicion"){ value } p: metafield(namespace:"event", key:"participants"){ value }
        k: metafield(namespace:"event", key:"competition"){ value } y: metafield(namespace:"event", key:"city"){ value }
        collections(first:60){ nodes{ id } } } } }`, { a: after }, V2026);
    for (const n of d.products.nodes) {
      let ps = []; try { ps = JSON.parse(n.p?.value || '[]'); } catch {}
      products.push({ id: n.id, title: n.title, status: n.status, comp: n.c?.value || '', participants: ps, competition: n.k?.value || '', city: n.y?.value || '', cols: new Set(n.collections.nodes.map(c => c.id)) });
    }
    after = d.products.pageInfo.hasNextPage ? d.products.pageInfo.endCursor : null;
    if (products.length % 1000 < 25) log(`… ${products.length} fichas leídas`);
  } while (after);
  // título limpio: con el nombre en la web ya puesto o, si aún no, con el propuesto
  const participants = await loadParticipants();
  let competiciones = [];
  try { competiciones = (await cargarCompeticiones()).flatMap(c => [c.name.replace(/\s*\(.*\)$/, ''), ...c.alias]); } catch {}
  const propuestas = new Map(proponerNombres(products.filter(p => p.participants.length), participants, competiciones).map(f => [f.id, f.propuesta]));
  const porId = new Map(participants.map(p => [p.id, { ...p, nombreWeb: p.nombreWeb || propuestas.get(p.id) || '' }]));
  for (const p of products) {
    const t = p.participants.length ? tituloLimpio(p.participants.map(id => porId.get(id))).titulo : '';
    p.nuevo = t || p.title;
  }
  // 2) colecciones con sus reglas
  const cols = []; after = null;
  do {
    const d = await gql(`query($a:String){ collections(first:50, after:$a){ pageInfo{ hasNextPage endCursor }
      nodes{ id title sources{ __typename ... on CollectionConditionsSource{ id inclusion{ matchType conditions{ __typename
        ... on ${T_TITULO}{ id relation values matchType }
        ... on ${T_LISTA}{ id definition{ id } matchType values{ id } }
        ... on ${T_OBJETO}{ id definition{ id } relation value{ id } } } } } } } } }`, { a: after }, V2026);
    cols.push(...d.collections.nodes);
    after = d.collections.pageInfo.hasNextPage ? d.collections.pageInfo.endCursor : null;
  } while (after);
  const conTitulo = cols.filter(c => (c.sources || []).some(s => s.inclusion?.conditions?.some(x => x.__typename === T_TITULO)));
  // fichas elegidas a mano en esas colecciones
  for (const c of conTitulo) for (const s of c.sources) {
    if (!s.inclusion) continue;
    const d = await gql(`query($id:ID!){ collection(id:$id){ sources{ ... on CollectionConditionsSource{ id inclusion{ selections(first:250){ nodes{ product{ id } } } } } } } }`, { id: c.id }, V2026);
    const src = d.collection.sources.find(x => x.id === s.id);
    s.selections = new Set((src?.inclusion?.selections?.nodes || []).map(n => n.product?.id).filter(Boolean));
  }
  const colecciones = conTitulo.map(c => ({ id: c.id, title: c.title, sources: c.sources.filter(s => s.inclusion).map(s => ({ id: s.id, matchType: s.inclusion.matchType, conditions: s.inclusion.conditions, selections: s.selections || new Set() })) }));
  // qué campo de la ficha es cada definición
  const defs = await gql(`{ a: metafieldDefinitions(first:1, ownerType:PRODUCT, namespace:"event", key:"participants"){ nodes{ id } }
    b: metafieldDefinitions(first:1, ownerType:PRODUCT, namespace:"event", key:"competition"){ nodes{ id } }
    c: metafieldDefinitions(first:1, ownerType:PRODUCT, namespace:"event", key:"city"){ nodes{ id } } }`, {}, V2026);
  const campos = new Map([[defs.a.nodes[0]?.id, 'participants'], [defs.b.nodes[0]?.id, 'competition'], [defs.c.nodes[0]?.id, 'city']]);

  const filas = planReglasTitulo(products, colecciones, campos, { participants: defs.a.nodes[0]?.id, competition: defs.b.nodes[0]?.id });
  const n = a => filas.filter(f => f.accion === a).length;
  guardar('informe.json', { tarea: 'reglas-titulo', escribir, filas: filas.map(({ quitar, ...f }) => f) });
  guardar('informe.csv', csv(['Colección', 'Fichas', 'Reglas por título', 'Otras reglas', 'Acción', 'Motivo', 'Pierde al cambiar títulos', 'Entran al cambiar títulos', 'Pierde sin reglas por título', 'ID'],
    filas.map(f => [f.titulo, f.fichas, f.reglasTitulo.join(' | '), [...new Set(f.otras)].join(', '), f.accion, f.motivo, f.pierdeConTitulos, f.entranConTitulos, f.pierdeSinTitulos, f.coleccionId])));
  let md = `## Reglas por título de las colecciones (${escribir ? 'ESCRIBIR' : 'prueba'})\n\nColecciones con reglas por título: **${filas.length}** · quitar reglas por título **${n('quitar reglas por título')}** · pasar a datos **${n('pasar a datos')}** · sin cambios **${n('sin cambios')}** · para revisar **${n('revisar')}**\n\n`;
  md += `Simulado con los títulos limpios «Local vs Visitante» (con el nombre en la web propuesto donde aún no lo hay).\n\n`;
  const rev = filas.filter(f => f.accion === 'revisar');
  if (rev.length) md += `### Para revisar (no se tocan)\n\n| Colección | Fichas | Reglas por título | Qué pasa |\n|---|---|---|---|\n` + rev.map(f => `| ${f.titulo} | ${f.fichas} | ${f.reglasTitulo.join(' · ')} | ${f.motivo} |`).join('\n') + '\n\n';
  const datos = filas.filter(f => f.accion === 'pasar a datos');
  if (datos.length) md += `### Pasan de título a datos\n\n| Colección | Fichas | Nueva regla |\n|---|---|---|\n` + datos.map(f => `| ${f.titulo} | ${f.fichas} | ${f.arreglo.tipo} |`).join('\n') + '\n\n';
  const conAviso = filas.filter(f => f.accion === 'quitar reglas por título' && f.motivo.includes('deja fuera'));
  if (conAviso.length) md += `### Dejan fuera fichas que no les tocan\n\n` + conAviso.map(f => `- ${f.titulo}: ${f.motivo.split('; ')[1]}`).join('\n') + '\n\n';
  md += `### Se les quitan las reglas por título\n\n` + filas.filter(f => f.accion === 'quitar reglas por título').map(f => `${f.titulo} (${f.fichas})`).join(' · ') + '\n\n';
  if (!escribir) { resumen(md + '_Modo prueba: no se ha cambiado nada. Lista completa en informe.csv._\n'); return; }

  const deshacer = { tarea: 'reglas-titulo', fecha: new Date().toISOString(), colecciones: [] };
  let ok = 0, ko = 0;
  for (const f of filas.filter(x => x.accion === 'quitar reglas por título' || x.accion === 'pasar a datos').slice(0, max)) {
    try {
      const borrar = f.arreglo?.conservarTitulo ? [] : f.quitar.map(x => x.id);
      const inc = { ...(borrar.length ? { conditionsToDelete: borrar } : {}), ...(f.arreglo ? { matchType: f.arreglo.matchType, conditionsToCreate: f.arreglo.crear } : {}) };
      const d = await gql(`mutation($c:CollectionUpdateInput!){ collectionUpdate(collection:$c){ collection{ sources{ ... on CollectionConditionsSource{ id inclusion{ conditions{ __typename ... on ${T_LISTA}{ id } ... on ${T_OBJETO}{ id } } } } } } userErrors{ field message } } }`,
        { c: { id: f.coleccionId, sourcesToUpdate: [{ condition: { id: f.sourceId, inclusion: inc } }] } }, V2026);
      if (d.collectionUpdate.userErrors.length) throw new Error(d.collectionUpdate.userErrors.map(e => e.message).join('; '));
      const src = d.collectionUpdate.collection.sources.find(x => x.id === f.sourceId);
      const antes = new Set((colecciones.find(c => c.id === f.coleccionId)?.sources || []).flatMap(x => x.conditions.map(y => y.id)));
      const creadas = f.arreglo ? (src?.inclusion?.conditions || []).map(x => x.id).filter(id => id && !antes.has(id)) : [];
      deshacer.colecciones.push({ id: f.coleccionId, title: f.titulo, sourceId: f.sourceId, matchTypeAntes: f.matchTypeAntes, creadas,
        condicionesAntes: borrar.length ? f.quitar.map(x => ({ productTitle: { relation: x.relation, values: x.values, matchType: x.matchType || 'ANY' } })) : [] });
      ok++; log(`✅ ${f.titulo}`);
    } catch (e) { ko++; log(`❌ ${f.titulo}: ${e.message}`); }
    guardar('deshacer.json', deshacer);
  }
  resumen(md + `### Resultado\n\n✅ ${ok} colecciones sin reglas por título · ❌ ${ko} con error\n\nPara deshacer: modo **deshacer** con el número de esta ejecución.\n`);
  if (ko) process.exitCode = 1;
}

// ---------- Plantilla agregador (escribir solo el día del lanzamiento, tras publicar la copia del tema) ----------
async function plantilla() {
  const products = []; let after = null;
  do {
    const d = await gql(`query($a:String){ products(first:250, after:$a, query:"status:active OR status:draft"){ pageInfo{ hasNextPage endCursor }
      nodes{ id title status templateSuffix p: metafield(namespace:"event", key:"participants"){ value } s: metafield(namespace:"suppliers", key:"active"){ value } } } }`, { a: after });
    products.push(...d.products.nodes.map(n => ({ id: n.id, title: n.title, status: n.status, antes: n.templateSuffix || '', equipos: !!n.p?.value && n.p.value !== '[]', proveedores: !!n.s?.value && n.s.value !== '[]' })));
    after = d.products.pageInfo.hasNextPage ? d.products.pageInfo.endCursor : null;
  } while (after);
  // Regla del 26 nov: toda ficha con participantes y campos suppliers.* usa la plantilla nueva, aunque tenga un solo proveedor
  const filas = products.map(p => ({ ...p, accion: p.antes === 'agregador' ? 'ya está' : p.equipos && p.proveedores ? 'cambiar' : 'se queda en la antigua',
    motivo: p.equipos && !p.proveedores ? 'sin proveedor activo' : !p.equipos ? 'sin equipos (conciertos, Euro 2028, fecha provisional…)' : '' }));
  const n = a => filas.filter(f => f.accion === a).length;
  guardar('informe.json', { tarea: 'plantilla', escribir, filas });
  guardar('informe.csv', csv(['Ficha', 'Estado', 'Plantilla actual', 'Acción', 'Motivo', 'ID'], filas.map(f => [f.title, f.status, f.antes || '(por defecto)', f.accion, f.motivo, f.id])));
  let md = `## Plantilla agregador (${escribir ? 'ESCRIBIR' : 'prueba'})\n\nFichas: **${filas.length}** · pasan a la plantilla agregador **${n('cambiar')}** · ya están **${n('ya está')}** · se quedan en la antigua **${n('se queda en la antigua')}**\n\n`;
  const sinProv = filas.filter(f => f.motivo === 'sin proveedor activo');
  if (sinProv.length) md += `### Con equipos pero sin proveedor activo (se quedan en la antigua)\n\n` + sinProv.slice(0, 30).map(f => `- ${f.title}`).join('\n') + '\n\n';
  md += `> Se lanza en escribir solo el día del lanzamiento, DESPUÉS de publicar la copia del tema: la plantilla agregador solo existe en la copia.\n\n`;
  if (!escribir) { resumen(md + '_Modo prueba: no se ha cambiado nada._\n'); return; }
  // seguridad: la plantilla tiene que existir en el tema publicado
  let tema = null;
  try { tema = await gql(`{ themes(first:1, roles:[MAIN]){ nodes{ id name files(filenames:["templates/product.agregador.json"]){ nodes{ filename } } } } }`); }
  catch (e) { log(`⚠️ No se ha podido comprobar el tema publicado (${e.message.slice(0, 120)}); sigo: compruébalo a mano antes`); }
  if (tema && !tema.themes.nodes[0]?.files?.nodes?.length) throw new Error(`El tema publicado (${tema.themes.nodes[0]?.name}) no tiene la plantilla product.agregador: publica antes la copia del tema`);

  const hacer = filas.filter(f => f.accion === 'cambiar').slice(0, max);
  const deshacer = { tarea: 'plantilla', fecha: new Date().toISOString(), fichas: [] };
  let ok = 0, ko = 0;
  for (let i = 0; i < hacer.length; i += 10) {
    const lote = hacer.slice(i, i + 10);
    const q = lote.map((f, k) => `m${k}: productUpdate(product:{ id:"${f.id}", templateSuffix:"agregador" }){ userErrors{ message } }`).join('\n');
    try {
      const d = await gql(`mutation{ ${q} }`);
      lote.forEach((f, k) => { if (d[`m${k}`].userErrors.length) { ko++; log(`❌ ${f.title}: ${d[`m${k}`].userErrors[0].message}`); } else { ok++; deshacer.fichas.push({ id: f.id, antes: f.antes }); } });
    } catch (e) { ko += lote.length; log(`❌ lote: ${e.message}`); }
    guardar('deshacer.json', deshacer);
    if ((i / 10) % 20 === 0) log(`… ${ok} fichas en la plantilla agregador`);
  }
  resumen(md + `### Resultado\n\n✅ ${ok} fichas en la plantilla agregador · ❌ ${ko} con error\n\nPara deshacer: modo **deshacer** con el número de esta ejecución.\n`);
  if (ko) process.exitCode = 1;
}

// ---------- Deshacer ----------
async function deshacer(archivo) {
  const d = JSON.parse(fs.readFileSync(archivo, 'utf8'));
  let ok = 0, ko = 0;
  if (d.tarea === 'paises') {
    for (let i = 0; i < d.campos.length; i += 25) {
      const lote = d.campos.slice(i, i + 25);
      try {
        const r = await gql(`mutation($m:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$m){ userErrors{ message } } }`,
          { m: lote.map(c => ({ ownerId: c.id, namespace: 'custom', key: 'country', type: 'single_line_text_field', value: c.antes })) });
        if (r.metafieldsSet.userErrors.length) throw new Error(r.metafieldsSet.userErrors[0].message);
        ok += lote.length;
      } catch (e) { ko += lote.length; log(`❌ ${e.message}`); }
    }
  } else if (d.tarea === 'plantilla') {
    for (let i = 0; i < d.fichas.length; i += 10) {
      const lote = d.fichas.slice(i, i + 10);
      const q = lote.map((f, k) => `m${k}: productUpdate(product:{ id:"${f.id}", templateSuffix:${JSON.stringify(f.antes || '')} }){ userErrors{ message } }`).join('\n');
      try {
        const r = await gql(`mutation{ ${q} }`);
        lote.forEach((f, k) => { if (r[`m${k}`].userErrors.length) ko++; else ok++; });
      } catch (e) { ko += lote.length; log(`❌ ${e.message}`); }
    }
  } else if (d.tarea === 'reglas-titulo') {
    for (const c of d.colecciones) {
      try {
        const r = await gql(`mutation($c:CollectionUpdateInput!){ collectionUpdate(collection:$c){ userErrors{ message } } }`,
          { c: { id: c.id, sourcesToUpdate: [{ condition: { id: c.sourceId, inclusion: { conditionsToCreate: c.condicionesAntes,
            ...(c.creadas?.length ? { conditionsToDelete: c.creadas } : {}), ...(c.matchTypeAntes ? { matchType: c.matchTypeAntes } : {}) } } }] } }, V2026);
        if (r.collectionUpdate.userErrors.length) throw new Error(r.collectionUpdate.userErrors[0].message);
        ok++; log(`↩️ ${c.title}`);
      } catch (e) { ko++; log(`❌ ${c.title}: ${e.message}`); }
    }
  } else if (d.tarea === 'nombres-web') {
    for (const c of d.equipos) {
      try {
        const r = await gql(`mutation($id:ID!){ metaobjectUpdate(id:$id, metaobject:{ fields:[{ key:"nombre_web", value:"" }] }){ userErrors{ message } } }`, { id: c.id });
        if (r.metaobjectUpdate.userErrors.length) throw new Error(r.metaobjectUpdate.userErrors[0].message);
        ok++;
      } catch (e) { ko++; log(`❌ ${c.name}: ${e.message}`); }
    }
  } else if (d.tarea === 'codigos-es') {
    for (const c of d.campos) {
      try {
        const r = await gql(`mutation($i:ID!,$t:[TranslationInput!]!){ translationsRegister(resourceId:$i, translations:$t){ userErrors{ message } } }`,
          { i: c.id, t: [{ key: 'value', locale: 'es', value: c.antes, translatableContentDigest: crypto.createHash('sha256').update(c.valor).digest('hex') }] });
        if (r.translationsRegister.userErrors.length) throw new Error(r.translationsRegister.userErrors[0].message);
        ok++;
      } catch (e) { ko++; log(`❌ ${e.message}`); }
    }
  } else if (d.tarea === 'titulos-es') {
    for (let i = 0; i < d.fichas.length; i += 10) {
      const lote = d.fichas.slice(i, i + 10);
      const q = lote.map((f, k) => f.antes
        ? `m${k}: translationsRegister(resourceId:"${f.id}", translations:[{ key:"title", locale:"es", value:$t${k}, translatableContentDigest:"${f.digest}" }]){ userErrors{ message } }`
        : `m${k}: translationsRemove(resourceId:"${f.id}", translationKeys:["title"], locales:["es"]){ userErrors{ message } }`).join('\n');
      const usados = lote.map((f, k) => [f, k]).filter(([f]) => f.antes);
      try {
        const r = await gql(`mutation${usados.length ? '(' + usados.map(([, k]) => `$t${k}:String!`).join(', ') + ')' : ''}{ ${q} }`, Object.fromEntries(usados.map(([f, k]) => [`t${k}`, f.antes])));
        lote.forEach((f, k) => { if (r[`m${k}`].userErrors.length) ko++; else ok++; });
      } catch (e) { ko += lote.length; log(`❌ ${e.message}`); }
    }
  } else if (d.tarea === 'titulos') {
    for (let i = 0; i < d.fichas.length; i += 10) {
      const lote = d.fichas.slice(i, i + 10);
      const q = lote.map((f, k) => `m${k}: productUpdate(product:{ id:"${f.id}", title:$t${k} }){ userErrors{ message } }`).join('\n');
      try {
        const r = await gql(`mutation(${lote.map((_, k) => `$t${k}:String!`).join(', ')}){ ${q} }`, Object.fromEntries(lote.map((f, k) => [`t${k}`, f.antes])));
        lote.forEach((f, k) => { if (r[`m${k}`].userErrors.length) { ko++; log(`❌ ${f.antes}`); } else ok++; });
      } catch (e) { ko += lote.length; log(`❌ ${e.message}`); }
    }
  } else if (d.tarea === 'ciudades-lista') {
    for (const c of d.creadas) {
      try {
        const r = await gql(`mutation($id:ID!){ metaobjectDelete(id:$id){ userErrors{ message } } }`, { id: c.id });
        if (r.metaobjectDelete.userErrors.length) throw new Error(r.metaobjectDelete.userErrors[0].message);
        ok++;
      } catch (e) { ko++; log(`❌ ${c.name}: ${e.message}`); }
    }
    for (const c of d.actualizadas) {
      try {
        const a = c.antes;
        const r = await gql(`mutation($id:ID!, $f:[MetaobjectFieldInput!]!){ metaobjectUpdate(id:$id, metaobject:{ fields:$f }){ userErrors{ message } } }`,
          { id: c.id, f: [{ key: 'name', value: a.name }, { key: 'pais', value: a.pais }, { key: 'alias', value: JSON.stringify(a.alias || []) }, { key: 'coleccion', value: a.coleccion || '' }] });
        if (r.metaobjectUpdate.userErrors.length) throw new Error(r.metaobjectUpdate.userErrors[0].message);
        ok++;
      } catch (e) { ko++; log(`❌ ${c.name}: ${e.message}`); }
    }
  } else if (d.tarea === 'competicion-fichas' || d.tarea === 'ciudad-fichas') {
    const clave = d.clave || 'competition';
    const poner = d.campos.filter(c => c.antes), borrar = d.campos.filter(c => !c.antes);
    for (let i = 0; i < poner.length; i += 25) {
      const lote = poner.slice(i, i + 25);
      try {
        const r = await gql(`mutation($m:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$m){ userErrors{ message } } }`,
          { m: lote.map(c => ({ ownerId: c.id, namespace: 'event', key: clave, type: 'metaobject_reference', value: c.antes })) });
        if (r.metafieldsSet.userErrors.length) throw new Error(r.metafieldsSet.userErrors[0].message);
        ok += lote.length;
      } catch (e) { ko += lote.length; log(`❌ ${e.message}`); }
    }
    for (let i = 0; i < borrar.length; i += 25) {
      const lote = borrar.slice(i, i + 25);
      try {
        const r = await gql(`mutation($m:[MetafieldIdentifierInput!]!){ metafieldsDelete(metafields:$m){ userErrors{ message } } }`,
          { m: lote.map(c => ({ ownerId: c.id, namespace: 'event', key: clave })) });
        if (r.metafieldsDelete.userErrors.length) throw new Error(r.metafieldsDelete.userErrors[0].message);
        ok += lote.length;
      } catch (e) { ko += lote.length; log(`❌ ${e.message}`); }
    }
  } else if (d.tarea === 'colecciones') {
    for (const c of d.colecciones) {
      try {
        let cambio;
        if ('sourceCreado' in c) {
          if (!c.sourceCreado) throw new Error('no se guardó el id de la fuente creada; quítala a mano');
          cambio = { sourcesToDelete: [c.sourceCreado] };
        } else {
          if (!c.conditionId) throw new Error('no se guardó el id de la condición; quítala a mano');
          cambio = { sourcesToUpdate: [{ condition: { id: c.sourceId, inclusion: { ...(c.matchTypeAntes ? { matchType: c.matchTypeAntes } : {}), conditionsToDelete: [c.conditionId],
            ...(c.reglasAntes ? { conditionsToCreate: c.reglasAntes.map(r => ({ productTitle: r })) } : {}),
            ...(c.condicionesAntes ? { conditionsToCreate: c.condicionesAntes } : {}) } } }] };
        }
        const r = await gql(`mutation($c:CollectionUpdateInput!){ collectionUpdate(collection:$c){ userErrors{ message } } }`, { c: { id: c.id, ...cambio } }, V2026);
        if (r.collectionUpdate.userErrors.length) throw new Error(r.collectionUpdate.userErrors[0].message);
        ok++; log(`↩️ ${c.title}`);
      } catch (e) { ko++; log(`❌ ${c.title}: ${e.message}`); }
    }
  } else throw new Error('Archivo de deshacer no reconocido');
  resumen(`## Deshacer (${d.tarea})\n\n↩️ ${ok} devueltos · ❌ ${ko} con error\n`);
  if (ko) process.exitCode = 1;
}

try {
  fs.rmSync(path.join(OUT, 'resumen.md'), { force: true });
  if (deshacerArchivo) await deshacer(deshacerArchivo);
  else if (tarea === 'paises') await paises();
  else if (tarea === 'colecciones') await colecciones();
  else if (tarea === 'competicion-fichas') await competicionFichas();
  else if (tarea === 'competicion-colecciones') await competicionColecciones();
  else if (tarea === 'nombres-web') await nombresWeb();
  else if (tarea === 'reglas-titulo') await reglasTitulo();
  else if (tarea === 'plantilla') await plantilla();
  else if (tarea === 'titulos') await titulos();
  else if (tarea === 'titulos-es') await titulosEs();
  else if (tarea === 'codigos-es') await codigosEs();
  else if (tarea === 'colecciones-sin-enlazar') await coleccionesSinEnlazar();
  else if (tarea === 'ciudades-lista') await ciudadesLista();
  else if (tarea === 'ciudad-fichas') await ciudadFichas();
  else if (tarea === 'ciudad-colecciones') await ciudadColecciones();
  else if (tarea === 'ciudades') { if (escribir) throw new Error('La tarea ciudades solo tiene modo prueba (inventario)'); await ciudades(); }
  else if (tarea === 'competiciones') { if (escribir) throw new Error('La tarea competiciones solo tiene modo prueba (inventario)'); await competiciones(); }
  else throw new Error('Indica --tarea paises, colecciones, competiciones, competicion-fichas, competicion-colecciones, ciudades, ciudades-lista, ciudad-fichas o ciudad-colecciones');
} catch (e) {
  resumen(`## ❌ Error\n\n${e.message}\n`);
  console.error(e);
  process.exit(1);
}
