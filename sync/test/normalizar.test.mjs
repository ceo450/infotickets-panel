// Pruebas del Bloque 6: países a ISO y reglas de colección por participantes (npm test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aISO, PERMITIDOS, paisPermitido } from '../lib/paises.mjs';
import { planPaises, planColecciones, inventarioCompeticiones } from '../lib/normalizar.mjs';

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

test('inventarioCompeticiones: agrupa, propone colección de liga y marca parecidas', () => {
  const products = [
    { title: 'River vs Boca Argentine Primera División 🇦🇷', comp: 'Liga Profesional', futbol: true },
    { title: 'Racing vs Lanus Argentine Primera División 🇦🇷', comp: 'Liga Profesional', futbol: true },
    { title: 'Köln vs Mainz Tickets', comp: 'Bundesliga', futbol: true },
    { title: 'Köln vs Mainz 2 Tickets', comp: 'bundesliga ', futbol: true },
    { title: '2hollis - Paris', comp: 'Concerts', futbol: false },
  ];
  const cols = [
    { id: 'c1', title: 'Liga Profesional Argentina Tickets', valores: ['Argentine Primera División'] },
    { id: 'c2', title: 'River Plate Tickets', valores: ['river vs'] },
  ];
  const f = Object.fromEntries(inventarioCompeticiones(products, cols, new Set(['c2'])).map(x => [x.competicion, x]));
  assert.equal(f['Liga Profesional'].coleccion, 'Liga Profesional Argentina Tickets');
  assert.equal(f['Liga Profesional'].cobertura, 100);
  assert.equal(f['Concerts'].coleccion, '');
  assert.deepEqual(f['Bundesliga'].parecidas, ['bundesliga']);
});
