// Reglas por título de las colecciones (Bloque 6, Parte A, 18 dic).
// Cuando los títulos pasen a «Local vs Visitante», las reglas «el título contiene …» dejan de casar.
// Este archivo simula, ANTES de tocar nada, qué pasa con cada colección automática que tiene reglas por título:
//   - con los títulos nuevos y las reglas como están (¿pierde fichas? ¿entran fichas que no tocan?)
//   - quitando sus reglas por título (¿le basta con las de equipo, competición o ciudad?)
// y propone una acción: quitar, sin cambios o revisar.

const T_TITULO = 'CollectionSourceInclusionConditionProductTitle';
const T_LISTA = 'CollectionSourceInclusionConditionMetafieldMetaobjectList';
const T_OBJETO = 'CollectionSourceInclusionConditionMetafieldMetaobject';
export { T_TITULO, T_LISTA, T_OBJETO };

const bajo = s => String(s || '').toLowerCase();

// Una regla por título contra un título. Varios valores: según su matchType (ANY por defecto).
export function casaTitulo(cond, titulo) {
  const t = bajo(titulo);
  const uno = v => {
    const x = bajo(v);
    switch (cond.relation) {
      case 'CONTAINS': return t.includes(x);
      case 'DOES_NOT_CONTAIN': return !t.includes(x);
      case 'STARTS_WITH': return t.startsWith(x);
      case 'ENDS_WITH': return t.endsWith(x);
      case 'EQUALS': return t === x;
      case 'NOT_EQUALS': return t !== x;
      default: return null;
    }
  };
  const rs = (cond.values || []).map(uno);
  if (rs.some(r => r === null)) return null;
  return cond.matchType === 'ALL' ? rs.every(Boolean) : rs.some(Boolean);
}

// Una regla contra una ficha. campos: Map(definitionId → 'participants' | 'competition' | 'city')
// Devuelve true / false / null (tipo de regla que no sabemos evaluar)
export function casaRegla(cond, ficha, titulo, campos) {
  if (cond.__typename === T_TITULO) return casaTitulo(cond, titulo);
  const campo = campos.get(cond.definition?.id);
  if (cond.__typename === T_LISTA && campo === 'participants') {
    const vs = (cond.values || []).map(v => v.id);
    return cond.matchType === 'ALL' ? vs.every(v => ficha.participants.includes(v)) : vs.some(v => ficha.participants.includes(v));
  }
  if (cond.__typename === T_OBJETO && (campo === 'competition' || campo === 'city')) {
    const r = ficha[campo] === cond.value?.id;
    return cond.relation === 'NOT_EQUALS' ? !r : r;
  }
  return null;
}

// Una fuente de reglas contra una ficha (sin contar las elegidas a mano)
function casaFuente(src, ficha, titulo, campos, sinTitulo = false) {
  const conds = (src.conditions || []).filter(c => !(sinTitulo && c.__typename === T_TITULO));
  if (!conds.length) return false;
  const rs = conds.map(c => casaRegla(c, ficha, titulo, campos));
  if (src.matchType === 'ALL') return rs.some(r => r === false) ? false : rs.some(r => r === null) ? null : true;
  return rs.some(r => r === true) ? true : rs.some(r => r === null) ? null : false;
}

// products: [{ id, title, nuevo, status, participants:[ids], competition, city, cols:Set(ids) }]
// colecciones: [{ id, title, sources:[{ id, matchType, conditions:[…], selections:Set(productIds) }] }]
export function planReglasTitulo(products, colecciones, campos) {
  const filas = [];
  for (const c of colecciones) {
    const fuentes = c.sources || [];
    if (!fuentes.some(s => (s.conditions || []).some(x => x.__typename === T_TITULO))) continue;
    const miembros = products.filter(p => p.cols.has(c.id));
    const elegida = p => fuentes.some(s => s.selections?.has(p.id));
    const dentro = (p, titulo, sinTitulo) => elegida(p) || fuentes.some(s => casaFuente(s, p, titulo, campos, sinTitulo) === true);
    const dudosa = (p, titulo, sinTitulo) => fuentes.some(s => casaFuente(s, p, titulo, campos, sinTitulo) === null);
    // 1) títulos nuevos, reglas como están
    const pierdeConTitulos = miembros.filter(p => !dentro(p, p.nuevo, false) && !dudosa(p, p.nuevo, false));
    const entranConTitulos = products.filter(p => !p.cols.has(c.id) && p.nuevo !== p.title && dentro(p, p.nuevo, false) && !dentro(p, p.title, false));
    // 2) quitando las reglas por título
    const otras = fuentes.flatMap(s => (s.conditions || []).filter(x => x.__typename !== T_TITULO));
    const pierdeSinTitulos = otras.length ? miembros.filter(p => !dentro(p, p.nuevo, true) && !dudosa(p, p.nuevo, true)) : miembros.filter(p => !elegida(p));
    const ej = ps => ps.slice(0, 3).map(p => p.title);
    const base = { coleccionId: c.id, titulo: c.title, fichas: miembros.length, reglasTitulo: fuentes.flatMap(s => (s.conditions || []).filter(x => x.__typename === T_TITULO).flatMap(x => x.values)),
      otras: otras.map(x => x.__typename.replace('CollectionSourceInclusionCondition', '')), pierdeConTitulos: pierdeConTitulos.length, entranConTitulos: entranConTitulos.length,
      pierdeSinTitulos: pierdeSinTitulos.length };
    let accion, motivo = '';
    if (otras.length && !pierdeSinTitulos.length && fuentes.length === 1) { accion = 'quitar reglas por título'; motivo = `sus reglas de ${[...new Set(base.otras)].join(', ')} ya recogen sus ${miembros.length} fichas`; }
    else if (!pierdeConTitulos.length && !entranConTitulos.length) { accion = 'sin cambios'; motivo = otras.length ? 'perdería fichas sin las reglas por título, pero los títulos de esas fichas no cambian' : 'solo reglas por título y sus fichas no cambian de título (conciertos, tenis…)'; }
    else {
      accion = 'revisar';
      motivo = [pierdeConTitulos.length ? `perdería ${pierdeConTitulos.length} fichas al cambiar los títulos (p. ej. ${ej(pierdeConTitulos).join(' / ')})` : '',
        entranConTitulos.length ? `entrarían ${entranConTitulos.length} fichas que no estaban (p. ej. ${ej(entranConTitulos).join(' / ')})` : ''].filter(Boolean).join(' · ');
    }
    filas.push({ ...base, accion, motivo, sourceId: fuentes[0]?.id, quitar: fuentes.flatMap(s => (s.conditions || []).filter(x => x.__typename === T_TITULO)) });
  }
  const orden = { revisar: 0, 'quitar reglas por título': 1, 'sin cambios': 2 };
  return filas.sort((a, b) => orden[a.accion] - orden[b.accion] || b.fichas - a.fichas);
}
