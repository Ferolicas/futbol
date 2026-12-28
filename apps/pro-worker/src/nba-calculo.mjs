// Jugadores de baloncesto (NBA y NCAA): mercados y líneas fijas. Cada jugador solo con sus propios partidos de la temporada. Lógica pura.
import { lineaDeValores, media } from './lineas-fijas.mjs';
import { cambiosBaloncesto } from './indicadores-baloncesto.mjs';

export const PESOS = [0.15, 0.35, 0.5]; // temporada, últimos 10, últimos 5 (pesos fijados por el dueño; los usan los equipos)

const categoria = (n) => (r) => [r.pts, r.reb, r.ast, r.stl, r.blk].sort((a, b) => b - a)[n - 1];
const mayorIgual10 = (n) => (r) => (categoria(n)(r) >= 10 ? 1 : 0);

// Partes del partido: cuartos que suman.
export const PARTES = { q1: [1], q2: [2], q3: [3], q4: [4], h1: [1, 2], h2: [3, 4] };
const DK_Q1 = { pts: 'Points Milestones - 1st Quarter', reb: 'Rebounds Milestones - 1st Quarter', ast: 'Assists Milestones - 1st Quarter' };
const partes = Object.fromEntries(Object.entries(PARTES).flatMap(([parte, cuartos]) => ['pts', 'reb', 'ast'].map((e) => [parte + e, {
  dk: parte === 'q1' ? DK_Q1[e] : null, parte, de: [e], valor: (r) => cuartos.reduce((s, n) => s + r[`q${n}_${e}`], 0),
}])));

// Mercados que se recomiendan. dk: nombre en DraftKings (null: no da líneas de ese mercado). valor: lo que hizo el jugador, para liquidar.
// binario: sí/no; su escalón es 1. de: lo que lo forma (pts, reb, ast, tpm, stl, blk); su tendencia es la de cada parte.
export const MERCADOS = {
  pts: { dk: 'Points Milestones', de: ['pts'], valor: (r) => r.pts },
  reb: { dk: 'Rebounds Milestones', de: ['reb'], valor: (r) => r.reb },
  ast: { dk: 'Assists Milestones', de: ['ast'], valor: (r) => r.ast },
  tpm: { dk: '3-Point Field Goals Milestones', de: ['tpm'], valor: (r) => r.tpm },
  pra: { dk: 'Points + Assists + Rebounds Milestones', de: ['pts', 'reb', 'ast'], valor: (r) => r.pts + r.reb + r.ast },
  pr: { dk: 'Points + Rebounds Milestones', de: ['pts', 'reb'], valor: (r) => r.pts + r.reb },
  pa: { dk: 'Points + Assists Milestones', de: ['pts', 'ast'], valor: (r) => r.pts + r.ast },
  ar: { dk: 'Rebounds + Assists Milestones', de: ['reb', 'ast'], valor: (r) => r.reb + r.ast },
  stl: { dk: 'Steals Milestones', de: ['stl'], valor: (r) => r.stl },
  blk: { dk: 'Blocks Milestones', de: ['blk'], valor: (r) => r.blk },
  sb: { dk: 'Steals + Blocks Milestones', de: ['stl', 'blk'], valor: (r) => r.stl + r.blk },
  ...partes,
  dd: { dk: 'To Record a Double Double', binario: true, valor: mayorIgual10(2) },
  td: { dk: 'To Record a Triple Double', binario: true, valor: mayorIgual10(3) },
};
export const serie = (mercado, historial) => historial.map(MERCADOS[mercado].valor);

// Columnas q1_pts … q4_ast de la tabla jugador_cuarto (alias de la fila del partido: partido_id y jugador_id).
export const COLUMNAS_CUARTOS = [1, 2, 3, 4].flatMap((n) => ['pts', 'reb', 'ast'].map((e) => `q${n}_${e}`));
// En NCAAB (pre 'ncaab_') el periodo es la mitad: la 1ª va en q1 y la 2ª en q3, y así las mitades se suman igual.
export const cuartosSQL = (alias, pre = '') => `LEFT JOIN LATERAL (SELECT ${[1, 2, 3, 4].flatMap((n) => ['pts', 'reb', 'ast'].map((e) => `COALESCE(SUM(c.${e}) FILTER (WHERE c.periodo = ${pre ? { 1: 1, 3: 2 }[n] ?? 0 : n}), 0)::int AS q${n}_${e}`)).join(', ')}
  FROM ${pre}jugador_cuarto c WHERE c.partido_id = ${alias}.partido_id AND c.jugador_id = ${alias}.jugador_id) q ON true`;

// Lo que se espera con los pesos, para la holgura (H.) de los demás deportes.
const tramos = (x) => [x, x.slice(-10), x.slice(-5)];
export const nivel = (x) => ({ mu: tramos(x).reduce((s, v, i) => s + PESOS[i] * media(v), 0) });

// ───────── líneas fijas (escalones fijados por el dueño) ─────────
// En cada mercado, el escalón más alto al que llega su promedio de la temporada: en puntos, 18,9 → 15 y 20,01 → 20. Si no llega al primero, no tiene línea en ese mercado.
// Las acabadas en ,5 son líneas de más de: 16,5 se cumple con 17.
const escalones = (desde, hasta, paso = 1) => Array.from({ length: (hasta - desde) / paso + 1 }, (_, i) => desde + i * paso);
const por = (partes, mercado, lista) => Object.fromEntries(partes.map((p) => [p + mercado, lista]));
const COMBO = escalones(5, 50, 5); const DEFENSA = escalones(1, 8); const REBOTES = escalones(1, 18); const CUARTOS = ['q1', 'q2', 'q3', 'q4']; const MITADES = ['h1', 'h2'];
const LA_MITAD = 0.5; // doble doble y triple doble: si lo ha hecho en la mitad de sus partidos o más
const PARTIDO = { pts: escalones(5, 30, 5), reb: REBOTES, ast: escalones(2, 9), tpm: escalones(1, 15), stl: DEFENSA, blk: DEFENSA };
const POR_MITADES = { ...por(MITADES, 'pts', escalones(1.5, 30.5)), ...por(MITADES, 'reb', REBOTES), ...por(MITADES, 'ast', escalones(1.5, 15.5)) };
const SI_O_NO = { dd: [LA_MITAD], td: [LA_MITAD] };
export const ESCALONES = {
  nba: { ...PARTIDO, sb: DEFENSA, pra: COMBO, pr: COMBO, pa: COMBO, ar: COMBO, ...por(CUARTOS, 'pts', escalones(1.5, 8.5)), ...por(CUARTOS, 'reb', REBOTES), ...por(CUARTOS, 'ast', [1, 3, 5]), ...POR_MITADES, ...SI_O_NO },
  // NCAA: igual, sin cuartos (se juega a dos mitades) y con el PRA como único combinado, que en la casa es una sola línea de más o menos: el promedio sin decimales, menos medio punto (27,4 → 26,5).
  ncaab: { ...PARTIDO, pra: null, ...POR_MITADES, ...SI_O_NO },
};
export function lineaFija(mercado, promedio, deporte = 'nba') {
  const lista = ESCALONES[deporte][mercado]; if (!lista) return promedio >= 1 ? Math.floor(promedio) - 0.5 : null;
  const linea = lista.findLast((n) => promedio >= n) ?? null; return linea !== null && MERCADOS[mercado].binario ? 1 : linea;
}
// Todas las líneas de un jugador: [{ mercado, linea, escalon, de, cumplidos, racha_max, racha_fallo, racha, promedio, ahora }] (lineaDeValores). escalon: lo que tiene que hacer para cumplirla. Un partido sin jugada a jugada (con_partes) no cuenta en los cuartos ni en las mitades.
// fotos y pesos: para la tendencia con todos los indicadores (temporadaJugadores). hoy: lo que se espera de él en el partido (jugadores-hoy.mjs), que manda en el `ahora`. trozos: qué parte de lo que hace un jugador cae en cada cuarto o mitad (trozosDe).
const FIAR = 40; // partidos para fiarse de su propio reparto por cuartos y mitades: en pocos partidos es sobre todo azar
export function trozosDe(jugadores) {
  const suma = {}; for (const { historial } of jugadores) for (const h of historial) if (h.con_partes) for (const e of ['pts', 'reb', 'ast']) { suma[e] = (suma[e] ?? 0) + MERCADOS[e].valor(h); for (const p of Object.keys(PARTES)) suma[p + e] = (suma[p + e] ?? 0) + MERCADOS[p + e].valor(h); }
  return Object.fromEntries(Object.keys(partes).map((m) => [m, suma[MERCADOS[m].de[0]] > 0 ? suma[m] / suma[MERCADOS[m].de[0]] : null]));
}
export function lineasDe(historial, deporte = 'nba', { fotos = [], pesos = null, hoy = null, trozos = null } = {}) {
  const conPartes = historial.filter((h) => h.con_partes); const cambio = cambiosBaloncesto(deporte, historial, fotos, pesos, hoy); const suya = (k) => media(serie(k, historial));
  return Object.keys(ESCALONES[deporte]).flatMap((mercado) => {
    const { parte, binario, de } = MERCADOS[mercado]; const x = serie(mercado, parte ? conPartes : historial); if (!x.length) return [];
    const ahora = binario ? null : (parte ? (trozos?.[mercado] ? (media(x) * x.length + FIAR * suya(de[0]) * trozos[mercado]) / (x.length + FIAR) : media(x)) * cambio[de[0]] : de.reduce((a, k) => a + suya(k) * cambio[k], 0)); // en los cuartos y las mitades, lo que cambia en el partido entero
    const l = lineaDeValores(x, (promedio) => lineaFija(mercado, promedio, deporte), ahora);
    return l ? [{ mercado, escalon: Math.ceil(l.linea), ...l }] : [];
  });
}
