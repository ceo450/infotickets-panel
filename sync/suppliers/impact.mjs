// Lectura de catálogos de Impact por API (partner).
// Secretos: IMPACT_ACCOUNT_SID e IMPACT_AUTH_TOKEN (token de solo lectura, permisos Catalogs).
// Opcional: IMPACT_CATALOGS = "31734,34642" para fijar los catálogos; si no, se eligen por nombre.

const API = 'https://api.impact.com';
const sleep = ms => new Promise(r => setTimeout(r, ms));

export const hasCredentials = () => !!(process.env.IMPACT_ACCOUNT_SID && process.env.IMPACT_AUTH_TOKEN);

async function get(pathOrUrl, { raw = false } = {}) {
  const sid = process.env.IMPACT_ACCOUNT_SID, tok = process.env.IMPACT_AUTH_TOKEN;
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : API + pathOrUrl;
  for (let t = 1; ; t++) {
    const res = await fetch(url, { headers: { Accept: 'application/json', Authorization: 'Basic ' + Buffer.from(`${sid}:${tok}`).toString('base64') } });
    if ((res.status === 429 || res.status >= 500) && t <= 5) { await sleep(2000 * t); continue; }
    if (raw) { if (!res.ok) throw new Error(`Impact HTTP ${res.status} al descargar ${url.replace(API, '').replace(/\?.*/, '')}`); return Buffer.from(await res.arrayBuffer()); }
    const txt = await res.text();
    if (!res.ok) throw new Error(`Impact HTTP ${res.status} en ${url.replace(API, '')}: ${txt.slice(0, 300)}`);
    return JSON.parse(txt);
  }
}

export async function listCatalogs() {
  const sid = process.env.IMPACT_ACCOUNT_SID;
  const d = await get(`/Mediapartners/${sid}/Catalogs?PageSize=1000`);
  return (d.Catalogs || []).map(c => ({ id: String(c.Id), name: c.Name || '', campaign: c.CampaignName || c.AdvertiserName || '', items: +c.NumberOfItems || null, raw: c }));
}

// Cada catálogo viene en inglés, español y portugués con los mismos eventos: se usa el inglés.
export async function pickCatalogs(nameRe) {
  const all = await listCatalogs();
  const fixed = (process.env.IMPACT_CATALOGS || '').split(',').map(s => s.trim()).filter(Boolean);
  let chosen = fixed.length ? all.filter(c => fixed.includes(c.id)) : all.filter(c => nameRe.test(`${c.name} ${c.campaign}`));
  if (!fixed.length && chosen.some(c => /english/i.test(c.name))) chosen = chosen.filter(c => /english/i.test(c.name) || !/spanish|portuguese/i.test(c.name));
  return { all, chosen };
}

// Archivos del catálogo (formato del anunciante = el XML "CUSTOM", que trae fecha y equipos).
export async function catalogFiles(catalogId) {
  const sid = process.env.IMPACT_ACCOUNT_SID;
  const d = await get(`/Mediapartners/${sid}/Catalogs/${catalogId}/Files`);
  const list = d.Files || d.CatalogFiles || d.Items || (Array.isArray(d) ? d : []);
  return { raw: d, list };
}
const fileUrl = f => f.Url || f.DownloadUrl || f.FileUrl || f.Uri || f.Link || '';

// Descarga el archivo CUSTOM (XML) del catálogo y lo devuelve como texto; null si no hay.
export async function customXml(catalogId) {
  const { raw, list } = await catalogFiles(catalogId);
  const score = f => { const t = JSON.stringify(f).toLowerCase(); return (t.includes('custom') ? 4 : 0) + (t.includes('xml') ? 2 : 0) + (t.includes('advertiser') ? 1 : 0) - (t.includes('google') || t.includes('impact_format') ? 3 : 0); };
  const best = [...list].filter(f => fileUrl(f)).sort((a, b) => score(b) - score(a))[0];
  if (!best || score(best) < 2) return { xml: null, raw };
  const u = fileUrl(best);
  let buf = u.startsWith('http') && !u.includes('api.impact.com') ? Buffer.from(await (await fetch(u)).arrayBuffer()) : await get(u, { raw: true });
  if (buf[0] === 0x1f && buf[1] === 0x8b) buf = (await import('node:zlib')).gunzipSync(buf);
  return { xml: buf.toString('utf8'), raw, file: best };
}

// Devuelve los artículos del catálogo como objetos planos (mismas claves que el XML).
export async function catalogItems(catalogId) {
  const sid = process.env.IMPACT_ACCOUNT_SID;
  const out = [];
  let next = `/Mediapartners/${sid}/Catalogs/${catalogId}/Items?PageSize=1000`;
  while (next) {
    const d = await get(next);
    for (const it of d.Items || []) {
      // En la API, "Id" es el interno de Impact; el ID del evento del proveedor es CatalogItemId (prodsku).
      const o = { ...it };
      if (it.CatalogItemId != null) { o.ImpactId = it.Id; o.Id = it.CatalogItemId; }
      out.push(o);
    }
    next = d['@nextpageuri'] || d.NextPageUri || '';
  }
  return out;
}
