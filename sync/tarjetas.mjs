// Bloque 4 (21 dic): tarjeta de entrada como imagen del producto.
//
//   node tarjetas.mjs                          prueba: informe de qué fichas necesitan tarjeta y muestras en informe/muestras
//   node tarjetas.mjs --escribir               dibuja y sube las tarjetas (cuadrada en posición 0, horizontal en 1)
//   node tarjetas.mjs --fichas a,b,c           solo esas fichas (handles), p. ej. para el lote de prueba
//   node tarjetas.mjs --max 300                tope de fichas por ejecución
//   node tarjetas.mjs --solo-cambios           solo rehace las que ya tienen tarjeta y han cambiado (no crea nuevas)
//   node tarjetas.mjs --deshacer informe/deshacer.json
//
// Qué fichas: activas y en borrador con equipos (event.participants). Una ficha se (re)genera cuando la
// huella de lo que sale en la tarjeta (event.tarjeta) no coincide: así se crean las de las fichas nuevas
// y se rehacen si cambian la fecha, la hora, los equipos, sus colores, el estadio o la competición.
// Las tarjetas viejas de la ficha se borran al poner las nuevas (se reconocen por «-entrada-» en el nombre del archivo).
// Deshacer quita las tarjetas nuevas; si la ficha tenía una anterior, no vuelve (se rehace con «escribir»).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gql } from './lib/shopify.mjs';
import { datosTarjeta, FORMATOS, nombreArchivo, esTarjeta } from './lib/tarjetas.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(DIR, 'informe');
const args = process.argv.slice(2);
const arg = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const escribir = args.includes('--escribir');
const deshacerArchivo = arg('--deshacer');
const max = Number(arg('--max')) || Infinity;
const soloFichas = (arg('--fichas') || '').split(/[\s,]+/).map(s => s.trim().replace(/^.*\/products\//, '').replace(/[?#].*$/, '')).filter(Boolean);
const muestras = Number(arg('--muestras') || 12);
const soloCambios = args.includes('--solo-cambios'); // solo rehacer las que ya tienen tarjeta (mientras no se hayan hecho todas)
const log = (...a) => console.log(...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const resumen = md => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.appendFileSync(path.join(OUT, 'resumen.md'), md);
  console.log('\n===== RESUMEN =====\n' + md);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
};
const guardar = (nombre, datos) => { fs.mkdirSync(path.dirname(path.join(OUT, nombre)), { recursive: true }); fs.writeFileSync(path.join(OUT, nombre), typeof datos === 'string' || Buffer.isBuffer(datos) ? datos : JSON.stringify(datos, null, 2)); };
const csv = (cab, filas) => '\uFEFF' + [cab, ...filas].map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');

const CAMPOS_PRODUCTO = `id handle title status
  pa: metafield(namespace:"event", key:"participants"){ references(first:2){ nodes{ ... on Metaobject{ id handle
    name: field(key:"name"){ value } nombre_web: field(key:"nombre_web"){ value } codigo: field(key:"codigo"){ value }
    color: field(key:"color"){ value } color_secundario: field(key:"color_secundario"){ value } } } } }
  compe: metafield(namespace:"event", key:"competition"){ reference{ ... on Metaobject{ name: field(key:"name"){ value } } } }
  dt: metafield(namespace:"my_fields", key:"date_and_time"){ value }
  est: metafield(namespace:"custom", key:"estadio"){ value }
  ubi: metafield(namespace:"custom", key:"ubicacion"){ value }
  tj: metafield(namespace:"event", key:"tarjeta"){ value }
  media(first:30){ nodes{ id alt mediaContentType ... on MediaImage{ image{ url } } } }`;

const aFicha = n => ({
  id: n.id, handle: n.handle, title: n.title, status: n.status,
  participants: (n.pa?.references?.nodes || []).map(m => ({ id: m.id, handle: m.handle, name: m.name?.value, nombre_web: m.nombre_web?.value, codigo: m.codigo?.value || m.handle, color: m.color?.value, color_secundario: m.color_secundario?.value })),
  competition: n.compe?.reference?.name?.value || '',
  date: n.dt?.value || '', estadio: n.est?.value || '', ubicacion: n.ubi?.value || '',
  hashActual: n.tj?.value || '',
  media: (n.media?.nodes || []).map(m => ({ id: m.id, alt: m.alt, url: m.image?.url || '' })),
});

async function cargarFichas() {
  if (soloFichas.length) {
    const out = [];
    for (const h of soloFichas) {
      const d = await gql(`query($h:String!){ productByIdentifier(identifier:{ handle:$h }){ ${CAMPOS_PRODUCTO} } }`, { h });
      if (d.productByIdentifier) out.push(aFicha(d.productByIdentifier)); else log(`⚠️ no existe la ficha ${h}`);
    }
    return out;
  }
  const out = []; let after = null;
  do {
    const d = await gql(`query($a:String){ products(first:40, after:$a, query:"status:active OR status:draft"){ pageInfo{ hasNextPage endCursor } nodes{ ${CAMPOS_PRODUCTO} } } }`, { a: after });
    out.push(...d.products.nodes.map(aFicha));
    after = d.products.pageInfo.hasNextPage ? d.products.pageInfo.endCursor : null;
    if (out.length % 400 < 40) log(`… ${out.length} fichas leídas`);
  } while (after);
  return out.filter(f => f.participants.length);
}

async function permisos() {
  try {
    const d = await gql(`{ currentAppInstallation{ accessScopes{ handle } } }`);
    return d.currentAppInstallation.accessScopes.map(s => s.handle);
  } catch { return null; }
}

// ---------- subir ----------
async function subirArchivo(buffer, filename) {
  const d = await gql(`mutation($i:[StagedUploadInput!]!){ stagedUploadsCreate(input:$i){ stagedTargets{ url resourceUrl parameters{ name value } } userErrors{ message } } }`,
    { i: [{ resource: 'PRODUCT_IMAGE', filename, mimeType: 'image/jpeg', httpMethod: 'POST', fileSize: String(buffer.length) }] });
  const e = d.stagedUploadsCreate.userErrors; if (e.length) throw new Error(e.map(x => x.message).join('; '));
  const t = d.stagedUploadsCreate.stagedTargets[0];
  const form = new FormData();
  for (const p of t.parameters) form.append(p.name, p.value);
  form.append('file', new Blob([buffer], { type: 'image/jpeg' }), filename);
  for (let i = 1; ; i++) {
    const r = await fetch(t.url, { method: 'POST', body: form });
    if (r.ok || r.status === 201 || r.status === 204) return t.resourceUrl;
    if (i >= 3) throw new Error(`subida HTTP ${r.status}`);
    await sleep(2000 * i);
  }
}

async function ponerTarjetas(f, d, imgs) {
  const antes = new Set(f.media.map(m => m.id));
  const viejas = f.media.filter(m => esTarjeta(m.url)).map(m => m.id);
  const fuentes = {};
  for (const formato of ['cuadrada', 'horizontal']) fuentes[formato] = await subirArchivo(imgs[formato], nombreArchivo(f.handle, formato));
  const alt = { cuadrada: d.alt, horizontal: `${d.alt} (wide)` };
  const r = await gql(`mutation($p:ProductUpdateInput!, $m:[CreateMediaInput!]){ productUpdate(product:$p, media:$m){ product{ media(first:50){ nodes{ id alt } } } userErrors{ field message } } }`,
    { p: { id: f.id }, m: ['cuadrada', 'horizontal'].map(k => ({ originalSource: fuentes[k], alt: alt[k], mediaContentType: 'IMAGE' })) });
  const e = r.productUpdate.userErrors; if (e.length) throw new Error(e.map(x => x.message).join('; '));
  const nuevas = r.productUpdate.product.media.nodes.filter(m => !antes.has(m.id));
  const id = k => nuevas.find(m => m.alt === alt[k])?.id;
  const nuevosIds = { cuadrada: id('cuadrada'), horizontal: id('horizontal') };
  if (!nuevosIds.cuadrada || !nuevosIds.horizontal) throw new Error('Shopify no ha devuelto las imágenes nuevas');
  if (viejas.length) {
    const q = await gql(`mutation($p:ID!, $m:[ID!]!){ productDeleteMedia(productId:$p, mediaIds:$m){ mediaUserErrors{ message } } }`, { p: f.id, m: viejas });
    if (q.productDeleteMedia.mediaUserErrors.length) log(`⚠️ ${f.handle}: no se han podido quitar las tarjetas viejas: ${q.productDeleteMedia.mediaUserErrors.map(x => x.message).join('; ')}`);
  }
  const o = await gql(`mutation($id:ID!, $m:[MoveInput!]!){ productReorderMedia(id:$id, moves:$m){ mediaUserErrors{ message } } }`,
    { id: f.id, m: [{ id: nuevosIds.cuadrada, newPosition: '0' }, { id: nuevosIds.horizontal, newPosition: '1' }] });
  if (o.productReorderMedia.mediaUserErrors.length) log(`⚠️ ${f.handle}: orden: ${o.productReorderMedia.mediaUserErrors.map(x => x.message).join('; ')}`);
  const h = await gql(`mutation($m:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$m){ userErrors{ message } } }`,
    { m: [{ ownerId: f.id, namespace: 'event', key: 'tarjeta', type: 'single_line_text_field', value: d.hash }] });
  if (h.metafieldsSet.userErrors.length) log(`⚠️ ${f.handle}: huella: ${h.metafieldsSet.userErrors.map(x => x.message).join('; ')}`);
  return { id: f.id, handle: f.handle, nuevas: [nuevosIds.cuadrada, nuevosIds.horizontal], quitadas: viejas, hashAntes: f.hashActual };
}

// ---------- tarea ----------
async function tarjetas() {
  const scopes = await permisos();
  const fichas = await cargarFichas();
  const filas = fichas.map(f => {
    const d = datosTarjeta(f);
    const accion = d.falta.includes('equipos') || d.falta.includes('fecha') ? 'falta dato' : f.hashActual === d.hash && !soloFichas.length ? 'al día' : f.hashActual ? 'regenerar' : 'crear';
    return { f, d, accion };
  });
  const n = a => filas.filter(x => x.accion === a).length;
  const hacer = filas.filter(x => x.accion === 'regenerar' || (x.accion === 'crear' && !soloCambios)).slice(0, max);

  // equipos sin color (salen con la bolita gris), con cuántas fichas
  const sinColor = new Map();
  for (const x of filas) for (const nombre of x.d.sinColor) sinColor.set(nombre, (sinColor.get(nombre) || 0) + 1);
  const sinColorLista = [...sinColor.entries()].sort((a, b) => b[1] - a[1]);
  // lista completa en el registro (código, nombre, fichas), para preparar los colores
  const codigoDe = new Map(fichas.flatMap(f => f.participants.map(p => [(p.nombre_web || p.name || '').trim(), `${(p.codigo || '').toUpperCase()}|${p.name || ''}|${p.color_secundario || ''}`])));
  log('\n===== SIN COLOR =====\n' + sinColorLista.map(([k, v]) => `${codigoDe.get(k) || ''}|${k}|${v}`).join('\n') + '\n===== FIN SIN COLOR =====');
  const sinEstadio = filas.filter(x => x.d.falta.includes('estadio'));

  guardar('informe.csv', csv(['Ficha', 'Handle', 'Estado', 'Acción', 'Falta', 'Equipos sin color', 'Texto alternativo', 'ID'],
    filas.map(x => [x.f.title, x.f.handle, x.f.status, x.accion, x.d.falta.join(' · '), x.d.sinColor.join(' · '), x.d.alt, x.f.id])));

  let md = `## Tarjetas de entrada (${escribir ? 'ESCRIBIR' : 'prueba'})\n\n`;
  md += `Fichas con equipos: **${fichas.length}** · crear **${n('crear')}** · regenerar **${n('regenerar')}** · al día **${n('al día')}** · falta fecha o equipos **${n('falta dato')}**`;
  md += escribir ? ` · en esta ejecución **${hacer.length}**\n\n` : '\n\n';
  if (scopes) {
    md += scopes.includes('write_products') ? `Permisos de la app: OK (write_products)\n\n` : `⚠️ **A la app del panel le falta el permiso write_products**\n\n`;
  }
  md += `### Equipos sin color (bolita gris): ${sinColorLista.length}\n\n` + (sinColorLista.length ? '| Equipo | Fichas |\n|---|---|\n' + sinColorLista.slice(0, 60).map(([k, v]) => `| ${k} | ${v} |`).join('\n') + (sinColorLista.length > 60 ? `\n| … y ${sinColorLista.length - 60} más (ver informe.csv) | |` : '') + '\n\n' : 'Ninguno.\n\n');
  md += `### Fichas sin estadio: ${sinEstadio.length}\n\n` + sinEstadio.slice(0, 20).map(x => `- ${x.f.title} (${x.f.handle})`).join('\n') + '\n\n';
  const raras = filas.filter(x => x.accion === 'falta dato');
  if (raras.length) md += `### Sin fecha o sin equipos (no se hace tarjeta)\n\n` + raras.slice(0, 30).map(x => `- ${x.f.title}: falta ${x.d.falta.join(', ')}`).join('\n') + '\n\n';

  const { abrirDibujo } = await import('./lib/dibujo.mjs');
  const dib = await abrirDibujo();
  try {
    if (!escribir) {
      // muestras: las fichas pedidas o una mezcla variada (equipos sin color, nombres largos, finales…)
      const pool = hacer.length ? hacer : filas.filter(x => x.accion !== 'falta dato');
      const variadas = soloFichas.length ? pool : [
        ...pool.filter(x => !x.d.away).slice(0, 2), ...pool.filter(x => x.d.sinColor.length).slice(0, 2),
        ...[...pool].sort((a, b) => (b.d.home.name + (b.d.away?.name || '')).length - (a.d.home.name + (a.d.away?.name || '')).length).slice(0, 2),
        ...pool,
      ];
      const vistas = [...new Map(variadas.map(x => [x.f.handle, x])).values()].slice(0, muestras);
      for (const x of vistas) for (const formato of Object.keys(FORMATOS)) guardar(`muestras/${nombreArchivo(x.f.handle, formato)}`, await dib.dibujar(x.d, formato));
      md += `Muestras dibujadas: ${vistas.length} fichas (en el informe, carpeta muestras).\n\n_Modo prueba: no se ha cambiado nada._\n`;
      guardar('informe.json', { escribir, fichas: fichas.length, filas: filas.map(x => ({ handle: x.f.handle, accion: x.accion, falta: x.d.falta, sinColor: x.d.sinColor, alt: x.d.alt, hash: x.d.hash })) });
      resumen(md); return;
    }
    const deshacer = { tarea: 'tarjetas', fecha: new Date().toISOString(), fichas: [] };
    let ok = 0; const errores = [];
    for (const [i, x] of hacer.entries()) {
      try {
        const imgs = { cuadrada: await dib.dibujar(x.d, 'cuadrada'), horizontal: await dib.dibujar(x.d, 'horizontal') };
        deshacer.fichas.push(await ponerTarjetas(x.f, x.d, imgs));
        ok++;
      } catch (e) { errores.push(`${x.f.handle}: ${e.message}`); log(`❌ ${x.f.handle}: ${e.message}`); }
      if ((i + 1) % 25 === 0) { log(`… ${i + 1}/${hacer.length}`); guardar('deshacer.json', deshacer); }
    }
    guardar('deshacer.json', deshacer);
    md += `**Hecho:** ${ok} fichas con tarjeta nueva · errores ${errores.length}\n\n` + errores.slice(0, 30).map(e => `- ${e}`).join('\n') + '\n';
    resumen(md);
  } finally { await dib.cerrar(); }
}

// ---------- deshacer ----------
async function deshacer(archivo) {
  const d = JSON.parse(fs.readFileSync(archivo, 'utf8'));
  let ok = 0, ko = 0;
  for (const f of d.fichas) {
    try {
      // quitar las tarjetas nuevas de la ficha y borrarlas; devolver las viejas
      await gql(`mutation($p:ID!, $m:[ID!]!){ productDeleteMedia(productId:$p, mediaIds:$m){ mediaUserErrors{ message } } }`, { p: f.id, m: f.nuevas });
      if (f.hashAntes) await gql(`mutation($m:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$m){ userErrors{ message } } }`, { m: [{ ownerId: f.id, namespace: 'event', key: 'tarjeta', type: 'single_line_text_field', value: f.hashAntes }] });
      else await gql(`mutation($m:[MetafieldIdentifierInput!]!){ metafieldsDelete(metafields:$m){ userErrors{ message } } }`, { m: [{ ownerId: f.id, namespace: 'event', key: 'tarjeta' }] });
      ok++;
    } catch (e) { ko++; log(`❌ ${f.handle}: ${e.message}`); }
  }
  resumen(`## Deshacer tarjetas\n\nFichas devueltas: **${ok}** · errores ${ko}\n`);
}

if (deshacerArchivo) await deshacer(deshacerArchivo);
else await tarjetas();
