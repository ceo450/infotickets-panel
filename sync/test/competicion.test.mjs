import test from 'node:test';
import assert from 'node:assert/strict';
import { competicionDeHtml as c } from '../suppliers/fta.mjs';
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
