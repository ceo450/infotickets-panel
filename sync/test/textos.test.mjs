import test from 'node:test';
import assert from 'node:assert/strict';
import { REGLAS } from '../textos-reglas.mjs';
import { aplicarPanel, toca, proximoPartido, diceQueVendemos, limpiar, problemas, fechaDelTexto, coste, errorFatal, leerRespuesta, hoyMadrid } from '../lib/textos.mjs';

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
test('caducidad: marca propia antes de la fecha de actualización', () => {
  const h = limpiar('<h2>T</h2>' + P + '<!-- NEXT MATCH: 2027-01-03 -->', '2026-12-24', 'es', '2027-01-01');
  assert.ok(h.endsWith('<!-- valid until: 2027-01-01 -->\n<!-- Contenido actualizado: 2026-12-24 -->'));
  assert.equal(fechaDelTexto(h), '2026-12-24');
});
test('próximo partido: solo fechas creíbles', () => {
  assert.equal(proximoPartido('x <!-- NEXT MATCH: 2027-01-03 -->', '2026-12-24'), '2027-01-03');
  assert.equal(proximoPartido('<!-- NEXT MATCH: none -->', '2026-12-24'), '');
  assert.equal(proximoPartido('<!-- NEXT MATCH: 2026-12-20 -->', '2026-12-24'), '');
  assert.equal(proximoPartido('<!-- NEXT MATCH: 2027-13-45 -->', '2026-12-24'), '');
});
test('cuándo toca', () => {
  const F = { partidos: { minimoDias: 2, maximoDias: 7, caducaDias: 8 }, quincenal: { maximoDias: 14, caducaDias: 17 } };
  const c = (o = {}) => ({ activa: true, prompt: 'x', ritmo: 'partidos', antes: '<!-- Content updated: 2026-12-24 -->', proximo: '2026-12-27', ...o });
  assert.equal(toca(c(), '2026-12-27', F), '');                       // día de partido
  assert.match(toca(c(), '2026-12-28', F), /jugó/);                   // al día siguiente
  assert.equal(toca(c({ proximo: '2026-12-24' }), '2026-12-25', F), ''); // mínimo dos días
  assert.match(toca(c({ proximo: '2026-12-24' }), '2026-12-26', F), /jugó/);
  assert.match(toca(c({ proximo: '2027-01-10' }), '2026-12-31', F), /7 días/); // parón
  assert.equal(toca(c({ proximo: '' }), '2026-12-30', F), '');
  assert.equal(toca(c({ ritmo: 'quincenal' }), '2027-01-06', F), '');
  assert.match(toca(c({ ritmo: 'quincenal' }), '2027-01-07', F), /14 días/);
  assert.equal(toca(c({ activa: false, forzar: true }), '2027-01-30', F), ''); // apagada manda
  assert.equal(toca(c({ forzar: true }), '2026-12-24', F), 'forzada');
  assert.equal(toca(c({ antes: null }), '2026-12-24', F), 'sin texto');
});
test('las reglas publicadas son coherentes', () => {
  assert.ok(REGLAS.partidos.caducaDias > REGLAS.partidos.maximoDias && REGLAS.quincenal.caducaDias > REGLAS.quincenal.maximoDias);
  assert.ok(REGLAS.partidos.minimoDias >= 1 && REGLAS.topeDiario > 0);
  assert.doesNotThrow(() => coste(REGLAS.modelo, {}));
});
test('reglas del panel: mandan si tienen sentido, y el texto nunca caduca antes de rehacerse', () => {
  const r = aplicarPanel(REGLAS, { partidos: { maximoDias: 10, minimoDias: 'x', caducaDias: 5 }, quincenal: { maximoDias: 21 }, topeDiario: 999, modelo: 'inventado', textos: { equipos: ' Hola ' } });
  assert.equal(r.partidos.maximoDias, 10); assert.equal(r.partidos.minimoDias, REGLAS.partidos.minimoDias); assert.equal(r.partidos.caducaDias, 11);
  assert.equal(r.quincenal.caducaDias, 22); assert.equal(r.topeDiario, REGLAS.topeDiario); assert.equal(r.modelo, REGLAS.modelo);
  assert.deepEqual(r.textos, { todas: '', equipos: 'Hola', quincenales: '' });
  assert.deepEqual(aplicarPanel(REGLAS, null).partidos, REGLAS.partidos);
});
