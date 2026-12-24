// ============================================================================
//  REGLAS DE LOS TEXTOS DE COLECCIONES  ·  este es el archivo para cambiarlas
//  En GitHub: lápiz (Edit) → cambiar → Commit changes. Vale desde la siguiente ejecución.
//  Cambia solo números y textos entre comillas; deja comas, comillas y llaves.
//
//  Lo que NO está aquí, sino en la ficha de cada colección en Shopify (Metacampos):
//    AI Enabled   encendido = texto automático · apagado = descripción normal
//    AI Prompt    instrucciones propias de esa colección
//    AI Ritmo     "partidos" (equipos) o "quincenal" (todo lo demás)
//    AI Forzar    encendido = se rehace en la siguiente pasada diaria y se apaga solo
//  La hora de la pasada diaria está en .github/workflows/textos.yml (línea "cron", hora UTC).
// ============================================================================

export const REGLAS = {
  // Equipos (AI Ritmo = partidos): se rehace al día siguiente de cada partido.
  partidos: {
    minimoDias: 2,   // nunca más a menudo que esto (la NBA juega casi cada dos días)
    maximoDias: 7,   // si no hay partido, se rehace igual a los 7 días
    caducaDias: 8,   // si no se ha rehecho en 8 días, se oculta y sale la descripción normal
  },
  // Sin partidos propios (AI Ritmo = quincenal): ligas, torneos, ciudades, artistas, F1…
  quincenal: {
    maximoDias: 14,
    caducaDias: 17,
  },

  modelo: 'gpt-6.1-terra',  // gpt-6-luna (barato) · gpt-6.1-terra (medio) · gpt-6.2-sol (mejor y más caro)
  topeDiario: 6,            // dólares como máximo en cada pasada automática
  avisarDesde: 5,           // email si fallan 5 colecciones o más (un fallo suelto se reintenta al día siguiente)
};

// Instrucciones que se añaden a TODOS los prompts y mandan sobre ellos (en inglés, como los prompts).
export const PARA_TODAS = `TICKET MENTION — THIS OVERRIDES ANY EARLIER INSTRUCTION
infotickets.com does not sell tickets. It is an information site that compares ticket sellers, and the purchase is always made on the seller's own website.
Never write that fans can buy, purchase, book, order or get tickets on, from, at or through infotickets.com, and never call it official or a partner.
Near the end, write one natural sentence saying that fans can compare sellers or check ticket options for the TARGET ENTITY on infotickets.com. No invented urgency or availability.`;

// Solo para los equipos.
export const PARA_EQUIPOS = `TIMING
This article is rewritten the day after each match. Lead with the latest official match and then give the next confirmed one.`;

// Solo para las quincenales: textos más amplios, que aguanten dos semanas.
export const PARA_QUINCENALES = `TIMING — THIS OVERRIDES ANY EARLIER INSTRUCTION ABOUT WEEKLY NEWS
This article stays online for more than two weeks, so every sentence must still be true and useful 16 days from today.
Write a broader current guide to the TARGET ENTITY: where the season, tournament, tour or calendar stands, its format, the confirmed dates and venues of the coming weeks and months, and what a fan planning a trip should know.
Do not lead with a single recent result. Do not use a league table position, a points gap, a streak, or words such as "this week", "this weekend", "yesterday", "tomorrow", "next match" or "latest". Always write full dates with the year.
If the TARGET ENTITY is a city, write about the city itself: several of its clubs, stadiums, arenas, concerts and big events, never just one club. If it is a league or competition, spread the examples across several clubs from different cities.
If an edition is already over, say so plainly and write about the next confirmed edition.
It must still be specific to this season and based on facts verified today, not a timeless encyclopedia entry.`;
