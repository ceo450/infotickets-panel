import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leerOfertaHtml, paginaDesdeEnlace } from '../suppliers/ticombo_web.mjs';
const html = o => `<html><script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': [{ '@type': 'SportsEvent', name: 'X', offers: o }] })}</script></html>`;
test('con entradas: precio y moneda', () => assert.deepEqual(leerOfertaHtml(html({ '@type': 'Offer', availability: 'http://schema.org/OnlineOnly', priceCurrency: 'EUR', price: 23 })), { estado: 'disponible', precio: 23, moneda: 'EUR' }));
test('sin entradas: agotado', () => assert.equal(leerOfertaHtml(html({ '@type': 'Offer', availability: 'https://schema.org/SoldOut' })).estado, 'agotado'));
test('sin datos: desconocido', () => assert.equal(leerOfertaHtml('<html></html>').estado, 'desconocido'));
test('dirección de la página desde el enlace de afiliado', () => assert.equal(
  paginaDesdeEnlace('https://ticombo.prf.hn/click/camref:1011l4ZQWz/pubref:Web/ar:X/[p_id:abc]/destination:https%3A%2F%2Fwww.ticombo.com%2Fen%2Fsports-tickets%2Ffootball-tickets%2Fa-vs-b-123%2Fabc'),
  'https://www.ticombo.com/en/sports-tickets/football-tickets/a-vs-b-123/abc'));
