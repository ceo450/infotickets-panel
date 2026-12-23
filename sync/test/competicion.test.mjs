import test from 'node:test';
import assert from 'node:assert/strict';
import { competicionDeHtml as c } from '../suppliers/fta.mjs';
import { WOMEN, norm, esMundialFemenino } from '../lib/participants.mjs';
import { pendientes } from '../lib/pendientes.mjs';
const html = `<ul><li>07/Feb (TBC) <a href="/a">Carioca Championship Flamengo vs Fluminense From 47 USD</a></li>
<li>04/Apr (TBC) <a href="/b">Brazilian Championship A Series Flamengo vs Cruzeiro</a></li>
<li>19/Sep (TBC) <a href="/c">Brazilian Championship A Series Flamengo vs Fluminense</a></li></ul>`;
test('mismo cruce en dos competiciones: manda la fecha', () => {
  assert.equal(c(html, 'Flamengo', 'Fluminense', '2027-02-07'), 'Carioca Championship');
  assert.equal(c(html, 'Flamengo', 'Fluminense', '2027-09-20'), 'Brazilian Championship A Series');
  assert.equal(c(html, 'Flamengo', 'Fluminense'), '');
  assert.equal(c(html, 'Flamengo', 'Cruzeiro'), 'Brazilian Championship A Series');
});
test('fecha dentro del enlace', () => {
  const h = html.replace(/<li>(.*?) <a (.*?)>/g, '<li><a $2>$1 ');
  assert.equal(c(h, 'Flamengo', 'Fluminense', '2027-09-19'), 'Brazilian Championship A Series');
  assert.equal(c(h, 'Flamengo', 'Fluminense', '2027-02-07'), 'Carioca Championship');
});
test('sin lista: descripción de la página', () => {
  const m = '<meta property="og:description" content="Buy Boca Juniors vs River Plate tickets at La Bombonera, Apertura Argentina 2027. Secure online purchase."/>';
  assert.equal(c(m, 'Boca Juniors', 'River Plate'), 'Apertura Argentina');
});
test('pendientes: competición que no está en la lista con equipos conocidos', () => {
  const row = competicion => ({ accion: 'crear', propuesta: {}, local: 'Santos FC (SANMABR1)', evento: { competicion, home: 'a', away: 'b', date: '2027-01-01' } });
  const p = pendientes([row('Carioca Championship'), row('Serie X')], { proveedor: 'FTA', lista: [{ name: 'Serie X', alias: [], activa: true }] });
  assert.deepEqual(p.competiciones.map(x => [x.nombre, x.conEquipos, x.pais]), [['Carioca Championship', true, 'BR']]);
});
test('Mundial femenino 2027: selecciones sin decir que son femeninas', () => {
  const ev = (home, away, date) => ({ home, away, date });
  assert.ok(esMundialFemenino(ev('España', 'Malawi', '2027-07-01')));
  assert.ok(esMundialFemenino(ev('Seleção Brasileira Feminina', 'Nueva Zelanda', '2027-06-24')));
  assert.ok(esMundialFemenino(ev('To Be Defined', 'China', '2027-07-01')));
  assert.ok(!esMundialFemenino(ev('España', 'Malawi', '2027-09-01')));
  assert.ok(!esMundialFemenino(ev('Flamengo', 'Cruzeiro', '2027-07-01')));
  assert.ok(!esMundialFemenino(ev('TBC Perfomer', 'To Be Defined', '2027-07-11')));
  assert.ok(WOMEN.test(norm('Selección Argentina Femenina')));
  const p = pendientes([{ accion: 'revisar', evento: ev('España', 'TBC Perfomer', '2027-07-01'), faltan: ['España', 'TBC Perfomer'] }], { proveedor: 'FTA' });
  assert.deepEqual(p.equipos.map(q => [q.nombre, q.sexo, q.competiciones[0]]), [['España', 'F', 'Mundial femenino 2027']]);
});
test('pendientes: ciudad donde juega en casa el equipo que falta', () => {
  const ev = { home: 'Equipo X', away: 'Y', city: 'Dresden', country: 'DE', date: '2027-02-01' };
  const p = pendientes([{ accion: 'revisar', evento: ev, faltan: ['Equipo X', 'Y'] }], { proveedor: 'T' });
  assert.deepEqual(p.equipos.map(q => q.ciudad), ['Dresden', undefined]);
});
test('pendientes: los borradores que ya están en Aprobar van con su competición', () => {
  const row = (accion, ficha) => ({ accion, ficha, propuesta: {}, evento: { competicion: 'Liga Z', home: 'a', away: 'b' } });
  const p = pendientes([row('sin cambios', { id: 'gid://shopify/Product/77', status: 'DRAFT' }), row('sin cambios', { id: 'gid://shopify/Product/78', status: 'ACTIVE' }), row('crear')], { proveedor: 'T', lista: [] });
  assert.deepEqual([p.competiciones[0].partidos, p.competiciones[0].fichas], [3, [77]]);
});
