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
  assert.deepEqual([de('La Plata', 'AR').ciudad, de('La Plata', 'AR').como], ['La Plata', 'revisar (¿área de Buenos Aires?)']);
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

import { listaCiudades, planCiudadFichas, planColeccionesCiudad, slugCiudad } from '../lib/ciudades.mjs';

test('listaCiudades: una ciudad por país, con sus otros nombres y su colección', () => {
  const inv = inventarioCiudades([
    p('A', 'Madrid', 'ES'), p('B', 'Getafe', 'ES'), p('C', 'İstanbul', 'TR'), p('D', 'Istanbul', 'TR'),
    p('E', '', 'IE', { estadio: 'Adare Manor' }), p('F', 'KAUFBEUREN', 'DE'), p('G', 'Göteborg', ''), p('H', 'TBD', 'GB'),
  ], [{ id: 'gid://shopify/Collection/664259952979', title: 'Madrid Tickets', n: 60 }]);
  const l = listaCiudades(inv);
  const mad = l.find(c => c.name === 'Madrid');
  assert.equal(mad.handle, 'es-madrid');
  assert.ok(mad.alias.includes('Getafe') && mad.alias.includes('Leganés')); // vistos y conocidos
  assert.equal(mad.coleccion, 'gid://shopify/Collection/664259952979');
  assert.equal(l.filter(c => c.name === 'Istanbul').length, 1); // İstanbul casa por la clave, sin alias
  assert.ok(l.find(c => c.name === 'Adare'));
  assert.ok(l.find(c => c.name === 'Kaufbeuren'));
  assert.ok(!l.some(c => /tbd/i.test(c.name))); // «TBD» no es una ciudad
  assert.ok(!l.some(c => c.name === 'Göteborg' && !c.pais)); // sin país no entra
  assert.equal(slugCiudad('GB', 'Kingston upon Hull'), 'gb-kingston-upon-hull');
});

test('planCiudadFichas: casa por nombre, alias, estadio y país', () => {
  const ciudades = [
    { id: 'c-mad', name: 'Madrid', pais: 'ES', alias: ['Getafe'] },
    { id: 'c-dub', name: 'Dublin', pais: 'IE', alias: [] },
    { id: 'c-ada', name: 'Adare', pais: 'IE', alias: [] },
    { id: 'c-val', name: 'Valencia', pais: 'ES', alias: [] },
  ];
  const f = planCiudadFichas([
    { id: 1, title: 'Getafe vs X', ubicacion: 'Getafe', pais: 'ES', actual: '' },
    { id: 2, title: 'Euro', ubicacion: 'Dublin 4', pais: 'IE', actual: '' },
    { id: 3, title: 'Ryder', ubicacion: 'Limerick', pais: 'IE', estadio: 'Adare Manor', actual: '' },
    { id: 4, title: 'Valencia VE', ubicacion: 'Valencia', pais: 'VE', actual: '' },
    { id: 5, title: 'Real Madrid', ubicacion: 'Madrid', pais: 'ES', actual: 'c-mad' },
    { id: 6, title: 'Sin', ubicacion: '', pais: 'ES', actual: '' },
  ], ciudades);
  assert.deepEqual(f.map(x => [x.accion, x.ciudad || '']), [['poner', 'Madrid'], ['poner', 'Dublin'], ['poner', 'Adare'], ['no está en la lista', ''], ['ya hecha', 'Madrid'], ['sin ciudad', '']]);
});

test('planColeccionesCiudad: añade en las de ciudad, sustituye en las que eran de equipo y no toca las de fuera de la lista', () => {
  const DEF = 'def-city';
  const T = (id, v) => ({ __typename: 'CollectionSourceInclusionConditionProductTitle', id, relation: 'CONTAINS', values: [v], matchType: 'ANY' });
  const P = id => ({ __typename: 'CollectionSourceInclusionConditionMetafieldMetaobjectList', id, definition: { id: 'def-part' }, values: [{ id: 'p-card' }] });
  const col = (id, title, matchType, conds) => ({ id, title, sources: [{ __typename: 'CollectionConditionsSource', id: `src-${id}`, inclusion: { matchType, conditions: conds } }] });
  const MAD = 'gid://shopify/Collection/664259952979', CAR = 'gid://shopify/Collection/664277746003', PAR = 'gid://shopify/Collection/664260215123', BOU = 'gid://shopify/Collection/664258642259';
  const cols = new Map([
    [MAD, col(MAD, 'Madrid Tickets', 'ANY', [T('t1', 'real madrid cf vs')])],
    [CAR, col(CAR, 'Cardiff Tickets', 'ANY', [T('t2', 'Cardiff City FC vs'), P('p1')])],
    [PAR, { id: PAR, title: 'Paris Tickets', sources: [] }],
    [BOU, col(BOU, 'Bournemouth Tickets', 'ANY', [P('p2')])],
  ]);
  const filas = planColeccionesCiudad([
    { id: 'c-mad', name: 'Madrid', coleccion: MAD }, { id: 'c-car', name: 'Cardiff', coleccion: CAR },
    { id: 'c-par', name: 'Paris', coleccion: PAR }, { id: 'c-bou', name: 'Bournemouth', coleccion: BOU }, { id: 'c-x', name: 'Sin', coleccion: null },
  ], cols, DEF);
  const de = t => filas.find(f => f.titulo === t);
  assert.equal(de('Madrid Tickets').accion, 'añadir');
  assert.equal(de('Cardiff Tickets').accion, 'sustituir');
  assert.match(de('Cardiff Tickets').aviso, /REESCRIBIR/);
  assert.deepEqual(de('Cardiff Tickets').antes.map(x => Object.keys(x.entrada)[0]), ['productTitle', 'metafieldMetaobjectList']);
  assert.equal(de('Paris Tickets').accion, 'crear regla');
  assert.equal(de('Bournemouth Tickets').accion, 'revisar'); // de equipo, fuera de la lista cerrada
  assert.equal(filas.length, 4);
});
