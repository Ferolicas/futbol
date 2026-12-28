// Indicadores avanzados de la NBA (datos abiertos de SportsDataverse, CC-BY-4.0: https://github.com/sportsdataverse/sportsdataverse-data), que ESPN no da. Se publican una vez al día, con la temporada entera.
// Dos clases: los que se sacan de cada partido (jugada a jugada, posesiones y emparejamientos) y los que la NBA solo da como total de la temporada (toques, pases, oportunidades de rebote, deflections…). De estos
// se guarda cada día el total con los partidos que lleva el jugador: la diferencia entre dos días es lo que hizo en esos partidos.
import { parquetMetadataAsync, parquetRead } from 'hyparquet';
import { compressors } from 'hyparquet-compressors';
import { cerrarPartido } from './indicadores-equipo.mjs';

const RAIZ = 'https://github.com/sportsdataverse/sportsdataverse-data/releases/download';
const enlace = (ruta) => (ruta.startsWith('https://') ? ruta : `${RAIZ}/${ruta}`); // las rutas sueltas son de SportsDataverse
export async function descargar(ruta) {
  let error; for (let i = 0; i < 3; i++) { try { const r = await fetch(enlace(ruta), { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(60000) }); if (r.status === 404) return null; if (!r.ok) throw new Error(`HTTP ${r.status} ${ruta}`); return await r.arrayBuffer(); } catch (e) { error = e; await new Promise((s) => setTimeout(s, 1500 * (i + 1))); } }
  throw error;
}
export async function publicado(ruta) { const r = await fetch(enlace(ruta), { method: 'HEAD', headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(30000) }); const t = Date.parse(r.headers.get('last-modified') ?? ''); if (!r.ok || !Number.isFinite(t)) throw new Error(`HTTP ${r.status} ${ruta}`); return t; }
// Un fichero por columnas: { n, columna: [valores] }. Los enteros largos llegan como BigInt y se pasan a número; los de las columnas `exactas` no caben en un número y se dejan en texto. La columna que falte es un error: la fuente ha cambiado y no se inventa nada. Las opcionales, si faltan, van a null.
export async function columnas(file, pedidas, opcionales = [], exactas = []) {
  const metadata = await parquetMetadataAsync(file); const hay = new Set(metadata.schema.slice(1).map((x) => x.name)); const cols = [...(pedidas ?? hay), ...opcionales.filter((c) => hay.has(c))]; const faltan = cols.filter((c) => !hay.has(c)); if (faltan.length) throw new Error(`faltan columnas: ${faltan.join(', ')}`);
  const n = Number(metadata.num_rows); const t = Object.fromEntries([...cols, ...opcionales].map((c) => [c, new Array(n).fill(null)]));
  await parquetRead({ file, metadata, compressors, columns: cols, onChunk: ({ columnName, columnData, rowStart }) => { const a = t[columnName]; const texto = exactas.includes(columnName); for (let i = 0; i < columnData.length; i++) { const v = columnData[i]; a[rowStart + i] = typeof v === 'bigint' ? (texto ? String(v) : Number(v)) : v ?? null; } } });
  return { n, ...t };
}

const CINCO = [1, 2, 3, 4, 5]; const ATAQUE = CINCO.map((i) => `off_player_${i}`); const DEFENSA = CINCO.map((i) => `def_player_${i}`); const PERDIDA = new Set(['after_live_ball_turnover', 'after_dead_ball_turnover']);
export const FICHEROS_PARTIDO = {
  jugadas: ['nba_stats_pbp', 'nba_play_by_play', ['game_id', 'order_index', 'event_type', 'is_field_goal', 'is_made_shot', 'shot_value', 'x_legacy', 'y_legacy', 'person_id', 'is_putback', 'possession_start_type', 'is_pullup', 'is_driving', 'is_cutting', 'is_step_back', 'is_blocked', 'is_assisted', ...ATAQUE, ...DEFENSA]],
  contexto: ['nba_play_context', 'nba_play_context_shots', ['game_id', 'order_index', 'is_second_chance_shot', 'shot_context']], calidad: ['nba_shot_value', 'nba_shot_xfg', ['game_id', 'person_id', 'xfg']],
  posesiones: ['nba_stats_possessions', 'nba_possessions', ['game_id', 'count_as_possession', 'points', 'offense_team_id', 'defense_team_id', ...ATAQUE, ...DEFENSA]], emparejamientos: ['nba_stats_game_matchups', 'game_matchups', ['game_id', 'def_person_id', 'matchup_field_goals_made', 'matchup_field_goals_attempted']],
  actas: ['nba_stats_player_boxscores', 'player_boxscores', ['game_id', 'person_id', 'team_id', 'minutes', 'position', 'plus_minus_points']],
};
// Lo que hizo cada jugador en cada partido: Map 'partido|jugador' (ids de la NBA) → cuentas. Los porcentajes salen después, dividiendo cuentas.
export function porPartido({ jugadas: p, contexto, calidad, posesiones: q, emparejamientos: m, actas }) {
  const out = new Map(); const de = (g, j) => { const k = `${g}|${j}`; let x = out.get(k); if (!x) out.set(k, x = {}); return x; }; const mas = (x, k, v = 1) => { x[k] = (x[k] ?? 0) + v; };
  const equipo = new Map(); // totales de cada equipo en el partido, para lo que pasa con el jugador fuera
  for (let i = 0; i < actas.n; i++) { if (!/:/.test(actas.minutes[i] ?? '')) continue; const x = de(actas.game_id[i], actas.person_id[i]); const [a, b] = actas.minutes[i].split(':').map(Number); if (!(a + b > 0)) continue; x.min = a + b / 60; x.titular = actas.position[i] ? 1 : 0; x.mas_menos = actas.plus_minus_points[i] ?? 0; x.equipo = actas.team_id[i]; }
  const ctx = new Map(); for (let i = 0; i < contexto.n; i++) ctx.set(`${contexto.game_id[i]}|${contexto.order_index[i]}`, [contexto.is_second_chance_shot[i] ? 1 : 0, contexto.shot_context[i] === 'transition' ? 1 : 0]);
  for (let i = 0; i < p.n; i++) {
    const g = p.game_id[i]; const tiro = p.is_field_goal[i] === true || p.is_field_goal[i] === 1; if (!tiro && p.event_type[i] !== 'turnover') continue;
    if (!tiro) { for (const c of DEFENSA) if (p[c][i]) mas(de(g, p[c][i]), 'perdidas_rival'); continue; }
    const dentro = p.is_made_shot[i] ? 1 : 0; const tres = p.shot_value[i] === 3 ? 1 : 0; const v = p.shot_value[i] * dentro; const pintura = !tres && Math.abs(p.x_legacy[i]) <= 80 && p.y_legacy[i] <= 142 ? 1 : 0; const [segunda, transicion] = ctx.get(`${g}|${p.order_index[i]}`) ?? [0, 0]; const s = (b) => (b ? 1 : 0);
    for (const c of ATAQUE) if (p[c][i]) { const x = de(g, p[c][i]); mas(x, 'pista_fga'); mas(x, 'pista_fgm', dentro); mas(x, 'pista_3pa', tres); }
    for (const c of DEFENSA) if (p[c][i]) { const x = de(g, p[c][i]); mas(x, 'rival_fga'); mas(x, 'rival_fgm', dentro); mas(x, 'rival_2pa', 1 - tres); mas(x, 'rival_pintura', pintura); }
    if (!p.person_id[i]) continue; const x = de(g, p.person_id[i]);
    for (const [k, n] of Object.entries({ pts_pintura: v * pintura, pts_segunda: v * segunda, pts_transicion: v * transicion, pts_perdidas: v * s(PERDIDA.has(p.possession_start_type[i])), t_pintura: pintura, t_segunda: segunda, t_transicion: transicion, t_palmeo: s(p.is_putback[i]), t_bote: s(p.is_pullup[i]), t_entrada: s(p.is_driving[i]), t_corte: s(p.is_cutting[i]), t_atras: s(p.is_step_back[i]), taponados: s(p.is_blocked[i]), fgm_asistidos: dentro * s(p.is_assisted[i]), fgm_solo: dentro * (1 - s(p.is_assisted[i])), tiros: 1 })) mas(x, k, n);
  }
  for (let i = 0; i < calidad.n; i++) { if (!calidad.person_id[i] || !Number.isFinite(calidad.xfg[i])) continue; const x = de(calidad.game_id[i], calidad.person_id[i]); mas(x, 'xfg', calidad.xfg[i]); mas(x, 'xfg_n'); }
  for (let i = 0; i < q.n; i++) {
    if (!q.count_as_possession[i]) continue; const g = q.game_id[i]; const pts = q.points[i] ?? 0;
    for (const [t, a, b] of [[q.offense_team_id[i], 'pos', 'pts'], [q.defense_team_id[i], 'pos_rival', 'pts_rival']]) { const k = `${g}|${t}`; let e = equipo.get(k); if (!e) equipo.set(k, e = {}); mas(e, a); mas(e, b, pts); }
    for (const c of ATAQUE) if (q[c][i]) { const x = de(g, q[c][i]); mas(x, 'pos_ataque'); mas(x, 'pts_ataque', pts); }
    for (const c of DEFENSA) if (q[c][i]) { const x = de(g, q[c][i]); mas(x, 'pos_defensa'); mas(x, 'pts_defensa', pts); }
  }
  for (let i = 0; i < m.n; i++) { if (!m.def_person_id[i]) continue; const x = de(m.game_id[i], m.def_person_id[i]); mas(x, 'dfgm', m.matchup_field_goals_made[i] ?? 0); mas(x, 'dfga', m.matchup_field_goals_attempted[i] ?? 0); }
  for (const [k, x] of out) {
    if (!x.min) { out.delete(k); continue; } // no jugó, o no hay acta de ese partido
    const e = equipo.get(`${k.split('|')[0]}|${x.equipo}`) ?? {}; x.pos_fuera = (e.pos ?? 0) - (x.pos_ataque ?? 0); x.pts_fuera = (e.pts ?? 0) - (x.pts_ataque ?? 0); x.pos_rival_fuera = (e.pos_rival ?? 0) - (x.pos_defensa ?? 0); x.pts_rival_fuera = (e.pts_rival ?? 0) - (x.pts_defensa ?? 0); delete x.equipo;
    for (const c of Object.keys(x)) x[c] = Math.round(x[c] * 1000) / 1000;
  }
  return out;
}

// Equipos de NBA y NCAA, partido a partido: su caja, los puntos en la pintura, de contraataque, tras pérdida y de segunda oportunidad. nombre propio ← columna del fichero.
const CAJA_EQUIPO = { pts: 'team_score', fgm: 'field_goals_made', fga: 'field_goals_attempted', tpm: 'three_point_field_goals_made', tpa: 'three_point_field_goals_attempted', ftm: 'free_throws_made', fta: 'free_throws_attempted', oreb: 'offensive_rebounds', dreb: 'defensive_rebounds', ast: 'assists', stl: 'steals', blk: 'blocks', tov: 'total_turnovers', pf: 'fouls', pintura: 'points_in_paint', contra: 'fast_break_points', perdidas: 'turnover_points' };
const CAJA_OPCIONAL = { segunda: 'sc_pts', segunda_t: 'sc_fga', ventaja: 'largest_lead', delante: 'lead_percentage' };
// Lo que hizo cada jugador en cada partido: [{ partido, jugador, equipo, titular, x: { minutos, pts, … } }], y en la NBA los que se quedaron en el banquillo, con banquillo: true y sin x.
const CAJA_JUGADOR = { minutos: 'minutes', pts: 'points', reb: 'rebounds', ast: 'assists', tpm: 'three_point_field_goals_made', stl: 'steals', blk: 'blocks', fga: 'field_goals_attempted', tpa: 'three_point_field_goals_attempted', fta: 'free_throws_attempted', tov: 'turnovers', pf: 'fouls', oreb: 'offensive_rebounds' };
export const ficheroJugadores = (deporte, t) => [`${{ nba: 'espn_nba_player_boxscores', ncaab: 'espn_mens_college_basketball_player_boxscores' }[deporte]}/player_box_${t}.parquet`, ['game_id', 'athlete_id', 'team_id', 'starter', ...Object.values(CAJA_JUGADOR)], ['plus_minus', 'did_not_play', 'reason']]; // la NCAA no da el +/- ni por qué no jugó
export const BANQUILLO = "COACH'S DECISION"; // por qué no jugó el que estaba y el entrenador no sacó, como lo dice ESPN
export function jugadoresPartido(c) {
  const r = []; const num = (v) => Number(v ?? 0) || 0;
  for (let i = 0; i < c.n; i++) {
    const quien = { partido: Number(c.game_id[i]), jugador: Number(c.athlete_id[i]), equipo: Number(c.team_id[i]) }; if (!(Number(c.minutes[i]) > 0)) { if (c.did_not_play?.[i] && c.reason?.[i] === BANQUILLO) r.push({ ...quien, banquillo: true }); continue; }
    const x = Object.fromEntries(Object.entries(CAJA_JUGADOR).map(([k, col]) => [k, num(c[col][i])])); x.mas_menos = num(c.plus_minus?.[i]); r.push({ ...quien, titular: Boolean(c.starter[i]), x });
  }
  return r;
}
export const ficheroEquipos = (deporte, t) => [`${{ nba: 'espn_nba_team_boxscores', ncaab: 'espn_mens_college_basketball_team_boxscores' }[deporte]}/team_box_${t}.parquet`, ['game_id', 'team_id', 'season_type', 'game_date_time', ...Object.values(CAJA_EQUIPO)], Object.values(CAJA_OPCIONAL)];
const correlacion = (a, b) => { const n = a.length; const [x, y] = [a, b].map((l) => l.reduce((s, z) => s + z, 0) / n); let [xy, xx, yy] = [0, 0, 0]; for (let i = 0; i < n; i++) { xy += (a[i] - x) * (b[i] - y); xx += (a[i] - x) ** 2; yy += (b[i] - y) ** 2; } return xy / Math.sqrt(xx * yy); };
// Los puntos tras pérdida: en la NBA la fuente se los apunta al que perdió el balón y en NCAA al que los mete. No se da por hecho: se ve en los propios datos, porque suben con las pérdidas de uno o con las del otro.
export function encajadosTrasPerdida(partidos) {
  const lados = partidos.flatMap(([a, b]) => [[a, b], [b, a]]).filter((x) => x.every((y) => Number.isFinite(y.perdidas) && Number.isFinite(y.tov))); const puntos = lados.map(([a]) => a.perdidas);
  const [suyas, rival] = [0, 1].map((k) => correlacion(puntos, lados.map((x) => x[k].tov))); if (lados.length < 100 || !(Math.abs(suyas - rival) > 0.3)) throw new Error(`puntos tras pérdida: no se sabe de quién son (${lados.length} casos, ${suyas?.toFixed(2)} y ${rival?.toFixed(2)})`); return suyas > rival;
}
// Un fichero de equipos → [{ partido, equipo, inicio, tipo, e, r }]: lo suyo y lo del rival. Los partidos a los que les falta algo no salen.
export function equiposPartido(t) {
  const por = new Map(); const num = (x) => (x === null || x === '' ? null : Number(x));
  for (let i = 0; i < t.n; i++) { const p = Number(t.game_id[i]); const x = { equipo: Number(t.team_id[i]), inicio: new Date(t.game_date_time[i]).getTime(), tipo: Number(t.season_type[i]) }; for (const [k, c] of Object.entries({ ...CAJA_EQUIPO, ...CAJA_OPCIONAL })) x[k] = num(t[c][i]); (por.get(p) || por.set(p, []).get(p)).push(x); }
  const pares = [...por].filter(([, l]) => l.length === 2 && l[0].equipo !== l[1].equipo); const encajados = encajadosTrasPerdida(pares.map(([, l]) => l));
  return pares.flatMap(([partido, [a, b]]) => { const c = cerrarPartido([a, b], { encajados }); return c ? [[a, c[0], c[1]], [b, c[1], c[0]]].map(([x, e, r]) => ({ partido, equipo: x.equipo, inicio: x.inicio, tipo: x.tipo, e, r })) : []; });
}

// Calendario de una temporada de NBA o NCAA con sus resultados por periodos, para el cálculo con rival (rival.mjs).
export const ficheroCalendario = (deporte, t) => [`${{ nba: 'espn_nba_schedules/nba', ncaab: 'espn_mens_college_basketball_schedules/mbb' }[deporte]}_schedule_${t}.parquet`, ['id', 'date', 'neutral_site', 'status_type_completed', 'home_id', 'away_id', 'home_score', 'away_score', 'home_linescores', 'away_linescores']];
const porPeriodos = (s) => [...String(s ?? '').matchAll(/\{[^}]*\}/g)].flatMap(([x]) => { const v = /['"]value['"]: ?([\d.]+)/.exec(x); return v ? [Number(v[1])] : []; });
// → [{ id, inicio, neutral, equipos: [local, visitante], q: [[puntos por periodo], …], extra: [prórrogas, …] }] en orden, como juegosDe (equipos-calculo.mjs). Los que no cuadran con su marcador no salen.
export function juegosCalendario(t, periodos) {
  const r = new Map(); const total = (v) => v.reduce((a, b) => a + b, 0);
  for (let i = 0; i < t.n; i++) { if (!t.status_type_completed[i]) continue; const ls = [porPeriodos(t.home_linescores[i]), porPeriodos(t.away_linescores[i])]; const marcador = [Number(t.home_score[i]), Number(t.away_score[i])]; if (ls.some((l, k) => l.length < periodos || !(marcador[k] > 0) || total(l) !== marcador[k])) continue;
    r.set(Number(t.id[i]), { id: Number(t.id[i]), inicio: new Date(t.date[i]).getTime(), neutral: Boolean(t.neutral_site[i]), equipos: [Number(t.home_id[i]), Number(t.away_id[i])], q: ls.map((l) => l.slice(0, periodos)), extra: ls.map((l) => total(l.slice(periodos))) }); }
  return [...r.values()].sort((a, b) => a.inicio - b.inicio || a.id - b.id);
}

// Totales de la temporada: nombre propio ← columna del fichero.
const MAESTRO = { gp: 'gp', min: 'min', faltas_recibidas: 'pfd', pie: 'adv_pie', pos: 'adv_poss', ws_def: 'def_def_ws', entradas: 'drives_drives', entradas_pts: 'drives_drive_pts', entradas_fga: 'drives_drive_fga', entradas_pases: 'drives_drive_passes', aro_fgm: 'ptdef_def_rim_fgm', aro_fga: 'ptdef_def_rim_fga', recibir_fga: 'catchshoot_catch_shoot_fga', recibir_fgm: 'catchshoot_catch_shoot_fgm', recibir_pts: 'catchshoot_catch_shoot_pts', recibir_3pa: 'catchshoot_catch_shoot_fg3_a',
  bote_fga: 'pullupshot_pull_up_fga', bote_fgm: 'pullupshot_pull_up_fgm', bote_pts: 'pullupshot_pull_up_pts', bote_3pa: 'pullupshot_pull_up_fg3_a', pases: 'passing_passes_made', pases_recibidos: 'passing_passes_received', asist: 'passing_ast', asist_potenciales: 'passing_potential_ast', asist_segundas: 'passing_secondary_ast', asist_tl: 'passing_ft_ast', asist_pts: 'passing_ast_pts_created',
  toques: 'possessions_touches', toques_campo: 'possessions_front_ct_touches', toques_codo: 'possessions_elbow_touches', toques_poste: 'possessions_post_touches', toques_pintura: 'possessions_paint_touches', posesion: 'possessions_time_of_poss', bote_toque: 'possessions_avg_drib_per_touch', pts_pista: 'possessions_points', oreb: 'rebounding_oreb', oreb_disputados: 'rebounding_oreb_contest', oreb_opciones: 'rebounding_oreb_chances', oreb_cedidos: 'rebounding_oreb_chance_defer',
  dreb: 'rebounding_dreb', dreb_disputados: 'rebounding_dreb_contest', dreb_opciones: 'rebounding_dreb_chances', dreb_cedidos: 'rebounding_dreb_chance_defer', km: 'speeddistance_dist_miles', km_ataque: 'speeddistance_dist_miles_off', km_defensa: 'speeddistance_dist_miles_def', velocidad: 'speeddistance_avg_speed' };
const ESFUERZO = { tiros_puntea: 'contested_shots', tiros_puntea_2: 'contested_shots_2_pt', tiros_puntea_3: 'contested_shots_3_pt', desvios: 'deflections', cargas: 'charges_drawn', bloqueos_asist: 'screen_assists', bloqueos_pts: 'screen_ast_pts', balones_sueltos: 'loose_balls_recovered', cierres: 'box_outs' };
const VALOR = { d_fga: 'd_fga', d_fgm: 'd_fgm', d_normal: 'normal_fg_pct' }; const IMPACTO = { rapm: 'rapm', rapm_ajustado: 'adj_rapm', obpm: 'obpm', dbpm: 'dbpm', bpm: 'bpm', war: 'war' };
export const JUGADAS = { aislado: 'isolation', bloqueo_balon: 'prballhandler', bloqueo_continua: 'prrollman', poste: 'postup', esquina: 'spotup', corte: 'cut', salida_bloqueo: 'offscreen', mano_a_mano: 'handoff', transicion: 'transition', palmeo: 'offrebound' };
export const ficherosTotales = (t) => ({ maestro: [`nba_stats_leaguedash/player_master_${t}.parquet`, ['player_id', ...Object.values(MAESTRO)]], esfuerzo: [`nba_stats_hustle/leaguehustlestatsplayer_regular-season_totals_${t}.parquet`, ['player_id', ...Object.values(ESFUERZO)]], valor: [`nba_tracking_value/nba_tracking_value_${t}.parquet`, ['player_id', ...Object.values(VALOR)]], impacto: [`nba_player_impact/nba_player_impact_${t}.parquet`, ['player_id', ...Object.values(IMPACTO)]],
  ...Object.fromEntries(Object.entries(JUGADAS).map(([k, v]) => [`j_${k}`, [`nba_stats_synergy/regular-season_${v}_offensive_totals_${t}.parquet`, ['player_id', 'poss', 'pts']]])) });
// Map jugador (id de la NBA) → totales de la temporada.
export function totalesJugadores(f) {
  const out = new Map(); const poner = (t, mapa) => { for (let i = 0; i < t.n; i++) { const j = Number(t.player_id[i]); let x = out.get(j); if (!x) { if (t !== f.maestro) continue; out.set(j, x = {}); } for (const [k, c] of Object.entries(mapa)) { const v = Number(t[c][i]); if (t[c][i] !== null && Number.isFinite(v)) x[k] = Math.round(v * 10000) / 10000; } } };
  poner(f.maestro, MAESTRO); poner(f.esfuerzo, ESFUERZO); poner(f.valor, VALOR); poner(f.impacto, IMPACTO);
  // Las jugadas (Synergy) van por equipo: quien ha cambiado de equipo sale dos veces y se suma. Solo publican a quien llega a un mínimo.
  for (const k of Object.keys(JUGADAS)) { const t = f[`j_${k}`]; for (let i = 0; i < t.n; i++) { const x = out.get(Number(t.player_id[i])); if (!x) continue; for (const c of ['poss', 'pts']) x[`${k}_${c}`] = (x[`${k}_${c}`] ?? 0) + (Number(t[c][i]) || 0); } }
  if (out.size < 300) throw new Error(`solo ${out.size} jugadores con totales`); return out;
}
