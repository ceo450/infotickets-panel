// Pruebas de nombres en la web y títulos limpios (Bloque 6, opción C del 18 dic) (npm test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nombreCorto, limpiarVisitante, proponerNombres, tituloLimpio } from '../lib/titulos.mjs';

test('nombreCorto: sin FC, CF, AFC ni siglas del principio', () => {
  const casos = {
    'Aston Villa FC': 'Aston Villa', 'Brighton & Hove Albion FC': 'Brighton & Hove Albion', 'Real Betis Balompié': 'Real Betis',
    'Club Atlético de Madrid': 'Atlético de Madrid', 'Club Atlético Osasuna': 'Osasuna', 'Fenerbahçe SK': 'Fenerbahçe',
    'FC Barcelona': 'Barcelona', 'RC Celta de Vigo': 'Celta de Vigo', 'AFC Bournemouth': 'Bournemouth', 'Real Madrid CF': 'Real Madrid',
    'AS Roma': 'Roma', 'Athletic Club Femenino': 'Athletic Club Femenino', 'PSV Eindhoven': 'PSV Eindhoven', 'Inter Milan': 'Inter Milan',
  };
  for (const [a, b] of Object.entries(casos)) assert.equal(nombreCorto(a), b, a);
});

test('limpiarVisitante: quita competición y ronda, no el equipo', () => {
  assert.equal(limpiarVisitante('Brighton & Hove Albion FC Premier League', ['Premier League']), 'Brighton & Hove Albion FC');
  assert.equal(limpiarVisitante('Atletico de Madrid Semifinal Spanish Super Cup', ['Super Cup']), 'Atletico de Madrid');
  assert.equal(limpiarVisitante('Madrid CFF Gloriosas Liga F', ['Liga F']), 'Madrid CFF');
  assert.equal(limpiarVisitante('Getafe CF', ['La Liga']), 'Getafe CF');
});

test('proponerNombres: el nombre de casa manda y se prefieren tildes', () => {
  const P = [{ id: 'a', name: 'Atletico de Madrid' }, { id: 'b', name: 'Betis' }, { id: 'c', name: 'Sabah FC' }, { id: 'd', name: 'Sin fichas CF' }];
  const f = proponerNombres([
    { title: 'Atletico de Madrid vs Real Betis Balompié Tickets 🇪🇸', participants: ['a', 'b'], comp: 'La Liga' },
    { title: 'Club Atlético de Madrid vs Real Betis Balompié Tickets 🇪🇸', participants: ['a', 'b'], comp: 'La Liga' },
    { title: 'Real Betis Balompié vs Club Atlético de Madrid Tickets 🇪🇸', participants: ['b', 'a'], comp: 'La Liga' },
    { title: 'Atletico de Madrid vs Sabah FC Champions League 🇪🇸', participants: ['a', 'c'], comp: 'Champions League' },
  ], P);
  const de = id => f.find(x => x.id === id);
  assert.equal(de('a').propuesta, 'Atlético de Madrid');
  assert.equal(de('b').propuesta, 'Real Betis');
  assert.equal(de('c').propuesta, 'Sabah'); // solo fuera, sin la competición
  assert.equal(de('d').propuesta, 'Sin fichas'); // sin fichas: el nombre de la lista, corto
});

test('tituloLimpio: Local vs Visitante, finales con Por definir y huecos', () => {
  const rm = { name: 'Real Madrid', nombreWeb: 'Real Madrid' }, ge = { name: 'Getafe CF', nombreWeb: 'Getafe' };
  const fin = { name: 'Final Champions League', nombreWeb: 'Final Champions League' }, tbd = { name: 'Por definir', codigo: 'TBDMAXX1', nombreWeb: 'Por definir' };
  assert.equal(tituloLimpio([rm, ge]).titulo, 'Real Madrid vs Getafe');
  assert.equal(tituloLimpio([fin, tbd]).titulo, 'Final Champions League');
  assert.match(tituloLimpio([rm, { name: 'Nuevo', nombreWeb: '' }]).motivo, /falta el nombre en la web de Nuevo/);
  assert.equal(tituloLimpio([]).titulo, '');
});

test('proponerNombres: correcciones revisadas y tildes de la lista', () => {
  const f = proponerNombres([
    { title: 'CD Leganes vs Paris FC Tickets', participants: ['l', 'p'], comp: '' },
    { title: 'Lech Poznan vs SD Eibar Tickets', participants: ['z', 'e'], comp: '' },
  ], [{ id: 'l', name: 'CD Leganes' }, { id: 'p', name: 'Paris FC' }, { id: 'z', name: 'Lech Poznań' }, { id: 'e', name: 'SD Eibar Women' }]);
  assert.deepEqual(f.map(x => x.propuesta), ['Leganés', 'Paris FC', 'Lech Poznań', 'Eibar Femenino']);
});
