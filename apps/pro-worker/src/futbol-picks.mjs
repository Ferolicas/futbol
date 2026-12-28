import { pool, q } from './db.mjs';
import { avanceFutbol, crearRegistro, orientacionLadder, parsearSeleccion, vista } from './futbol-motor.mjs';
import { lineasDeEquipo, partidosPropios } from './futbol-lineas.mjs';
import { pronosticosFutbol } from './futbol-hoy.mjs';
import { MERCADOS } from './futbol-mercados.mjs';
export { MERCADOS, avanceFutbol, crearRegistro, orientacionLadder, parsearSeleccion, vista };

// Resultado de una recomendación con el registro real del partido: 'acierto' | 'fallo' | 'anulada' (devolución) | null (falta el dato).
export function resultadoFutbol(rec, registro) {
  const orient = rec.orientacion ? { Home: rec.orientacion, Away: rec.orientacion } : {};
  const ps = parsearSeleccion(rec.mercado_id, rec.seleccion, orient);
  if (!ps) return null;
  const r = ps.fn(vista(registro, true, 'A'));
  if (r === undefined) return null;
  if (r === null) return 'anulada';
  return r === 1 ? 'acierto' : 'fallo';
}

// ───────────────────────────── base de datos ─────────────────────────────
const COLUMNAS = 'id, competicion_id, temporada, inicio, estado_api, local_id, visitante_id, goles_local, goles_visitante, ht_local, ht_visitante, ft_local, ft_visitante, et_local, pen_local, pen_visitante, eventos_ok';
// Los partidos terminados de cada equipo en unas competiciones, en orden: Map equipo → registros, con su competición y su temporada. Sin eventos guardados, los mercados que salen de ellos quedan sin dato.
async function registrosDe(equipos, competiciones) {
  const { rows: partidos } = await q(`SELECT ${COLUMNAS} FROM fut_partidos WHERE estado = 'final' AND competicion_id = ANY($1) AND (local_id = ANY($2) OR visitante_id = ANY($2)) ORDER BY inicio, id`, [competiciones, equipos]);
  const ids = partidos.map((p) => p.id);
  const [{ rows: est }, { rows: ev }] = await Promise.all([
    q('SELECT * FROM fut_estadisticas_equipo WHERE partido_id = ANY($1)', [ids]),
    q(`SELECT partido_id, minuto, extra, equipo_id, tipo, detalle FROM fut_eventos WHERE partido_id = ANY($1) AND tipo IN ('Goal','Card')`, [ids]),
  ]);
  const E = Map.groupBy(est, (x) => x.partido_id); const V = Map.groupBy(ev, (x) => x.partido_id); const por = new Map(equipos.map((e) => [e, []]));
  for (const p of partidos) {
    const r = Object.assign(crearRegistro(p, E.get(p.id), p.eventos_ok ? V.get(p.id) ?? [] : null), { temporada: p.temporada }); if (r.ftl == null || r.ftv == null) continue;
    por.get(p.local_id)?.push(r); por.get(p.visitante_id)?.push(r);
  }
  return por;
}

// Liga local de cada equipo: la liga nacional con más partidos suyos en la base.
export async function ligasLocales() {
  const { rows } = await q(
    `SELECT equipo, comp FROM (
       SELECT x.equipo, x.comp, row_number() OVER (PARTITION BY x.equipo ORDER BY count(*) DESC, x.comp) rn
       FROM (SELECT local_id AS equipo, competicion_id AS comp FROM fut_partidos WHERE estado = 'final'
             UNION ALL SELECT visitante_id, competicion_id FROM fut_partidos WHERE estado = 'final') x
       JOIN fut_competiciones c ON c.id = x.comp AND c.tipo = 'League' AND c.pais <> 'World'
       GROUP BY x.equipo, x.comp) y WHERE rn = 1`);
  return new Map(rows.map((r) => [r.equipo, r.comp]));
}

// Competiciones de los partidos y ligas locales de sus equipos.
export const competicionesNecesarias = (partidos, ligaDe) => [...new Set(partidos.flatMap((p) => [p.competicion_id, ligaDe.get(p.local_id), ligaDe.get(p.visitante_id)]).filter((c) => c != null))];

export const PARTIDOS_POR_JUGAR = `SELECT id, competicion_id, temporada, inicio, local_id, visitante_id FROM fut_partidos WHERE id = ANY($1) AND estado = 'programado'`;

// Guarda las líneas de unos partidos y retira las que ya no lo son. Se rehacen en cada análisis y solo cambian si el promedio cruza otra línea. En fútbol no se usan cuotas para nada. Devuelve cuántas son nuevas.
// tabla: { nombre, columnas: { columna: tipo }, unica: columnas que dicen que es la misma línea }.
export async function guardarLineas({ nombre, columnas, unica }, partidos, lineas) {
  const tipos = { partido_id: 'bigint', equipo_id: 'int', mercado_id: 'int', mercado: 'text', seleccion: 'text', linea: 'numeric', partidos_previos: 'int', cumplidos: 'int', racha_max: 'int', racha_fallo: 'int', racha: 'int', promedio: 'real', ahora: 'real', ...columnas };
  const cols = Object.keys(tipos); const def = Object.entries(tipos).map(([c, t]) => `${c} ${t}`).join(', '); const cambian = ['partidos_previos', 'cumplidos', 'racha_max', 'racha_fallo', 'racha', 'promedio', 'ahora', 'linea'];
  const datos = JSON.stringify(lineas.map((l) => ({ ...l, partidos_previos: l.de }))); const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const { rows } = await c.query(`INSERT INTO ${nombre} AS r (${cols.join(', ')}, fija) SELECT ${cols.join(', ')}, true FROM jsonb_to_recordset($1::jsonb) AS x(${def})
      ON CONFLICT (${unica}) DO UPDATE SET fija = true, estado = 'activa', ${cambian.map((k) => `${k} = EXCLUDED.${k}`).join(', ')}, frecuencia = NULL, probabilidad = NULL, valor = NULL, esperado = NULL, cuota = NULL
      WHERE r.estado IN ('activa', 'sin_valor') RETURNING xmax = 0 AS nueva, r.id`, [datos]);
    await c.query(`UPDATE ${nombre} SET estado = 'sin_valor' WHERE partido_id = ANY($1) AND estado = 'activa' AND NOT id = ANY($2)`, [partidos, rows.map((r) => r.id)]);
    await c.query('COMMIT'); return rows.filter((r) => r.nueva).length;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}

// Líneas fijas de los dos equipos de cada partido (futbol-lineas.mjs), con lo que se espera hoy contra ese rival y con esas bajas (futbol-hoy.mjs).
export async function generarRecomendacionesFutbol(partidoIds) {
  const { rows: partidos } = await q(PARTIDOS_POR_JUGAR, [partidoIds]); if (!partidos.length) return 0;
  const ids = partidos.map((p) => p.id); const ligaDe = await ligasLocales();
  const [registros, hoy] = await Promise.all([registrosDe([...new Set(partidos.flatMap((p) => [p.local_id, p.visitante_id]))], competicionesNecesarias(partidos, ligaDe)), pronosticosFutbol(partidos, ligaDe)]);
  const lineas = partidos.flatMap((p) => [p.local_id, p.visitante_id].flatMap((equipo_id, l) => lineasDeEquipo(equipo_id, partidosPropios(registros.get(equipo_id), p, ligaDe.get(equipo_id)), equipo_id === p.local_id, hoy.get(p.id)?.lados[l] ?? null)
    .map((x) => ({ ...x, partido_id: p.id, equipo_id, mercado: MERCADOS[x.mercado_id].nombre, tipo: 'fija' }))));
  return guardarLineas({ nombre: 'fut_recomendaciones', columnas: { ambito: 'text', orientacion: 'smallint', tipo: 'text' }, unica: 'partido_id, mercado_id, seleccion, COALESCE(equipo_id, 0)' }, ids, lineas);
}

export async function liquidarFutbol(partidoId) {
  const { rows: recs } = await q(`SELECT * FROM fut_recomendaciones WHERE partido_id = $1 AND estado = 'activa'`, [partidoId]);
  if (!recs.length) return 0;
  const { rows: [p] } = await q(
    `SELECT id, competicion_id, inicio, estado, estado_api, local_id, visitante_id, goles_local, goles_visitante, ht_local, ht_visitante, ft_local, ft_visitante, et_local, et_visitante, pen_local, pen_visitante, estadisticas_ok, eventos_ok, stats_intentos
     FROM fut_partidos WHERE id = $1`, [partidoId]);
  if (!p || p.estado !== 'final') return 0;
  const { rows: est } = await q('SELECT * FROM fut_estadisticas_equipo WHERE partido_id = $1', [partidoId]);
  const { rows: ev } = await q('SELECT partido_id, minuto, extra, equipo_id, tipo, detalle FROM fut_eventos WHERE partido_id = $1', [partidoId]);
  // Las estadísticas y eventos de un partido en juego son parciales: solo valen los guardados al terminar.
  const registro = crearRegistro(p, p.estadisticas_ok ? est : [], p.eventos_ok ? ev : null);
  let n = 0; const sinDatos = p.stats_intentos >= 4 || (p.estadisticas_ok && p.eventos_ok); // la fuente ya no dará más
  for (const r of recs) {
    const estado = resultadoFutbol(r, registro);
    if (!estado) {
      // Falta el dato (estadísticas o eventos): se espera; si la fuente ya no lo dará, la pick se anula.
      if (sinDatos) { await q(`UPDATE fut_recomendaciones SET estado='anulada', liquidada_en=now() WHERE id=$1 AND estado='activa'`, [r.id]); n++; }
      continue;
    }
    await q(`UPDATE fut_recomendaciones SET estado=$2, liquidada_en=now() WHERE id=$1 AND estado='activa'`, [r.id, estado]);
    n++;
  }
  return n;
}

export async function anularFutbol(partidoId) {
  await q(`UPDATE fut_recomendaciones SET estado='anulada', liquidada_en=now() WHERE partido_id=$1 AND estado='activa'`, [partidoId]);
}

// Liquidación anticipada en vivo: los contadores (córners, tarjetas, tiros, fueras de juego) solo suben, así que un "más de" que ya se alcanzó
// es acierto y un "menos de" que ya se superó es fallo, aunque el partido siga. El resto espera a las cifras finales.
export const MERCADOS_ANTICIPADOS = [45, 57, 58, 80, 82, 83, 87, 211, 164, 167, 168];
export async function liquidarEnVivoFutbol(partidoId) {
  const { rows: recs } = await q(`SELECT * FROM fut_recomendaciones WHERE partido_id = $1 AND estado = 'activa' AND mercado_id = ANY($2)`, [partidoId, MERCADOS_ANTICIPADOS]);
  if (!recs.length) return 0;
  const { rows: [p] } = await q(
    `SELECT id, competicion_id, inicio, estado, estado_api, local_id, visitante_id, goles_local, goles_visitante, ht_local, ht_visitante, ft_local, ft_visitante, pen_local, pen_visitante
     FROM fut_partidos WHERE id = $1`, [partidoId]);
  if (!p || p.estado !== 'en_juego') return 0;
  const { rows: est } = await q('SELECT * FROM fut_estadisticas_equipo WHERE partido_id = $1', [partidoId]);
  if (est.length < 2) return 0;
  const registro = crearRegistro(p, est, null);
  let n = 0;
  for (const r of recs) {
    const a = avanceFutbol(r, registro, '', '');
    if (!a || a.valor === null || a.objetivo === null) continue;
    const estado = a.modo === 'mas' && a.valor >= a.objetivo ? 'acierto' : a.modo === 'menos' && a.valor >= a.objetivo ? 'fallo' : null;
    if (!estado) continue;
    await q(`UPDATE fut_recomendaciones SET estado=$2, liquidada_en=now() WHERE id=$1 AND estado='activa'`, [r.id, estado]);
    n++;
  }
  return n;
}
