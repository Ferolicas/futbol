import { q, pool } from './db.mjs';
import { getJson } from './http.mjs';
import { ESPN_WEB } from './config.mjs';
import { liquidarEquipo, anularEquipo } from './equipos.mjs';
import { generarEquipos, plantelNba } from './equipos-picks.mjs';
import { COLUMNAS_CUARTOS, MERCADOS, cuartosSQL, lineasDe, trozosDe } from './nba-calculo.mjs';
import { JUGADORES, temporadaJugadores } from './nba-datos.mjs';
import { buscarJugador } from './espn-deportes.mjs';
import { conOU, guardarLineasCasa, lineasBet365, lineasCasa, lineasDK } from './ou.mjs';
import { handicapBaloncesto } from './casa.mjs';
import {
  descargarDraftKings, filasDraftKings, guardarCuotas, guardarHistoricoLineas, buscarPartidoApiSports, descargarCasas, mercadosConCuota,
} from './odds.mjs';

const CON_DK = Object.entries(MERCADOS).filter(([, m]) => m.dk);
const DK_A_CLAVE = Object.fromEntries(CON_DK.map(([k, m]) => [m.dk, k]));

// Lesionados de ESPN: fuera (no juegan; también los que están en la lista de lesionados o sancionados; en la MLB, «10-Day-IL», y los que tienen permiso) y duda. Los que son duda siguen teniendo picks: si no juegan, se anulan.
const FUERA = /^(Out|\d+-Day|Bereavement|Paternity|Injured Reserve|Suspen|Physically Unable|Non-Football|Reserve)/;
// lista: todos ellos, con su nombre y su equipo, para el cálculo de los equipos (bajas.mjs).
const idBaja = (x) => Number((x.athlete?.links ?? []).map((l) => String(l.href).match(/\/id\/(\d+)/)?.[1]).find(Boolean));
export function leerBajas(datos) {
  const de = (vale) => new Set((datos.injuries ?? []).flatMap((e) => e.injuries ?? []).filter((x) => vale(x.status))
    .map(idBaja).filter(Boolean));
  const lista = (datos.injuries ?? []).flatMap((e) => (e.injuries ?? []).filter((x) => x.status !== 'Active' && idBaja(x)).map((x) => ({ id: idBaja(x), nombre: x.athlete.displayName, equipo: Number(e.id), fuera: FUERA.test(x.status) })));
  return { fuera: de((e) => FUERA.test(e)), duda: de((e) => !FUERA.test(e) && e !== 'Active'), lista };
}
export const descargarBajas = async (web = ESPN_WEB) => leerBajas(await getJson(`${web}/injuries`));
// La lista entera de lesionados de la NBA tal como la da ESPN, en orden: [{ id, nombre, equipo, estado, lesion, vuelve, fecha }]. Es un error si llega sin nadie: guardada así diría que no falta nadie.
export function listaLesionados(datos) {
  const lista = (datos.injuries ?? []).flatMap((e) => (e.injuries ?? []).filter(idBaja).map((x) => ({ id: idBaja(x), nombre: x.athlete.displayName, equipo: Number(e.id), estado: x.status, lesion: x.details?.type ?? null, vuelve: x.details?.returnDate ?? null, fecha: x.date ?? null })));
  if (!lista.length) throw new Error('la lista de lesionados ha llegado vacía'); return lista.sort((a, b) => a.id - b.id || a.equipo - b.equipo);
}
// La guarda con su hora, al empezar cada día (hora de España) y cada vez que cambia. No se usa en el cálculo, que la pide al momento: sirve para medir con lo que se sabía antes de cada partido. Devuelve cuántos hay, o 0 si seguía igual.
export async function guardarHistoricoBajas() {
  const lista = listaLesionados(await getJson(`${ESPN_WEB}/injuries`));
  const { rowCount } = await q(`INSERT INTO historico_bajas (deporte, lista) SELECT 'nba', $1::jsonb WHERE NOT EXISTS (SELECT 1 FROM (SELECT tomada_en, lista FROM historico_bajas WHERE deporte = 'nba' ORDER BY tomada_en DESC LIMIT 1) u
    WHERE u.lista = $1::jsonb AND (u.tomada_en AT TIME ZONE 'Europe/Madrid')::date = (now() AT TIME ZONE 'Europe/Madrid')::date)`, [JSON.stringify(lista)]); return rowCount ? lista.length : 0;
}

// ───────── líneas fijas de los jugadores (cálculo en nba-calculo.mjs) ─────────
// Cada jugador de la NBA y de la NCAA tiene una línea fija en cada mercado, según su propio promedio de la temporada: se revisan en cada análisis y solo cambian si el promedio cruza un escalón.
// En los partidos que se pasan se guarda la línea de cada jugador, con la cuota de la casa si da esa misma (la primera queda fija). Sin probabilidad previa y sin U.
// bajas: { fuera, duda } o null si no se sabe; los que están fuera no llevan líneas ese día. En la NCAA no hay lista de lesionados: el que faltó al último partido de su equipo no las lleva hasta que vuelva.
// opciones: deporte ('nba' por defecto, o 'ncaab') y corte (solo los partidos empezados antes de ese instante; entonces no cambia las líneas guardadas en la ficha del jugador).
let cola = Promise.resolve(); // de una en una: los análisis y la vigilancia de bajas no se pisan
export function generarRecomendaciones(...args) {
  const r = cola.then(() => generar(...args)); cola = r.catch(() => {}); return r;
}
// Lo que ofrece la casa a los jugadores: [{ id, partido_id, jugador_id, mercado, linea, cuota }]. NBA: DraftKings, con todas sus líneas. NCAAB: Bet365, solo puntos + rebotes + asistencias y una línea por jugador ("Tre White - Over 23.5" → 24+).
const ID_PRA_NCAAB = '242';
const OFERTAS = {
  nba: async (ids) => (await q(`SELECT id, partido_id, jugador_id, mercado, linea, cuota FROM cuotas WHERE fuente = 'draftkings' AND jugador_id IS NOT NULL
      AND partido_id = ANY($1) AND mercado = ANY($2) AND indice = 0`, [ids, CON_DK.map(([, m]) => m.dk)])).rows.map((r) => ({ ...r, mercado: DK_A_CLAVE[r.mercado] })),
  ncaab: async (ids, partidos, plantilla) => ofertasPra((await q(`SELECT id, partido_id, seleccion, cuota FROM ncaab_cuotas WHERE fuente = 'bet365' AND partido_id = ANY($1) AND split_part(mercado, ':', 1) = $2 AND indice = 0 ORDER BY id`, [ids, ID_PRA_NCAAB])).rows, partidos, plantilla),
};
export function ofertasPra(filas, partidos, plantilla) {
  const suyos = new Map(partidos.map((p) => [p.id, plantilla.filter((j) => j.equipo_id === p.local_id || j.equipo_id === p.visitante_id)]));
  return filas.flatMap((c) => { const m = String(c.seleccion).match(/^(.+?) - Over (\d+(?:\.\d+)?)$/); const j = m && buscarJugador(m[1], suyos.get(c.partido_id)); return j ? [{ id: c.id, partido_id: c.partido_id, jugador_id: j.id, mercado: 'pra', linea: Math.floor(Number(m[2])) + 1, cuota: c.cuota }] : []; });
}
// La línea de más o menos que da la casa a cada jugador: Map 'partido|jugador|mercado' → { linea, over, under }. NBA: DraftKings. NCAAB: Bet365, solo la de puntos + rebotes + asistencias.
const LINEAS_CASA = {
  nba: (ids) => lineasCasa('nba', ids),
  ncaab: async (ids, partidos, plantilla) => {
    const { rows } = await q(`SELECT partido_id, seleccion AS value, cuota AS odd FROM ncaab_cuotas WHERE fuente = 'bet365' AND partido_id = ANY($1) AND split_part(mercado, ':', 1) = $2 AND indice = 0 ORDER BY id`, [ids, ID_PRA_NCAAB]); const de = Map.groupBy(rows, (r) => r.partido_id);
    return new Map(partidos.flatMap((p) => lineasBet365('pra', de.get(p.id) ?? [], plantilla.filter((j) => j.equipo_id === p.local_id || j.equipo_id === p.visitante_id)).map((l) => [`${p.id}|${l.jugador_id}|pra`, l])));
  },
};
async function generar(partidoIds, bajas = null, { deporte = 'nba', corte = null } = {}) {
  const cfg = JUGADORES[deporte]; const { pre } = cfg;
  const { rows: partidos } = await q(`SELECT id, local_id, visitante_id, inicio, ${deporte === 'nba' ? 'false AS neutral' : 'neutral'} FROM ${pre}partidos WHERE id = ANY($1) AND estado = 'programado'`, [partidoIds]);
  if (!partidos.length) return 0;
  const ids = partidos.map((p) => p.id); const { ultimo, jugadores, pesos, esperar } = await temporadaJugadores(deporte, corte);
  const casa = await LINEAS_CASA[deporte](ids, partidos, jugadores); const cuotas = new Map((await OFERTAS[deporte](ids, partidos, jugadores)).filter((r) => MERCADOS[r.mercado].binario || r.linea !== null)
    .map((r) => [`${r.partido_id}|${r.jugador_id}|${r.mercado}|${MERCADOS[r.mercado].binario ? 1 : Math.round(Number(r.linea))}`, r]));
  const lineas = new Map(jugadores.map((j) => [j.id, lineasDe(j.historial, deporte)])); const trozos = trozosDe(jugadores);
  const esperado = esperar?.(cfg.bajas ? await plantelNba(bajas ?? await descargarBajas()) : null); // la NCAA no tiene lista de lesionados
  const lineasHoy = (p, j) => { const local = j.equipo_id === p.local_id; return lineasDe(j.historial, deporte, { fotos: j.fotos, pesos, trozos, hoy: esperado?.({ jugador: j.id, equipo: j.equipo_id, rival: local ? p.visitante_id : p.local_id, inicio: p.inicio, pista: p.neutral ? 0.5 : local ? 1 : 0 }) ?? null }); };
  const juega = (j) => !bajas?.fuera.has(j.id) && (cfg.bajas || ultimo.get(j.equipo_id)?.jugaron.has(j.id));
  const filas = partidos.flatMap((p) => jugadores.filter((j) => (j.equipo_id === p.local_id || j.equipo_id === p.visitante_id) && juega(j)).flatMap((j) => lineasHoy(p, j).map(({ linea, ...l }) => {
    const c = cuotas.get(`${p.id}|${j.id}|${l.mercado}|${l.escalon}`); return { partido_id: p.id, jugador_id: j.id, ...l, cuota_id: c?.id ?? null, cuota: c?.cuota ?? null, ...conOU(l, casa.get(`${p.id}|${j.id}|${l.mercado}`)) };
  })));
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    if (!corte) await c.query(`UPDATE ${pre}jugadores j SET lineas = x.lineas FROM jsonb_to_recordset($1::jsonb) AS x(id int, lineas jsonb) WHERE j.id = x.id AND j.lineas IS DISTINCT FROM x.lineas`,
      [JSON.stringify([...lineas].map(([id, l]) => ({ id, lineas: Object.fromEntries(l.map((n) => [n.mercado, n.linea])) })))]);
    const { rows: puestas } = await c.query(`INSERT INTO ${pre}recomendaciones AS r (partido_id, jugador_id, mercado, escalon, partidos_previos, cumplidos, racha_max, racha_fallo, racha, promedio, ahora, estado, fija, cuota_id, cuota, ou, ou_linea, ou_cuota, cuota_fijada_en)
      SELECT partido_id, jugador_id, mercado, escalon, de, cumplidos, racha_max, racha_fallo, racha, promedio, ahora, 'activa', true, cuota_id, cuota, ou, ou_linea, ou_cuota, CASE WHEN cuota IS NULL THEN NULL ELSE now() END
      FROM jsonb_to_recordset($1::jsonb) AS x(partido_id int, jugador_id int, mercado text, escalon int, de int, cumplidos int, racha_max int, racha_fallo int, racha int, promedio real, ahora real, cuota_id bigint, cuota numeric, ou text, ou_linea numeric, ou_cuota numeric)
      ON CONFLICT (partido_id, jugador_id, mercado, escalon) DO UPDATE SET fija = true, estado = 'activa', partidos_previos = EXCLUDED.partidos_previos, cumplidos = EXCLUDED.cumplidos, racha_max = EXCLUDED.racha_max, racha_fallo = EXCLUDED.racha_fallo, racha = EXCLUDED.racha, promedio = EXCLUDED.promedio, ahora = EXCLUDED.ahora, ou = EXCLUDED.ou, ou_linea = EXCLUDED.ou_linea, ou_cuota = EXCLUDED.ou_cuota, frecuencia = NULL, probabilidad = NULL,
        probabilidad_base = NULL, esperado = NULL, motivo = NULL, valor = NULL, cuota_id = CASE WHEN r.cuota IS NULL THEN EXCLUDED.cuota_id ELSE r.cuota_id END, cuota = COALESCE(r.cuota, EXCLUDED.cuota), cuota_fijada_en = COALESCE(r.cuota_fijada_en, EXCLUDED.cuota_fijada_en)
      WHERE r.estado IN ('activa', 'sin_cuota', 'sin_valor') RETURNING xmax = 0 AS nueva`, [JSON.stringify(filas)]);
    await c.query(`UPDATE ${pre}recomendaciones r SET estado = 'sin_valor' WHERE r.partido_id = ANY($1) AND r.estado = 'activa'
      AND NOT EXISTS (SELECT 1 FROM jsonb_to_recordset($2::jsonb) AS x(partido_id int, jugador_id int, mercado text, escalon int) WHERE x.partido_id = r.partido_id AND x.jugador_id = r.jugador_id AND x.mercado = r.mercado AND x.escalon = r.escalon)`, [ids, JSON.stringify(filas)]);
    await c.query(`DELETE FROM ${cfg.menos} WHERE partido_id = ANY($1) AND estado = 'activa'`, [ids]); // las U del cálculo anterior
    await c.query('COMMIT'); return puestas.filter((r) => r.nueva).length;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}

// Entre análisis: si cambian los lesionados de los equipos que juegan, se rehacen sus picks con lo que hay guardado. Solo partidos ya analizados.
let ultimasBajas = null;
// forzar: se rehacen aunque no cambien los lesionados (han llegado indicadores nuevos).
export async function vigilarBajas(forzar = false) {
  const { rows } = await q(`SELECT p.id, p.local_id, p.visitante_id FROM partidos p WHERE p.estado = 'programado' AND p.inicio > now() AND EXISTS (SELECT 1 FROM recomendaciones r WHERE r.partido_id = p.id AND r.fija) ORDER BY p.id`);
  if (!rows.length) return 0;
  const bajas = await descargarBajas(); const equipos = [...new Set(rows.flatMap((p) => [p.local_id, p.visitante_id]))];
  const { rows: suyos } = await q('SELECT id FROM jugadores WHERE equipo_id = ANY($1) AND id = ANY($2) ORDER BY id', [equipos, [...bajas.fuera, ...bajas.duda]]);
  const huella = JSON.stringify([rows.map((p) => p.id), suyos.map((j) => [j.id, bajas.fuera.has(j.id)])]); if (!forzar && huella === ultimasBajas) return 0;
  await generarRecomendaciones(rows.map((p) => p.id), bajas); await generarEquipos(rows.map((p) => p.id), 'nba', { bajas }); ultimasBajas = huella;
  return rows.length;
}

// ───────── captura de cuotas y recomendaciones (turnos.mjs) ─────────
// soloPendientes: solo se piden las cuotas que faltan. Las líneas se rehacen siempre.
export async function capturaNba({ hasta, soloPendientes = false }) {
  const { rows: partidos } = await q(
    `SELECT p.id, p.inicio, el.nombre AS local, ev.nombre AS visitante, p.api_sports_id
     FROM partidos p JOIN equipos el ON el.id = p.local_id JOIN equipos ev ON ev.id = p.visitante_id
     WHERE p.estado = 'programado' AND p.inicio >= now() AND p.inicio < $1 ORDER BY p.inicio`, [hasta]);
  const ids = partidos.map((p) => p.id); const origen = soloPendientes ? 'comprobador' : 'captura';
  const dk = soloPendientes ? await mercadosConCuota(ids, 'draftkings') : new Map(); const sinCuota = new Map();
  if (soloPendientes) {
    const { rows } = await q(`SELECT DISTINCT partido_id, jugador_id, mercado FROM recomendaciones WHERE estado = 'activa' AND cuota IS NULL AND partido_id = ANY($1) AND mercado = ANY($2)`, [ids, CON_DK.map(([k]) => k)]);
    for (const r of rows) (sinCuota.get(r.partido_id) || sinCuota.set(r.partido_id, new Set()).get(r.partido_id)).add(`${r.jugador_id}|${MERCADOS[r.mercado].dk}`);
  }
  const resumen = { partidos: partidos.length, draftkings: 0, bet365: 0, casas: 0, recomendaciones: 0, recomendacionesEquipo: 0, errores: [] }; const otras = new Map();
  for (const p of partidos) {
    try {
      const items = await descargarDraftKings(p.id);
      const filas = items ? filasDraftKings(items).filter((f) => !dk.get(p.id)?.has(f.mercado) || (f.jugador_id && f.indice === 0 && sinCuota.get(p.id)?.has(`${f.jugador_id}|${f.mercado}`))) : [];
      resumen.draftkings += await guardarCuotas('draftkings', p.id, filas, origen); await guardarLineasCasa('nba', p.id, lineasDK('nba', items ?? []));
    } catch (e) { resumen.errores.push(`DraftKings ${p.id}: ${e.message}`); }
    try {
      let apiId = p.api_sports_id;
      if (!apiId) {
        apiId = await buscarPartidoApiSports(p);
        if (apiId) await q('UPDATE partidos SET api_sports_id=$2 WHERE id=$1', [p.id, apiId]);
      }
      if (!apiId) { resumen.errores.push(`API-Sports: sin partido para ${p.local} - ${p.visitante}`); continue; }
      const casas = await descargarCasas(apiId); resumen.casas += casas.length; otras.set(p.id, casas.filter((c) => c.fuente !== 'bet365'));
      await handicapBaloncesto('nba', p.id, casas); await guardarHistoricoLineas(p.id, 'bet365', casas.find((c) => c.fuente === 'bet365')?.filas ?? []);
      resumen.bet365 += await guardarCuotas('bet365', p.id, casas.find((c) => c.fuente === 'bet365')?.filas ?? [], origen);
    } catch (e) { resumen.errores.push(`Cuotas de equipos ${p.id}: ${e.message}`); }
  }
  if (ids.length) {
    let bajas = null; try { bajas = await descargarBajas(); } catch (e) { resumen.errores.push(`Bajas: ${e.message}`); }
    try { resumen.recomendaciones = await generarRecomendaciones(ids, bajas); } catch (e) { resumen.errores.push(`Jugadores: ${e.message}`); }
    try { resumen.recomendacionesEquipo = await generarEquipos(ids, 'nba', { otras, bajas }); } catch (e) { resumen.errores.push(`Equipos: ${e.message}`); }
  }
  return resumen;
}

// ───────── liquidación ─────────
export function resultadoRecomendacion(mercado, escalon, fila) {
  if (!fila || !fila.jugo) return { estado: 'anulada', valor: null };
  const valor = MERCADOS[mercado].valor(fila);
  return { estado: valor >= escalon ? 'acierto' : 'fallo', valor };
}

export function resultadoMenos(mercado, linea, fila) {
  const { estado, valor } = resultadoRecomendacion(mercado, linea, fila);
  return { estado: estado === 'anulada' ? estado : valor < linea ? 'acierto' : 'fallo', valor };
}
// Un cuarto o una mitad sin jugada a jugada no se puede comprobar: se anula.
export async function liquidarPartido(partidoId, deporte = 'nba') {
  const { pre, menos: tablaMenos } = JUGADORES[deporte];
  const leer = async (tabla, columnas) => (await q(
    `SELECT ${columnas}, r.mercado, jp.jugo, jp.pts, jp.reb, jp.ast, jp.stl, jp.blk, jp.tpm, ${COLUMNAS_CUARTOS.map((c) => `q.${c}`).join(', ')},
            EXISTS (SELECT 1 FROM ${pre}jugador_cuarto c WHERE c.partido_id = r.partido_id) AS con_partes
     FROM ${tabla} r LEFT JOIN ${pre}jugador_partido jp ON jp.partido_id = r.partido_id AND jp.jugador_id = r.jugador_id
     ${cuartosSQL('r', pre)}
     WHERE r.partido_id = $1 AND r.estado = 'activa'`, [partidoId])).rows.map((r) => ({ ...r, hecho: r.jugo === null || (MERCADOS[r.mercado].parte && !r.con_partes) ? null : r }));
  const rows = await leer(`${pre}recomendaciones`, 'r.id, r.escalon');
  if (rows.length) await q(`UPDATE ${pre}recomendaciones r SET estado = x.estado, valor_real = x.valor, liquidada_en = now()
    FROM jsonb_to_recordset($1::jsonb) AS x(id bigint, estado text, valor int) WHERE r.id = x.id AND r.estado = 'activa'`,
  [JSON.stringify(rows.map((r) => ({ id: r.id, ...resultadoRecomendacion(r.mercado, r.escalon, r.hecho) })))]);
  const menos = await leer(tablaMenos, 'r.jugador_id, r.linea');
  if (menos.length) await q(`UPDATE ${tablaMenos} m SET estado = x.estado, valor_real = x.valor, liquidada_en = now()
    FROM jsonb_to_recordset($2::jsonb) AS x(jugador_id int, mercado text, linea numeric, estado text, valor int)
    WHERE m.partido_id = $1 AND m.jugador_id = x.jugador_id AND m.mercado = x.mercado AND m.linea = x.linea AND m.estado = 'activa'`,
  [partidoId, JSON.stringify(menos.map((r) => ({ jugador_id: r.jugador_id, mercado: r.mercado, linea: r.linea, ...resultadoMenos(r.mercado, r.linea, r.hecho) })))]);
  await liquidarEquipo(partidoId, deporte);
  return rows.length;
}

// Partidos terminados que se quedaron con picks sin resolver (el worker se paró entre guardar el resultado y liquidar). Devuelve cuántos ha resuelto.
export async function liquidarPendientes(deporte) {
  const { pre, menos } = JUGADORES[deporte]; const activa = (tabla) => `EXISTS (SELECT 1 FROM ${tabla} r WHERE r.partido_id = p.id AND r.estado = 'activa')`;
  const { rows } = await q(`SELECT p.id FROM ${pre}partidos p WHERE p.estado = 'final' AND EXISTS (SELECT 1 FROM ${pre}jugador_partido jp WHERE jp.partido_id = p.id)
    AND EXISTS (SELECT 1 FROM ${pre}partido_cuartos c WHERE c.partido_id = p.id) AND (${[`${pre}recomendaciones`, `${pre}recomendaciones_equipo`, menos].map(activa).join(' OR ')}) ORDER BY p.inicio`);
  for (const p of rows) await liquidarPartido(p.id, deporte);
  return rows.length;
}

export async function anularPartido(partidoId, deporte = 'nba') {
  const { pre, menos } = JUGADORES[deporte];
  for (const tabla of [`${pre}recomendaciones`, menos]) await q(`UPDATE ${tabla} SET estado='anulada', liquidada_en=now() WHERE partido_id=$1 AND estado='activa'`, [partidoId]);
  await anularEquipo(partidoId, deporte);
}

export { pool };
