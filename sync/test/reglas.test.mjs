// Pruebas de la simulación de reglas por título (Bloque 6, 18 dic) (npm test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { casaTitulo, planReglasTitulo, T_TITULO, T_LISTA, T_OBJETO } from '../lib/reglas.mjs';

const tit = (id, v, relation = 'CONTAINS') => ({ __typename: T_TITULO, id, relation, values: [v], matchType: 'ANY' });
const lista = (id, v) => ({ __typename: T_LISTA, id, definition: { id: 'def-p' }, matchType: 'ANY', values: [{ id: v }] });
const obj = (id, v) => ({ __typename: T_OBJETO, id, definition: { id: 'def-c' }, relation: 'EQUALS', value: { id: v } });
const campos = new Map([['def-p', 'participants'], ['def-c', 'competition']]);
const f = (id, title, nuevo, participants, competition, cols) => ({ id, title, nuevo, participants, competition, city: '', cols: new Set(cols) });

test('casaTitulo: sin distinguir mayúsculas', () => {
  assert.equal(casaTitulo(tit('t', 'real madrid cf vs'), 'Real Madrid CF vs Getafe CF Tickets'), true);
  assert.equal(casaTitulo(tit('t', 'real madrid cf vs'), 'Real Madrid vs Getafe'), false);
});

test('planReglasTitulo: quitar, sin cambios y revisar', () => {
  const fichas = [
    f('1', 'Real Madrid CF vs Getafe CF Tickets', 'Real Madrid vs Getafe', ['rm', 'ge'], 'liga', ['col-rm', 'col-ucl-rm']),
    f('2', 'Real Madrid CF Champions League vs Inter', 'Real Madrid vs Inter Milan', ['rm', 'in'], 'ucl', ['col-rm', 'col-ucl-rm']),
    f('3', 'Indian Wells Open - Session 1 Tickets', 'Indian Wells Open - Session 1 Tickets', [], '', ['col-iw']),
  ];
  const cols = [
    { id: 'col-rm', title: 'Real Madrid Tickets', sources: [{ id: 's1', matchType: 'ANY', conditions: [tit('a', 'real madrid cf vs'), lista('b', 'rm')], selections: new Set() }] },
    { id: 'col-ucl-rm', title: 'Real Madrid CF Champions League matches', sources: [{ id: 's2', matchType: 'ANY', conditions: [tit('c', 'Real Madrid CF Champions League'), tit('d', 'Real Madrid CF vs Getafe')], selections: new Set() }] },
    { id: 'col-iw', title: 'Indian Wells 2027 Tickets', sources: [{ id: 's3', matchType: 'ALL', conditions: [tit('e', 'indian wells')], selections: new Set() }] },
  ];
  const filas = planReglasTitulo(fichas, cols, campos);
  const de = t => filas.find(x => x.titulo === t);
  assert.equal(de('Real Madrid Tickets').accion, 'quitar reglas por título');
  assert.equal(de('Real Madrid CF Champions League matches').accion, 'revisar');
  assert.equal(de('Real Madrid CF Champions League matches').pierdeConTitulos, 2);
  assert.equal(de('Indian Wells 2027 Tickets').accion, 'sin cambios');
});

test('planReglasTitulo: las elegidas a mano no se pierden', () => {
  const fichas = [f('1', 'Sevilla FC vs Betis Tickets', 'Sevilla vs Real Betis', ['se', 'be'], 'liga', ['col'])];
  const cols = [{ id: 'col', title: 'Derbi', sources: [{ id: 's', matchType: 'ANY', conditions: [tit('a', 'sevilla fc vs betis')], selections: new Set(['1']) }] }];
  assert.equal(planReglasTitulo(fichas, cols, campos)[0].accion, 'sin cambios');
});
