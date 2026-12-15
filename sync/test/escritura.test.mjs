// Pruebas de la escritura (paso 5) con datos simulados y un Shopify falso (npm test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { plan } from '../lib/match.mjs';
import { preparar, aplicar, revertir, fechaHora, desfase, ETIQUETA_PENDIENTE } from '../lib/escritura.mjs';
import * as fta from '../suppliers/fta.mjs';

const j = f => JSON.parse(fs.readFileSync(new URL(`./datos/${f}`, import.meta.url)));
const datos = () => {
  const suppliers = j('suppliers.json'), participants = j('participants.json'), products = j('products.json');
  const supplier = suppliers.find(s => s.handle === 'fta-tickets');
  const events = fta.toEvents(fta.parseXml(fs.readFileSync(new URL('./datos/fta.xml', import.meta.url), 'utf8')), { usdToEur: 0.9 });
  return { supplier, participants, products, events };
};
const run = (opts = {}) => {
  const d = datos();
  const rows = plan(d.events, { ...d, today: '2026-11-30', ...opts });
  return { ...d, rows, prep: preparar(rows, { ...d, ...opts }) };
};

// Shopify falso: guarda las llamadas y responde sin errores
function fakeShopify() {
  const calls = [];
  let n = 100;
  const gql = async (q, v) => {
    calls.push({ q, v });
    if (q.includes('metafieldsSet')) return { metafieldsSet: { userErrors: [] } };
    if (q.includes('metafieldsDelete')) return { metafieldsDelete: { userErrors: [] } };
    if (q.includes('productCreate')) { n++; return { productCreate: { product: { id: `gid://shopify/Product/${n}`, title: v.p.title, handle: v.p.handle, variants: { nodes: [{ id: `gid://shopify/ProductVariant/${n}` }] } }, userErrors: [] } }; }
    if (q.includes('productVariantsBulkUpdate')) return { productVariantsBulkUpdate: { userErrors: [] } };
    if (q.includes('product(id')) return { product: { status: 'DRAFT' } };
    if (q.includes('productDelete')) return { productDelete: { userErrors: [] } };
    throw new Error('consulta inesperada');
  };
  return { gql, calls };
}

test('hora local con el desfase fijo -04:00, como el resto de fichas', () => {
  assert.equal(desfase(), '-04:00');
  assert.equal(fechaHora('2026-12-15', null, '2026-12-13T21:30:00-03:00'), '2026-12-15T21:30:00-04:00');
  assert.equal(fechaHora('2026-12-15', '19:00', ''), '2026-12-15T19:00:00-04:00');
  assert.equal(fechaHora('2026-12-15', null, ''), '2026-12-15T00:00:00-04:00');
});

test('actualizar precio → solo el campo de precio, con el valor anterior para deshacer', () => {
  const { prep } = run();
  const o = prep.ops.find(o => o.productId === 'gid://shopify/Product/1');
  assert.ok(o, 'la ficha 1 tiene cambio');
  const prov = o.set.filter(s => s.namespace === 'suppliers');
  assert.deepEqual(prov.map(s => s.key), ['fta_price_from']);
  assert.ok(o.set.every(s => s.namespace === 'suppliers' || ['estadio', 'ubicacion', 'country'].includes(s.key)), 'lo demás solo son huecos rellenados');
  assert.equal(JSON.parse(prov[0].value).currency_code, 'EUR');
  assert.equal(o.antes.find(a => a.key === 'fta_price_from').value, '{"amount":"61.00","currency_code":"EUR"}');
});

test('enriquecer → id, enlace, precio y proveedor activo añadido sin perder Ticombo', () => {
  const { prep } = run();
  const o = prep.ops.find(o => o.productId === 'gid://shopify/Product/3');
  const act = JSON.parse(o.set.find(s => s.key === 'active').value);
  assert.deepEqual(act, ['gid://shopify/Metaobject/579664609619', 'gid://shopify/Metaobject/583263945043']);
  assert.ok(o.set.some(s => s.key === 'fta_url' && /subId2=20261220PALMABR1CORMABR1/.test(s.value)));
  assert.equal(o.antes.find(a => a.key === 'fta_url').value, null);
});

test('cambio de fecha → match_key y date_and_time nuevos; el SKU no se toca', () => {
  const { rows, prep } = run();
  const r = rows.find(r => r.evento?.id === '2002');
  const o = prep.ops.find(o => o.productId === r.ficha.id);
  assert.match(o.set.find(s => s.key === 'match_key').value, /^2026-12-15\|/);
  assert.match(o.set.find(s => s.key === 'date_and_time').value, /^2026-12-15T/);
  assert.ok(!o.set.some(s => /sku/i.test(s.key)));
});

test('crear → borrador pendiente, plantilla antigua con el enlace del proveedor, colecciones y SKU', () => {
  const { prep } = run();
  const o = prep.ops.find(o => o.product && o.sku === '20270412RIVMAAR1BOCMAAR1');
  assert.equal(o.product.status, 'DRAFT');
  assert.ok(o.product.tags.includes(ETIQUETA_PENDIENTE));
  assert.equal(o.product.templateSuffix, 'viagogo-products');
  const mf = Object.fromEntries(o.product.metafields.map(m => [m.key, m.value]));
  assert.equal(mf.viagogo_url, mf.fta_url);
  assert.equal(mf.match_key, '2027-04-12|RIVMAAR1|BOCMAAR1');
  assert.equal(JSON.parse(mf.participants).length, 2);
  assert.ok(o.product.collectionsToJoin.length >= 1);
  assert.match(o.product.title, /🇦🇷$/);
});

test('ficha rechazada → no se vuelve a proponer', () => {
  const { rows } = run({ rechazadas: new Set(['2027-04-12|RIVMAAR1|BOCMAAR1']) });
  const r = rows.find(r => r.evento?.id === '2004');
  assert.equal(r.accion, 'fuera'); assert.match(r.motivo, /rechazada/);
});

test('tope de cambios: primero lo automático, las fichas nuevas después', () => {
  const { prep } = run({ max: 1 });
  assert.equal(prep.ops.length, 1);
  assert.ok(prep.ops[0].set, 'el primero es un cambio de ficha existente');
  assert.ok(prep.avisos.some(a => /Tope de 1/.test(a)));
});

test('freno de bajas: si salen demasiadas, no se quita ninguna', () => {
  const d = datos();
  const rows = Array.from({ length: 5 }, (_, i) => ({ accion: 'quitar', evento: null, ficha: { id: 'gid://shopify/Product/1' }, cambios: [{ campo: 'active' }] }));
  const p = preparar(rows, { ...d, products: d.products });
  assert.equal(p.ops.length, 0);
  assert.ok(p.avisos.some(a => /Freno de seguridad/.test(a)));
});

test('aplicar y deshacer con Shopify falso', async () => {
  const { prep } = run();
  const f = fakeShopify();
  const res = await aplicar(prep.ops, { gql: f.gql });
  assert.equal(res.errores.length, 0);
  assert.ok(res.deshacer.creadas.length >= 1);
  const sku = f.calls.find(c => c.q.includes('productVariantsBulkUpdate')).v.v[0];
  assert.equal(sku.inventoryItem.tracked, false);
  const r = await revertir(res.deshacer, { gql: f.gql });
  assert.equal(r.ko, 0);
  assert.ok(f.calls.some(c => c.q.includes('metafieldsDelete')), 'borra los campos que antes no existían');
  assert.ok(f.calls.some(c => c.q.includes('productDelete')), 'borra los borradores creados');
});

test('rellenar huecos: pone estadio y país si faltan, nunca sobrescribe', () => {
  const d = datos();
  const pr = d.products.find(p => p.id === 'gid://shopify/Product/1');
  const rows = [
    { accion: 'sin cambios', ficha: { id: pr.id }, cambios: [], evento: { id: '1872', venue: 'Maracanã', city: 'Rio de Janeiro', country: 'BR' } },
  ];
  pr.estadio = ''; pr.ubicacion = 'Rio de Janeiro'; pr.country = '';
  const p = preparar(rows, d);
  assert.equal(p.ops.length, 1);
  assert.equal(p.ops[0].accion, 'rellenar');
  assert.deepEqual(p.ops[0].set.map(s => [s.key, s.value]), [['estadio', 'Maracanã'], ['country', 'BR']]);
  pr.estadio = 'Estadio do Maracanã'; pr.country = 'BR';
  assert.equal(preparar(rows, d).ops.length, 0, 'con todo relleno no toca nada');
});

test('competición: la ficha nueva la lleva si el proveedor la da (o la etiqueta sin-competicion); la existente no se cambia', () => {
  const d = datos();
  const rows = plan(d.events, { ...d, today: '2026-11-30' });
  const crear = rows.find(r => r.accion === 'crear' && r.propuesta?.sku === '20270412RIVMAAR1BOCMAAR1');
  crear.evento.competicion = 'Liga Profesional';
  const competiciones = [{ id: 'gid://shopify/Metaobject/LPA', name: 'Liga Profesional (Argentina)', alias: ['Liga Profesional'] }];
  let o = preparar([crear], { ...d, competiciones }).ops[0];
  assert.ok(o.product.metafields.some(m => m.key === 'competition' && m.value === 'gid://shopify/Metaobject/LPA'));
  assert.ok(!o.product.tags.includes('sin-competicion'));
  crear.evento.competicion = '';
  o = preparar([crear], { ...d, competiciones }).ops[0];
  assert.ok(o.product.tags.includes('sin-competicion'));
  // ficha existente que ya tiene competición: no se toca
  const pr = d.products[0];
  pr.competition = 'gid://shopify/Metaobject/OTRA'; pr.estadio = 'X'; pr.ubicacion = 'Y'; pr.country = 'AR';
  const r = { accion: 'sin cambios', ficha: { id: pr.id }, cambios: [], evento: { id: '1', competicion: 'Liga Profesional' } };
  assert.equal(preparar([r], { ...d, competiciones }).ops.length, 0);
});
