// Lectura de catálogos de Impact por API (partner).
// Secretos: IMPACT_ACCOUNT_SID e IMPACT_AUTH_TOKEN (token de solo lectura, permisos Catalogs).
// Opcional: IMPACT_CATALOGS = "31734,34642" para fijar los catálogos; si no, se eligen por nombre.

const API = 'https://api.impact.com';
const sleep = ms => new Promise(r => setTimeout(r, ms));

export const hasCredentials = () => !!(process.env.IMPACT_ACCOUNT_SID && process.env.IMPACT_AUTH_TOKEN);

async function get(pathOrUrl) {
  const sid = process.env.IMPACT_ACCOUNT_SID, tok = process.env.IMPACT_AUTH_TOKEN;
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : API + pathOrUrl;
  for (let t = 1; ; t++) {
    const res = await fetch(url, { headers: { Accept: 'application/json', Authorization: 'Basic ' + Buffer.from(`${sid}:${tok}`).toString('base64') } });
    if ((res.status === 429 || res.status >= 500) && t <= 5) { await sleep(2000 * t); continue; }
    const raw = await res.text();
    if (!res.ok) throw new Error(`Impact HTTP ${res.status} en ${url.replace(API, '')}: ${raw.slice(0, 300)}`);
    return JSON.parse(raw);
  }
}

export async function listCatalogs() {
  const sid = process.env.IMPACT_ACCOUNT_SID;
  const d = await get(`/Mediapartners/${sid}/Catalogs?PageSize=1000`);
  return (d.Catalogs || []).map(c => ({ id: String(c.Id), name: c.Name || '', campaign: c.CampaignName || c.AdvertiserName || '', items: +c.NumberOfItems || null, raw: c }));
}

export async function pickCatalogs(nameRe) {
  const all = await listCatalogs();
  const fixed = (process.env.IMPACT_CATALOGS || '').split(',').map(s => s.trim()).filter(Boolean);
  const chosen = fixed.length ? all.filter(c => fixed.includes(c.id)) : all.filter(c => nameRe.test(`${c.name} ${c.campaign}`));
  return { all, chosen };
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
