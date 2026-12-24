import test from 'node:test';
import assert from 'node:assert/strict';
import { componer, horaFiable, leerAntigua, objetivo } from '../lib/fechas.mjs';

test('desfase de la zona de la tienda: -05:00 en invierno y -04:00 en verano', () => {
  assert.equal(componer('2027-01-03', '16:15'), '2027-01-03T16:15:00-05:00');
  assert.equal(componer('2027-05-30', '21:00'), '2027-05-30T21:00:00-04:00');
  assert.equal(componer('2027-03-14', null), '2027-03-14T00:00:00-04:00');
});
test('fichas antiguas en -05:00: Real Madrid - Getafe salía el día 2 a las 23:00', () => {
  assert.equal(leerAntigua('2027-01-02T23:00:00-05:00', '2026-07-08T07:24:38Z'), '2027-01-03T00:00:00-04:00');
  assert.equal(leerAntigua('2026-12-26T14:00:00-05:00', '2026-09-08T14:47:55Z'), '2026-12-26T15:00:00-04:00');
  assert.equal(leerAntigua('2027-01-03T16:15:00-05:00', '2026-12-24T12:00:00Z'), '2027-01-03T16:15:00-05:00'); // ya corregida: no se vuelve a sumar
});
test('objetivo: hora del proveedor si es de fiar; si no, la de la ficha; las de relleno salen TBC', () => {
  assert.equal(objetivo('2027-01-03T00:00:00-04:00', '2027-01-03', { time: '16:15' }, true), '2027-01-03T16:15:00-05:00');
  assert.equal(objetivo('2027-01-10T16:15:00-04:00', '2027-01-10', null, false), '2027-01-10T16:15:00-05:00');
  assert.equal(objetivo('2027-06-06T23:59:00-04:00', '2027-06-06', { horaPorConfirmar: true }, false), '2027-06-06T00:00:00-04:00');
  assert.equal(objetivo('2027-05-23T03:00:00-04:00', '2027-05-23', { horaPorConfirmar: true }, false), '2027-05-23T00:00:00-04:00');
});
test('una jornada lejana entera a la misma hora no es de fiar; cerca, sí', () => {
  const j = d => Array.from({ length: 6 }, () => ({ comp: 'La Liga', date: d, time: '20:00' }));
  const l = j('2027-04-04'), c = j('2027-01-10');
  const f = horaFiable([...l, ...c, { comp: 'La Liga', date: '2027-04-04', time: '21:00' }], '2026-12-24');
  assert.equal(f(l[0]), false); assert.equal(f(c[0]), true); assert.equal(f({ comp: 'La Liga', date: '2027-04-04', time: '21:00' }), true);
  assert.equal(f({ date: '2027-01-01', time: null }), false);
});

test('carga de la noche: corrige la hora que se ve aunque la clave del partido ya esté bien', async () => {
  const { plan } = await import('../lib/match.mjs');
  const supplier = { id: 'gid://shopify/Metaobject/1', name: 'Ticombo', prefijo: 'ticombo', red: 'Partnerize' };
  const participants = [{ id: 'A', name: 'Real Madrid', codigo: 'RMAMAES1', alias: [] }, { id: 'B', name: 'Getafe', codigo: 'GETMAES1', alias: [] }];
  const f = { id: 'gid://shopify/Product/9', title: 'Real Madrid vs Getafe', status: 'ACTIVE', sku: 'X', participants: ['A', 'B'], matchKey: '2027-01-03|RMAMAES1|GETMAES1', date: '2027-01-02T23:00:00-05:00', dateReal: '2027-01-03T00:00:00-04:00', suppliers: { ticombo_event_id: '7', active: '["gid://shopify/Metaobject/1"]' } };
  const e = { id: '7', category: 'football', home: 'Real Madrid', away: 'Getafe', comp: 'La Liga', date: '2027-01-03', time: '16:15', price: null, url: '' };
  const p = (x, y) => plan([{ ...e, ...x }], { supplier, participants, products: [{ ...f, ...y }], today: '2026-12-24' })[0].cambios.filter(c => c.campo === 'hora').map(c => c.despues);
  assert.deepEqual(p(), ['2027-01-03T16:15:00-05:00']);
  assert.deepEqual(p({}, { date: '2027-01-03T16:15:00-05:00', dateReal: '2027-01-03T16:15:00-05:00' }), []);
  assert.deepEqual(p({ time: null }), []); // un proveedor que no da horas no la toca
  assert.deepEqual(p({ time: null, horaPorConfirmar: true }), ['2027-01-03T00:00:00-05:00']);
});
