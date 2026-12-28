import { q } from './db.mjs';
import { MERCADOS_JUGADOR_FIJOS, lineasDeJugador, partidosPropios } from './futbol-lineas.mjs';
import { PARTIDOS_POR_JUGAR, competicionesNecesarias, guardarLineas, ligasLocales } from './futbol-picks.mjs';
import { pesosJugadores, pronosticosFutbol } from './futbol-hoy.mjs';
import { INDICADORES, estadoJugador, pronosticarJugador } from './futbol-jugador-hoy.mjs';
import { ESTADISTICAS } from './futbol-rival.mjs';
import { NOMBRES_MERCADOS_JUGADOR, STAT_JUGADOR } from './futbol-mercados.mjs';

// Resultado de una recomendación con la fila real del jugador (null si no hay datos; 'anulada' si no jugó).
export function resultadoJugador(rec, fila) {
  if (!STAT_JUGADOR[rec.mercado_id] || !fila) return null;
  if ((fila.minutos ?? 0) <= 0) return 'anulada';
  return (STAT_JUGADOR[rec.mercado_id](fila) ?? 0) >= Number(rec.linea) ? 'acierto' : 'fallo';
}

// ───────────────────────────── base de datos ─────────────────────────────
const CON_LINEA = new Set(MERCADOS_JUGADOR_FIJOS.filter((m) => !m.siNo).flatMap((m) => m.ids.flat())); // la selección lleva el número: "Nombre - N" (N o más)
const DATOS = MERCADOS_JUGADOR_FIJOS.flatMap((m) => m.dato ?? []);
// Líneas de todos los jugadores de los dos equipos de cada partido (futbol-lineas.mjs), con lo que se espera hoy de cada uno (futbol-jugador-hoy.mjs). Los que no juegan (lesionados, sancionados o, con la alineación oficial, fuera de la convocatoria) no llevan líneas.
export async function generarRecomendacionesJugador(partidoIds) {
  const { rows: partidos } = await q(PARTIDOS_POR_JUGAR, [partidoIds]); if (!partidos.length) return 0;
  const ids = partidos.map((p) => p.id);
  const equipos = [...new Set(partidos.flatMap((p) => [p.local_id, p.visitante_id]))];
  const ligaDe = await ligasLocales(); const comps = competicionesNecesarias(partidos, ligaDe);
  // Plantilla de cada equipo = la de hoy (plantillas.mjs) y quienes jugaron con él en los últimos 150 días, salvo que ahora estén en otro club (no se mira en las selecciones ni en los clubes de los que la fuente no da plantilla).
  // Historial: sus partidos en estas competiciones, con cualquier equipo.
  const { rows: plantel } = await q(
    `SELECT DISTINCT jp.jugador_id AS id, j.nombre, jp.equipo_id
     FROM fut_jugador_partido jp JOIN fut_jugadores j ON j.id = jp.jugador_id JOIN fut_partidos p ON p.id = jp.partido_id
     WHERE jp.equipo_id = ANY($1) AND p.estado = 'final' AND jp.minutos > 0 AND p.inicio > now() - interval '150 days'
       AND (NOT EXISTS (SELECT 1 FROM fut_plantillas f WHERE f.equipo_id = jp.equipo_id) OR NOT EXISTS (SELECT 1 FROM fut_plantillas f WHERE f.jugador_id = jp.jugador_id))
     UNION SELECT f.jugador_id, j.nombre, f.equipo_id FROM fut_plantillas f JOIN fut_jugadores j ON j.id = f.jugador_id WHERE f.equipo_id = ANY($1)`, [equipos]);
  // sin: lo que la fuente no dio para ningún jugador de ese partido (no es que hiciera 0).
  const { rows: filas } = await q(
    `WITH suyos AS (SELECT jp.*, p.competicion_id AS comp, p.temporada, p.inicio FROM fut_jugador_partido jp JOIN fut_partidos p ON p.id = jp.partido_id
       WHERE jp.jugador_id = ANY($1) AND p.competicion_id = ANY($2) AND p.estado = 'final' AND jp.minutos > 0),
     dados AS (SELECT jp.partido_id, ${DATOS.map((c) => `bool_or(jp.${c} IS NOT NULL) AS ${c}`).join(', ')} FROM fut_jugador_partido jp WHERE jp.partido_id IN (SELECT partido_id FROM suyos) GROUP BY 1)
     SELECT s.jugador_id, s.minutos, s.titular, s.posicion, ${INDICADORES.map((c) => `s.${c}`).join(', ')}, s.comp, s.temporada, array_remove(ARRAY[${DATOS.map((c) => `CASE WHEN NOT d.${c} THEN '${c}' END`).join(', ')}], NULL) AS sin
     FROM suyos s JOIN dados d ON d.partido_id = s.partido_id ORDER BY s.inicio, s.partido_id`, [[...new Set(plantel.map((j) => j.id))], comps]);
  // Primero los equipos: si el cálculo ha cambiado, se miden a la vez los dos.
  const historial = Map.groupBy(filas, (f) => f.jugador_id); const deEquipo = Map.groupBy(plantel, (j) => j.equipo_id); const pronosticos = await pronosticosFutbol(partidos, ligaDe); const modelo = await pesosJugadores(); const cifras = (x) => ESTADISTICAS.map((k) => x[k]);
  const lineas = partidos.flatMap((p) => {
    const lados = [p.local_id, p.visitante_id].map((e) => deEquipo.get(e) ?? []); const hoy = pronosticos.get(p.id); const vistos = new Set(); const juega = (id) => (hoy?.convocados ? hoy.convocados.has(id) : !hoy?.fuera.has(id));
    return lados.flatMap((lista, k) => lista.flatMap((j) => {
      if (vistos.has(j.id) || !juega(j.id)) return []; vistos.add(j.id); const suyos = partidosPropios(historial.get(j.id) ?? [], p, ligaDe.get(j.equipo_id));
      const espera = modelo && hoy ? pronosticarJugador(modelo, estadoJugador(suyos), { yo: cifras(hoy.lados[k].A), el: cifras(hoy.lados[k].B), titular: hoy.convocados?.get(j.id) ?? null }) : null;
      return lineasDeJugador(suyos, k === 0, espera).map((l) => ({
        ...l, partido_id: p.id, equipo_id: j.equipo_id, jugador_id: j.id, mercado: NOMBRES_MERCADOS_JUGADOR[l.mercado_id], seleccion: CON_LINEA.has(l.mercado_id) ? `${j.nombre} - ${l.linea}` : j.nombre,
      }));
    }));
  });
  return guardarLineas({ nombre: 'fut_recomendaciones_jugador', columnas: { jugador_id: 'int' }, unica: 'partido_id, jugador_id, mercado_id, linea' }, ids, lineas);
}

export async function liquidarJugadores(partidoId) {
  const { rows: recs } = await q(`SELECT * FROM fut_recomendaciones_jugador WHERE partido_id = $1 AND estado = 'activa'`, [partidoId]);
  if (!recs.length) return 0;
  const { rows: [p] } = await q('SELECT estado, jugadores_ok, stats_intentos FROM fut_partidos WHERE id = $1', [partidoId]);
  if (!p || p.estado !== 'final') return 0;
  const { rows: filas } = await q('SELECT * FROM fut_jugador_partido WHERE partido_id = $1', [partidoId]);
  const por = new Map(filas.map((f) => [f.jugador_id, f]));
  let n = 0;
  for (const r of recs) {
    const suya = por.get(r.jugador_id) ?? { minutos: 0 }; const { dato } = MERCADOS_JUGADOR_FIJOS.find((m) => m.ids.flat().includes(r.mercado_id)) ?? {}; const dada = !dato || !(suya.minutos > 0) || filas.some((f) => f[dato] != null); // si la fuente no la da para nadie, no es que hiciera 0
    let estado = p.jugadores_ok && dada ? resultadoJugador(r, suya) : null;
    if (!estado && p.stats_intentos >= 4) estado = 'anulada'; // la fuente no dará los datos
    if (!estado) continue;
    const fila = por.get(r.jugador_id);
    const valorReal = fila ? STAT_JUGADOR[r.mercado_id](fila) ?? 0 : null;
    await q(`UPDATE fut_recomendaciones_jugador SET estado=$2, valor_real=$3, liquidada_en=now() WHERE id=$1 AND estado='activa'`, [r.id, estado, valorReal]);
    n++;
  }
  return n;
}

export async function anularJugadores(partidoId) {
  await q(`UPDATE fut_recomendaciones_jugador SET estado='anulada', liquidada_en=now() WHERE partido_id=$1 AND estado='activa'`, [partidoId]);
}

// Liquidación anticipada en vivo: si el jugador ya alcanzó la línea, es acierto (los contadores solo suben).
export async function liquidarEnVivoJugadores(partidoId) {
  const { rows: recs } = await q(`SELECT * FROM fut_recomendaciones_jugador WHERE partido_id = $1 AND estado = 'activa'`, [partidoId]);
  if (!recs.length) return 0;
  const { rows: [p] } = await q('SELECT estado FROM fut_partidos WHERE id = $1', [partidoId]);
  if (!p || p.estado !== 'en_juego') return 0;
  const { rows: filas } = await q('SELECT * FROM fut_jugador_partido WHERE partido_id = $1', [partidoId]);
  const por = new Map(filas.map((f) => [f.jugador_id, f]));
  let n = 0;
  for (const r of recs) {
    const fila = por.get(r.jugador_id);
    if (!fila || (fila.minutos ?? 0) <= 0) continue;
    const valor = STAT_JUGADOR[r.mercado_id](fila) ?? 0;
    if (valor < Number(r.linea)) continue;
    await q(`UPDATE fut_recomendaciones_jugador SET estado='acierto', valor_real=$2, liquidada_en=now() WHERE id=$1 AND estado='activa'`, [r.id, valor]);
    n++;
  }
  return n;
}
