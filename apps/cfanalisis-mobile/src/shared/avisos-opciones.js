// Avisos que se pueden elegir en cada partido favorito. La clave es también el tipo de evento (avisos-eventos.mjs). Sin dependencias: la usa también la página.
const o = (clave, nombre, icono) => ({ clave, nombre, icono });
const baloncesto = [o('marcador', 'Marcador', '📊'), o('puntos', 'Puntos', '🏀'), o('triples', 'Triples', '🎯'), o('rebotes', 'Rebotes', '💪'), o('asistencias', 'Asistencias', '🤝'), o('robos', 'Robos', '🖐️'), o('tapones', 'Tapones', '🛡️')];
const americano = [o('marcador', 'Marcador', '📊'), o('touchdowns', 'Touchdowns', '🏈'), o('goles_campo', 'Goles de campo', '🥅'), o('intercepciones', 'Intercepciones', '🛑'), o('capturas', 'Capturas (sacks)', '💥'), o('perdidos', 'Balones sueltos', '⚠️')];
export const AVISOS = {
  futbol: [o('goles', 'Goles', '⚽'), o('corners', 'Córners', '🚩'), o('tiros', 'Remates', '◉'), o('tiros_puerta', 'Remates a puerta', '🎯'), o('tarjetas', 'Tarjetas', '🟨'), o('penaltis', 'Penaltis', '🅿️'), o('cambios', 'Cambios', '🔄'), o('faltas', 'Faltas', '⚠️')],
  nba: baloncesto, ncaab: baloncesto, nfl: americano, ncaaf: americano,
  nhl: [o('marcador', 'Marcador', '📊'), o('goles', 'Goles', '🏒'), o('asistencias', 'Asistencias', '🤝')],
  mlb: [o('marcador', 'Marcador', '📊'), o('jonrones', 'Jonrones', '⚾'), o('hits', 'Hits', '🏏')],
  ncaabe: [o('marcador', 'Marcador', '📊')], // ESPN no da los jugadores en directo
};
export const limpiarAvisos = (deporte, lista) => { const ok = new Set((AVISOS[deporte] ?? []).map((x) => x.clave)); return [...new Set(Array.isArray(lista) ? lista : [])].filter((x) => ok.has(x)); };
