// Qué eventos activos se revisan cada noche en Ticombo (23 dic):
//   1. todos los de los próximos `dias` días (son los que más cambian)
//   2. después, los `resto` revisados hace más tiempo (los nunca revisados van primero)
// Los partidos ya jugados no se revisan.
export function elegirActivos(prods, { hoy, dias = 14, resto = 400 }) {
  const dia = p => String(p.fecha?.value || '').slice(0, 10);
  const limite = new Date(Date.parse(hoy + 'T12:00:00Z') + dias * 864e5).toISOString().slice(0, 10);
  const vivos = prods.filter(p => !dia(p) || dia(p) >= hoy);
  const cerca = vivos.filter(p => dia(p) && dia(p) <= limite).sort((a, b) => dia(a).localeCompare(dia(b)));
  const lejos = vivos.filter(p => !dia(p) || dia(p) > limite)
    .sort((a, b) => String(a.rev?.value || '').localeCompare(String(b.rev?.value || '')) || dia(a).localeCompare(dia(b)));
  return [...cerca, ...lejos.slice(0, resto)];
}
