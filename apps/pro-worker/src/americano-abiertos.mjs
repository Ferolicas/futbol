// Fútbol americano (NFL y NCAAF), partido a partido, para el cálculo con rival (cruces.mjs). Datos abiertos de SportsDataverse (https://github.com/sportsdataverse/sportsdataverse-data) y nflverse (https://github.com/nflverse/nflverse-data), CC-BY-4.0. Se publican una vez al día, con la temporada entera.
import { cambioHoy, conFaltas, faltanHoy, guardable, seguirPlantillas } from './bajas.mjs';
import { DEL_EQUIPO, conDefensa, ficherosJugadores, jugadoresAmericano, sumaEquipo } from './americano-jugadores.mjs';
import { columnas, descargar, publicado } from './nba-abiertos.mjs';

const NFLVERSE = 'https://github.com/nflverse/nflverse-data/releases/download'; const DIA = 864e5; const suma = (v) => v.reduce((a, b) => a + b, 0);
// Los ficheros de estadísticas de equipo: [carpeta, nombre, columna del equipo, { indicador nuestro: su columna }]. Los que no salen de una sola columna los calcula indicadoresDe(); los que hay que sumar jugador a jugador, sumaEquipo().
const ESTADISTICAS = {
  avanzado: ['adv_team', 'adv_team', 'pos_team_id', { jugadas: 'scrimmage_plays', yardas_jugada: 'yards_per_play', epa_jugada: 'EPA_per_play', epa: 'EPA_overall_off', epa_pase: 'EPA_passing_per_play', epa_carrera: 'EPA_rushing_per_play', yardas_pase: 'yards_per_dropback', yardas_carrera: 'yards_per_rush', explosivas: 'EPA_explosive_rate', epa_sin_explosivas: 'EPA_non_explosive_per_play', pase: 'passes_rate',
    primeros_jugada: 'first_downs_created_rate', castigo_yardas: 'penalty_yards', epa_especiales: 'EPA_special_teams', epa_patadas: 'EPA_fg', epa_despejes: 'EPA_punt', epa_saques: 'EPA_kickoff', carreras_paradas: 'rushing_stuff_rate', carreras_abiertas: 'rushing_opportunity_rate', yardas_linea: 'line_yards_per_carry', _abiertas: 'open_field_yards', _carreras: 'rushes', _captura: 'sack_yards', _pases: 'passes', primeros_pase: 'passing_first_downs_created', primeros_carrera: 'rushing_first_downs_created', primeros_castigo: 'penalty_first_downs_created', castigos: 'penalties' }],
  situaciones: ['adv_situational', 'adv_situational', 'pos_team_id', { exito: 'EPA_success_rate', exito_pase: 'EPA_success_pass_rate', exito_carrera: 'EPA_success_rush_rate', exito_tercer: 'EPA_success_rate_third', exito_zona_roja: 'EPA_success_rate_rz', epa_primeros: 'EPA_early_down_per_play', epa_ultimos: 'EPA_late_down_per_play', exito_normal: 'EPA_success_standard_down_rate', exito_obligado: 'EPA_success_passing_down_rate', pase_primeros: 'early_down_pass_rate' }],
  perdidas: ['adv_turnover', 'adv_turnover', 'pos_team_id', { perdidas: 'turnovers', perdidas_esperadas: 'expected_turnovers', robos: 'takeaways', diferencia_perdidas: 'turnover_margin' }],
  series: ['adv_drives', 'adv_drives', 'pos_team_id', { campo: 'avg_field_position', jugadas_serie: 'plays_per_drive', yardas_serie: 'yards_per_drive', series: 'drives', aprovechado: 'drive_total_gained_yards_rate' }],
  defensa: ['adv_defensive', 'adv_defensive', 'def_pos_team_id', { caos: 'havoc_total_rate', perdida_yardas: 'TFL' }],
  caja: ['team_box', 'team_box', 'team_id', { primeros: 'firstDowns', yardas: 'totalYards', _tercer: 'thirdDownEff', _cuarto: 'fourthDownEff', _completos: 'completionAttempts', _balon: 'possessionTime', yardas_aereas: 'netPassingYards', yardas_pase_intento: 'yardsPerPass', yardas_terrestres: 'rushingYards', acarreos: 'rushingAttempts', yardas_acarreo: 'yardsPerRushAttempt', interceptados: 'interceptions', perdidos: 'fumblesLost' }],
};
const DERIVADOS = ['puntos', 'puntos1', 'puntos2', 'puntos3', 'puntos4', 'puntos_serie', 'tercer', 'cuarto', 'cuartos', 'zona_roja', 'zonas_rojas', 'completos', 'pases', 'balon', 'captura', 'campo_abierto'];
export const NOMBRES_AMERICANO = [...DERIVADOS, ...DEL_EQUIPO, ...Object.values(ESTADISTICAS).flatMap(([, , , c]) => Object.keys(c).filter((k) => k[0] !== '_'))];

const RAIZ = { nfl: 'espn_nfl', ncaaf: 'espn_cfb' }; const SERIES = ['drive.id', 'drive.team.id', 'drive.isScore', 'start.yardsToEndzone'];
const ficheros = (deporte, t) => ({
  ...Object.fromEntries(Object.entries(ESTADISTICAS).map(([k, [carpeta, nombre, equipo, cols]]) => [k, [`${RAIZ[deporte]}_${carpeta}/${nombre}_${t}.parquet`, ['game_id', equipo, ...Object.values(cols)]]])),
  ...(deporte === 'nfl' ? { jugadas: [`source_espn_nfl_pbp/play_by_play_${t}.parquet`, ['source_game_id', 'awayScore', 'homeScore', 'period.number', ...SERIES]], lados: [`espn_nfl_team_box/team_box_${t}.parquet`, ['game_id', 'team_id', 'home_away']] }
    : { calendario: [`espn_cfb_schedules/cfb_schedule_${t}.parquet`, ['game_id', 'game_date', 'neutral_site', 'home_id', 'away_id', 'home_score', 'away_score', 'status']], periodos: [`espn_cfb_linescores/linescores_${t}.parquet`, ['game_id', 'team_id', 'period', 'value']], jugadas: [`source_espn_cfb_pbp/play_by_play_${t}.parquet`, ['source_game_id', ...SERIES]] }),
});
const CALENDARIO_NFL = [`${NFLVERSE}/schedules/games.parquet`, ['season', 'week', 'gameday', 'gametime', 'home_team', 'away_team', 'home_score', 'away_score', 'location', 'espn', 'home_qb_id', 'away_qb_id', 'roof', 'game_id']];
const LANZADORES = (t) => [`${NFLVERSE}/stats_player/stats_player_week_${t}.parquet`, ['player_id', 'season', 'week', 'position', 'attempts', 'sacks_suffered', 'passing_epa', 'rushing_epa', 'receiving_epa']]; const IDS_NFL = [`${NFLVERSE}/players/players.parquet`, ['gsis_id', 'pfr_id', 'espn_id']]; const MINUTOS_NFL = (t) => [`${NFLVERSE}/snap_counts/snap_counts_${t}.parquet`, ['game_id', 'pfr_player_id', 'player', 'position', 'team', 'offense_pct', 'defense_pct']];
const JUGADORES_NCAAF = (t) => [`espn_cfb_player_box/player_box_${t}.parquet`, ['game_id', 'team_id', 'athlete_id', 'athlete_name', 'category', 'passingYards', 'passingTouchdowns', 'interceptions', 'rushingYards', 'receivingYards', 'totalTackles', 'sacks', 'tacklesForLoss', 'passesDefended']];
const trae = async ([ruta, cols]) => { const b = await descargar(ruta); if (!b) throw new Error(`no está ${ruta}`); return columnas(b, cols); };
// Cuándo se publicó lo último de lo que se usa: cambia si hay algo nuevo.
export const publicadoAmericano = async (deporte, t) => new Date(Math.max(...await Promise.all([...Object.values(ficheros(deporte, t)), ...(deporte === 'nfl' ? [CALENDARIO_NFL, LANZADORES(t), MINUTOS_NFL(t)] : [JUGADORES_NCAAF(t)]), ...Object.values(ficherosJugadores(deporte, t)).map((r) => [r])].map(([ruta]) => publicado(ruta))))).toISOString();

const parte = (v, sep) => { const m = String(v ?? '').match(new RegExp(`^(\\d+)${sep}(\\d+)$`)); return m ? [Number(m[1]), Number(m[2])] : [null, null]; }; const entre = (a, b) => (Number.isFinite(a) && b > 0 ? a / b : null);
// Las veces que un equipo entra en las últimas 20 yardas y las que saca puntos de ellas: Map 'partido|equipo' → [veces, con puntos].
function zonaRoja(p) {
  const series = new Map(); for (let i = 0; i < p.n; i++) { const y = p['start.yardsToEndzone'][i]; if (p['drive.id'][i] && y > 0 && y <= 20) series.set(p['drive.id'][i], [`${Number(p.source_game_id[i])}|${Number(p['drive.team.id'][i])}`, p['drive.isScore'][i] ? 1 : 0]); }
  const r = new Map(); for (const [k, si] of series.values()) { const x = r.get(k) ?? r.set(k, [0, 0]).get(k); x[0]++; x[1] += si; } return r;
}
// Lo que hizo cada equipo en cada partido: Map 'partido|equipo' → { indicador: n }. cuartos: Map 'partido|equipo' → puntos en cada cuarto, sin prórroga; gente: Map 'partido|equipo' → lo que hizo cada jugador (americano-jugadores.mjs). Lo que la fuente no trae no sale.
function indicadoresDe(f, cuartos, gente) {
  const out = new Map(); const roja = zonaRoja(f.jugadas);
  for (const [k, [, , equipo, cols]] of Object.entries(ESTADISTICAS)) { const x = f[k]; for (let i = 0; i < x.n; i++) { const id = `${Number(x.game_id[i])}|${Number(x[equipo][i])}`; let d = out.get(id); if (!d) out.set(id, d = {}); for (const [n, c] of Object.entries(cols)) { const v = x[c][i]; if (v !== null && v !== '') d[n] = n[0] === '_' ? v : Number(v); } } }
  for (const [id, d] of out) {
    if (!cuartos.has(id) || !Number.isFinite(d.jugadas) && !Number.isFinite(d.primeros)) { out.delete(id); continue; } const c4 = cuartos.get(id); const p = suma(c4); const [min, seg] = parte(d._balon, ':'); const z = roja.get(id); const [, cuartas] = parte(d._cuarto, '-'); const suyos = gente.get(id);
    Object.assign(d, suyos ? sumaEquipo(suyos) : {}, { puntos: p, ...Object.fromEntries(c4.map((n, i) => [`puntos${i + 1}`, n])), cuarto: entre(...parte(d._cuarto, '-')), cuartos: cuartas, zona_roja: z ? z[1] / z[0] : null, zonas_rojas: z?.[0] ?? 0, pases: parte(d._completos, '/')[1], puntos_serie: entre(p, d.series), tercer: entre(...parte(d._tercer, '-')), completos: entre(...parte(d._completos, '/')), balon: min === null ? null : min + seg / 60, captura: entre(d._captura, d._pases), campo_abierto: entre(d._abiertas, d._carreras) });
    for (const c of Object.keys(d)) if (c[0] === '_' || !Number.isFinite(d[c])) delete d[c]; else d[c] = Math.round(d[c] * 1e4) / 1e4;
  }
  return out;
}
const enCuartos = (juegos) => new Map(juegos.flatMap((j) => j.equipos.map((e, k) => [`${j.id}|${e}`, j.q[k]])));

function juegosNcaaf({ calendario: c, periodos: l }) {
  const por = new Map(); for (let i = 0; i < l.n; i++) { const k = `${Number(l.game_id[i])}|${Number(l.team_id[i])}`; (por.get(k) || por.set(k, {}).get(k))[Number(l.period[i])] = Number(l.value[i]); } const r = [];
  for (let i = 0; i < c.n; i++) {
    if (!/FINAL/.test(c.status[i] ?? '')) continue; const id = Number(c.game_id[i]); const equipos = [Number(c.home_id[i]), Number(c.away_id[i])]; const x = equipos.map((e) => por.get(`${id}|${e}`)); if (x.some((y) => !y || !(4 in y))) continue;
    const q = x.map((y) => [1, 2, 3, 4].map((z) => y[z] ?? 0)); const extra = [Number(c.home_score[i]), Number(c.away_score[i])].map((n, k) => n - suma(q[k])); if (extra.some((e) => !(e >= 0))) continue;
    r.push({ id, inicio: new Date(c.game_date[i]).getTime(), equipos, neutral: Boolean(c.neutral_site[i]), q, extra });
  }
  return r;
}
// Los cuartos de la NFL salen del jugada a jugada (el marcador al acabar cada uno). Los que no cuadran con el resultado final no salen.
function juegosNfl({ jugadas: p, lados }, cal, t) {
  const por = new Map(); for (let i = 0; i < p.n; i++) { const g = Number(p.source_game_id[i]); const x = por.get(g) || por.set(g, {}).get(g); const y = (x[Number(p['period.number'][i])] ??= [0, 0]); y[0] = Math.max(y[0], p.homeScore[i] ?? 0); y[1] = Math.max(y[1], p.awayScore[i] ?? 0); }
  const ids = new Map(); for (let i = 0; i < lados.n; i++) { const g = Number(lados.game_id[i]); (ids.get(g) || ids.set(g, {}).get(g))[lados.home_away[i]] = Number(lados.team_id[i]); } const r = [];
  for (let i = 0; i < cal.n; i++) {
    const id = Number(cal.espn[i]); const x = por.get(id); const e = ids.get(id); if (cal.season[i] !== t || cal.home_score[i] === null || !x || !(e?.home && e.away)) continue; const ac = [[0, 0]]; for (let q = 1; q <= 5; q++) ac.push(x[q] ? [0, 1].map((k) => Math.max(ac.at(-1)[k], x[q][k])) : ac.at(-1));
    if (ac[5][0] !== cal.home_score[i] || ac[5][1] !== cal.away_score[i]) continue;
    r.push({ id, inicio: Date.parse(`${cal.gameday[i]}T${cal.gametime[i] ?? '13:00'}:00-05:00`), equipos: [e.home, e.away], neutral: cal.location[i] === 'Neutral', q: [0, 1].map((k) => [1, 2, 3, 4].map((z) => ac[z][k] - ac[z - 1][k])), extra: [0, 1].map((k) => ac[5][k] - ac[4][k]), semana: cal.week[i], nfl: cal.game_id[i], siglas: [cal.home_team[i], cal.away_team[i]], qb: [cal.home_qb_id[i], cal.away_qb_id[i]], techo: ['dome', 'closed'].includes(cal.roof[i]) ? 1 : 0 });
  }
  return r;
}

// ───────── lo que cambia ese día (NFL): descanso, quarterback que sale y si se juega bajo techo ─────────
// El valor de un quarterback es lo que añade en cada pase (EPA), con lo último pesando más y empezando desde lo que hace un suplente. Lo que cuenta en el partido es cuánto cambia respecto a los que ha tenido su equipo.
const QB = { freno: 250, suplente: -0.08, vida: 30 }; const orden = (t, s) => t * 25 + s;
const valorQb = (hechos = [], t, s) => { let [a, b] = [0, 0]; for (const h of hechos) { if (orden(h.t, h.s) >= orden(t, s)) break; const f = 0.5 ** (((t - h.t) * 18 + s - h.s) / QB.vida); a += f * h.epa; b += f * h.n; } return (a + QB.freno * QB.suplente) / (b + QB.freno); };
export const descansoDe = (inicio, anterior) => (anterior && inicio - anterior < 60 * DIA ? Math.min(16, (inicio - anterior) / DIA) : 8);
const rasgosHoy = (qb, descanso, techo) => ({ dif: [qb[0] - qb[1], descanso[0] - descanso[1]], suma: [qb[0] + qb[1], techo] });
// Recorre todas las temporadas en orden y le pone a cada partido lo suyo. Devuelve además cómo están hoy los quarterbacks y los estadios, para los partidos que vienen.
function diaNfl(temporadas, hechos, espnDe) {
  const salidas = new Map(); const ultimo = new Map(); const casa = new Map(); const media = (l, valor, inicio) => { const v = l.filter(([i]) => inicio - i < 400 * DIA).map(([i, qb]) => [0.5 ** ((inicio - i) / DIA / 90), valor(qb)]); const n = suma(v.map(([p]) => p)); return n ? suma(v.map(([p, x]) => p * x)) / n : null; };
  for (const { t, juegos } of temporadas) for (const j of juegos) {
    const cambio = j.equipos.map((e, k) => { const valor = (qb) => valorQb(hechos.get(qb), t, j.semana); const m = media(salidas.get(e) ?? [], valor, j.inicio); return m === null || !j.qb[k] ? 0 : valor(j.qb[k]) - m; }); j.hoy = rasgosHoy(cambio, j.equipos.map((e) => descansoDe(j.inicio, ultimo.get(e))), j.techo);
    j.equipos.forEach((e, k) => { ultimo.set(e, j.inicio); if (j.qb[k]) (salidas.get(e) || salidas.set(e, []).get(e)).push([j.inicio, j.qb[k]]); }); if (!j.neutral) (casa.get(j.equipos[0]) || casa.set(j.equipos[0], []).get(j.equipos[0])).push(j.techo);
  }
  const { t, juegos } = temporadas.at(-1); const s = (juegos.at(-1)?.semana ?? 0) + 1; const ahora = juegos.at(-1)?.inicio ?? Date.now(); const red = (x) => Math.round(x * 1e4) / 1e4;
  return { suplente: QB.suplente, valores: Object.fromEntries([...hechos].filter(([id, h]) => espnDe.has(id) && h.at(-1).t >= t - 2).map(([id, h]) => [espnDe.get(id), red(valorQb(h, t, s))])), medias: Object.fromEntries([...salidas].map(([e, l]) => [e, media(l, (qb) => valorQb(hechos.get(qb), t, s), ahora)]).filter(([, m]) => m !== null).map(([e, m]) => [e, red(m)])), techos: Object.fromEntries([...casa].map(([e, l]) => [e, red(suma(l.slice(-8)) / l.slice(-8).length)])) };
}
// ───────── los que faltan ─────────
// De cada jugador, lo que pone en ataque y lo que pone en defensa. NFL: la parte de las jugadas de su lado que está en el campo y, de los que llevan el balón, lo que añaden. El quarterback va aparte. NCAAF: lo que lanza, corre y recibe, y lo que placa y para.
const ATAQUE = new Set(['T', 'G', 'C', 'OL', 'WR', 'TE', 'RB', 'FB', 'HB']); const DEFENSA = new Set(['DL', 'DE', 'DT', 'NT', 'LB', 'CB', 'S', 'DB']); const COSAS = 2; const PLANTILLA = { vida: 6, freno: 2, ventana: 17 };
// Map 'partido de nflverse|equipo' → [{ id, v }]. epa: Map 'jugador|temporada|semana' → lo que añadió con el balón.
function minutosNfl(m, espnDe, epa, t, semanas, nombres) {
  const r = new Map(); for (let i = 0; i < m.n; i++) { const parte = Math.max(m.offense_pct[i] ?? 0, m.defense_pct[i] ?? 0); if (!(parte > 0) || m.position[i] === 'QB') continue; const pfr = m.pfr_player_id[i]; const id = espnDe.get(pfr) ?? pfr; nombres.set(id, m.player[i]); const k = `${m.game_id[i]}|${m.team[i]}`; (r.get(k) || r.set(k, []).get(k)).push({ id, v: [(ATAQUE.has(m.position[i]) ? parte : 0) + (epa.get(`${pfr}|${t}|${semanas.get(m.game_id[i])}`) ?? 0) / 5, DEFENSA.has(m.position[i]) ? parte : 0] }); } return r;
}
// NCAAF. Map 'partido|equipo' → [{ id, v }]: los que salen en las estadísticas del partido, con lo que hicieron lanzando, corriendo, recibiendo, placando y parando jugadas.
function hechosNcaaf(b, nombres) {
  const r = new Map(); const n = (v) => Number(v) || 0;
  for (let i = 0; i < b.n; i++) {
    const id = Number(b.athlete_id[i]); const c = ['passing', 'rushing', 'receiving', 'defensive'].indexOf(b.category[i]); if (c < 0 || !(id > 0)) continue; nombres.set(id, b.athlete_name[i]); const k = `${Number(b.game_id[i])}|${Number(b.team_id[i])}`; const m = r.get(k) || r.set(k, new Map()).get(k); const v = m.get(id) || m.set(id, new Array(COSAS).fill(0)).get(id);
    if (c === 0) v[0] += n(b.passingYards[i]) / 200 + (n(b.passingTouchdowns[i]) - n(b.interceptions[i])) / 4; else if (c === 1) v[0] += n(b.rushingYards[i]) / 100; else if (c === 2) v[0] += n(b.receivingYards[i]) / 100; else v[1] += n(b.totalTackles[i]) / 10 + (n(b.sacks[i]) + n(b.tacklesForLoss[i]) + n(b.passesDefended[i])) / 3;
  }
  return new Map([...r].map(([k, m]) => [k, [...m].map(([id, v]) => ({ id, v }))]));
}
// Añade a lo que cambia cada día lo que pierde o recupera cada equipo. jugaron(j, k): los que jugaron, o undefined si no se sabe. previsto: si antes del partido no se publica quién falta (NCAAF). Devuelve la plantilla de cada equipo de esta temporada.
function sumarFaltas(temporadas, jugaron, nombres, previsto) {
  const s = seguirPlantillas({ columnas: COSAS, ...PLANTILLA }); const nada = new Array(COSAS).fill(0);
  for (const { juegos } of temporadas) for (const j of juegos) { const l = [0, 1].map((k) => jugaron(j, k)); j.hoy = conFaltas(j.hoy ?? { dif: [], suma: [] }, j.equipos.map((e, k) => (previsto ? s.previsto(e, 1) : l[k]?.length ? s.cambio(e, new Set(l[k].map((x) => x.id))) : nada))); j.equipos.forEach((e, k) => { if (l[k]?.length) s.sumar(e, l[k]); }); }
  return Object.fromEntries([...new Set(temporadas.at(-1).juegos.flatMap((j) => j.equipos))].map((e) => [e, guardable(s.plantilla(e)).map((j) => (typeof j.id === 'number' ? j : { ...j, nombre: nombres.get(j.id) ?? '' }))]));
}
// Lo de un partido que viene. extra: lo que devolvió diaNfl (se guarda con el modelo); qb: ids de ESPN de los que van a salir (null: no se sabe, y no cambia nada); anteriores: cuándo jugó cada uno su último partido.
export function hoyAmericano(deporte, extra, { equipos, inicio, neutral, qb = [null, null], bajas, anteriores }) {
  const nfl = deporte === 'nfl'; const falta = equipos.map((e) => cambioHoy(extra?.plantillas?.[e], COSAS, faltanHoy(extra?.plantillas?.[e], e, bajas, nfl ? null : 1)));
  return conFaltas(!nfl ? { dif: [], suma: [] } : rasgosHoy(equipos.map((e, k) => (qb[k] === null || !(e in extra.medias) ? 0 : (extra.valores[qb[k]] ?? extra.suplente) - extra.medias[e])), equipos.map((e, k) => descansoDe(inicio, anteriores[k])), neutral ? 0 : extra.techos[equipos[0]] ?? 0), falta);
}

// Las temporadas de `desde` a `hasta`: { temporadas: [{ t, juegos, datos, hoy, gente, del }], extra }, como las quieren ajustarCruces() y ajustarGente(). gente: lo que hizo cada jugador; null en las temporadas en las que casi ningún partido trae su defensa (NCAAF, hasta 2023).
export async function temporadasAmericano(deporte, desde, hasta) {
  const anyos = Array.from({ length: hasta - desde + 1 }, (_, i) => desde + i); const nfl = deporte === 'nfl'; const cal = nfl ? await trae(CALENDARIO_NFL) : null; const temporadas = []; const nombres = new Map(); const ids = nfl ? await trae(IDS_NFL) : null; const espnDe = new Map(); const espnPfr = new Map(); const pfrDe = new Map();
  if (nfl) for (let i = 0; i < ids.n; i++) { const e = Number(ids.espn_id[i]); if (e > 0) { if (ids.gsis_id[i]) espnDe.set(ids.gsis_id[i], e); if (ids.pfr_id[i]) espnPfr.set(ids.pfr_id[i], e); } if (ids.pfr_id[i] && ids.gsis_id[i]) pfrDe.set(ids.gsis_id[i], ids.pfr_id[i]); }
  for (const t of anyos) {
    const f = Object.fromEntries(await Promise.all(Object.entries(ficheros(deporte, t)).map(async ([k, x]) => [k, await trae(x)]))); const juegos = (nfl ? juegosNfl(f, cal, t) : juegosNcaaf(f)).sort((a, b) => a.inicio - b.inicio || a.id - b.id); if (!juegos.length) throw new Error(`${deporte} ${t}: ningún partido con sus cuartos`);
    const gente = await jugadoresAmericano(deporte, t, nfl ? { espnDe, espnPfr, partidoDe: new Map(juegos.map((j) => [j.nfl, { id: j.id, equipos: Object.fromEntries(j.siglas.map((x, k) => [x, j.equipos[k]])) }])) } : null, nombres); const datos = indicadoresDe(f, enCuartos(juegos), gente); const suyos = juegos.flatMap((j) => j.equipos.map((e) => gente.get(`${j.id}|${e}`))); const completa = suyos.filter((l) => l && conDefensa(l)).length >= 0.8 * suyos.length;
    for (const l of gente.values()) for (const x of l) x.papel = 'jugador'; temporadas.push({ t, juegos, datos, gente: completa ? gente : null });
  }
  let extra = null;
  if (nfl) {
    const semanas = await Promise.all([desde - 2, desde - 1, ...anyos].map((t) => trae(LANZADORES(t))));
    const hechos = new Map(); for (const x of semanas) for (let i = 0; i < x.n; i++) { const n = (x.attempts[i] ?? 0) + (x.sacks_suffered[i] ?? 0); if (x.position[i] === 'QB' && n > 0) (hechos.get(x.player_id[i]) || hechos.set(x.player_id[i], []).get(x.player_id[i])).push({ t: x.season[i], s: x.week[i], n, epa: (x.passing_epa[i] ?? 0) + (x.rushing_epa[i] ?? 0) }); }
    for (const l of hechos.values()) l.sort((a, b) => orden(a.t, a.s) - orden(b.t, b.s)); extra = diaNfl(temporadas, hechos, espnDe);
    const epa = new Map(); for (const x of semanas) for (let i = 0; i < x.n; i++) if (x.position[i] !== 'QB' && pfrDe.has(x.player_id[i])) epa.set(`${pfrDe.get(x.player_id[i])}|${x.season[i]}|${x.week[i]}`, (x.receiving_epa[i] ?? 0) + (x.rushing_epa[i] ?? 0));
    const minutos = new Map(); for (const { t, juegos } of temporadas) for (const [k, l] of minutosNfl(await trae(MINUTOS_NFL(t)), espnPfr, epa, t, new Map(juegos.map((j) => [j.nfl, j.semana])), nombres)) minutos.set(k, l);
    extra.plantillas = sumarFaltas(temporadas, (j, k) => minutos.get(`${j.nfl}|${j.siglas[k]}`), nombres, false);
  } else {
    const hechos = new Map(); for (const { t } of temporadas) for (const [k, l] of hechosNcaaf(await trae(JUGADORES_NCAAF(t)), nombres)) hechos.set(k, l); extra = { plantillas: sumarFaltas(temporadas, (j, k) => hechos.get(`${j.id}|${j.equipos[k]}`), nombres, true) };
  }
  return { temporadas: temporadas.map(({ t, juegos, datos, gente }) => ({ t, juegos, datos, gente, del: new Map(juegos.map((j) => [j.id, nfl ? [j.techo] : []])), hoy: new Map(juegos.map((j) => [j.id, j.hoy ?? { dif: [], suma: [] }])) })), extra, casa: extra.techos && Object.fromEntries(Object.entries(extra.techos).map(([e, n]) => [e, [n]])) };
}
