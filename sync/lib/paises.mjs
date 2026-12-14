// País de las fichas siempre en código ISO de 2 letras (decidido el 14 dic, Bloque 6).
// La tarjeta de los listados pinta la bandera a partir de este código.
//
// aISO('Spain') → 'ES' · aISO('UK') → 'GB' · aISO('es') → 'ES' · aISO('Narnia') → '' (desconocido)

// Códigos antiguos o que no son países (Alemania del Este, Yugoslavia, Unión Europea…): fuera
const NO_PAISES = new Set(['DD', 'CS', 'YU', 'FX', 'SU', 'ZR', 'TP', 'BU', 'NT', 'AN', 'UK', 'EU', 'EZ', 'UN', 'QO', 'XA', 'XB', 'AC', 'CP', 'DG', 'EA', 'IC', 'TA']);

const REGIONES = (() => {
  const out = new Map();
  let dn;
  try { dn = new Intl.DisplayNames(['en'], { type: 'region' }); } catch { return out; }
  for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
    const cc = String.fromCharCode(a, b);
    if (NO_PAISES.has(cc)) continue;
    let nombre;
    try { nombre = dn.of(cc); } catch { continue; }
    // El primero gana: así FR (y no FX, Francia metropolitana) o RS (y no YU, Yugoslavia)
    if (nombre && nombre !== cc && !out.has(clave(nombre))) out.set(clave(nombre), cc);
  }
  return out;
})();

const VALIDOS = new Set(REGIONES.values());

function clave(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
}

// Nombres que se usan en las fichas o en los proveedores y que no coinciden con el nombre oficial en inglés
const EXTRA = {
  uk: 'GB', 'united kingdom': 'GB', 'great britain': 'GB', england: 'GB', scotland: 'GB', wales: 'GB', 'northern ireland': 'GB',
  usa: 'US', 'united states': 'US', 'united states of america': 'US',
  turkey: 'TR', turkiye: 'TR', czechia: 'CZ', 'czech republic': 'CZ', holland: 'NL',
  'hong kong': 'HK', macau: 'MO', macao: 'MO', 'south korea': 'KR', korea: 'KR', russia: 'RU',
  'bosnia and herzegovina': 'BA', 'republic of ireland': 'IE', uae: 'AE', 'united arab emirates': 'AE',
  'ivory coast': 'CI', vietnam: 'VN', 'north macedonia': 'MK',
};

// Códigos de 2 letras que no son ISO pero se ven por ahí
const CODIGOS_MAL = { UK: 'GB', EN: 'GB' };

export function aISO(valor) {
  const v = String(valor ?? '').trim();
  if (!v) return '';
  if (/^[A-Za-z]{2}$/.test(v)) {
    const cc = v.toUpperCase();
    if (CODIGOS_MAL[cc]) return CODIGOS_MAL[cc];
    return cc === 'XX' || VALIDOS.has(cc) ? cc : '';
  }
  const k = clave(v);
  return EXTRA[k] || REGIONES.get(k) || '';
}

export const esISO = v => /^[A-Z]{2}$/.test(String(v || '')) && aISO(v) === v;

// Países del desplegable de custom.country en Shopify (128 como máximo, decidido el 14 dic).
// Si un proveedor trae un país que no está aquí, la ficha se queda sin país (Shopify rechazaría el valor)
// y hay que añadirlo al desplegable en Shopify y a esta lista. Guía con los nombres: hoja PAISES_ISO, pestaña Guía.
export const PERMITIDOS = new Set(['AD', 'AE', 'AL', 'AM', 'AO', 'AR', 'AT', 'AU', 'AZ', 'BA', 'BD', 'BE', 'BG', 'BH', 'BO', 'BR', 'BS', 'BY', 'CA', 'CH', 'CI', 'CL', 'CM', 'CN', 'CO', 'CR', 'CU', 'CY', 'CZ', 'DE', 'DK', 'DO', 'DZ', 'EC', 'EE', 'EG', 'ES', 'ET', 'FI', 'FJ', 'FO', 'FR', 'GB', 'GE', 'GH', 'GI', 'GR', 'GT', 'HK', 'HN', 'HR', 'HU', 'ID', 'IE', 'IL', 'IN', 'IQ', 'IR', 'IS', 'IT', 'JM', 'JO', 'JP', 'KE', 'KR', 'KW', 'KZ', 'LB', 'LI', 'LK', 'LT', 'LU', 'LV', 'MA', 'MC', 'MD', 'ME', 'MK', 'MN', 'MO', 'MT', 'MU', 'MX', 'MY', 'NG', 'NI', 'NL', 'NO', 'NP', 'NZ', 'OM', 'PA', 'PE', 'PG', 'PH', 'PK', 'PL', 'PR', 'PT', 'PY', 'QA', 'RO', 'RS', 'RU', 'RW', 'SA', 'SE', 'SG', 'SI', 'SK', 'SM', 'SN', 'SV', 'TH', 'TN', 'TR', 'TT', 'TW', 'TZ', 'UA', 'US', 'UY', 'UZ', 'VA', 'VE', 'VN', 'XK', 'ZA']);
export const paisPermitido = v => { const cc = aISO(v); return PERMITIDOS.has(cc) ? cc : ''; };
