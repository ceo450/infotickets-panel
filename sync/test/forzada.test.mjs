import test from 'node:test';
import assert from 'node:assert/strict';
import { forzadaPara, repartir } from '../lib/forzada.mjs';
const ops = [...Array(10)].map((_, i) => ({ id: i, compId: i % 2 ? 'arg' : 'esp' }));
test('sin petición: tope normal', () => { const r = repartir(ops, 3, null); assert.equal(r.ops.length, 3); assert.equal(r.resto.length, 7); });
test('petición por competición: entra entera y el resto con su tope', () => {
  const r = repartir(ops, 2, { compId: 'arg' });
  assert.equal(r.ops.filter(o => o.compId === 'arg').length, 5); assert.equal(r.ops.filter(o => o.compId === 'esp').length, 2); assert.equal(r.resto.length, 3); assert.equal(r.quedanForzadas, 0);
});
test('petición de todo, con tope de seguridad', () => {
  assert.equal(repartir(ops, 2, { compId: null }).ops.length, 10);
  const r = repartir(ops, 0, { compId: null }, 6); assert.equal(r.ops.length, 6); assert.equal(r.quedanForzadas, 4);
});
test('solo si ese proveedor está pendiente', () => {
  const p = { competicion: { id: 'arg', name: 'Liga' }, proveedores: { fta: 'pendiente', ticombo: { fecha: 'x' } } };
  assert.deepEqual(forzadaPara(p, 'fta'), { compId: 'arg', nombre: 'Liga' }); assert.equal(forzadaPara(p, 'ticombo'), null); assert.equal(forzadaPara(null, 'fta'), null);
});
