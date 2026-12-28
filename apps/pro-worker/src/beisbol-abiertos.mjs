// MLB, partido a partido, para el cálculo con rival (cruces.mjs). Cada lanzamiento de la temporada (Statcast) en los datos abiertos de SportsDataverse (https://github.com/sportsdataverse/sportsdataverse-data), CC-BY-4.0. Se publican una vez al día, con la temporada entera.
import { asyncBufferFromUrl, parquetMetadataAsync, parquetRead } from 'hyparquet';
import { compressors } from 'hyparquet-compressors';
import { cambioHoy, conFaltas, faltanHoy, guardable, quienPodia, seguirPlantillas } from './bajas.mjs';
import { q } from './db.mjs';
import { buscarJugador } from './espn-deportes.mjs';
import { columnas, descargar, publicado } from './nba-abiertos.mjs';

const DIA = 864e5; const suma = (v) => v.reduce((a, b) => a + b, 0); const red = (x) => Math.round(x * 1e4) / 1e4;
const NOMBRES = (t) => [`mlb_savant_pitch_movement/mlb_savant_pitch_movement_${t}.parquet`, 'pitcher_id', 'last_name, first_name']; // Statcast no dice cómo se llama cada uno
const BATEADORES = (t) => [`mlb_savant_expected_stats/mlb_savant_expected_stats_${t}.parquet`, 'player_id', 'last_name, first_name'];
const FICHERO = (t) => `https://github.com/sportsdataverse/sportsdataverse-data/releases/download/mlb_statcast/mlb_statcast_${t}.parquet`;
// Equipo en Statcast → id de ESPN.
const EQUIPO = { AZ: 29, ATL: 15, BAL: 1, BOS: 2, CHC: 16, CWS: 4, CIN: 17, CLE: 5, COL: 27, DET: 6, HOU: 18, KC: 7, LAA: 3, LAD: 19, MIA: 28, MIL: 8, MIN: 9, NYM: 21, NYY: 10, ATH: 11, OAK: 11, PHI: 22, PIT: 23, SD: 25, SF: 26, SEA: 12, STL: 24, TB: 30, TEX: 13, TOR: 14, WSH: 20 };

// ───────── de cada lanzamiento a lo que hizo cada lanzador en cada partido ─────────
const COLUMNAS = ['game_pk', 'game_type', 'game_date', 'inning', 'inning_topbot', 'at_bat_number', 'pitcher', 'batter', 'home_team', 'away_team', 'post_home_score', 'post_away_score', 'events', 'description', 'zone', 'launch_speed', 'launch_speed_angle', 'estimated_woba_using_speedangle', 'woba_denom', 'woba_value', 'release_speed', 'pitch_type', 'bb_type', 'delta_run_exp'];
const FALLA = new Set(['swinging_strike', 'swinging_strike_blocked', 'foul_tip', 'missed_bunt']); const BATEA = new Set([...FALLA, 'foul', 'hit_into_play', 'foul_bunt', 'bunt_foul_tip']); const RECTA = new Set(['FF', 'SI', 'FC']); const HIT = { single: 1, double: 2, triple: 3, home_run: 4 };
const SIN_TURNO = new Set(['caught_stealing_2b', 'caught_stealing_3b', 'caught_stealing_home', 'pickoff_1b', 'pickoff_2b', 'pickoff_3b', 'pickoff_caught_stealing_2b', 'pickoff_caught_stealing_3b', 'pickoff_caught_stealing_home', 'stolen_base_2b', 'stolen_base_3b', 'stolen_base_home', 'wild_pitch', 'passed_ball', 'other_out', 'game_advisory', 'runner_double_play', 'truncated_pa']);
const NO_CUENTA = new Set(['walk', 'intent_walk', 'hit_by_pitch', 'sac_fly', 'sac_fly_double_play', 'sac_bunt', 'sac_bunt_double_play', 'catcher_interf']); const DOBLE = new Set(['grounded_into_double_play', 'double_play', 'strikeout_double_play', 'sac_fly_double_play']); const SIN_OUT = new Set(['walk', 'intent_walk', 'hit_by_pitch', 'catcher_interf', 'field_error', 'fielders_choice']);
const mas = (o, k, v = 1) => { o[k] = (o[k] ?? 0) + v; };
// Una fila de Statcast, a su partido. partidos: Map game_pk → { fecha, equipos: [local, visitante], marcador: { entrada: [local, visitante] }, lanzadores: { 'lado|id': cuentas }, bateadores: { 'lado|id': { id, de, xwoba } } }; lado 0: los del local.
export function sumarLanzamiento(partidos, x) {
  if (x.game_type !== 'R') return; let g = partidos.get(x.game_pk); if (!g) partidos.set(x.game_pk, g = { fecha: new Date(x.game_date).toISOString().slice(0, 10), equipos: [EQUIPO[x.home_team], EQUIPO[x.away_team]], marcador: {}, lanzadores: {}, bateadores: {} });
  const c = `${x.inning_topbot === 'Top' ? 0 : 1}|${x.pitcher}`; const p = (g.lanzadores[c] ??= { id: x.pitcher, primero: Infinity }); p.primero = Math.min(p.primero, x.at_bat_number);
  const m = (g.marcador[x.inning] ??= [0, 0]); m[0] = Math.max(m[0], x.post_home_score ?? 0); m[1] = Math.max(m[1], x.post_away_score ?? 0); const d = x.description; const e = x.events;
  mas(p, 'lanzamientos'); if (BATEA.has(d)) mas(p, 'bateados'); if (FALLA.has(d)) mas(p, 'fallados'); if (d === 'called_strike') mas(p, 'cantados'); if (x.zone >= 1 && x.zone <= 9) mas(p, 'en_zona'); if (RECTA.has(x.pitch_type) && x.release_speed) { mas(p, 'rectas'); mas(p, 'velocidad', x.release_speed); } if (x.delta_run_exp !== null) mas(p, 'valor', x.delta_run_exp);
  if (!e) return; if (x.woba_denom) { mas(p, 'woba_de', x.woba_denom); mas(p, 'woba', x.woba_value ?? 0); mas(p, 'xwoba', x.estimated_woba_using_speedangle ?? x.woba_value ?? 0); const b = (g.bateadores[`${x.inning_topbot === 'Top' ? 1 : 0}|${x.batter}`] ??= { id: x.batter }); mas(b, 'de', x.woba_denom); mas(b, 'xwoba', x.estimated_woba_using_speedangle ?? x.woba_value ?? 0); }
  if (x.bb_type) { mas(p, x.bb_type); if (x.launch_speed) { mas(p, 'golpes'); mas(p, 'golpe', x.launch_speed); if (x.launch_speed >= 95) mas(p, 'duros'); if (x.launch_speed_angle === 6) mas(p, 'barriles'); } }
  if (SIN_TURNO.has(e)) return; mas(p, 'turnos'); if (!NO_CUENTA.has(e)) mas(p, 'oficiales'); if (HIT[e]) { mas(p, 'hits'); mas(p, e); mas(p, 'bases', HIT[e]); } else mas(p, 'outs', DOBLE.has(e) ? 2 : e === 'triple_play' ? 3 : SIN_OUT.has(e) ? 0 : 1);
  if (e === 'walk' || e === 'intent_walk') mas(p, 'boletos'); if (e.startsWith('strikeout')) mas(p, 'ponches'); if (e === 'hit_by_pitch') mas(p, 'golpeados'); if (e.startsWith('sac_fly')) mas(p, 'sacrificios'); if (e === 'field_error') mas(p, 'errores'); if (DOBLE.has(e)) mas(p, 'dobles_matanzas');
}
// Lee una temporada por trozos y sin guardar los lanzamientos: son 800.000. null si aún no está publicada.
async function leer(t) {
  const r = await fetch(FICHERO(t), { method: 'HEAD', signal: AbortSignal.timeout(30000) }); if (r.status === 404) return null;
  const file = await asyncBufferFromUrl({ url: FICHERO(t) }); const metadata = await parquetMetadataAsync(file); const hay = new Set(metadata.schema.slice(1).map((x) => x.name)); const faltan = COLUMNAS.filter((c) => !hay.has(c)); if (faltan.length) throw new Error(`Statcast ${t}: faltan columnas ${faltan.join(', ')}`);
  const partidos = new Map(); let desde = 0;
  for (const g of metadata.row_groups) {
    const n = Number(g.num_rows); const cols = Object.fromEntries(COLUMNAS.map((c) => [c, new Array(n).fill(null)]));
    await parquetRead({ file, metadata, compressors, columns: COLUMNAS, rowStart: desde, rowEnd: desde + n, onChunk: ({ columnName, columnData, rowStart }) => { const a = cols[columnName]; for (let i = 0; i < columnData.length; i++) { const v = columnData[i]; a[rowStart + i - desde] = typeof v === 'bigint' ? Number(v) : v ?? null; } } });
    const x = {}; for (let i = 0; i < n; i++) { for (const c of COLUMNAS) x[c] = cols[c][i]; sumarLanzamiento(partidos, x); } desde += n;
  }
  return partidos;
}

// ───────── los indicadores de cada equipo en cada partido ─────────
const TOTALES = ['lanzamientos', 'bateados', 'fallados', 'cantados', 'en_zona', 'rectas', 'velocidad', 'valor', 'woba_de', 'woba', 'xwoba', 'golpes', 'golpe', 'duros', 'barriles', 'ground_ball', 'fly_ball', 'line_drive', 'popup', 'turnos', 'oficiales', 'hits', 'single', 'double', 'triple', 'home_run', 'bases', 'outs', 'boletos', 'ponches', 'golpeados', 'sacrificios', 'errores', 'dobles_matanzas'];
export const juntar = (l) => Object.fromEntries(TOTALES.map((k) => [k, suma(l.map((p) => p[k] ?? 0))])); const entre = (a, b) => (b > 0 ? a / b : null);
// c: lo que hizo un ataque entero (las cuentas de los lanzadores a los que se enfrentó). Los del rival son los que concede.
const INDICADORES = {
  carreras: (c, r) => r, hits: (c) => c.hits, jonrones: (c) => c.home_run, boletos: (c) => c.boletos, ponches: (c) => c.ponches, turnos: (c) => c.turnos, extrabase: (c) => c.double + c.triple + c.home_run, bases: (c) => c.bases, dobles: (c) => c.double, triples: (c) => c.triple, golpeados: (c) => c.golpeados, dobles_matanzas: (c) => c.dobles_matanzas, errores: (c) => c.errores,
  media: (c) => entre(c.hits, c.oficiales), embasado: (c) => entre(c.hits + c.boletos + c.golpeados, c.turnos), slugging: (c) => entre(c.bases, c.oficiales), poder: (c) => entre(c.bases - c.hits, c.oficiales), babip: (c) => entre(c.hits - c.home_run, c.oficiales - c.ponches - c.home_run + c.sacrificios), woba: (c) => entre(c.woba, c.woba_de), xwoba: (c) => entre(c.xwoba, c.woba_de),
  ponches_turno: (c) => entre(c.ponches, c.turnos), boletos_turno: (c) => entre(c.boletos, c.turnos), jonrones_turno: (c) => entre(c.home_run, c.turnos), carreras_embasado: (c, r) => entre(r, c.hits + c.boletos), lanzamientos: (c) => c.lanzamientos, lanzamientos_turno: (c) => entre(c.lanzamientos, c.turnos), batea: (c) => entre(c.bateados, c.lanzamientos), falla: (c) => entre(c.fallados, c.bateados), cantados: (c) => entre(c.cantados, c.lanzamientos), en_zona: (c) => entre(c.en_zona, c.lanzamientos),
  golpe: (c) => entre(c.golpe, c.golpes), duros: (c) => entre(c.duros, c.golpes), barriles: (c) => entre(c.barriles, c.golpes), rodadas: (c) => entre(c.ground_ball, enJuego(c)), elevadas: (c) => entre(c.fly_ball, enJuego(c)), lineas: (c) => entre(c.line_drive, enJuego(c)), globos: (c) => entre(c.popup, enJuego(c)), velocidad: (c) => entre(c.velocidad, c.rectas), valor: (c) => c.valor,
};
const enJuego = (c) => c.ground_ball + c.fly_ball + c.line_drive + c.popup;
export const NOMBRES_MLB = Object.keys(INDICADORES);
export const indicadoresDe = (c, carreras) => { const r = {}; for (const [k, f] of Object.entries(INDICADORES)) { const v = f(c, carreras); if (Number.isFinite(v)) r[k] = red(v); } return r; };

// Statcast da el marcador al acabar cada entrada. deEspn: Map 'fecha|local|visitante|carreras|carreras' → [{ id, inicio, abren }] de los partidos de esta temporada en la base (abren: los dos abridores, { id, nombre } de ESPN); en las anteriores, null y valen los ids de Statcast.
export function partidosMlb(partidos, deEspn = null) {
  const juegos = [];
  for (const [pk, g] of partidos) {
    if (!g.equipos.every(Boolean)) throw new Error(`Statcast: equipo desconocido en el partido ${pk}`); const entradas = Object.keys(g.marcador).map(Number); const ac = [[0, 0]]; for (let i = 1; i <= 9; i++) ac.push(g.marcador[i] ? [0, 1].map((k) => Math.max(ac.at(-1)[k], g.marcador[i][k])) : ac.at(-1)); const final = [0, 1].map((k) => Math.max(...entradas.map((i) => g.marcador[i][k]))); if (final[0] === final[1]) continue;
    const de = [0, 1].map((k) => Object.entries(g.lanzadores).filter(([c]) => c[0] === String(k)).map(([, p]) => p).sort((a, b) => a.primero - b.primero)); if (de.some((l) => !l.length)) continue;
    let id = pk; let inicio = Date.parse(`${g.fecha}T18:00:00Z`);
    if (deEspn) { const x = [0, -1, 1].map((d) => deEspn.get([new Date(Date.parse(g.fecha) + d * DIA).toISOString().slice(0, 10), ...g.equipos, ...final].join('|'))).find((l) => l?.length)?.shift(); if (!x) continue; ({ id, inicio } = x); de.forEach((l, k) => { l[0].espn = x.abren[k]; }); }
    juegos.push({ id, inicio, equipos: g.equipos, neutral: false, q: [0, 1].map((k) => ac.slice(1).map((m, i) => m[k] - ac[i][k])), extra: [0, 1].map((k) => final[k] - ac[9][k]), final, lanzadores: de, bateadores: [0, 1].map((k) => Object.entries(g.bateadores).filter(([c]) => c[0] === String(k)).map(([, b]) => b)) });
  }
  return juegos.sort((a, b) => a.inicio - b.inicio || a.id - b.id);
}
// Lo que hizo cada equipo al batear: Map 'partido|equipo' → { indicador: n }.
const datosDe = (juegos) => new Map(juegos.flatMap((j) => j.equipos.map((e, k) => [`${j.id}|${e}`, indicadoresDe(juntar(j.lanzadores[1 - k]), j.final[k])])));

// ───────── lo que cambia ese día: el lanzador que abre y el estadio ─────────
// Un lanzador vale lo que concede en nueve cuentas, con lo último pesando más; el que lleva poco parte de lo que hace un desconocido (algo peor que el abridor normal). Lo que cuenta en el partido es cuánto cambia respecto a los que abren normalmente con su equipo.
// peso: cuántos bateadores (o lanzamientos, o salidas) hacen falta para fiarse de lo suyo. peor: cuánto peor que el normal es un desconocido.
const CUENTAS = [
  { de: (p) => [p.ponches, p.turnos], peso: 105, peor: 0.96 }, { de: (p) => [(p.boletos ?? 0) + (p.golpeados ?? 0), p.turnos], peso: 180, peor: 1.05 }, { de: (p) => [p.home_run, p.turnos], peso: 600, peor: 1.05 }, { de: (p) => [p.hits, p.turnos], peso: 450, peor: 1.02 }, { de: (p) => [p.xwoba, p.woba_de], peso: 300, peor: 1.03 },
  { de: (p) => [p.outs, 1], peso: 6, peor: 0.93 }, { de: (p) => [p.fallados, p.bateados], peso: 450, peor: 0.96 }, { de: (p) => [p.ground_ball, p.turnos], peso: 225, peor: 1 }, { de: (p) => [p.valor, p.lanzamientos], peso: 1200, peor: 1 },
];
const VIDA = 150; const RECIENTES = 200;
const mitad = (dias, vida) => 0.5 ** (dias / vida); const ponderada = (l, inicio, vida) => { const w = l.map(([i]) => mitad((inicio - i) / DIA, vida)); return [suma(l.map(([, x], i) => w[i] * x)), suma(w)]; };
// Las carreras de más (o de menos) que se hacen en cada estadio. Se comparan con las que hay en los partidos de esos dos equipos fuera de su casa: lo que hacen sin ese estadio. media: carreras de un partido normal; freno: partidos que hacen falta para fiarse de lo suyo.
export function seguirEstadios({ media, freno }) {
  const estadios = new Map(); const fuera = new Map(); const de = (m, k) => m.get(k) || m.set(k, []).get(k); const normalDe = (e, inicio) => { const [a, b] = ponderada(de(fuera, e).slice(-120), inicio, 120); return (a + freno * media) / (b + freno); };
  const valor = (e, inicio) => { const [a, b] = ponderada((estadios.get(e) ?? []).slice(-300), inicio, 500); return a / (b + 60); };
  return { de: valor, todos: (inicio) => Object.fromEntries([...estadios.keys()].map((e) => [e, red(valor(e, inicio))])), sumar: ([local, visitante], inicio, total, neutral = false) => { if (!neutral) de(estadios, local).push([inicio, total - (normalDe(local, inicio) + normalDe(visitante, inicio)) / 2]); de(fuera, visitante).push([inicio, total]); } };
}
// temporadas: [{ t, juegos }] en orden; nombres: Map id de Statcast → nombre. Le pone a cada partido lo suyo (hoy) y devuelve cómo están hoy los lanzadores, los equipos y los estadios, para los partidos que vienen.
export function diaMlb(temporadas, nombres = new Map(), ahora = Date.now()) {
  const todos = temporadas.flatMap((x) => x.juegos); const abren = todos.flatMap((j) => j.lanzadores.map((l) => l[0])); const normal = CUENTAS.map(({ de }) => { const v = abren.map((p) => de(p).map((n) => n ?? 0)); return suma(v.map(([a]) => a)) / suma(v.map(([, b]) => b)); }); const desconocido = normal.map((n, i) => n * CUENTAS[i].peor);
  const deEspn = new Map(); const salidas = new Map(); const abridores = new Map(); const estadios = seguirEstadios({ media: 9, freno: 30 }); const de = (m, k) => m.get(k) || m.set(k, []).get(k);
  const valor = (id, inicio) => { const l = (salidas.get(id) ?? []).slice(-60); const w = l.map((s) => mitad((inicio - s.inicio) / DIA, VIDA)); return CUENTAS.map(({ peso }, i) => (suma(l.map((s, n) => w[n] * s.v[i][0])) + peso * desconocido[i]) / (suma(l.map((s, n) => w[n] * s.v[i][1])) + peso)); };
  const media = (e, inicio) => { const l = (abridores.get(e) ?? []).slice(-30).filter((x) => inicio - x.inicio < RECIENTES * DIA); if (!l.length) return null; const w = l.map((x) => mitad((inicio - x.inicio) / DIA, 60)); return normal.map((_, i) => suma(l.map((x, n) => w[n] * x.v[i])) / suma(w)); };
  for (const j of todos) {
    const v = j.lanzadores.map((l) => valor(l[0].id, j.inicio)); const m = j.equipos.map((e, k) => media(e, j.inicio) ?? v[k]); j.hoy = rasgosHoy(v.map((x, k) => x.map((n, i) => n - m[k][i])), estadios.de(j.equipos[0], j.inicio));
    estadios.sumar(j.equipos, j.inicio, suma(j.final));
    j.lanzadores.forEach((l, k) => { if (l[0].espn) deEspn.set(l[0].id, l[0].espn); de(abridores, j.equipos[k]).push({ inicio: j.inicio, v: v[k] }); de(salidas, l[0].id).push({ inicio: j.inicio, equipo: j.equipos[k], v: CUENTAS.map(({ de: f }) => f(l[0]).map((n) => n ?? 0)) }); });
  }
  const equipos = [...abridores.keys()]; const ultimo = todos.at(-1)?.inicio ?? ahora; const cuando = Math.max(ahora, ultimo);
  return { desconocido: desconocido.map(red), lanzadores: [...salidas].filter(([id, l]) => cuando - l.at(-1).inicio < 730 * DIA && (deEspn.has(id) || nombres.has(id))).map(([id, l]) => ({ id: deEspn.get(id)?.id ?? null, nombre: deEspn.get(id)?.nombre ?? nombres.get(id), equipo: l.at(-1).equipo, v: valor(id, cuando).map(red) })), medias: Object.fromEntries(equipos.map((e) => { const l = abridores.get(e); return [e, media(e, l.at(-1).inicio).map(red)]; })), estadios: estadios.todos(cuando) };
}
// Los bateadores que faltan. Cada uno vale las carreras que añade en un partido, por la calidad de sus golpes, sobre las que añade un suplente. Les pone a los partidos lo que pierde o recupera cada equipo y devuelve la plantilla de cada uno. nombres: Map id de Statcast → nombre.
const SUPLENTE = 0.29; const POR_CARRERA = 1.2; const PLANTILLA = { columnas: 1, vida: 120, freno: 50, ventana: 200, habitual: 0 };
export function faltasMlb(temporadas, nombres = new Map()) {
  const todos = temporadas.flatMap((x) => x.juegos); const s = seguirPlantillas(PLANTILLA); const podian = quienPodia(todos.map((j) => ({ equipos: j.equipos, jugaron: j.bateadores.map((l) => l.map((b) => b.id)) })));
  todos.forEach((j, i) => { j.hoy = conFaltas(j.hoy, j.equipos.map((e, k) => s.cambio(e, podian(i, k)))); j.equipos.forEach((e, k) => s.sumar(e, j.bateadores[k].map((b) => ({ id: b.id, v: [(b.xwoba - SUPLENTE * b.de) / POR_CARRERA] })))); });
  return Object.fromEntries([...new Set(todos.flatMap((j) => j.equipos))].map((e) => [e, guardable(s.plantilla(e)).map((b) => ({ ...b, nombre: nombres.get(b.id) ?? '' }))]));
}
const rasgosHoy = ([a, b], estadio) => ({ dif: a.map((x, i) => x - b[i]), suma: [...a.map((x, i) => x + b[i]), estadio] });
// Lo de un partido que viene. extra: lo que devolvió diaMlb (se guarda con el modelo); abridores: [{ id, nombre } o null, …] de ESPN. El que aún no se ha anunciado no cambia nada: se cuenta con lo normal de su equipo.
export function hoyMlb(extra, { equipos, neutral, abridores, bajas }) {
  const cambio = equipos.map((e, k) => {
    const a = abridores?.[k]; const m = extra.medias[e]; if (!a || !m) return extra.desconocido.map(() => 0); const l = extra.lanzadores.find((x) => x.id === a.id) ?? buscarJugador(a.nombre, extra.lanzadores.filter((x) => x.equipo === e)) ?? buscarJugador(a.nombre, extra.lanzadores); return (l?.v ?? extra.desconocido).map((x, i) => x - m[i]);
  });
  return conFaltas(rasgosHoy(cambio, neutral ? 0 : extra.estadios[equipos[0]] ?? 0), equipos.map((e) => cambioHoy(extra.plantillas?.[e], 1, faltanHoy(extra.plantillas?.[e], e, bajas))));
}

// ───────── lo que usa rival-indicadores.mjs ─────────
export async function publicadoMlb(deporte, t) { try { return `${t}:${new Date(await publicado(FICHERO(t))).toISOString()}`; } catch (e) { if (!/HTTP 404/.test(e.message)) throw e; return `${t}:${new Date(await publicado(FICHERO(t - 1))).toISOString()}`; } }
async function partidosEspn(t) {
  const { rows } = await q(`SELECT p.id, p.inicio, to_char(p.inicio AT TIME ZONE 'America/New_York', 'YYYY-MM-DD') AS fecha, p.local_id, p.visitante_id, p.puntos_local, p.puntos_visitante, (SELECT json_object_agg(jp.equipo_id, json_build_object('id', j.id, 'nombre', j.nombre)) FROM dep_jugador_partido jp JOIN dep_jugadores j ON j.deporte = jp.deporte AND j.id = jp.jugador_id WHERE jp.deporte = p.deporte AND jp.partido_id = p.id AND jp.stats ? 'abre') AS abren
    FROM dep_partidos p WHERE p.deporte = 'mlb' AND p.temporada = $1 AND p.estado = 'final' ORDER BY p.inicio, p.id`, [t]);
  return Map.groupBy(rows.map((r) => ({ id: r.id, inicio: new Date(r.inicio).getTime(), abren: [r.local_id, r.visitante_id].map((e) => r.abren?.[e] ?? null), clave: [r.fecha, r.local_id, r.visitante_id, r.puntos_local, r.puntos_visitante].join('|') })), (r) => r.clave);
}
// Cómo se llaman los lanzadores (o los bateadores) de las dos últimas temporadas: Map id de Statcast → nombre. Los que ya han abierto esta temporada salen de ESPN.
async function nombresDe(temporadas, de = NOMBRES) {
  const m = new Map(); for (const [ruta, id, nombre] of temporadas.map(de)) { const b = await descargar(ruta); if (!b) continue; const x = await columnas(b, [id, nombre]); for (let i = 0; i < x.n; i++) m.set(x[id][i], x[nombre][i].split(', ').reverse().join(' ')); } return m; // "Skubal, Tarik"
}
// Las temporadas de `desde` a `hasta`: { temporadas: [{ t, juegos, datos, hoy }], extra }, como las quiere ajustarCruces(). La última puede no haber empezado.
export async function temporadasMlb(deporte, desde, hasta) {
  const temporadas = [];
  for (let t = desde; t <= hasta; t++) { const crudo = await leer(t); if (!crudo && t < hasta) throw new Error(`Statcast ${t}: no está publicada`); const juegos = crudo ? partidosMlb(crudo, t === hasta ? await partidosEspn(t) : null) : []; temporadas.push({ t, juegos, datos: datosDe(juegos) }); }
  const extra = diaMlb(temporadas, await nombresDe([hasta - 1, hasta])); extra.plantillas = faltasMlb(temporadas, await nombresDe([hasta - 1, hasta], BATEADORES)); return { temporadas: temporadas.map(({ t, juegos, datos }) => ({ t, juegos: juegos.map(({ id, inicio, equipos, neutral, q: porEntrada, extra: e }) => ({ id, inicio, equipos, neutral, q: porEntrada, extra: e })), datos, hoy: new Map(juegos.map((j) => [j.id, j.hoy])) })), extra };
}
