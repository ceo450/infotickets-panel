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
    p('Watford vs Bolton', 'Watford', 'GB'), p('Bolton vs Burnley', 'Bolton', 'GB'), p('Wolves vs Derby', 'Wolverhampton', 'GB'),
    p('Hamburg Open', 'Zwochau', 'DE', { estadio: 'Am Rothenbaum' }), p('Ryder Cup', '', 'IE', { estadio: 'Adare Manor' }),
    p('Ryder Cup Monday', 'Limerick', 'IE', { estadio: 'Adare Manor' }), p('Concierto', 'København', 'DK'), p('Otro', 'Frederiksberg', 'DK'),
    p('Cardiff vs Swansea', 'Cardiff', 'GB'),
  ], [
    { id: 'gid://shopify/Collection/664259559763', title: 'Barcelona Tickets', n: 43 }, { id: 'gid://shopify/Collection/664259952979', title: 'Madrid Tickets', n: 60 },
    { id: 'gid://shopify/Collection/692162396499', title: 'London Tickets', n: 95 }, { id: 'c4', title: 'Getafe CF Tickets', n: 20 },
    { id: 'gid://shopify/Collection/664259985747', title: 'Munich Tickets', n: 0 }, { id: 'gid://shopify/Collection/664277746003', title: 'Cardiff Tickets', n: 35 },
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
  assert.equal(filas.find(f => f.como === 'sin ubicación').fichas, 1); // el concierto sin ciudad; la Ryder Cup va por estadio
  // Valencia de España y de Venezuela no se mezclan
  assert.equal(porCiudad.filter(c => c.ciudad === 'Valencia').length, 2);
  const bcn = porCiudad.find(c => c.ciudad === 'Barcelona');
  assert.equal(bcn.fichas, 2); assert.equal(bcn.coleccion, 'Barcelona Tickets');
  const mad = porCiudad.find(c => c.ciudad === 'Madrid');
  assert.equal(mad.fichas, 2); assert.equal(mad.coleccion, 'Madrid Tickets');
  // solo cuentan las colecciones de la lista aprobada: Cardiff Tickets (de equipo) no; Munich sin fichas sale como suelta
  assert.deepEqual(coleccionesSueltas.map(c => c.title), ['Munich Tickets']);
  assert.equal(porCiudad.find(c => c.ciudad === 'Cardiff').coleccion, 'Cardiff Tickets'); // de equipo a ciudad (18 dic, opción A)
  // decisiones del 18 dic
  assert.equal(de('Watford', 'GB').ciudad, 'Watford');
  assert.equal(de('Bolton', 'GB').ciudad, 'Manchester');
  assert.equal(de('Wolverhampton', 'GB').ciudad, 'Wolverhampton');
  assert.deepEqual([de('Zwochau', 'DE').ciudad, de('Zwochau', 'DE').como], ['Hamburg', 'ubicación corregida']);
  assert.equal(porCiudad.find(c => c.ciudad === 'Adare').fichas, 2);
  assert.equal(porCiudad.find(c => c.ciudad === 'Copenhagen').fichas, 2);
});
