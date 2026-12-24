// Ensayo (24 dic): compara la fecha y hora de cada ficha con la de Ticombo. Solo lee.
import * as shopify from './lib/shopify.mjs';
import * as ticombo from './suppliers/ticombo.mjs';
const items = (await ticombo.leerCatalogo()).items;
const ev = new Map(ticombo.toEvents(items).map(e => [e.id, e]));
const nodes = []; let a = null;
do {
  const d = await shopify.gql(`query($a:String){ products(first:100, after:$a, query:"status:active OR status:draft"){ pageInfo{hasNextPage endCursor} nodes{ title handle createdAt variants(first:1){nodes{sku}} desc:metafield(namespace:"global",key:"description_tag"){value} status templateSuffix dt:metafield(namespace:"my_fields",key:"date_and_time"){value updatedAt} mk:metafield(namespace:"event",key:"match_key"){value} t:metafield(namespace:"suppliers",key:"ticombo_event_id"){value} } } }`, { a });
  nodes.push(...d.products.nodes); a = d.products.pageInfo.hasNextPage ? d.products.pageInfo.endCursor : null;
} while (a);
const inc = (o, k) => { o[k] = (o[k] || 0) + 1; };
const hoy = new Date().toISOString().slice(0, 10);
const nyOff = iso => { const s = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'longOffset' }).formatToParts(new Date(iso)).find(p => p.type === 'timeZoneName').value; return s.replace('GMT', ''); };
const H = { total: nodes.length, sinFecha: 0, pasadas: 0, porTipo: {}, dif: {}, dif_mk: {}, relleno: {}, ejemplos: {} };
for (const n of nodes) {
  const v = n.dt?.value; if (!v) { H.sinFecha++; continue; }
  const m = v.match(/^(\d{4}-\d\d-\d\d)T(\d\d:\d\d):\d\d(.*)$/); if (!m) { inc(H.porTipo, 'raro ' + v); continue; }
  if (m[1] < hoy) { H.pasadas++; continue; }
  const inv = nyOff(`${m[1]}T12:00:00Z`) === '-05:00' ? 'invierno' : 'verano', tipo = `${inv} ${m[3]} ${n.mk ? 'partido' : 'otro'}`;
  inc(H.porTipo, tipo); inc(H.relleno[tipo] ||= {}, m[2]);
  if (n.mk) inc(H.dif_mk, `${tipo}: ${Math.round((Date.parse(m[1]) - Date.parse(n.mk.value.split('|')[0])) / 864e5)} días respecto a match_key`);
  const e = ev.get(n.t?.value);
  if (n.t?.value) {
    const k = !e ? 'no está en el catálogo' : e.porConfirmar ? 'fecha por confirmar' : !e.time ? 'hora por confirmar' : `${Math.round((Date.parse(`${m[1]}T${m[2]}Z`) - Date.parse(`${e.date}T${e.time}Z`)) / 6e4)} min`;
    inc(H.dif[tipo] ||= {}, k); ((H.ejemplos[`${tipo} ${k}`] ||= []).length < 3) && H.ejemplos[`${tipo} ${k}`].push(`${n.title}: ${v} / ${e ? `${e.date} ${e.time} (${e.zona || ''})` : '—'}`);
  }
}

const G = {}, BL = {}, SK = {}, ej = [];
for (const e of ev.values()) if (e.time && !e.porConfirmar) inc(BL, `${e.comp}|${e.date}|${e.time}`);
for (const n of nodes) {
  const v = n.dt?.value, m = v?.match(/^(\d{4}-\d\d-\d\d)T(\d\d:\d\d):\d\d(.*)$/); if (!m || m[1] < hoy || m[3] !== '-05:00') continue;
  const e = ev.get(n.t?.value), mes = n.dt.updatedAt.slice(0, 10), sku = (n.variants.nodes[0]?.sku || '').slice(0, 8).replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3');
  if (e?.time && !e.porConfirmar) { const d = Math.round((Date.parse(`${m[1]}T${m[2]}Z`) - Date.parse(`${e.date}T${e.time}Z`)) / 6e4); if (d === 0 || d === -60) inc(G[mes] ||= {}, d + ' min'); }
  else if (!n.mk) { inc(G[mes] ||= {}, 'otro'); inc(SK, `${m[2] === '23:00' ? '23:00' : m[2] === '22:59' ? '22:59' : 'otra hora'} · sku ${Math.round((Date.parse(sku) - Date.parse(m[1])) / 864e5)} días`); if (ej.length < 25 && Math.random() < .05) ej.push(`${n.title} ${v} sku ${sku} upd ${mes}`); }
}
for (const k of Object.keys(G).sort()) console.log('DIA', k, JSON.stringify(G[k]));
console.log('SKU', JSON.stringify(SK)); ej.forEach(x => console.log('EJ', x));
const b = Object.entries(BL).filter(([, c]) => c >= 4).sort((x, y) => y[1] - x[1]); console.log('BLOQUES', b.length, b.slice(0, 40).map(([k, c]) => `${k}=${c}`).join('  '));
const top = (o, n) => Object.entries(o).sort((x, y) => y[1] - x[1]).slice(0, n).map(([k, c]) => `${k}=${c}`).join('  ');
console.log(`TOTAL ${H.total} · sin fecha ${H.sinFecha} · pasadas ${H.pasadas}`);
console.log('TIPOS', top(H.porTipo, 30)); console.log('MATCH_KEY', top(H.dif_mk, 30));
for (const t in H.relleno) console.log('HORAS', t, '→', top(H.relleno[t], 14));
for (const t in H.dif) { console.log('DIF', t, '→', top(H.dif[t], 16)); Object.keys(H.dif[t]).sort((x, y) => H.dif[t][y] - H.dif[t][x]).slice(0, 7).forEach(k => console.log('   ej', k, '·', H.ejemplos[`${t} ${k}`].join(' | '))); }
const g = nodes.find(n => n.handle === 'real-madrid-cf-vs-getafe-cf-tickets'); console.log('GETAFE', JSON.stringify(g), JSON.stringify(ev.get(g?.t?.value) || null));
