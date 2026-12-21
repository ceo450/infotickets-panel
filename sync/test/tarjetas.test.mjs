import test from 'node:test';
import assert from 'node:assert/strict';
import { datosTarjeta, leerFecha, competicionCorta, htmlTarjeta, esTarjeta, nombreArchivo } from '../lib/tarjetas.mjs';

const base = {
  handle: 'flamengo-vs-chapecoense', title: 'Flamengo vs Chapecoense', competition: 'Brasileirão Série A (Brazil)',
  estadio: 'Maracanã Stadium', ubicacion: 'Rio de Janeiro', date: '2026-12-02T21:30:00-04:00',
  participants: [{ name: 'CR Flamengo', nombre_web: 'Flamengo', codigo: 'FLAMABR1', color: '#c8102e', color_secundario: '#000000' }, { name: 'Chapecoense', codigo: 'CHAMABR1' }],
};

test('fecha: se lee la hora local tal cual (truco -04:00) y las horas sin confirmar salen TBA', () => {
  assert.deepEqual(leerFecha('2026-12-02T21:30:00-04:00'), { dow: 'WED', day: '2', mon: 'DEC', year: '2026', hora: '21:30', alt: '2 Dec 2026' });
  for (const h of ['00:00', '23:59', '22:59']) assert.equal(leerFecha(`2027-01-16T${h}:00-04:00`).hora, 'TBA');
  assert.equal(leerFecha('2027-01-16').hora, 'TBA');
  assert.equal(leerFecha(''), null);
});

test('competición sin el país entre paréntesis', () => {
  assert.equal(competicionCorta('Brasileirão Série A (Brazil)'), 'Brasileirão Série A');
  assert.equal(competicionCorta('LaLiga (Spain)'), 'LaLiga');
});

test('datos: nombre en la web, colores, alt y equipos sin color', () => {
  const d = datosTarjeta(base);
  assert.equal(d.comp, 'Brasileirão Série A · Tickets');
  assert.equal(d.home.name, 'Flamengo');
  assert.equal(d.home.c1, '#C8102E');
  assert.equal(d.away.c1, '');
  assert.deepEqual(d.sinColor, ['Chapecoense']);
  assert.equal(d.alt, 'Flamengo vs Chapecoense tickets – Maracanã Stadium, Rio de Janeiro, 2 Dec 2026');
  assert.deepEqual(d.falta, []);
});

test('huella: cambia con la fecha, los colores o el estadio; no cambia si nada cambia', () => {
  const h = datosTarjeta(base).hash;
  assert.equal(datosTarjeta({ ...base }).hash, h);
  assert.notEqual(datosTarjeta({ ...base, date: '2026-12-03T21:30:00-04:00' }).hash, h);
  assert.notEqual(datosTarjeta({ ...base, estadio: 'Engenhão' }).hash, h);
  assert.notEqual(datosTarjeta({ ...base, participants: [base.participants[0], { ...base.participants[1], color: '#00843D' }] }).hash, h);
});

test('final contra «Por definir»: un solo nombre', () => {
  const d = datosTarjeta({ ...base, participants: [{ name: 'Final Champions League', nombre_web: 'Champions League Final', codigo: 'UCFMAXX1' }, { name: 'Por definir', codigo: 'TBDMAXX1' }] });
  assert.equal(d.away, null);
  assert.ok(d.alt.startsWith('Champions League Final tickets – '));
  assert.ok(!htmlTarjeta(d, 'cuadrada').includes('class="vs"'));
  assert.ok(htmlTarjeta(d, 'cuadrada').includes('class="star"'));
  assert.ok(!htmlTarjeta(datosTarjeta(base), 'cuadrada').includes('class="star"'));
});

test('lugar: no repite la ciudad si ya va en el nombre del estadio', () => {
  assert.equal(datosTarjeta({ ...base, estadio: 'Johan Cruyff Stadium in Sant Joan Despí', ubicacion: 'Sant Joan Despí' }).lugar, 'Johan Cruyff Stadium in Sant Joan Despí');
  assert.equal(datosTarjeta(base).lugar, 'Maracanã Stadium · Rio de Janeiro');
});

test('faltan datos: sin fecha o sin estadio', () => {
  assert.deepEqual(datosTarjeta({ ...base, date: '', estadio: '' }).falta, ['fecha', 'estadio']);
});

test('html: escapa textos y pinta las dos versiones', () => {
  const d = datosTarjeta({ ...base, participants: [{ ...base.participants[0], nombre_web: 'Brighton & Hove <Albion>' }, base.participants[1]] });
  for (const f of ['cuadrada', 'horizontal']) {
    const h = htmlTarjeta(d, f);
    assert.ok(h.includes('Brighton &amp; Hove &lt;Albion&gt;'));
    assert.ok(h.includes('linear-gradient(90deg,#C8102E 50%,#000000 50%)'));
    assert.ok(h.includes('linear-gradient(90deg,#9CA3AF 50%,#9CA3AF 50%)')); // sin color: gris
  }
});

test('archivos: nombre y reconocimiento de tarjetas', () => {
  assert.equal(nombreArchivo('a-vs-b', 'cuadrada'), 'a-vs-b-entrada-1080.jpg');
  assert.ok(esTarjeta('https://cdn.shopify.com/s/files/1/x/files/flamengo-vs-chapecoense-entrada-v2-1080.jpg?v=1'));
  assert.ok(!esTarjeta('https://cdn.shopify.com/s/files/1/x/files/Flamengofans-min.png?v=1'));
});
