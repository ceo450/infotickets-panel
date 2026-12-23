import test from 'node:test';
import assert from 'node:assert/strict';
import { codigosCambiados } from '../lib/normalizar.mjs';
const n = (v, es) => ({ title: 'x', status: 'ACTIVE', pais: v && { id: 'm', value: v, translations: es ? [{ key: 'value', value: es }] : [] } });
test('AD traducido como AN se detecta; igual o sin traducir, no', () => {
  assert.equal(codigosCambiados(n('AD', 'AN'), 'pais')[0].antes, 'AN');
  for (const x of [n('ES', 'ES'), n('ES'), n(null)]) assert.deepEqual(codigosCambiados(x, 'pais'), []);
});
