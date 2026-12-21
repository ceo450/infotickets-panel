// Configuración del monitor diario de infotickets.com.
// Lista de comprobaciones cerrada el 3 dic 2026 (ver BRIEF_MONITORIZACION_WEB, apartado 7).

export const BASE = 'https://infotickets.com';

// '' = inglés (idioma por defecto), '/es' = español.
export const IDIOMAS = [
  { prefijo: '', codigo: 'en', nombre: 'inglés' },
  { prefijo: '/es', codigo: 'es', nombre: 'español' },
];

export const COLECCIONES = [
  'fc-barcelona-tickets',
  'real-madrid-tickets',
  'liverpool-fc-tickets',
  'all-concerts-and-artists',
];

// Fichas fijas: siempre las mismas, para comparar un día con otro.
// Cambiarlas cuando se acerque su fecha.
export const FICHAS_FIJAS = [
  'real-madrid-cf-vs-fc-barcelona-tickets', // LaLiga, 9 may 2027
  'afc-bournemouth-vs-arsenal-fc-premier-league-tickets', // Premier, 24 abr 2027, ya migrada (SKU nuevo)
  'karol-g-barcelona-4-june-2027', // concierto, 4 jun 2027
];

// Fichas al azar, sacadas de los listados revisados.
export const FICHAS_AL_AZAR = 5;

export const BUSQUEDA = 'Barcelona';

// Shopify Admin (opcional): solo para leer event.sku_antiguo de las fichas migradas.
export const SHOPIFY_STORE = 'infoticket.myshopify.com';
export const SHOPIFY_API_VERSION = '2024-01';

// Minutos de espera antes de repetir lo que ha fallado.
export const MINUTOS_REINTENTO = 4;

// Día del resumen semanal (1 = lunes), en hora de Madrid.
export const DIA_RESUMEN = 1;

// Hasta que se generen las cabeceras (Bloque 4), casi ninguna ficha tiene imagen propia.
// Poner a true cuando se suban, para avisar de fichas sin imagen.
export const AVISAR_FICHAS_SIN_IMAGEN = false;

// Hasta el lanzamiento (Bloque 6), el enlace visible de las fichas migradas lleva a propósito el SKU antiguo,
// así que comparar SKU solo genera ruido. Poner a true al lanzar la ficha nueva.
export const COMPROBAR_SKU = true; // Activado en el lanzamiento, 21 dic 2026
