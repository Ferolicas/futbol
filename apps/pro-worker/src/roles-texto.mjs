// Rol de cada jugador: cómo se llama su posición y su fuerte, y qué mercados son de cada fuerte. Sin dependencias: lo usan el motor (roles.mjs) y la pantalla.
// mercados: los del propio fuerte. afines: los que lo incluyen en parte.
const partes = (e) => [e, ...['q1', 'q2', 'q3', 'q4', 'h1', 'h2'].map((p) => p + e)];
const baloncesto = {
  pts: { nombre: 'Puntos', mercados: partes('pts'), afines: ['pra', 'pr', 'pa'] }, reb: { nombre: 'Rebotes', mercados: partes('reb'), afines: ['pra', 'pr', 'ar'] },
  ast: { nombre: 'Asistencias', mercados: partes('ast'), afines: ['pra', 'pa', 'ar'] },
};
const americano = {
  pases: { nombre: 'Pase', mercados: ['pases', 'completados', 'pase_largo', 'interceptados'], afines: [] }, acarreos: { nombre: 'Acarreos', mercados: ['acarreos'], afines: ['td', 'td2'] },
  recepciones: { nombre: 'Recepciones', mercados: ['recepciones', 'recepcion_larga'], afines: ['td', 'td2'] },
  asistidas: { nombre: 'Placajes', mercados: ['asistidas'], afines: [] },
  pie: { nombre: 'Pateo', mercados: ['puntos_pie'], afines: [] },
};
const beisbol = {
  hits: { nombre: 'Bateo', mercados: ['hits', 'sencillos', 'dobles', 'triples', 'jonrones', 'extrabase', 'totales'], afines: ['hci', 'hcr', 'hr', 'hbr'] }, p_ponches: { nombre: 'Ponches', mercados: ['p_ponches'], afines: ['outs'] },
};
export const ROLES = {
  nba: baloncesto, ncaab: baloncesto, nfl: americano, ncaaf: americano,
  nhl: {
    goles: { nombre: 'Gol', mercados: ['gol', 'gol2', 'gol3'], afines: ['puntos', 'tiros'] }, asist: { nombre: 'Asistencias', mercados: ['asist'], afines: ['puntos', 'pp'] },
    bloqueos: { nombre: 'Bloqueos', mercados: ['bloqueos'], afines: [] }, paradas: { nombre: 'Paradas', mercados: ['paradas'], afines: [] },
  },
  mlb: beisbol, ncaabe: beisbol,
  futbol: {
    gol: { nombre: 'Gol', mercados: [92, 231, 218], afines: [257, 240, 241] }, crear: { nombre: 'Crear juego', mercados: [354], afines: [257] },
    robo: { nombre: 'Robo de balón', mercados: [213], afines: [266] }, paradas: { nombre: 'Paradas', mercados: [267], afines: [] },
  },
};
// Lo que se enseña junto al nombre: "Gol", "Puntos". null si no se sabe.
export const textoRol = (deporte, rol) => ROLES[deporte]?.[rol]?.nombre ?? null;
// 0: mercado de su fuerte; 1: lo incluye en parte; 2: los demás.
export const afinidad = (deporte, rol, mercado) => { const r = ROLES[deporte]?.[rol]; return !r ? 2 : r.mercados.includes(mercado) ? 0 : r.afines.includes(mercado) ? 1 : 2; };
