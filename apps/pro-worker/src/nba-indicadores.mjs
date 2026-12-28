// Una vez al día, cuando se publican: descarga los indicadores avanzados de la NBA, los guarda y vuelve a medir cuánto cuenta cada uno (NBA y NCAA). Se ejecuta en un proceso aparte (actualizarIndicadores) para no parar los partidos en vivo.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { TEMPORADA } from './config.mjs';
import { pool, q } from './db.mjs';
import { ajustar } from './indicadores-baloncesto.mjs';
import { EQUIPOS } from './equipos-calculo.mjs';
import { guardarCajas } from './equipos.mjs';
import { FICHEROS_PARTIDO, columnas, descargar, equiposPartido, ficheroCalendario, ficheroEquipos, ficherosTotales, juegosCalendario, porPartido, publicado, totalesJugadores } from './nba-abiertos.mjs';
import { temporadaJugadores } from './nba-datos.mjs';
import { medirNba } from './nba-hoy.mjs';
import { ajustarRival } from './rival.mjs';

const ANYO = Number(TEMPORADA.slice(0, 4)) + 1; // 2026-27 → 2027
const CRUCES = { jugadores: [`nba_crosswalk/nba_player_crosswalk_${ANYO}.parquet`, ['espn_athlete_id', 'nba_player_id']], partidos: [`nba_crosswalk/nba_schedule_crosswalk_${ANYO}.parquet`, ['espn_game_id', 'nba_game_id']] };
const TOTALES = ficherosTotales(ANYO); const PARTIDO = Object.fromEntries(Object.entries(FICHEROS_PARTIDO).map(([k, [carpeta, nombre, cols]]) => [k, [`${carpeta}/${nombre}_${ANYO}.parquet`, cols]]));
const bajar = async (lista) => Object.fromEntries(await Promise.all(Object.entries(lista).map(async ([k, [ruta, cols]]) => { const b = await descargar(ruta); if (!b) throw new Error(`no está ${ruta}`); return [k, await columnas(b, cols)]; })));
// Cuándo se publicó lo último de lo que se usa: cambia si hay algo nuevo. CALCULO: súbelo al cambiar lo que se mide, para que se mida otra vez al arrancar.
const CALCULO = 2;
export const ultimaPublicacion = async () => `${CALCULO}|${new Date(Math.max(...await Promise.all([...Object.values(TOTALES), ...Object.values(PARTIDO), ...Object.values(CRUCES), ...['nba', 'ncaab'].map((d) => ficheroEquipos(d, ANYO))].map(([ruta]) => publicado(ruta))))).toISOString()}`;

async function cargar() {
  const cruces = await bajar(CRUCES); const deEspn = new Map(); const partidoEspn = new Map();
  for (let i = 0; i < cruces.jugadores.n; i++) { const [a, b] = [cruces.jugadores.nba_player_id[i], cruces.jugadores.espn_athlete_id[i]]; if (a && b) deEspn.set(Number(a), Number(b)); }
  for (let i = 0; i < cruces.partidos.n; i++) { const [a, b] = [cruces.partidos.nba_game_id[i], cruces.partidos.espn_game_id[i]]; if (a && b) partidoEspn.set(Number(a), Number(b)); }
  const filas = [...porPartido(await bajar(PARTIDO))].flatMap(([k, datos]) => { const [p, j] = k.split('|').map(Number); return partidoEspn.has(p) && deEspn.has(j) ? [{ partido_id: partidoEspn.get(p), jugador_id: deEspn.get(j), datos }] : []; });
  const totales = [...totalesJugadores(await bajar(TOTALES))].flatMap(([j, datos]) => (deEspn.has(j) && datos.gp > 0 ? [{ jugador_id: deEspn.get(j), gp: datos.gp, datos }] : []));
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const a = await c.query(`INSERT INTO nba_avanzado AS n (partido_id, jugador_id, datos) SELECT x.partido_id, x.jugador_id, x.datos FROM jsonb_to_recordset($1::jsonb) AS x(partido_id int, jugador_id int, datos jsonb) JOIN jugador_partido jp ON jp.partido_id = x.partido_id AND jp.jugador_id = x.jugador_id
      ON CONFLICT (partido_id, jugador_id) DO UPDATE SET datos = EXCLUDED.datos WHERE n.datos IS DISTINCT FROM EXCLUDED.datos`, [JSON.stringify(filas)]);
    const t = await c.query(`INSERT INTO nba_totales AS n (temporada, jugador_id, gp, datos) SELECT $1, x.jugador_id, x.gp, x.datos FROM jsonb_to_recordset($2::jsonb) AS x(jugador_id int, gp int, datos jsonb) JOIN jugadores j ON j.id = x.jugador_id
      ON CONFLICT (temporada, jugador_id, gp) DO UPDATE SET datos = EXCLUDED.datos WHERE n.datos IS DISTINCT FROM EXCLUDED.datos`, [TEMPORADA, JSON.stringify(totales)]);
    await c.query('COMMIT'); return { partidos: a.rowCount, de: filas.length, totales: t.rowCount, jugadores: totales.length };
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}
async function medir(deporte) {
  const { jugadores } = await temporadaJugadores(deporte, null, { fotos: true }); const r = ajustar(deporte, jugadores); if (!Object.keys(r.mercados).length) return { casos: r.casos }; // a principio de temporada no hay partidos para medirlo: cuentan solo los que forman el mercado
  await q('INSERT INTO tendencia_pesos (deporte, casos, mercados) VALUES ($1, $2, $3) ON CONFLICT (deporte) DO UPDATE SET creado = now(), casos = EXCLUDED.casos, mercados = EXCLUDED.mercados', [deporte, r.casos, JSON.stringify(r.mercados)]);
  return { casos: r.casos, indicadores: r.usados.length, error: Object.fromEntries(Object.entries(r.mercados).map(([m, x]) => [m, x.error])) };
}

// Equipos: guarda lo que hicieron en los partidos de esta temporada y mide con ella y las anteriores cuánto cuenta cada cosa en el partido de hoy. NBA (nba-hoy.mjs): desde 2020-21, con lo que hizo cada jugador. NCAA (rival.mjs): las tres anteriores. En las dos, la primera solo sirve de punto de partida.
const PRIMERA = { nba: 2020, ncaab: ANYO - 4 };
const JUGADORES = ['minutes', 'points', 'field_goals_attempted', 'three_point_field_goals_attempted', 'free_throws_attempted', 'rebounds', 'assists', 'steals', 'blocks', 'turnovers', 'plus_minus']; // en el orden de APORTA (nba-hoy.mjs)
async function equipos(deporte) {
  const temporadas = []; let guardados = 0; const trae = async (ruta) => { const b = await descargar(ruta); if (!b) throw new Error(`no está ${ruta}`); return b; };
  for (let t = PRIMERA[deporte]; t <= ANYO; t++) {
    const [calendario, cols] = ficheroCalendario(deporte, t); const juegos = juegosCalendario(await columnas(await trae(calendario), cols), EQUIPOS[deporte].periodos); if (!juegos.length) throw new Error(`${calendario}: ningún partido con sus periodos`); if (deporte === 'ncaab' && t === PRIMERA.ncaab) { temporadas.push({ juegos, cajas: [] }); continue; }
    const [ruta, suyas, opcionales] = ficheroEquipos(deporte, t); const cajas = equiposPartido(await columnas(await trae(ruta), suyas, opcionales)); if (t === ANYO) guardados = await guardarCajas(pool, deporte, cajas.map((f) => ({ partido_id: f.partido, equipo_id: f.equipo, datos: f.e })));
    const filas = []; if (deporte === 'nba') { const j = await columnas(await trae(`espn_nba_player_boxscores/player_box_${t}.parquet`), ['game_id', 'athlete_id', 'team_id', ...JUGADORES]); for (let i = 0; i < j.n; i++) if (Number(j.minutes[i]) > 0) filas.push({ partido: Number(j.game_id[i]), jugador: Number(j.athlete_id[i]), equipo: Number(j.team_id[i]), v: JUGADORES.map((k) => Number(j[k][i] ?? 0) || 0) }); }
    temporadas.push({ juegos, cajas, filas });
  }
  const r = deporte === 'nba' ? medirNba(temporadas) : ajustarRival(deporte, temporadas); if (r.modelo) await q('INSERT INTO tendencia_pesos (deporte, casos, mercados) VALUES ($1, $2, $3) ON CONFLICT (deporte) DO UPDATE SET creado = now(), casos = EXCLUDED.casos, mercados = EXCLUDED.mercados', [`${deporte}-rival`, r.casos, JSON.stringify(r.modelo)]);
  return { guardados, partidos: temporadas.at(-1).juegos.length, casos: r.casos, error: r.error };
}

const AQUI = fileURLToPath(import.meta.url);
export async function actualizarIndicadores() { const { stdout } = await promisify(execFile)(process.execPath, ['--max-old-space-size=900', AQUI], { env: process.env, timeout: 600000, maxBuffer: 1 << 24 }); return JSON.parse(stdout.trim().split('\n').at(-1)); }
if (process.argv[1] === AQUI) {
  try { const carga = await cargar(); console.log(JSON.stringify({ carga, nba: await medir('nba'), ncaab: await medir('ncaab'), equiposNba: await equipos('nba'), equiposNcaa: await equipos('ncaab') })); await pool.end(); } catch (e) { console.error(e.message); process.exit(1); }
}
