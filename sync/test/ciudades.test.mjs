// Pruebas del inventario de ciudades (Bloque 6, 18 dic): área metropolitana y escrituras distintas (npm test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claveCiudad, inventarioCiudades } from '../lib/ciudades.mjs';

test('claveCiudad: tildes, İ turca, códigos postales', () => {
  assert.equal(claveCiudad('İstanbul'), claveCiudad('Istanbul'));
  assert.equal(claveCiudad('Dublin 4'), 'dublin');
  assert.equal(claveCiudad('Cornellà de Llobregat'), 'cornella de llobregat');
  assert.equal(claveCiudad('  '), '');
});

const p = (title, ubicacion, pais, extra = {}) => ({ title, ubicacion, pais, estadio: '', futbol: true, ...extra });

test('inventarioCiudades: casos reales de las fichas', () => {
  const { filas, porCiudad, coleccionesSueltas } = inventarioCiudades([
    p('FC Barcelona vs Betis', 'Barcelona', 'ES', { estadio: 'Camp Nou' }),
    p('Espanyol vs Villarreal', 'Cornellà de Llobregat', 'ES', { estadio: 'RCDE Stadium' }),
    p('Getafe vs Levante', 'Getafe', 'ES'),
    p('Real Madrid vs Getafe', 'Madrid', 'ES'),
    p('Final FA Cup', 'Wembley', 'GB'),
    p('Final Conference', 'İstanbul', 'TR'),
    p('Supercopa', 'Istanbul', 'TR'),
    p('Euro 2028 QF', 'Dublin 4', 'IE'),
    p('Racing vs Independiente', 'Avellaneda', 'AR'),
    p('River vs Rosario', 'La Plata', 'AR'),
    p('Concierto sin ciudad', '', '', { futbol: false }),
    p('Valencia CF vs Espanyol', 'Valencia', 'ES'),
    p('Concierto Valencia VE', 'Valencia', 'VE', { futbol: false }),
  ], [
    { id: 'c1', title: 'Barcelona Tickets', n: 43 }, { id: 'c2', title: 'Madrid Tickets', n: 60 },
    { id: 'c3', title: 'London Tickets', n: 95 }, { id: 'c4', title: 'Getafe CF Tickets', n: 20 },
    { id: 'c5', title: 'Munich Tickets', n: 0 }, { id: 'c6', title: 'Real Madrid Tickets', n: 34 },
  ]);
  const de = (escrito, pais) => filas.find(f => f.escrito.startsWith(escrito) && f.pais === pais);
  assert.deepEqual([de('Cornellà', 'ES').ciudad, de('Cornellà', 'ES').como], ['Barcelona', 'área metropolitana']);
  assert.deepEqual([de('Getafe', 'ES').ciudad, de('Getafe', 'ES').como], ['Madrid', 'área metropolitana']);
  assert.equal(de('Wembley', 'GB').ciudad, 'London');
  assert.equal(de('Avellaneda', 'AR').ciudad, 'Buenos Aires');
  assert.equal(de('La Plata', 'AR').como, 'revisar (¿área metropolitana?)');
  assert.equal(de('Dublin 4', 'IE').ciudad, 'Dublin');
  // İstanbul e Istanbul: un solo valor, una sola ciudad
  const tr = filas.filter(f => f.pais === 'TR');
  assert.equal(tr.length, 1); assert.equal(tr[0].fichas, 2); assert.equal(tr[0].ciudad, 'Istanbul');
  assert.equal(filas.find(f => f.como === 'sin ubicación').fichas, 1);
  // Valencia de España y de Venezuela no se mezclan
  assert.equal(porCiudad.filter(c => c.ciudad === 'Valencia').length, 2);
  const bcn = porCiudad.find(c => c.ciudad === 'Barcelona');
  assert.equal(bcn.fichas, 2); assert.equal(bcn.coleccion, 'Barcelona Tickets');
  const mad = porCiudad.find(c => c.ciudad === 'Madrid');
  assert.equal(mad.fichas, 2); assert.equal(mad.coleccion, 'Madrid Tickets');
  // las colecciones de equipo no cuentan como de ciudad; Munich sin fichas sale como suelta
  assert.deepEqual(coleccionesSueltas.map(c => c.title), ['Munich Tickets']);
});
