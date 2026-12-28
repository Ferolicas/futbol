import { q, pool } from './db.mjs';
import { requerida } from './config.mjs';
import { COMPETICIONES, DE_ESPN, GRUPO_DE, IDS_COMPETICIONES } from './futbol-competiciones.mjs';

// Las competiciones de esta fuente: todas menos las que salen de ESPN (futbol-espn.mjs).
const SUYAS = COMPETICIONES.filter((c) => !DE_ESPN.has(c.id)); const ES_SUYA = (id) => IDS_COMPETICIONES.has(id) && !DE_ESPN.has(id); const NO_ESPN = `competicion_id NOT IN (${[...DE_ESPN].join(',')})`;
const BASE = 'https://v3.football.api-sports.io';
const BUFFER_RESTANTE = 20000;   // la suscripción se comparte: no se baja de estas peticiones disponibles en el día
const TOPE_DIARIO = 35000;       // peticiones máximas al día de PRO fútbol

let restantes = null;            // peticiones que quedan hoy según la cabecera de API-Sports
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// ───────── cliente ─────────
export async function fApi(ruta) {
  let ultimo;
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(`${BASE}${ruta}`, { headers: { 'x-apisports-key': requerida('PRO_APISPORTS_KEY') }, signal: AbortSignal.timeout(40000) });
      const rest = Number(r.headers.get('x-ratelimit-requests-remaining'));
      if (Number.isFinite(rest)) restantes = rest;
      q('INSERT INTO fut_uso_api (fecha, llamadas) VALUES (current_date, 1) ON CONFLICT (fecha) DO UPDATE SET llamadas = fut_uso_api.llamadas + 1').catch(() => {});
      if (r.status === 429) { await espera(5000 * (i + 1)); continue; }
      if (!r.ok) throw new Error(`HTTP ${r.status} ${ruta}`);
      const j = await r.json();
      const errores = Array.isArray(j.errors) ? j.errors : Object.values(j.errors || {});
      if (errores.length) {
        if (JSON.stringify(errores).includes('rate')) { await espera(5000 * (i + 1)); continue; }
        throw new Error(`API-Sports ${ruta}: ${JSON.stringify(j.errors)}`);
      }
      return j;
    } catch (e) { ultimo = e; await espera(800 * (i + 1)); }
  }
  throw ultimo;
}

async function usoHoy() {
  const { rows } = await q('SELECT llamadas FROM fut_uso_api WHERE fecha = current_date');
  return rows[0]?.llamadas ?? 0;
}
export async function hayPresupuesto() {
  if (restantes !== null && restantes < BUFFER_RESTANTE) return false;
  return (await usoHoy()) < TOPE_DIARIO;
}

// ───────── conversiones (puras) ─────────
const ESTADO = {
  NS: 'programado', TBD: 'programado',
  '1H': 'en_juego', HT: 'en_juego', '2H': 'en_juego', ET: 'en_juego', BT: 'en_juego', P: 'en_juego', LIVE: 'en_juego', INT: 'en_juego',
  FT: 'final', AET: 'final', PEN: 'final',
  PST: 'aplazado', CANC: 'aplazado', ABD: 'aplazado', AWD: 'aplazado', WO: 'aplazado', SUSP: 'aplazado',
};
export const estadoFut = (corto) => ESTADO[corto] ?? 'programado';

export function filaPartido(f) {
  return {
    id: f.fixture.id,
    competicion_id: f.league.id,
    temporada: f.league.season,
    ronda: f.league.round ?? null,
    inicio: f.fixture.date,
    estado: estadoFut(f.fixture.status?.short),
    estado_api: f.fixture.status?.short ?? null,
    minuto: f.fixture.status?.elapsed ?? null,
    local: { id: f.teams.home.id, nombre: f.teams.home.name, logo: f.teams.home.logo ?? null },
    visitante: { id: f.teams.away.id, nombre: f.teams.away.name, logo: f.teams.away.logo ?? null },
    goles_local: f.goals?.home ?? null, goles_visitante: f.goals?.away ?? null,
    ht_local: f.score?.halftime?.home ?? null, ht_visitante: f.score?.halftime?.away ?? null,
    ft_local: f.score?.fulltime?.home ?? null, ft_visitante: f.score?.fulltime?.away ?? null,
    et_local: f.score?.extratime?.home ?? null, et_visitante: f.score?.extratime?.away ?? null,
    pen_local: f.score?.penalty?.home ?? null, pen_visitante: f.score?.penalty?.away ?? null,
  };
}

const num = (v) => {
  if (v === null || v === undefined) return null;
  const n = parseInt(String(v).replace('%', ''), 10);
  return Number.isFinite(n) ? n : null;
};

export function filasEstadisticas(respuesta) {
  return (respuesta || []).map((t) => {
    const s = Object.fromEntries((t.statistics || []).map((x) => [x.type, x.value]));
    return {
      equipo_id: t.team.id,
      tiros: num(s['Total Shots']), tiros_puerta: num(s['Shots on Goal']), corners: num(s['Corner Kicks']), faltas: num(s.Fouls),
      amarillas: num(s['Yellow Cards']), rojas: num(s['Red Cards']), fueras_juego: num(s.Offsides), posesion: num(s['Ball Possession']),
      paradas: num(s['Goalkeeper Saves']),
    };
  });
}

export function filasJugadores(respuesta) {
  const filas = [];
  for (const t of respuesta || []) {
    for (const p of t.players || []) {
      const s = p.statistics?.[0];
      if (!s || !p.player?.id) continue;
      filas.push({
        equipo_id: t.team.id, jugador_id: p.player.id, nombre: p.player.name,
        minutos: num(s.games?.minutes), titular: s.games?.substitute === false, posicion: s.games?.position ?? null,
        goles: num(s.goals?.total), asistencias: num(s.goals?.assists), tiros: num(s.shots?.total), tiros_puerta: num(s.shots?.on),
        faltas_cometidas: num(s.fouls?.committed), faltas_recibidas: num(s.fouls?.drawn), entradas: num(s.tackles?.total),
        pases_clave: num(s.passes?.key), regates: num(s.dribbles?.success), intercepciones: num(s.tackles?.interceptions), nota: Number(s.games?.rating) > 0 && s.games?.minutes ? Number(s.games.rating) : null,
        amarillas: num(s.cards?.yellow), rojas: num(s.cards?.red), paradas: num(s.goals?.saves),
        pen_marcados: num(s.penalty?.scored), pen_fallados: num(s.penalty?.missed),
      });
    }
  }
  return filas;
}

// ───────── guardado ─────────
async function asegurarCompeticion(cliente, l) {
  await cliente.query(
    `INSERT INTO fut_competiciones (id, nombre, pais, tipo, grupo, logo, bandera) VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (id) DO NOTHING`,
    [l.id, l.name, l.country ?? null, null, GRUPO_DE.get(l.id), l.logo ?? null, l.flag ?? null]);
}

export async function guardarPartidos(fixtures) {
  const propios = fixtures.filter((f) => ES_SUYA(f.league?.id));
  if (!propios.length) return 0;
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    for (const f of propios) {
      const p = filaPartido(f);
      await asegurarCompeticion(cliente, f.league);
      for (const t of [p.local, p.visitante]) {
        await cliente.query(
          'INSERT INTO fut_equipos (id, nombre, logo) VALUES ($1,$2,$3) ON CONFLICT (id) DO UPDATE SET nombre = EXCLUDED.nombre, logo = COALESCE(EXCLUDED.logo, fut_equipos.logo)',
          [t.id, t.nombre, t.logo]);
      }
      await cliente.query(
        `INSERT INTO fut_partidos (id, competicion_id, temporada, ronda, inicio, estado, estado_api, minuto, local_id, visitante_id,
           goles_local, goles_visitante, ht_local, ht_visitante, ft_local, ft_visitante, et_local, et_visitante, pen_local, pen_visitante,
           finalizado_en, actualizado_en)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20, CASE WHEN $6 = 'final' THEN now() END, now())
         ON CONFLICT (id) DO UPDATE SET competicion_id=EXCLUDED.competicion_id, temporada=EXCLUDED.temporada, ronda=EXCLUDED.ronda,
           inicio=EXCLUDED.inicio, estado=EXCLUDED.estado, estado_api=EXCLUDED.estado_api, minuto=EXCLUDED.minuto,
           local_id=EXCLUDED.local_id, visitante_id=EXCLUDED.visitante_id,
           goles_local=EXCLUDED.goles_local, goles_visitante=EXCLUDED.goles_visitante, ht_local=EXCLUDED.ht_local, ht_visitante=EXCLUDED.ht_visitante,
           ft_local=EXCLUDED.ft_local, ft_visitante=EXCLUDED.ft_visitante, et_local=EXCLUDED.et_local, et_visitante=EXCLUDED.et_visitante,
           pen_local=EXCLUDED.pen_local, pen_visitante=EXCLUDED.pen_visitante,
           finalizado_en = CASE WHEN EXCLUDED.estado = 'final' THEN COALESCE(fut_partidos.finalizado_en, now()) ELSE fut_partidos.finalizado_en END,
           actualizado_en = now()`,
        [p.id, p.competicion_id, p.temporada, p.ronda, p.inicio, p.estado, p.estado_api, p.minuto, p.local.id, p.visitante.id,
          p.goles_local, p.goles_visitante, p.ht_local, p.ht_visitante, p.ft_local, p.ft_visitante, p.et_local, p.et_visitante, p.pen_local, p.pen_visitante]);
    }
    await cliente.query('COMMIT');
  } catch (e) {
    await cliente.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { cliente.release(); }
  return propios.length;
}

// ───────── sincronización ─────────
export async function sincronizarCompeticiones() {
  const hoy = Date.now();
  let n = 0;
  for (const c of SUYAS) {
    const r = await fApi(`/leagues?id=${c.id}`);
    const l = r.response?.[0];
    if (!l) continue;
    const temporadas = (l.seasons || [])
      .filter((s) => new Date(s.end).getTime() >= hoy - 45 * 86400000 && new Date(s.start).getTime() <= hoy + 60 * 86400000)
      .map((s) => ({ year: s.year, start: s.start, end: s.end }));
    await q(
      `INSERT INTO fut_competiciones (id, nombre, pais, tipo, grupo, logo, bandera, temporadas) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (id) DO UPDATE SET nombre=EXCLUDED.nombre, pais=EXCLUDED.pais, tipo=EXCLUDED.tipo, grupo=EXCLUDED.grupo,
         logo=EXCLUDED.logo, bandera=EXCLUDED.bandera, temporadas=EXCLUDED.temporadas`,
      [c.id, l.league.name, l.country?.name ?? null, l.league.type ?? null, c.grupo, l.league.logo ?? null, l.country?.flag ?? null, JSON.stringify(temporadas)]);
    n++;
    await espera(200);
  }
  return n;
}

export async function sincronizarTemporadas() {
  const rows = (await q('SELECT id, temporadas FROM fut_competiciones ORDER BY id')).rows.filter((c) => ES_SUYA(c.id));
  let partidos = 0; let llamadas = 0;
  for (const c of rows) {
    for (const t of c.temporadas) {
      try {
        const r = await fApi(`/fixtures?league=${c.id}&season=${t.year}`);
        partidos += await guardarPartidos(r.response || []);
        llamadas++;
      } catch (e) { console.error(`fixtures ${c.id}/${t.year}:`, e.message); }
      await espera(200);
    }
  }
  return { llamadas, partidos };
}

const diaUTC = (d) => new Date(d).toISOString().slice(0, 10);
export async function sincronizarFechas(desdeDias = -2, hastaDias = 7) {
  let partidos = 0;
  for (let d = desdeDias; d <= hastaDias; d++) {
    const r = await fApi(`/fixtures?date=${diaUTC(Date.now() + d * 86400000)}`);
    partidos += await guardarPartidos(r.response || []);
    await espera(200);
  }
  return partidos;
}

export async function sincronizarVivo() {
  const r = await fApi('/fixtures?live=all');
  let n = await guardarPartidos(r.response || []);
  // Partidos marcados en juego que ya no salen en vivo (terminaron entre dos consultas): se refrescan por id.
  const vivos = new Set((r.response || []).map((f) => f.fixture.id));
  const { rows } = await q(`SELECT id FROM fut_partidos WHERE ${NO_ESPN} AND estado = 'en_juego' AND inicio < now() - interval '1 minute' ORDER BY inicio LIMIT 200`);
  const viejos = rows.map((x) => x.id).filter((id) => !vivos.has(id));
  for (let i = 0; i < viejos.length; i += 20) {
    const lote = viejos.slice(i, i + 20);
    const ids = await fApi(`/fixtures?ids=${lote.join('-')}`);
    n += await guardarPartidos(ids.response || []);
  }
  // Partidos que debieron empezar y siguen "programados" (retraso en la fuente): se refrescan por id.
  const { rows: tardios } = await q(`SELECT id FROM fut_partidos WHERE ${NO_ESPN} AND estado = 'programado' AND inicio < now() - interval '2 minutes' AND inicio > now() - interval '6 hours' LIMIT 100`);
  for (let i = 0; i < tardios.length; i += 20) {
    const ids = await fApi(`/fixtures?ids=${tardios.slice(i, i + 20).map((x) => x.id).join('-')}`);
    n += await guardarPartidos(ids.response || []);
  }
  return n;
}

export function filasEventos(eventos) {
  return (eventos || []).filter((e) => e.type && e.time?.elapsed !== null && e.time?.elapsed !== undefined).map((e) => ({
    minuto: e.time.elapsed, extra: e.time.extra ?? null, equipo_id: e.team?.id ?? null,
    jugador_id: e.player?.id ?? null, jugador: e.player?.name ?? null, asistente_id: e.assist?.id ?? null, asistente: e.assist?.name ?? null,
    tipo: e.type, detalle: e.detail ?? null,
  }));
}

// Estadísticas de equipo, de jugadores y eventos de un grupo de partidos terminados (hasta 20 por petición).
async function guardarDetalle(cliente, f, vivo = false) {
  const partidoId = f.fixture.id;
  const equipos = filasEstadisticas(f.statistics);
  const jugadores = filasJugadores(f.players);
  const eventos = filasEventos(f.events);
  for (const e of equipos) {
    await cliente.query(
      `INSERT INTO fut_estadisticas_equipo (partido_id, equipo_id, tiros, tiros_puerta, corners, faltas, amarillas, rojas, fueras_juego, posesion, paradas)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (partido_id, equipo_id) DO UPDATE SET tiros=EXCLUDED.tiros, tiros_puerta=EXCLUDED.tiros_puerta, corners=EXCLUDED.corners,
         faltas=EXCLUDED.faltas, amarillas=EXCLUDED.amarillas, rojas=EXCLUDED.rojas, fueras_juego=EXCLUDED.fueras_juego,
         posesion=EXCLUDED.posesion, paradas=EXCLUDED.paradas`,
      [partidoId, e.equipo_id, e.tiros, e.tiros_puerta, e.corners, e.faltas, e.amarillas, e.rojas, e.fueras_juego, e.posesion, e.paradas]);
  }
  for (const j of jugadores) {
    await cliente.query('INSERT INTO fut_jugadores (id, nombre) VALUES ($1,$2) ON CONFLICT (id) DO UPDATE SET nombre = EXCLUDED.nombre', [j.jugador_id, j.nombre]);
    await cliente.query(
      `INSERT INTO fut_jugador_partido (partido_id, jugador_id, equipo_id, minutos, titular, posicion, goles, asistencias, tiros, tiros_puerta,
         faltas_cometidas, faltas_recibidas, amarillas, rojas, paradas, pen_marcados, pen_fallados, entradas, pases_clave, regates, intercepciones, nota)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
       ON CONFLICT (partido_id, jugador_id) DO UPDATE SET equipo_id=EXCLUDED.equipo_id, minutos=EXCLUDED.minutos, titular=EXCLUDED.titular,
         posicion=EXCLUDED.posicion, goles=EXCLUDED.goles, asistencias=EXCLUDED.asistencias, tiros=EXCLUDED.tiros, tiros_puerta=EXCLUDED.tiros_puerta,
         faltas_cometidas=EXCLUDED.faltas_cometidas, faltas_recibidas=EXCLUDED.faltas_recibidas, amarillas=EXCLUDED.amarillas, rojas=EXCLUDED.rojas,
         paradas=EXCLUDED.paradas, pen_marcados=EXCLUDED.pen_marcados, pen_fallados=EXCLUDED.pen_fallados, entradas=EXCLUDED.entradas,
         pases_clave=EXCLUDED.pases_clave, regates=EXCLUDED.regates, intercepciones=EXCLUDED.intercepciones, nota=EXCLUDED.nota`,
      [partidoId, j.jugador_id, j.equipo_id, j.minutos, j.titular, j.posicion, j.goles, j.asistencias, j.tiros, j.tiros_puerta,
        j.faltas_cometidas, j.faltas_recibidas, j.amarillas, j.rojas, j.paradas, j.pen_marcados, j.pen_fallados, j.entradas, j.pases_clave, j.regates, j.intercepciones, j.nota]);
  }
  await cliente.query('DELETE FROM fut_eventos WHERE partido_id = $1', [partidoId]);
  for (const e of eventos) {
    await cliente.query(
      `INSERT INTO fut_eventos (partido_id, minuto, extra, equipo_id, jugador_id, jugador, asistente_id, asistente, tipo, detalle)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [partidoId, e.minuto, e.extra, e.equipo_id, e.jugador_id, e.jugador, e.asistente_id, e.asistente, e.tipo, e.detalle]);
  }
  if (vivo) return { equipos: equipos.length, jugadores: jugadores.length, eventos: eventos.length }; // en vivo no se marca como terminado
  // Se marcan como hechas solo si la fuente devolvió algo; si no, se reintenta más tarde.
  await cliente.query(
    `UPDATE fut_partidos SET estadisticas_ok = $2, jugadores_ok = $3, creacion_ok = $3, nota_ok = $3, eventos_ok = $4, stats_intentos = stats_intentos + 1, stats_ultimo = now() WHERE id = $1`,
    [partidoId, equipos.length > 0, jugadores.length > 0, eventos.length > 0 || (f.goals?.home === 0 && f.goals?.away === 0 && equipos.length > 0)]);
  return { equipos: equipos.length, jugadores: jugadores.length, eventos: eventos.length };
}

export async function procesarLote(ids, vivo = false) {
  const r = await fApi(`/fixtures?ids=${ids.join('-')}`);
  const cliente = await pool.connect();
  let hechos = 0;
  try {
    for (const f of r.response || []) {
      if (!ES_SUYA(f.league?.id)) continue;
      try {
        await cliente.query('BEGIN');
        await guardarDetalle(cliente, f, vivo);
        await cliente.query('COMMIT');
        hechos++;
      } catch (e) {
        await cliente.query('ROLLBACK').catch(() => {});
        console.error(`detalle ${f.fixture?.id}:`, e.message);
        if (!vivo) await q('UPDATE fut_partidos SET stats_intentos = stats_intentos + 1, stats_ultimo = now() WHERE id = $1', [f.fixture?.id]).catch(() => {});
      }
    }
  } finally { cliente.release(); }
  // Partidos que la fuente no devolvió: cuentan como intento para no insistir cada ciclo.
  const devueltos = new Set((r.response || []).map((f) => f.fixture.id));
  const perdidos = ids.filter((id) => !devueltos.has(id));
  if (perdidos.length && !vivo) await q('UPDATE fut_partidos SET stats_intentos = stats_intentos + 1, stats_ultimo = now() WHERE id = ANY($1)', [perdidos]);
  return hechos;
}

// Partidos en juego con picks: estadísticas, jugadores y eventos al momento para mostrar lo que llevan.
export async function detalleVivo(favoritos = []) {
  const { rows } = await q(
    `SELECT p.id FROM fut_partidos p WHERE p.${NO_ESPN} AND p.estado = 'en_juego' AND (
       EXISTS (SELECT 1 FROM fut_recomendaciones r WHERE r.partido_id = p.id) OR EXISTS (SELECT 1 FROM fut_recomendaciones_jugador r WHERE r.partido_id = p.id) OR p.id = ANY($1))`, [favoritos]);
  let n = 0;
  for (let i = 0; i < rows.length; i += 20) {
    if (!(await hayPresupuesto())) break;
    n += await procesarLote(rows.slice(i, i + 20).map((x) => x.id), true);
  }
  return n;
}

// Partidos terminados sin detalle: primero los más recientes. 20 partidos por petición. Respeta el presupuesto de peticiones.
export async function backlogEstadisticas(lotes = 3) {
  let hechos = 0;
  for (let i = 0; i < lotes; i++) {
    if (!(await hayPresupuesto())) break;
    const { rows } = await q(
      `SELECT id FROM fut_partidos WHERE ${NO_ESPN} AND estado = 'final' AND NOT (estadisticas_ok AND jugadores_ok AND eventos_ok)
         AND inicio < now() - interval '150 minutes' AND inicio > now() - interval '400 days'
         AND stats_intentos < 4 AND (stats_ultimo IS NULL OR stats_ultimo < now() - interval '3 hours')
       ORDER BY (inicio > now() - interval '2 days') DESC, inicio DESC LIMIT 20`);
    if (!rows.length) break;
    try { hechos += await procesarLote(rows.map((x) => x.id)); } catch (e) {
      console.error('lote de detalle:', e.message);
      await q('UPDATE fut_partidos SET stats_intentos = stats_intentos + 1, stats_ultimo = now() WHERE id = ANY($1)', [rows.map((x) => x.id)]);
    }
    await espera(200);
  }
  return hechos;
}

// Pases clave, regates, intercepciones y nota de los partidos guardados antes de que se pidieran: 20 por petición, primero los más recientes. Solo toca esas columnas.
export async function rellenarCreacion(lotes = 3) {
  let hechos = 0;
  for (let i = 0; i < lotes; i++) {
    if (!(await hayPresupuesto())) break;
    const ids = (await q(`SELECT id FROM fut_partidos WHERE ${NO_ESPN} AND estado = 'final' AND jugadores_ok AND NOT nota_ok ORDER BY inicio DESC LIMIT 20`)).rows.map((x) => x.id); if (!ids.length) break;
    const j = ((await fApi(`/fixtures?ids=${ids.join('-')}`)).response || []).flatMap((f) => filasJugadores(f.players).map((x) => [f.fixture.id, x.jugador_id, x.pases_clave, x.regates, x.intercepciones, x.nota])); const col = (n) => j.map((x) => x[n]);
    await q(`WITH d AS (SELECT * FROM unnest($1::int[], $2::int[], $3::int[], $4::int[], $5::int[], $7::numeric[]) AS t(partido, jugador, clave, regates, inter, nota)),
        a AS (UPDATE fut_jugador_partido jp SET pases_clave = d.clave, regates = d.regates, intercepciones = d.inter, nota = d.nota FROM d WHERE jp.partido_id = d.partido AND jp.jugador_id = d.jugador)
      UPDATE fut_partidos SET creacion_ok = true, nota_ok = true WHERE id = ANY($6)`, [col(0), col(1), col(2), col(3), col(4), ids, col(5)]);
    hechos += ids.length; await espera(200);
  }
  return hechos;
}
