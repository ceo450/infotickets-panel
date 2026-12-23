// Lista de participantes (equipos, finales…) y búsqueda por nombre o alias.
// Misma lógica que la pestaña Migración del panel, para que casen igual.

export function norm(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
}

export const WOMEN = /\b(women|womens|woman|femenin[oa]|feminin[oa]|femenil|femeni|feminin|feminine|frauen|femminile|ladies|wfc|w f c|liga f)\b/i;

// Mundial femenino 2027 (Brasil, 24 jun – 25 jul): los proveedores ponen «España vs Malawi» sin decir que es
// femenino. En esas fechas, un partido entre dos selecciones se trata como femenino (23 dic), para no mezclarlo
// nunca con la selección masculina.
const PAISES = new Set(['inglaterra', 'escocia', 'gales', 'irlanda del norte', 'estados unidos', 'england', 'scotland', 'wales', 'northern ireland', 'usa', 'united states', 'holanda', 'netherlands', 'corea del sur', 'corea del norte', 'south korea', 'north korea', 'korea republic', 'costa de marfil', 'republica checa', 'czech republic', 'turkey']);
for (const l of ['es', 'en', 'pt']) {
  const n = new Intl.DisplayNames([l], { type: 'region', fallback: 'none' });
  for (let a = 65; a < 91; a++) for (let b = 65; b < 91; b++) { const x = n.of(String.fromCharCode(a, b)); if (x) PAISES.add(norm(x)); }
}
export const esRelleno = n => /^(tbd|tbc)\b|to be (confirmed|decided|defined)|por definir/.test(norm(n));
export function esMundialFemenino(ev) {
  const d = ev?.date || '';
  if (d < '2027-06-24' || d > '2027-07-25') return false;
  const sel = n => PAISES.has(norm(n)) || /^sele[cç][cç]?[ia][oã]o? |^seleccion |^selecao /.test(norm(n) + ' ');
  return [ev.home, ev.away].some(sel) && [ev.home, ev.away].every(n => sel(n) || esRelleno(n));
}

// p: { id, name, codigo, alias[], coleccion (gid o null) }
export function buildIndex(parts) {
  const idx = new Map();
  for (const p of parts) {
    const names = new Set([p.name, ...(p.alias || [])].map(norm).filter(Boolean));
    for (const n of names) {
      if (!idx.has(n)) idx.set(n, []);
      if (!idx.get(n).includes(p)) idx.get(n).push(p);
    }
  }
  return idx;
}

// Devuelve { p } si hay uno claro o { err } si no.
// context: texto del evento (nombre, competición) para saber si es femenino.
export function findParticipant(idx, name, context = '') {
  let c = idx.get(norm(name)) || [];
  if (!c.length) return { err: `"${name}" no está en la lista de participantes` };
  if (c.length > 1) {
    const women = WOMEN.test(norm(`${name} ${context}`));
    const sex = c.filter(p => (p.codigo || '')[3] === (women ? 'F' : 'M'));
    if (sex.length) c = sex;
  }
  if (c.length > 1) { const a = c.filter(p => (p.codigo || '')[4] === 'A'); if (a.length) c = a; }
  if (c.length > 1) return { err: `"${name}" puede ser varios (${c.map(p => p.codigo).join(', ')})` };
  return { p: c[0] };
}

export const isFinalOrTbd = p => /XX\d$/.test(p?.codigo || '');
