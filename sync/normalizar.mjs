// Bloque 6 (lanzamiento): normalizar datos antes de publicar la plantilla nueva.
//
//   node normalizar.mjs --tarea paises                     prueba: informe de qué cambiaría (no toca nada)
//   node normalizar.mjs --tarea paises --escribir          aplica (custom.country a código ISO)
//   node normalizar.mjs --tarea colecciones                prueba
//   node normalizar.mjs --tarea colecciones --escribir     añade la regla de participantes a las colecciones de equipo
//   node normalizar.mjs --tarea ciudades                   inventario de ciudades (solo prueba, no cambia nada)
//   node normalizar.mjs --deshacer informe/deshacer.json   devuelve lo cambiado por una ejecución "escribir"
//   --max N   tope de cambios (por defecto, sin tope)
//
// Deja en sync/informe/: informe.json, informe.csv, resumen.md y, si escribe, deshacer.json.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gql, loadParticipants } from './lib/shopify.mjs';
import { cargarPermitidos } from './lib/paises.mjs';
import { inventarioCiudades } from './lib/ciudades.mjs';
import { planPaises, planColecciones, condicionParticipantes, TIPO_PARTICIPANTES, inventarioCompeticiones, planCompeticionFichas, planColeccionesCompeticion, condicionCompeticion, TIPO_COMPETICION } from './lib/normalizar.mjs';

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
async function ciudades() {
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
  const { filas, porCiudad, coleccionesSueltas } = inventarioCiudades(products, cols);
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
  } else if (d.tarea === 'competicion-fichas') {
    const poner = d.campos.filter(c => c.antes), borrar = d.campos.filter(c => !c.antes);
    for (let i = 0; i < poner.length; i += 25) {
      const lote = poner.slice(i, i + 25);
      try {
        const r = await gql(`mutation($m:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$m){ userErrors{ message } } }`,
          { m: lote.map(c => ({ ownerId: c.id, namespace: 'event', key: 'competition', type: 'metaobject_reference', value: c.antes })) });
        if (r.metafieldsSet.userErrors.length) throw new Error(r.metafieldsSet.userErrors[0].message);
        ok += lote.length;
      } catch (e) { ko += lote.length; log(`❌ ${e.message}`); }
    }
    for (let i = 0; i < borrar.length; i += 25) {
      const lote = borrar.slice(i, i + 25);
      try {
        const r = await gql(`mutation($m:[MetafieldIdentifierInput!]!){ metafieldsDelete(metafields:$m){ userErrors{ message } } }`,
          { m: lote.map(c => ({ ownerId: c.id, namespace: 'event', key: 'competition' })) });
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
            ...(c.reglasAntes ? { conditionsToCreate: c.reglasAntes.map(r => ({ productTitle: r })) } : {}) } } }] };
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
  else if (tarea === 'ciudades') { if (escribir) throw new Error('La tarea ciudades solo tiene modo prueba (inventario)'); await ciudades(); }
  else if (tarea === 'competiciones') { if (escribir) throw new Error('La tarea competiciones solo tiene modo prueba (inventario)'); await competiciones(); }
  else throw new Error('Indica --tarea paises, colecciones, competiciones, competicion-fichas, competicion-colecciones o ciudades');
} catch (e) {
  resumen(`## ❌ Error\n\n${e.message}\n`);
  console.error(e);
  process.exit(1);
}
