// MLB, partido a partido, para el cálculo con rival (cruces.mjs). Cada lanzamiento de la temporada (Statcast) en los datos abiertos de SportsDataverse (https://github.com/sportsdataverse/sportsdataverse-data), CC-BY-4.0. Se publican una vez al día, con la temporada entera.
import { asyncBufferFromUrl, parquetMetadataAsync, parquetRead } from 'hyparquet';
import { compressors } from 'hyparquet-compressors';
import { CUENTAS_BEISBOL, decidir, filasBeisbol, sumarCorredores } from './beisbol-jugadores.mjs';
import { cambioHoy, conFaltas, faltanHoy, guardable, quienPodia, seguirPlantillas } from './bajas.mjs';
import { q } from './db.mjs';
import { buscarJugador } from './espn-deportes.mjs';
import { columnas, descargar, publicado } from './nba-abiertos.mjs';

const DIA = 864e5; const suma = (v) => v.reduce((a, b) => a + b, 0); const red = (x) => Math.round(x * 1e4) / 1e4;
const NOMBRES = (t) => [`mlb_savant_pitch_movement/mlb_savant_pitch_movement_${t}.parquet`, 'pitcher_id', 'last_name, first_name']; // Statcast solo dice cómo se llama el bateador
const FICHERO = (t) => `https://github.com/sportsdataverse/sportsdataverse-data/releases/download/mlb_statcast/mlb_statcast_${t}.parquet`; const CORREDORES = (t) => `mlb_runners/mlb_runners_${t}.parquet`;
// Equipo en Statcast → id de ESPN.
const EQUIPO = { AZ: 29, ATL: 15, BAL: 1, BOS: 2, CHC: 16, CWS: 4, CIN: 17, CLE: 5, COL: 27, DET: 6, HOU: 18, KC: 7, LAA: 3, LAD: 19, MIA: 28, MIL: 8, MIN: 9, NYM: 21, NYY: 10, ATH: 11, OAK: 11, PHI: 22, PIT: 23, SD: 25, SF: 26, SEA: 12, STL: 24, TB: 30, TEX: 13, TOR: 14, WSH: 20 };

// ───────── de cada lanzamiento a lo que hizo cada lanzador en cada partido ─────────
const COLUMNAS = ['game_pk', 'game_type', 'game_date', 'inning', 'inning_topbot', 'at_bat_number', 'pitcher', 'batter', 'home_team', 'away_team', 'post_home_score', 'post_away_score', 'events', 'description', 'zone', 'launch_speed', 'launch_speed_angle', 'estimated_woba_using_speedangle', 'woba_denom', 'woba_value', 'release_speed', 'pitch_type', 'bb_type', 'delta_run_exp', 'on_1b', 'on_2b', 'on_3b', 'hit_location', 'player_name', 'fielder_2', 'fielder_3', 'fielder_4', 'fielder_5', 'fielder_6', 'fielder_7', 'fielder_8', 'fielder_9'];
const MOVIMIENTOS = ['game_pk', 'at_bat_index', 'runner_id', 'start_base', 'end_base', 'is_out', 'event_type', 'movement_reason', 'rbi', 'earned', 'responsible_pitcher_id'];
const FALLA = new Set(['swinging_strike', 'swinging_strike_blocked', 'foul_tip', 'missed_bunt']); const BATEA = new Set([...FALLA, 'foul', 'hit_into_play', 'foul_bunt', 'bunt_foul_tip']); const RECTA = new Set(['FF', 'SI', 'FC']); const HIT = { single: 1, double: 2, triple: 3, home_run: 4 };
const SIN_TURNO = new Set(['caught_stealing_2b', 'caught_stealing_3b', 'caught_stealing_home', 'pickoff_1b', 'pickoff_2b', 'pickoff_3b', 'pickoff_caught_stealing_2b', 'pickoff_caught_stealing_3b', 'pickoff_caught_stealing_home', 'stolen_base_2b', 'stolen_base_3b', 'stolen_base_home', 'wild_pitch', 'passed_ball', 'other_out', 'game_advisory', 'runner_double_play', 'truncated_pa']);
const NO_CUENTA = new Set(['walk', 'intent_walk', 'hit_by_pitch', 'sac_fly', 'sac_fly_double_play', 'sac_bunt', 'sac_bunt_double_play', 'catcher_interf']); const DOBLE = new Set(['grounded_into_double_play', 'double_play', 'strikeout_double_play', 'sac_fly_double_play']); const SIN_OUT = new Set(['walk', 'intent_walk', 'hit_by_pitch', 'catcher_interf', 'field_error', 'fielders_choice']);
const mas = (o, k, v = 1) => { o[k] = (o[k] ?? 0) + v; };
const BOLA = new Set(['ball', 'blocked_ball', 'automatic_ball', 'pitchout', 'hit_by_pitch']); const DEFENSORES = [2, 3, 4, 5, 6, 7, 8, 9];
// Una fila de Statcast, a su partido. partidos: Map game_pk → { fecha, equipos: [local, visitante], marcador: { entrada: [local, visitante] }, lanzadores: { 'lado|id': cuentas }, bateadores: { 'lado|id': cuentas }, turnos: { turno: { k, b, p, r, despues } } }; lado 0: los del local. Lo que pasa en cada turno se apunta al bateador y al lanzador, con los mismos nombres; y la defensa, a quien la hace.
export function sumarLanzamiento(partidos, x) {
  if (x.game_type !== 'R') return; let g = partidos.get(x.game_pk); if (!g) partidos.set(x.game_pk, g = { fecha: new Date(x.game_date).toISOString().slice(0, 10), equipos: [EQUIPO[x.home_team], EQUIPO[x.away_team]], marcador: {}, lanzadores: {}, bateadores: {}, turnos: {} });
  const k = x.inning_topbot === 'Top' ? 1 : 0; const p = (g.lanzadores[`${1 - k}|${x.pitcher}`] ??= { id: x.pitcher, primero: Infinity }); p.primero = Math.min(p.primero, x.at_bat_number); const b = (g.bateadores[`${k}|${x.batter}`] ??= { id: x.batter }); b.primero = Math.min(b.primero ?? Infinity, x.at_bat_number); const los2 = (c, v = 1) => { mas(p, c, v); mas(b, c, v); };
  const local = x.post_home_score ?? 0; const visita = x.post_away_score ?? 0; const m = (g.marcador[x.inning] ??= [0, 0]); m[0] = Math.max(m[0], local); m[1] = Math.max(m[1], visita); const t = (g.turnos[x.at_bat_number] ??= { k, b: x.batter, p: x.pitcher, r: x.fielder_2, despues: [0, 0] }); t.despues[0] = Math.max(t.despues[0], local); t.despues[1] = Math.max(t.despues[1], visita); const d = x.description; const e = x.events;
  los2('lanzamientos'); if (!BOLA.has(d)) los2('strikes'); if (BATEA.has(d)) los2('bateados'); if (FALLA.has(d)) los2('fallados'); if (d === 'called_strike') los2('cantados'); if (x.zone >= 1 && x.zone <= 9) los2('en_zona'); if (RECTA.has(x.pitch_type) && x.release_speed) { mas(p, 'rectas'); mas(p, 'velocidad', x.release_speed); } if (x.delta_run_exp !== null) los2('valor', x.delta_run_exp);
  if (!e) return; if (x.woba_denom) { los2('woba_de', x.woba_denom); los2('woba', x.woba_value ?? 0); los2('xwoba', x.estimated_woba_using_speedangle ?? x.woba_value ?? 0); }
  if (x.bb_type) { los2(x.bb_type); if (x.launch_speed) { los2('golpes'); los2('golpe', x.launch_speed); if (x.launch_speed >= 95) los2('duros'); if (x.launch_speed_angle === 6) los2('barriles'); } }
  if (SIN_TURNO.has(e)) return; los2('turnos'); if (!NO_CUENTA.has(e)) los2('oficiales'); const outs = HIT[e] || SIN_OUT.has(e) ? 0 : DOBLE.has(e) ? 2 : e === 'triple_play' ? 3 : 1; if (HIT[e]) { los2('hits'); los2(e); los2('bases', HIT[e]); } else if (outs) { mas(p, 'outs', outs); mas(b, 'outs', outs); if (x.bb_type) los2(x.bb_type === 'ground_ball' ? 'rodados' : 'elevados'); mas(b, 'en_base', [x.on_1b, x.on_2b, x.on_3b].filter(Boolean).length); }
  if (e === 'walk' || e === 'intent_walk') los2('boletos'); if (e === 'intent_walk') los2('intencionados'); if (e.startsWith('strikeout')) los2('ponches'); if (e === 'hit_by_pitch') los2('golpeados'); if (e.startsWith('sac_fly')) los2('sacrificios'); if (e.startsWith('sac_bunt')) los2('toques'); if (e === 'field_error') los2('errores'); if (DOBLE.has(e)) los2('dobles_matanzas');
  const de = (n) => { const id = x[`fielder_${n}`]; return id ? (g.bateadores[`${1 - k}|${id}`] ??= { id }) : null; }; for (const n of DEFENSORES) { const f = de(n); if (!f) continue; if (outs) mas(f, 'defensa', outs); mas((f.donde ??= {}), n); }
  const n = e.startsWith('strikeout') ? 2 : Number(x.hit_location) || 0; const f = n >= 2 && !HIT[e] ? de(n) : null; if (!f) return; if (e === 'field_error') { mas(f, 'fallos'); mas(f, 'lances'); } else if (outs) { mas(f, 'lances'); mas(f, x.bb_type === 'ground_ball' ? 'asistencias' : 'puestas'); if (DOBLE.has(e)) mas(f, 'jugadas_dobles'); if (e === 'triple_play') mas(f, 'jugadas_triples'); }
}
// Lee una temporada por trozos y sin guardar los lanzamientos: son 800.000. null si aún no está publicada. nombres: Map donde se apunta cómo se llama cada bateador.
async function leer(t, nombres) {
  const r = await fetch(FICHERO(t), { method: 'HEAD', signal: AbortSignal.timeout(30000) }); if (r.status === 404) return null;
  const file = await asyncBufferFromUrl({ url: FICHERO(t) }); const metadata = await parquetMetadataAsync(file); const hay = new Set(metadata.schema.slice(1).map((x) => x.name)); const faltan = COLUMNAS.filter((c) => !hay.has(c)); if (faltan.length) throw new Error(`Statcast ${t}: faltan columnas ${faltan.join(', ')}`);
  const partidos = new Map(); let desde = 0;
  for (const g of metadata.row_groups) {
    const n = Number(g.num_rows); const cols = Object.fromEntries(COLUMNAS.map((c) => [c, new Array(n).fill(null)]));
    await parquetRead({ file, metadata, compressors, columns: COLUMNAS, rowStart: desde, rowEnd: desde + n, onChunk: ({ columnName, columnData, rowStart }) => { const a = cols[columnName]; for (let i = 0; i < columnData.length; i++) { const v = columnData[i]; a[rowStart + i - desde] = typeof v === 'bigint' ? Number(v) : v ?? null; } } });
    const x = {}; for (let i = 0; i < n; i++) { for (const c of COLUMNAS) x[c] = cols[c][i]; sumarLanzamiento(partidos, x); if (x.player_name && !nombres.has(x.batter)) nombres.set(x.batter, alDerecho(x.player_name)); } desde += n;
  }
  const b = await descargar(CORREDORES(t)); if (!b) return partidos; const c = await columnas(b, MOVIMIENTOS); const por = new Map(); for (let i = 0; i < c.n; i++) { const g = partidos.get(c.game_pk[i]); if (g) (por.get(g) ?? por.set(g, []).get(g)).push(i); }
  for (const [g, l] of por) { sumarCorredores(g, l.map((i) => Object.fromEntries(MOVIMIENTOS.map((k) => [k, c[k][i]])))); g.corridos = true; } return partidos;
}

// ───────── los indicadores de cada equipo en cada partido ─────────
const TOTALES = CUENTAS_BEISBOL; export const juntar = (l) => Object.fromEntries(TOTALES.map((k) => [k, suma(l.map((p) => p[k] ?? 0))])); const entre = (a, b) => (b > 0 ? a / b : null); const enJuego = (c) => c.ground_ball + c.fly_ball + c.line_drive + c.popup; const embasado = (c) => entre(c.hits + c.boletos + c.golpeados, c.oficiales + c.boletos + c.golpeados + c.sacrificios); const slugging = (c) => entre(c.bases, c.oficiales);
// c: lo que hizo un ataque entero (las cuentas de los lanzadores a los que se enfrentó); r: sus carreras. Los del rival son los que concede.
const ATAQUE = {
  carreras: (c, r) => r, hits: (c) => c.hits, sencillos: (c) => c.single, dobles: (c) => c.double, triples: (c) => c.triple, jonrones: (c) => c.home_run, extrabase: (c) => c.double + c.triple + c.home_run, bases: (c) => c.bases, turnos: (c) => c.turnos, oficiales: (c) => c.oficiales, boletos: (c) => c.boletos, intencionados: (c) => c.intencionados, golpeados: (c) => c.golpeados, ponches: (c) => c.ponches, toques: (c) => c.toques, sacrificios: (c) => c.sacrificios, dobles_matanzas: (c) => c.dobles_matanzas, errores: (c) => c.errores,
  rodados: (c) => c.rodados, elevados: (c) => c.elevados, rodados_elevados: (c) => entre(c.rodados, c.elevados), robos: (c) => c.robos, cazados: (c) => c.cazados, robos_acierto: (c) => entre(c.robos, c.robos + c.cazados), en_base: (c, r) => Math.max(0, c.turnos - r - c.outs), limpias: (c) => c.limpias, descontrolados: (c) => c.descontrolados, balks: (c) => c.balks, sorprendidos: (c) => c.sorprendidos,
  media: (c) => entre(c.hits, c.oficiales), embasado, slugging, ops: (c) => embasado(c) + slugging(c), poder: (c) => entre(c.bases - c.hits, c.oficiales), babip: (c) => entre(c.hits - c.home_run, c.oficiales - c.ponches - c.home_run + c.sacrificios), woba: (c) => entre(c.woba, c.woba_de), xwoba: (c) => entre(c.xwoba, c.woba_de), valor: (c) => c.valor,
  ponches_turno: (c) => entre(c.ponches, c.turnos), boletos_turno: (c) => entre(c.boletos, c.turnos), jonrones_turno: (c) => entre(c.home_run, c.turnos), jonrones_oficial: (c) => entre(c.home_run, c.oficiales), ponches_boleto: (c) => entre(c.ponches, c.boletos), carreras_embasado: (c, r) => entre(r, c.hits + c.boletos),
  carreras_entrada: (c, r) => entre(r, c.outs), limpias_entrada: (c) => entre(c.limpias, c.outs), embasados_entrada: (c) => entre(c.hits + c.boletos, c.outs), hits_entrada: (c) => entre(c.hits, c.outs), ponches_entrada: (c) => entre(c.ponches, c.outs), boletos_entrada: (c) => entre(c.boletos, c.outs), jonrones_entrada: (c) => entre(c.home_run, c.outs), lanzamientos_entrada: (c) => entre(c.lanzamientos, c.outs),
  lanzamientos: (c) => c.lanzamientos, lanzamientos_turno: (c) => entre(c.lanzamientos, c.turnos), strikes: (c) => entre(c.strikes, c.lanzamientos), batea: (c) => entre(c.bateados, c.lanzamientos), falla: (c) => entre(c.fallados, c.bateados), cantados: (c) => entre(c.cantados, c.lanzamientos), en_zona: (c) => entre(c.en_zona, c.lanzamientos),
  golpe: (c) => entre(c.golpe, c.golpes), duros: (c) => entre(c.duros, c.golpes), barriles: (c) => entre(c.barriles, c.golpes), rodadas: (c) => entre(c.ground_ball, enJuego(c)), elevadas: (c) => entre(c.fly_ball, enJuego(c)), lineas: (c) => entre(c.line_drive, enJuego(c)), globos: (c) => entre(c.popup, enJuego(c)), velocidad: (c) => entre(c.velocidad, c.rectas),
};
// b: las cuentas de sus bateadores, también en defensa; p: las de los que lanzaron con él, y lo que se decidió en el partido (decidir, beisbol-jugadores.mjs).
const PROPIOS = {
  impulsadas: (b) => b.impulsadas, victoria: (b) => b.victoria, lances: (b) => b.lances, puestas: (b) => b.puestas, asistencias: (b) => b.asistencias, fildeo: (b) => entre(b.lances - b.fallos, b.lances), rango: (b, p) => entre(b.lances - b.fallos, p.outs), jugadas_dobles: (b) => b.jugadas_dobles, jugadas_triples: (b) => b.jugadas_triples, pasados: (b) => b.pasados,
  gana: (b, p) => p.gana, salvados: (b, p) => p.salvados, sostenidos: (b, p) => p.sostenidos, malogrados: (b, p) => p.malogrados, completo: (b, p) => p.completo, blanqueo: (b, p) => p.blanqueo, calidad: (b, p) => p.calidad,
};
export const NOMBRES_MLB = [...Object.keys(ATAQUE), ...Object.keys(PROPIOS)];
export const indicadoresDe = (c, carreras, b = null, p = null) => { const r = {}; const poner = (k, v) => { if (Number.isFinite(v)) r[k] = red(v); }; for (const [k, f] of Object.entries(ATAQUE)) poner(k, f(c, carreras)); if (b) for (const [k, f] of Object.entries(PROPIOS)) poner(k, f(b, p)); return r; };

// Statcast da el marcador al acabar cada entrada. deEspn: Map 'fecha|local|visitante|carreras|carreras' → [{ id, inicio, abren }] de los partidos de esta temporada en la base (abren: los dos abridores, { id, nombre } de ESPN); en las anteriores, null y valen los ids de Statcast.
export function partidosMlb(partidos, deEspn = null) {
  const juegos = [];
  for (const [pk, g] of partidos) {
    if (!g.equipos.every(Boolean)) throw new Error(`Statcast: equipo desconocido en el partido ${pk}`); const entradas = Object.keys(g.marcador).map(Number); const ac = [[0, 0]]; for (let i = 1; i <= 9; i++) ac.push(g.marcador[i] ? [0, 1].map((k) => Math.max(ac.at(-1)[k], g.marcador[i][k])) : ac.at(-1)); const final = [0, 1].map((k) => Math.max(...entradas.map((i) => g.marcador[i][k]))); if (final[0] === final[1]) continue;
    const de = [0, 1].map((k) => Object.entries(g.lanzadores).filter(([c]) => c[0] === String(k)).map(([, p]) => p).sort((a, b) => a.primero - b.primero)); if (de.some((l) => !l.length)) continue;
    let id = pk; let inicio = Date.parse(`${g.fecha}T18:00:00Z`);
    if (deEspn) { const x = [0, -1, 1].map((d) => deEspn.get([new Date(Date.parse(g.fecha) + d * DIA).toISOString().slice(0, 10), ...g.equipos, ...final].join('|'))).find((l) => l?.length)?.shift(); if (!x) continue; ({ id, inicio } = x); de.forEach((l, k) => { l[0].espn = x.abren[k]; }); }
    const batean = [0, 1].map((k) => Object.entries(g.bateadores).filter(([c]) => c[0] === String(k)).map(([, b]) => b)); const orden = Object.entries(g.turnos).sort(([a], [b]) => a - b).map(([, t]) => t); const cierra = orden.at(-1); if (cierra.k === 0 && final[0] > final[1] && orden.length > 1 && orden.at(-2).despues[0] <= orden.at(-2).despues[1]) { const b = batean[0].find((x) => x.id === cierra.b); if (b) b.victoria = 1; } // el que la gana en el último turno
    const decide = decidir(de, orden, final); const cuentas = [0, 1].map((k) => indicadoresDe(juntar(de[1 - k]), final[k], g.corridos ? juntar(batean[k]) : null, { ...juntar(de[k]), ...decide[k] })); if (!g.corridos) for (const c of cuentas) for (const k of ['robos', 'cazados', 'robos_acierto', 'limpias', 'limpias_entrada', 'descontrolados', 'balks', 'sorprendidos']) delete c[k]; // los movimientos de ese partido aún no están publicados
    juegos.push({ id, inicio, equipos: g.equipos, neutral: false, q: [0, 1].map((k) => ac.slice(1).map((m, i) => m[k] - ac[i][k])), extra: [0, 1].map((k) => final[k] - ac[9][k]), final, lanzadores: de.map((l) => l.map(({ id: x, espn, primero, ...o }) => ({ id: x, espn, primero, ...Object.fromEntries(DE_LANZADOR.map((c) => [c, o[c] ?? 0])) }))), bateadores: batean.map((l) => l.filter((b) => b.woba_de > 0).map((b) => ({ id: b.id, de: b.woba_de, xwoba: b.xwoba }))), cuentas, gente: g.corridos ? filasBeisbol(batean, de) : null });
  }
  return juegos.sort((a, b) => a.inicio - b.inicio || a.id - b.id);
}
// Lo que hizo cada equipo: Map 'partido|equipo' → { indicador: n }.
const datosDe = (juegos) => new Map(juegos.flatMap((j) => j.equipos.map((e, k) => [`${j.id}|${e}`, j.cuentas[k]])));

// ───────── lo que cambia ese día: el lanzador que abre y el estadio ─────────
// Un lanzador vale lo que concede en nueve cuentas, con lo último pesando más; el que lleva poco parte de lo que hace un desconocido (algo peor que el abridor normal). Lo que cuenta en el partido es cuánto cambia respecto a los que abren normalmente con su equipo.
// peso: cuántos bateadores (o lanzamientos, o salidas) hacen falta para fiarse de lo suyo. peor: cuánto peor que el normal es un desconocido.
const CUENTAS = [
  { de: (p) => [p.ponches, p.turnos], peso: 105, peor: 0.96 }, { de: (p) => [(p.boletos ?? 0) + (p.golpeados ?? 0), p.turnos], peso: 180, peor: 1.05 }, { de: (p) => [p.home_run, p.turnos], peso: 600, peor: 1.05 }, { de: (p) => [p.hits, p.turnos], peso: 450, peor: 1.02 }, { de: (p) => [p.xwoba, p.woba_de], peso: 300, peor: 1.03 },
  { de: (p) => [p.outs, 1], peso: 6, peor: 0.93 }, { de: (p) => [p.fallados, p.bateados], peso: 450, peor: 0.96 }, { de: (p) => [p.ground_ball, p.turnos], peso: 225, peor: 1 }, { de: (p) => [p.valor, p.lanzamientos], peso: 1200, peor: 1 },
];
const DE_LANZADOR = ['ponches', 'turnos', 'boletos', 'golpeados', 'home_run', 'hits', 'xwoba', 'woba_de', 'outs', 'fallados', 'bateados', 'ground_ball', 'valor', 'lanzamientos']; // lo que usan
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
const ESTADIO = CUENTAS.length; // dónde va el estadio en `suma`
const rasgosHoy = ([a, b], estadio) => ({ dif: a.map((x, i) => x - b[i]), suma: [...a.map((x, i) => x + b[i]), estadio] });
// Lo de un partido que viene. extra: lo que devolvió diaMlb (se guarda con el modelo); abridores: [{ id, nombre } o null, …] de ESPN. El que aún no se ha anunciado no cambia nada: se cuenta con lo normal de su equipo.
export function hoyMlb(extra, { equipos, neutral, abridores, bajas }) {
  const cambio = equipos.map((e, k) => {
    const a = abridores?.[k]; const m = extra.medias[e]; if (!a || !m) return extra.desconocido.map(() => 0); const l = extra.lanzadores.find((x) => x.id === a.id) ?? buscarJugador(a.nombre, extra.lanzadores.filter((x) => x.equipo === e)) ?? buscarJugador(a.nombre, extra.lanzadores); return (l?.v ?? extra.desconocido).map((x, i) => x - m[i]);
  });
  return conFaltas(rasgosHoy(cambio, neutral ? 0 : extra.estadios[equipos[0]] ?? 0), equipos.map((e) => cambioHoy(extra.plantillas?.[e], 1, faltanHoy(extra.plantillas?.[e], e, bajas))));
}

// ───────── lo que usa rival-indicadores.mjs ─────────
export async function publicadoMlb(deporte, t) {
  const de = async (x) => (await Promise.all([FICHERO(x), CORREDORES(x)].map(publicado))).map((y) => new Date(y).toISOString()).join('|'); try { return `${t}:${await de(t)}`; } catch (e) { if (!/HTTP 404/.test(e.message)) throw e; return `${t}:${await de(t - 1)}`; }
}
async function partidosEspn(t) {
  const { rows } = await q(`SELECT p.id, p.inicio, to_char(p.inicio AT TIME ZONE 'America/New_York', 'YYYY-MM-DD') AS fecha, p.local_id, p.visitante_id, p.puntos_local, p.puntos_visitante, (SELECT json_object_agg(jp.equipo_id, json_build_object('id', j.id, 'nombre', j.nombre)) FROM dep_jugador_partido jp JOIN dep_jugadores j ON j.deporte = jp.deporte AND j.id = jp.jugador_id WHERE jp.deporte = p.deporte AND jp.partido_id = p.id AND jp.stats ? 'abre') AS abren
    FROM dep_partidos p WHERE p.deporte = 'mlb' AND p.temporada = $1 AND p.estado = 'final' ORDER BY p.inicio, p.id`, [t]);
  return Map.groupBy(rows.map((r) => ({ id: r.id, inicio: new Date(r.inicio).getTime(), abren: [r.local_id, r.visitante_id].map((e) => r.abren?.[e] ?? null), clave: [r.fecha, r.local_id, r.visitante_id, r.puntos_local, r.puntos_visitante].join('|') })), (r) => r.clave);
}
const alDerecho = (n) => n.split(', ').reverse().join(' '); // "Skubal, Tarik"
// Añade a los nombres los de los lanzadores de esas temporadas: Map id de Statcast → nombre. Los que ya han abierto esta temporada salen de ESPN.
async function nombresDe(temporadas, m) {
  for (const [ruta, id, nombre] of temporadas.map(NOMBRES)) { const b = await descargar(ruta); if (!b) continue; const x = await columnas(b, [id, nombre]); for (let i = 0; i < x.n; i++) m.set(x[id][i], alDerecho(x[nombre][i])); } return m;
}
// Las temporadas de `desde` a `hasta`: { temporadas: [{ t, juegos, datos, hoy }], extra }, como las quiere ajustarCruces(). La última puede no haber empezado.
export async function temporadasMlb(deporte, desde, hasta) {
  const temporadas = []; const nombres = new Map();
  for (let t = desde; t <= hasta; t++) { const crudo = await leer(t, nombres); if (!crudo && t < hasta) throw new Error(`Statcast ${t}: no está publicada`); const juegos = crudo ? partidosMlb(crudo, t === hasta ? await partidosEspn(t) : null) : []; temporadas.push({ t, juegos, datos: datosDe(juegos), gente: new Map(juegos.flatMap((j) => (j.gente ? j.equipos.map((e, k) => [`${j.id}|${e}`, j.gente[k]]) : []))) }); for (const j of juegos) { delete j.cuentas; delete j.gente; } }
  await nombresDe([hasta - 1, hasta], nombres); const extra = diaMlb(temporadas, nombres); extra.plantillas = faltasMlb(temporadas, nombres); const casa = Object.fromEntries(Object.entries(extra.estadios).map(([e, n]) => [e, [n]]));
  return { temporadas: temporadas.map(({ t, juegos, datos, gente }) => ({ t, juegos: juegos.map(({ id, inicio, equipos, neutral, q: porEntrada, extra: e }) => ({ id, inicio, equipos, neutral, q: porEntrada, extra: e })), datos, gente, delante: new Map(juegos.flatMap((j) => j.equipos.map((e, k) => [`${j.id}|${e}`, { lanzador: j.lanzadores[k][0].id }]))), del: new Map(juegos.map((j) => [j.id, [j.hoy.suma[ESTADIO]]])), hoy: new Map(juegos.map((j) => [j.id, j.hoy])) })), extra, nombres, casa };
}
