// Jugadores de baloncesto (NBA y NCAAB): qué tablas usa cada uno y los partidos de la temporada de cada jugador.
import { q } from './db.mjs';
import { TEMPORADA, TEMPORADA_NCAAB } from './config.mjs';
import { COLUMNAS_CUARTOS, cuartosSQL } from './nba-calculo.mjs';
import { BANQUILLO } from './nba-abiertos.mjs';
import { jugadosDe, totalesDe } from './equipos.mjs';
import { acumulado } from './indicadores-baloncesto.mjs';
import { CAJA, esperarJugadores } from './jugadores-hoy.mjs';

// menos: las U del cálculo anterior, que se siguen liquidando y viendo en los partidos que las tenían. bajas: si hay lista de lesionados.
export const JUGADORES = {
  nba: { pre: '', menos: 'nba_menos', temporada: TEMPORADA, bajas: true },
  ncaab: { pre: 'ncaab_', menos: 'ncaab_menos', temporada: TEMPORADA_NCAAB, bajas: false },
};

// Quién jugó el último partido de cada equipo (o alguno de los últimos `cuantos`): equipo → ids. filas: las de todos los que jugaron, en orden de partido.
export function ultimosPartidos(filas, cuantos = 1) {
  const r = new Map();
  for (const h of filas) { const u = r.get(h.equipo_id) ?? r.set(h.equipo_id, []).get(h.equipo_id); if (u.at(-1)?.partido_id === h.partido_id) u.at(-1).jugaron.add(h.jugador_id); else u.push({ partido_id: h.partido_id, jugaron: new Set([h.jugador_id]) }); }
  return new Map([...r].map(([e, u]) => [e, { partido_id: u.at(-1).partido_id, jugaron: new Set(u.slice(-cuantos).flatMap((x) => [...x.jugaron])) }]));
}

// Todos los jugadores con su historial, del partido más antiguo al más reciente; vacío si no ha jugado. corte: solo los partidos empezados antes de ese instante.
// Cada partido trae también lo que hicieron su equipo (eq) y el rival (riv) y, en la NBA, los indicadores avanzados (av), para la tendencia. fotos: sus totales de la temporada en cada fecha (nba_totales): los últimos o, si se piden, todos.
// pesos: cuánto cuenta cada indicador en cada mercado (tendencia_pesos); null si aún no se ha medido. esperar(plantel): lo que se espera de cada jugador en un partido (esperarJugadores, jugadores-hoy.mjs); null si aún no se ha medido.
export async function temporadaJugadores(deporte = 'nba', corte = null, { fotos = false } = {}) {
  const { pre, temporada: anyo } = JUGADORES[deporte];
  const avanzados = deporte === 'nba';
  const [{ rows: hist }, { rows: plantilla }, totales, { rows: tomas }, { rows: medidos }, jugados, { rows: banquillo }] = await Promise.all([
    q(`SELECT jp.jugador_id, jp.partido_id, jp.equipo_id, p.local_id, p.visitante_id, jp.minutos::float8 AS minutos, jp.pts, jp.reb, jp.ast, jp.stl, jp.blk, jp.tpm, jp.tpa, jp.fgm, jp.fga, jp.ftm, jp.fta, jp.tov, jp.oreb, jp.dreb, jp.pf, jp.mas_menos, jp.titular, p.inicio, ${avanzados ? '(SELECT n.datos FROM nba_avanzado n WHERE n.partido_id = jp.partido_id AND n.jugador_id = jp.jugador_id) AS av, ' : ''}${COLUMNAS_CUARTOS.map((c) => `q.${c}`).join(', ')},
              EXISTS (SELECT 1 FROM ${pre}jugador_cuarto c WHERE c.partido_id = p.id) AS con_partes
       FROM ${pre}jugador_partido jp JOIN ${pre}partidos p ON p.id = jp.partido_id AND p.estado = 'final' AND p.temporada = $1 AND ($2::timestamptz IS NULL OR p.inicio < $2)
       ${cuartosSQL('jp', pre)}
       WHERE jp.jugo ORDER BY p.inicio, p.id`, [anyo, corte]),
    q(`SELECT id, nombre, equipo_id FROM ${pre}jugadores`),
    totalesDe(deporte, anyo),
    avanzados ? q(`SELECT jugador_id, tomada_en, datos FROM (SELECT t.*, max(gp) OVER (PARTITION BY jugador_id) AS lleva FROM nba_totales t WHERE temporada = $1 AND ($2::timestamptz IS NULL OR tomada_en < $2)) t WHERE $3 OR gp >= lleva - 13 ORDER BY jugador_id, gp`, [anyo, corte, fotos]) : { rows: [] },
    q('SELECT deporte, mercados FROM tendencia_pesos WHERE deporte = ANY($1)', [[deporte, `${deporte}-jugadores`]]), jugadosDe(deporte, anyo, corte),
    avanzados ? q(`SELECT jp.partido_id AS partido, jp.jugador_id AS jugador, jp.equipo_id AS equipo, true AS banquillo FROM jugador_partido jp JOIN partidos p ON p.id = jp.partido_id AND p.estado = 'final' AND p.temporada = $1 WHERE jp.motivo_no_juega = $2`, [anyo, BANQUILLO]) : { rows: [] }]); const [medido, modelo] = [deporte, `${deporte}-jugadores`].map((d) => medidos.find((m) => m.deporte === d)?.mercados);
  const jugadores = new Map(plantilla.map((j) => [j.id, { ...j, historial: [], fotos: [] }]));
  for (const h of hist) { h.eq = totales.get(`${h.partido_id}|${h.equipo_id}`); h.riv = totales.get(`${h.partido_id}|${h.equipo_id === h.local_id ? h.visitante_id : h.local_id}`); jugadores.get(h.jugador_id).historial.push(h); }
  for (const f of tomas) jugadores.get(f.jugador_id)?.fotos.push({ t: +new Date(f.tomada_en), x: acumulado(f.datos) });
  const esperar = modelo ? (plantel) => esperarJugadores(modelo, { ...jugados, filas: [...banquillo, ...hist.filter((h) => h.minutos > 0).map((h) => ({ partido: h.partido_id, jugador: h.jugador_id, equipo: h.equipo_id, titular: h.titular, v: CAJA.map((k) => h[k] ?? 0) }))] }, plantel) : null;
  return { ultimo: ultimosPartidos(hist), esperar, jugadores: [...jugadores.values()], pesos: medido ? Object.fromEntries(Object.entries(medido).map(([m, x]) => [m, x.pesos])) : null };
}
