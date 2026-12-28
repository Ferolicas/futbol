// Fútbol, el partido de hoy contra el rival de hoy: lee los partidos, guarda cuánto cuenta cada cosa y cómo está cada equipo, y las bajas de cada partido. El cálculo está en futbol-rival.mjs.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { faltanHoy } from './bajas.mjs';
import { pool, q } from './db.mjs';
import { fApi } from './futbol.mjs';
import { DE_ESPN } from './futbol-competiciones.mjs';
import { crearRegistro } from './futbol-motor.mjs';
import { ligasLocales } from './futbol-picks.mjs';
import { INDICADORES, ajustarJugadores } from './futbol-jugador-hoy.mjs';
import { ajustarFutbol, arreglarEstadisticas, loDeJugador, pronosticarFutbol } from './futbol-rival.mjs';

const CLAVE = 'futbol-rival'; const CLAVE_JUGADORES = 'futbol-jugadores'; const CALCULO = 3; // súbelo al cambiar lo que se cuenta: los pesos guardados dejan de valer y se mide otra vez antes de usarlos
// Cambia cuando terminan partidos, llegan sus estadísticas o cambia el día.
const huella = async () => { const { rows: [r] } = await q(`SELECT count(*)::int AS n, count(*) FILTER (WHERE estadisticas_ok)::int AS e, count(*) FILTER (WHERE jugadores_ok)::int AS j, count(*) FILTER (WHERE indicadores_ok)::int AS i FROM fut_partidos WHERE estado = 'final'`); return [CALCULO, new Date().toISOString().slice(0, 10), r.n, r.e, r.j, r.i].join('|'); };
const trozos = (l, n) => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));

async function medir(cual) {
  const [{ rows: partidos }, { rows: crudas }, { rows: ev }, { rows: deJugador }, ligaDe] = await Promise.all([
    q(`SELECT id, competicion_id, temporada, inicio, estado_api, local_id, visitante_id, goles_local, goles_visitante, ht_local, ht_visitante, ft_local, ft_visitante, et_local, pen_local, pen_visitante, eventos_ok FROM fut_partidos WHERE estado = 'final' ORDER BY inicio, id`),
    q('SELECT * FROM fut_estadisticas_equipo'), q(`SELECT partido_id, minuto, extra, equipo_id, tipo, detalle FROM fut_eventos WHERE tipo IN ('Goal','Card')`), q('SELECT partido_id, equipo_id, sum(xg)::float8 AS xg, sum(xgot)::float8 AS xgot, sum(xa)::float8 AS xa FROM fut_jugador_partido WHERE xg IS NOT NULL GROUP BY 1, 2'), ligasLocales()]);
  const est = arreglarEstadisticas(crudas, new Map(deJugador.map((x) => [`${x.partido_id}|${x.equipo_id}`, x])));
  const E = Map.groupBy(est, (x) => x.partido_id); const V = Map.groupBy(ev, (x) => x.partido_id);
  const registros = partidos.map((p) => Object.assign(crearRegistro(p, E.get(p.id), p.eventos_ok ? V.get(p.id) ?? [] : null), { temporada: p.temporada })).filter((r) => r.ftl != null && r.ftv != null);
  const jugadores = new Map(); const { rows } = await q('SELECT partido_id, jugador_id, equipo_id, minutos, posicion, goles, asistencias, nota, xg, xa FROM fut_jugador_partido WHERE minutos > 0');
  for (const j of rows) { const g = jugadores.get(j.partido_id) || jugadores.set(j.partido_id, new Map()).get(j.partido_id); (g.get(j.equipo_id) || g.set(j.equipo_id, []).get(j.equipo_id)).push(loDeJugador(j)); }
  const { modelo, equipos, casos, error, esperados } = ajustarFutbol(registros, jugadores, ligaDe); if (!modelo) return { casos }; jugadores.clear();
  const { rows: suyas } = await q(`SELECT jp.partido_id, jp.jugador_id, jp.equipo_id, jp.minutos, jp.titular, jp.posicion, ${INDICADORES.map((k) => `jp.${k}`).join(', ')}, p.competicion_id AS comp, p.temporada, extract(epoch FROM p.inicio)::float8 * 1000 AS inicio FROM fut_jugador_partido jp JOIN fut_partidos p ON p.id = jp.partido_id WHERE jp.minutos > 0 AND jp.toques IS NOT NULL AND p.estado = 'final' ORDER BY p.inicio, p.id`);
  const deJugadores = ajustarJugadores(suyas, esperados);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    for (const x of trozos(equipos, 500)) await c.query(`INSERT INTO fut_equipo_hoy AS f (competicion_id, temporada, equipo_id, datos) SELECT comp, temporada, equipo, datos FROM jsonb_to_recordset($1::jsonb) AS x(comp int, temporada int, equipo int, datos jsonb) ON CONFLICT (equipo_id, competicion_id, temporada) DO UPDATE SET datos = EXCLUDED.datos WHERE f.datos IS DISTINCT FROM EXCLUDED.datos`, [JSON.stringify(x)]);
    await c.query('INSERT INTO tendencia_pesos (deporte, casos, mercados) VALUES ($1, $2, $3) ON CONFLICT (deporte) DO UPDATE SET creado = now(), casos = EXCLUDED.casos, mercados = EXCLUDED.mercados', [CLAVE, casos, JSON.stringify({ ...modelo, huella: cual })]);
    if (deJugadores.modelo) await c.query('INSERT INTO tendencia_pesos (deporte, casos, mercados) VALUES ($1, $2, $3) ON CONFLICT (deporte) DO UPDATE SET creado = now(), casos = EXCLUDED.casos, mercados = EXCLUDED.mercados', [CLAVE_JUGADORES, deJugadores.casos, JSON.stringify({ ...deJugadores.modelo, calculo: CALCULO })]); await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  return { casos, equipos: equipos.length, error, jugadores: { casos: deJugadores.casos, error: deJugadores.error } };
}
// Mide otra vez si ha terminado algo desde la última. En un proceso aparte, para no parar los partidos en vivo. Devuelve null si no hacía falta.
const AQUI = fileURLToPath(import.meta.url);
let midiendo = null; export const medirFutbol = () => (midiendo ??= hacerMedida().finally(() => { midiendo = null; }));
async function hacerMedida() {
  const ahora = await huella(); if ((await q(`SELECT mercados->>'huella' AS h FROM tendencia_pesos WHERE deporte = $1`, [CLAVE])).rows[0]?.h === ahora) return null;
  const { stdout } = await promisify(execFile)(process.execPath, ['--max-old-space-size=900', AQUI, ahora], { env: process.env, timeout: 600000, maxBuffer: 1 << 24 }); return JSON.parse(stdout.trim().split('\n').at(-1));
}

// ───────── las bajas ─────────
// Las competiciones que salen de ESPN llevan las suyas (futbol-bajas.mjs). En las demás, la lista de la fuente trae, de cada partido de un día, los que no juegan ('Missing Fixture': lesionados y sancionados) y los que son duda. Una petición por día, y como mucho una cada hora.
const HORA = 3600000; const pedidas = new Map();
export const filasBajas = (respuesta) => [...new Map((respuesta ?? []).filter((x) => x.player?.id > 0 && x.team?.id > 0 && x.fixture?.id > 0).map((x) => [`${x.fixture.id}|${x.player.id}`, { partido: x.fixture.id, jugador: x.player.id, equipo: x.team.id, fuera: x.player.type === 'Missing Fixture', motivo: x.player.reason ?? null }])).values()];
// Devuelve los partidos en los que ha cambiado algo.
export async function sincronizarBajas(ids) {
  const { rows: dias } = await q(`SELECT DISTINCT to_char(inicio AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS dia FROM fut_partidos WHERE id = ANY($1) AND competicion_id <> ALL($2) ORDER BY 1`, [ids, [...DE_ESPN]]); const cambian = new Set();
  for (const { dia } of dias) {
    if (Date.now() - (pedidas.get(dia) ?? 0) < HORA * 0.9) continue; const filas = filasBajas((await fApi(`/injuries?date=${dia}`)).response); pedidas.set(dia, Date.now());
    const { rows } = await q(`WITH x AS (SELECT * FROM jsonb_to_recordset($2::jsonb) AS x(partido int, jugador int, equipo int, fuera boolean, motivo text)),
        quita AS (DELETE FROM fut_bajas b WHERE b.fecha = $1::date AND NOT EXISTS (SELECT 1 FROM fut_partidos p WHERE p.id = b.partido_id AND p.competicion_id = ANY($3)) AND NOT EXISTS (SELECT 1 FROM x WHERE x.partido = b.partido_id AND x.jugador = b.jugador_id) RETURNING partido_id),
        pone AS (INSERT INTO fut_bajas AS b (partido_id, jugador_id, equipo_id, fuera, motivo, fecha) SELECT partido, jugador, equipo, fuera, motivo, $1::date FROM x WHERE NOT EXISTS (SELECT 1 FROM fut_partidos p WHERE p.id = x.partido AND p.competicion_id = ANY($3)) ON CONFLICT (partido_id, jugador_id) DO UPDATE SET fuera = EXCLUDED.fuera, motivo = EXCLUDED.motivo, equipo_id = EXCLUDED.equipo_id, fecha = EXCLUDED.fecha WHERE b.fuera <> EXCLUDED.fuera RETURNING partido_id)
      SELECT partido_id FROM quita UNION SELECT partido_id FROM pone`, [dia, JSON.stringify(filas), [...DE_ESPN]]);
    for (const r of rows) cambian.add(r.partido_id);
  }
  return cambian;
}
// Quiénes faltan en cada equipo de un partido: [Set del local, Set del visitante], o null si no hay lista de ese partido (entonces no se cuenta ninguna baja). plantillas: las de los dos; suyas: las filas de ese partido; antes: las de los últimos partidos de los dos equipos. hayLista: si se sabe quién falta, aunque no falte nadie. convocados: Map jugador → si es titular, con la alineación oficial; entonces faltan todos los que no están.
export function faltanFutbol(equipos, plantillas, suyas, antes, { hayLista = suyas.length > 0, convocados = null } = {}) {
  if (convocados) return plantillas.map((l) => new Set(l.map((j) => j.id).filter((id) => !convocados.has(id)))); if (!hayLista) return null; const lista = suyas.map((b) => ({ id: b.jugador_id, equipo: b.equipo_id, nombre: '', fuera: b.fuera })); const fuera = lista.filter((b) => b.fuera); const no = new Set(fuera.map((b) => b.id));
  const vuelven = [...lista.filter((b) => !b.fuera), ...antes.filter((b) => b.fuera && !no.has(b.jugador_id)).map((b) => ({ id: b.jugador_id, equipo: b.equipo_id, nombre: '' }))]; return equipos.map((e, l) => faltanHoy(plantillas[l], e, { fuera, vuelven }));
}

// Los pesos de los equipos, siempre del cálculo de ahora: si no los hay, se miden antes. null si aún no hay partidos bastantes.
async function pesosEquipos() {
  const leer = async () => { const m = (await q('SELECT mercados FROM tendencia_pesos WHERE deporte = $1', [CLAVE])).rows[0]?.mercados; return m?.huella?.startsWith(`${CALCULO}|`) ? m : null; }; const m = await leer(); if (m) return m; await medirFutbol(); return leer();
}

// Lo que se espera en cada partido: Map partido → { lados: [del local, del visitante] (pronosticarFutbol), fuera: Set de los jugadores que no juegan, convocados }. Vacío si aún no se ha medido. partidos: PARTIDOS_POR_JUGAR; ligaDe: ligasLocales().
const ANTES = 21; // días en los que se mira quién estaba de baja, para saber quién vuelve
export async function pronosticosFutbol(partidos, ligaDe) {
  const pesos = await pesosEquipos(); if (!pesos) return new Map(); const equipos = [...new Set(partidos.flatMap((p) => [p.local_id, p.visitante_id]))];
  const [{ rows }, { rows: bajas }, { rows: oficiales }] = await Promise.all([q('SELECT competicion_id, temporada, equipo_id, datos FROM fut_equipo_hoy WHERE equipo_id = ANY($1) ORDER BY temporada DESC', [equipos]), q(`SELECT partido_id, jugador_id, equipo_id, fuera, fecha FROM fut_bajas WHERE equipo_id = ANY($1) AND fecha > current_date - ${ANTES}`, [equipos]), q('SELECT partido_id, jugador_id, titular FROM fut_alineaciones WHERE partido_id = ANY($1)', [partidos.map((p) => p.id)])]); const deAlineacion = Map.groupBy(oficiales, (a) => a.partido_id);
  const de = Map.groupBy(rows, (r) => r.equipo_id); const suya = (p, e) => { const l = de.get(e) ?? []; return (l.find((r) => r.competicion_id === p.competicion_id && r.temporada === p.temporada) ?? l.find((r) => r.competicion_id === ligaDe.get(e)))?.datos ?? null; };
  return new Map(partidos.map((p) => { const es = [p.local_id, p.visitante_id]; const datos = es.map((e) => suya(p, e)); const suyas = bajas.filter((b) => b.partido_id === p.id); const antes = bajas.filter((b) => b.partido_id !== p.id && es.includes(b.equipo_id));
    const convocados = deAlineacion.has(p.id) ? new Map(deAlineacion.get(p.id).map((a) => [a.jugador_id, a.titular])) : null; const fuera = faltanFutbol(es, datos.map((d) => d?.plantilla ?? []), suyas, antes, { hayLista: suyas.length > 0 || DE_ESPN.has(p.competicion_id), convocados });
    return [p.id, { lados: pronosticarFutbol(pesos, { comp: p.competicion_id, temporada: p.temporada, equipos: datos, fuera }), fuera: new Set(suyas.filter((b) => b.fuera).map((b) => b.jugador_id)), convocados }]; }));
}
// Los pesos de los jugadores (ajustarJugadores), o null si aún no se han medido con el cálculo de ahora.
export const pesosJugadores = async () => { const m = (await q('SELECT mercados FROM tendencia_pesos WHERE deporte = $1', [CLAVE_JUGADORES])).rows[0]?.mercados; return m?.calculo === CALCULO ? m : null; };
if (process.argv[1] === AQUI) {
  try { console.log(JSON.stringify(await medir(process.argv[2]))); await pool.end(); process.exit(0); } catch (e) { console.error(e.message); process.exit(1); }
}
