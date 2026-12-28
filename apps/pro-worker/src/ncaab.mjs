import { LADOS, LADOS_CAJA, pool, q } from './db.mjs';
import { getJson } from './http.mjs';
import {
  ESPN_NCAAB, TEMPORADA_NCAAB, APISPORTS_LIGA_NCAAB, TEMPORADA_API_SPORTS,
} from './config.mjs';
import { guardarCajas } from './equipos.mjs';
import { estadisticasPorCuarto, estadoPartido, fechasET, parsearCaja, parsearEquipos } from './sync.mjs';
import { apiSportsGet, descargarCasas, guardarCuotas } from './odds.mjs';
import { generarEquipos } from './equipos-picks.mjs';
import { anularPartido, liquidarPartido } from './picks.mjs';
import { handicapBaloncesto } from './casa.mjs';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const entero = (v) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : 0;
};

// ───────── calendario (ESPN, solo División I: grupo 50) ─────────
export async function sincronizarNcaab(desde, hasta) {
  let partidos = 0;
  for (const dia of fechasET(desde, hasta)) {
    const sb = await getJson(`${ESPN_NCAAB}/scoreboard?dates=${dia.replaceAll('-', '')}&limit=400&groups=50`);
    for (const ev of sb.events || []) {
      if (![2, 3].includes(ev.season?.type)) continue; // temporada regular y postemporada
      const comp = ev.competitions?.[0];
      const local = comp?.competitors?.find((c) => c.homeAway === 'home');
      const visita = comp?.competitors?.find((c) => c.homeAway === 'away');
      if (!local?.team?.id || !visita?.team?.id) continue;
      for (const c of [local, visita]) {
        await q(
          `INSERT INTO ncaab_equipos (id, nombre, abreviatura, logo, color, color_alt, ubicacion, corto) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
           ON CONFLICT (id) DO UPDATE SET nombre = EXCLUDED.nombre, abreviatura = EXCLUDED.abreviatura,
             ubicacion = EXCLUDED.ubicacion, corto = EXCLUDED.corto,
             logo = COALESCE(EXCLUDED.logo, ncaab_equipos.logo), color = COALESCE(EXCLUDED.color, ncaab_equipos.color),
             color_alt = COALESCE(EXCLUDED.color_alt, ncaab_equipos.color_alt)`,
          [Number(c.team.id), c.team.displayName, c.team.abbreviation || c.team.shortDisplayName || String(c.team.id),
            c.team.logo || null, c.team.color ? `#${c.team.color}` : null, c.team.alternateColor ? `#${c.team.alternateColor}` : null,
            c.team.location || null, c.team.shortDisplayName || null],
        );
      }
      await q(
        `INSERT INTO ncaab_partidos (id, temporada, inicio, estado, local_id, visitante_id, neutral) VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (id) DO UPDATE SET inicio = EXCLUDED.inicio, neutral = EXCLUDED.neutral, ${LADOS('ncaab_partidos')},
           estado = CASE WHEN ncaab_partidos.estado = 'final' THEN 'final' ELSE EXCLUDED.estado END, actualizado_en = now()`,
        [Number(ev.id), TEMPORADA_NCAAB, ev.date, estadoPartido(ev.status), Number(local.team.id), Number(visita.team.id), !!comp.neutralSite],
      );
      partidos++;
    }
  }
  return partidos;
}

// Lo de cada jugador en cada mitad, de la jugada a jugada. Solo los jugadores de la caja del partido, que tiene que estar ya guardada.
export async function guardarMitades(cliente, id, jugadas) {
  const filas = estadisticasPorCuarto(jugadas); if (!filas.length) return 0;
  return (await cliente.query(`INSERT INTO ncaab_jugador_cuarto (partido_id, jugador_id, periodo, pts, reb, ast, stl, blk, tpm)
    SELECT $1, x.jugador_id, x.periodo, x.pts, x.reb, x.ast, x.stl, x.blk, x.tpm FROM jsonb_to_recordset($2::jsonb) AS x(jugador_id int, periodo int, pts int, reb int, ast int, stl int, blk int, tpm int)
    JOIN ncaab_jugador_partido jp ON jp.partido_id = $1 AND jp.jugador_id = x.jugador_id
    ON CONFLICT (partido_id, jugador_id, periodo) DO UPDATE SET pts = EXCLUDED.pts, reb = EXCLUDED.reb, ast = EXCLUDED.ast, stl = EXCLUDED.stl, blk = EXCLUDED.blk, tpm = EXCLUDED.tpm`, [id, JSON.stringify(filas)])).rowCount;
}

// ───────── procesar un partido (en vivo o final): marcador, periodos y caja de puntuación ─────────
export async function procesarNcaab(id, doc = null) {
  const sm = doc ?? await getJson(`${ESPN_NCAAB}/summary?event=${id}`);
  const comp = sm.header?.competitions?.[0];
  if (!comp) throw new Error(`Partido ${id} sin cabecera`);
  const estado = estadoPartido(comp.status);
  const local = comp.competitors.find((c) => c.homeAway === 'home');
  const visita = comp.competitors.find((c) => c.homeAway === 'away');
  const cliente = await pool.connect();
  let paso = false;
  try {
    await cliente.query('BEGIN');
    const previo = (await cliente.query('SELECT estado FROM ncaab_partidos WHERE id=$1 FOR UPDATE', [id])).rows[0]?.estado;
    if (!previo) throw new Error(`Partido ${id} no está en ncaab_partidos`);
    if (previo === 'final' && estado === 'final') {
      const conCaja = (await cliente.query('SELECT 1 FROM ncaab_jugador_partido WHERE partido_id=$1 LIMIT 1', [id])).rowCount > 0;
      const conPeriodos = (await cliente.query('SELECT 1 FROM ncaab_partido_cuartos WHERE partido_id=$1 LIMIT 1', [id])).rowCount > 0;
      if (conCaja && conPeriodos) {
        await cliente.query('ROLLBACK');
        return { id, estado, sinCambios: true };
      }
    }
    const nuevo = estado === 'programado' ? previo : estado;
    await cliente.query(
      `UPDATE ncaab_partidos SET estado=$2, periodo=$3, reloj=$4, puntos_local=$5, puntos_visitante=$6, ${LADOS_CAJA('ncaab_equipos', 7)},
         actualizado_en=now(), finalizado_en = CASE WHEN $2='final' THEN COALESCE(finalizado_en, now()) ELSE finalizado_en END
       WHERE id=$1`,
      [id, nuevo, comp.status?.period ?? null, comp.status?.displayClock ?? null,
        local.score === undefined ? null : entero(local.score), visita.score === undefined ? null : entero(visita.score), Number(local.team.id), Number(visita.team.id)],
    );
    for (const c of [local, visita]) {
      const ls = c.linescores || [];
      for (let i = 0; i < ls.length; i++) {
        await cliente.query(
          `INSERT INTO ncaab_partido_cuartos (partido_id, equipo_id, periodo, puntos) VALUES ($1,$2,$3,$4)
           ON CONFLICT (partido_id, equipo_id, periodo) DO UPDATE SET puntos = EXCLUDED.puntos`,
          [id, Number(c.team.id), i + 1, entero(ls[i].displayValue ?? ls[i].value)],
        );
      }
    }
    for (const f of parsearCaja(sm)) {
      await cliente.query(
        `INSERT INTO ncaab_jugadores (id, nombre, equipo_id) VALUES ($1,$2,$3)
         ON CONFLICT (id) DO UPDATE SET nombre = EXCLUDED.nombre, equipo_id = EXCLUDED.equipo_id`,
        [f.jugador_id, f.nombre, f.equipo_id],
      );
      await cliente.query(
        `INSERT INTO ncaab_jugador_partido (partido_id, jugador_id, equipo_id, jugo, titular, minutos, pts, reb, ast, stl, blk,
           tpm, tpa, fgm, fga, ftm, fta, tov, pf, oreb, dreb, motivo_no_juega, actualizado_en)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22, now())
         ON CONFLICT (partido_id, jugador_id) DO UPDATE SET
           equipo_id=EXCLUDED.equipo_id, jugo=EXCLUDED.jugo, titular=EXCLUDED.titular, minutos=EXCLUDED.minutos,
           pts=EXCLUDED.pts, reb=EXCLUDED.reb, ast=EXCLUDED.ast, stl=EXCLUDED.stl, blk=EXCLUDED.blk,
           tpm=EXCLUDED.tpm, tpa=EXCLUDED.tpa, fgm=EXCLUDED.fgm, fga=EXCLUDED.fga, ftm=EXCLUDED.ftm, fta=EXCLUDED.fta,
           tov=EXCLUDED.tov, pf=EXCLUDED.pf, oreb=EXCLUDED.oreb, dreb=EXCLUDED.dreb,
           motivo_no_juega=EXCLUDED.motivo_no_juega, actualizado_en=now()`,
        [id, f.jugador_id, f.equipo_id, f.jugo, f.titular, f.minutos, f.pts, f.reb, f.ast, f.stl, f.blk,
          f.tpm, f.tpa, f.fgm, f.fga, f.ftm, f.fta, f.tov, f.pf, f.oreb, f.dreb, f.motivo],
      );
    }
    await guardarMitades(cliente, id, sm.plays); if (estado === 'final') await guardarCajas(cliente, 'ncaab', parsearEquipos(sm, id));
    await cliente.query('COMMIT');
    paso = true;
  } catch (e) {
    await cliente.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    cliente.release();
  }
  if (paso && estado === 'final') await liquidarPartido(id, 'ncaab');
  if (paso && estado === 'aplazado') await anularPartido(id, 'ncaab');
  return { id, estado };
}

// ───────── emparejar ESPN con API-Sports (Bet365) ─────────
// Nombres de la casa (API-Sports) que no coinciden con los de ESPN. Clave: nombre de la casa normalizado; valor: nombre ESPN normalizado.
// Un partido sin emparejar queda sin picks y se anota en el resumen de la captura: ahí se ve qué alias falta.
const ALIAS_CASA = {
  ualr: 'little rock', 'liu sharks': 'long island', 'louisiana monroe': 'ul monroe', 'lincoln university ca': 'lincoln ca', 'miami ohio': 'miami oh', citadel: 'the citadel', 'saint josephs hawks': 'saint joseph s',
  'nc wilmington': 'unc wilmington', tarleton: 'tarleton state', 'md east shore': 'maryland eastern shore', ipfw: 'purdue fort wayne',
  umkc: 'kansas city', 'nc greensboro': 'unc greensboro', 'east tennessee st': 'east tennessee state', 'appalachian state': 'app state',
  'louisiana lafayette': 'louisiana', 'queens royals': 'queens university', 'albany great danes': 'ualbany',
  'mcneese state': 'mcneese', 'northwestern st': 'northwestern state', 'new orleans': 'lsu new orleans', 'nicholls state': 'nicholls',
  utrgv: 'ut rio grande valley', 'sam houston st': 'sam houston', 'montreat college': 'montreat', seattle: 'seattle u',
  'st john s n y': 'st john s', 'csu bakersfield': 'cal state bakersfield', 'cs northridge': 'cal state northridge', 'brigham young': 'byu',
  'bryant university': 'bryant', 'central connecticut state': 'central connecticut', bethany: 'bethany wv', 'north dakota st': 'north dakota state', 'st louis billikens': 'saint louis',
  'southern univ': 'southern', 'middle tenn st': 'middle tennessee', 'cs fullerton': 'cal state fullerton', 'nebraska o': 'omaha', hawaii: 'hawai i',
  'grambling st': 'grambling', 'usc upstate': 'south carolina upstate', 'miami fl': 'miami', 'illinois chi': 'uic', detroit: 'detroit mercy', 'wisc milwaukee': 'milwaukee', 'wisc green bay': 'green bay',
  'south carolina st': 'south carolina state', 'south dakota st': 'south dakota state', 'utah valley state': 'utah valley', 'st peters': 'saint peter s', 'n carolina central': 'north carolina central',
  'n carolina a and t': 'north carolina a and t', 'st marys ca': 'saint mary s', 'east washington': 'eastern washington', 'st thomas minn': 'st thomas',
};
export const normalizar = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
export const nombresEspn = (e) => new Set([e.nombre, e.location, e.corto].map(normalizar).filter(Boolean));
const nombreCasa = (s) => { const n = normalizar(s); return ALIAS_CASA[n] || n; };

// Devuelve { api, invertido } o null. invertido = el local de la casa es el visitante de ESPN.
export function emparejar(partido, juegosApi) {
  const lejos = (g) => (partido.inicio && g.timestamp ? Math.abs(g.timestamp * 1000 - new Date(partido.inicio).getTime()) : 0);
  for (const g of [...juegosApi].sort((a, b) => lejos(a) - lejos(b))) {
    // El horario debe coincidir: evita emparejar dos partidos distintos de los mismos equipos (en béisbol a veces juegan dos el mismo día: vale el más cercano).
    if (lejos(g) > 3 * 3600000) continue;
    const h = nombreCasa(g.teams.home.name); const a = nombreCasa(g.teams.away.name);
    if (nombresEspn(partido.local).has(h) && nombresEspn(partido.visitante).has(a)) return { api: g, invertido: false };
    if (nombresEspn(partido.local).has(a) && nombresEspn(partido.visitante).has(h)) return { api: g, invertido: true };
  }
  return null;
}

async function juegosApiSports(inicios) {
  const dias = new Set();
  for (const i of inicios) for (const d of [-1, 0, 1]) dias.add(new Date(new Date(i).getTime() + d * 86400000).toISOString().slice(0, 10));
  const juegos = new Map();
  for (const d of dias) {
    const r = await apiSportsGet(`/games?league=${APISPORTS_LIGA_NCAAB}&season=${TEMPORADA_API_SPORTS}&date=${d}`);
    for (const g of r.response || []) juegos.set(g.id, g);
  }
  return [...juegos.values()];
}

// Los picks de jugadores van en un proceso aparte: son muchos jugadores y no deben parar el resto del worker.
const generarJugadores = async (ids) => JSON.parse((await promisify(execFile)('nice', ['-n', '10', process.execPath, fileURLToPath(new URL('./ncaab-generar.mjs', import.meta.url)), ...ids.map(String)], { timeout: 1800000 })).stdout.trim()).creadas;

// ───────── captura de cuotas y recomendaciones (turnos.mjs), igual que la NBA ─────────
// soloPendientes: solo lo que aún no tiene cuota. Lo que ya la tenía no se toca. El partido que la casa no da va sin cuotas.
export async function capturaNcaab({ hasta, soloPendientes = false }) {
  const { rows: partidos } = await q(
    `SELECT p.id, p.inicio, p.api_sports_id, p.odds_local_id, p.local_id, p.visitante_id,
            el.nombre AS l_nombre, el.ubicacion AS l_ubic, el.corto AS l_corto,
            ev.nombre AS v_nombre, ev.ubicacion AS v_ubic, ev.corto AS v_corto
     FROM ncaab_partidos p JOIN ncaab_equipos el ON el.id = p.local_id JOIN ncaab_equipos ev ON ev.id = p.visitante_id
     WHERE p.estado = 'programado' AND p.inicio >= now() AND p.inicio < $1 ORDER BY p.inicio`, [hasta]);
  const ids = partidos.map((p) => p.id); const otras = new Map();
  const resumen = { partidos: partidos.length, emparejados: 0, sinEmparejar: [], bet365: 0, casas: 0, recomendacionesEquipo: 0, recomendaciones: 0, errores: [] };
  if (!partidos.length) return resumen;
  let juegos = [];
  if (partidos.some((p) => !p.api_sports_id)) try { juegos = await juegosApiSports(partidos.filter((p) => !p.api_sports_id).map((p) => p.inicio)); } catch (e) { resumen.errores.push(`API-Sports juegos: ${e.message}`); }
  for (const p of partidos) {
    try {
      let apiId = p.api_sports_id; let invertido = p.odds_local_id !== null && p.odds_local_id !== p.local_id;
      if (!apiId) {
        const m = emparejar({ inicio: p.inicio, local: { nombre: p.l_nombre, location: p.l_ubic, corto: p.l_corto }, visitante: { nombre: p.v_nombre, location: p.v_ubic, corto: p.v_corto } }, juegos);
        if (!m) { resumen.sinEmparejar.push(`${p.v_nombre} @ ${p.l_nombre}`); continue; }
        apiId = m.api.id; invertido = !!m.invertido;
        await q('UPDATE ncaab_partidos SET api_sports_id=$2, odds_local_id=$3, odds_visitante_id=$4 WHERE id=$1',
          [p.id, apiId, m.invertido ? p.visitante_id : p.local_id, m.invertido ? p.local_id : p.visitante_id]);
      }
      resumen.emparejados++;
      const casas = await descargarCasas(apiId); resumen.casas += casas.length; otras.set(p.id, casas.filter((c) => c.fuente !== 'bet365'));
      await handicapBaloncesto('ncaab', p.id, casas, invertido);
      resumen.bet365 += await guardarCuotas('bet365', p.id, casas.find((c) => c.fuente === 'bet365')?.filas ?? [], soloPendientes ? 'comprobador' : 'captura', 'ncaab_cuotas');
    } catch (e) { resumen.errores.push(`NCAAB ${p.id}: ${e.message}`); }
  }
  try { resumen.recomendacionesEquipo = await generarEquipos(ids, 'ncaab', { otras }); } catch (e) { resumen.errores.push(`Equipos NCAAB: ${e.message}`); }
  try { resumen.recomendaciones = await generarJugadores(ids); } catch (e) { resumen.errores.push(`Jugadores NCAAB: ${e.message}`); }
  return resumen;
}
