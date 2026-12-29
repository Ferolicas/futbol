import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import './config.mjs';
import { pool, q } from './db.mjs';
import { FIN_NCAAB, FIN_TEMPORADA, INICIO_NCAAB, INICIO_TEMPORADA } from './config.mjs';
import {
  fechaET, procesarPartido, sincronizarCalendario,
} from './sync.mjs';
import {
  backlogEstadisticas, detalleVivo, hayPresupuesto, rellenarCreacion, sincronizarCompeticiones, sincronizarFechas, sincronizarTemporadas, sincronizarVivo,
} from './futbol.mjs';
import { medirFutbol, sincronizarBajas } from './futbol-hoy.mjs';
import { bajasEspn } from './futbol-bajas.mjs';
import { alineacionesFutbol, calendarioFutbol, detalleFutbol, ganadasFutbol } from './futbol-espn.mjs';
import { generarRecomendacionesFutbol, liquidarFutbol, liquidarEnVivoFutbol, anularFutbol } from './futbol-picks.mjs';
import { generarRecomendacionesJugador, liquidarJugadores, liquidarEnVivoJugadores, anularJugadores } from './futbol-jugadores.mjs';
import { capturaNcaab, procesarNcaab, sincronizarNcaab } from './ncaab.mjs';
import { actualizarIndicadores, ultimaPublicacion } from './nba-indicadores.mjs';
import { generarEquipos } from './equipos-picks.mjs';
import { DEPORTES_RIVAL, medirRival, publicadoRival } from './rival-indicadores.mjs';
import { capturaNba, generarRecomendaciones, guardarHistoricoBajas, liquidarPendientes, vigilarBajas } from './picks.mjs';
import { JUGADORES } from './jugadores-datos.mjs';
import { DEPORTES_BAJAS, backlogEspn, calendarioEspn, capturaEspn, generarJugadoresEspn, liquidarPendientesEspn, vigilarBajasEspn } from './espn.mjs';
import { iniciarDirecto } from './directo.mjs';
import { DEPORTES_ESPN } from './espn-deportes.mjs';
import { TURNOS, madrid, turnoPendiente } from './turnos.mjs';
import { DEPORTES_PLANTILLA, actualizarPlantillas } from './plantillas.mjs';
import { DEPORTES_TABLA, handicapsEspn, recuperarHandicaps, tablaEspn, tablasFutbol } from './casa.mjs';
import { DEPORTES_ROL, guardarRoles } from './roles.mjs';
import { avisar, cerrarAvisos, favoritosDe } from './avisos.mjs';
import { iniciarRapido, limpiarRapido, partidosRapidos, rapido365, rapidoPaf } from './futbol-rapido.mjs';

const guardarError = (mensaje) => q('INSERT INTO motor_errores (mensaje) VALUES ($1)', [String(mensaje).slice(0, 2000)]).catch(() => {}); // para el panel /ferney
const log = (...a) => { console.log(new Date().toISOString(), ...a); if (String(a[0]).startsWith('ERROR')) guardarError(a.join(' ').slice(6)); };

const hecha = async (clave) => (await q('SELECT 1 FROM tareas WHERE clave=$1', [clave])).rowCount > 0;
const marcar = (clave, detalle) =>
  q('INSERT INTO tareas (clave, detalle) VALUES ($1,$2) ON CONFLICT DO NOTHING', [clave, JSON.stringify(detalle ?? null)]);

// Análisis de un deporte en los turnos del día (turnos.mjs). fn(turno) devuelve un resumen con `errores`: si los hay se repite, hasta 6 veces.
const intentos = new Map();
async function analisis(deporte, fn) {
  const { fecha } = madrid(); const clave = (h) => `analisis-${deporte}:${fecha}-${String(h).padStart(2, '0')}`;
  const { rows } = await q('SELECT clave FROM tareas WHERE clave = ANY($1)', [TURNOS.map(clave)]);
  const t = turnoPendiente(new Set(TURNOS.filter((h) => rows.some((r) => r.clave === clave(h)))));
  if (!t) return;
  const k = clave(t.turno); intentos.set(k, (intentos.get(k) ?? 0) + 1);
  let r; try { r = await fn(t); } catch (e) { r = { errores: [e.message] }; }
  log(`análisis ${deporte} ${t.turno}:00${t.soloPendientes ? ' (pendientes)' : ''}`, JSON.stringify(r));
  if (r.errores.length) { console.error(`análisis ${deporte}:`, r.errores.slice(0, 3).join(' | ')); guardarError(`análisis ${deporte}: ${r.errores.slice(0, 3).join(' | ')}`); }
  if (!r.errores.length || intentos.get(k) >= 6) { for (const h of TURNOS) if (h <= t.turno) await marcar(clave(h), r); intentos.delete(k); }
}

// Plantillas de un deporte: una vez al día a partir de las 4:00 de España, antes del análisis de las 5:00. Si falla más de la mitad de los equipos se repite, hasta 3 veces.
const HORA_PLANTILLAS = 4;
async function plantillas(deporte) {
  const { fecha, hora } = madrid(); const clave = `plantillas-${deporte}:${fecha}`; if (hora < HORA_PLANTILLAS || await hecha(clave)) return;
  intentos.set(clave, (intentos.get(clave) ?? 0) + 1);
  const { errores, ...r } = await actualizarPlantillas(deporte);
  log(`plantillas ${deporte}`, JSON.stringify({ ...r, errores: errores.length })); if (errores.length) log(`ERROR plantillas ${deporte}: ${errores.slice(0, 3).join(' | ')}`);
  if (errores.length * 2 <= r.equipos || intentos.get(clave) >= 3) { await marcar(clave, { ...r, errores: errores.length }); intentos.delete(clave); }
}

async function iniciarEsquema() {
  await pool.query(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  await pool.query(fs.readFileSync(new URL('../schema-ncaab.sql', import.meta.url), 'utf8'));
  await pool.query(fs.readFileSync(new URL('../schema-futbol.sql', import.meta.url), 'utf8'));
  await pool.query(fs.readFileSync(new URL('../schema-espn.sql', import.meta.url), 'utf8'));
}

async function calendario() {
  const { rows } = await q('SELECT count(*)::int AS n FROM partidos');
  const hoy = fechaET(new Date());
  const desde = rows[0].n === 0 ? INICIO_TEMPORADA : fechaET(new Date(Date.now() - 3 * 86400000));
  const hasta = rows[0].n === 0 ? FIN_TEMPORADA : fechaET(new Date(Date.now() + 14 * 86400000));
  const n = await sincronizarCalendario(desde, hasta);
  log(`calendario ${desde}..${hasta}: ${n} partidos (hoy ET ${hoy})`);
}

async function calendarioNcaab() {
  const { rows } = await q('SELECT count(*)::int AS n FROM ncaab_partidos');
  const vacio = rows[0].n === 0;
  const desde = vacio ? INICIO_NCAAB : fechaET(new Date(Date.now() - 3 * 86400000));
  const proyectada = fechaET(new Date(Date.now() + 14 * 86400000));
  const hasta = proyectada > FIN_NCAAB ? FIN_NCAAB : proyectada;
  if (desde > hasta) return;
  const n = await sincronizarNcaab(desde, hasta);
  log(`calendario NCAAB ${desde}..${hasta}: ${n} partidos`);
}

// ───────── fútbol ─────────
let enMantenimientoFutbol = false;
async function mantenimientoFutbol() {
  if (enMantenimientoFutbol) return;
  enMantenimientoFutbol = true;
  try {
    const dia = madrid().fecha;
    if (!(await hecha(`fut-comp:${dia}`))) {
      const n = await sincronizarCompeticiones();
      log(`fútbol: ${n} competiciones sincronizadas`);
      await marcar(`fut-comp:${dia}`, { n });
    }
    if (!(await hecha(`fut-temp:${dia}`))) {
      const r = await sincronizarTemporadas();
      log(`fútbol: temporadas sincronizadas ${JSON.stringify(r)}`);
      await marcar(`fut-temp:${dia}`, r);
    }
    const n = await sincronizarFechas(-2, 7);
    log(`fútbol: ${n} partidos de los próximos días`);
  } finally { enMantenimientoFutbol = false; }
}

// Las líneas de los partidos por jugar hasta esa hora. Se rehacen todas en cada análisis: pueden haber cambiado las bajas o haber terminado partidos.
async function analisisFutbol({ hasta }) {
  const errores = []; const ids = (await q(`SELECT id FROM fut_partidos WHERE estado = 'programado' AND inicio >= now() AND inicio < $1 ORDER BY inicio`, [hasta])).rows.map((p) => p.id);
  let medida = null; try { medida = await medirFutbol(); } catch (e) { errores.push(`Medida: ${e.message.slice(-300)}`); }
  let conBajas = 0; try { conBajas = (await todasLasBajas(ids)).size; } catch (e) { errores.push(`Bajas: ${e.message}`); }
  return { partidos: ids.length, picksNuevas: await generarRecomendacionesFutbol(ids), picksJugadorNuevas: await generarRecomendacionesJugador(ids), partidosConBajasNuevas: conBajas, medida, errores };
}
// Las bajas de unos partidos, cada competición de su fuente. Las de API-Sports, solo si quedan peticiones. Devuelve los partidos en los que han cambiado.
async function todasLasBajas(ids) {
  const { cambian, error } = await bajasEspn(ids); if (error) log(`ERROR fútbol bajas: ${error}`); if (await hayPresupuesto()) try { for (const id of await sincronizarBajas(ids)) cambian.add(id); } catch (e) { log(`ERROR fútbol bajas: ${e.message}`); } return cambian;
}
const rehacerFutbol = async (ids) => { if (ids.length) { await generarRecomendacionesFutbol(ids); await generarRecomendacionesJugador(ids); } };

// Entre análisis, cada hora: si cambian las bajas de un partido ya analizado, se rehacen las líneas de sus equipos y de sus jugadores.
async function bajasFutbol() {
  const ids = (await q(`SELECT DISTINCT p.id FROM fut_partidos p JOIN fut_recomendaciones r ON r.partido_id = p.id WHERE p.estado = 'programado' AND p.inicio > now() AND r.fija AND r.estado = 'activa'`)).rows.map((p) => p.id); if (!ids.length) return;
  const cambian = await todasLasBajas(ids); const suyos = ids.filter((id) => cambian.has(id)); await rehacerFutbol(suyos); if (suyos.length) log(`fútbol: cambian las bajas, ${suyos.length} partidos recalculados`);
}
// Las competiciones que salen de ESPN (futbol-espn.mjs). El calendario de toda la temporada, una vez al día; el de estos días, cada cuarto de hora.
async function calendarioEspnFutbol() {
  const clave = `fut-espn:${madrid().fecha}`; const entero = !(await hecha(clave)); const { cambian, errores } = await calendarioFutbol(...(entero ? [Date.now() - 45 * 86400000, Date.now() + 330 * 86400000] : []));
  if (cambian) log(`fútbol ESPN: ${cambian} partidos del calendario${entero ? ' de la temporada' : ''} cambian`); if (errores.length) throw new Error(errores.slice(0, 3).join(' | ')); if (entero) await marcar(clave, { cambian });
}

async function liquidacionFutbol() {
  const { rows } = await q(
    `SELECT partido_id, estado FROM (
       SELECT r.partido_id, p.estado FROM fut_recomendaciones r JOIN fut_partidos p ON p.id = r.partido_id WHERE r.estado = 'activa'
       UNION SELECT r.partido_id, p.estado FROM fut_recomendaciones_jugador r JOIN fut_partidos p ON p.id = r.partido_id WHERE r.estado = 'activa') x
     WHERE estado IN ('final', 'aplazado', 'en_juego')`);
  for (const x of rows) {
    if (x.estado === 'en_juego') { await liquidarEnVivoFutbol(x.partido_id); await liquidarEnVivoJugadores(x.partido_id); } else if (x.estado === 'final') { await liquidarFutbol(x.partido_id); await liquidarJugadores(x.partido_id); } else { await anularFutbol(x.partido_id); await anularJugadores(x.partido_id); }
  }
}

async function analisisNcaab(t) { await calendarioNcaab(); return capturaNcaab(t); }

let enBacklogNcaab = false;
async function backlogNcaab() {
  if (enBacklogNcaab) return;
  enBacklogNcaab = true;
  try {
    await calendarioNcaab();
    const { rows } = await q(
      `SELECT p.id FROM ncaab_partidos p WHERE
         (p.estado IN ('programado','en_juego') AND p.inicio < now() - interval '8 hours')
         OR (p.estado = 'final' AND (NOT EXISTS (SELECT 1 FROM ncaab_jugador_partido jp WHERE jp.partido_id = p.id)
                                     OR NOT EXISTS (SELECT 1 FROM ncaab_partido_cuartos c WHERE c.partido_id = p.id)))
       ORDER BY p.inicio`);
    if (rows.length) log(`backlog NCAAB: ${rows.length} partidos por procesar`);
    for (const p of rows) {
      try { await procesarNcaab(p.id); } catch (e) { log(`ERROR backlog NCAAB ${p.id}: ${e.message}`); }
      await new Promise((r) => setTimeout(r, 250));
    }
    if (rows.length) log('backlog NCAAB terminado');
    const n = await liquidarPendientes('ncaab'); if (n) log(`NCAAB: ${n} partidos terminados con picks sin resolver, resueltos`);
  } finally { enBacklogNcaab = false; }
}

// Los indicadores avanzados se publican una vez al día (sobre las 15:00 de España). Al llegar se guardan los de jugadores (NBA) y equipos (NBA y NCAA), se mide otra vez cuánto cuenta cada uno y se rehacen las líneas de los partidos que quedan.
async function indicadores() {
  const clave = `medidas:${await ultimaPublicacion()}`; if (await hecha(clave)) return;
  const r = await actualizarIndicadores(); const n = await rehacer('nba'); const u = await rehacer('ncaab');
  await marcar(clave, r); log(`indicadores: ${JSON.stringify(r)}; partidos rehechos: NBA ${n}, NCAA ${u}`);
}
// Rehace las líneas de equipos y jugadores de los partidos ya analizados que quedan por jugar de un deporte. Devuelve cuántos son.
async function rehacer(deporte) {
  const por = async (tabla, pre, suyo = '') => (await q(`SELECT DISTINCT p.id FROM ${pre}partidos p JOIN ${pre}${tabla} r ON ${suyo}r.partido_id = p.id WHERE ${suyo && `p.deporte = '${deporte}' AND `}p.estado = 'programado' AND p.inicio > now() AND r.fija AND r.estado = 'activa' ORDER BY p.id`)).rows.map((p) => p.id);
  if (deporte === 'futbol') { const ids = [...new Set([...await por('recomendaciones', 'fut_'), ...await por('recomendaciones_jugador', 'fut_')])]; await rehacerFutbol(ids); return ids.length; }
  const [pre, suyo] = { nba: ['', ''], ncaab: ['ncaab_', ''] }[deporte] ?? ['dep_', 'r.deporte = p.deporte AND ']; const jugadores = await por('recomendaciones', pre, suyo); const equipos = await por('recomendaciones_equipo', pre, suyo);
  if (DEPORTES_BAJAS.includes(deporte)) await vigilarBajasEspn(deporte, true); else if (deporte === 'nba') await vigilarBajas(true); else if (jugadores.length) await (pre === 'dep_' ? generarJugadoresEspn(deporte, jugadores, null) : generarRecomendaciones(jugadores, null, { deporte }));
  if (equipos.length && !DEPORTES_BAJAS.includes(deporte)) await generarEquipos(equipos, deporte); return new Set([...jugadores, ...equipos]).size;
}
// Al cambiar cómo se hacen las líneas (LINEAS), se rehacen una vez las de todos los partidos por jugar.
const LINEAS = 5;
async function lineasNuevas(deporte) { const clave = `lineas-${deporte}:${LINEAS}`; if (await hecha(clave)) return; const n = await rehacer(deporte); await marcar(clave, { partidos: n }); log(`${deporte}: líneas rehechas, ${n} partidos`); }

// Fútbol americano, béisbol y hockey: lo mismo con lo que hizo cada equipo y cada jugador. Se mide otra vez cuánto cuenta cada indicador y se rehacen las líneas de equipos y de jugadores de los partidos que quedan.
async function rivalDe(deporte) {
  const publicado = await publicadoRival(deporte); const clave = `rival-${deporte}:${publicado}`; if (!publicado || await hecha(clave)) return;
  const r = await medirRival(deporte); const { rows } = await q(`SELECT DISTINCT p.id FROM dep_partidos p JOIN dep_recomendaciones_equipo r ON r.deporte = p.deporte AND r.partido_id = p.id WHERE p.deporte = $1 AND p.estado = 'programado' AND p.inicio > now() AND r.fija AND r.estado = 'activa'`, [deporte]);
  if (rows.length) await generarEquipos(rows.map((p) => p.id), deporte); if (DEPORTES_ESPN[deporte]?.deFichero) await liquidarPendientesEspn(deporte); if (JUGADORES[deporte] && rows.length) await generarJugadoresEspn(deporte, rows.map((p) => p.id)); await marcar(clave, r); log(`rival ${deporte}: ${JSON.stringify(r)}; partidos rehechos: ${rows.length}`);
}

async function analisisNba(t) { await calendario(); return capturaNba(t); }

let enBacklog = false;
async function backlog() {
  if (enBacklog) return;
  enBacklog = true;
  try {
    const { rows } = await q(
      `SELECT p.id FROM partidos p WHERE
         (p.estado IN ('programado','en_juego') AND p.inicio < now() - interval '8 hours')
         OR (p.estado = 'final' AND NOT EXISTS (SELECT 1 FROM jugador_partido jp WHERE jp.partido_id = p.id))
       ORDER BY p.inicio`);
    if (rows.length) log(`backlog: ${rows.length} partidos por procesar`);
    for (const p of rows) {
      try { await procesarPartido(p.id); } catch (e) { log(`ERROR backlog ${p.id}: ${e.message}`); }
      await new Promise((r) => setTimeout(r, 250));
    }
    if (rows.length) log('backlog terminado');
    const n = await liquidarPendientes('nba'); if (n) log(`NBA: ${n} partidos terminados con picks sin resolver, resueltos`);
  } finally { enBacklog = false; }
}

async function ciclo(nombre, ms, fn) {
  for (;;) {
    const t = Date.now(); let error = null;
    try { await fn(); } catch (e) { error = e.message; log(`ERROR ${nombre}: ${e.message}`); }
    await q('INSERT INTO motor_ciclos (nombre, ms, error) VALUES ($1,$2,$3) ON CONFLICT (nombre) DO UPDATE SET ultima = now(), ms = EXCLUDED.ms, error = EXCLUDED.error', [nombre, Date.now() - t, error]).catch(() => {});
    await new Promise((r) => setTimeout(r, ms));
  }
}

const cargados = new Set(); // deportes de ESPN con la temporada ya cargada: hasta entonces no se analizan
async function main() {
  await iniciarEsquema();
  await q('DELETE FROM motor_ciclos');
  await calendario();
  log('pro-worker listo');
  ciclo('limpieza', 3600000, async () => { await q("DELETE FROM motor_errores WHERE creado < now() - interval '7 days'"); await limpiarRapido(); });
  const repasar = iniciarDirecto({ log }); const directo = (d) => async () => { const errores = await repasar(d); if (errores.length) throw new Error(errores.slice(0, 3).join(' | ')); }; // directo.mjs
  ciclo('vivo', 5000, directo('nba'));
  ciclo('backlog', 300000, backlog);
  ciclo('analisis-nba', 60000, () => analisis('nba', analisisNba));
  ciclo('bajas-nba', 600000, async () => { const n = await vigilarBajas(); if (n) log(`NBA: cambian los lesionados, ${n} partidos recalculados`); });
  ciclo('historico-bajas-nba', 600000, async () => { const n = await guardarHistoricoBajas(); if (n) log(`NBA: guardada la lista de lesionados, ${n}`); });
  ciclo('indicadores', 3600000, indicadores);
  ciclo('vivo-ncaab', 5000, directo('ncaab'));
  ciclo('backlog-ncaab', 300000, backlogNcaab);
  ciclo('analisis-ncaab', 60000, () => analisis('ncaab', analisisNcaab));
  for (const d of Object.keys(DEPORTES_ESPN)) {
    const avisar = (que, errores) => { if (errores.length) log(`ERROR ${d} ${que}: ${errores.slice(0, 3).join(' | ')}`); };
    ciclo(`vivo-${d}`, 5000, directo(d));
    ciclo(`datos-${d}`, 900000, async () => { const n = await calendarioEspn(d); const r = await backlogEspn(d); if (r.partidos) log(`${d}: ${n} partidos en calendario, ${r.partidos} terminados procesados`); avisar('datos', r.errores); cargados.add(d); });
    ciclo(`analisis-${d}`, 60000, async () => { if (cargados.has(d)) await analisis(d, (t) => capturaEspn(d, t)); });
  }
  for (const d of ['nba', 'ncaab', 'futbol', ...Object.keys(DEPORTES_ESPN)]) ciclo(`lineas-${d}`, 3600000, () => lineasNuevas(d));
  for (const d of DEPORTES_RIVAL) ciclo(`rival-${d}`, 3600000, () => rivalDe(d));
  for (const d of DEPORTES_BAJAS) ciclo(`bajas-${d}`, 600000, async () => { const n = await vigilarBajasEspn(d); if (n) log(`${d}: cambian los lesionados, ${n} partidos recalculados`); });
  for (const d of DEPORTES_PLANTILLA) ciclo(`plantillas-${d}`, 600000, () => plantillas(d));
  ciclo('roles', 3600000, async () => { for (const d of DEPORTES_ROL) { const n = await guardarRoles(d); if (n) log(`roles ${d}: ${n} jugadores cambian`); } });
  await recuperarHandicaps().catch((e) => log(`ERROR hándicaps: ${e.message}`));
  ciclo('tablas', 1800000, async () => { const mal = []; for (const d of DEPORTES_TABLA) for (const f of [tablaEspn, handicapsEspn]) try { await f(d); } catch (e) { mal.push(`${d}: ${e.message}`); } if (mal.length) throw new Error(mal.slice(0, 3).join(' | ')); });
  ciclo('tablas-futbol', 21600000, tablasFutbol);
  ciclo('mantenimiento-futbol', 900000, mantenimientoFutbol);
  ciclo('vivo-futbol', 60000, async () => { const n = await sincronizarVivo(); if (n) log(`fútbol vivo: ${n} partidos actualizados`); await detalleVivo(await favoritosDe('futbol')); });
  ciclo('estadisticas-futbol', 20000, async () => { await backlogEstadisticas(6); const n = await rellenarCreacion(4); if (n) log(`fútbol: pases clave y regates de ${n} partidos`); });
  ciclo('calendario-futbol-espn', 900000, calendarioEspnFutbol);
  ciclo('vivo-futbol-espn', 5000, directo('futbol'));
  iniciarRapido(log); await partidosRapidos().catch((e) => log(`ERROR fútbol rápido: ${e.message}`));
  ciclo('rapido-partidos', 10000, partidosRapidos); ciclo('rapido-paf', 2000, rapidoPaf); ciclo('rapido-365', 500, rapido365);
  ciclo('estadisticas-futbol-espn', 20000, async () => { const { partidos, errores } = await detalleFutbol(); if (partidos) log(`fútbol ESPN: cifras definitivas de ${partidos} partidos`); if (errores.length) throw new Error(errores.slice(0, 3).join(' | ')); });
  ciclo('entradas-ganadas-futbol', 60000, async () => { const n = await ganadasFutbol(); if (n) log(`fútbol ESPN: entradas ganadas de ${n} partidos`); });
  ciclo('alineaciones-futbol', 120000, async () => { const ids = await alineacionesFutbol(); await rehacerFutbol(ids); if (ids.length) log(`fútbol: alineaciones oficiales de ${ids.length} partidos, recalculados`); });
  ciclo('analisis-futbol', 60000, () => analisis('futbol', analisisFutbol));
  ciclo('bajas-futbol', 3600000, bajasFutbol);
  ciclo('liquidacion-futbol', 60000, liquidacionFutbol);
  ciclo('avisos', 3000, async () => { const { enviados, quitados } = await avisar(); if (enviados) log(`avisos enviados: ${enviados}`); if (quitados) log(`favoritos: ${quitados} quitados, su partido ha terminado`); });
}

for (const s of ['SIGTERM', 'SIGINT']) process.on(s, async () => { await Promise.all([pool.end(), cerrarAvisos()]).catch(() => {}); process.exit(0); });
main().catch((e) => { console.error(e); process.exit(1); });
