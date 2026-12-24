// Textos semanales de colecciones (custom.ai_response), con OpenAI y búsqueda web.
// Sustituye al workflow "ai-collection-content" de Innovate Group.
//
//   node textos.mjs --colecciones a,b,c           prueba: genera y deja un informe, no toca Shopify
//   node textos.mjs --escribir [--colecciones …]  genera y guarda en Shopify (inglés y español)
//   node textos.mjs --deshacer fichero.json       devuelve los textos anteriores
//   Otras: --modelo X  --max N  --tope USD  --forzar (rehace también las que ya llevan la fecha de hoy)
//
// Entran las colecciones con custom.ai_enabled = true y custom.ai_prompt relleno.
// Si un texto falla o no pasa el control, se queda el que había: el tema lo oculta solo a los 8 días.
import fs from 'node:fs';
import { gql } from './lib/shopify.mjs';
import { REGLA_NO_VENDEMOS, limpiar, problemas, fechaDelTexto, coste, errorFatal, leerRespuesta, hoyMadrid, soloTexto, PRECIOS } from './lib/textos.mjs';

const arg = n => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? '' : (process.argv[i + 1] || ''); };
const flag = n => process.argv.includes(`--${n}`);
const ESCRIBIR = flag('escribir'), FORZAR = flag('forzar');
const MODELO = arg('modelo') || 'gpt-6.1-terra';
const MODELO_ES = 'gpt-6.1-terra'; // traducción: sin búsqueda, cuesta décimas de céntimo
const TOPE = Number(arg('tope') || 5), MAX = Number(arg('max') || 0), A_LA_VEZ = 5;
const SOLO = arg('colecciones').split(',').map(s => s.trim().replace(/[?#].*$/, '').replace(/\/$/, '').split('/').pop()).filter(Boolean);
const HOY = hoyMadrid();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
fs.mkdirSync('informe', { recursive: true });

let gastado = 0, parada = '';

async function openai(cuerpo) {
  for (let t = 1; ; t++) {
    let status = 0, d = null;
    try {
      const r = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
        body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(280000),
      });
      status = r.status; d = await r.json().catch(() => null);
      if (r.ok && d) {
        const x = leerRespuesta(d);
        x.usd = coste(cuerpo.model, d.usage, x.busquedas); gastado += x.usd;
        return x;
      }
    } catch (e) { d = { error: { message: String(e.message || e) } }; }
    const fatal = errorFatal(status, d);
    if (fatal) { parada ||= fatal; throw new Error(fatal); }
    if (t >= 4 || (status >= 400 && status < 500 && status !== 429 && status !== 408)) throw new Error(`OpenAI ${status || 'sin respuesta'}: ${(d?.error?.message || '').slice(0, 200)}`);
    await sleep(8000 * t * t);
  }
}

async function generar(c) {
  let usd = 0, malo = [];
  for (let t = 1; t <= 2; t++) {
    if (parada) throw new Error(parada);
    const r = await openai({
      model: MODELO, input: `${c.prompt}\n\n${REGLA_NO_VENDEMOS}\n\nToday's date is ${HOY} (Europe/Madrid).${malo.length ? '\nReturn only the raw HTML article: one headline, complete paragraphs, no links, no notes. Do not say that tickets are bought on infotickets.com.' : ''}`,
      tools: [{ type: 'web_search', search_context_size: 'low' }], tool_choice: 'auto', max_tool_calls: 8, include: ['web_search_call.action.sources'],
      reasoning: { effort: 'low' }, max_output_tokens: 9000,
    });
    usd += r.usd;
    const html = limpiar(r.texto, HOY);
    malo = problemas(html);
    if (!r.completa) malo.unshift('respuesta incompleta');
    if (!r.busquedas) malo.unshift('no ha buscado en internet');
    if (!malo.length) return { html, usd, busquedas: r.busquedas, fuentes: r.fuentes };
  }
  throw Object.assign(new Error(`No pasa el control: ${malo.join('; ')}`), { usd });
}

async function traducir(html) {
  const r = await openai({
    model: MODELO_ES, reasoning: { effort: 'low' }, max_output_tokens: 6000,
    instructions: 'Translate this HTML article about event tickets into natural Spanish from Spain. Keep every HTML tag, name, score, date and time exactly as they are, without converting time zones. Write dates in Spanish and times in 24-hour format, with the time zone in Spanish: "7pm UK time" is "19:00 (hora del Reino Unido)", "local time" is "hora local". "Tickets" is "entradas". infotickets.com compares sellers and does not sell, so never write "comprar en infotickets.com". Add nothing, remove nothing. Return only the raw HTML.',
    input: html.replace(/<!--[\s\S]*?-->/g, '').trim(),
  });
  const es = limpiar(r.texto, HOY, 'es'), malo = problemas(es);
  if (!r.completa) malo.unshift('respuesta incompleta');
  if (malo.length) throw new Error(`Español: ${malo.join('; ')}`);
  return { es, usd: r.usd };
}

const errores = l => { if (l?.length) throw new Error(`Shopify: ${l.map(e => e.message).join('; ')}`); };

async function guardarEn(id, valor) {
  const d = await gql(`mutation($m:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$m){ metafields{ id } userErrors{ message } } }`,
    { m: [{ ownerId: id, namespace: 'custom', key: 'ai_response', type: 'multi_line_text_field', value: valor }] });
  errores(d.metafieldsSet.userErrors);
  return d.metafieldsSet.metafields[0].id;
}
async function guardarEs(metafieldId, valor) {
  const d = await gql(`query($id:ID!){ translatableResource(resourceId:$id){ translatableContent{ key digest } } }`, { id: metafieldId });
  const digest = d.translatableResource?.translatableContent.find(x => x.key === 'value')?.digest;
  if (!digest) throw new Error('Shopify: el texto no admite traducción');
  const r = await gql(`mutation($id:ID!,$t:[TranslationInput!]!){ translationsRegister(resourceId:$id, translations:$t){ userErrors{ message } } }`,
    { id: metafieldId, t: [{ key: 'value', locale: 'es', value: valor, translatableContentDigest: digest }] });
  errores(r.translationsRegister.userErrors);
}

async function cargar() {
  const out = []; let a = null;
  do {
    const d = await gql(`query($a:String){ collections(first:50, after:$a, sortKey:ID){ pageInfo{ hasNextPage endCursor } nodes{ id handle title
      en: metafield(namespace:"custom", key:"ai_enabled"){ value } pr: metafield(namespace:"custom", key:"ai_prompt"){ value } re: metafield(namespace:"custom", key:"ai_response"){ id value } } } }`, { a });
    for (const n of d.collections.nodes) out.push({ id: n.id, handle: n.handle, title: n.title, activa: n.en?.value === 'true', prompt: n.pr?.value?.trim() || '', antes: n.re?.value ?? null, mf: n.re?.id || null });
    a = d.collections.pageInfo.hasNextPage ? d.collections.pageInfo.endCursor : null;
  } while (a);
  return out;
}

async function deshacer(fichero) {
  const l = JSON.parse(fs.readFileSync(fichero, 'utf8')); let n = 0;
  for (const x of l) {
    if (x.antes == null) { console.log(`- ${x.handle}: antes no tenía texto, se deja el nuevo`); continue; }
    const mf = await guardarEn(x.id, x.antes);
    if (x.antesEs) await guardarEs(mf, x.antesEs);
    n++;
  }
  console.log(`Devueltos ${n} textos.`);
}

async function avisar(asunto, html) {
  if (!process.env.MAKE_WEBHOOK_URL) return;
  const r = await fetch(process.env.MAKE_WEBHOOK_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tipo: 'alerta', asunto, html, captura_nombre: '', captura_base64: '' }) }).catch(() => null);
  if (!r?.ok) console.log('No se ha podido enviar el email de aviso.');
}

async function principal() {
  if (!PRECIOS[MODELO]) throw new Error(`Modelo no permitido: ${MODELO}`);
  if (!process.env.OPENAI_API_KEY) throw new Error('Falta el secreto OPENAI_API_KEY.');
  const todas = await cargar();
  const noEstan = SOLO.filter(h => !todas.some(c => c.handle === h));
  if (noEstan.length) throw new Error(`No existen estas colecciones: ${noEstan.join(', ')}`);
  let lista = todas.filter(c => c.prompt && (SOLO.length ? SOLO.includes(c.handle) : c.activa));
  const encendidas = lista.length;
  if (ESCRIBIR && !FORZAR) lista = lista.filter(c => fechaDelTexto(c.antes) !== HOY);
  lista.sort((x, y) => fechaDelTexto(x.antes).localeCompare(fechaDelTexto(y.antes))); // primero las más viejas
  if (MAX) lista = lista.slice(0, MAX);
  console.log(`${encendidas} colecciones, ${lista.length} por hacer. Modelo ${MODELO}, tope ${TOPE} $, ${ESCRIBIR ? 'ESCRIBE en Shopify' : 'prueba, no escribe'}.`);

  const res = [], copia = []; let i = 0;
  const trabajar = async () => {
    while (i < lista.length && !parada) {
      if (gastado >= TOPE) { parada = `Se ha llegado al tope de gasto de esta ejecución (${TOPE} $).`; break; }
      const c = lista[i++], r = { handle: c.handle, title: c.title, usd: 0 };
      res.push(r);
      try {
        Object.assign(r, await generar(c));
        try { const t = await traducir(r.html); r.es = t.es; r.usd += t.usd; } catch (e) { r.avisoEs = e.message; }
        if (ESCRIBIR) {
          let antesEs = null;
          if (c.mf) antesEs = (await gql(`query($id:ID!){ translatableResource(resourceId:$id){ translations(locale:"es"){ key value } } }`, { id: c.mf })).translatableResource?.translations.find(x => x.key === 'value')?.value || null;
          copia.push({ id: c.id, handle: c.handle, antes: c.antes, antesEs });
          fs.writeFileSync('informe/deshacer.json', JSON.stringify(copia));
          const mf = await guardarEn(c.id, r.html); r.guardado = true;
          if (r.es) try { await guardarEs(mf, r.es); } catch (e) { r.avisoEs = e.message; }
        }
        console.log(`✓ ${c.handle} (${r.busquedas} búsquedas, ${r.usd.toFixed(3)} $)${r.avisoEs ? ` · ${r.avisoEs}` : ''}`);
      } catch (e) { r.error = e.message; r.usd ||= e.usd || 0; console.log(`✗ ${c.handle}: ${e.message}`); }
    }
  };
  await Promise.all(Array.from({ length: A_LA_VEZ }, trabajar));

  const bien = res.filter(r => r.html && !r.error), mal = res.filter(r => r.error), sinEs = bien.filter(r => r.avisoEs), pend = lista.length - bien.length - mal.length;
  const media = bien.length ? gastado / bien.length : 0;
  const L = [`# Textos de colecciones · ${HOY}`, '', `**${bien.length} bien, ${mal.length} con fallo, ${pend} sin empezar.** ${ESCRIBIR ? 'Guardados en Shopify.' : 'Prueba: no se ha cambiado nada.'}`, '',
    `Gasto estimado: ${gastado.toFixed(2)} $ (${media.toFixed(3)} $ por texto). Modelo: ${MODELO}.`];
  if (parada) L.push('', `## ⛔ Parada: ${parada}`);
  if (mal.length) L.push('', '## Fallos (se queda el texto anterior)', ...mal.map(r => `- ${r.title} (${r.handle}): ${r.error}`));
  if (sinEs.length) L.push('', '## Sin español', ...sinEs.map(r => `- ${r.title}: ${r.avisoEs}`));
  const detalle = bien.flatMap(r => ['', `## ${r.title}`, `${r.busquedas} búsquedas · ${r.usd.toFixed(3)} $ · ${soloTexto(r.html).split(' ').length} palabras`, '', r.html, ...(r.es ? ['', '### Español', '', r.es] : []), '', 'Fuentes:', ...(r.fuentes.length ? r.fuentes.map(f => `- ${f}`) : ['- (el modelo no las ha listado)'])]);
  fs.writeFileSync('informe/informe.md', [...L, ...detalle].join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, [...L, ...(bien.length <= 10 ? detalle : [])].join('\n'));
  console.log(L.join('\n')); if (bien.length <= 10) console.log(detalle.join('\n'));

  if (ESCRIBIR && (parada || mal.length))
    await avisar(`[Infotickets] Textos de colecciones: ${parada ? 'se ha parado' : `${mal.length} con fallo`}`,
      `<div style="font-family:Arial,sans-serif;color:#111827"><p>${bien.length} textos renovados, ${mal.length} con fallo y ${pend} sin empezar.</p>${parada ? `<p><b>${esc(parada)}</b></p>` : ''}${mal.length ? `<ul>${mal.slice(0, 50).map(r => `<li>${esc(r.title)}: ${esc(r.error)}</li>`).join('')}</ul>` : ''}<p>Donde ha fallado se queda el texto anterior.</p>${process.env.RUN_URL ? `<p><a href="${esc(process.env.RUN_URL)}">Ver la ejecución</a></p>` : ''}</div>`);
  if (parada || mal.length > lista.length * 0.2) process.exitCode = 1;
}

(arg('deshacer') ? deshacer(arg('deshacer')) : principal()).catch(async e => {
  console.error(e.message);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## ❌ ${e.message}\n`);
  if (ESCRIBIR) await avisar('[Infotickets] Textos de colecciones: no ha podido empezar', `<p>${esc(e.message)}</p>`);
  process.exitCode = 1;
});
