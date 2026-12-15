// Pruebas del Bloque 6: países a ISO y reglas de colección por participantes (npm test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aISO, PERMITIDOS, paisPermitido } from '../lib/paises.mjs';
import { planPaises, planColecciones, inventarioCompeticiones, planCompeticionFichas, planColeccionesCompeticion } from '../lib/normalizar.mjs';

test('aISO: nombres, códigos y casos raros de las fichas', () => {
  const casos = {
    Spain: 'ES', 'United Kingdom': 'GB', UK: 'GB', 'United States': 'US', US: 'US', Türkiye: 'TR', Czechia: 'CZ',
    France: 'FR', Germany: 'DE', Serbia: 'RS', 'Bosnia & Herzegovina': 'BA', 'Hong Kong': 'HK', 'United Arab Emirates': 'AE',
    'Dominican Republic': 'DO', es: 'ES', ' Brazil ': 'BR', Scotland: 'GB', Narnia: '', '': '', DD: '', FX: '',
  };
  for (const [v, iso] of Object.entries(casos)) assert.equal(aISO(v), iso, v);
});

test('planPaises: cambia nombres, respeta ISO y aparta vacíos y desconocidos', () => {
  const { filas, porValor } = planPaises([
    { id: 1, title: 'A', status: 'ACTIVE', country: 'Spain' },
    { id: 2, title: 'B', status: 'ACTIVE', country: 'ES' },
    { id: 3, title: 'C', status: 'DRAFT', country: 'UK' },
    { id: 4, title: 'D', status: 'ACTIVE', country: '' },
    { id: 5, title: 'E', status: 'ACTIVE', country: 'Rio' },
  ]);
  assert.deepEqual(filas.map(f => [f.accion, f.despues]), [['cambiar', 'ES'], ['ya ISO', 'ES'], ['cambiar', 'GB'], ['sin país', ''], ['desconocido', '']]);
  assert.equal(porValor.length, 5);
});

const titulo = { __typename: 'CollectionSourceInclusionConditionProductTitle' };
const col = (id, title, matchType, conds) => ({ id, title, sources: [{ __typename: 'CollectionConditionsSource', id: `src-${id}`, inclusion: { matchType, conditions: conds } }] });

test('planColecciones: solo añade donde es seguro', () => {
  const DEF = 'def-1';
  const participants = [
    { id: 'p1', name: 'RC Celta', codigo: 'CELMAES1', coleccion: 'c1' },
    { id: 'p2', name: 'Atalanta', codigo: 'ATLMAIT1', coleccion: 'c2' },
    { id: 'p3', name: 'Sabah', codigo: 'SABMAAZ1', coleccion: 'c3' },
    { id: 'p4', name: 'Celta Fortuna', codigo: 'CELMBES1', coleccion: 'c4' },
    { id: 'p5', name: 'River', codigo: 'RIVMAAR1', coleccion: 'c5' },
    { id: 'p6', name: 'Sin colección', codigo: 'XXXMAES1', coleccion: null },
    { id: 'p7', name: 'Perdido', codigo: 'PERMAES1', coleccion: 'c9' },
    { id: 'p8', name: 'Leicester', codigo: 'LEIMAGB1', coleccion: 'c8' },
  ];
  const cols = new Map([
    ['c1', col('c1', 'Celta Tickets', 'ALL', [titulo])],
    ['c2', col('c2', 'Atalanta BC Tickets', null, [])],
    ['c3', col('c3', 'Sabah FC Champions League Tickets', 'ALL', [titulo, titulo])],
    ['c4', col('c4', 'Celta B Tickets', 'ANY', [titulo, titulo])],
    ['c5', col('c5', 'River Plate Tickets', 'ANY', [titulo, { __typename: 'CollectionSourceInclusionConditionMetafieldMetaobjectList', id: 'x', definition: { id: DEF }, values: [{ id: 'p5' }] }])],
    ['c8', { id: 'c8', title: 'Leicester Tickets', sources: [] }],
    ['c9', null],
  ]);
  const r = Object.fromEntries(planColecciones(participants, cols, DEF).map(f => [f.titulo || f.coleccionId, f.accion]));
  assert.deepEqual(r, {
    'Celta Tickets': 'añadir', 'Atalanta BC Tickets': 'añadir', 'Leicester Tickets': 'crear regla', 'Sabah FC Champions League Tickets': 'revisar',
    'Celta B Tickets': 'añadir', 'River Plate Tickets': 'ya hecha', c9: 'revisar',
  });
});

test('desplegable: 128 países y fuera de lista se queda vacío', () => {
  assert.equal(PERMITIDOS.size, 128);
  assert.equal(paisPermitido('Spain'), 'ES');
  assert.equal(paisPermitido('Uruguay'), 'UY');
  assert.equal(paisPermitido('Tonga'), '');
});

test('inventarioCompeticiones: elige la colección que mejor encaja (también manual) y no la de ciudad', () => {
  const P = (title, comp, cols, futbol = true) => ({ title, comp, futbol, cols });
  const products = [
    P('Real Madrid vs Getafe', 'La Liga', ['liga', 'madrid']),
    P('Getafe vs Sevilla', 'La Liga', ['liga', 'madrid']),
    P('Betis vs Celta', 'La Liga', ['liga']),
    P('Real Madrid vs Juventus', 'Champions League', ['ucl', 'madrid']),
    P('Rosalía - Madrid', 'pop', ['madrid'], false),
    P('Köln vs Mainz', 'Bundesliga', ['eq-koln']),
    P('Köln vs Mainz 2', 'bundesliga ', []),
  ];
  const cols = [
    { id: 'liga', title: 'La Liga Tickets', tipo: 'manual', valores: [] },
    { id: 'madrid', title: 'Madrid Tickets', tipo: 'automática', valores: ['real madrid cf vs'] },
    { id: 'ucl', title: 'Champions League Tickets', tipo: 'automática', valores: ['Champions League'] },
    { id: 'eq-koln', title: 'FC Köln Tickets', tipo: 'automática', valores: ['köln vs'] },
  ];
  const f = Object.fromEntries(inventarioCompeticiones(products, cols, new Set(['eq-koln'])).map(x => [x.competicion, x]));
  assert.equal(f['La Liga'].coleccion, 'La Liga Tickets');
  assert.equal(f['La Liga'].tipo, 'manual');
  assert.equal(f['La Liga'].cobertura, 100);
  assert.equal(f['Champions League'].coleccion, 'Champions League Tickets');
  assert.equal(f['Bundesliga'].coleccion, '');
  assert.deepEqual(f['Bundesliga'].parecidas, ['bundesliga']);
});

test('planCompeticionFichas: casa por nombre o alias sin mayúsculas ni espacios', () => {
  const comps = [{ id: 'c-laliga', name: 'LaLiga (Spain)', alias: ['La Liga', 'LaLiga'] }, { id: 'c-ere', name: 'Eredivisie (Netherlands)', alias: ['Dutch Eredivisie'] }];
  const { filas, fuera } = planCompeticionFichas([
    { id: 1, comp: 'La Liga', actual: '' },
    { id: 2, comp: ' dutch eredivisie ', actual: '' },
    { id: 3, comp: 'La Liga', actual: 'c-laliga' },
    { id: 4, comp: 'rock', actual: '' },
    { id: 5, comp: '', actual: '' },
  ], comps);
  assert.deepEqual(filas.map(f => f.accion), ['poner', 'poner', 'ya hecha', 'no está en la lista', 'sin competición']);
  assert.deepEqual(fuera, [['rock', 1]]);
});

test('planColeccionesCompeticion: añade, crea o deja según la colección', () => {
  const T = { __typename: 'CollectionSourceInclusionConditionProductTitle' };
  const src = (id, matchType, conds) => [{ __typename: 'CollectionConditionsSource', id, inclusion: { matchType, conditions: conds } }];
  const comps = [
    { id: 'pl', name: 'Premier League (England)', coleccion: 'c1' },
    { id: 'll', name: 'LaLiga (Spain)', coleccion: 'c2' },
    { id: 'pt', name: 'Primeira Liga (Portugal)', coleccion: 'c3' },
    { id: 'x', name: 'Sin colección', coleccion: null },
    { id: 'eu', name: 'Euro 2028 (Europe)', coleccion: 'c4' },
    { id: 'ucl', name: 'Champions League (Europe)', coleccion: 'c5' },
  ];
  const cols = new Map([
    ['c1', { id: 'c1', title: 'Premier League Tickets', sources: src('s1', 'ALL', [T]) }],
    ['c2', { id: 'c2', title: 'La Liga Tickets', sources: src('s2', null, []) }],
    ['c3', { id: 'c3', title: 'Primeira Liga Tickets', sources: src('s3', 'ANY', [T, T, T]) }],
    ['c4', { id: 'c4', title: 'Euro 2028 Tickets', sources: [] }],
    ['c5', { id: 'c5', title: 'Champions League Tickets', sources: src('s5', 'ALL', [{ ...T, id: 't1', relation: 'CONTAINS', values: ['Champions League'], matchType: 'ALL' }, { ...T, id: 't2', relation: 'DOES_NOT_CONTAIN', values: ["Women's"], matchType: 'ALL' }]) }],
  ]);
  const r = Object.fromEntries(planColeccionesCompeticion(comps, cols, 'def').map(f => [f.titulo, f]));
  assert.equal(r['Premier League Tickets'].accion, 'añadir');
  assert.equal(r['La Liga Tickets'].accion, 'añadir');
  assert.equal(r['Primeira Liga Tickets'].accion, 'añadir');
  assert.match(r['Primeira Liga Tickets'].aviso, /3 reglas/);
  assert.equal(r['Euro 2028 Tickets'].accion, 'crear regla');
  assert.equal(r['Champions League Tickets'].accion, 'sustituir');
  assert.deepEqual(r['Champions League Tickets'].antes.map(x => x.id), ['t1', 't2']);
});

import { competicionDeHtml } from '../suppliers/fta.mjs';
test('FTA: lee la competición de la lista de próximos partidos de la página', () => {
  const html = `<ul><li>13/Jan - TBC <a href="/x">Carioca Championship Flamengo vs Boavista From 47 USD</a></li>
    <li>24/Jan - TBC <a href="/y">Rei Super Cup <b>Flamengo</b> vs Palmeiras</a></li></ul>`;
  assert.equal(competicionDeHtml(html, 'Flamengo', 'Boavista'), 'Carioca Championship');
  assert.equal(competicionDeHtml(html, 'Flamengo', 'Palmeiras'), 'Rei Super Cup');
  assert.equal(competicionDeHtml(html, 'Flamengo', 'Vasco'), '');
});
