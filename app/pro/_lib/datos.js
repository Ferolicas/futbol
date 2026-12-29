// Datos de un día de un deporte: partidos, picks que se muestran, estadísticas y rendimiento.
import { avanceFutbol, barraFutbol, crearRegistro } from '../../../apps/pro-worker/src/futbol-motor.mjs';
import { MERCADOS_RETIRADOS, TIPOS_VIGENTES, avanceJugador } from '../../../apps/pro-worker/src/futbol-mercados.mjs';
import { DEPORTES_ESPN } from '../../../apps/pro-worker/src/espn-deportes.mjs';
import { ponerJugadores, ponerRapido } from '../../../apps/pro-worker/src/futbol-rapido-calculo.mjs';
import { COLUMNAS_CUARTOS, MERCADOS as MERCADOS_NBA, cuartosSQL } from '../../../apps/pro-worker/src/nba-calculo.mjs';
import { proPool } from './db.js';
import { porCambio } from './directo.js';
import { rapidosDe } from './rapido.js';

export const CUOTA_MINIMA_UI = 1.2;
const CUOTA_MINIMA_EQUIPO = 1.1; // picks de equipo del cálculo anterior, ya resueltos
// Jugadores de la NBA: cuota mínima propia y también los picks que todavía no tienen cuota o son de un mercado que la casa no da.
export const CUOTA_MINIMA_NBA_JUGADORES = 1.12;
// Las líneas fijas se ven siempre, paguen lo que paguen, y cuentan en el rendimiento como las demás.
export const CTE_NBA_JUGADORES = { minima: CUOTA_MINIMA_NBA_JUGADORES, sinCuota: true, siempre: 'r.fija' };
// NCAAB, igual; los picks de la regla anterior (sin probabilidad) siguen con su mínimo.
export const CTE_NCAAB_JUGADORES = { ...CTE_NBA_JUGADORES, tabla: 'ncaab_recomendaciones', donde: ` AND (r.fija OR r.probabilidad IS NOT NULL OR r.cuota >= ${CUOTA_MINIMA_UI})` };

// Líneas que se ven en la UI: entre las que cumplen todo (valor > 1 y cuota >= mínima),
// por jugador y mercado se muestra la de escalón más alto y, del resto, la de mayor valor.
// minima: cuota mínima ($1 si no se dice otra). siempre: condición de las que se ven aunque no lleguen a la mínima. sinCuota: también las que no tienen cuota. Con filtroPartidos, $2 = ids de partidos.
export const mostradasCTE = (filtroPartidos, { tabla = 'recomendaciones', orden = 'r.escalon DESC', donde = '', minima = '$1', sinCuota = false, siempre = null } = {}) => `
  elegibles AS (
    SELECT r.*, row_number() OVER (PARTITION BY r.partido_id, r.jugador_id, r.mercado ORDER BY ${orden}) AS rn
    FROM ${tabla} r
    WHERE ${sinCuota ? `(r.cuota >= ${minima} OR r.cuota IS NULL${siempre ? ` OR ${siempre}` : ''})` : `r.cuota >= ${minima}`} AND r.estado IN ('activa','acierto','fallo','anulada')${filtroPartidos ? ' AND r.partido_id = ANY($2)' : ''}${donde}
  ),
  mejor_resto AS (
    SELECT id FROM (
      SELECT id, row_number() OVER (PARTITION BY partido_id, jugador_id, mercado ORDER BY valor DESC, escalon DESC) AS rv
      FROM elegibles WHERE rn > 1
    ) t WHERE rv = 1
  ),
  mostradas AS (
    SELECT e.* FROM elegibles e WHERE e.rn = 1 OR e.id IN (SELECT id FROM mejor_resto)
  )`;

// Recomendaciones de equipo y partido. Las líneas fijas se ven siempre, paguen lo que paguen. Las del cálculo anterior (con probabilidad_base): desde 1,10 y también las que ninguna casa tiene, sin cuota.
// Las de antes de ese: $1 = cuota mínima y, por equipo, mercado y ámbito, la de mayor cuota y, del resto, la de mayor valor (máximo 2 líneas).
// Con filtroPartidos, $2 = ids de partidos.
export const mostradasEquipoCTE = (filtroPartidos, pre = '') => `
  eq_elegibles AS (
    SELECT r.*, row_number() OVER (PARTITION BY r.partido_id, COALESCE(r.equipo_id, 0), r.mercado, r.ambito ORDER BY r.cuota DESC) AS rn
    FROM ${pre}recomendaciones_equipo r
    WHERE (r.fija OR CASE WHEN r.probabilidad_base IS NULL THEN r.cuota >= $1 ELSE r.cuota IS NULL OR r.cuota >= ${CUOTA_MINIMA_EQUIPO} END) AND r.estado IN ('activa','acierto','fallo','anulada')${filtroPartidos ? ' AND r.partido_id = ANY($2)' : ''}
  ),
  eq_mejor_resto AS (
    SELECT id FROM (
      SELECT id, row_number() OVER (PARTITION BY partido_id, COALESCE(equipo_id, 0), mercado, ambito ORDER BY valor DESC, cuota DESC) AS rv
      FROM eq_elegibles WHERE rn > 1
    ) t WHERE rv = 1
  ),
  eq_mostradas AS (
    SELECT e.* FROM eq_elegibles e WHERE e.rn = 1 OR e.id IN (SELECT id FROM eq_mejor_resto)
  )`;

// Las de los deportes de ESPN: solo líneas fijas.
export const mostradasEquipoDepCTE = (deporte, filtroPartidos) => `eq_mostradas AS (SELECT r.* FROM dep_recomendaciones_equipo r WHERE r.deporte = '${deporte}' AND r.estado IN ('activa','acierto','fallo','anulada')${filtroPartidos ? ' AND r.partido_id = ANY($2)' : ''})`;

const fechaET = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

// Lo que solo se enseña no puede tumbar los picks: si el motor aún no ha creado su tabla o su columna (la web se recarga antes que él), sale vacío.
const sinTabla = (e) => { if (e.code === '42P01' || e.code === '42703') return { rows: [] }; throw e; };
// La posición y el fuerte de cada jugador de unos picks (roles.mjs), puestos en cada pick.
async function conRol(db, deporte, ...listas) {
  const ids = [...new Set(listas.flat().map((r) => r.jugador_id))]; if (!ids.length) return listas;
  const de = new Map((await db.query('SELECT jugador_id, posicion, rol, nivel, peso, minutos FROM jugador_rol WHERE deporte = $1 AND jugador_id = ANY($2)', [deporte, ids]).catch(sinTabla)).rows.map((r) => [r.jugador_id, r]));
  return listas.map((l) => l.map((r) => ({ ...r, posicion: de.get(r.jugador_id)?.posicion ?? null, rol: de.get(r.jugador_id)?.rol ?? null, nivel: de.get(r.jugador_id)?.nivel ?? null, peso: de.get(r.jugador_id)?.peso ?? null, minutos: de.get(r.jugador_id)?.minutos ?? null })));
}
// El hándicap de la casa (en fútbol no hay) y la posición y el balance de los equipos (casa.mjs), puestos en cada partido. En fútbol, si la competición no tiene clasificación (copas), la de su liga con su nombre.
async function conCasa(db, deporte, partidos) {
  if (!partidos.length) return partidos;
  const [h, t] = await Promise.all([
    deporte === 'futbol' ? { rows: [] } : db.query('SELECT partido_id, linea::float8 AS linea, casa FROM partido_handicap WHERE deporte = $1 AND partido_id = ANY($2)', [deporte, partidos.map((p) => p.id)]).catch(sinTabla),
    db.query(`SELECT t.equipo_id, t.competicion_id, t.puesto, t.grupo, t.balance, c.nombre AS liga FROM equipo_tabla t LEFT JOIN fut_competiciones c ON t.deporte = 'futbol' AND c.id = t.competicion_id AND c.grupo IN ('liga', 'femenino') WHERE t.deporte = $1 AND t.equipo_id = ANY($2)`, [deporte, partidos.flatMap((p) => [p.local_id, p.visitante_id])]).catch(sinTabla),
  ]);
  const casa = new Map(h.rows.map((r) => [Number(r.partido_id), r]));
  const tabla = (p, eq) => {
    const suyas = t.rows.filter((r) => r.equipo_id === eq); const aqui = suyas.find((r) => r.competicion_id === (deporte === 'futbol' ? p.competicion_id : 0)); const r = aqui ?? suyas.find((x) => x.liga);
    return r ? { puesto: r.puesto, grupo: aqui ? r.grupo : r.liga, balance: r.balance } : null;
  };
  return partidos.map((p) => ({ ...p, handicap: casa.get(p.id)?.linea ?? null, handicap_casa: casa.get(p.id)?.casa ?? null, local_tabla: tabla(p, p.local_id), visitante_tabla: tabla(p, p.visitante_id) }));
}

// Un resultado que se repite para todos: se calcula una vez y vale `ms`.
const guardados = new Map();
function cada(clave, ms, fn) {
  const g = guardados.get(clave); if (g && Date.now() - g.t < ms) return g.v;
  const v = fn(); guardados.set(clave, { t: Date.now(), v }); v.catch(() => guardados.delete(clave));
  for (const [k, x] of guardados) if (Date.now() - x.t > 600000) guardados.delete(k);
  return v;
}

// Rendimiento de las U por mercado y en total.
const resumenU = (tabla) => `SELECT mercado, COUNT(*) FILTER (WHERE estado = 'acierto')::int AS aciertos, COUNT(*) FILTER (WHERE estado = 'fallo')::int AS fallos,
  COUNT(*) FILTER (WHERE estado = 'anulada')::int AS anuladas, COUNT(*) FILTER (WHERE estado = 'activa')::int AS pendientes FROM ${tabla} GROUP BY ROLLUP (mercado)`;
const conU = (filas) => filas.filter((f) => f.aciertos + f.fallos + f.anuladas + f.pendientes);

// Picks de NCAAB que se ven. $1 = cuota mínima (CUOTA_MINIMA_UI en equipos, CUOTA_MINIMA_NBA_JUGADORES en jugadores) y $2 = ids de partidos.
const ENCUENTRO_NCAAB = (donde = '') => `WITH ${mostradasEquipoCTE(true, 'ncaab_')}
  SELECT r.id, r.partido_id, r.equipo_id, e.abreviatura AS equipo_abr, e.logo AS equipo_logo, r.mercado, r.ambito, r.lado, r.linea,
         r.partidos_previos, r.cumplidos, r.frecuencia, r.probabilidad, r.fija, r.racha_max, r.racha_fallo, r.racha, r.promedio, r.ahora, r.ou, r.ou_linea, r.esperado, r.jugaron_ayer, r.cuota, c.fuente AS casa, r.valor, r.estado, r.valor_real
  FROM eq_mostradas r LEFT JOIN ncaab_equipos e ON e.id = r.equipo_id LEFT JOIN ncaab_cuotas c ON c.id = r.cuota_id ${donde}
  ORDER BY r.mercado, r.ambito, r.linea`;
const JUGADORES_NCAAB = (donde = '') => `WITH ${mostradasCTE(true, { ...CTE_NCAAB_JUGADORES, minima: '$1' })}
  SELECT r.id, r.partido_id, r.jugador_id, j.nombre AS jugador, r.mercado, r.escalon, r.partidos_previos, r.cumplidos, r.frecuencia, r.probabilidad, r.fija, r.racha_max, r.racha_fallo, r.racha, r.promedio, r.ahora, r.ou, r.ou_linea, r.esperado, r.cuota, r.valor, r.estado, r.valor_real, r.motivo,
         jp.minutos, jp.pts, jp.reb, jp.ast, jp.stl, jp.blk, jp.tpm, ${COLUMNAS_CUARTOS.map((c) => `q.${c}`).join(', ')}
  FROM mostradas r JOIN ncaab_jugadores j ON j.id = r.jugador_id
  LEFT JOIN ncaab_jugador_partido jp ON jp.partido_id = r.partido_id AND jp.jugador_id = r.jugador_id
  ${cuartosSQL('r', 'ncaab_')} ${donde}
  ORDER BY j.nombre, r.mercado, r.escalon`;
// Todos los picks de un partido de NCAAB, con sus U: se piden al abrirlo. null si no existe.
export async function detalleNcaab(partidoId) {
  const db = proPool(); const { rows: [partido] } = await db.query('SELECT id, estado FROM ncaab_partidos WHERE id = $1', [partidoId]); if (!partido) return null;
  const [recs, encuentro, { menos }] = await Promise.all([db.query(JUGADORES_NCAAB(), [CUOTA_MINIMA_NBA_JUGADORES, [partidoId]]), db.query(ENCUENTRO_NCAAB(), [CUOTA_MINIMA_UI, [partidoId]]), menosBaloncesto(partidoId, 'ncaab')]);
  const [recomendaciones] = await conRol(db, 'ncaab', recs.rows);
  return { deporte: 'ncaab', partidos: [partido], recomendaciones, encuentro: encuentro.rows, menos };
}

// Un solo partido (`solo`) en vez del día: lo que ha cambiado en directo. El rendimiento y los fallos son del deporte entero y no se piden.
const NADA = { rows: [] }; const DEL_DIA = (solo, zona) => (solo ? 'p.id = $1' : `(p.inicio AT TIME ZONE '${zona}')::date = $1::date`);

// NCAAB: tablas con prefijo ncaab_, periodos = mitades y prórrogas. Un día trae miles de picks: aquí van los que tienen cuota y cuántos hay en cada partido (conteo); los demás, al abrir el partido (detalleNcaab).
async function datosNcaab(db, fecha, solo = null) {
  const { rows: partidos } = await db.query(
    `SELECT p.id, p.inicio, p.estado, p.periodo, p.reloj, p.puntos_local, p.puntos_visitante,
            p.local_id, p.visitante_id, el.nombre AS local, el.abreviatura AS local_abr, el.logo AS local_logo,
            el.color AS local_color, el.color_alt AS local_color_alt,
            ev.nombre AS visitante, ev.abreviatura AS visitante_abr, ev.logo AS visitante_logo,
            ev.color AS visitante_color, ev.color_alt AS visitante_color_alt
     FROM ncaab_partidos p JOIN ncaab_equipos el ON el.id = p.local_id JOIN ncaab_equipos ev ON ev.id = p.visitante_id
     WHERE ${DEL_DIA(solo, 'America/New_York')} ORDER BY p.inicio, p.id`, [solo ?? fecha]);
  const ids = partidos.map((p) => p.id);
  const [cuartos, jugadores, resumen, fallos, encuentro, recs, fallosJug, resumenMenos, conteo] = await Promise.all([
    db.query('SELECT partido_id, equipo_id, periodo, puntos FROM ncaab_partido_cuartos WHERE partido_id = ANY($1) ORDER BY periodo', [ids]),
    db.query(
      `SELECT jp.partido_id, jp.equipo_id, jp.jugador_id, j.nombre AS jugador, jp.titular, jp.jugo, jp.minutos,
              jp.pts, jp.reb, jp.ast, jp.stl, jp.blk, jp.tpm, jp.motivo_no_juega
       FROM ncaab_jugador_partido jp JOIN ncaab_jugadores j ON j.id = jp.jugador_id
       JOIN ncaab_partidos p ON p.id = jp.partido_id AND p.estado IN ('en_juego','final')
       WHERE jp.partido_id = ANY($1) ORDER BY jp.jugo DESC, jp.minutos DESC, jp.pts DESC`, [ids]),
    solo ? NADA : cada('ncaab-resumen', 300000, () => db.query(
      `WITH ${mostradasCTE(false, CTE_NCAAB_JUGADORES)}, ${mostradasEquipoCTE(false, 'ncaab_')}
       SELECT mercado,
              COUNT(*) FILTER (WHERE estado = 'acierto')::int AS aciertos,
              COUNT(*) FILTER (WHERE estado = 'fallo')::int AS fallos,
              COUNT(*) FILTER (WHERE estado = 'anulada')::int AS anuladas,
              COUNT(*) FILTER (WHERE estado = 'activa')::int AS pendientes
       FROM (SELECT mercado, estado FROM mostradas UNION ALL SELECT mercado || '_' || ambito AS mercado, estado FROM eq_mostradas) t GROUP BY ROLLUP (mercado)`, [CUOTA_MINIMA_UI])),
    solo ? NADA : cada('ncaab-fallos-equipo', 300000, () => db.query(
      `WITH ${mostradasEquipoCTE(false, 'ncaab_')}
       SELECT r.id, r.partido_id, r.equipo_id, e.abreviatura AS equipo_abr, r.mercado, r.ambito, r.lado, r.linea, r.fija, r.valor_real, r.cuota,
              p.inicio, el.abreviatura AS local_abr, ev.abreviatura AS visitante_abr
       FROM eq_mostradas r JOIN ncaab_partidos p ON p.id = r.partido_id
       JOIN ncaab_equipos el ON el.id = p.local_id JOIN ncaab_equipos ev ON ev.id = p.visitante_id
       LEFT JOIN ncaab_equipos e ON e.id = r.equipo_id
       WHERE r.estado = 'fallo' ORDER BY r.liquidada_en DESC LIMIT 200`, [CUOTA_MINIMA_UI])),
    db.query(ENCUENTRO_NCAAB('WHERE r.cuota IS NOT NULL'), [CUOTA_MINIMA_UI, ids]),
    db.query(JUGADORES_NCAAB('WHERE r.cuota IS NOT NULL'), [CUOTA_MINIMA_NBA_JUGADORES, ids]),
    solo ? NADA : cada('ncaab-fallos-jugador', 300000, () => db.query(
      `WITH ${mostradasCTE(false, CTE_NCAAB_JUGADORES)}
       SELECT r.id, r.partido_id, r.jugador_id, j.nombre AS jugador, r.mercado, r.escalon, r.fija, r.promedio, r.ahora, r.valor_real, r.cuota, p.inicio, el.abreviatura AS local_abr, ev.abreviatura AS visitante_abr
       FROM mostradas r JOIN ncaab_jugadores j ON j.id = r.jugador_id JOIN ncaab_partidos p ON p.id = r.partido_id
       JOIN ncaab_equipos el ON el.id = p.local_id JOIN ncaab_equipos ev ON ev.id = p.visitante_id
       WHERE r.estado = 'fallo' ORDER BY r.liquidada_en DESC LIMIT 200`)),
    solo ? NADA : cada('ncaab-menos', 300000, () => db.query(resumenU('ncaab_menos'))),
    cada(`ncaab-conteo-${solo ?? fecha}`, solo ? 0 : 10000, () => db.query(
      `WITH ${mostradasCTE(true, CTE_NCAAB_JUGADORES)}, ${mostradasEquipoCTE(true, 'ncaab_')}
       SELECT partido_id, count(*)::int AS picks, (count(*) FILTER (WHERE estado = 'acierto'))::int AS aciertos, (count(*) FILTER (WHERE estado = 'fallo'))::int AS fallos
       FROM (SELECT partido_id, estado FROM mostradas UNION ALL SELECT partido_id, estado FROM eq_mostradas) t GROUP BY partido_id`, [CUOTA_MINIMA_UI, ids])),
  ]);
  const [[recomendaciones], conTabla] = await Promise.all([conRol(db, 'ncaab', recs.rows), conCasa(db, 'ncaab', partidos)]);
  return {
    deporte: 'ncaab', fecha, partidos: conTabla, cuartos: cuartos.rows, recomendaciones, encuentro: encuentro.rows, jugadores: jugadores.rows,
    conteo: conteo.rows, resumen: resumen.rows, resumenMenos: conU(resumenMenos.rows), noCumplieron: fallos.rows, noCumplieronJugadores: fallosJug.rows, generado: new Date().toISOString(),
  };
}

// Deportes de ESPN: tablas dep_*. Las líneas fijas se ven siempre.
export const cteDep = (deporte) => ({ tabla: 'dep_recomendaciones', orden: 'r.cuota DESC', donde: ` AND r.deporte = '${deporte}'`, sinCuota: true, siempre: 'r.fija' });
async function datosEspn(db, deporte, fecha, solo = null) {
  const c = DEPORTES_ESPN[deporte]; const cte = (filtro) => `${mostradasCTE(filtro, cteDep(deporte))}, ${mostradasEquipoDepCTE(deporte, filtro)}`;
  const { rows: partidos } = await db.query(
    `SELECT p.id, p.inicio, p.estado, p.periodo, p.reloj, p.puntos_local, p.puntos_visitante, p.local_id, p.visitante_id,
            el.nombre AS local, el.abreviatura AS local_abr, el.logo AS local_logo, el.color AS local_color, el.color_alt AS local_color_alt,
            ev.nombre AS visitante, ev.abreviatura AS visitante_abr, ev.logo AS visitante_logo, ev.color AS visitante_color, ev.color_alt AS visitante_color_alt
     FROM dep_partidos p JOIN dep_equipos el ON el.deporte = p.deporte AND el.id = p.local_id JOIN dep_equipos ev ON ev.deporte = p.deporte AND ev.id = p.visitante_id
     WHERE p.deporte = $2 AND NOT p.aparte AND ${DEL_DIA(solo, 'America/New_York')} ORDER BY p.inicio, p.id`, [solo ?? fecha, deporte]);
  const ids = partidos.map((p) => p.id);
  const [cuartos, recs, jugadores, resumen, fallos, encuentro] = await Promise.all([
    db.query('SELECT partido_id, equipo_id, periodo, puntos FROM dep_partido_periodos WHERE deporte = $2 AND partido_id = ANY($1) ORDER BY periodo', [ids, deporte]),
    db.query(
      `WITH ${cte(true)}
       SELECT r.id, r.partido_id, r.jugador_id, j.nombre AS jugador, r.mercado, r.escalon, r.partidos_previos, r.cumplidos, r.frecuencia, r.fija, r.racha_max, r.racha_fallo, r.racha, r.promedio, r.ahora, r.ou, r.ou_linea, r.cuota, r.valor, r.esperado::float8 AS esperado, r.estado, r.valor_real, jp.stats
       FROM mostradas r JOIN dep_jugadores j ON j.deporte = r.deporte AND j.id = r.jugador_id
       LEFT JOIN dep_jugador_partido jp ON jp.deporte = r.deporte AND jp.partido_id = r.partido_id AND jp.jugador_id = r.jugador_id
       ORDER BY j.nombre, r.mercado, r.cuota`, [CUOTA_MINIMA_UI, ids]),
    db.query(
      `SELECT jp.partido_id, jp.equipo_id, jp.jugador_id, j.nombre AS jugador, jp.titular, jp.stats
       FROM dep_jugador_partido jp JOIN dep_jugadores j ON j.deporte = jp.deporte AND j.id = jp.jugador_id WHERE jp.deporte = $2 AND jp.partido_id = ANY($1)`, [ids, deporte]),
    solo ? NADA : db.query(
      `WITH ${cte(false)}
       SELECT mercado, COUNT(*) FILTER (WHERE estado = 'acierto')::int AS aciertos, COUNT(*) FILTER (WHERE estado = 'fallo')::int AS fallos,
              COUNT(*) FILTER (WHERE estado = 'anulada')::int AS anuladas, COUNT(*) FILTER (WHERE estado = 'activa')::int AS pendientes
       FROM (SELECT mercado, estado FROM mostradas UNION ALL SELECT mercado || '_' || ambito, estado FROM eq_mostradas) t GROUP BY ROLLUP (mercado)`, [CUOTA_MINIMA_UI]),
    solo ? NADA : db.query(
      `WITH ${cte(false)}
       SELECT r.id, r.partido_id, r.jugador_id, j.nombre AS jugador, r.mercado, r.escalon, r.fija, r.promedio, r.ahora, r.valor_real, r.cuota, p.inicio, el.abreviatura AS local_abr, ev.abreviatura AS visitante_abr
       FROM mostradas r JOIN dep_jugadores j ON j.deporte = r.deporte AND j.id = r.jugador_id JOIN dep_partidos p ON p.deporte = r.deporte AND p.id = r.partido_id
       JOIN dep_equipos el ON el.deporte = p.deporte AND el.id = p.local_id JOIN dep_equipos ev ON ev.deporte = p.deporte AND ev.id = p.visitante_id
       WHERE r.estado = 'fallo' ORDER BY r.liquidada_en DESC LIMIT 200`, [CUOTA_MINIMA_UI]),
    db.query(
      `WITH ${mostradasEquipoDepCTE(deporte, true)}
       SELECT r.id, r.partido_id, r.equipo_id, e.abreviatura AS equipo_abr, e.logo AS equipo_logo, r.mercado, r.ambito, r.lado, r.linea, r.partidos_previos, r.cumplidos,
              r.fija, r.racha_max, r.racha_fallo, r.racha, r.promedio, r.ahora, r.ou, r.ou_linea, r.cuota, c.casa, r.estado, r.valor_real
       FROM eq_mostradas r JOIN dep_equipos e ON e.deporte = r.deporte AND e.id = r.equipo_id LEFT JOIN dep_cuotas_equipo c ON c.id = r.cuota_id WHERE $1::numeric IS NOT NULL
       ORDER BY r.mercado, r.ambito, r.linea`, [CUOTA_MINIMA_UI, ids]),
  ]);
  const [[picks], conTabla] = await Promise.all([conRol(db, deporte, recs.rows), conCasa(db, deporte, partidos)]);
  return {
    deporte, fecha, partidos: conTabla, cuartos: cuartos.rows, encuentro: encuentro.rows,
    // real: lo que lleva el jugador; en fútbol americano el pase más largo solo se sabe al terminar.
    recomendaciones: picks.map(({ stats, ...r }) => { const m = c.mercados[r.mercado]; return { ...r, sin_dato: r.valor_real === null && stats?.[m.uso] !== undefined && m.valor(stats) == null, real: r.valor_real ?? (stats && stats[m.uso] !== undefined ? m.valor(stats) ?? null : null) }; }),
    // Se ven los jugadores que salen en la caja: en la NFL también se guarda a quien jugó sin aparecer en ella.
    jugadores: jugadores.rows.map(({ stats, ...j }) => ({ ...j, columnas: c.columnas.map(([, f]) => f(stats) ?? null), orden: c.columnas.reduce((a, [, f]) => a + (parseFloat(f(stats)) || 0), 0) })).filter((j) => j.orden > 0).sort((a, b) => b.orden - a.orden),
    resumen: resumen.rows, noCumplieron: fallos.rows, generado: new Date().toISOString(),
  };
}

// Fútbol: tablas fut_*. La fecha es la de España. Un día trae miles de picks: aquí va cuántos hay en cada partido (conteo) y los picks, al abrirlo (detalleFutbol). Sin cuotas.
const fechaMadrid = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const PARTIDOS_FUTBOL = `SELECT p.id, p.inicio, p.estado, p.estado_api, p.minuto, p.reloj_cero, p.ronda, p.local_id, p.visitante_id,
            p.goles_local, p.goles_visitante, p.ht_local, p.ht_visitante, p.et_local, p.pen_local, p.pen_visitante,
            el.nombre AS local, el.logo AS local_logo, ev.nombre AS visitante, ev.logo AS visitante_logo,
            c.id AS competicion_id, c.nombre AS competicion, c.pais, c.bandera, c.logo AS competicion_logo, c.grupo
     FROM fut_partidos p JOIN fut_equipos el ON el.id = p.local_id JOIN fut_equipos ev ON ev.id = p.visitante_id
     JOIN fut_competiciones c ON c.id = p.competicion_id`;
// Picks de fútbol que se ven: los de equipo de los tipos y mercados vigentes y los de jugador, menos las líneas que dejaron de serlo.
const EQUIPO_FUTBOL = `r.estado <> 'sin_valor' AND r.tipo IN (${TIPOS_VIGENTES.map((t) => `'${t}'`).join(',')}) AND r.mercado_id NOT IN (${MERCADOS_RETIRADOS.join(',')})`; const JUGADOR_FUTBOL = `r.estado <> 'sin_valor'`;
const FIJA_FUTBOL = 'r.fija, r.racha_max, r.racha_fallo, r.racha, r.promedio, r.ahora';
// Los picks de unos partidos, con lo que lleva cada uno (avance) en los que están en juego o terminados.
async function picksFutbol(db, partidos, estadisticas, jugadores) {
  const ids = partidos.map((p) => p.id);
  const [recs, recsJug] = await Promise.all([
    db.query(
      `SELECT r.id, r.partido_id, r.equipo_id, r.mercado_id, r.mercado, r.ambito, r.seleccion, r.orientacion, r.linea::float8 AS linea, r.tipo, r.partidos_previos, r.cumplidos, r.cumplidos_de, ${FIJA_FUTBOL},
              r.frecuencia::float8 AS frecuencia, r.probabilidad::float8 AS probabilidad, r.esperado::float8 AS esperado, r.estado
       FROM fut_recomendaciones r WHERE r.partido_id = ANY($1) AND ${EQUIPO_FUTBOL} ORDER BY r.id`, [ids]),
    db.query(
      `SELECT r.id, r.partido_id, r.jugador_id, j.nombre AS jugador, r.equipo_id, r.mercado_id, r.linea, r.partidos_previos, r.cumplidos, ${FIJA_FUTBOL},
              r.frecuencia::float8 AS frecuencia, r.probabilidad::float8 AS probabilidad, r.esperado::float8 AS esperado, r.estado, r.valor_real
       FROM fut_recomendaciones_jugador r JOIN fut_jugadores j ON j.id = r.jugador_id WHERE r.partido_id = ANY($1) AND ${JUGADOR_FUTBOL} ORDER BY r.id`, [ids]),
  ]);
  const conPicks = new Set([...recs.rows, ...recsJug.rows].map((r) => r.partido_id));
  const jugados = partidos.filter((p) => conPicks.has(p.id) && (p.estado === 'en_juego' || p.estado === 'final')); const idsAvance = new Set(jugados.map((p) => p.id));
  const eventos = jugados.length
    ? Map.groupBy((await db.query('SELECT partido_id, minuto, extra, equipo_id, tipo, detalle FROM fut_eventos WHERE partido_id = ANY($1)', [[...idsAvance]])).rows, (e) => e.partido_id) : new Map();
  const registros = new Map(jugados.map((p) => [p.id, crearRegistro(p, estadisticas.filter((e) => e.partido_id === p.id), eventos.get(p.id) ?? null)]));
  const porId = new Map(partidos.map((p) => [p.id, p]));
  const recomendaciones = recs.rows.map((r) => {
    const reg = registros.get(r.partido_id); const p = porId.get(r.partido_id);
    let avance = null;
    try { avance = reg ? avanceFutbol({ ...r, orientacion: r.orientacion }, reg, p.local, p.visitante) : null; } catch { avance = null; }
    return { ...r, avance, barra: reg ? barraFutbol(r, reg) : null };
  });
  const [picksJug] = await conRol(db, 'futbol', recsJug.rows); const filas = new Map(jugadores.map((j) => [`${j.partido_id}|${j.jugador_id}`, j]));
  return { recomendaciones, recomendacionesJugador: picksJug.map((r) => ({ ...r, avance: idsAvance.has(r.partido_id) ? avanceJugador(r, filas.get(`${r.partido_id}|${r.jugador_id}`)) : null })) };
}
const ESTADISTICAS_FUTBOL = 'SELECT * FROM fut_estadisticas_equipo WHERE partido_id = ANY($1)';
const JUGADORES_FUTBOL = `SELECT jp.partido_id, jp.equipo_id, jp.jugador_id, j.nombre AS jugador, jp.minutos, jp.titular, jp.posicion, jp.goles, jp.asistencias,
              jp.tiros, jp.tiros_puerta, jp.amarillas, jp.rojas, jp.faltas_cometidas, jp.entradas, jp.paradas
       FROM fut_jugador_partido jp JOIN fut_jugadores j ON j.id = jp.jugador_id
       WHERE jp.partido_id = ANY($1) AND COALESCE(jp.minutos, 0) > 0
       ORDER BY jp.titular DESC, COALESCE(jp.goles, 0) DESC, COALESCE(jp.minutos, 0) DESC`;
// Todos los picks de un partido de fútbol: se piden al abrirlo. null si no existe.
export async function detalleFutbol(partidoId) {
  const db = proPool(); const { rows: partidos } = await db.query(`${PARTIDOS_FUTBOL} WHERE p.id = $1`, [partidoId]); if (!partidos.length) return null;
  const [estadisticas, jugadores, rapidos] = await Promise.all([db.query(ESTADISTICAS_FUTBOL, [[partidoId]]), db.query(JUGADORES_FUTBOL, [[partidoId]]), rapidosDe(db, partidos)]);
  const r = ponerRapido(partidos, estadisticas.rows, rapidos); return { deporte: 'futbol', partidos: r.partidos, ...await picksFutbol(db, r.partidos, r.estadisticas, ponerJugadores(partidos, jugadores.rows, rapidos)) };
}
async function datosFutbol(db, fechaPedida, solo = null) {
  const fecha = fechaPedida || fechaMadrid(new Date());
  const { rows: partidos } = await db.query(
    `${PARTIDOS_FUTBOL}
     WHERE ${DEL_DIA(solo, 'Europe/Madrid')}
     ORDER BY array_position(ARRAY['liga','copa','club_int','seleccion','femenino','seleccion_f'], c.grupo), c.pais NULLS LAST, c.id, p.inicio, p.id`, [solo ?? fecha]);
  const ids = partidos.map((p) => p.id);
  const [rapidos, estadisticas, jugadores, resumen, conteo, conTabla] = await Promise.all([
    rapidosDe(db, partidos), db.query(ESTADISTICAS_FUTBOL, [ids]), db.query(JUGADORES_FUTBOL, [ids]),
    solo ? NADA : cada('futbol-resumen', 60000, () => db.query(
      `SELECT mercado_id AS mercado, count(*) FILTER (WHERE estado = 'acierto')::int AS aciertos, count(*) FILTER (WHERE estado = 'fallo')::int AS fallos,
              count(*) FILTER (WHERE estado = 'anulada')::int AS anuladas, count(*) FILTER (WHERE estado = 'activa')::int AS pendientes
       FROM (SELECT r.mercado_id, r.estado FROM fut_recomendaciones r WHERE ${EQUIPO_FUTBOL} UNION ALL SELECT r.mercado_id, r.estado FROM fut_recomendaciones_jugador r WHERE ${JUGADOR_FUTBOL}) t GROUP BY ROLLUP (mercado_id)`)),
    db.query(
      `SELECT partido_id, count(*)::int AS picks, (count(*) FILTER (WHERE estado = 'acierto'))::int AS aciertos, (count(*) FILTER (WHERE estado = 'fallo'))::int AS fallos FROM (SELECT r.partido_id, r.estado FROM fut_recomendaciones r WHERE r.partido_id = ANY($1) AND ${EQUIPO_FUTBOL} UNION ALL SELECT r.partido_id, r.estado FROM fut_recomendaciones_jugador r WHERE r.partido_id = ANY($1) AND ${JUGADOR_FUTBOL}) t GROUP BY partido_id`, [ids]),
    conCasa(db, 'futbol', partidos),
  ]);
  return {
    deporte: 'futbol', fecha, ...ponerRapido(conTabla, estadisticas.rows, rapidos), jugadores: ponerJugadores(partidos, jugadores.rows, rapidos),
    recomendaciones: [], recomendacionesJugador: [], conteo: conteo.rows, encuentro: [], cuartos: [], resumen: resumen.rows, noCumplieron: [], generado: new Date().toISOString(),
  };
}

async function datosNba(db, fecha, solo = null) {
  const { rows: partidos } = await db.query(
    `SELECT p.id, p.inicio, p.estado, p.periodo, p.reloj, p.puntos_local, p.puntos_visitante,
            p.local_id, p.visitante_id, el.nombre AS local, el.abreviatura AS local_abr, el.logo AS local_logo,
            el.color AS local_color, el.color_alt AS local_color_alt,
            ev.nombre AS visitante, ev.abreviatura AS visitante_abr, ev.logo AS visitante_logo,
            ev.color AS visitante_color, ev.color_alt AS visitante_color_alt
     FROM partidos p JOIN equipos el ON el.id = p.local_id JOIN equipos ev ON ev.id = p.visitante_id
     WHERE ${DEL_DIA(solo, 'America/New_York')} ORDER BY p.inicio, p.id`, [solo ?? fecha]);
  const ids = partidos.map((p) => p.id);

  const [cuartos, recs, jugadores, resumen, fallos, encuentro, resumenMenos] = await Promise.all([
    db.query('SELECT partido_id, equipo_id, periodo, puntos FROM partido_cuartos WHERE partido_id = ANY($1) ORDER BY periodo', [ids]),
    db.query(
      `WITH ${mostradasCTE(true, { ...CTE_NBA_JUGADORES, minima: '$1' })}
       SELECT r.id, r.partido_id, r.jugador_id, j.nombre AS jugador, r.mercado, r.escalon, r.partidos_previos,
              r.cumplidos, r.frecuencia, r.probabilidad, r.fija, r.racha_max, r.racha_fallo, r.racha, r.promedio, r.ahora, r.ou, r.ou_linea, r.esperado, r.cuota, r.valor, r.estado, r.valor_real, r.motivo,
              jp.minutos, jp.pts, jp.reb, jp.ast, jp.stl, jp.blk, jp.tpm, ${COLUMNAS_CUARTOS.map((c) => `q.${c}`).join(', ')}
       FROM mostradas r JOIN jugadores j ON j.id = r.jugador_id
       LEFT JOIN jugador_partido jp ON jp.partido_id = r.partido_id AND jp.jugador_id = r.jugador_id
       ${cuartosSQL('r')}
       ORDER BY j.nombre, r.mercado, r.escalon`, [CUOTA_MINIMA_NBA_JUGADORES, ids]),
    db.query(
      `SELECT jp.partido_id, jp.equipo_id, jp.jugador_id, j.nombre AS jugador, jp.titular, jp.jugo, jp.minutos,
              jp.pts, jp.reb, jp.ast, jp.stl, jp.blk, jp.tpm, jp.motivo_no_juega
       FROM jugador_partido jp JOIN jugadores j ON j.id = jp.jugador_id
       JOIN partidos p ON p.id = jp.partido_id AND p.estado IN ('en_juego','final')
       WHERE jp.partido_id = ANY($1) ORDER BY jp.jugo DESC, jp.minutos DESC, jp.pts DESC`, [ids]),
    solo ? NADA : db.query(
      `WITH ${mostradasCTE(false, CTE_NBA_JUGADORES)}, ${mostradasEquipoCTE(false)}
       SELECT mercado,
              COUNT(*) FILTER (WHERE estado = 'acierto')::int AS aciertos,
              COUNT(*) FILTER (WHERE estado = 'fallo')::int AS fallos,
              COUNT(*) FILTER (WHERE estado = 'anulada')::int AS anuladas,
              COUNT(*) FILTER (WHERE estado = 'activa')::int AS pendientes
       FROM (
         SELECT mercado, estado FROM mostradas
         UNION ALL
         SELECT mercado || '_' || ambito AS mercado, estado FROM eq_mostradas
       ) t GROUP BY ROLLUP (mercado)`, [CUOTA_MINIMA_UI]),
    solo ? NADA : db.query(
      `WITH ${mostradasCTE(false, { ...CTE_NBA_JUGADORES, minima: '$1' })}
       SELECT r.id, r.partido_id, j.nombre AS jugador, r.mercado, r.escalon, r.fija, r.promedio, r.ahora, r.valor_real, r.cuota, r.frecuencia,
              r.jugador_id, p.inicio, el.abreviatura AS local_abr, ev.abreviatura AS visitante_abr,
              el.logo AS local_logo, ev.logo AS visitante_logo
       FROM mostradas r JOIN jugadores j ON j.id = r.jugador_id JOIN partidos p ON p.id = r.partido_id
       JOIN equipos el ON el.id = p.local_id JOIN equipos ev ON ev.id = p.visitante_id
       WHERE r.estado = 'fallo' ORDER BY r.liquidada_en DESC LIMIT 200`, [CUOTA_MINIMA_NBA_JUGADORES]),
    db.query(
      `WITH ${mostradasEquipoCTE(true)}
       SELECT r.id, r.partido_id, r.equipo_id, e.abreviatura AS equipo_abr, e.logo AS equipo_logo, r.mercado, r.ambito, r.lado, r.linea,
              r.partidos_previos, r.cumplidos, r.frecuencia, r.probabilidad, r.fija, r.racha_max, r.racha_fallo, r.racha, r.promedio, r.ahora, r.ou, r.ou_linea, r.esperado, r.jugaron_ayer, r.cuota, c.fuente AS casa, r.valor, r.estado, r.valor_real
       FROM eq_mostradas r LEFT JOIN equipos e ON e.id = r.equipo_id LEFT JOIN cuotas c ON c.id = r.cuota_id
       ORDER BY r.mercado, r.ambito, r.linea`, [CUOTA_MINIMA_UI, ids]),
    solo ? NADA : db.query(resumenU('nba_menos')),
  ]);

  const [[recomendaciones], conTabla] = await Promise.all([conRol(db, 'nba', recs.rows), conCasa(db, 'nba', partidos)]);
  return {
    deporte: 'nba', fecha, partidos: conTabla, cuartos: cuartos.rows, recomendaciones, encuentro: encuentro.rows, jugadores: jugadores.rows,
    resumen: resumen.rows, resumenMenos: conU(resumenMenos.rows), noCumplieron: fallos.rows, generado: new Date().toISOString(),
  };
}

// Las U de un partido de la NBA o de NCAAB, con lo que lleva o hizo cada jugador (null si no ha empezado o no ha jugado). null si el partido no existe.
export async function menosBaloncesto(partidoId, deporte = 'nba') {
  const pre = deporte === 'ncaab' ? 'ncaab_' : ''; const db = proPool(); const { rows: [partido] } = await db.query(`SELECT estado FROM ${pre}partidos WHERE id = $1`, [partidoId]); if (!partido) return null;
  const { rows } = await db.query(
    `SELECT r.jugador_id, j.nombre AS jugador, r.mercado, r.linea, r.probabilidad, r.esperado, r.cumplidos, r.partidos_previos, r.motivo, r.estado, r.valor_real, jp.jugo,
            jp.pts, jp.reb, jp.ast, jp.stl, jp.blk, jp.tpm, ${COLUMNAS_CUARTOS.map((c) => `q.${c}`).join(', ')}
     FROM ${deporte}_menos r JOIN ${pre}jugadores j ON j.id = r.jugador_id LEFT JOIN ${pre}jugador_partido jp ON jp.partido_id = r.partido_id AND jp.jugador_id = r.jugador_id
     ${cuartosSQL('r', pre)}
     WHERE r.partido_id = $1 ORDER BY j.nombre, r.mercado, r.linea`, [partidoId]);
  const [conSuRol] = await conRol(db, deporte, rows);
  return { estado: partido.estado, menos: conSuRol.map((r) => ({ jugador_id: r.jugador_id, jugador: r.jugador, posicion: r.posicion, rol: r.rol, nivel: r.nivel, peso: r.peso, minutos: r.minutos, esperado: r.esperado, cumplidos: r.cumplidos, partidos_previos: r.partidos_previos, mercado: r.mercado, linea: r.linea, probabilidad: r.probabilidad, motivo: r.motivo, estado: r.estado, real: r.valor_real ?? (r.jugo ? MERCADOS_NBA[r.mercado].valor(r) : null) })) };
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
export async function datosPro(deporte, pedida) {
  const db = proPool(); const fecha = FECHA.test(pedida ?? '') ? pedida : null;
  return datosDe(db, deporte, fecha);
}
// Unos partidos en directo, puestos al día. Cada uno se calcula una vez por cambio, lo miren los que lo miren.
export async function datosPartidos(deporte, ids) {
  const db = proPool(); const cual = deporte ?? 'nba'; const cada1 = (await Promise.all(ids.map((id) => porCambio(cual, id, 'dia', 5000, () => datosDe(db, deporte, null, id))))).filter((x) => x.partidos.length); if (!cada1.length) return null;
  return Object.fromEntries(Object.keys(cada1[0]).map((k) => [k, k === 'generado' ? cada1.map((x) => x.generado).sort().at(-1) : Array.isArray(cada1[0][k]) ? cada1.flatMap((x) => x[k]) : cada1[0][k]]));
}
function datosDe(db, deporte, fecha, solo = null) {
  if (deporte === 'futbol') return datosFutbol(db, fecha, solo);
  if (deporte === 'ncaab') return datosNcaab(db, fecha ?? fechaET(new Date()), solo);
  if (Object.hasOwn(DEPORTES_ESPN, deporte ?? '')) return datosEspn(db, deporte, fecha ?? fechaET(new Date()), solo);
  return datosNba(db, fecha ?? fechaET(new Date()), solo);
}
