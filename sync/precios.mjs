// Precio «desde» y entradas disponibles de Ticombo, leídos de la página de cada evento (22 dic).
// De momento solo eventos pendientes de aprobar (borrador con la etiqueta pendiente-aprobacion);
// con --activos también los activos con Ticombo, de más antiguo a más reciente revisado.
//   node precios.mjs                 prueba: lee y deja informe, no cambia nada
//   node precios.mjs --escribir      guarda suppliers.ticombo_price_from y suppliers.ticombo_estado
//   --diario N    pendientes + activos de los próximos 14 días + los N activos revisados hace más tiempo (400)
//   --max N  tope de páginas por ejecución (300 por defecto)
// Campos: ticombo_estado = disponible | agotado | no existe (+ ticombo_revisado con la fecha).
// Si está agotado se quita el precio «desde» para que la ficha no enseñe un precio que no existe.
import fs from 'node:fs';
import path from 'node:path';
import { gql } from './lib/shopify.mjs';
import { paginaDesdeEnlace, leerOferta } from './suppliers/ticombo_web.mjs';
import { elegirActivos } from './lib/turnos.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const diario = opt('diario', false), escribir = !!opt('escribir'), activos = !!opt('activos') || !!diario, max = Number(opt('max', 300)) || 300;
const DIR = path.dirname(new URL(import.meta.url).pathname), OUT = path.join(DIR, 'informe');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hoy = new Date().toISOString().slice(0, 10);

async function cargar(q) {
  const out = []; let after = null;
  do {
    const d = await gql(`query($a:String){ products(first:100, after:$a, query:${JSON.stringify(q)}){ pageInfo{hasNextPage endCursor}
      nodes{ id title status tags url:metafield(namespace:"suppliers",key:"ticombo_url"){value} pf:metafield(namespace:"suppliers",key:"ticombo_price_from"){value}
        est:metafield(namespace:"suppliers",key:"ticombo_estado"){value} rev:metafield(namespace:"suppliers",key:"ticombo_revisado"){value} fecha:metafield(namespace:"my_fields",key:"date_and_time"){value} } } }`, { a: after });
    out.push(...d.products.nodes); after = d.products.pageInfo.hasNextPage ? d.products.pageInfo.endCursor : null;
  } while (after);
  return out;
}

const esc = s => String(s).replace(/%/g, '%25').replace(/\r?\n/g, '%0A');
async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  // Comprobación: PRECIOS_PROBAR con direcciones separadas por espacios (solo lectura)
  if (process.env.PRECIOS_PROBAR) {
    const res = [];
    for (const u of process.env.PRECIOS_PROBAR.split(/\s+/).filter(Boolean)) res.push(`${u.split('/').slice(-2)[0]}: ${JSON.stringify(await leerOferta(u))}`);
    console.log(res.join('\n')); if (process.env.GITHUB_ACTIONS) console.log(`::notice title=Precios Ticombo (comprobación)::${esc(res.join('\n'))}`);
    return;
  }
  let prods = await cargar('status:draft AND tag:pendiente-aprobacion');
  if (activos) prods = prods.concat(elegirActivos((await cargar('status:active')).filter(p => p.url?.value), { hoy, resto: diario ? Number(diario) || 400 : Infinity }));
  prods = prods.filter(p => p.url?.value).slice(0, max);
  console.log(`Páginas a leer: ${prods.length}`);
  const filas = [];
  for (const [k, p] of prods.entries()) {
    const url = paginaDesdeEnlace(p.url.value);
    const o = url ? await leerOferta(url) : { estado: 'desconocido', http: 'sin dirección' };
    filas.push({ id: p.id, title: p.title, status: p.status, url, ...o, antes: p.est?.value || '', precioAntes: (() => { try { return JSON.parse(p.pf?.value).amount; } catch { return ''; } })() });
    if (k % 25 === 24) console.log(`  … ${k + 1}`);
    await sleep(400);
  }
  const n = e => filas.filter(f => f.estado === e).length;
  const altos = filas.filter(f => f.precio >= 500).length;
  let md = `## Ticombo: entradas y precio desde (${escribir ? 'ESCRIBIR' : 'prueba'}${activos ? ', con activos' : ''})\n\n${filas.length} eventos leídos (${filas.filter(f => f.status === 'ACTIVE').length} activos) · con entradas **${n('disponible')}** · sin entradas **${n('agotado')}** · ya no existe **${n('no existe')}** · no se ha podido leer **${n('desconocido')}** · precio desde de 500 € o más **${altos}**\n\n`;
  md += filas.slice(0, 40).map(f => `- ${f.title}: ${f.estado}${f.precio ? ` · desde ${f.precio} ${f.moneda}` : ''}${f.estado === 'desconocido' ? ` (HTTP ${f.http})` : ''}`).join('\n') + '\n';
  fs.writeFileSync(path.join(OUT, 'precios.json'), JSON.stringify(filas, null, 1));
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  console.log(md);
  if (process.env.GITHUB_ACTIONS) console.log(`::notice title=Precios Ticombo::${esc(md.slice(0, 3800))}`);
  if (!escribir) return;

  let ok = 0, ko = 0;
  const validas = filas.filter(f => f.estado !== 'desconocido');
  for (let i = 0; i < validas.length; i += 8) { // metafieldsSet admite 25 campos por llamada (3 por evento)
    const lote = validas.slice(i, i + 8), m = [], borrar = [];
    for (const f of lote) {
      m.push({ ownerId: f.id, namespace: 'suppliers', key: 'ticombo_estado', type: 'single_line_text_field', value: f.estado });
      m.push({ ownerId: f.id, namespace: 'suppliers', key: 'ticombo_revisado', type: 'date', value: hoy });
      if (f.estado === 'disponible' && f.moneda === 'EUR') m.push({ ownerId: f.id, namespace: 'suppliers', key: 'ticombo_price_from', type: 'money', value: JSON.stringify({ amount: Number(f.precio).toFixed(2), currency_code: 'EUR' }) });
      else if (f.precioAntes !== '') borrar.push({ ownerId: f.id, namespace: 'suppliers', key: 'ticombo_price_from' });
    }
    try {
      const d = await gql(`mutation($m:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$m){ userErrors{ field message } } }`, { m });
      if (d.metafieldsSet.userErrors.length) throw new Error(d.metafieldsSet.userErrors.map(e => e.message).join('; '));
      if (borrar.length) {
        const b = await gql(`mutation($m:[MetafieldIdentifierInput!]!){ metafieldsDelete(metafields:$m){ userErrors{ message } } }`, { m: borrar });
        if (b.metafieldsDelete.userErrors.length) throw new Error(b.metafieldsDelete.userErrors[0].message);
      }
      ok += lote.length;
    } catch (e) { ko += lote.length; console.log(`❌ lote ${i / 8 + 1}: ${e.message}`); if (process.env.GITHUB_ACTIONS && ko <= 16) console.log(`::warning title=Precios, error al guardar::${esc(e.message).slice(0, 500)}`); }
  }
  const res = `\n### Resultado\n\n✅ ${ok} eventos guardados · ❌ ${ko} con error\n`;
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, res);
  console.log(res);
  if (process.env.GITHUB_ACTIONS) console.log(`::notice title=Precios Ticombo (resultado)::${esc(res)}`);
  if (ko) process.exitCode = 1;
}
main().catch(e => { console.error('❌ ' + e.message); if (process.env.GITHUB_ACTIONS) console.log(`::error title=Error en precios::${esc(e.stack || e.message).slice(0, 3000)}`); process.exitCode = 1; });
