// Deportes de ESPN (espn-deportes.mjs): calendario, marcador, estadísticas de jugadores, cuotas, recomendaciones y liquidación. Temporada regular (en NCAAF, también los bowls).
import { LADOS, LADOS_CAJA, pool, q } from './db.mjs';
import { getJson } from './http.mjs';
import { estadoPartido, fechaET, fechasET } from './sync.mjs';
import { BET365_AMERICANO, FUENTE } from './cuotas-espn.mjs';
import { emparejar } from './ncaab.mjs';
import { guardarHandicap, handicapAmericano } from './casa.mjs';
import { conOU, guardarLineasCasa, lineasBet365, lineasCasa, lineasDK } from './ou.mjs';
import { DEPORTES_ESPN, filasCuotasBet365, filasCuotasEspn, lineasEspn, resultadoEspn } from './espn-deportes.mjs';
import { casasDe, ofertasEquipoEspn } from './equipos-cuotas.mjs';
import { CON_LISTA, bajasDe, generarEquipos } from './equipos-picks.mjs';
import { CALCULO } from './cruces.mjs';
import { JUGADORES, hoyJugadores } from './jugadores-datos.mjs';
import { anularEquipo, liquidarEquipo, totalesDe } from './equipos.mjs';
import { MODELOS, cambios } from './tendencia.mjs';
import { EQUIPOS } from './equipos-calculo.mjs';
import { ultimosPartidos } from './nba-datos.mjs';
import { descargarBajas } from './picks.mjs';

const WEB = (d) => `https://site.web.api.espn.com/apis/site/v2/sports/${DEPORTES_ESPN[d].web}`;
const entero = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : 0; };
const DIA = 86400000;

// ───────── calendario ─────────
// Béisbol: el lanzador que va a abrir en cada equipo, cuando se anuncia. NHL: el portero que va a salir.
const ANUNCIADO = { mlb: 'probableStartingPitcher', ncaabe: 'probableStartingPitcher', nhl: 'probableStartingGoalie' };
const abridorDe = (c, que) => { const a = c.probables?.find((x) => x.name === que)?.athlete; return Number(a?.id) > 0 ? { id: Number(a.id), nombre: a.displayName } : null; };
export async function calendarioDia(deporte, fecha) {
  const sb = await getJson(`${WEB(deporte)}/scoreboard?dates=${fecha.replaceAll('-', '')}&limit=300${DEPORTES_ESPN[deporte].grupo ? `&groups=${DEPORTES_ESPN[deporte].grupo}` : ''}`); let n = 0;
  for (const ev of sb.events || []) {
    const comp = ev.competitions?.[0]; if (!DEPORTES_ESPN[deporte].tipos.includes(ev.season?.type) || comp?.type?.abbreviation === 'ALLSTAR') continue; // el de las estrellas viene como uno más de la temporada
    const l = comp?.competitors?.find((c) => c.homeAway === 'home'); const v = comp?.competitors?.find((c) => c.homeAway === 'away');
    if (!(Number(l?.team?.id) > 0) || !(Number(v?.team?.id) > 0)) continue;
    for (const { team: t } of [l, v]) {
      await q(`INSERT INTO dep_equipos (deporte, id, nombre, abreviatura, logo, color, color_alt, ubicacion, corto) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
               ON CONFLICT (deporte, id) DO UPDATE SET nombre = EXCLUDED.nombre, abreviatura = EXCLUDED.abreviatura, logo = COALESCE(EXCLUDED.logo, dep_equipos.logo)`,
      [deporte, Number(t.id), t.displayName, t.abbreviation, t.logo || null, t.color ? `#${t.color}` : null, t.alternateColor ? `#${t.alternateColor}` : null, t.location || null, t.shortDisplayName || null]);
    }
    const abridores = ANUNCIADO[deporte] ? [l, v].map((x) => abridorDe(x, ANUNCIADO[deporte])) : [];
    await q(`INSERT INTO dep_partidos (deporte, id, temporada, inicio, estado, local_id, visitante_id, neutral, abridores) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
             ON CONFLICT (deporte, id) DO UPDATE SET inicio = EXCLUDED.inicio, neutral = EXCLUDED.neutral, abridores = CASE WHEN EXCLUDED.estado = 'programado' THEN EXCLUDED.abridores ELSE COALESCE(EXCLUDED.abridores, dep_partidos.abridores) END, ${LADOS('dep_partidos')}, casa_id = CASE WHEN dep_partidos.local_id = EXCLUDED.local_id THEN dep_partidos.casa_id END, estado = CASE WHEN dep_partidos.estado = 'final' THEN 'final' ELSE EXCLUDED.estado END`,
    [deporte, Number(ev.id), ev.season.year, ev.date, estadoPartido(ev.status), Number(l.team.id), Number(v.team.id), !!comp.neutralSite, abridores.some(Boolean) ? JSON.stringify(abridores) : null]);
    n++;
  }
  return n;
}

// La primera vez de cada temporada la carga desde su inicio; después, de 3 días atrás a 14 adelante.
export async function calendarioEspn(deporte) {
  const ahora = Date.now(); let desde = fechaET(new Date(ahora - 3 * DIA)); const hasta = fechaET(new Date(ahora + 14 * DIA));
  const s = (await getJson(`${WEB(deporte)}/scoreboard?limit=1`)).leagues?.[0]?.season; const clave = `temporada-${deporte}:${s?.year}`;
  const enCurso = s && new Date(s.startDate) < ahora && new Date(s.endDate) > ahora; const cargada = !enCurso || (await q('SELECT 1 FROM tareas WHERE clave = $1', [clave])).rowCount > 0;
  if (!cargada) desde = fechaET(new Date(s.startDate));
  let n = 0; for (const f of fechasET(desde, hasta)) n += await calendarioDia(deporte, f);
  if (!cargada) await q('INSERT INTO tareas (clave, detalle) VALUES ($1, $2) ON CONFLICT DO NOTHING', [clave, JSON.stringify({ desde, partidos: n })]);
  return n;
}

// Fútbol americano: quién jugó, quién fue titular y el pase completado más largo de cada lanzador, que no vienen en la caja.
async function extrasAmericano(deporte, id, sm, equipos) {
  const base = `https://sports.core.api.espn.com/v2/sports/${DEPORTES_ESPN[deporte].core}/events/${id}/competitions/${id}/competitors`; const plantilla = []; const pases = new Map();
  for (const eq of equipos) {
    const r = await getJson(`${base}/${eq}/roster?limit=200`, { permite404: true });
    for (const e of r?.entries || []) plantilla.push({ id: Number(e.playerId), nombre: e.displayName, equipo_id: eq, jugo: !!e.valid && !e.didNotPlay, titular: !!e.starter, posicion: Number(String(e.position?.$ref).match(/positions\/(\d+)/)?.[1]) || null });
    const caja = (sm.boxscore?.players || []).find((p) => Number(p.team.id) === eq)?.statistics?.find((b) => b.name === 'passing');
    for (const a of caja?.athletes || []) {
      const t = await getJson(`${base}/${eq}/roster/${a.athlete.id}/statistics/0`, { permite404: true });
      const largo = t?.splits?.categories?.find((c) => c.name === 'passing')?.stats.find((x) => x.name === 'longPassing')?.value; if (Number.isFinite(largo)) pases.set(Number(a.athlete.id), Math.round(largo));
    }
  }
  return { plantilla, pases };
}

// ───────── un partido (en vivo o terminado) ─────────
export async function procesarEspn(deporte, id, doc = null) {
  const sm = doc ?? await getJson(`${WEB(deporte)}/summary?event=${id}`); const comp = sm.header?.competitions?.[0]; if (!comp) throw new Error(`partido ${id} sin cabecera`);
  const estado = estadoPartido(comp.status);
  const l = comp.competitors.find((c) => c.homeAway === 'home'); const v = comp.competitors.find((c) => c.homeAway === 'away');
  const filas = DEPORTES_ESPN[deporte].caja(sm, estado === 'final' && DEPORTES_ESPN[deporte].casa === 'bet365' ? await extrasAmericano(deporte, id, sm, [Number(l.team.id), Number(v.team.id)]) : null);
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const previo = (await cliente.query('SELECT estado, con_caja FROM dep_partidos WHERE deporte=$1 AND id=$2 FOR UPDATE', [deporte, id])).rows[0];
    if (!previo) throw new Error(`partido ${id} no está en la base`);
    if (!(previo.estado === 'final' && previo.con_caja)) {
      await cliente.query(
        `UPDATE dep_partidos SET estado=$3, periodo=$4, reloj=$5, puntos_local=$6, puntos_visitante=$7, ${LADOS_CAJA('dep_equipos', 9, 'deporte = $1 AND ')}, con_caja=$8, finalizado_en = CASE WHEN $3='final' THEN COALESCE(finalizado_en, now()) END WHERE deporte=$1 AND id=$2`,
        [deporte, id, estado === 'programado' ? previo.estado : estado, comp.status?.period ?? null, comp.status?.displayClock ?? null,
          l.score === undefined ? null : entero(l.score), v.score === undefined ? null : entero(v.score), estado === 'final' && (filas.length > 0 || !!DEPORTES_ESPN[deporte].sinJugadores || !!DEPORTES_ESPN[deporte].deFichero), Number(l.team.id), Number(v.team.id)]);
      for (const c of [l, v]) for (const [i, x] of (c.linescores || []).entries()) {
        await cliente.query(`INSERT INTO dep_partido_periodos VALUES ($1,$2,$3,$4,$5) ON CONFLICT (deporte, partido_id, equipo_id, periodo) DO UPDATE SET puntos = EXCLUDED.puntos`, [deporte, id, Number(c.team.id), i + 1, entero(x.displayValue ?? x.value)]);
      }
      for (const f of filas) {
        await cliente.query(`INSERT INTO dep_jugadores VALUES ($1,$2,$3,$4) ON CONFLICT (deporte, id) DO UPDATE SET equipo_id = EXCLUDED.equipo_id${f.corto ? '' : ', nombre = EXCLUDED.nombre'}`, [deporte, f.jugador_id, f.nombre, f.equipo_id]);
        await cliente.query(`INSERT INTO dep_jugador_partido VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (deporte, partido_id, jugador_id) DO UPDATE SET equipo_id = EXCLUDED.equipo_id, titular = EXCLUDED.titular, stats = EXCLUDED.stats`,
          [deporte, id, f.jugador_id, f.equipo_id, f.titular, JSON.stringify(f.stats)]);
      }
    }
    await cliente.query('COMMIT');
  } catch (e) { await cliente.query('ROLLBACK').catch(() => {}); throw e; } finally { cliente.release(); }
  if (estado === 'final' && filas.length) await liquidarEspn(deporte, id);
  if (estado === 'final' && EQUIPOS[deporte]) await liquidarEquipo(id, deporte);
  if (estado === 'aplazado') { await q("UPDATE dep_recomendaciones SET estado='anulada', liquidada_en=now() WHERE deporte=$1 AND partido_id=$2 AND estado='activa'", [deporte, id]); if (EQUIPOS[deporte]) await anularEquipo(id, deporte); }
  return estado;
}

async function liquidarEspn(deporte, id) {
  const { rows } = await q(`SELECT r.id, r.mercado, r.escalon AS linea, jp.stats FROM dep_recomendaciones r LEFT JOIN dep_jugador_partido jp ON jp.deporte = r.deporte AND jp.partido_id = r.partido_id AND jp.jugador_id = r.jugador_id
                            WHERE r.deporte = $1 AND r.partido_id = $2 AND r.estado = 'activa'`, [deporte, id]);
  for (const r of rows) { const x = resultadoEspn(deporte, r, r.stats); await q(`UPDATE dep_recomendaciones SET estado=$2, valor_real=$3, liquidada_en=now() WHERE id=$1 AND estado='activa'`, [r.id, x.estado, x.valor]); }
}

// Partidos terminados con líneas sin resolver porque lo que les faltaba (entradas y jugadores) llegó después. Las que siguen sin datos a los 7 días se anulan.
export async function liquidarPendientesEspn(deporte) {
  const { rows } = await q(`SELECT p.id, p.inicio < now() - interval '7 days' AS viejo, EXISTS (SELECT 1 FROM dep_jugador_partido x WHERE x.deporte = p.deporte AND x.partido_id = p.id) AS jugadores FROM dep_partidos p WHERE p.deporte = $1 AND p.estado = 'final' AND (EXISTS (SELECT 1 FROM dep_recomendaciones r WHERE r.deporte = p.deporte AND r.partido_id = p.id AND r.estado = 'activa')
    OR EXISTS (SELECT 1 FROM dep_recomendaciones_equipo r WHERE r.deporte = p.deporte AND r.partido_id = p.id AND r.estado = 'activa'))`, [deporte]);
  for (const p of rows) { if (p.jugadores || p.viejo) await liquidarEspn(deporte, p.id); await liquidarEquipo(p.id, deporte); if (p.viejo) await anularEquipo(p.id, deporte); } return rows.length;
}

// Partidos terminados sin estadísticas guardadas (incluida la carga inicial de la temporada).
export async function backlogEspn(deporte) {
  const { rows } = await q(`SELECT id FROM dep_partidos WHERE deporte = $1 AND ((estado IN ('programado','en_juego') AND inicio < now() - interval '8 hours') OR (estado = 'final' AND NOT con_caja AND inicio > now() - interval '400 days')) ORDER BY inicio`, [deporte]);
  const errores = []; let i = 0; // de 4 en 4: la primera carga son cientos de partidos
  await Promise.all([0, 1, 2, 3].map(async () => { while (i < rows.length) { const p = rows[i++]; try { await procesarEspn(deporte, p.id); } catch (e) { errores.push(`${p.id}: ${e.message}`); } } }));
  return { partidos: rows.length, errores };
}

// ───────── cuotas y recomendaciones (turnos.mjs) ─────────
// soloPendientes: solo se piden las cuotas de los partidos a los que les falta la de algún mercado. Las líneas se rehacen siempre.
export async function capturaEspn(deporte, { hasta, soloPendientes = false }) {
  const c = DEPORTES_ESPN[deporte]; const errores = [];
  const atrasados = await backlogEspn(deporte); errores.push(...atrasados.errores);
  const { rows: partidos } = await q(
    `SELECT p.id, p.temporada, p.inicio, p.casa_id, p.casa_invertida, p.local_id, p.visitante_id, el.nombre AS l_nombre, el.ubicacion AS l_ubic, el.corto AS l_corto, ev.nombre AS v_nombre, ev.ubicacion AS v_ubic, ev.corto AS v_corto,
            (SELECT count(DISTINCT mercado)::int FROM dep_cuotas x WHERE x.deporte = p.deporte AND x.partido_id = p.id) AS mercados, EXISTS (SELECT 1 FROM dep_cuotas_equipo x WHERE x.deporte = p.deporte AND x.partido_id = p.id) AS de_equipo
     FROM dep_partidos p JOIN dep_equipos el ON el.deporte = p.deporte AND el.id = p.local_id JOIN dep_equipos ev ON ev.deporte = p.deporte AND ev.id = p.visitante_id
     WHERE p.deporte = $1 AND p.estado = 'programado' AND p.inicio >= now() AND p.inicio < $2 ORDER BY p.inicio`, [deporte, hasta]);
  // Primero los que menos tienen: las peticiones del día son limitadas y, si se acaban, lo que falte queda para el turno siguiente.
  const van = (c.sinJugadores ? [] : soloPendientes ? partidos.filter((p) => (!c.cuotasEspn && p.mercados < Object.keys(c.mercados).length) || ((FUENTE[deporte] || c.cuotasEspn) && !p.de_equipo)) : [...partidos]).sort((a, b) => a.mercados - b.mercados);
  const r = { partidos: partidos.length, pendientes: van.length, conCuotas: 0, sinEmparejar: [], sinJugador: [], cuotasNuevas: 0, recomendaciones: 0, recomendacionesEquipo: 0, errores }; let conCupo = true;
  for (const [i, p] of van.entries()) {
    try {
      const x = c.cuotasEspn ? { filas: [], lineas: [], equipo: await cuotasEquipoEspn(deporte, p) } : await cuotasDraftKings(deporte, p); // jugadores de NHL y MLB; en fútbol americano, solo la línea de más o menos
      const y = c.cuotasEspn ? x : FUENTE[deporte] && conCupo ? await cuotasApi(deporte, p).catch((e) => { if (!e.sinCupo) throw e; conCupo = false; r.sinCupo = van.length - i; return null; }) : null;
      if (y?.sinPartido) r.sinEmparejar.push(`${p.v_nombre} @ ${p.l_nombre}`);
      const filas = (c.casa === 'bet365' ? y?.filas : x.filas) ?? []; await guardarLineasCasa(deporte, p.id, [...x.lineas, ...(y?.lineas ?? [])]); // si la da Bet365, vale la suya
      r.sinJugador.push(...(y?.sinJugador || [])); if (filas.length || y?.equipo?.length) r.conCuotas++;
      r.cuotasNuevas += (await q(`INSERT INTO dep_cuotas (deporte, partido_id, mercado, jugador_id, linea, cuota) SELECT $1, $2, * FROM unnest($3::text[], $4::int[], $5::int[], $6::numeric[]) ON CONFLICT DO NOTHING`,
        [deporte, p.id, filas.map((f) => f.mercado), filas.map((f) => f.jugador_id), filas.map((f) => f.linea), filas.map((f) => f.cuota)])).rowCount;
      if (y?.equipo?.length) r.cuotasNuevas += (await q(`INSERT INTO dep_cuotas_equipo (deporte, partido_id, casa, mercado, ambito, equipo_id, lado, linea, cuota) SELECT $1, $2, casa, mercado, ambito, equipo_id, lado, linea, cuota
        FROM jsonb_to_recordset($3::jsonb) AS x(casa text, mercado text, ambito text, equipo_id int, lado text, linea numeric, cuota numeric) ON CONFLICT DO NOTHING`, [deporte, p.id, JSON.stringify(y.equipo)])).rowCount;
    } catch (e) { errores.push(`${p.id}: ${e.message}`); }
  }
  if (partidos.length) {
    const ids = partidos.map((p) => p.id);
    if (!c.sinJugadores) try { r.recomendaciones = await generarJugadoresEspn(deporte, ids, CON_BAJAS.has(deporte) ? await descargarBajas(WEB(deporte)) : null); } catch (e) { errores.push(`Jugadores: ${e.message}`); }
    try { r.recomendacionesEquipo = await generarEquipos(ids, deporte); } catch (e) { errores.push(`Equipos: ${e.message}`); }
  }
  return r;
}

// Las cuotas de equipo de DraftKings en ESPN: ganador, hándicap y total del partido. De paso, el hándicap que se enseña en la tarjeta.
async function cuotasEquipoEspn(deporte, p) {
  const o = await getJson(`https://sports.core.api.espn.com/v2/sports/${DEPORTES_ESPN[deporte].core}/events/${p.id}/competitions/${p.id}/odds?lang=en&region=us`, { permite404: true }); const x = (o?.items || []).find((i) => Number(i.provider?.id) === DRAFTKINGS); if (!x) return [];
  if (Number.isFinite(x.spread)) await guardarHandicap(deporte, p.id, x.spread, 'draftkings'); return ofertasEquipoEspn(x).map(({ k, ...f }) => ({ casa: 'draftkings', ...f, equipo_id: k === null ? null : [p.local_id, p.visitante_id][k] }));
}
const DRAFTKINGS = 100;
async function cuotasDraftKings(deporte, p) {
  const base = `https://sports.core.api.espn.com/v2/sports/${DEPORTES_ESPN[deporte].core}/events/${p.id}/competitions/${p.id}/odds/100/propBets?lang=en&region=us&limit=1000`;
  const una = await getJson(`${base}&page=1`, { permite404: true }); if (!una) return { filas: [], lineas: [] };
  const items = [...(una.items || [])]; for (let i = 2; i <= (una.pageCount || 1); i++) items.push(...((await getJson(`${base}&page=${i}`)).items || []));
  return { filas: filasCuotasEspn(deporte, items), lineas: lineasDK(deporte, items) };
}

// API-Sports: las cuotas de equipo de todas las casas y, en fútbol americano, también las de jugador de Bet365. Una petición por partido, y otra por cada día para saber cuáles son.
// El plan de esta fuente solo deja ver ayer, hoy y mañana: antes no se pide.
const DIAS_FUENTE = 1;
async function cuotasApi(deporte, p) {
  const dia = new Date(p.inicio).toISOString().slice(0, 10); if (dia > new Date(Date.now() + DIAS_FUENTE * DIA).toISOString().slice(0, 10)) return null;
  let { casa_id: id, casa_invertida: invertido } = p;
  if (!id) {
    const m = emparejar({ inicio: p.inicio, local: { nombre: p.l_nombre, location: p.l_ubic, corto: p.l_corto }, visitante: { nombre: p.v_nombre, location: p.v_ubic, corto: p.v_corto } }, await FUENTE[deporte].juegos(DEPORTES_ESPN[deporte].liga, [dia]));
    if (!m) return { sinPartido: true }; id = m.api.id; invertido = m.invertido;
    await q('UPDATE dep_partidos SET casa_id = $3, casa_invertida = $4 WHERE deporte = $1 AND id = $2', [deporte, p.id, id, invertido]);
  }
  const casas = await FUENTE[deporte].cuotas(id); const equipos = invertido ? [p.visitante_id, p.local_id] : [p.local_id, p.visitante_id];
  const equipo = casasDe(deporte, casas).flatMap(({ fuente, ofertas }) => ofertas.map(({ k, ...o }) => ({ casa: fuente, ...o, equipo_id: k === null ? null : equipos[k] })));
  if (DEPORTES_ESPN[deporte].casa !== 'bet365') return { equipo }; // hockey y béisbol: las de jugador llegan de DraftKings
  const bets = casas.find((b) => b.id === BET365_AMERICANO)?.bets ?? []; await handicapAmericano(deporte, p.id, bets, invertido);
  const { rows: plantilla } = await q('SELECT id, nombre FROM dep_jugadores WHERE deporte = $1 AND equipo_id = ANY($2)', [deporte, [p.local_id, p.visitante_id]]);
  const lineas = Object.entries(DEPORTES_ESPN[deporte].mercados).filter(([, m]) => !m.fijo).flatMap(([k, m]) => lineasBet365(k, bets.find((b) => b.id === m.id)?.values ?? [], plantilla));
  return { equipo, lineas, ...filasCuotasBet365(deporte, bets, plantilla) };
}

// ───────── líneas de los jugadores (cálculo en espn-deportes.mjs) ─────────
// Como en la NBA: se guarda la línea de cada jugador de los dos equipos, con la cuota de la casa si da esa misma (la primera queda fija).
// bajas: { fuera, duda } o null si no hay lista (sin decirlo, se pide); los que están fuera no llevan líneas ese día. En la NCAAF no la hay: el que faltó al último partido de su equipo no las lleva hasta que vuelva.
// En la MLB muchos bajan a las menores sin salir de la lista, y en la universitaria no hay lista: solo las lleva quien ha jugado alguno de los últimos partidos de su equipo, y las de lanzador, quien va a abrir.
const CON_BAJAS = new Set(['nfl', 'nhl', 'mlb']); const RECIENTES = { mlb: 5, ncaabe: 5 };
let cola = Promise.resolve(); // de una en una: los análisis y la vigilancia de bajas no se pisan
export function generarJugadoresEspn(...args) { const r = cola.then(() => generarFijas(...args)); cola = r.catch(() => {}); return r; }
// Lo que se espera de cada jugador en cada partido que viene, con todos los indicadores de su deporte (jugadores-datos.mjs). null si aún no se ha medido con el cálculo de ahora.
async function esperadoEspn(deporte, bajas) {
  if (!JUGADORES[deporte]) return null; const { rows: [m] } = await q("SELECT mercados FROM tendencia_pesos WHERE deporte = $1 AND mercados->>'calculo' = $2", [`${deporte}-jugadores`, String(CALCULO)]); if (!m) return null;
  const lista = CON_LISTA.has(deporte) ? bajas ?? await descargarBajas(WEB(deporte)) : null; const faltan = lista ? await bajasDe(deporte, lista.lista) : undefined; const hoy = hoyJugadores(deporte, m.mercados); return (p) => hoy({ ...p, bajas: faltan });
}
async function generarFijas(deporte, ids, bajas = undefined) {
  if (bajas === undefined) bajas = CON_BAJAS.has(deporte) ? await descargarBajas(WEB(deporte)) : null;
  const { rows: partidos } = await q(`SELECT id, temporada, inicio, neutral, local_id, visitante_id, abridores FROM dep_partidos WHERE deporte = $1 AND id = ANY($2) AND estado = 'programado'`, [deporte, ids]); if (!partidos.length) return 0;
  const equipos = [...new Set(partidos.flatMap((p) => [p.local_id, p.visitante_id]))]; const temporada = Math.max(...partidos.map((p) => p.temporada)); const suyos = partidos.map((p) => p.id);
  const DE = `FROM dep_jugador_partido jp JOIN dep_partidos p ON p.deporte = jp.deporte AND p.id = jp.partido_id AND p.estado = 'final' AND p.temporada = $2`;
  const [{ rows: jugadores }, { rows: hist }, { rows: delEquipo }, { rows: cuotas }, totales, deCasa] = await Promise.all([
    q('SELECT id, nombre, equipo_id FROM dep_jugadores WHERE deporte = $1 AND equipo_id = ANY($2) ORDER BY id', [deporte, equipos]),
    q(`SELECT jp.jugador_id, jp.partido_id, jp.equipo_id, CASE WHEN jp.equipo_id = p.local_id THEN p.visitante_id ELSE p.local_id END AS rival_id, jp.stats ${DE} JOIN dep_jugadores j ON j.deporte = jp.deporte AND j.id = jp.jugador_id AND j.equipo_id = ANY($3) WHERE jp.deporte = $1 ORDER BY p.inicio, p.id`, [deporte, temporada, equipos]),
    q(`SELECT jp.equipo_id, jp.partido_id, jp.jugador_id ${DE} WHERE jp.deporte = $1 AND jp.equipo_id = ANY($3) ORDER BY p.inicio, p.id`, [deporte, temporada, equipos]),
    q('SELECT id, partido_id, mercado, jugador_id, linea, cuota FROM dep_cuotas WHERE deporte = $1 AND partido_id = ANY($2) ORDER BY id DESC', [deporte, suyos]), totalesDe(deporte, temporada), lineasCasa(deporte, suyos)]);
  const { jugador, lanzador } = MODELOS[deporte]; const conEquipos = (l) => l.map((h) => ({ ...h.stats, eq: totales.get(`${h.partido_id}|${h.equipo_id}`), riv: totales.get(`${h.partido_id}|${h.rival_id}`) }));
  const cambioDe = (suyos) => (lanzador ? { ...cambios(jugador, conEquipos(suyos.filter((h) => h.stats.turnos !== undefined))), ...cambios(lanzador, conEquipos(suyos.filter((h) => h.stats.abre !== undefined))) } : cambios(jugador, conEquipos(suyos)));
  const historial = Map.groupBy(hist, (h) => h.jugador_id); const ultimo = ultimosPartidos(delEquipo, RECIENTES[deporte]); const abre = (p, j) => !DEPORTES_ESPN[deporte].abridores || (p.abridores ?? []).some((a) => a?.id === j.id); const casa = new Map(cuotas.map((c) => [`${c.partido_id}|${c.jugador_id}|${c.mercado}|${c.linea}`, c]));
  const juega = (j) => !bajas?.fuera.has(j.id) && (RECIENTES[deporte] ? ultimo.get(j.equipo_id)?.jugaron.has(j.id) || partidos.some((p) => p.abridores?.some((a) => a?.id === j.id)) : bajas || CON_BAJAS.has(deporte) || ultimo.get(j.equipo_id)?.jugaron.has(j.id));
  const esperado = await esperadoEspn(deporte, bajas); const suyo = new Map(jugadores.filter(juega).map((j) => { const h = historial.get(j.id) ?? []; return [j, { stats: h.map((x) => x.stats), cambio: cambioDe(h) }]; }));
  const filas = partidos.flatMap((p) => { const hoy = esperado?.({ ...p, equipos: [p.local_id, p.visitante_id] }); return [...suyo].filter(([j]) => j.equipo_id === p.local_id || j.equipo_id === p.visitante_id).flatMap(([j, x]) => lineasEspn(deporte, x.stats, x.cambio, hoy?.({ id: j.id, nombre: j.nombre, equipo: j.equipo_id })).filter((x) => DEPORTES_ESPN[deporte].mercados[x.mercado].uso !== 'abre' || abre(p, j)).map(({ linea, ...x }) => {
    const c = casa.get(`${p.id}|${j.id}|${x.mercado}|${x.escalon}`); return { partido_id: p.id, jugador_id: j.id, ...x, cuota_id: c?.id ?? null, cuota: c?.cuota ?? null, ...conOU(x, deCasa.get(`${p.id}|${j.id}|${x.mercado}`)) };
  })); });
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const { rows } = await c.query(`INSERT INTO dep_recomendaciones AS r (deporte, partido_id, jugador_id, mercado, escalon, partidos_previos, cumplidos, racha_max, racha_fallo, racha, promedio, ahora, fija, cuota_id, cuota, ou, ou_linea, ou_cuota)
      SELECT $1, partido_id, jugador_id, mercado, escalon, de, cumplidos, racha_max, racha_fallo, racha, promedio, ahora, true, cuota_id, cuota, ou, ou_linea, ou_cuota
      FROM jsonb_to_recordset($2::jsonb) AS x(partido_id int, jugador_id int, mercado text, escalon int, de int, cumplidos int, racha_max int, racha_fallo int, racha int, promedio real, ahora real, cuota_id bigint, cuota numeric, ou text, ou_linea numeric, ou_cuota numeric)
      ON CONFLICT (deporte, partido_id, jugador_id, mercado, escalon) DO UPDATE SET fija = true, estado = 'activa', partidos_previos = EXCLUDED.partidos_previos, cumplidos = EXCLUDED.cumplidos, racha_max = EXCLUDED.racha_max, racha_fallo = EXCLUDED.racha_fallo, racha = EXCLUDED.racha,
        promedio = EXCLUDED.promedio, ahora = EXCLUDED.ahora, ou = EXCLUDED.ou, ou_linea = EXCLUDED.ou_linea, ou_cuota = EXCLUDED.ou_cuota, frecuencia = NULL, esperado = NULL, valor = NULL, cuota_id = CASE WHEN r.cuota IS NULL THEN EXCLUDED.cuota_id ELSE r.cuota_id END, cuota = COALESCE(r.cuota, EXCLUDED.cuota)
      WHERE r.estado IN ('activa', 'sin_valor') RETURNING xmax = 0 AS nueva`, [deporte, JSON.stringify(filas)]);
    await c.query(`UPDATE dep_recomendaciones r SET estado = 'sin_valor' WHERE r.deporte = $1 AND r.partido_id = ANY($2) AND r.estado = 'activa'
      AND NOT EXISTS (SELECT 1 FROM jsonb_to_recordset($3::jsonb) AS x(partido_id int, jugador_id int, mercado text, escalon int) WHERE x.partido_id = r.partido_id AND x.jugador_id = r.jugador_id AND x.mercado = r.mercado AND x.escalon = r.escalon)`, [deporte, suyos, JSON.stringify(filas)]);
    await c.query('COMMIT'); return rows.filter((r) => r.nueva).length;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}

// Entre análisis: si cambian los lesionados de los equipos que juegan, se rehacen las líneas de sus jugadores y las de los equipos. También si cambia el lanzador (MLB) o el portero (NHL) anunciado. Solo partidos ya analizados.
const ultimasBajas = new Map();
export async function vigilarBajasEspn(deporte, siempre = false) {
  const { rows } = await q(`SELECT p.id, p.local_id, p.visitante_id, p.abridores FROM dep_partidos p WHERE p.deporte = $1 AND p.estado = 'programado' AND p.inicio > now() AND EXISTS (SELECT 1 FROM dep_recomendaciones r WHERE r.deporte = p.deporte AND r.partido_id = p.id AND r.fija) ORDER BY p.id`, [deporte]);
  if (!rows.length) return 0;
  const bajas = await descargarBajas(WEB(deporte)); const { rows: fuera } = await q('SELECT id FROM dep_jugadores WHERE deporte = $1 AND equipo_id = ANY($2) AND id = ANY($3) ORDER BY id', [deporte, rows.flatMap((p) => [p.local_id, p.visitante_id]), [...bajas.fuera]]);
  const huella = JSON.stringify([rows.map((p) => [p.id, p.abridores?.map((a) => a?.id)]), fuera.map((j) => j.id)]); if (!siempre && huella === ultimasBajas.get(deporte)) return 0;
  await generarJugadoresEspn(deporte, rows.map((p) => p.id), bajas); await generarEquipos(rows.map((p) => p.id), deporte, { bajas }); ultimasBajas.set(deporte, huella); return rows.length;
}
export const DEPORTES_BAJAS = [...CON_BAJAS];
