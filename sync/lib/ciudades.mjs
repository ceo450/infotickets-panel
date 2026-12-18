// Ciudades de las fichas (Bloque 6, decidido el 18 dic): lista de ciudades en Shopify,
// cada ficha apunta a su ciudad y cada colección de ciudad tiene la regla «ciudad = X».
// Criterio: SIEMPRE ÁREA METROPOLITANA (Getafe → Madrid, Cornellà → Barcelona, Wembley → London,
// Avellaneda → Buenos Aires…).
//
// Este archivo solo hace el inventario: agrupa los valores escritos en custom.ubicacion y propone
// la ciudad de cada uno. No cambia nada; Miquel revisa la propuesta antes de crear la lista.

// Clave de comparación: sin tildes ni mayúsculas, con la İ turca y la ł polaca resueltas,
// sin códigos postales ni números sueltos ("Dublin 4" → "dublin").
export function claveCiudad(s) {
  return String(s || '')
    .replace(/İ/g, 'I').replace(/ı/g, 'i').replace(/[łŁ]/g, 'l').replace(/[øØ]/g, 'o').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/\b\d+\b/g, ' ').replace(/[^a-z]+/g, ' ').trim();
}

// Área metropolitana → municipios, barrios o recintos que se escriben como ciudad en las fichas.
// Propuesta inicial de Claude; Miquel la revisa con el informe. Clave: código de país ISO.
// En «revisar» van los dudosos (más lejos o fuera del área metropolitana estricta).
export const AREAS = {
  ES: {
    Madrid: { alias: ['Getafe', 'Leganés', 'Alcorcón', 'Fuenlabrada', 'Móstoles', 'Majadahonda', 'Las Rozas', 'Las Rozas de Madrid', 'Pozuelo de Alarcón', 'Boadilla del Monte', 'Alcobendas', 'San Sebastián de los Reyes', 'Rivas-Vaciamadrid', 'Alcalá de Henares', 'Villaviciosa de Odón', 'Torrejón de Ardoz', 'Coslada', 'San Fernando de Henares', 'Arganda del Rey', 'Valdebebas'], revisar: ['Jarama', 'San Martín de la Vega'] },
    Barcelona: { alias: ['Cornellà de Llobregat', 'Cornella de Llobregat', 'Cornellà', "L'Hospitalet de Llobregat", 'Hospitalet de Llobregat', 'Badalona', 'Sant Adrià de Besòs', 'Sant Joan Despí', 'Esplugues de Llobregat', 'Sant Boi de Llobregat', 'Sant Cugat del Vallès', 'Montjuïc'], revisar: ['Montmeló', 'Sabadell', 'Terrassa', 'Castelldefels'] },
    Valencia: { alias: ['Paterna', 'Burjassot', 'Mislata', 'Torrent', 'Alfafar'], revisar: ['Cheste'] },
    Sevilla: { alias: ['Dos Hermanas', 'Mairena del Aljarafe', 'Camas'], revisar: [] },
    Bilbao: { alias: ['Barakaldo', 'Getxo', 'Basauri', 'Lezama'], revisar: [] },
  },
  GB: {
    London: { alias: ['Wembley', 'Twickenham', 'Stratford', 'Tottenham', 'Brentford', 'Croydon', 'Selhurst', 'Kingston upon Thames', 'Greenwich', 'Islington', 'Fulham', 'Chelsea', 'Highbury', 'West Ham', 'Holloway', 'Wimbledon', 'Hammersmith', 'Kensington', 'Camden', 'Lord’s', "Lord's", 'The Oval', 'Kennington', 'Bermondsey', 'Bexleyheath', 'Barnet', 'Watford'], revisar: ['Watford', 'Milton Keynes'] },
    Manchester: { alias: ['Salford', 'Old Trafford', 'Stretford', 'Eccles', 'Trafford'], revisar: [] },
    Liverpool: { alias: ['Anfield', 'Birkenhead', 'Bootle', 'Aintree', 'Prenton'], revisar: [] },
    Glasgow: { alias: ['Paisley', 'Hampden'], revisar: [] },
    Birmingham: { alias: ['Edgbaston', 'West Bromwich', 'Solihull', 'Aston'], revisar: ['Wolverhampton'] },
  },
  IT: {
    Milan: { alias: ['Milano', 'San Siro', 'Assago', 'Sesto San Giovanni', 'Rho'], revisar: ['Monza'] },
    Rome: { alias: ['Roma'], revisar: [] },
    Turin: { alias: ['Torino'], revisar: [] },
    Naples: { alias: ['Napoli'], revisar: [] },
  },
  FR: {
    Paris: { alias: ['Saint-Denis', 'Nanterre', 'Boulogne-Billancourt', 'La Défense', 'Bercy', 'Paris La Défense', 'Issy-les-Moulineaux', 'Levallois-Perret'], revisar: [] },
    Lyon: { alias: ['Décines-Charpieu', 'Décines', 'Villeurbanne'], revisar: [] },
    Marseille: { alias: [], revisar: [] },
  },
  PT: {
    Lisbon: { alias: ['Lisboa', 'Oeiras', 'Amadora', 'Almada', 'Cascais', 'Alvalade', 'Estoril'], revisar: [] },
    Porto: { alias: ['Oporto', 'Vila Nova de Gaia', 'Matosinhos', 'Maia'], revisar: [] },
  },
  DE: {
    Munich: { alias: ['München', 'Munchen', 'Fröttmaning'], revisar: [] },
    Cologne: { alias: ['Köln', 'Koln'], revisar: [] },
    Frankfurt: { alias: ['Frankfurt am Main'], revisar: [] },
    Berlin: { alias: [], revisar: [] },
    Gelsenkirchen: { alias: [], revisar: [] },
  },
  NL: { Amsterdam: { alias: ['Amsterdam-Zuidoost', 'Amstelveen'], revisar: [] } },
  SE: { Stockholm: { alias: ['Solna'], revisar: [] } },
  TR: { Istanbul: { alias: ['İstanbul', 'Istambul'], revisar: [] } },
  AR: {
    'Buenos Aires': { alias: ['Avellaneda', 'Lanús', 'Lanus', 'Quilmes', 'Banfield', 'Lomas de Zamora', 'Sarandí', 'Sarandi', 'Florencio Varela', 'Victoria', 'San Fernando', 'Vicente López', 'Florida', 'Liniers', 'Boedo', 'La Boca', 'Núñez', 'Nuñez', 'Parque Patricios', 'Villa Crespo', 'Caballito', 'Floresta', 'Ituzaingó', 'Morón', 'Haedo', 'Remedios de Escalada', 'Ciudad Autónoma de Buenos Aires', 'CABA', 'Capital Federal', 'Wilde', 'Bernal', 'Tigre', 'San Martín', 'Caseros', 'Ezeiza', 'Burzaco'], revisar: ['La Plata'] },
    Rosario: { alias: [], revisar: [] },
    Córdoba: { alias: ['Cordoba'], revisar: [] },
  },
  BR: {
    'Rio de Janeiro': { alias: ['Rio', 'Niterói', 'Niteroi'], revisar: [] },
    'São Paulo': { alias: ['Sao Paulo', 'Barueri', 'Santo André', 'São Caetano do Sul', 'Osasco', 'Guarulhos', 'São Bernardo do Campo'], revisar: ['Santos', 'Campinas'] },
    'Belo Horizonte': { alias: ['Contagem'], revisar: [] },
    'Porto Alegre': { alias: [], revisar: [] },
  },
  US: {
    'New York': { alias: ['East Rutherford', 'Brooklyn', 'Queens', 'Bronx', 'Manhattan', 'Newark', 'Harrison', 'Elmont', 'Flushing', 'New York City'], revisar: [] },
    'Los Angeles': { alias: ['Inglewood', 'Pasadena', 'Carson', 'Anaheim'], revisar: [] },
    Dallas: { alias: ['Arlington', 'Frisco'], revisar: [] },
    'San Francisco': { alias: ['Santa Clara', 'Oakland', 'San Jose'], revisar: [] },
    Miami: { alias: ['Miami Gardens', 'Fort Lauderdale'], revisar: [] },
    Boston: { alias: ['Foxborough', 'Foxboro'], revisar: [] },
    Washington: { alias: ['Landover', 'Washington DC', 'Washington, D.C.'], revisar: [] },
    Atlanta: { alias: [], revisar: [] },
  },
  MX: { 'Mexico City': { alias: ['Ciudad de México', 'Ciudad de Mexico', 'CDMX', 'Mexico DF'], revisar: [] } },
  IE: { Dublin: { alias: ['Baile Átha Cliath'], revisar: [] } },
};

// Nombres de la misma ciudad en otro idioma, para reconocer su colección («Seville Tickets», «Milano Tickets»…)
export const TRADUCCIONES = {
  Sevilla: ['Seville'], Milan: ['Milano'], Lisbon: ['Lisboa'], Munich: ['München', 'Munchen'], Rome: ['Roma'], Turin: ['Torino'],
  Naples: ['Napoli'], Cologne: ['Köln'], 'Mexico City': ['Ciudad de México'], 'São Paulo': ['Sao Paulo'], 'Buenos Aires': [], Córdoba: ['Cordoba'],
};

// Mapa clave del valor escrito → { ciudad, como }, por país.
function mapaAreas() {
  const m = new Map();
  for (const [pais, ciudades] of Object.entries(AREAS)) for (const [ciudad, { alias, revisar }] of Object.entries(ciudades)) {
    m.set(`${pais}|${claveCiudad(ciudad)}`, { ciudad, como: 'igual' });
    for (const a of alias) if (!revisar.includes(a)) m.set(`${pais}|${claveCiudad(a)}`, { ciudad, como: 'área metropolitana' });
    for (const a of revisar) m.set(`${pais}|${claveCiudad(a)}`, { ciudad, como: 'revisar (¿área metropolitana?)' });
  }
  return m;
}

// products: [{ title, ubicacion, estadio, pais, futbol, cols:[ids] }]
// colecciones: [{ id, title, n }] (todas las colecciones; se buscan las de ciudad por su título «Ciudad Tickets»)
export function inventarioCiudades(products, colecciones = []) {
  const areas = mapaAreas();
  // 1) agrupar por país + clave del valor escrito
  const valores = new Map();
  for (const p of products) {
    const ub = String(p.ubicacion || '').trim();
    const k = `${p.pais || ''}|${claveCiudad(ub)}`;
    if (!valores.has(k)) valores.set(k, { pais: p.pais || '', clave: claveCiudad(ub), escritos: new Map(), fichas: [], estadios: new Map() });
    const v = valores.get(k);
    v.escritos.set(ub, (v.escritos.get(ub) || 0) + 1);
    v.fichas.push(p);
    if (p.estadio) v.estadios.set(p.estadio.trim(), (v.estadios.get(p.estadio.trim()) || 0) + 1);
  }
  // 2) proponer ciudad para cada valor
  const filas = [];
  for (const v of valores.values()) {
    const masUsado = [...v.escritos.entries()].sort((a, b) => b[1] - a[1])[0][0];
    let ciudad, como;
    if (!v.clave) { ciudad = ''; como = 'sin ubicación'; }
    else if (areas.has(`${v.pais}|${v.clave}`)) ({ ciudad, como } = areas.get(`${v.pais}|${v.clave}`));
    else { ciudad = masUsado.replace(/\s+\d+$/, '').trim(); como = v.escritos.size > 1 ? 'escrita de varias formas' : 'igual'; }
    if (como === 'igual' && v.escritos.size > 1) como = 'escrita de varias formas';
    if (como === 'igual' && [...v.escritos.keys()].some(e => e.trim() !== ciudad)) como = 'escrita de otra forma';
    filas.push({
      ciudad, pais: v.pais, como,
      escrito: [...v.escritos.entries()].sort((a, b) => b[1] - a[1]).map(([e, n]) => v.escritos.size > 1 ? `${e || '(vacío)'} (${n})` : (e || '(vacío)')).join(' / '),
      fichas: v.fichas.length, futbol: v.fichas.filter(p => p.futbol).length,
      estadios: [...v.estadios.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([e]) => e),
      ejemplos: v.fichas.slice(0, 3).map(p => p.title),
      sinPais: !v.pais,
    });
  }
  // 3) resumen por ciudad propuesta y colección de ciudad que ya existe («Madrid Tickets»…)
  const colPorClave = new Map();
  for (const c of colecciones) {
    const m = /^(.+?)\s+tickets$/i.exec(String(c.title || '').trim());
    if (m) colPorClave.set(claveCiudad(m[1]), c);
  }
  const ciudades = new Map();
  for (const f of filas) {
    if (!f.ciudad) continue;
    const k = `${f.pais}|${claveCiudad(f.ciudad)}`;
    if (!ciudades.has(k)) {
      // solo el nombre de la ciudad y sus traducciones (no los municipios: «Getafe Tickets» podría ser la del equipo)
      const col = [f.ciudad, ...(TRADUCCIONES[f.ciudad] || [])].map(a => colPorClave.get(claveCiudad(a))).find(Boolean) || null;
      ciudades.set(k, { ciudad: f.ciudad, pais: f.pais, fichas: 0, futbol: 0, valores: [], coleccion: col?.title || '', coleccionId: col?.id || '', coleccionFichas: col?.n ?? '' });
    }
    const c = ciudades.get(k);
    c.fichas += f.fichas; c.futbol += f.futbol;
    c.valores.push(f.como === 'igual' ? f.escrito : `${f.escrito} [${f.como}]`);
  }
  const porCiudad = [...ciudades.values()].sort((a, b) => b.fichas - a.fichas);
  // colecciones de ciudad que hoy existen («X Tickets» con X una ciudad de la lista de áreas)
  // y que ninguna ciudad propuesta recoge (p. ej. Munich Tickets si las fichas dicen «München»)
  const usadas = new Set(porCiudad.map(c => c.coleccionId).filter(Boolean));
  const conocidas = new Set();
  for (const ciudadesPais of Object.values(AREAS)) for (const c of Object.keys(ciudadesPais)) [c, ...(TRADUCCIONES[c] || [])].forEach(a => conocidas.add(claveCiudad(a)));
  porCiudad.forEach(c => conocidas.add(claveCiudad(c.ciudad)));
  const coleccionesSueltas = [...colPorClave.entries()].filter(([k, c]) => conocidas.has(k) && !usadas.has(c.id)).map(([, c]) => c);
  return { filas: filas.sort((a, b) => b.fichas - a.fichas), porCiudad, coleccionesSueltas };
}
