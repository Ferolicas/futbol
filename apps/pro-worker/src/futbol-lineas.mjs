// Líneas de fútbol, de equipos y de jugadores: en cada mercado, el ,5 que queda justo debajo de lo que se espera hoy; su promedio va aparte. Lógica pura.
// Cada competición va aparte: solo cuentan sus partidos de la temporada en ESA competición; si aún no ha jugado ninguno en ella, los de la última temporada de su liga local.
import { parsearSeleccion, vista } from './futbol-motor.mjs';
import { MERCADOS, STAT_JUGADOR } from './futbol-mercados.mjs';
import { lineaDeHoy, lineaDeValores, media } from './lineas-fijas.mjs';
import { MODELOS, cambios } from './tendencia.mjs';

// filas: { comp, temporada } de un equipo o de un jugador, con sus partidos.
export function partidosPropios(filas, partido, liga) {
  const propios = filas.filter((f) => f.comp === partido.competicion_id && f.temporada === partido.temporada); if (propios.length || liga == null) return propios;
  const suyos = filas.filter((f) => f.comp === liga); const ultima = Math.max(...suyos.map((f) => f.temporada)); return suyos.filter((f) => f.temporada === ultima);
}

// ───────── equipos ─────────
// Cada mercado con número: sus ids en la fuente [de local, de visitante], la estadística (vista del motor: A es el equipo y B el rival) y de quién se suma. El primer id es con el que se guarda; los demás son la misma línea con otro nombre.
const suyo = (k) => (d) => d[`A${k}`]; const delPartido = (k) => (d) => (d[`A${k}`] == null || d[`B${k}`] == null ? null : d[`A${k}`] + d[`B${k}`]); const margen = (k) => (d) => (d[`A${k}`] == null || d[`B${k}`] == null ? null : d[`A${k}`] - d[`B${k}`]);
const DEL_EQUIPO = [[[16], [17], ''], [[57], [58], 'c'], [[82], [83], 't'], [[167], [168], 'o']].map(([local, visitante, k]) => ({ ids: [local, visitante], valor: suyo(k), k, ahora: (a) => a }));
const DEL_PARTIDO = [[[5, 50], ''], [[6, 72], '1'], [[26], '2'], [[45], 'c'], [[80], 't'], [[87], 'g'], [[211], 's'], [[164], 'o']].map(([ids, k]) => ({ ids: [ids, ids], valor: delPartido(k), k, ahora: (a, b) => a + b }));
const HANDICAP = [[4, ''], [19, '1'], [56, 'c'], [81, 't']].map(([id, k]) => ({ ids: [[id], [id]], valor: margen(k), handicap: true, k, ahora: (a, b) => a - b }));
// La tendencia de cada estadística (tendencia.mjs). ahora: el nivel de hoy, con lo que hace el equipo (a) y lo que le hacen (b).
const TENDENCIA = { '': 'goles', 1: 'goles', 2: 'goles', c: 'corners', t: 'tarjetas', g: 'puerta', s: 'tiros', o: 'fuera' };
const deLado = (vistas, l) => cambios(MODELOS.futbol.equipo, vistas.map((d) => ({ goles: d[l], posesion: d[`${l}p`], tiros: d[`${l}s`], puerta: d[`${l}g`], corners: d[`${l}c`], faltas: d[`${l}f`], tarjetas: d[`${l}t`], fuera: d[`${l}o`] })));
export const MERCADOS_NUMERO = [...DEL_EQUIPO, ...DEL_PARTIDO, ...HANDICAP];
// Los de sí o no: la selección, escrita desde el equipo (Home: él).
export const MERCADOS_SI_NO = [[8, 'Yes'], [34, 'Yes'], [35, 'Yes'], [59, 'Yes'], [49, 'o/yes 2.5'], ...[24].map((id) => [id, 'Home/Yes']), ...[1, 13, 3, 32, 39, 48, 14, 15, 55, 176, 340, 250, 99, 100, 222].map((id) => [id, 'Home'])];
// Solo salen si hoy se cumplen con un 75 % o más (regla del dueño). «Ambos marcan», que nunca llega, sale cuando es más probable que sí que que no.
const MINIMO = 0.75; const AMBOS_MARCAN = new Set([8, 34, 35, 49]); export const minimoSiNo = (id) => (AMBOS_MARCAN.has(id) ? 0.5 : MINIMO);
const siSale = (id, hoy) => (promedio) => (hoy || promedio >= minimoSiNo(id) ? 1 : null); // donde no hay cálculo de hoy, según lo que lleva hecho
const conSigno = (n) => (n >= 0 ? `+${n}` : `${n}`);

// Las líneas de un equipo en un partido en el que es local o no. registros: sus partidos (crearRegistro), del más antiguo al más reciente.
// hoy: lo que se espera en este partido, contando el rival y las bajas (pronosticarFutbol, futbol-rival.mjs). De ahí salen el `ahora` y qué mercados de sí o no se ponen (minimoSiNo). Si aún no se ha medido (null), cuenta solo lo del equipo.
export function lineasDeEquipo(equipo, registros, esLocal, hoy = null) {
  const vistas = registros.map((r) => vista(r, r.L === equipo, 'A')); const k = esLocal ? 0 : 1; const lado = esLocal ? 'Home' : 'Away'; const o = []; const cambio = { A: deLado(vistas, 'A'), B: deLado(vistas, 'B') };
  const linea = (id, x, l, resto) => o.push({ mercado_id: id, ambito: MERCADOS[id].ambito, ...l, ...resto });
  for (const m of MERCADOS_NUMERO) {
    const nivel = (l) => (hoy ? hoy[l][m.k] : media(vistas.map((d) => d[l + m.k]).filter((n) => n != null)) * cambio[l][TENDENCIA[m.k]]);
    const l = lineaDeHoy(vistas.map(m.valor).filter((n) => n != null), m.ahora(nivel('A'), nivel('B')), { margen: m.handicap }); if (!l) continue;
    const n = m.handicap ? 0 - l.linea : l.linea; linea(m.ids[k][0], null, l, { linea: n, seleccion: m.handicap ? `${lado} ${conSigno(n)}` : `Over ${n}`, orientacion: m.handicap ? 1 : null });
  }
  for (const [id, sel] of MERCADOS_SI_NO) {
    if (hoy && !(hoy.si.get(id) >= minimoSiNo(id))) continue; const { fn } = parsearSeleccion(id, sel); const l = lineaDeValores(vistas.map(fn).filter((n) => n != null), siSale(id, hoy), null); if (!l) continue;
    linea(id, null, l, { linea: null, seleccion: sel.replace('Home', lado), orientacion: null });
  }
  return o;
}

// ───────── jugadores ─────────
// ids: el mercado de la fuente si su equipo es local o visitante (los goleadores van juntos y, en algunos partidos, también separados por equipo). dato: columna que tiene que haber dado la fuente en ese partido.
export const MERCADOS_JUGADOR_FIJOS = [
  { ids: [[92, 231], [92, 218]], siNo: true }, { ids: [[257], [257]], siNo: true }, { ids: [[354], [354]], siNo: true }, { ids: [[350], [350]], siNo: true },
  { ids: [[240], [241]], dato: 'tiros' }, { ids: [[213], [213]], dato: 'entradas' }, { ids: [[266], [266]], dato: 'faltas_cometidas' }, { ids: [[267], [267]], dato: 'paradas' },
];
// filas: sus partidos con minutos (fut_jugador_partido), del más antiguo al más reciente, con `sin`: las columnas que la fuente no dio para nadie en ese partido.
// hoy: lo que se espera de él en este partido (pronosticarJugador, futbol-jugador-hoy.mjs). De ahí salen el `ahora` y qué mercados de sí o no se ponen (minimoSiNo). Donde no están todos los indicadores (null), cuenta su tendencia.
export const lineasDeJugador = (filas, esLocal, hoy = null, cambio = cambios(MODELOS.futbol.jugador, filas)) => MERCADOS_JUGADOR_FIJOS.flatMap((m) => {
  const ids = m.ids[esLocal ? 0 : 1]; const suyo = hoy?.[m.dato ?? ids[0]]; if (m.siNo && hoy && !(suyo >= minimoSiNo(ids[0]))) return []; const x = filas.filter((f) => !f.sin?.includes(m.dato)).map((f) => STAT_JUGADOR[ids[0]](f) ?? 0);
  const l = m.siNo ? lineaDeValores(x.map((n) => (n >= 1 ? 1 : 0)), siSale(ids[0], hoy), null) : lineaDeHoy(x, x.length ? suyo ?? media(x) * cambio[m.dato] : null, { desde: 1 }); return l ? [{ mercado_id: ids[0], ...l }] : [];
});
