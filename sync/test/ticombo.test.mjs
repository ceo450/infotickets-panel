// Lector de Ticombo sin precio (21 dic) y regla de competiciones que no se trabajan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { plan } from '../lib/match.mjs';
import * as tc from '../suppliers/ticombo.mjs';

const j = f => JSON.parse(fs.readFileSync(new URL(`./datos/${f}`, import.meta.url)));
const suppliers = j('suppliers.json'), participants = j('participants.json'), products = j('products.json'), competiciones = j('competitions.json');
const supplier = suppliers.find(s => s.handle === 'ticombo');
const events = tc.mergeDuplicates(tc.dedupeById(tc.toEvents(j('ticombo.json').data)));
const rows = plan(events, { supplier, products, participants, today: '2026-11-30', competiciones });
const byId = id => rows.find(r => r.evento?.id === id);

test('lee los eventos de Ticombo: equipos, fecha, hora, estadio y sin precio', () => {
  const e = events.find(x => x.id === 'abc');
  assert.equal(e.home, 'Palmeiras'); assert.equal(e.away, 'Corinthians');
  assert.equal(e.date, '2026-12-20'); assert.equal(e.time, '16:00'); assert.equal(e.price, null);
  assert.equal(e.venue, 'Allianz Parque'); assert.equal(e.city, 'Sao Paulo'); assert.equal(e.country, 'BR');
  assert.equal(e.competicion, 'Brasileirão Série A (Brazil)');
});
test('enlace con el mismo formato que las fichas migradas (Partnerize, p_id y página del evento)', () => {
  const e = events.find(x => x.id === 'abc');
  assert.match(e.url, /^https:\/\/ticombo\.prf\.hn\/click\/camref:1011l4ZQWz\/pubref:Web\/\[p_id:abc\]\/destination:https%3A%2F%2Fwww\.ticombo\.com%2Fen%2Fsports-tickets%2Ffootball-tickets%2Fpalmeiras-vs-corinthians-123%2Fabc$/);
  const url = byId('abc').cambios.find(c => c.campo === 'ticombo_url').despues;
  assert.match(url, /\/pubref:Web\/ar:20261220PALMABR1CORMABR1\/\[p_id:abc\]/);
});
test('sin precio: nunca propone cambiar el precio', () => assert.ok(rows.every(r => !(r.cambios || []).some(c => c.campo === 'ticombo_price_from'))));
test('mismo ID guardado → actualizar (enlace)', () => assert.equal(byId('abc').accion, 'actualizar'));
test('ficha del partido sin Ticombo → enriquecer', () => assert.equal(byId('t-fla').accion, 'enriquecer'));
test('ningún equipo y competición que no está en la lista → fuera', () => {
  const r = byId('t-swe'); assert.equal(r.accion, 'fuera'); assert.equal(r.competicionFuera, 'Allsvenskan');
});
test('ningún equipo pero competición activa (por alias) → revisar', () => {
  const r = byId('t-arg'); assert.equal(r.accion, 'revisar'); assert.deepEqual(r.faltan, ['Talleres', 'Belgrano']);
});
test('falta solo un equipo → revisar, con el equipo que falta', () => {
  const r = byId('t-one'); assert.equal(r.accion, 'revisar'); assert.deepEqual(r.faltan, ['Huracan']);
});
test('fútbol australiano (AFL) → fuera', () => assert.equal(byId('t-afl').accion, 'fuera'));
test('fecha por confirmar (tbdDate): se crea con la fecha del calendario; con la de relleno, no; hora por confirmar → sin hora', () => {
  const r = byId('t-tbd'); assert.equal(r.accion, 'crear');
  const x = plan([{ ...events.find(x => x.id === 't-tbd'), date: '2030-01-01' }], { supplier, products, participants, today: '2026-11-30' });
  assert.equal(x.find(q => q.evento?.id === 't-tbd').accion, 'candidato');
  assert.equal(events.find(x => x.id === 't-tbd').time, null);
});
test('sin performers: saca los equipos del nombre', () => {
  const e = events.find(x => x.id === 't-name'); assert.equal(e.home, 'Boca Juniors'); assert.equal(e.away, 'Racing Club');
});
test('ficha con Ticombo activo cuyo evento ya no está → quitar', () => {
  assert.ok(rows.some(r => r.accion === 'quitar' && r.ficha?.title === 'Racing Club vs Independiente'));
});
test('sin lista de competiciones (FTA) la regla no cambia: ningún equipo → revisar', () => {
  const r2 = plan(events, { supplier, products, participants, today: '2026-11-30' });
  assert.equal(r2.find(r => r.evento?.id === 't-swe').accion, 'revisar');
});
test('fecha de relleno (1 ene 2030) = por confirmar; pagos sueltos no son partidos', async () => {
  const [a, b] = tc.toEvents([
    { eventId: 'r1', name: 'KF Tirana vs Vora FK', subcategory: 'football', safeUrlName: 'x', performers: [{ name: 'KF Tirana' }, { name: 'Vora FK' }], date: { localStart: '2030-01-01T00:00:00.000' } },
    { eventId: 'r2', name: 'Additional Payment for Order kA6Y', subcategory: 'football', safeUrlName: 'y', performers: [], date: { localStart: '2030-01-01T00:00:00.000' } },
  ]);
  assert.equal(a.porConfirmar, true); assert.equal(b.category, 'no es un partido');
});
test('pendientes para el panel: competiciones fuera y equipos que faltan', async () => {
  const { pendientes, tipoCompeticion } = await import('../lib/pendientes.mjs');
  const p = pendientes(rows, { proveedor: 'Ticombo' });
  assert.deepEqual(p.competiciones.map(c => [c.nombre, c.partidos, c.pais, c.tipo]), [['Allsvenskan', 1, 'SE', 'Liga']]);
  const n = p.equipos.map(q => q.nombre).sort();
  assert.deepEqual(n, ['Belgrano', 'Huracan', 'Talleres']);
  assert.equal(p.equipos.find(q => q.nombre === 'Talleres').pais, 'AR');
  assert.equal(tipoCompeticion('Coppa Italia'), 'Copa'); assert.equal(tipoCompeticion('Euro 2028 Qualifying'), 'Internacional');
});
test('competición desactivada en la lista → fuera, pero no sale como pendiente', () => {
  const comps = [...competiciones, { id: 'C3', name: 'Allsvenskan (Sweden)', alias: ['Allsvenskan'], activa: false }];
  const r2 = plan(events, { supplier, products, participants, today: '2026-11-30', competiciones: comps });
  const r = r2.find(x => x.evento?.id === 't-swe');
  assert.equal(r.accion, 'fuera'); assert.equal(r.competicionFuera, undefined);
});
test('bajas no comprobadas (noQuitar) no se quitan', () => {
  const r2 = plan(events, { supplier, products, participants, today: '2026-11-30', competiciones, noQuitar: new Set(['xyz']) });
  assert.ok(!r2.some(r => r.accion === 'quitar'));
});
