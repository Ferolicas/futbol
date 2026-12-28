// Líneas de los equipos: en cada mercado y parte del partido, el .5 que queda justo debajo de lo que se espera hoy (`ahora`). Solo por encima. Lo que se espera hoy y quién gana salen de rival.mjs y cruces.mjs, que cuentan el rival; sin ellos, del nivel del equipo. Su promedio en la temporada va aparte. La casa no cuenta. Lógica pura.
import { lineaDeValores, media, medioPunto } from './lineas-fijas.mjs';
import { MODELOS, cambios } from './tendencia.mjs';

// Partes del partido: los periodos que suman, empezando en 0. FG: el partido entero con la prórroga; las demás, sin ella.
const CUARTOS = { periodos: 4, ambitos: { FG: [0, 1, 2, 3], Q1: [0], Q2: [1], Q3: [2], Q4: [3], H1: [0, 1], H2: [2, 3] } };
const TIEMPOS = { periodos: 3, ambitos: { FG: [0, 1, 2], P1: [0], P2: [1], P3: [2] } };
// Béisbol: las primeras 1, 3, 5 y 7 entradas, que son las partes que dan las casas.
const hasta = (n) => Array.from({ length: n }, (_, i) => i); const ENTRADAS = { periodos: 9, ambitos: { FG: hasta(9), E1: hasta(1), E3: hasta(3), E5: hasta(5), E7: hasta(7) } };
export const EQUIPOS = { nba: CUARTOS, ncaab: { periodos: 2, ambitos: { FG: [0, 1], H1: [0], H2: [1] } }, nfl: CUARTOS, ncaaf: CUARTOS, nhl: TIEMPOS, ncaah: TIEMPOS, mlb: ENTRADAS, ncaabe: ENTRADAS };
export const AMBITOS_GANADOR = ['FG', 'H1', 'H2', 'E5']; // en béisbol la mitad del partido son las primeras 5 entradas

// Lo que mide cada mercado con lo que hace el equipo (a) y su rival (b). ganador: 1 si gana y 0 si pierde; el empate no cuenta.
export const VALOR_EQUIPO = { total_equipo: (a) => a, total_partido: (a, b) => a + b, handicap: (a, b) => a - b, ambos: Math.min, ganador: (a, b) => (a === b ? null : a > b ? 1 : 0) };
const suma = (v) => v.reduce((a, b) => a + b, 0);

// Marcador de un equipo en el partido entero. La fuente a veces deja un gol o unos puntos fuera de los periodos, o cierra el marcador antes que ellos: vale el mayor.
export const marcadorFinal = (sumado, marcador) => Math.max(sumado, marcador ?? 0);

// partidos: [{ id, inicio, local_id, visitante_id, puntos_local, puntos_visitante }]; filas: puntos por periodo [{ partido_id, equipo_id, periodo, puntos }]. Devuelve los que tienen los puntos de los dos, en orden.
export function juegosDe(partidos, filas, { periodos }) {
  const por = new Map(); for (const f of filas) { const g = por.get(f.partido_id) || por.set(f.partido_id, {}).get(f.partido_id); (g[f.equipo_id] ||= {})[f.periodo] = f.puntos; }
  return partidos.map((p) => {
    const g = por.get(p.id); if (!g?.[p.local_id] || !g?.[p.visitante_id]) return null; const equipos = [p.local_id, p.visitante_id];
    const q = equipos.map((e) => Array.from({ length: periodos }, (_, i) => g[e][i + 1] ?? 0)); const marcador = [p.puntos_local, p.puntos_visitante];
    return { id: p.id, inicio: new Date(p.inicio).getTime(), equipos, q, extra: equipos.map((e, k) => marcadorFinal(suma(Object.values(g[e])), marcador[k]) - suma(q[k])) };
  }).filter(Boolean).sort((a, b) => a.inicio - b.inicio || a.id - b.id);
}
// Puntos de un equipo (0 local, 1 visitante) en una parte.
export const puntosDe = (juego, k, ambito, { ambitos }) => suma(ambitos[ambito].map((i) => juego.q[k][i])) + (ambito === 'FG' ? juego.extra[k] : 0);

const LINEA = { handicap: medioPunto, ganador: () => 1 }; const deTotal = (promedio) => (promedio >= 0.5 ? medioPunto(promedio) : null);
// Un mercado con la línea de lo que se espera hoy (ahora) y cómo le ha ido con ella en la temporada. linea: null si no tiene (no llega a 0,5) y en el ganador.
export function conLinea(l, ahora) {
  const hoy = ahora === null ? null : Math.round(ahora * 10) / 10 || 0; const x = lineaDeValores(l.valores, () => (LINEA[l.mercado] ?? deTotal)(hoy), hoy);
  return { ...l, ...x, linea: !x || l.mercado === 'ganador' ? null : l.mercado === 'handicap' ? 0 - x.linea : x.linea };
}
// El nivel de hoy en cada mercado, con lo que hace de media el equipo en esa parte (a), lo que le hacen (b) y cuánto han cambiado los dos (ca, cb). x: su promedio en ese mercado.
const AHORA = { total_equipo: ({ a, ca }) => a * ca, total_partido: ({ a, b, ca, cb }) => a * ca + b * cb, handicap: ({ a, b, ca, cb }) => a * ca - b * cb, ambos: ({ x, a, b, ca, cb }) => x + (a * (ca - 1) + b * (cb - 1)) / 2 };
// totales: Map "partido|equipo" → lo que sumaron sus jugadores (totalesDe, equipos.mjs). El ganador sale siempre, con lo que lleva ganado: a quién se le pone lo decide equipos-picks.mjs. Todos los mercados de un equipo, con la línea que tendrían sin contar el rival: [{ mercado, ambito, lado, valores, linea, de, cumplidos, racha_max, racha_fallo, racha, promedio, ahora }]. En el hándicap, promedio y ahora son su diferencia con el rival y la línea, el hándicap que se le da (gana de 4,5 → −4,5).
export function lineasEquipo(equipo, juegos, cfg, deporte, totales = new Map()) {
  const suyos = juegos.flatMap((j) => { const k = j.equipos.indexOf(equipo); return k < 0 ? [] : [[j, k]]; });
  const cambio = (deQuien) => cambios(MODELOS[deporte].equipo, suyos.map(([j, k]) => ({ ...totales.get(`${j.id}|${j.equipos[deQuien(k)]}`), pts: puntosDe(j, deQuien(k), 'FG', cfg) }))).pts; const ca = cambio((k) => k); const cb = cambio((k) => 1 - k);
  return Object.keys(cfg.ambitos).flatMap((ambito) => Object.keys(VALOR_EQUIPO).flatMap((mercado) => {
    if (mercado === 'ganador' && !AMBITOS_GANADOR.includes(ambito)) return [];
    const puntos = suyos.map(([j, k]) => [puntosDe(j, k, ambito, cfg), puntosDe(j, 1 - k, ambito, cfg)]); const x = puntos.map(([a, b]) => VALOR_EQUIPO[mercado](a, b)).filter((n) => n !== null); if (!x.length) return [];
    return [conLinea({ mercado, ambito, lado: mercado === 'ganador' ? 'favorito' : 'over', valores: x }, AHORA[mercado]?.({ x: media(x), a: media(puntos.map(([a]) => a)), b: media(puntos.map(([, b]) => b)), ca, cb }) ?? null)];
  }));
}
