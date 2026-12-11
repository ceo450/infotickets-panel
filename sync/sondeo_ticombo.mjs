// Bloque 5, paso 4: ¿la API de Ticombo permite listar eventos sin buscar equipo a equipo?
// Prueba varias peticiones de solo lectura y apunta qué responde cada una. No cambia nada.
// Secreto: TICOMBO_API_KEY (la misma clave de ⚙️ Configuración del panel).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PROXY = 'https://ticombo-proxy.ceo-aed.workers.dev';   // el mismo proxy que usa el panel
const API = 'https://api.ticombo.com/v1';
const KEY = (process.env.TICOMBO_API_KEY || '').trim();
if (!KEY) { console.error('❌ Falta el secreto TICOMBO_API_KEY'); process.exit(1); }

const url = ep => `${PROXY}/?url=${encodeURIComponent(API + ep)}&apikey=${encodeURIComponent(KEY)}`;

// Busca en la respuesta cualquier campo que parezca un precio (price, minPrice, amount…).
function buscarPrecios(r) {
  const hits = [];
  (function walk(o, p) {
    if (!o || typeof o !== 'object' || hits.length > 15) return;
    for (const [k, v] of Object.entries(o)) {
      const q = p ? `${p}.${k}` : k;
      if (/price|amount|cost|currency|min|cheap|from/i.test(k) && (typeof v !== 'object' || v === null)) hits.push(`${q} = ${v}`);
      else walk(v, q);
    }
  })(r.completo ?? r.ejemplo, '');
  return hits;
}

async function probar(ep) {
  try {
    const r = await fetch(url(ep));
    const txt = await r.text();
    let d = null; try { d = JSON.parse(txt); } catch {}
    const lista = Array.isArray(d?.data) ? d.data : Array.isArray(d) ? d : null;
    const primero = lista?.[0] || null;
    return {
      peticion: ep, http: r.status,
      claves: d && typeof d === 'object' && !Array.isArray(d) ? Object.keys(d) : null,
      meta: d?.meta ?? d?.pagination ?? null,
      elementos: lista ? lista.length : null,
      categorias_vistas: lista ? [...new Set(lista.map(x => `${x.category || ''}/${x.subcategory || ''}`))].slice(0, 10) : null,
      ejemplo: primero ? Object.fromEntries(Object.entries(primero).filter(([, v]) => v !== null && v !== '').slice(0, 25)) : (d && !lista && r.ok ? d : null),
      completo: primero || (d && !lista && r.ok ? d : null),
      texto: lista ? undefined : txt.slice(0, 300),
    };
  } catch (e) { return { peticion: ep, error: e.message }; }
}

const PRUEBAS = [
  '/events?limit=5',
  '/events?limit=5&page=2',
  '/events?category=sports&limit=5',
  '/events?subcategory=football&limit=5',
  '/events?category=football&limit=5',
  '/events?categoryId=football&limit=5',
  '/events?type=football&limit=5',
  '/events?from=2027-01-01&to=2027-01-31&limit=5',
  '/categories',
  '/entities?limit=5',
  '/entities?category=football&limit=5',
  '/entities?name=Real%20Madrid&limit=3',
];

(async () => {
  const out = [];
  for (const ep of PRUEBAS) { out.push(await probar(ep)); await new Promise(r => setTimeout(r, 400)); }
  // Si la búsqueda por nombre funciona, probamos los eventos de esa entidad para ver el total
  const rm = out.find(o => o.peticion.startsWith('/entities?name='));
  const ent = rm?.ejemplo?.entityId;
  if (ent) out.push(await probar(`/events?entityId=${ent}&limit=5`));
  // ¿Dónde está el precio? Probamos con un partido concreto.
  const evId = out[out.length - 1]?.ejemplo?.eventId;
  if (evId) {
    for (const ep of [`/events/${evId}`, `/events/${evId}/listings`, `/listings?eventId=${evId}&limit=5`, `/events/${evId}/tickets`,
      `/tickets?eventId=${evId}&limit=5`, `/events/${evId}/prices`, `/offers?eventId=${evId}&limit=5`, `/events/${evId}/offers`,
      `/events?entityId=${ent}&limit=2&includePrices=true`, `/events?entityId=${ent}&limit=2&withPrices=true`]) {
      const r = await probar(ep);
      r.campos_de_precio = r.ejemplo || r.texto ? buscarPrecios(r) : [];
      out.push(r); await new Promise(z => setTimeout(z, 400));
    }
  }
  out.forEach(o => { delete o.completo; if (o.ejemplo) { for (const k of ['ticketCategories', 'ticketSections', 'ticketTypes', 'restrictions', 'venue']) delete o.ejemplo[k]; } });
  const txt = JSON.stringify(out, null, 2);
  console.log(txt);
  fs.mkdirSync(path.join(DIR, 'informe'), { recursive: true });
  fs.writeFileSync(path.join(DIR, 'informe', 'sondeo_ticombo.json'), txt);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const tabla = out.map(o => `| \`${o.peticion}\` | ${o.http ?? o.error} | ${o.elementos ?? '—'} | ${o.meta ? JSON.stringify(o.meta).slice(0, 120) : '—'} | ${(o.campos_de_precio || o.categorias_vistas || []).join(', ').slice(0, 200)} |`).join('\n');
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Sondeo de la API de Ticombo\n\n| Petición | HTTP | Elementos | Total / páginas | Categorías vistas / campos de precio |\n|---|---|---|---|---|\n${tabla}\n\nDetalle completo en Artifacts → informe (sondeo_ticombo.json).\n`);
  }
})();
