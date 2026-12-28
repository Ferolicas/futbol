// Una vez al día, cuando se publican: descarga los indicadores avanzados de la NBA, los guarda y vuelve a medir cuánto cuenta cada uno (NBA y NCAA). Se ejecuta en un proceso aparte (actualizarIndicadores) para no parar los partidos en vivo.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { TEMPORADA } from './config.mjs';
import { pool, q } from './db.mjs';
import { ajustar } from './indicadores-baloncesto.mjs';
import { EQUIPOS } from './equipos-calculo.mjs';
import { guardarCajas } from './equipos.mjs';
import { FICHEROS_PARTIDO, columnas, descargar, equiposPartido, ficheroCalendario, ficheroEquipos, ficheroJugadores, ficherosTotales, juegosCalendario, jugadoresPartido, porPartido, publicado, totalesJugadores } from './nba-abiertos.mjs';
import { temporadaJugadores } from './nba-datos.mjs';
import { CAJA, medidor } from './jugadores-hoy.mjs';
import { APORTA, medirNba } from './nba-hoy.mjs';
import { ajustarRival } from './rival.mjs';

const ANYO = Number(TEMPORADA.slice(0, 4)) + 1; // 2026-27 → 2027
const CRUCES = { jugadores: [`nba_crosswalk/nba_player_crosswalk_${ANYO}.parquet`, ['espn_athlete_id', 'nba_player_id']], partidos: [`nba_crosswalk/nba_schedule_crosswalk_${ANYO}.parquet`, ['espn_game_id', 'nba_game_id']] };
const TOTALES = ficherosTotales(ANYO); const PARTIDO = Object.fromEntries(Object.entries(FICHEROS_PARTIDO).map(([k, [carpeta, nombre, cols]]) => [k, [`${carpeta}/${nombre}_${ANYO}.parquet`, cols]]));
const bajar = async (lista) => Object.fromEntries(await Promise.all(Object.entries(lista).map(async ([k, [ruta, cols]]) => { const b = await descargar(ruta); if (!b) throw new Error(`no está ${ruta}`); return [k, await columnas(b, cols)]; })));
// Cuándo se publicó lo último de lo que se usa: cambia si hay algo nuevo. CALCULO: súbelo al cambiar lo que se mide, para que se mida otra vez al arrancar.
const CALCULO = 3;
export const ultimaPublicacion = async () => `${CALCULO}|${new Date(Math.max(...await Promise.all([...Object.values(TOTALES), ...Object.values(PARTIDO), ...Object.values(CRUCES), ...['nba', 'ncaab'].flatMap((d) => [ficheroEquipos(d, ANYO), ficheroJugadores(d, ANYO)])].map(([ruta]) => publicado(ruta))))).toISOString()}`;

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
// previas: lo que se esperaba de cada jugador en cada partido de esta temporada (equipos). Los indicadores cuentan sobre eso.
async function medir(deporte, previas) {
  const { jugadores } = await temporadaJugadores(deporte, null, { fotos: true }); const r = ajustar(deporte, jugadores, previas); if (!Object.keys(r.mercados).length) return { casos: r.casos }; // a principio de temporada no hay partidos para medirlo: cuentan solo los que forman el mercado
  await guardar(deporte, r.casos, r.mercados);
  return { casos: r.casos, indicadores: r.usados.length, error: Object.fromEntries(Object.entries(r.mercados).map(([m, x]) => [m, x.error])) };
}

// Equipos y jugadores: guarda lo que hicieron los equipos en los partidos de esta temporada y mide con ella y las anteriores cuánto cuenta cada cosa en el partido de hoy. Equipos de la NBA (nba-hoy.mjs): desde 2020-21, con lo que hizo cada jugador; de la NCAA (rival.mjs): las tres anteriores. Jugadores (jugadores-hoy.mjs): las mismas. La primera solo sirve de punto de partida.
const PRIMERA = { nba: 2020, ncaab: ANYO - 4 };
const guardar = (deporte, casos, modelo) => q('INSERT INTO tendencia_pesos (deporte, casos, mercados) VALUES ($1, $2, $3) ON CONFLICT (deporte) DO UPDATE SET creado = now(), casos = EXCLUDED.casos, mercados = EXCLUDED.mercados', [deporte, casos, JSON.stringify(modelo)]);
async function equipos(deporte) {
  const temporadas = []; let guardados = 0; const jugadores = medidor({ lista: deporte === 'nba' /* en la NCAA no hay lista de lesionados */ }); const trae = async (ruta) => { const b = await descargar(ruta); if (!b) throw new Error(`no está ${ruta}`); return b; };
  for (let t = PRIMERA[deporte]; t <= ANYO; t++) {
    const [calendario, cols] = ficheroCalendario(deporte, t); const juegos = juegosCalendario(await columnas(await trae(calendario), cols), EQUIPOS[deporte].periodos); if (!juegos.length) throw new Error(`${calendario}: ningún partido con sus periodos`); const suyos = jugadoresPartido(await columnas(await trae(ficheroJugadores(deporte, t)[0]), ...ficheroJugadores(deporte, t).slice(1))); const conCaja = (lista) => suyos.map(({ x, ...f }) => (x ? { ...f, v: lista.map((k) => x[k]) } : f));
    if (deporte === 'ncaab' && t === PRIMERA.ncaab) { temporadas.push({ juegos, cajas: [] }); jugadores.temporada({ juegos, cajas: [], filas: conCaja(CAJA) }); continue; }
    const [ruta, suyas, opcionales] = ficheroEquipos(deporte, t); const cajas = equiposPartido(await columnas(await trae(ruta), suyas, opcionales)); if (t === ANYO) guardados = await guardarCajas(pool, deporte, cajas.map((f) => ({ partido_id: f.partido, equipo_id: f.equipo, datos: f.e })));
    jugadores.temporada({ juegos, cajas, filas: conCaja(CAJA) }); temporadas.push({ juegos, cajas, ...(deporte === 'nba' ? { filas: conCaja(APORTA) } : {}) });
  }
  const r = deporte === 'nba' ? medirNba(temporadas) : ajustarRival(deporte, temporadas); if (r.modelo) await guardar(`${deporte}-rival`, r.casos, r.modelo);
  const j = jugadores.fin(); if (j.modelo) await guardar(`${deporte}-jugadores`, j.casos, j.modelo); return { previas: j.previas, resumen: { guardados, partidos: temporadas.at(-1).juegos.length, casos: r.casos, error: r.error, jugadores: { casos: j.casos, error: j.error } } };
}

const AQUI = fileURLToPath(import.meta.url);
export async function actualizarIndicadores() { const { stdout } = await promisify(execFile)(process.execPath, ['--max-old-space-size=900', AQUI], { env: process.env, timeout: 600000, maxBuffer: 1 << 24 }); return JSON.parse(stdout.trim().split('\n').at(-1)); }
if (process.argv[1] === AQUI) {
  try { const r = { carga: await cargar() }; for (const [d, nombre] of [['nba', 'equiposNba'], ['ncaab', 'equiposNcaa']]) { const { previas, resumen } = await equipos(d); r[nombre] = resumen; r[d] = await medir(d, previas); } console.log(JSON.stringify(r)); await pool.end(); } catch (e) { console.error(e.message); process.exit(1); }
}
