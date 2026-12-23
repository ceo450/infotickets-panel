// Pruebas del núcleo con datos simulados (npm test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { plan, trackUrl } from '../lib/match.mjs';
import * as fta from '../suppliers/fta.mjs';

const j = f => JSON.parse(fs.readFileSync(new URL(`./datos/${f}`, import.meta.url)));
const suppliers = j('suppliers.json'), participants = j('participants.json'), products = j('products.json');
const supplier = suppliers.find(s => s.handle === 'fta-tickets');
const events = fta.toEvents(fta.parseXml(fs.readFileSync(new URL('./datos/fta.xml', import.meta.url), 'utf8')), { usdToEur: 0.9 });
const rows = plan(events, { supplier, products, participants, today: '2026-11-30' });
const byId = id => rows.find(r => r.evento?.id === id);

test('lee el XML de FTA', () => {
  assert.equal(events.length, 9);
  const e = events.find(x => x.id === '2001');
  assert.equal(e.home, 'Palmeiras'); assert.equal(e.date, '2026-12-20'); assert.equal(e.price, 90); assert.equal(e.time, null);
  assert.equal(events.find(x => x.id === '2007').category, 'concert');
});
test('mismo ID guardado → actualizar precio', () => {
  const r = byId('1872');
  assert.equal(r.accion, 'actualizar');
  assert.deepEqual(r.cambios.map(c => c.campo), ['fta_price_from']);
});
test('misma clave → enriquecer con enlace trackeado con el SKU de la ficha', () => {
  const r = byId('2001');
  assert.equal(r.accion, 'enriquecer');
  const url = r.cambios.find(c => c.campo === 'fta_url').despues;
  assert.match(url, /subId1=Web/); assert.match(url, /subId2=20261220PALMABR1CORMABR1/);
});
test('misma pareja a 2 días → enriquecer como cambio de fecha', () => {
  const r = byId('2002');
  assert.equal(r.accion, 'enriquecer'); assert.match(r.motivo, /cambio de fecha 2026-12-13 → 2026-12-15/);
});
test('ficha antigua con fecha provisional → revisar, nunca crear', () => assert.equal(byId('2003').accion, 'revisar'));
test('partido de vuelta (local y visitante al revés) con colección → crear', () => {
  const r = byId('2004');
  assert.equal(r.accion, 'crear'); assert.equal(r.propuesta.sku, '20270412RIVMAAR1BOCMAAR1');
});
test('ningún equipo con colección → candidato', () => assert.equal(byId('2005').accion, 'candidato'));
test('equipo que no está en la lista → revisar', () => assert.equal(byId('2006').accion, 'revisar'));
test('concierto y partido ya jugado → fuera', () => { assert.equal(byId('2007').accion, 'fuera'); assert.equal(byId('2008').accion, 'fuera'); });
test('proveedor activo cuyo evento ya no está → quitar', () => {
  const q = rows.filter(r => r.accion === 'quitar');
  assert.equal(q.length, 1); assert.equal(q[0].ficha.title, 'Santos vs Vasco da Gama');
});
test('sin catálogo completo no se proponen bajas', () => {
  const r2 = plan(events, { supplier, products, participants, today: '2026-11-30', catalogoCompleto: false });
  assert.equal(r2.filter(r => r.accion === 'quitar').length, 0);
});
test('enlace de Partnerize: cambia el ar por el SKU', () => {
  const t = suppliers.find(s => s.handle === 'ticombo');
  assert.equal(trackUrl('https://ticombo.prf.hn/click/camref:X/pubref:Web/ar:OLD/[p_id:1]/destination:y', t, 'NEW'), 'https://ticombo.prf.hn/click/camref:X/pubref:Web/ar:NEW/[p_id:1]/destination:y');
});

test('lee el XML real de Football Tickets Argentina (formato CUSTOM)', () => {
  const ev = fta.toEvents(fta.parseXml(fs.readFileSync(new URL('./datos/fta_real_muestra.xml', import.meta.url), 'utf8')), { usdToEur: 0.86 });
  assert.equal(ev.length, 3);
  assert.deepEqual([ev[0].id, ev[0].home, ev[0].away, ev[0].date, ev[0].time, ev[0].category], ['3435', 'River Plate', 'Rosario Central', '2026-12-12', '19:00', 'football']);
  assert.equal(ev[2].time, null); // "TBC"
  assert.equal(ev[0].price, 233.06);
});

test('mismo partido en dos catálogos: se queda el más barato y guarda el otro ID', () => {
  const base = { category: 'football', home: 'Boca Juniors', away: 'Palmeiras', date: '2027-02-17', currency: 'EUR' };
  const m = fta.mergeDuplicates([{ ...base, id: 'A', price: 400 }, { ...base, id: 'B', price: 350 }]);
  assert.equal(m.length, 1); assert.equal(m[0].id, 'B'); assert.deepEqual(m[0].altIds, ['A']);
});
test('ficha con el ID del catálogo caro: se actualiza al barato, no va a revisar', () => {
  const ev = [{ id: 'B', altIds: ['999'], category: 'football', home: 'Santos', away: 'Vasco da Gama', date: '2026-12-27', price: 35, url: 'https://x.io/c/1?prodsku=B' }];
  const r = plan(ev, { supplier, products, participants, today: '2026-11-30', catalogoCompleto: false });
  assert.equal(r[0].accion, 'actualizar');
  assert.ok(r[0].cambios.some(c => c.campo === 'fta_event_id' && c.despues === 'B'));
  assert.equal(r.filter(x => x.accion === 'quitar').length, 0);
});

test('API de Impact: equipos del nombre, fecha de la página del evento', () => {
  const ev = fta.toEvents([{ id: '3390', name: 'Corinthians vs Primavera-SP', currentprice: '104.00', currency: 'USD', url: 'https://footballticketsbrazil.pxf.io/c/1/2/3?prodsku=3390&u=https%3A%2F%2Fwww.footballticketsbrazil.com%2Fevents%2Ftickets-corinthians-vs-primavera-sp' },
    { id: '3161', name: 'Palito Ortega', currentprice: '69', currency: 'USD', url: 'https://x' }], { usdToEur: 0.9 });
  assert.deepEqual([ev[0].home, ev[0].away, ev[0].category], ['Corinthians', 'Primavera-SP', 'football']);
  assert.notEqual(ev[1].category, 'football');
  assert.equal(fta.destino(ev[0].url), 'https://www.footballticketsbrazil.com/events/tickets-corinthians-vs-primavera-sp');
  const f = fta.fechaDeHtml(fs.readFileSync(new URL('./datos/pagina_evento.html', import.meta.url), 'utf8'));
  assert.deepEqual(f, { date: '2027-02-06', porConfirmar: true });
});
test('sin fecha pero con el ID ya guardado: se actualiza igual', () => {
  const r = plan([{ id: '1872', category: 'football', home: 'Flamengo', away: 'Chapecoense', date: '', price: 63, url: '' }], { supplier, products, participants, today: '2026-11-30', catalogoCompleto: false });
  assert.equal(r[0].accion, 'actualizar');
});
test('sin fecha y sin ficha → revisar', () => {
  const r = plan([{ id: 'N', category: 'football', home: 'Remo', away: 'Chapecoense', date: '', fechaError: 'x', price: 1, url: '' }], { supplier, products, participants, today: '2026-11-30', catalogoCompleto: false });
  assert.equal(r[0].accion, 'revisar');
});

test('fecha por confirmar → se crea con la fecha inicial del calendario', () => {
  const base = { id: 'Z', category: 'football', home: 'Palmeiras', away: 'Corinthians', date: '2027-01-31', price: 100, url: 'https://x.io/c/1?prodsku=Z' };
  const r = plan([{ ...base, porConfirmar: true }], { supplier, products, participants, today: '2026-11-30', catalogoCompleto: false });
  assert.equal(r[0].accion, 'crear'); assert.match(r[0].propuesta.sku, /^20270131/); assert.equal(r[0].fechaPorConfirmar, true);
});
test('la jornada se mueve: se sigue la fecha; por confirmar y con otro proveedor, no se toca', () => {
  const ficha = products.find(p => p.suppliers[`${supplier.prefijo}_event_id`] === '1872');
  const [d, l, v] = ficha.matchKey.split('|'); const nueva = new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10);
  const run = (active, porConfirmar) => plan([{ id: '1872', category: 'football', home: 'Flamengo', away: 'Chapecoense', date: nueva, porConfirmar, url: '' }],
    { supplier, products: [{ ...ficha, suppliers: { ...ficha.suppliers, active: JSON.stringify(active) } }], participants, today: '2026-11-30', catalogoCompleto: false })[0].cambios.some(c => c.campo === 'fecha');
  assert.equal(run([supplier.id], true), true);
  assert.equal(run([supplier.id, 'gid://shopify/Metaobject/999'], true), false);
  assert.equal(run([supplier.id, 'gid://shopify/Metaobject/999'], false), true);
});
test('evento (Final / Evento) contra "Por definir" sin colección → crear', () => {
  const parts = [...participants, { id: 'E1', name: 'Despedida de Tévez', codigo: 'TEVMAXX1', alias: ['La Despedida de Tévez'], coleccion: null }, { id: 'E2', name: 'Por definir', codigo: 'TBDMAXX1', alias: ['To Be Defined'], coleccion: null }];
  const r = plan([{ id: 'T', category: 'football', home: 'La Despedida de Tévez', away: 'To Be Defined', date: '2026-12-20', price: 197, url: 'https://x.io/c/1?prodsku=T' }], { supplier, products, participants: parts, today: '2026-11-30', catalogoCompleto: false });
  assert.equal(r[0].accion, 'crear'); assert.equal(r[0].propuesta.sku, '20261220TEVMAXX1TBDMAXX1'); assert.equal(r[0].propuesta.title, 'Despedida de Tévez');
});
