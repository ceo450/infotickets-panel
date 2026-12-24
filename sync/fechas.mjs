// Corrección de fecha y hora de todas las fichas (24 dic). Se pasa una vez; después lo mantiene la carga de la noche.
//   node fechas.mjs              ensayo: cuenta lo que cambiaría y enseña ejemplos
//   node fechas.mjs --escribir   lo escribe y deja informe/deshacer.json
import fs from 'node:fs';
import * as shopify from './lib/shopify.mjs';
import * as ticombo from './suppliers/ticombo.mjs';
import { aplicar } from './lib/escritura.mjs';
import { horaFiable, objetivo, partes } from './lib/fechas.mjs';

const hoy = new Date().toISOString().slice(0, 10), ESCRIBIR = process.argv.includes('--escribir');
const evs = ticombo.dedupeById(ticombo.toEvents((await ticombo.leerCatalogo()).items)), ev = new Map(evs.map(e => [e.id, e])), fiable = horaFiable(evs, hoy);
const fichas = await shopify.loadProducts();
const ops = [], cuenta = {}, ej = {}; let bien = 0;
for (const p of fichas) {
  const real = partes(p.dateReal); if (!real || real.fecha < hoy) continue;
  const clave = String(p.matchKey || '').split('|')[0], e0 = ev.get(p.suppliers.ticombo_event_id);
  const fecha = clave || real.fecha, e = e0 && e0.date === fecha ? e0 : null; // si la fecha ha cambiado, lo lleva la carga de la noche
  const o = objetivo(p.dateReal, fecha, e, fiable(e)); if (o === p.date) { bien++; continue; }
  // Lo que se veía en los listados: el valor guardado, pasado a la hora de la tienda (la que enseña el tema)
  const ve = new Date(p.date).toLocaleString('sv-SE', { timeZone: 'America/New_York' }).slice(0, 16), sera = o.slice(0, 16).replace('T', ' ');
  const tipo = ve === sera ? 'se ve igual en listados' : ve.slice(0, 10) !== sera.slice(0, 10) ? 'cambia el DÍA' : sera.endsWith('00:00') ? 'hora falsa → TBC' : (Date.parse(sera + 'Z') - Date.parse(ve + 'Z')) === 36e5 ? 'una hora más' : 'otra hora';
  const k = `${tipo} · ${p.status === 'ACTIVE' ? 'en la web' : 'borrador'} · ${p.matchKey ? 'partido' : 'resto'}`;
  cuenta[k] = (cuenta[k] || 0) + 1; (ej[k] ||= []).push(`${p.title}: ${ve} → ${sera}${e?.time ? ` (Ticombo ${e.date} ${e.time})` : ''}`);
  ops.push({ productId: p.id, title: p.title, accion: 'fecha', set: [{ ownerId: p.id, namespace: 'my_fields', key: 'date_and_time', type: 'date_time', value: o }], antes: [{ namespace: 'my_fields', key: 'date_and_time', type: 'date_time', value: p.date }] });
}
const L = [`${ESCRIBIR ? 'CORRECCIÓN' : 'ENSAYO'} · ${fichas.length} fichas · ${bien} ya bien · ${ops.length} por corregir`];
for (const k of Object.keys(cuenta).sort((a, b) => cuenta[b] - cuenta[a])) { L.push(`>> ${k}: ${cuenta[k]}`); const l = ej[k]; for (let i = 0; i < Math.min(6, l.length); i++) L.push(`   - ${l[Math.floor(i * l.length / Math.min(6, l.length))]}`); }
console.log(L.join('\n')); if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, L.join('\n') + '\n');
if (ESCRIBIR) {
  fs.mkdirSync('informe', { recursive: true });
  // Copia ANTES de escribir: si se corta a medias, también se puede deshacer
  fs.writeFileSync('informe/deshacer.json', JSON.stringify({ fecha: new Date().toISOString(), campos: ops.map(o => ({ productId: o.productId, title: o.title, antes: o.antes })), creadas: [] }));
  const r = await aplicar(ops, { gql: shopify.gql });
  console.log(`HECHO: ${r.hechas.length} corregidas, ${r.errores.length} con error`); r.errores.slice(0, 20).forEach(x => console.log(`✗ ${x.ficha}: ${x.error}`));
  if (r.errores.length) process.exitCode = 1;
}
