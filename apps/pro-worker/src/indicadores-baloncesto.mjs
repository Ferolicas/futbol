// Todos los indicadores de baloncesto (lista del dueño) y cuánto cuenta cada uno en la tendencia de cada mercado. Lógica pura.
// Un indicador es una fórmula sobre lo que suma el jugador en un tramo: la misma con la temporada, sus últimos 10 y sus últimos 5. Lo que cuenta el cambio de cada uno no se decide a mano: ajustar() lo mide con lo que pasó
// en el partido siguiente de todos los jugadores, se repite cada día, y un indicador que no avisa de nada se queda en casi cero.
import { MODELOS, cambios, conParte } from './tendencia.mjs';

const LIGA = { nba: { vop: 1.1216, drb: 0.727, ft_pf: 0.8763, fta_pf: 1.1258, ppg: 112.57, ast_fg: 0.6539, fg_ft: 2.1574 }, ncaab: { vop: 1.0576, drb: 0.7019, ft_pf: 0.8161, fta_pf: 1.1546, ppg: 75.09, ast_fg: 0.5463, fg_ft: 1.84 } }; // medias de la temporada 2026-27, para el PER y los Win Shares
const CAJA = ['pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'reb', 'ast', 'stl', 'blk', 'tov', 'pf', 'mas_menos']; const EQUIPO = ['minutos', 'fga', 'fgm', 'tpa', 'tpm', 'fta', 'ftm', 'tov', 'oreb', 'dreb', 'ast'];
const jug = (x) => x.fga + 0.44 * x.fta + x.tov;
// Lo que suma un partido: su caja, lo que hicieron los dos equipos (el partido entero, e_ y r_; y lo que toca a sus minutos en pista, pe_ y pr_) y, en la NBA, los datos abiertos (nba-abiertos.mjs, con a_).
export function cuentas(h) {
  const x = { n: 1, min: h.minutos ?? 0, titular: h.titular ? 1 : 0 }; for (const c of CAJA) x[c] = h[c] ?? 0; const dobles = [x.pts, x.reb, x.ast, x.stl, x.blk].filter((v) => v >= 10).length; x.dd = dobles >= 2 ? 1 : 0; x.td = dobles >= 3 ? 1 : 0;
  const { parte } = conParte(h); if (parte) { x.p_min = x.min; for (const c of CAJA) x[`p_${c}`] = x[c]; for (const [p, e] of [['e', h.eq], ['r', h.riv]]) for (const c of EQUIPO) { x[`${p}_${c}`] = e[c] ?? 0; x[`p${p}_${c}`] = (e[c] ?? 0) * parte; } }
  if (h.av) { x.a_n = 1; for (const [k, v] of Object.entries(h.av)) x[`a_${k}`] = v; for (const c of ['pts', 'fgm', 'fga', 'fta', 'tov']) x[`ac_${c}`] = x[c]; } return x;
}
const v = (x) => x ?? 0; const entre = (a, b) => (b > 0 ? a / b : null); const pct = (a, b) => (b > 0 ? Math.min(1, a / b) : 0);
// Puntos producidos y posesiones de Dean Oliver, de donde salen el ORtg individual y los Win Shares.
function producido(s) {
  if (!(s.e_fgm > 0) || !(s.p_min > 0) || s.e_fga <= s.p_fga || s.e_fgm <= s.p_fgm) return null; const m = s.p_min / (s.e_minutos / 5); const tl = pct(s.p_ftm, s.p_fta); const tlE = pct(s.e_ftm, s.e_fta); const ptsE = 2 * s.e_fgm + s.e_tpm + s.e_ftm;
  const qAst = m * 1.14 * ((s.e_ast - s.p_ast) / s.e_fgm) + (1 - m) * Math.max(0, (s.e_ast * m - s.p_ast) / Math.max(0.5, s.e_fgm * m - s.p_fgm)); const propio = s.p_fga > 0 ? 1 - 0.5 * ((s.p_pts - s.p_ftm) / (2 * s.p_fga)) * qAst : 0;
  const tsp = s.e_fgm + (1 - (1 - tlE) ** 2) * 0.4 * s.e_fta; const juego = tsp / (s.e_fga + 0.4 * s.e_fta + s.e_tov); const orb = pct(s.e_oreb, s.e_oreb + s.r_dreb); const peso = ((1 - orb) * juego) / ((1 - orb) * juego + orb * (1 - juego)); const quita = 1 - (s.e_oreb / tsp) * peso * juego;
  const pase = 0.5 * ((ptsE - s.e_ftm - (s.p_pts - s.p_ftm)) / (2 * (s.e_fga - s.p_fga))) * s.p_ast; const pos = (s.p_fgm * propio + pase + (1 - (1 - tl) ** 2) * 0.4 * s.p_fta) * quita + s.p_oreb * peso * juego + (s.p_fga - s.p_fgm) * (1 - 1.07 * orb) + (1 - tl) ** 2 * 0.4 * s.p_fta + s.p_tov;
  const pts = (2 * (s.p_fgm + 0.5 * s.p_tpm) * propio + 2 * ((s.e_fgm - s.p_fgm + 0.5 * (s.e_tpm - s.p_tpm)) / (s.e_fgm - s.p_fgm)) * pase + s.p_ftm) * quita + (s.p_oreb * peso * juego * ptsE) / tsp; return { pts, pos };
}
const ows = (s, l) => { const p = producido(s); return p && (p.pts - 0.92 * l.vop * p.pos) / (0.32 * l.ppg) / s.p_min; };
function per(s, l) {
  if (!(s.e_fgm > 0) || !(s.p_min > 0)) return null; const a = s.e_ast / s.e_fgm; const factor = 2 / 3 - (0.5 * l.ast_fg) / (2 * l.fg_ft);
  return (s.p_tpm + (2 / 3) * s.p_ast + (2 - factor * a) * s.p_fgm + s.p_ftm * 0.5 * (1 + (1 - a) + (2 / 3) * a) - l.vop * (s.p_tov + l.drb * (s.p_fga - s.p_fgm) + 0.44 * (0.44 + 0.56 * l.drb) * (s.p_fta - s.p_ftm)) + l.vop * ((1 - l.drb) * s.p_dreb + l.drb * s.p_oreb + s.p_stl + l.drb * s.p_blk) - s.p_pf * (l.ft_pf - 0.44 * l.fta_pf * l.vop)) / s.p_min;
}
const min = (k) => [(s) => entre(v(s[k]), s.min)]; const juego = (k) => [(s) => entre(v(s[k]), s.n)]; const an = (k) => [(s) => entre(v(s[`a_${k}`]), s.a_min)];
// nombre: [fórmula, escala]. Sin escala, su cambio es relativo (un 10 % más); con escala, para lo que puede ser cero o negativo (+/-, ratings), la diferencia dividida entre ella.
export const DE_PARTIDO = {
  GS: [(s) => entre(s.titular, s.n), 1], MIN: juego('min'), PTS: min('pts'), FGM: min('fgm'), FGA: min('fga'), 'FG%': [(s) => entre(s.fgm, s.fga)], '2PM': [(s) => entre(s.fgm - s.tpm, s.min)], '2PA': [(s) => entre(s.fga - s.tpa, s.min)], '2P%': [(s) => entre(s.fgm - s.tpm, s.fga - s.tpa)], '3PM': min('tpm'), '3PA': min('tpa'), '3P%': [(s) => entre(s.tpm, s.tpa)],
  FTM: min('ftm'), FTA: min('fta'), 'FT%': [(s) => entre(s.ftm, s.fta)], OREB: min('oreb'), DREB: min('dreb'), REB: min('reb'), AST: min('ast'), STL: min('stl'), BLK: min('blk'), BLKA: [(s) => entre(v(s.a_taponados), s.a_min)], TOV: min('tov'), PF: min('pf'), '+/-': [(s) => entre(s.mas_menos, s.n), 10], DD2: [(s) => entre(s.dd, s.n), 1], TD3: [(s) => entre(s.td, s.n), 1],
  'eFG%': [(s) => entre(s.fgm + 0.5 * s.tpm, s.fga)], 'TS%': [(s) => entre(s.pts, 2 * (s.fga + 0.44 * s.fta))], 'rTS%': [(s, l) => { const t = entre(s.pts, 2 * (s.fga + 0.44 * s.fta)); return t === null ? null : t - l.vop / 2; }, 0.1], 'USG%': [(s) => entre(v(s.p_fga) + 0.44 * v(s.p_fta) + v(s.p_tov), s.pe_fga + 0.44 * s.pe_fta + s.pe_tov)], '3PAr': [(s) => entre(s.tpa, s.fga)], FTr: [(s) => entre(s.fta, s.fga)],
  'AST%': [(s) => entre(v(s.p_ast), s.pe_fgm - s.p_fgm)], 'TOV%': [(s) => entre(s.tov, jug(s))], 'AST/TO': [(s) => entre(s.ast, s.tov)], AstUsg: [(s) => entre(s.ast, jug(s))], 'ORB%': [(s) => entre(v(s.p_oreb), s.pe_oreb + s.pr_dreb)], 'DRB%': [(s) => entre(v(s.p_dreb), s.pe_dreb + s.pr_oreb)], 'TRB%': [(s) => entre(v(s.p_reb), s.pe_oreb + s.pr_dreb + s.pe_dreb + s.pr_oreb)], 'STL%': [(s) => entre(v(s.p_stl), s.pr_fga + 0.44 * s.pr_fta + s.pr_tov - s.pr_oreb)], 'BLK%': [(s) => entre(v(s.p_blk), s.pr_fga - s.pr_tpa)],
  '%AST': [(s) => entre(v(s.a_fgm_asistidos), v(s.a_fgm_asistidos) + v(s.a_fgm_solo))], '%UAST': [(s) => entre(v(s.a_fgm_solo), v(s.a_fgm_asistidos) + v(s.a_fgm_solo))], PPP: [(s) => entre(s.pts, jug(s))], PPA: [(s) => entre(s.pts, s.fga)], ORtg: [(s) => entre(v(s.a_pts_ataque), s.a_pos_ataque), 0.1], DRtg: [(s) => entre(v(s.a_pts_defensa), s.a_pos_defensa), 0.1],
  NetRtg: [(s) => (s.a_pos_ataque > 0 && s.a_pos_defensa > 0 ? s.a_pts_ataque / s.a_pos_ataque - s.a_pts_defensa / s.a_pos_defensa : null), 0.1], 'On/Off': [(s) => (s.a_pos_ataque > 0 && s.a_pos_defensa > 0 && s.a_pos_fuera > 0 && s.a_pos_rival_fuera > 0 ? s.a_pts_ataque / s.a_pos_ataque - s.a_pts_defensa / s.a_pos_defensa - s.a_pts_fuera / s.a_pos_fuera + s.a_pts_rival_fuera / s.a_pos_rival_fuera : null), 0.1],
  PACE: [(s) => entre(v(s.pe_fga) + 0.44 * v(s.pe_fta) + v(s.pe_tov) - v(s.pe_oreb), s.p_min)], PER: [per, 0.1], OWS: [ows, 0.002], GmSc: [(s) => entre(s.pts + 0.4 * s.fgm - 0.7 * s.fga - 0.4 * (s.fta - s.ftm) + 0.7 * s.oreb + 0.3 * s.dreb + s.stl + 0.7 * s.ast + 0.7 * s.blk - 0.4 * s.pf - s.tov, s.n), 10], 'ORtg individual': [(s) => { const p = producido(s); return p && entre(p.pts, p.pos); }, 0.1],
  DFGM: an('dfgm'), DFGA: an('dfga'), 'DFG%': [(s) => entre(v(s.a_dfgm), s.a_dfga)], 'Shot Quality': [(s) => entre(v(s.a_xfg), s.a_xfg_n)], 'Points in the Paint': an('pts_pintura'), 'Fast Break Points': an('pts_transicion'), 'Second Chance Points': an('pts_segunda'), 'Points Off Turnovers': an('pts_perdidas'), 'Pull-Up': an('t_bote'), Drives: an('t_entrada'), Cut: an('t_corte'), Putbacks: an('t_palmeo'), Transition: an('t_transicion'), 'Tiros en la pintura': an('t_pintura'), 'Step back': an('t_atras'),
  'Ocasiones OREB': [(s) => entre(v(s.a_pista_fga) - v(s.a_pista_fgm), s.a_min)], 'Ocasiones DREB': [(s) => entre(v(s.a_rival_fga) - v(s.a_rival_fgm), s.a_min)], 'Ocasiones AST': [(s) => entre(v(s.a_pista_fga) - v(s.a_tiros), s.a_min)], 'Ocasiones STL': an('perdidas_rival'), 'Ocasiones BLK': an('rival_2pa'),
};
const mt = (k) => [(s) => entre(v(s[k]), s.min)]; const seg = (a, b, e) => [(s) => entre(v(s[a]), s[b]), e]; const jugada = (k) => [(s) => entre(v(s[`${k}_poss`]), s.min)]; const nivelDe = (k, e) => [(s) => entre(s[k], s.min), e];
// Los que la NBA solo da como total de la temporada: el tramo es la diferencia entre la foto de hoy y la de hace 5 o 10 partidos.
export const DE_TOTALES = {
  FD: mt('faltas_recibidas'), PIE: seg('pie', 'pos', 0.05), DWS: nivelDe('ws_def', 0.002), Touches: mt('toques'), 'Front Court Touches': mt('toques_campo'), 'Elbow Touches': mt('toques_codo'), 'Post Touches': mt('toques_poste'), 'Paint Touches': mt('toques_pintura'), 'Time of Possession': mt('posesion'), 'Seconds per Touch': seg('posesion', 'toques'), 'Dribbles per Touch': seg('bote_toque', 'toques'), 'Points per Touch': seg('pts_pista', 'toques'),
  'Drives (NBA)': mt('entradas'), 'Drive PTS': mt('entradas_pts'), 'Passes Made': mt('pases'), 'Passes Received': mt('pases_recibidos'), 'Potential Assists': mt('asist_potenciales'), 'AST / Potential': seg('asist', 'asist_potenciales'), 'Secondary Assists': mt('asist_segundas'), 'Assist Points Created': mt('asist_pts'), 'Catch & Shoot': mt('recibir_fga'), 'Catch & Shoot 3PA': mt('recibir_3pa'), 'Catch & Shoot PTS': mt('recibir_pts'), 'Pull-Up (NBA)': mt('bote_fga'), 'Pull-Up 3PA': mt('bote_3pa'), 'Pull-Up PTS': mt('bote_pts'),
  'Contested Rebounds': [(s) => entre(v(s.oreb_disputados) + v(s.dreb_disputados), s.min)], 'Uncontested Rebounds': [(s) => entre(v(s.oreb) + v(s.dreb) - v(s.oreb_disputados) - v(s.dreb_disputados), s.min)], 'OREB Chances': mt('oreb_opciones'), 'DREB Chances': mt('dreb_opciones'), 'Rebound Chances': [(s) => entre(v(s.oreb_opciones) + v(s.dreb_opciones), s.min)], 'REB Chance %': [(s) => entre(v(s.oreb) + v(s.dreb), v(s.oreb_opciones) + v(s.dreb_opciones))],
  'Adjusted REB Chance %': [(s) => entre(v(s.oreb) + v(s.dreb), v(s.oreb_opciones) + v(s.dreb_opciones) - v(s.oreb_cedidos) - v(s.dreb_cedidos))], Distance: mt('km'), Speed: seg('velocidad', 'min'), 'Rim FGA defended': mt('aro_fga'), 'DFG% (NBA)': seg('d_fgm', 'd_fga'), 'DIFF%': [(s) => (s.d_fga > 0 ? (s.d_fgm - s.d_normal) / s.d_fga : null), 0.05], 'Contested Shots': mt('tiros_puntea'), 'Contested 2PT Shots': mt('tiros_puntea_2'), 'Contested 3PT Shots': mt('tiros_puntea_3'), Deflections: mt('desvios'),
  'Loose Balls Recovered': mt('balones_sueltos'), 'Charges Drawn': mt('cargas'), 'Screen Assists': mt('bloqueos_asist'), 'Screen Assist Points': mt('bloqueos_pts'), 'Box Outs': mt('cierres'), Isolation: jugada('aislado'), 'P&R Ball Handler': jugada('bloqueo_balon'), 'P&R Roll Man': jugada('bloqueo_continua'), 'Post-Up': jugada('poste'), 'Spot-Up': jugada('esquina'), 'Cut (NBA)': jugada('corte'), 'Off Screen': jugada('salida_bloqueo'), 'Hand Off': jugada('mano_a_mano'), 'Transition (NBA)': jugada('transicion'), 'Putbacks (NBA)': jugada('palmeo'),
  RAPM: nivelDe('rapm', 5), 'RAPM ajustado': nivelDe('rapm_ajustado', 5), OBPM: nivelDe('obpm', 5), DBPM: nivelDe('dbpm', 5), BPM: nivelDe('bpm', 5), VORP: [(s) => (s.min > 0 ? (s.bpm / s.min + 2) * (s.min / s.gp / 48) : null), 2], WAR: nivelDe('war', 0.002),
};
const PROMEDIOS = { pie: 'pos', velocidad: 'min', bote_toque: 'toques', d_normal: 'd_fga', rapm: 'min', rapm_ajustado: 'min', obpm: 'min', dbpm: 'min', bpm: 'min' }; // en las fotos son medias de la temporada: por lo que han jugado, para poder restarlas
export const acumulado = (f) => { const x = { ...f }; for (const [k, de] of Object.entries(PROMEDIOS)) if (Number.isFinite(f[k])) x[k] = f[k] * (f[de] ?? 0); return x; };
// Lo que ha hecho entre dos fotos. Si la fuente ha corregido algo hacia atrás o falta la foto, no hay tramo.
const HOLGURA = 3; // los días de descanso o sin publicar dejan fotos sueltas: vale la que queda a 5-8 partidos, o a 10-13
function tramoFotos(fotos, n) {
  const hoy = fotos.at(-1); if (!hoy) return null; const antes = fotos.findLast((f) => f.gp <= hoy.gp - n); if (!antes || hoy.gp - antes.gp > n + HOLGURA || !(hoy.min > antes.min)) return null;
  return Object.fromEntries(Object.keys(hoy).map((k) => [k, v(hoy[k]) - v(antes[k])]));
}

const TRAMOS = [5, 10]; const tope = (x) => Math.max(-1, Math.min(1, x)); const lista = [...Object.entries(DE_PARTIDO).map(([k, x]) => [k, x, 0]), ...Object.entries(DE_TOTALES).map(([k, x]) => [k, x, 1])];
export const NOMBRES = lista.map(([k]) => k);
const cambio = ([f, escala], l, todo, tramo) => { const a = f(todo, l); const b = f(tramo, l); if (a === null || b === null || !Number.isFinite(a) || !Number.isFinite(b)) return 0; return tope(escala ? (b - a) / escala : a > 0 ? b / a - 1 : 0); };
// Lo que ha cambiado cada indicador en sus últimos 5 y en sus últimos 10 frente a su temporada: [ind·5, ind·10, …]. 0 si no ha cambiado o no hay dato. sumas: [temporada, últ. 5, últ. 10]; fotos: las suyas, por orden de partidos jugados.
export function rasgos(sumas, fotos, deporte) {
  const l = LIGA[deporte]; const [todo, ...tr] = sumas; const hoy = fotos.at(-1) ?? null; const tf = hoy ? TRAMOS.map((n) => tramoFotos(fotos, n)) : [null, null];
  return lista.flatMap(([, ind, total]) => TRAMOS.map((_, i) => (total ? (tf[i] ? cambio(ind, l, hoy, tf[i]) : 0) : cambio(ind, l, todo, tr[i]))));
}
export const sumar = (xs) => { const s = {}; for (const x of xs) for (const k in x) s[k] = (s[k] ?? 0) + x[k]; return s; };
export const menos = (a, b) => { const s = {}; for (const k in a) s[k] = a[k] - (b[k] ?? 0); return s; };
const vistas = (fotos, t) => fotos.filter((f) => f.t < t).map((f) => f.x);

// Cuánto cambia cada mercado con todos los indicadores: { pts: 0,97, … }. hoy: lo que se espera del jugador en el partido (jugadores-hoy.mjs); sin ello, la tendencia de lo que forma el mercado (tendencia.mjs). pesos: los de ajustar(), que se suman encima.
const sobreSuMedia = (base, hoy, suMedia) => Object.fromEntries(Object.entries(base).map(([m, b]) => { const p = suMedia(m); return [m, Number.isFinite(hoy?.[m]) && p > 0 ? hoy[m] / p : b]; }));
export function cambiosBaloncesto(deporte, historial, fotos = [], pesos = null, hoy = null) {
  const base = sobreSuMedia(cambios(MODELOS[deporte].jugador, historial.map(conParte)), hoy, (m) => historial.reduce((s, h) => s + (h[m] ?? 0), 0) / historial.length); if (!pesos || !historial.length) return base;
  const c = historial.map(cuentas); const r = rasgos([sumar(c), ...TRAMOS.map((n) => sumar(c.slice(-n)))], vistas(fotos, Infinity), deporte);
  return Object.fromEntries(Object.entries(base).map(([m, b]) => [m, pesos[m] ? Math.max(0, b + r.reduce((a, x, i) => a + x * (pesos[m][NOMBRES[i >> 1]]?.[i & 1] ?? 0), 0)) : b]));
}

const MINIMO = 8; // partidos previos para que un caso cuente en el ajuste
const RARO = 0.1; // lo que casi nadie tiene (triples dobles) no puede pesar más que lo demás por los pocos que lo tienen
const CASTIGOS = [100, 300, 1000, 3000, 10000, 30000, 100000, 1e6]; // cuánto se exige a un indicador para contar; se elige con partidos que el ajuste no ha visto
export function resolver(A, b, castigo) { // Cholesky de (A + castigo·I)·w = b
  const n = b.length; const L = A.map((f, i) => { const x = Float64Array.from(f); x[i] += castigo; return x; });
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) { let s = L[i][j]; for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k]; L[i][j] = i === j ? Math.sqrt(s) : s / L[j][j]; }
  const w = Float64Array.from(b); for (let i = 0; i < n; i++) { for (let k = 0; k < i; k++) w[i] -= L[i][k] * w[k]; w[i] /= L[i][i]; } for (let i = n - 1; i >= 0; i--) { for (let k = i + 1; k < n; k++) w[i] -= L[k][i] * w[k]; w[i] /= L[i][i]; } return w;
}
// Mide cuánto cuenta cada indicador en cada mercado con todos los partidos de la temporada, sobre lo que ya se esperaba. jugadores: [{ id, historial, fotos }]. previas: Map 'partido|jugador' → lo que se esperaba en cada partido, sin haberlo visto (medidor, jugadores-hoy.mjs). Devuelve { casos, mercados: { pts: { pesos: { MIN: [últ. 5, últ. 10] }, error: { promedio, ultimos5, principales, todos } } } }; el error, en los partidos más recientes, sin haberlos visto.
export function ajustar(deporte, jugadores, previas = null) {
  const ms = Object.keys(MODELOS[deporte].jugador.mercados); const casos = [];
  for (const { id, historial: h, fotos = [] } of jugadores) {
    if (h.length <= MINIMO) continue; const c = h.map(cuentas); const ac = [{}]; for (const x of c) ac.push(sumar([ac.at(-1), x])); const conP = h.map(conParte);
    for (let i = MINIMO; i < h.length; i++) {
      const base = sobreSuMedia(cambios(MODELOS[deporte].jugador, conP.slice(0, i)), previas?.get(`${h[i].partido_id}|${id}`), (m) => ac[i][m] / i); const x = rasgos([ac[i], ...TRAMOS.map((n) => menos(ac[i], ac[i - Math.min(n, i)]))], vistas(fotos, +new Date(h[i].inicio)), deporte); const prom = {}; const y = {}; const u5 = {};
      for (const m of ms) { prom[m] = ac[i][m] / i; y[m] = h[i][m]; u5[m] = (ac[i][m] - ac[i - 5][m]) / 5; } casos.push({ t: +new Date(h[i].inicio), x, base, prom, y, u5 });
    }
  }
  casos.sort((a, b) => a.t - b.t); const N = casos.length; const K = NOMBRES.length * 2; if (N < 2000) return { casos: N, mercados: {} };
  const escala = Array.from({ length: K }, (_, k) => Math.sqrt(casos.reduce((s, c) => s + c.x[k] ** 2, 0) / N)); const usa = escala.flatMap((e, k) => (e > 1e-6 ? [k] : [])); usa.forEach((k) => { escala[k] = Math.max(escala[k], RARO); }); const X = casos.map((c) => Float64Array.from(usa, (k) => c.x[k] / escala[k]));
  const matriz = (m, a, b) => { const n = usa.length; const A = Array.from({ length: n }, () => new Float64Array(n)); const z = new Float64Array(n); for (let q = a; q < b; q++) { const p = casos[q].prom[m]; if (!(p > 0)) continue; const f = X[q]; const p2 = p * p; const r = (casos[q].y[m] - p * casos[q].base[m]) * p; for (let i = 0; i < n; i++) { const v0 = f[i]; if (!v0) continue; z[i] += v0 * r; const vi = v0 * p2; const Ai = A[i]; for (let j = 0; j <= i; j++) Ai[j] += vi * f[j]; } } return [A, z]; };
  const error = (m, a, b, f) => { let s = 0; for (let q = a; q < b; q++) s += (casos[q].y[m] - f(casos[q], X[q])) ** 2; return Math.sqrt(s / (b - a)); }; const con = (m, w) => (c, x) => { let s = c.base[m]; for (let i = 0; i < w.length; i++) s += w[i] * x[i]; return c.prom[m] * Math.max(0, s); };
  const c1 = Math.floor(N * 0.55); const c2 = Math.floor(N * 0.75); const mercados = {};
  for (const m of ms) {
    const escalaM = casos.reduce((s, c) => s + c.prom[m] ** 2, 0) / N; if (!(escalaM > 0)) continue; const [A1, z1] = matriz(m, 0, c1); const [A2, z2] = matriz(m, c1, c2); const [A3, z3] = matriz(m, c2, N); const mas = (A, B) => A.map((f, i) => f.map((x, j) => x + B[i][j])); const masV = (a, b) => a.map((x, i) => x + b[i]);
    const castigo = CASTIGOS.map((c) => [error(m, c1, c2, con(m, resolver(A1, z1, c * escalaM))), c]).sort((a, b) => a[0] - b[0])[0][1]; const A12 = mas(A1, A2); const z12 = masV(z1, z2);
    const err = { promedio: error(m, c2, N, (c) => c.prom[m]), ultimos5: error(m, c2, N, (c) => c.u5[m]), principales: error(m, c2, N, (c) => c.prom[m] * c.base[m]), todos: error(m, c2, N, con(m, resolver(A12, z12, castigo * escalaM))) }; const w = resolver(mas(A12, A3), masV(z12, z3), castigo * escalaM);
    const pesos = {}; usa.forEach((k, i) => { const n = NOMBRES[k >> 1]; (pesos[n] ??= [0, 0])[k & 1] = Math.round((w[i] / escala[k]) * 1e5) / 1e5; }); mercados[m] = { castigo, error: Object.fromEntries(Object.entries(err).map(([k, x]) => [k, Math.round(x * 1000) / 1000])), pesos };
  }
  return { casos: N, usados: [...new Set(usa.map((k) => NOMBRES[k >> 1]))], mercados };
}
