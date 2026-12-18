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
    Barcelona: { alias: ['Cornellà de Llobregat', 'Cornella de Llobregat', 'Cornellà', "L'Hospitalet de Llobregat", 'Hospitalet de Llobregat', 'Badalona', 'Sant Adrià de Besòs', 'Sant Joan Despí', 'Esplugues de Llobregat', 'Sant Boi de Llobregat', 'Sant Cugat del Vallès', 'Montjuïc', 'Sabadell'], revisar: ['Montmeló', 'Terrassa', 'Castelldefels'] },
    Valencia: { alias: ['Paterna', 'Burjassot', 'Mislata', 'Torrent', 'Alfafar', 'Sueca'], revisar: ['Cheste'] },
    Sevilla: { alias: ['Dos Hermanas', 'Mairena del Aljarafe', 'Camas'], revisar: [] },
    Bilbao: { alias: ['Barakaldo', 'Getxo', 'Basauri', 'Lezama'], revisar: [] },
  },
  GB: {
    London: { alias: ['Wembley', 'Twickenham', 'Stratford', 'Tottenham', 'Brentford', 'Croydon', 'Selhurst', 'Kingston upon Thames', 'Greenwich', 'Islington', 'Fulham', 'Chelsea', 'Highbury', 'West Ham', 'Holloway', 'Wimbledon', 'Hammersmith', 'Kensington', 'Camden', 'Lord’s', "Lord's", 'The Oval', 'Kennington', 'Bermondsey', 'Bexleyheath', 'Barnet'], revisar: ['Milton Keynes'] },
    Manchester: { alias: ['Salford', 'Old Trafford', 'Stretford', 'Eccles', 'Trafford', 'Bolton'], revisar: [] },
    Liverpool: { alias: ['Anfield', 'Birkenhead', 'Bootle', 'Aintree', 'Prenton'], revisar: [] },
    Glasgow: { alias: ['Paisley', 'Hampden'], revisar: [] },
    Birmingham: { alias: ['Edgbaston', 'West Bromwich', 'Solihull', 'Aston'], revisar: [] },
  },
  IT: {
    Milan: { alias: ['Milano', 'San Siro', 'Assago', 'Sesto San Giovanni', 'Rho', 'Monza', 'Segrate'], revisar: [] },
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


// Uniones aprobadas por Miquel el 18 dic tras el primer inventario.
//   alias:     municipios o barrios del área metropolitana
//   escrituras: la misma ciudad escrita de otra forma
//   corrige:   ubicaciones mal puestas en las fichas (se arreglan en la lista, sin tocar la ficha)
// Decidido que NO entran en su área: Watford (London), Wolverhampton (Birmingham), Motherwell (Glasgow), Yokohama (Tokyo).
export const EXTRA = {
  ES: {
    Madrid: { corrige: ['Ciudad Deportiva del Real'] },
    Bilbao: { alias: ['Ansio-Barakaldo'], corrige: ['Vizcaya'] },
    'San Sebastián': { alias: ['Zubieta', 'Lasarte-Oria'], escrituras: ['San Sebastian', 'Donostia', 'Donostia / San Sebastián'] },
    'Vitoria-Gasteiz': { escrituras: ['Gasteiz / Vitoria', 'Vitoria'] },
    Pamplona: { escrituras: ['Pamplona (Navarra)'] },
    'A Coruña': { alias: ['Abegondo'], escrituras: ['La Coruña'] },
    Villarreal: { escrituras: ['Vila-real'] },
    Alcañiz: { corrige: ['Alcalá de Guadaira'] },
  },
  GB: {
    'Kingston upon Hull': { escrituras: ['Hull'] },
    Silverstone: { corrige: ['Northamptonshire', 'Northampton'] },
  },
  IT: { Bologna: { alias: ['Casalecchio di Reno'] }, Florence: { escrituras: ['Firenze'] } },
  FR: { Bordeaux: { alias: ['Floirac'] }, Nantes: { alias: ['Saint-Herblain'] }, Lille: { alias: ["Villeneuve-d'Ascq"] } },
  PT: { Lisbon: { alias: ['Algés', 'Alverca do Ribatejo', 'Vila Franca de Xira'] }, Porto: { alias: ['Vila do Conde'] } },
  DE: { Hamburg: { corrige: ['Zwochau'] }, Sinsheim: { escrituras: ['Sinsheim-Hoffenheim'] }, Augsburg: { corrige: ['Wertingen'] } },
  NL: { Rotterdam: { corrige: ['Rhoon'] } },
  TR: { 'İzmir': { corrige: ['Konak'] }, Erzurum: { corrige: ['Yakutiye'] }, 'Diyarbakır': { corrige: ['Kayapınar'] }, Kocaeli: { corrige: ['Tunceli'] } },
  DK: { Copenhagen: { alias: ['Frederiksberg'], escrituras: ['København', 'København V'] } },
  CZ: { Prague: { escrituras: ['Praha', 'Hlavní město Praha'] } },
  AT: { Vienna: { escrituras: ['Wien'] } },
  PL: { Warsaw: { escrituras: ['Warszawa'] }, 'Gdańsk': { escrituras: ['Gdansk', 'Gdańsk/Sopot'] } },
  BE: { Brussels: { escrituras: ['Bruxelles'] }, Antwerp: { escrituras: ['Antwerpen'] } },
  CH: { 'Zürich': { alias: ['Dübendorf'] } },
  GR: { Athens: { alias: ['Maroúsi', 'Piraeus', 'Filadelfeia', 'Nea Filadelfeia', 'Moschato'] } },
  IL: { 'Tel Aviv': { escrituras: ['Tel Aviv-Yafo'] } },
  SE: { Stockholm: { alias: ['Johanneshov'] }, 'Göteborg': { alias: ['Partille'] } },
  MC: { Monaco: { escrituras: ['Monte Carlo', 'Monte-Carlo'] } },
  AU: {
    Sydney: { alias: ['Sydney Olympic Park', 'Centennial Park'] }, Melbourne: { alias: ['Docklands', 'Flemington'] },
    Brisbane: { alias: ['Boondall', 'Milton', 'Bowen Hills'] }, Perth: { alias: ['Burswood'] }, Adelaide: { alias: ['Torrensville'] },
  },
  JP: { Tokyo: { alias: ['Koto', 'Saitama', 'Tokorozawa'] }, Kyoto: {} },
  HK: { 'Hong Kong': { alias: ['Kowloon', 'Kai Tak, Kowloon City'] } },
  IE: { Cork: { escrituras: ['Tramore Rd Cork'] }, Slane: { corrige: ['Co. Meath'] } },
  US: {
    'Los Angeles': { alias: ['Hollywood', 'Pomona', 'Cerritos'] }, Dallas: { alias: ['Grand Prairie'] },
    Houston: { alias: ['Sugar Land', 'The Woodlands'] }, Austin: { corrige: ['Texas City'] }, Phoenix: { alias: ['Glendale', 'Tempe'] },
    'San Francisco': { alias: ['Mountain View'] }, Boston: { alias: ['Mansfield'] }, Chicago: { alias: ['Tinley Park'] },
    Detroit: { alias: ['Clarkston', 'Royal Oak'] }, 'St. Louis': { alias: ['Maryland Heights'], escrituras: ['Saint Louis'] },
    Seattle: { alias: ['Auburn'] }, Denver: { alias: ['Morrison', 'Commerce City'] },
    Pittsburgh: { alias: ['Mckees Rocks', 'Burgettstown', 'North Versailles Township'] }, Cleveland: { alias: ['Cuyahoga Falls'] },
    Indianapolis: { alias: ['Noblesville'] }, Minneapolis: { alias: ['Shakopee'] }, Atlanta: { alias: ['Alpharetta'] },
    'Salt Lake City': { alias: ['West Valley City'] }, Portland: { alias: ['Ridgefield'] }, Orlando: { corrige: ['Florida'] },
    Buffalo: { alias: ['Orchard Park'] }, Tampa: { alias: ['Brandon', 'Clearwater Beach'] }, Miami: { alias: ['Davie'] },
  },
  MX: { 'Mexico City': { escrituras: ['Mexico'] }, Guadalajara: { alias: ['Zapopan'] } },
  CO: { 'Medellín': { alias: ['Sabaneta'] } },
  CL: { 'Santiago de Chile': { escrituras: ['Santiago'] } },
  AR: { 'Buenos Aires': { alias: ['San Isidro'] } },
  BR: { 'São Paulo': { corrige: ['São Paulo do Potengi'] } },
};

// Fichas sin ubicación (o con una que no vale) que se resuelven por su estadio
export const POR_ESTADIO = {
  'adare manor': ['IE', 'Adare'],
  'basaksehir fatih terim stadium': ['TR', 'Istanbul'],
};

// Colecciones de ciudad aprobadas por Miquel (18 dic). Solo estas recibirán la regla «ciudad = X».
// Las «X Tickets» que son de equipo (Bournemouth, Sunderland, Atlanta, Sao Paulo, Mexico…) NO están aquí.
export const COLECCIONES_CIUDAD = {
  'gid://shopify/Collection/664259952979': 'Madrid', 'gid://shopify/Collection/664259559763': 'Barcelona',
  'gid://shopify/Collection/692162396499': 'London', 'gid://shopify/Collection/664288067923': 'Manchester',
  'gid://shopify/Collection/664277090643': 'Milan', 'gid://shopify/Collection/664277221715': 'Porto',
  'gid://shopify/Collection/664259887443': 'Vigo', 'gid://shopify/Collection/664260215123': 'Paris',
  'gid://shopify/Collection/664277156179': 'Lisbon', 'gid://shopify/Collection/664286331219': 'Istanbul',
  'gid://shopify/Collection/664276992339': 'Rome', 'gid://shopify/Collection/664276959571': 'Amsterdam',
  'gid://shopify/Collection/664259985747': 'Munich', 'gid://shopify/Collection/664260084051': 'Turin',
  'gid://shopify/Collection/664260018515': 'Sevilla', 'gid://shopify/Collection/664259854675': 'Valencia',
  'gid://shopify/Collection/664259920211': 'Bilbao', 'gid://shopify/Collection/664259690835': 'Buenos Aires',
  'gid://shopify/Collection/664259789139': 'Rio de Janeiro', 'gid://shopify/Collection/664259526995': 'Bogota',
  'gid://shopify/Collection/664259723603': 'Santiago de Chile', 'gid://shopify/Collection/664260116819': 'Gelsenkirchen',
  'gid://shopify/Collection/664260051283': 'Dortmund', 'gid://shopify/Collection/664277188947': 'Norwich',
  'gid://shopify/Collection/664277647699': 'Preston', 'gid://shopify/Collection/664277057875': 'Naples',
  // Eran páginas de equipo (18 dic, opción A): pasan a ser de ciudad y al aplicar la regla de ciudad se les QUITAN
  // las reglas de equipo (título «X vs» y participantes). Los equipos tienen ya su colección propia:
  // Cardiff City FC Tickets (713482961235), Swansea City AFC Tickets (713482994003) y la de Cadiz CF (664255201619).
  'gid://shopify/Collection/664277746003': 'Cardiff', 'gid://shopify/Collection/664277614931': 'Swansea',
  'gid://shopify/Collection/664277123411': 'Cadiz',
};
export const ERAN_DE_EQUIPO = new Set(['gid://shopify/Collection/664277746003', 'gid://shopify/Collection/664277614931', 'gid://shopify/Collection/664277123411']);


// Mapa clave del valor escrito → { ciudad, como }, por país.
function mapaAreas() {
  const m = new Map();
  for (const [pais, ciudades] of Object.entries(AREAS)) for (const [ciudad, { alias, revisar }] of Object.entries(ciudades)) {
    m.set(`${pais}|${claveCiudad(ciudad)}`, { ciudad, como: 'igual' });
    for (const a of alias) if (!revisar.includes(a)) m.set(`${pais}|${claveCiudad(a)}`, { ciudad, como: 'área metropolitana' });
    for (const a of revisar) m.set(`${pais}|${claveCiudad(a)}`, { ciudad, como: 'revisar (¿área metropolitana?)' });
  }
  for (const [pais, ciudades] of Object.entries(EXTRA)) for (const [ciudad, { alias = [], escrituras = [], corrige = [] }] of Object.entries(ciudades)) {
    m.set(`${pais}|${claveCiudad(ciudad)}`, { ciudad, como: 'igual' });
    for (const a of escrituras) m.set(`${pais}|${claveCiudad(a)}`, { ciudad, como: 'escrita de otra forma' });
    for (const a of alias) m.set(`${pais}|${claveCiudad(a)}`, { ciudad, como: 'área metropolitana' });
    for (const a of corrige) m.set(`${pais}|${claveCiudad(a)}`, { ciudad, como: 'ubicación corregida' });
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
    const est = POR_ESTADIO[claveCiudad(p.estadio)];
    const k = est ? `${est[0]}|estadio:${claveCiudad(est[1])}|${claveCiudad(ub)}` : `${p.pais || ''}|${claveCiudad(ub)}`;
    if (!valores.has(k)) valores.set(k, { pais: est ? est[0] : (p.pais || ''), clave: claveCiudad(ub), escritos: new Map(), fichas: [], estadios: new Map(), porEstadio: est ? est[1] : null });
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
    if (v.porEstadio) { ciudad = v.porEstadio; como = 'por estadio'; }
    else if (!v.clave) { ciudad = ''; como = 'sin ubicación'; }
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
  // solo las colecciones de la lista aprobada (COLECCIONES_CIUDAD), nunca por el título: «Cardiff Tickets» es de equipo
  const colPorClave = new Map();
  for (const c of colecciones) if (COLECCIONES_CIUDAD[c.id]) colPorClave.set(claveCiudad(COLECCIONES_CIUDAD[c.id]), c);
  const ciudades = new Map();
  for (const f of filas) {
    if (!f.ciudad) continue;
    const k = `${f.pais}|${claveCiudad(f.ciudad)}`;
    if (!ciudades.has(k)) {
      // solo el nombre de la ciudad y sus traducciones (no los municipios: «Getafe Tickets» podría ser la del equipo)
      const col = colPorClave.get(claveCiudad(f.ciudad)) || null;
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
  const coleccionesSueltas = [...colPorClave.values()].filter(c => !usadas.has(c.id));
  return { filas: filas.sort((a, b) => b.fichas - a.fichas), porCiudad, coleccionesSueltas };
}
