import test from 'node:test';
import assert from 'node:assert/strict';
import { elegirActivos } from '../lib/turnos.mjs';
const p = (id, fecha, rev) => ({ id, fecha: fecha && { value: fecha + 'T20:00:00-04:00' }, rev: rev && { value: rev } });
const lista = [p('lejos-reciente', '2027-04-01', '2026-12-22'), p('jugado', '2026-12-20'), p('cerca', '2027-01-06', '2026-12-22'),
  p('hoy', '2026-12-23', '2026-12-22'), p('lejos-nunca', '2027-05-01'), p('lejos-antiguo', '2027-03-01', '2026-12-10'), p('sin-fecha', null, '2026-12-15')];
test('primero los próximos 14 días y luego los revisados hace más tiempo; los jugados no', () =>
  assert.deepEqual(elegirActivos(lista, { hoy: '2026-12-23', resto: 2 }).map(x => x.id), ['hoy', 'cerca', 'lejos-nunca', 'lejos-antiguo']));
test('sin tope entran todos los no jugados', () => assert.equal(elegirActivos(lista, { hoy: '2026-12-23', resto: Infinity }).length, 6));
