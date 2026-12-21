// Bloque 4 (21 dic): tarjeta de entrada como imagen del producto.
// Datos de la ficha → página HTML de la tarjeta (cuadrada 1080×1080 o horizontal 1200×630).
// Aquí solo hay funciones puras (se prueban sin Shopify ni navegador); el dibujo y la subida van en tarjetas.mjs.

import crypto from 'node:crypto';

// Cambiar este número obliga a regenerar todas las tarjetas (p. ej. si cambia el diseño).
export const VERSION_DISENO = 1;

export const FORMATOS = {
  cuadrada: { w: 1080, h: 1080, sufijo: '1080', posicion: 0 },
  horizontal: { w: 1200, h: 630, sufijo: '1200x630', posicion: 1 },
};
export const MARCA_ARCHIVO = '-entrada-'; // así se reconocen nuestras tarjetas entre las imágenes del producto

const DIAS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MESES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const MESES_ALT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const HORAS_SIN_CONFIRMAR = new Set(['00:00', '23:59', '22:59']); // como la plantilla: se muestran como TBA
const GRIS = '#9CA3AF';
const POR_DEFINIR = 'TBDMAXX1';

// my_fields.date_and_time guarda la hora local del partido con el truco "-04:00": se lee tal cual, sin convertir.
export function leerFecha(valor) {
  const m = String(valor || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
  if (!m) return null;
  const [, y, mo, d, hh, mi] = m;
  const dt = new Date(Date.UTC(+y, +mo - 1, +d));
  const hora = hh != null ? `${hh}:${mi}` : '';
  return {
    dow: DIAS[dt.getUTCDay()], day: String(+d), mon: MESES[+mo - 1], year: y,
    hora: !hora || HORAS_SIN_CONFIRMAR.has(hora) ? 'TBA' : hora,
    alt: `${+d} ${MESES_ALT[+mo - 1]} ${y}`,
  };
}

const color = v => (/^#[0-9a-f]{6}$/i.test(String(v || '').trim()) ? String(v).trim().toUpperCase() : '');

export function equipo(p) {
  if (!p) return null;
  const c1 = color(p.color), c2 = color(p.color_secundario);
  return { name: (p.nombre_web || p.name || '').trim(), codigo: (p.codigo || '').toUpperCase(), c1, c2, sinColor: !c1 };
}

// "Brasileirão Série A (Brazil)" → "BRASILEIRÃO SÉRIE A"
export const competicionCorta = n => String(n || '').replace(/\s*\([^)]*\)\s*$/, '').trim();

// p: { handle, title, participants:[{name,nombre_web,codigo,color,color_secundario}], competition, estadio, ubicacion, date }
export function datosTarjeta(p) {
  const falta = [];
  const [h, a] = (p.participants || []).map(equipo);
  if (!h) falta.push('equipos');
  const final = !!h && (!a || a.codigo === POR_DEFINIR); // final o evento contra «Por definir»: un solo nombre
  const f = leerFecha(p.date);
  if (!f) falta.push('fecha');
  const estadio = String(p.estadio || '').trim(), ciudad = String(p.ubicacion || '').trim();
  if (!estadio) falta.push('estadio');
  const comp = competicionCorta(p.competition);
  const d = {
    handle: p.handle,
    comp: (comp ? `${comp} · ` : '') + 'Tickets',
    home: h || null, away: final ? null : a || null,
    icono: final ? 'estrella' : 'bolitas', // finales y eventos: una estrella en lugar de la bolita
    // si el nombre del estadio ya lleva la ciudad («Johan Cruyff Stadium in Sant Joan Despí»), no se repite
    lugar: [estadio, estadio.toLowerCase().includes(ciudad.toLowerCase()) ? '' : ciudad].filter(Boolean).join(' · '),
    fecha: f,
  };
  const partido = d.away ? `${h.name} vs ${a.name}` : h ? h.name : p.title;
  const donde = [estadio, ciudad].filter(Boolean).join(', ');
  d.alt = `${partido} tickets${donde || f ? ' – ' : ''}${[donde, f?.alt].filter(Boolean).join(', ')}`;
  d.falta = falta;
  d.sinColor = [d.home, d.away].filter(e => e && e.sinColor).map(e => e.name);
  // huella: si cambia cualquier dato que sale en la tarjeta (o el diseño), se regenera
  const { falta: _f, sinColor: _s, ...visible } = d;
  d.hash = crypto.createHash('sha1').update(JSON.stringify({ v: VERSION_DISENO, ...visible })).digest('hex').slice(0, 16);
  return d;
}

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Bolita partida: principal a la izquierda, secundario a la derecha; uno solo, entera; ninguno, gris.
function bolita(e, size) {
  const c1 = e.c1 || GRIS, c2 = e.c2 || c1;
  return `<span class="dot" style="width:${size}px;height:${size}px;background:linear-gradient(90deg,${c1} 50%,${c2} 50%)"></span>`;
}

const ESTRELLA = size => `<svg class="star" width="${size}" height="${size}" viewBox="0 0 24 24"><path fill="#2D9B8E" d="M12 1.8l3.09 6.26 6.91 1-5 4.87 1.18 6.88L12 17.56l-6.18 3.25L7 13.93 2 9.06l6.91-1z"/></svg>`;

const PIN = `<svg viewBox="0 0 24 24" fill="none" stroke="#2D9B8E" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.6"/></svg>`;

// fuentes: [{ peso, url }] (archivos woff2 de Inter); en local puede ir vacío si Inter está instalada
export function htmlTarjeta(d, formato, fuentes = []) {
  const F = FORMATOS[formato];
  const cuadrada = formato === 'cuadrada';
  const fontFace = fuentes.map(f => `@font-face{font-family:InterT;font-weight:${f.peso};src:url('${f.url}') format('woff2');${f.rango ? `unicode-range:${f.rango};` : ''}}`).join('');
  const k = cuadrada
    ? { pad: 48, foot: 84, nombre: 88, vs: 26, comp: 22, lugar: 26, dot: 34, notch: 28 }
    : { pad: 36, foot: 64, nombre: 64, vs: 22, comp: 19, lugar: 22, dot: 30, notch: 24 };
  // una final o evento lleva una estrella en lugar de la bolita (no es un equipo)
  const eq = e => `<div class="team">${d.icono === 'estrella' ? ESTRELLA(k.dot + 16) : bolita(e, k.dot)}<span class="name fit">${esc(e.name)}</span></div>`;
  const equipos = d.away
    ? `${eq(d.home)}<div class="vs">VS</div>${eq(d.away)}`
    : d.home ? eq(d.home) : '';
  const f = d.fecha || { dow: '', day: '', mon: 'DATE TBA', year: '', hora: 'TBA' };
  const talon = cuadrada
    ? `<div class="stub"><div class="dline"><span class="dow">${f.dow}</span><span class="day">${f.day}</span><span class="my">${f.mon} ${f.year}</span></div><span class="time">${esc(f.hora)}</span></div>`
    : `<div class="stub"><span class="dow">${f.dow}</span><span class="day">${f.day}</span><span class="my">${f.mon} ${f.year}</span><span class="time">${esc(f.hora)}</span></div>`;
  const css = `
${fontFace}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:${F.w}px;height:${F.h}px;background:#111827;overflow:hidden}
body{font-family:InterT,Inter,system-ui,sans-serif;-webkit-font-smoothing:antialiased;display:flex;flex-direction:column;padding:${k.pad}px ${k.pad}px 0}
.ticket{flex:1;display:flex;flex-direction:${cuadrada ? 'column' : 'row'};border-radius:26px;overflow:hidden;position:relative;box-shadow:0 18px 40px rgba(0,0,0,.45)}
.main{flex:1;min-width:0;min-height:0;background:#fff;display:flex;flex-direction:column;justify-content:center;gap:${cuadrada ? 30 : 22}px;padding:${cuadrada ? '56px 56px' : '40px 48px'}}
.comp{font-weight:600;font-size:${k.comp}px;letter-spacing:.1em;text-transform:uppercase;color:#6B7280;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.teams{display:flex;flex-direction:column;gap:${cuadrada ? 10 : 6}px}
.team{display:flex;align-items:center;gap:${cuadrada ? 22 : 18}px;min-width:0}
.star{flex:none}
.dot{flex:none;border-radius:50%;box-shadow:0 0 0 2px #fff,0 0 0 4px #D1D5DB}
.name{font-weight:800;font-size:${k.nombre}px;line-height:1.08;letter-spacing:-.025em;color:#111827;white-space:nowrap;min-width:0}
.vs{font-weight:700;font-size:${k.vs}px;letter-spacing:.14em;color:#9CA3AF;padding-left:${k.dot + (cuadrada ? 22 : 18)}px}
.place{display:flex;align-items:center;gap:12px;font-weight:500;font-size:${k.lugar}px;color:#374151;white-space:nowrap;overflow:hidden}
.place svg{flex:none;width:${k.lugar + 6}px;height:${k.lugar + 6}px}
.place span{overflow:hidden;text-overflow:ellipsis}
.sep{position:absolute;${cuadrada ? `left:0;right:0;bottom:${270 - 18}px;height:0;border-top:3px dashed rgba(255,255,255,.9)` : `top:0;bottom:0;right:${300 - 18}px;width:0;border-left:3px dashed rgba(255,255,255,.9)`}}
.notch{position:absolute;width:${k.notch * 2}px;height:${k.notch * 2}px;border-radius:50%;background:#111827}
.n1{${cuadrada ? `left:-${k.notch}px;bottom:${270 - 18 - k.notch}px` : `top:-${k.notch}px;right:${300 - 18 - k.notch}px`}}
.n2{${cuadrada ? `right:-${k.notch}px;bottom:${270 - 18 - k.notch}px` : `bottom:-${k.notch}px;right:${300 - 18 - k.notch}px`}}
.stub{flex:none;background:#2D9B8E;color:#fff;display:flex;align-items:center;justify-content:center;${cuadrada ? 'height:270px;padding-top:18px;flex-direction:column;gap:22px' : 'width:300px;padding-left:18px;flex-direction:column;gap:6px'}}
.dline{display:flex;align-items:baseline;gap:22px}
.dow{font-weight:700;font-size:${cuadrada ? 34 : 26}px;letter-spacing:.14em;opacity:.92}
.day{font-weight:800;font-size:${cuadrada ? 96 : 104}px;line-height:1;letter-spacing:-.03em}
.my{font-weight:600;font-size:${cuadrada ? 34 : 24}px;letter-spacing:.1em;opacity:.95}
.time{margin-top:${cuadrada ? 0 : 14}px;font-weight:700;font-size:${cuadrada ? 30 : 26}px;letter-spacing:.04em;border:2.5px solid #fff;border-radius:999px;padding:${cuadrada ? '8px 30px' : '6px 24px'}}
.foot{height:${k.foot}px;flex:none;display:flex;align-items:center;justify-content:space-between;color:#fff}
.logo{font-weight:700;font-size:${cuadrada ? 28 : 22}px;letter-spacing:-.01em}
.logo b{font-weight:700;color:#9CA3AF}
.claim{font-weight:500;font-size:${cuadrada ? 22 : 18}px;color:#E5E7EB}
.claim em{font-style:normal;color:#5FD3C4;font-weight:600}
`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>
<div class="ticket">
  <div class="main">
    <div class="comp">${esc(d.comp)}</div>
    <div class="teams">${equipos}</div>
    ${d.lugar ? `<div class="place">${PIN}<span>${esc(d.lugar)}</span></div>` : ''}
  </div>
  ${talon}
  <div class="sep"></div><div class="notch n1"></div><div class="notch n2"></div>
</div>
<div class="foot"><div class="logo">infotickets<b>.com</b></div><div class="claim">Compare <em>official sellers</em> &amp; marketplaces</div></div>
<script>
// nombres largos: se reduce la letra hasta que quepan en su línea (después de cargar la fuente)
document.fonts.ready.then(() => {
for (const el of document.querySelectorAll('.fit')) {
  const max = el.parentElement.clientWidth - (el.previousElementSibling ? el.previousElementSibling.offsetWidth : 0) - ${cuadrada ? 22 : 18};
  let s = parseFloat(getComputedStyle(el).fontSize);
  while (el.scrollWidth > max && s > 24) { s -= 2; el.style.fontSize = s + 'px'; }
}
document.body.dataset.listo = '1';
});
</script>
</body></html>`;
}

export const nombreArchivo = (handle, formato) => `${handle}${MARCA_ARCHIVO}${FORMATOS[formato].sufijo}.jpg`;
export const esTarjeta = url => String(url || '').split('?')[0].split('/').pop().includes(MARCA_ARCHIVO);
