// Carga forzada (23 dic, idea de Miquel): el panel deja apuntada una petición en la tienda
// (sync.carga_forzada) y la carga de esa noche mete ENTERO lo pedido, sin el tope diario.
// Todo entra igual en borrador, pendiente de aprobar.
//   { pedida, competicion: { id, name } | null, proveedores: { fta: 'pendiente' | { fecha, cambios, nuevas, quedan }, ticombo: … } }
// Y sync.cola: lo que se ha quedado esperando por el tope: { fta: { fecha, total, nuevas, comps: [[nombre, n]] }, … }
export const TOPE_FORZADA = 1500; // por proveedor: para que la noche no se corte a medias; lo que sobre sigue la noche siguiente

export function forzadaPara(p, proveedor) {
  if (!p || p.proveedores?.[proveedor] !== 'pendiente') return null;
  return { compId: p.competicion?.id || null, nombre: p.competicion?.name || 'todas las competiciones' };
}

// Reparte las operaciones: lo pedido entra entero (hasta TOPE_FORZADA) y el resto, con el tope normal.
export function repartir(ops, max, forzada, tope = TOPE_FORZADA) {
  if (!forzada) return { ops: ops.slice(0, max), resto: ops.slice(max), quedanForzadas: 0 };
  const es = o => !forzada.compId || o.compId === forzada.compId;
  const f = ops.filter(es), otras = ops.filter(o => !es(o));
  return { ops: [...f.slice(0, tope), ...otras.slice(0, max)], resto: [...f.slice(tope), ...otras.slice(max)], quedanForzadas: Math.max(0, f.length - tope) };
}

const leer = async (gql, key) => { try { return JSON.parse((await gql(`{ shop{ m: metafield(namespace:"sync", key:"${key}"){ value } } }`)).shop.m?.value || 'null'); } catch { return null; } };
export const leerPeticion = gql => leer(gql, 'carga_forzada');
async function guardar(gql, key, valor) {
  const { shop } = await gql(`{ shop{ id } }`);
  const d = await gql(`mutation($m:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$m){ userErrors{ message } } }`, { m: [{ ownerId: shop.id, namespace: 'sync', key, type: 'json', value: JSON.stringify(valor) }] });
  const e = d.metafieldsSet.userErrors; if (e.length) throw new Error(e.map(x => x.message).join('; '));
}
// Al terminar un proveedor: hecho, o sigue pendiente si no ha cabido todo. Si el panel la cambió entretanto, no se pisa.
export async function cerrarPeticion(gql, proveedor, pedida, res) {
  const p = await leerPeticion(gql);
  if (!p || p.pedida !== pedida || !p.proveedores?.[proveedor]) return;
  p.proveedores[proveedor] = res.quedan ? 'pendiente' : res;
  if (res.quedan) p.quedan = { ...(p.quedan || {}), [proveedor]: res.quedan };
  await guardar(gql, 'carga_forzada', p);
}
export async function guardarCola(gql, proveedor, resto, nombres, fecha) {
  const m = new Map();
  for (const o of resto) { const n = nombres.get(o.compId) || 'Sin competición'; m.set(n, (m.get(n) || 0) + 1); }
  const cola = (await leer(gql, 'cola')) || {};
  cola[proveedor] = { fecha, total: resto.length, nuevas: resto.filter(o => o.accion === 'crear').length, comps: [...m].sort((a, b) => b[1] - a[1]).slice(0, 60) };
  await guardar(gql, 'cola', cola);
}
