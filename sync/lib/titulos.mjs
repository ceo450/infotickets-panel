// Títulos limpios de las fichas (Bloque 6, decidido el 2 dic; opción C el 18 dic):
// el título del producto es solo «Local vs Visitante», con el «Nombre en la web» de cada equipo
// (campo nombre_web del metaobject participant), corto y sin FC, CF, AFC…
// La plantilla añade «Tickets» / «Entradas» en el H1 y la tarjeta pinta la bandera.

const BANDERA = /[\u{1F1E6}-\u{1F1FF}]{2}/gu;
const sinTildes = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const clave = s => sinTildes(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const tildes = s => (String(s || '').normalize('NFD').match(/[\u0300-\u036f]/g) || []).length;

// Siglas que sobran al principio o al final del nombre del club
const SIGLAS_FINAL = ['FC', 'F.C.', 'CF', 'C.F.', 'AFC', 'A.F.C.', 'SK', 'JK', 'FK', 'SAD', 'S.A.D.', 'KV', 'BC', 'B.C.'];
export function nombreCorto(s) {
  let n = String(s || '').replace(BANDERA, '').replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 3; i++) {
    const partes = n.split(' ');
    if (partes.length > 1 && SIGLAS_FINAL.includes(partes[partes.length - 1])) { n = partes.slice(0, -1).join(' '); continue; }
    break;
  }
  n = n.replace(/\s+Balompi[eé]$/i, '').replace(/^Club Atl[eé]tico (?!de Madrid)/, '').replace(/^Club (Atl[eé]tico de Madrid)/, '$1');
  // siglas del principio (FC Barcelona → Barcelona, RC Celta de Vigo → Celta de Vigo, CD Leganés → Leganés)
  const m = /^(FC|AFC|AS|SSC|RC|RCD|SC|SL|CD|UD|SD|CA)\s+(.{4,})$/.exec(n);
  if (m) n = m[2];
  return n.trim();
}

// Partes de un título actual: «Local vs Visitante Competición 🇪🇸» → { local, visitante } (visitante aún con la competición)
export function partesTitulo(title) {
  const t = String(title || '').replace(BANDERA, '').replace(/\s+/g, ' ').trim();
  const i = t.search(/\s+vs\.?\s+/i);
  if (i < 0) return null;
  const local = t.slice(0, i).trim();
  const visitante = t.slice(i).replace(/^\s+vs\.?\s+/i, '').replace(/\s+Tickets$/i, '').trim();
  return { local, visitante };
}

// Quita del visitante la competición (texto de la ficha y nombres/alias de la lista de competiciones) y rondas
export function limpiarVisitante(visitante, competiciones = []) {
  let v = String(visitante || '').trim();
  const ks = [...competiciones].filter(Boolean).sort((a, b) => b.length - a.length);
  const RONDAS = "(?:Semi[- ]?Finals?|Semifinal|Quarter[- ]?Finals?|Final|Round of \\d+|Group Stage|Gloriosas|Men's|Women's|Spanish|English|Italian|German|French|Dutch|Scottish|Portuguese|Brazilian|Argentine|Turkish)";
  for (const c of ks) {
    const re = new RegExp(`\\s+(?:${RONDAS}\\s+)*${c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}.*$`, 'i');
    if (re.test(v)) { v = v.replace(re, '').trim(); break; }
  }
  return v.replace(/\s+-\s+.*$/, '').replace(/\s+(Round of \d+|Quarter[- ]?Finals?|Semi[- ]?Finals?|Final)$/i, '').trim();
}

// Propuesta de «Nombre en la web» para cada equipo a partir de cómo sale hoy en los títulos.
// products: [{ title, participants:[id, id], comp }] · participants: [{ id, name, tipo, nombreWeb }] · competiciones: [nombre o alias]
export function proponerNombres(products, participants, competiciones = []) {
  const vistos = new Map(); // id → Map(texto → { n, casa })
  const anota = (id, texto, casa) => {
    if (!id || !texto) return;
    if (!vistos.has(id)) vistos.set(id, new Map());
    const m = vistos.get(id), e = m.get(texto) || { n: 0, casa: 0 };
    e.n++; if (casa) e.casa++; m.set(texto, e);
  };
  for (const p of products) {
    if ((p.participants || []).length !== 2) continue;
    const t = partesTitulo(p.title);
    if (!t) continue;
    anota(p.participants[0], t.local, true);
    anota(p.participants[1], limpiarVisitante(t.visitante, [p.comp, ...competiciones]), false);
  }
  return participants.map(pa => {
    const m = vistos.get(pa.id);
    let elegido = '', variantes = [];
    if (m && m.size) {
      variantes = [...m.entries()].sort((a, b) => b[1].casa - a[1].casa || b[1].n - a[1].n);
      elegido = variantes[0][0];
      // entre escrituras iguales sin tildes, la que tenga tildes («Atlético» mejor que «Atletico»)
      const k = clave(nombreCorto(elegido));
      const conTildes = variantes.map(([x]) => x).filter(x => clave(nombreCorto(x)) === k).sort((a, b) => tildes(b) - tildes(a))[0];
      if (conTildes) elegido = conTildes;
    }
    const propuesta = nombreCorto(elegido || pa.name);
    return {
      id: pa.id, name: pa.name, tipo: pa.tipo, actual: pa.nombreWeb || '', propuesta,
      fuente: elegido ? (variantes[0][1].casa ? 'títulos (en casa)' : 'títulos (fuera)') : 'nombre de la lista',
      variantes: variantes.slice(0, 4).map(([x, e]) => `${x} (${e.n})`),
      fichas: m ? [...m.values()].reduce((s, e) => s + e.n, 0) : 0,
    };
  });
}

// Título limpio de una ficha a partir de sus participantes. Devuelve { titulo, motivo } (titulo vacío si no se puede)
export const POR_DEFINIR = 'TBDMAXX1';
export function tituloLimpio(participantes) {
  const ps = (participantes || []).filter(Boolean);
  const nom = p => (p.nombreWeb || '').trim();
  if (!ps.length) return { titulo: '', motivo: 'sin participantes' };
  if (ps.some(p => !nom(p))) return { titulo: '', motivo: `falta el nombre en la web de ${ps.filter(p => !nom(p)).map(p => p.name).join(' y ')}` };
  // Final / evento contra «Por definir»: solo el nombre del evento
  const reales = ps.filter(p => p.codigo !== POR_DEFINIR);
  if (reales.length === 1) return { titulo: nom(reales[0]), motivo: '' };
  if (ps.length !== 2) return { titulo: '', motivo: `${ps.length} participantes` };
  return { titulo: `${nom(ps[0])} vs ${nom(ps[1])}`, motivo: '' };
}
