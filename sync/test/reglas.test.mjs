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

test('planReglasTitulo: pasar a datos y pérdidas con razón', () => {
  const D = { participants: 'def-p', competition: 'def-c' };
  const fichas = [
    f('1', 'Sabah FC vs Arsenal FC Champions League', 'Sabah vs Arsenal', ['sab', 'ars'], 'ucl', ['c-ucl-sab']),
    f('2', 'Real Madrid CF vs Sabah FC Champions League', 'Real Madrid vs Sabah', ['rm', 'sab'], 'ucl', ['c-ucl-sab']),
    f('3', 'Ceuta FC vs Burgos', 'AD Ceuta vs Burgos', ['ceu', 'bur'], 'seg', ['c-ceu']),
    f('4', 'Ceuta FC vs Cadiz', 'AD Ceuta vs Cadiz', ['ceu', 'cad'], 'seg', ['c-ceu', 'c-seg']),
    f('5', 'Burgos vs Elche Segunda Division', 'Burgos vs Elche', ['bur', 'elc'], 'seg', ['c-seg']),
    f('6', 'FC Barcelona vs Atletico Semifinal Supercopa', 'Barcelona vs Atlético', ['fcb', 'atm'], 'sup', ['c-bcn']),
    f('7', 'Deportivo Alavés vs FC Barcelona Tickets', 'Alavés vs Barcelona', ['ala', 'fcb'], 'liga', ['c-away']),
  ];
  fichas[5].city = 'ist';
  const cols = [
    { id: 'c-ucl-sab', title: 'Sabah FC Champions League Tickets', sources: [{ id: 's1', matchType: 'ANY', conditions: [tit('a', 'Sabah FC Champions League')], selections: new Set() }] },
    { id: 'c-ceu', title: 'Ceuta FC Tickets', sources: [{ id: 's2', matchType: 'ALL', conditions: [tit('b', 'ceuta fc vs')], selections: new Set() }] },
    { id: 'c-seg', title: 'Segunda División Tickets', sources: [{ id: 's3', matchType: 'ALL', conditions: [tit('c', 'segunda division')], selections: new Set() }] },
    { id: 'c-bcn', title: 'Barcelona Tickets', sources: [{ id: 's4', matchType: 'ANY', conditions: [tit('d', 'FC BARCELONA VS'), { __typename: T_OBJETO, id: 'x', definition: { id: 'def-y' }, relation: 'EQUALS', value: { id: 'bcn' } }], selections: new Set() }] },
    { id: 'c-away', title: 'FC Barcelona Away Tickets', sources: [{ id: 's5', matchType: 'ANY', conditions: [tit('e', 'vs FC Barcelona Tickets')], selections: new Set() }] },
  ];
  const campos2 = new Map([...campos, ['def-y', 'city']]);
  const filas = planReglasTitulo(fichas, cols, campos2, D);
  const de = t => filas.find(x => x.titulo === t);
  assert.equal(de('Sabah FC Champions League Tickets').accion, 'pasar a datos');
  assert.equal(de('Sabah FC Champions League Tickets').arreglo.tipo, 'equipo + competición');
  assert.equal(de('Ceuta FC Tickets').arreglo.tipo, 'equipo');
  assert.equal(de('Segunda División Tickets').arreglo.tipo, 'competición');
  assert.equal(de('Barcelona Tickets').accion, 'quitar reglas por título');
  assert.match(de('Barcelona Tickets').motivo, /deja fuera 1/);
  assert.equal(de('FC Barcelona Away Tickets').accion, 'revisar');
});

test('planReglasTitulo: una colección de equipo nunca recibe la liga entera', () => {
  const D = { participants: 'def-p', competition: 'def-c' };
  const fichas = [
    f('1', 'Excelsior Rotterdam vs Ajax Eredivisie', 'Excelsior vs Ajax', ['exc', 'aja'], 'ere', ['c-exc']),
    f('2', 'Excelsior Rotterdam vs PSV Eredivisie', 'Excelsior vs PSV', ['exc', 'psv'], 'ere', ['c-exc']),
    f('3', 'Excelsior Rotterdam vs Twente Eredivisie 2030', 'Excelsior Rotterdam vs Twente Eredivisie 2030', [], 'ere', ['c-exc']),
    ...Array.from({ length: 20 }, (_, i) => f(`x${i}`, `Otro ${i} vs Otro Eredivisie`, `Otro ${i} vs Otro`, [`o${i}`, 'oo'], 'ere', [])),
  ];
  const cols = [{ id: 'c-exc', title: 'Excelsior Rotterdam Tickets', sources: [{ id: 's', matchType: 'ALL', conditions: [tit('a', 'Excelsior Rotterdam vs')], selections: new Set() }] }];
  const r = planReglasTitulo(fichas, cols, campos, D)[0];
  assert.equal(r.accion, 'pasar a datos');
  assert.match(r.arreglo.tipo, /^equipo/);
  assert.equal(r.arreglo.conservarTitulo, true);
});
