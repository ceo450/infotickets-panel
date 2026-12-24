import test from 'node:test';
import assert from 'node:assert/strict';
import { diceQueVendemos, limpiar, problemas, fechaDelTexto, coste, errorFatal, leerRespuesta, hoyMadrid } from '../lib/textos.mjs';

const P = `<p>${'<strong>Arsenal</strong> beat Fulham 2-0 on Saturday in the <strong>Premier League</strong>. '.repeat(6).trim()}</p>`;

test('limpia vallas, h1, citas, enlaces y la marca del modelo', () => {
  const h = limpiar('```html\n<h1 class="x">Arsenal win</h1>\n' + P.replace('2-0', '2-0 ([bbc.com](https://bbc.com/a_(b))') + '\n<p>More on <a href="https://x.com">X</a>.</p>\n<!-- Content updated: 2020-01-01 -->\n```', '2026-12-28');
  assert.match(h, /^<h2>Arsenal win<\/h2>/);
  assert.ok(!/<a|```|2020-01-01|<h1/.test(h));
  assert.ok(h.endsWith('<!-- Content updated: 2026-12-28 -->'));
});
test('cita sencilla fuera y texto válido', () => {
  const h = limpiar('<h2>T</h2>' + P.replace('2-0', '2-0 ([bbc.com](https://bbc.com/a?utm_source=openai))'), '2026-12-28');
  assert.ok(!h.includes('bbc'));
  assert.deepEqual(problemas(h), []);
});
test('la marca en español la lee el tema y nuestra función', () => {
  const h = limpiar('<h2>T</h2>' + P, '2026-12-28', 'es');
  assert.ok(h.endsWith('<!-- Contenido actualizado: 2026-12-28 -->'));
  assert.equal(fechaDelTexto(h), '2026-12-28');
});
test('fecha: la última marca, o nada', () => {
  assert.equal(fechaDelTexto('<p>x</p><!-- Content updated: 2026-12-07 --></p>'), '2026-12-07');
  assert.equal(fechaDelTexto('<p>2026-12-07</p>'), '');
});
test('rechaza lo que no debe publicarse', () => {
  assert.ok(problemas('<h2>T</h2><p>corto</p>').length);
  assert.ok(problemas('<h2>T</h2>' + P + '<script>x</script>').some(x => /script/.test(x)));
  assert.ok(problemas('<h2>T</h2>' + P + '<p>cortado a mit').length);
  assert.ok(problemas('<h2>T</h2>' + P + '<p>I could not verify this.</p>').some(x => /modelo/.test(x)));
  assert.ok(problemas('Here is it <h2>T</h2>' + P).some(x => /titular/.test(x)));
});
test('coste con caché y búsquedas', () => {
  assert.ok(Math.abs(coste('gpt-6.1-terra', { input_tokens: 1e6, output_tokens: 1e6, input_tokens_details: { cached_tokens: 5e5 } }, 3) - (0.5 + 0.025 + 5 + 0.03)) < 1e-9);
  assert.throws(() => coste('otro', {}));
});
test('errores que paran todo y los que no', () => {
  assert.match(errorFatal(429, { error: { code: 'insufficient_quota' } }), /crédito/);
  assert.match(errorFatal(401, {}), /clave/);
  assert.equal(errorFatal(429, { error: { code: 'rate_limit_exceeded' } }), '');
  assert.equal(errorFatal(500, null), '');
});
test('lee la respuesta de la API', () => {
  const r = leerRespuesta({ status: 'completed', output: [{ type: 'reasoning' }, { type: 'web_search_call', action: { type: 'search', sources: [{ url: 'https://b.com' }, { url: 'https://a.com' }] } }, { type: 'web_search_call', action: { type: 'open_page' } }, { type: 'message', content: [{ type: 'output_text', text: '<h2>x</h2>', annotations: [{ type: 'url_citation', url: 'https://a.com' }] }] }] });
  assert.deepEqual(r, { texto: '<h2>x</h2>', busquedas: 1, fuentes: ['https://a.com', 'https://b.com'], completa: true });
});
test('la fecha es la de Madrid', () => assert.equal(hoyMadrid(new Date('2026-12-27T23:30:00Z')), '2026-12-28'));
test('Infotickets no vende: frases que no pasan y frases que sí', () => {
  assert.ok(diceQueVendemos('<p>Fans can buy <strong>Tickets</strong> for Arsenal on infotickets.com.</p>'));
  assert.ok(diceQueVendemos('<p>Pueden comprar <strong>entradas</strong> en infotickets.com.</p>'));
  assert.ok(!diceQueVendemos('<p>Fans can compare sellers of Arsenal <strong>Tickets</strong> on infotickets.com. You buy on the website of the seller.</p>'));
  assert.ok(!diceQueVendemos('<p>Compara vendedores de entradas en infotickets.com.</p>'));
});
