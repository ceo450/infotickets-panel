// Sincronización de proveedores · Bloque 5 · MODO PRUEBA (no escribe nada en Shopify).
//
//   node run.mjs --proveedor fta                 lee el catálogo desde FTA_CATALOG_URL
//   node run.mjs --proveedor fta --xml f.xml     lee un archivo XML local
//   node run.mjs ... --diagnostico               enseña qué campos trae el XML y cómo se leen
//   node run.mjs ... --datos carpeta             usa participantes/fichas/suppliers de JSON (pruebas sin Shopify)
//
// Deja el informe en sync/informe/: informe.json, informe.csv y resumen.md.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as shopify from './lib/shopify.mjs';
import { plan, resumen, ORDEN, VENTANA_DIAS } from './lib/match.mjs';
import * as fta from './suppliers/fta.mjs';
import * as impact from './suppliers/impact.mjs';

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
    return { participants: j('participants.json'), products: j('products.json'), suppliers: j('suppliers.json') };
  }
  const log = what => n => process.stdout.write(`\r  ${what}: ${n}   `);
  const suppliers = await shopify.loadSuppliers();
  const participants = await shopify.loadParticipants(log('participantes')); console.log();
  const products = await shopify.loadProducts(log('fichas')); console.log();
  return { participants, products, suppliers };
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
  let md = `## Sincronización ${meta.proveedor} · modo prueba\n\nNo se ha cambiado nada en Shopify.\n\n`;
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

(async () => {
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
        const f = await P.lector.fechaDesdePagina(e.url);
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

  const { participants, products, suppliers } = await datosTienda();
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
  const rows = plan(events, { supplier, products, participants, today: hoy, catalogoCompleto });
  const meta = { proveedor: supplier.name, origen: cat.origen, eventos: events.length, futbol: futbol.length, fichas: products.length, participantes: participants.length, cambio: fx.rate ? `${fx.rate} (${fx.fuente})` : fx.fuente, hoy, ventana: VENTANA_DIAS, avisos, generado: new Date().toISOString() };
  const { md } = escribirInforme(meta, rows);
  console.log(md);
})().catch(e => {
  console.error('❌ ' + e.message);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## ❌ Error en la sincronización\n\n${e.message}\n`);
  process.exit(1);
});
