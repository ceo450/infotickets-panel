// Fecha y hora de las fichas (my_fields.date_and_time), 24 dic.
// Se guarda la hora LOCAL del partido con el desfase que tiene ese día la zona de la tienda (America/New_York):
// -04:00 en verano y -05:00 en invierno. Así el tema, que convierte a esa zona, enseña la hora local tal cual.
// Hasta el 24 dic se ponía siempre -04:00, y en invierno los listados salían una hora antes (y los partidos sin
// hora, el día anterior a las 23:00).
const NY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'longOffset' });
export const desfase = fecha => NY.formatToParts(new Date(`${fecha}T12:00:00Z`)).find(p => p.type === 'timeZoneName').value.replace('GMT', '');
export const SIN_HORA = '00:00'; // el tema lo enseña como TBC
const PROVISIONALES = new Set(['00:00', '23:59', '22:59']);
export const provisional = h => !h || PROVISIONALES.has(h);
export const partes = v => { const m = String(v || '').match(/^(\d{4}-\d\d-\d\d)T(\d\d:\d\d)(?::\d\d)?(.*)$/); return m ? { fecha: m[1], hora: m[2], desfase: m[3] } : null; };
export const componer = (fecha, hora) => `${fecha}T${hora || SIN_HORA}:00${desfase(fecha)}`;

// Horas de relleno: si una jornada lejana sale entera a la misma hora (5 o más partidos de la misma competición),
// el proveedor aún no la sabe. Devuelve la función que dice si la hora de un evento es de fiar.
export function horaFiable(events, hoy, { dias = 45, bloque = 5 } = {}) {
  const n = new Map(), k = e => `${e.competicion || e.comp}|${e.date}|${e.time}`;
  for (const e of events) if (e.time) n.set(k(e), (n.get(k(e)) || 0) + 1);
  return e => !!e?.time && !e.porConfirmar && (n.get(k(e)) < bloque || (Date.parse(e.date) - Date.parse(hoy)) / 864e5 <= dias);
}

// Lo que debería poner la ficha. ev: evento del proveedor o null; fiable: si su hora vale.
export function objetivo(actual, fecha, ev, fiable) {
  const h = fiable ? ev.time : provisional(partes(actual)?.hora) || (ev?.horaPorConfirmar && ['01:00', '02:00', '03:00'].includes(partes(actual)?.hora)) ? SIN_HORA : partes(actual).hora;
  return componer(fecha, h);
}

// Fichas guardadas antes del 24 dic con -05:00: Shopify había convertido el -04:00 original y les falta una hora.
export function leerAntigua(valor, guardada) {
  const p = partes(valor);
  if (!p || p.desfase !== '-05:00' || !(guardada < '2026-12-24')) return valor;
  return new Date(Date.parse(`${p.fecha}T${p.hora}:00Z`) + 36e5).toISOString().slice(0, 19) + '-04:00';
}
