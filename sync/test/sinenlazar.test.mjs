import test from 'node:test';
import assert from 'node:assert/strict';
import { equiposSinEnlazar } from '../lib/normalizar.mjs';
test('Racing Club ↔ Racing Club de Avellaneda; no propone colecciones ya usadas ni femeninas', () => {
  const p = (name, codigo, coleccion = null) => ({ id: codigo, name, codigo, alias: [], coleccion });
  const r = equiposSinEnlazar([p('Racing Club', 'RACMAAR1'), p('Strasbourg', 'STRMAFR1', 'c2')],
    [{ id: 'c1', title: 'Racing Club de Avellaneda Tickets' }, { id: 'c2', title: 'Racing Club Strasbourg Tickets' }, { id: 'c3', title: 'Racing Club Women Tickets' }]);
  assert.equal(r.length, 1); assert.deepEqual(r[0].ids, ['c1']); assert.equal(r[0].seguro, false);
});
