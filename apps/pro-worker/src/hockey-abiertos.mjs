// Hockey, partido a partido, para el cálculo con rival (cruces.mjs). NHL: jugada a jugada con goles esperados y actas de jugadores, datos abiertos de SportsDataverse (https://github.com/sportsdataverse/sportsdataverse-data), CC-BY-4.0; se publican una vez al día, con la temporada entera.
// Universitario: solo existen los marcadores por periodo (ESPN); de las bajas y de los porteros no publica nadie nada.
import { asyncBufferFromUrl, parquetMetadataAsync, parquetRead } from 'hyparquet';
import { compressors } from 'hyparquet-compressors';
import { cambioHoy, faltanHoy, guardable, seguirPlantillas } from './bajas.mjs';
import { q } from './db.mjs';
import { buscarJugador } from './espn-deportes.mjs';
import { EQUIPOS, juegosDe, marcadorFinal } from './equipos-calculo.mjs';
import { filasNhl, sumarAccion } from './hockey-jugadores.mjs';
import { getJson } from './http.mjs';
import { JUGADORES } from './jugadores-datos.mjs';
import { columnas, descargar, publicado } from './nba-abiertos.mjs';

const DIA = 864e5; const suma = (v) => v.reduce((a, b) => a + b, 0); const red = (x) => Math.round(x * 1e4) / 1e4; const entre = (a, b) => (b > 0 ? a / b : null);
const RAIZ = 'https://github.com/sportsdataverse/sportsdataverse-data/releases/download';
const FICHEROS = { jugadas: (t) => `${RAIZ}/nhl_pbp_lite/play_by_play_lite_${t}.parquet`, calendario: (t) => `${RAIZ}/nhl_schedules/nhl_schedule_${t}.parquet`, jugadores: (t) => `${RAIZ}/nhl_skater_boxscores/skater_box_${t}.parquet`, porteros: (t) => `${RAIZ}/nhl_goalie_boxscores/goalie_box_${t}.parquet`, nombres: (t) => `${RAIZ}/nhl_game_rosters/game_rosters_${t}.parquet` };
// Equipo en la NHL → id de ESPN. Arizona se mudó a Utah en 2024.
const EQUIPO = { ANA: 25, ARI: 129764, BOS: 1, BUF: 2, CAR: 7, CBJ: 29, CGY: 3, CHI: 4, COL: 17, DAL: 9, DET: 5, EDM: 6, FLA: 26, LAK: 8, MIN: 30, MTL: 10, NJD: 11, NSH: 27, NYI: 12, NYR: 13, OTT: 14, PHI: 15, PIT: 16, SEA: 124292, SJS: 18, STL: 19, TBL: 20, TOR: 21, UTA: 129764, VAN: 22, VGK: 37, WPG: 28, WSH: 23 };

// ───────── de las jugadas a lo que hizo cada equipo ─────────
const COLUMNAS = ['game_id', 'event_type', 'event_team_abbr', 'period', 'period_type', 'strength_state', 'empty_net', 'xg', 'event_goalie_id', 'home_abbr', 'penalty_minutes', 'penalty_severity', 'event_player_1_id', 'event_player_2_id', 'event_player_3_id']; const TIRO = new Set(['SHOT', 'GOAL', 'MISSED_SHOT', 'BLOCKED_SHOT']); const PELIGRO = 0.15;
const CUENTA = new Set([...TIRO, 'FACEOFF', 'HIT', 'GIVEAWAY', 'TAKEAWAY', 'PENALTY']); const mas = (o, k, v = 1) => { o[k] = (o[k] ?? 0) + v; };
// Una jugada, a su partido. partidos: Map id → { lados: [cuentas del local, del visitante], porteros: { id: { tiros, esperados, goles } }, gente, lista }. Lo que pasa en la tanda de penaltis no cuenta.
// ladoDe(partido, jugador): 0 si es del local, 1 si es del visitante. La fuente apunta el tiro bloqueado al equipo que lo bloquea: aquí es un intento del que tira.
export function sumarJugada(partidos, x, ladoDe = () => undefined) {
  if (x.period_type === 'SHOOTOUT' || !x.event_team_abbr) return; let g = partidos.get(x.game_id); if (!g) partidos.set(x.game_id, g = { lados: [{}, {}], porteros: {}, gente: new Map(), lista: [] });
  const e = x.event_type; const suyo = x.event_team_abbr === x.home_abbr ? 0 : 1; const k = e === 'BLOCKED_SHOT' ? ladoDe(x.game_id, x.event_player_1_id) ?? 1 - suyo : suyo; const c = g.lados[k]; const [suyos, otros] = [Number(x.strength_state?.[k ? 2 : 0]), Number(x.strength_state?.[k ? 0 : 2])]; const sup = suyos > otros && otros < 5; const igual = suyos === 5 && otros === 5;
  const xg = x.empty_net ? 0 : x.xg ?? 0; if (CUENTA.has(e)) sumarAccion(g.gente, g.lista, x, { k, sup, inf: suyos < otros && suyos < 5, xg });
  if (e === 'FACEOFF') { mas(c, 'saques'); return; } if (e === 'HIT') { mas(c, 'golpes'); return; } if (e === 'GIVEAWAY') { mas(c, 'perdidas'); return; } if (e === 'TAKEAWAY') { mas(c, 'robos'); return; }
  if (e === 'PENALTY') { const s = x.penalty_severity; mas(c, 'castigo', x.penalty_minutes ?? 0); mas(c, 'castigos'); mas(c, s === 'Minor' ? 'penaltis' : s === 'Major' ? 'mayores' : 'conducta'); return; }
  if (!TIRO.has(e)) return; mas(c, 'intentos'); if (igual) mas(c, 'intentos5'); if (e === 'BLOCKED_SHOT') { mas(c, 'bloqueados'); return; }
  mas(c, 'xg', xg); if (igual) mas(c, 'xg5', xg); if (sup) mas(c, 'xgSup', xg); if (xg >= PELIGRO) mas(c, 'peligro'); if (x.period <= 3) mas(c, `xg${x.period}`, xg); if (e === 'MISSED_SHOT') { mas(c, 'fallados'); return; }
  mas(c, 'tiros'); if (x.period <= 3) mas(c, `tiros${x.period}`); if (e === 'GOAL') { if (x.period <= 3) mas(c, `goles${x.period}`); mas(c, 'goles'); if (igual) mas(c, 'goles5'); if (sup) mas(c, 'golesSup'); if (suyos < otros && suyos < 5) mas(c, 'golesInf'); if (x.empty_net) mas(c, 'golesVacia'); }
  if (x.event_goalie_id && !x.empty_net) { const p = (g.porteros[x.event_goalie_id] ??= { tiros: 0, esperados: 0, goles: 0 }); p.tiros++; p.esperados += xg; if (e === 'GOAL') p.goles++; }
}
async function leerJugadas(t, ladoDe) {
  const file = await asyncBufferFromUrl({ url: FICHEROS.jugadas(t) }); const metadata = await parquetMetadataAsync(file); const hay = new Set(metadata.schema.slice(1).map((x) => x.name)); const faltan = COLUMNAS.filter((c) => !hay.has(c)); if (faltan.length) throw new Error(`NHL ${t}: faltan columnas ${faltan.join(', ')}`);
  const partidos = new Map(); let desde = 0;
  for (const g of metadata.row_groups) { // por trozos y sin guardar las jugadas: son 440.000
    const n = Number(g.num_rows); const cols = Object.fromEntries(COLUMNAS.map((c) => [c, new Array(n).fill(null)]));
    await parquetRead({ file, metadata, compressors, columns: COLUMNAS, rowStart: desde, rowEnd: desde + n, onChunk: ({ columnName, columnData, rowStart }) => { const a = cols[columnName]; for (let i = 0; i < columnData.length; i++) { const v = columnData[i]; a[rowStart + i - desde] = typeof v === 'bigint' ? Number(v) : v ?? null; } } });
    const x = {}; for (let i = 0; i < n; i++) { for (const c of COLUMNAS) x[c] = cols[c][i]; sumarJugada(partidos, x, ladoDe); } desde += n;
  }
  return partidos;
}

// c: lo que hizo un equipo; r: lo que hizo el otro. Los del rival son los que concede.
const de = (k) => (c) => c[k] ?? 0;
const INDICADORES = {
  goles: de('goles'), goles1: de('goles1'), goles2: de('goles2'), goles3: de('goles3'), tiros: de('tiros'), tiros1: de('tiros1'), tiros3: de('tiros3'), intentos: de('intentos'), intentos5: de('intentos5'), xg: de('xg'), xg1: de('xg1'), xg2: de('xg2'), xg3: de('xg3'), xg5: de('xg5'), xgSup: de('xgSup'), peligro: de('peligro'), goles5: de('goles5'), golesSup: de('golesSup'), golesVacia: de('golesVacia'),
  acierto: (c) => entre(c.goles ?? 0, c.tiros), calidad: (c) => entre(c.xg, (c.intentos ?? 0) - (c.bloqueados ?? 0)), aprovecha: (c) => (c.goles ?? 0) - (c.golesVacia ?? 0) - (c.xg ?? 0), puerta: (c) => entre(c.tiros, c.intentos), dominio: (c, r) => entre(c.intentos5 ?? 0, (c.intentos5 ?? 0) + (r.intentos5 ?? 0)), dominioXg: (c, r) => entre(c.xg5 ?? 0, (c.xg5 ?? 0) + (r.xg5 ?? 0)),
  saques: (c, r) => entre(c.saques ?? 0, (c.saques ?? 0) + (r.saques ?? 0)), golpes: de('golpes'), perdidas: de('perdidas'), robos: de('robos'), penaltis: de('penaltis'), castigo: de('castigo'), bloqueados: de('bloqueados'),
  fallados: de('fallados'), bloqueos: (c, r) => r.bloqueados ?? 0, castigos: de('castigos'), mayores: de('mayores'), conducta: de('conducta'), provocados: (c, r) => r.castigos ?? 0, superioridad: (c, r) => entre(c.golesSup ?? 0, r.penaltis), superioridad_neta: (c, r) => entre((c.golesSup ?? 0) - (r.golesInf ?? 0), r.penaltis), inferioridad: (c, r) => (c.penaltis > 0 ? 1 - (r.golesSup ?? 0) / c.penaltis : null), inferioridad_neta: (c, r) => (c.penaltis > 0 ? 1 - ((r.golesSup ?? 0) - (c.golesInf ?? 0)) / c.penaltis : null), golesInf: de('golesInf'),
};
export const NOMBRES_NHL = Object.keys(INDICADORES);
export const indicadoresNhl = (c, r) => Object.fromEntries(Object.entries(INDICADORES).map(([k, f]) => [k, f(c, r)]).filter(([, v]) => Number.isFinite(v)).map(([k, v]) => [k, red(v)]));

// ───────── lo que cambia ese día: el portero, los que no juegan y si se jugó ayer ─────────
// Un portero vale los goles que evita por tiro (los esperados menos los que encaja, comparado con el portero normal), con lo último pesando más; el que lleva poco parte de lo que hace un suplente. Lo que cuenta en el partido es cuánto cambia respecto a los que ha puesto su equipo.
export const PORTERO = { freno: 900, suplente: -0.004, vida: 300, tiros: 28 }; const mitad = (dias, vida) => 0.5 ** (dias / vida);
// De cada jugador: puntos (goles y asistencias) y los minutos de los delanteros y de los defensas.
const COSAS = 3; const DEFENSA = 'D'; const minutos = (s) => { const [m, x] = String(s ?? '0:0').split(':').map(Number); return (m || 0) + (x || 0) / 60; };
const ayer = (inicio, anterior) => (anterior && inicio - anterior < 1.4 * DIA ? 1 : 0);
const rasgosHoy = (portero, jugoAyer, falta) => { const x = [portero, jugoAyer, ...Array.from({ length: COSAS }, (_, i) => falta.map((f) => f[i]))]; return { dif: x.map(([a, b]) => a - b), suma: x.map(([a, b]) => a + b) }; };
// temporadas: [{ t, juegos }] en orden; cada juego con porteros: [id, id] (los que empezaron), paradas: { id: { tiros, esperados, goles } } y jugaron: [[{ id, v }], [{ id, v }]]. Le pone a cada partido lo suyo (hoy) y devuelve cómo está hoy cada equipo.
export function diaNhl(temporadas, nombres = new Map(), ahora = Date.now()) {
  const hechos = new Map(); const salidas = new Map(); const ultimo = new Map(); const plantillas = seguirPlantillas({ columnas: COSAS }); const todos = temporadas.flatMap((x) => x.juegos); const tiradas = todos.flatMap((j) => Object.values(j.paradas)); const normal = suma(tiradas.map((p) => p.esperados - p.goles)) / suma(tiradas.map((p) => p.tiros)); const poner = (m, k, v) => { (m.get(k) || m.set(k, []).get(k)).push(v); };
  const valor = (id, inicio) => { let [a, b] = [0, 0]; for (const h of (hechos.get(id) ?? []).slice(-150)) { const f = mitad((inicio - h.inicio) / DIA, PORTERO.vida); a += f * h.evita; b += f * h.tiros; } return (PORTERO.tiros * (a + PORTERO.freno * PORTERO.suplente)) / (b + PORTERO.freno); };
  const media = (e, inicio) => { const v = (salidas.get(e) ?? []).slice(-40).filter((s) => inicio - s.inicio < 300 * DIA).map((s) => [mitad((inicio - s.inicio) / DIA, 45), valor(s.id, inicio)]); const n = suma(v.map(([w]) => w)); return n ? suma(v.map(([w, x]) => w * x)) / n : null; };
  for (const j of todos) {
    const portero = j.equipos.map((e, k) => { const m = media(e, j.inicio); return m === null || !j.porteros[k] ? 0 : valor(j.porteros[k], j.inicio) - m; });
    j.hoy = rasgosHoy(portero, j.equipos.map((e) => ayer(j.inicio, ultimo.get(e))), j.equipos.map((e, k) => plantillas.cambio(e, new Set(j.jugaron[k].map((x) => x.id)))));
    j.equipos.forEach((e, k) => { ultimo.set(e, j.inicio); if (j.porteros[k]) poner(salidas, e, { inicio: j.inicio, id: j.porteros[k] }); plantillas.sumar(e, j.jugaron[k]); }); for (const [id, p] of Object.entries(j.paradas)) poner(hechos, Number(id), { inicio: j.inicio, tiros: p.tiros, evita: p.esperados - p.goles - normal * p.tiros });
  }
  const cuando = Math.max(ahora, todos.at(-1)?.inicio ?? 0); const equipos = [...new Set((temporadas.at(-1).juegos.length ? temporadas.at(-1) : temporadas.at(-2)).juegos.flatMap((j) => j.equipos))]; const conNombre = (j) => ({ ...j, nombre: nombres.get(j.id) ?? '' });
  return { suplente: red(PORTERO.tiros * PORTERO.suplente), medias: Object.fromEntries(equipos.map((e) => [e, red(media(e, cuando) ?? 0)])), porteros: [...hechos].filter(([id, h]) => cuando - h.at(-1).inicio < 500 * DIA && nombres.has(id)).map(([id]) => ({ id, nombre: nombres.get(id), v: red(valor(id, cuando)) })), plantillas: Object.fromEntries(equipos.map((e) => [e, guardable(plantillas.plantilla(e)).map(conNombre)])) };
}
// Lo de un partido que viene. extra: lo que devolvió diaNhl (se guarda con el modelo); abridores: los porteros anunciados por ESPN, [{ id, nombre } o null, …]; bajas: { fuera, vuelven }, de ESPN (bajasDe, equipos-picks.mjs); anteriores: cuándo jugó cada uno su último partido. El portero que no se ha anunciado no cambia nada.
export function hoyNhl(extra, { equipos, inicio, abridores, bajas, anteriores }) {
  const portero = equipos.map((e, k) => { const a = abridores?.[k]; return !a || !(e in extra.medias) ? 0 : (buscarJugador(a.nombre, extra.porteros)?.v ?? extra.suplente) - extra.medias[e]; });
  return rasgosHoy(portero, equipos.map((e, k) => ayer(inicio, anteriores[k])), equipos.map((e) => cambioHoy(extra.plantillas[e], COSAS, faltanHoy(extra.plantillas[e], e, bajas))));
}

// ───────── lo que usa rival-indicadores.mjs ─────────
export const publicadoNhl = async (deporte, t) => new Date(Math.max(...await Promise.all(Object.values(FICHEROS).map((f) => publicado(f(t)))))).toISOString();
const trae = async (ruta, cols) => { const b = await descargar(ruta); if (!b) throw new Error(`no está ${ruta}`); return columnas(b, cols); };
// Los partidos de una temporada, con el resultado oficial (en la tanda de penaltis, un gol más para el que gana). deEspn: Map 'fecha|local|visitante' → { id, inicio, neutral } de los de esta temporada en la base; en las anteriores, null.
export function partidosNhl({ jugadas, calendario: c, jugadores: s, porteros: g }, deEspn = null) {
  const jugaron = new Map(); const actas = new Map(); const de = (k) => actas.get(k) ?? actas.set(k, { jugadores: [], porteros: [] }).get(k); for (let i = 0; i < s.n; i++) { const k = `${s.game_id[i]}|${EQUIPO[s.team_abbrev[i]]}`; const m = minutos(s.toi[i]); if (!(m > 0)) continue; const d = s.position[i] === DEFENSA; (jugaron.get(k) || jugaron.set(k, []).get(k)).push({ id: s.player_id[i], v: [s.points[i] ?? 0, d ? 0 : m, d ? m : 0] }); de(k).jugadores.push({ id: s.player_id[i], puesto: s.position[i], minutos: m, turnos: s.shifts[i], bloqueos: s.blocked_shots[i], castigo: s.pim[i], mas_menos: s.plus_minus[i] }); }
  const empezo = new Map(); for (let i = 0; i < g.n; i++) if (g.starter[i]) { const k = `${g.game_id[i]}|${EQUIPO[g.team_abbrev[i]]}`; empezo.set(k, g.player_id[i]); de(k).porteros.push({ id: g.player_id[i], sale: true, minutos: minutos(g.toi[i]), decide: g.decision[i] }); } const r = [];
  for (let i = 0; i < c.n; i++) {
    const x = jugadas.get(c.game_id[i]); if (c.game_type[i] !== 'R' || !x || c.home_score[i] === null) continue; const equipos = [EQUIPO[c.home_team_abbr[i]], EQUIPO[c.away_team_abbr[i]]]; if (!equipos.every(Boolean)) throw new Error(`NHL: equipo desconocido en el partido ${c.game_id[i]}`);
    let id = c.game_id[i]; let inicio = Date.parse(c.game_time[i]); let neutral = false; if (deEspn) { const y = deEspn.get([c.game_date[i], ...equipos].join('|')); if (!y) continue; ({ id, inicio, neutral } = y); }
    const final = [c.home_score[i], c.away_score[i]]; const tres = [0, 1].map((k) => [1, 2, 3].map((p) => x.lados[k][`goles${p}`] ?? 0)); const extra = final.map((n, k) => n - suma(tres[k])); if (extra.some((n) => n < 0) || final[0] === final[1]) continue;
    r.push({ id, inicio, equipos, neutral, q: tres, extra, lados: x.lados, paradas: x.porteros, porteros: equipos.map((e) => empezo.get(`${c.game_id[i]}|${e}`) ?? null), jugaron: equipos.map((e) => jugaron.get(`${c.game_id[i]}|${e}`) ?? []), gente: filasNhl(x, equipos.map((e) => de(`${c.game_id[i]}|${e}`)), final) });
  }
  return r.sort((a, b) => a.inicio - b.inicio || a.id - b.id);
}
async function partidosEspn(deporte, t) {
  const { rows } = await q(`SELECT id, inicio, neutral, to_char(inicio AT TIME ZONE 'America/New_York', 'YYYY-MM-DD') AS fecha, local_id, visitante_id FROM dep_partidos WHERE deporte = $1 AND temporada = $2 AND estado = 'final'`, [deporte, t]);
  return new Map(rows.map((r) => [[r.fecha, r.local_id, r.visitante_id].join('|'), { id: r.id, inicio: new Date(r.inicio).getTime(), neutral: r.neutral }]));
}
const CON_GENTE = JUGADORES.nhl.temporadas; // de las más antiguas no se guarda lo de cada jugador: medido, no mejora nada y ocupa mucho
export async function temporadasNhl(deporte, desde, hasta, espn = partidosEspn) {
  const nombres = new Map(); const temporadas = [];
  for (let t = desde; t <= hasta; t++) {
    const [calendario, jugadores, porteros, gente] = await Promise.all([trae(FICHEROS.calendario(t), ['game_id', 'game_type', 'game_date', 'game_time', 'home_team_abbr', 'away_team_abbr', 'home_score', 'away_score']), trae(FICHEROS.jugadores(t), ['game_id', 'team_abbrev', 'player_id', 'home_away', 'position', 'points', 'toi', 'shifts', 'blocked_shots', 'pim', 'plus_minus']), trae(FICHEROS.porteros(t), ['game_id', 'team_abbrev', 'player_id', 'starter', 'toi', 'decision']), trae(FICHEROS.nombres(t), ['player_id', 'full_name'])]); const lado = new Map(); for (let i = 0; i < jugadores.n; i++) lado.set(`${jugadores.game_id[i]}|${jugadores.player_id[i]}`, jugadores.home_away[i] === 'home' ? 0 : 1); const jugadas = await leerJugadas(t, (g, id) => lado.get(`${g}|${id}`));
    for (let i = 0; i < gente.n; i++) nombres.set(gente.player_id[i], gente.full_name[i]); const juegos = partidosNhl({ jugadas, calendario, jugadores, porteros }, t === hasta ? await espn(deporte, t) : null); if (t <= hasta - CON_GENTE) for (const j of juegos) j.gente = null; temporadas.push({ t, juegos });
  }
  const extra = diaNhl(temporadas, nombres);
  return { nombres, temporadas: temporadas.map(({ t, juegos }) => ({ t, gente: t <= hasta - CON_GENTE ? null : new Map(juegos.flatMap((j) => j.equipos.map((e, k) => [`${j.id}|${e}`, j.gente[k]]))), delante: new Map(juegos.flatMap((j) => j.equipos.map((e, k) => [`${j.id}|${e}`, { portero: j.porteros[k] }]))), datos: new Map(juegos.flatMap((j) => j.equipos.map((e, k) => [`${j.id}|${e}`, indicadoresNhl(j.lados[k], j.lados[1 - k])]))), hoy: new Map(juegos.map((j) => [j.id, j.hoy])), juegos: juegos.map(({ id, inicio, equipos, neutral, q: tres, extra: e }) => ({ id, inicio, equipos, neutral, q: tres, extra: e })) })), extra };
}

// ───────── hockey universitario ─────────
export const NOMBRES_NCAAH = ['goles', 'goles1', 'goles2', 'goles3']; const MESES = ['10', '11', '12', '01', '02', '03', '04']; const ESPERA = 1000; // un mes por segundo: ESPN corta a quien pide muy seguido
const golesDe = (j, k) => ({ goles: suma(j.q[k]) + j.extra[k], ...Object.fromEntries(j.q[k].map((n, i) => [`goles${i + 1}`, n])) });
// Los marcadores de ESPN de una temporada terminada. Función pura.
export function partidosNcaah(eventos, tipos = [2, 3]) {
  return eventos.flatMap((e) => {
    const c = e.competitions?.[0]; const l = ['home', 'away'].map((x) => c?.competitors?.find((y) => y.homeAway === x)); if (e.status?.type?.name !== 'STATUS_FINAL' || !tipos.includes(e.season?.type) || !l.every((x) => Number(x?.team?.id) > 0 && x.linescores?.length >= 3)) return [];
    const goles = l.map((x) => x.linescores.map((y) => Number(y.value ?? 0))); const tres = goles.map((g) => g.slice(0, 3)); return [{ id: Number(e.id), inicio: Date.parse(e.date), equipos: l.map((x) => Number(x.team.id)), neutral: Boolean(c.neutralSite), q: tres, extra: goles.map((g, k) => marcadorFinal(suma(g), Number(l[k].score)) - suma(tres[k])) }];
  }).sort((a, b) => a.inicio - b.inicio || a.id - b.id);
}
// Lo que cambia ese día: si jugó ayer (casi siempre son dos partidos seguidos contra el mismo).
export function diaNcaah(juegos) { const ultimo = new Map(); return new Map(juegos.map((j) => { const x = j.equipos.map((e) => ayer(j.inicio, ultimo.get(e))); for (const e of j.equipos) ultimo.set(e, j.inicio); return [j.id, { dif: [x[0] - x[1]], suma: [x[0] + x[1]] }]; })); }
export const hoyNcaah = ({ inicio, anteriores }) => { const x = anteriores.map((a) => ayer(inicio, a)); return { dif: [x[0] - x[1]], suma: [x[0] + x[1]] }; };
// Los marcadores no se publican en un fichero: se mide una vez al día, a mediodía, con los de la noche ya terminados.
export const publicadoNcaah = async () => new Date(Date.now() - 12 * 36e5).toISOString().slice(0, 10);
// Las temporadas terminadas ya no cambian: se piden una vez y se guardan.
async function anterioresNcaah(desde, hasta) {
  const CLAVE = 'ncaah-anteriores'; const guardadas = (await q('SELECT mercados FROM tendencia_pesos WHERE deporte = $1', [CLAVE])).rows[0]?.mercados ?? {}; const r = {}; let nuevas = false;
  for (let t = desde; t <= hasta; t++) {
    if (guardadas[t]) { r[t] = guardadas[t]; continue; } const eventos = []; for (const m of MESES) { eventos.push(...((await getJson(`https://site.web.api.espn.com/apis/site/v2/sports/hockey/mens-college-hockey/scoreboard?dates=${Number(m) > 9 ? t - 1 : t}${m}&limit=500`)).events ?? [])); await new Promise((ok) => setTimeout(ok, ESPERA)); }
    r[t] = partidosNcaah(eventos); if (!r[t].length) throw new Error(`hockey universitario ${t}: sin partidos`); nuevas = true;
  }
  if (nuevas) await q('INSERT INTO tendencia_pesos (deporte, casos, mercados) VALUES ($1, $2, $3) ON CONFLICT (deporte) DO UPDATE SET creado = now(), casos = EXCLUDED.casos, mercados = EXCLUDED.mercados', [CLAVE, suma(Object.values(r).map((l) => l.length)), JSON.stringify(r)]); return r;
}
export async function temporadasNcaah(deporte, desde, hasta) {
  const anteriores = await anterioresNcaah(desde, hasta - 1); const DE = "p.deporte = $1 AND p.temporada = $2 AND p.estado = 'final'";
  const [{ rows: partidos }, { rows: filas }] = await Promise.all([q(`SELECT id, inicio, local_id, visitante_id, puntos_local, puntos_visitante, neutral FROM dep_partidos p WHERE ${DE}`, [deporte, hasta]), q(`SELECT c.partido_id, c.equipo_id, c.periodo, c.puntos FROM dep_partido_periodos c JOIN dep_partidos p ON p.deporte = c.deporte AND p.id = c.partido_id WHERE ${DE}`, [deporte, hasta])]);
  const neutral = new Map(partidos.map((p) => [p.id, p.neutral])); const todas = { ...anteriores, [hasta]: juegosDe(partidos, filas, EQUIPOS[deporte]).map((j) => ({ ...j, neutral: neutral.get(j.id) })) };
  return { temporadas: Object.entries(todas).map(([t, juegos]) => ({ t: Number(t), juegos, hoy: diaNcaah(juegos), datos: new Map(juegos.flatMap((j) => j.equipos.map((e, k) => [`${j.id}|${e}`, golesDe(j, k)]))) })), extra: {} };
}
