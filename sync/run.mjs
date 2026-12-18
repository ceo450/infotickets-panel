// Sincronización de proveedores · Bloque 5.
// Por defecto MODO PRUEBA (no escribe nada en Shopify). Con --escribir aplica los cambios (paso 5).
//
//   node run.mjs --proveedor fta                 lee el catálogo (API de Impact) y deja el informe
//   node run.mjs --proveedor fta --escribir      además escribe en Shopify (tope: --max 50)
//   node run.mjs --deshacer informe/deshacer.json   deshace una ejecución
//   node run.mjs --proveedor fta --xml f.xml     lee un archivo XML local
//   node run.mjs ... --diagnostico               enseña qué campos trae el XML y cómo se leen
//   node run.mjs ... --datos carpeta             usa participantes/fichas/suppliers de JSON (pruebas sin Shopify)
//
// Deja el informe en sync/informe/: informe.json, informe.csv y resumen.md.

import { LANZADO } from './lanzamiento.mjs';
import { cargarPermitidos } from './lib/paises.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as shopify from './lib/shopify.mjs';
import { plan, resumen, ORDEN, VENTANA_DIAS } from './lib/match.mjs';
import * as fta from './suppliers/fta.mjs';
import * as impact from './suppliers/impact.mjs';
import { preparar, aplicar, revertir } from './lib/escritura.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (n, d = '') => { const i = args.indexOf('--' + n); return i < 0 ? d : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };

const PROVEEDORES = { fta: { handle: 'fta-tickets', lector: fta, env: 'FTA_CATALOG_URL', impact: /football\s*tickets|\bfta\b/i } };
const proveedor = opt('proveedor', 'fta');
const P = PROVEEDORES[proveedor];
if (!P) { console.error(`Proveedor desconocido: ${proveedor}. Disponibles: ${Object.keys(PROVEEDORES).join(', ')}`); process.exit(1); }

async function usdToEur() {
  if (process.env.FX_USD_EUR) return { rate: +process.env.FX_USD_EUR, fuente: 'variable FX_USD_EUR' };
  try {
    const r = await fetch('https://api.frankfurter.app/latest?from=USD&to=EUR');
    const d = await r.json();
    if (d?.rates?.EUR) return { rate: d.rates.EUR, fuente: `BCE vía frankfurter.app (${d.date})` };
  } catch {}
  return { rate: null, fuente: 'sin cambio USD→EUR (los precios en USD quedan vacíos)' };
}

const sinVacios = o => o && Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v != null && !(Array.isArray(v) && !v.length)));

// Devuelve los artículos del catálogo ya aplanados ({ clave: valor }).
async function leerCatalogo() {
  const xml = opt('xml');
  if (xml && typeof xml === 'string') return { items: P.lector.parseXml(fs.readFileSync(xml, 'utf8')), origen: path.basename(xml) };
  if (P.impact && impact.hasCredentials()) {
    const { all, chosen } = await impact.pickCatalogs(P.impact);
    if (!chosen.length) throw new Error(`No encuentro catálogos del proveedor en Impact. Catálogos visibles: ${all.map(c => `${c.id} ${c.name}`).join(' · ') || 'ninguno'}`);
    const items = [], raw = [];
    for (const c of chosen) {
      // Primero el archivo CUSTOM (trae fecha y equipos); si no hay, la lista de artículos (sin esos datos).
      let custom = null;
      try { custom = await impact.customXml(c.id); } catch (e) { custom = { xml: null, error: e.message }; }
      if (custom?.xml) {
        const its = P.lector.parseXml(custom.xml);
        raw.push({ catalogo: `${c.id} ${c.name}`, fuente: 'archivo CUSTOM', archivo: custom.file, articulos: its.length, ejemplo: sinVacios(its[0]) });
        its.forEach(it => items.push({ ...it, catalogo: c.id }));
      } else {
        const its = await impact.catalogItems(c.id);
        raw.push({ catalogo: `${c.id} ${c.name}`, fuente: 'lista de artículos (sin fecha ni equipos)', archivos_vistos: custom?.raw ?? null, error_archivos: custom?.error, articulos: its.length, ejemplo: sinVacios(its[0]) });
        its.forEach(it => items.push({ ...P.lector.flat(it), catalogo: c.id }));
      }
    }
    return { items, origen: `API de Impact, catálogos ${chosen.map(c => `${c.id} (${c.name})`).join(', ')}`, impact: { visibles: all.map(c => ({ id: c.id, nombre: c.name, campana: c.campaign, articulos: c.items })), leidos: raw } };
  }
  const url = process.env[P.env];
  if (!url) throw new Error(`Falta el catálogo: pon los secretos IMPACT_ACCOUNT_SID e IMPACT_AUTH_TOKEN, o --xml archivo.xml`);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`No se pudo descargar el catálogo (HTTP ${r.status})`);
  return { items: P.lector.parseXml(await r.text()), origen: 'enlace del catálogo (secreto)' };
}

async function datosTienda() {
  const dir = opt('datos');
  if (dir && typeof dir === 'string') {
    const j = f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    return { participants: j('participants.json'), products: j('products.json'), suppliers: j('suppliers.json'), rechazadas: new Set() };
  }
  const log = what => n => process.stdout.write(`\r  ${what}: ${n}   `);
  const suppliers = await shopify.loadSuppliers();
  await cargarPermitidos(shopify.gql); // países del desplegable de Shopify (14 dic)
  const participants = await shopify.loadParticipants(log('participantes')); console.log();
  const products = await shopify.loadProducts(log('fichas')); console.log();
  const rechazadas = await shopify.loadRechazadas();
  return { participants, products, suppliers, rechazadas };
}

const csvCell = v => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

function escribirInforme(meta, rows) {
  const out = path.join(DIR, 'informe');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'informe.json'), JSON.stringify({ ...meta, filas: rows }, null, 2));

  const cab = ['accion', 'motivo', 'evento_id', 'evento', 'fecha', 'hora', 'local_proveedor', 'visitante_proveedor', 'local', 'visitante', 'precio_eur', 'ficha', 'ficha_estado', 'sku', 'cambios', 'sku_propuesto', 'titulo_propuesto', 'fecha_por_confirmar'];
  const lines = [cab.join(',')];
  for (const r of rows) {
    const e = r.evento || {}, f = r.ficha || r.fichas?.[0] || {};
    lines.push([r.accion, r.motivo, e.id, e.name, e.date, e.time, e.home, e.away, r.local, r.visitante, e.price,
      f.title, f.status, f.sku, (r.cambios || []).map(c => `${c.campo}: ${c.antes} → ${c.despues}`).join(' | '),
      r.propuesta?.sku, r.propuesta?.title, r.fechaPorConfirmar ? 'sí' : ''].map(csvCell).join(','));
  }
  fs.writeFileSync(path.join(out, 'informe.csv'), '﻿' + lines.join('\n'));

  const c = resumen(rows);
  const TXT = { crear: 'Crear ficha nueva', enriquecer: 'Añadir el proveedor a una ficha', actualizar: 'Actualizar precio, enlace o fecha', quitar: 'Quitar el proveedor (ya no está en su catálogo)', revisar: 'Revisar (Miquel)', candidato: 'Candidatos (no cumplen la regla)', 'sin cambios': 'Sin cambios', fuera: 'Fuera (no fútbol o ya jugado)' };
  let md = `## Sincronización ${meta.proveedor} · ${meta.escribir ? 'MODO ESCRIBIR' : 'modo prueba'}\n\n${meta.escribir ? 'Cambios aplicados en Shopify: ver «Escritura» al final.' : 'No se ha cambiado nada en Shopify.'}\n\n`;
  md += `- Catálogo: ${meta.origen} · ${meta.eventos} eventos (${meta.futbol} de fútbol)\n- Tienda: ${meta.fichas} fichas activas o en borrador · ${meta.participantes} participantes\n- Cambio USD→EUR: ${meta.cambio}\n- Fecha de hoy: ${meta.hoy} · margen para cambio de fecha: ±${meta.ventana} días\n`;
  if (meta.avisos.length) md += `\n**Avisos**\n${meta.avisos.map(a => `- ${a}`).join('\n')}\n`;
  md += `\n| Acción | Eventos |\n|---|---|\n${ORDEN.map(a => `| ${TXT[a]} | ${c[a] || 0} |`).join('\n')}\n`;
  for (const a of ['crear', 'enriquecer', 'actualizar', 'quitar', 'revisar', 'candidato']) {
    const rs = rows.filter(r => r.accion === a);
    if (!rs.length) continue;
    md += `\n### ${TXT[a]} (${rs.length})\n\n| Evento | Fecha | Ficha / propuesta | Detalle |\n|---|---|---|---|\n`;
    for (const r of rs.slice(0, 60)) {
      const e = r.evento || {};
      const f = r.ficha ? `${r.ficha.title}${r.ficha.status === 'DRAFT' ? ' (borrador)' : ''}` : r.propuesta ? `${r.propuesta.title} · ${r.propuesta.sku}` : (r.fichas || []).map(x => x.title).join(', ');
      const det = [r.motivo, r.fechaPorConfirmar && 'fecha por confirmar en FTA', ...(r.cambios || []).filter(x => !/_url$/.test(x.campo) && !(x.campo === 'fecha' && /^cambio de fecha/.test(r.motivo))).map(x => `${x.campo}: ${x.antes || '—'} → ${x.despues}`)].filter(Boolean).join(' · ');
      md += `| ${(e.name || '—').replace(/\|/g, '/')} | ${e.date || ''} | ${String(f).replace(/\|/g, '/')} | ${det.replace(/\|/g, '/')} |\n`;
    }
    if (rs.length > 60) md += `\n…y ${rs.length - 60} más (ver informe.csv)\n`;
  }
  fs.writeFileSync(path.join(out, 'resumen.md'), md);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  return { md, c };
}

async function deshacer(archivo) {
  const d = JSON.parse(fs.readFileSync(archivo, 'utf8'));
  console.log(`Deshaciendo la ejecución del ${d.fecha}: ${d.campos?.length || 0} fichas cambiadas y ${d.creadas?.length || 0} creadas`);
  const r = await revertir(d, { gql: shopify.gql, log: console.log });
  const md = `## ↩️ Deshacer sincronización del ${d.fecha}\n\n- Fichas devueltas o borradores borrados: ${r.ok}\n- Errores: ${r.ko}\n`;
  console.log(md);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  if (r.ko) process.exitCode = 1;
}

function escribirResultado(res, prep) {
  const out = path.join(DIR, 'informe');
  fs.writeFileSync(path.join(out, 'deshacer.json'), JSON.stringify(res.deshacer, null, 2));
  fs.writeFileSync(path.join(out, 'escritura.json'), JSON.stringify({ hechas: res.hechas, errores: res.errores, avisos: prep.avisos, pendientes: prep.pendientes }, null, 2));
  const n = a => res.hechas.filter(h => h.accion === a).length;
  let md = `\n## Escritura en Shopify\n\n| Qué | Fichas |\n|---|---|\n| Precio, enlace o fecha actualizados | ${n('actualizar')} |\n| Proveedor añadido | ${n('enriquecer')} |\n| Proveedor quitado | ${n('quitar')} |\n| Solo estadio, ciudad o país rellenados | ${n('rellenar')} |\n| Fichas nuevas en borrador (aprobar en el panel) | ${n('crear')} |\n| Errores | ${res.errores.length} |\n`;
  if (prep.avisos.length) md += `\n**Avisos**\n${prep.avisos.map(a => `- ${a}`).join('\n')}\n`;
  if (res.errores.length) md += `\n**Errores**\n${res.errores.map(e => `- ${e.accion} · ${e.ficha}: ${e.error}`).join('\n')}\n`;
  const nuevas = res.hechas.filter(h => h.accion === 'crear');
  if (nuevas.length) md += `\n**Pendientes de aprobar** (pestaña ✅ Aprobar del panel)\n${nuevas.map(h => `- ${h.ficha} · ${h.sku}`).join('\n')}\n`;
  md += `\nPara deshacer esta ejecución: Actions → Sincronización de proveedores → Run workflow → modo «deshacer» con el número de esta ejecución (${process.env.GITHUB_RUN_ID || 'local'}).\n`;
  fs.appendFileSync(path.join(out, 'resumen.md'), md);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  console.log(md);
  if (res.errores.length) process.exitCode = 1;
}

(async () => {
  const des = opt('deshacer');
  if (des) return deshacer(typeof des === 'string' ? des : path.join(DIR, 'deshacer', 'deshacer.json'));
  const cat = await leerCatalogo();
  const fx = await usdToEur();
  const items = cat.items;
  let events = P.lector.dedupeById(P.lector.toEvents(items, { usdToEur: fx.rate }));
  // Fecha: si el catálogo no la trae (API de Impact), se lee de la página del evento.
  const sinFechaCat = events.filter(e => e.category === 'football' && !e.date);
  if (sinFechaCat.length && P.lector.fechaDesdePagina) {
    process.stdout.write(`  Leyendo la fecha de ${sinFechaCat.length} páginas de evento… `);
    for (let i = 0; i < sinFechaCat.length; i += 4) {
      await Promise.all(sinFechaCat.slice(i, i + 4).map(async e => {
        const f = await P.lector.fechaDesdePagina(e.url, e);
        if (f.competicion) e.competicion = f.competicion;
        if (f.date) { e.date = f.date; e.porConfirmar = f.porConfirmar; e.fechaDePagina = true; } else e.fechaError = f.error;
      }));
    }
    console.log('hecho');
  }
  events = P.lector.mergeDuplicates(events);

  if (opt('diagnostico')) {
    const d = { origen: cat.origen, ...P.lector.diagnostico(items, events), ...(cat.impact ? { catalogos_leidos: cat.impact.leidos.map(x => `${x.catalogo}: ${x.articulos} (${x.fuente})`) } : {}) };
    const txt = JSON.stringify(d, null, 2);
    console.log(txt);
    fs.mkdirSync(path.join(DIR, 'informe'), { recursive: true });
    fs.writeFileSync(path.join(DIR, 'informe', 'diagnostico.json'), txt);
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Diagnóstico del catálogo\n\n\`\`\`json\n${txt.slice(0, 60000)}\n\`\`\`\n`);
    return;
  }

  const { participants, products, suppliers, rechazadas } = await datosTienda();
  const supplier = suppliers.find(s => s.handle === P.handle);
  if (!supplier) throw new Error(`No encuentro el Supplier "${P.handle}" en Shopify`);

  const avisos = [];
  const futbol = events.filter(e => e.category === 'football');
  const sinId = events.filter(e => !e.id).length;
  const sinFecha = futbol.filter(e => !e.date).length + events.filter(e => !e.date && e.category !== 'football').length;
  if (!futbol.length && events.length) avisos.push('Ningún evento sale como fútbol: el catálogo no trae categoría ni equipos (¿se ha leído la lista de artículos en vez del archivo CUSTOM?)');
  const fallos = futbol.filter(e => e.fechaError).length;
  if (fallos) avisos.push(`${fallos} partidos sin fecha: no se pudo leer de la página del evento (van a revisar)`);
  if (futbol.some(e => e.fechaDePagina)) avisos.push(`Fechas leídas de la web de FTA en ${futbol.filter(e => e.fechaDePagina).length} partidos (la API de Impact no las da)`);
  if (sinId) avisos.push(`${sinId} eventos sin ID: revisar con --diagnostico qué campo es el ID`);
  if (futbol.some(e => e.currency === 'USD') && !fx.rate) avisos.push('No hay cambio USD→EUR: los precios no se han convertido');
  const catalogoCompleto = futbol.length > 0 && !sinId;
  if (!catalogoCompleto) avisos.push('El catálogo no parece completo: no se proponen bajas de proveedor (acción "quitar")');

  const hoy = opt('hoy', new Date().toISOString().slice(0, 10));
  const escribir = !!opt('escribir');
  const rows = plan(events, { supplier, products, participants, today: hoy, catalogoCompleto, rechazadas });
  const meta = { escribir, proveedor: supplier.name, origen: cat.origen, eventos: events.length, futbol: futbol.length, fichas: products.length, participantes: participants.length, cambio: fx.rate ? `${fx.rate} (${fx.fuente})` : fx.fuente, hoy, ventana: VENTANA_DIAS, avisos, generado: new Date().toISOString() };
  const { md } = escribirInforme(meta, rows);
  console.log(md);

  if (escribir) {
    if (opt('datos')) throw new Error('--escribir no se puede usar con --datos (datos simulados)');
    const competiciones = await shopify.loadCompetitions();
    const ciudades = await shopify.loadCities();
    const prep = preparar(rows, { supplier, products, participants, competiciones, ciudades, lanzado: LANZADO, max: +opt('max', 50) || 50 });
    console.log(`Escribiendo ${prep.ops.length} cambios en Shopify…`);
    const res = await aplicar(prep.ops, { gql: shopify.gql, log: console.log });
    escribirResultado(res, prep);
  }
})().catch(e => {
  console.error('❌ ' + e.message);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## ❌ Error en la sincronización\n\n${e.message}\n`);
  process.exit(1);
});
