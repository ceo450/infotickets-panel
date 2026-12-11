// Lista de participantes (equipos, finales…) y búsqueda por nombre o alias.
// Misma lógica que la pestaña Migración del panel, para que casen igual.

export function norm(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
}

export const WOMEN = /\b(women|womens|woman|femenino|feminino|femenil|femeni|feminin|feminine|frauen|femminile|ladies|wfc|w f c|liga f)\b/i;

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
