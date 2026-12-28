// Todos los indicadores de los equipos de baloncesto (NBA y NCAA), los suyos y los de los rivales que se ha encontrado: tiros, triples, libres, rebotes, pérdidas, ritmo, puntos en la pintura, contraataque, tras pérdida, segunda oportunidad…
// Cuánto cuenta cada uno en el partido de hoy lo mide rival.mjs. Lógica pura.

// Lo que tiene que traer un partido para contar. Los opcionales llegan más tarde (segunda oportunidad: jugada a jugada, una vez al día) o no están en todas las temporadas: cada uno cuenta solo los partidos en los que está.
export const FIJOS = ['pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'ast', 'stl', 'blk', 'tov', 'pf', 'pintura', 'contra', 'perdidas'];
export const OPCIONALES = ['segunda', 'segunda_t', 'ventaja', 'delante'];
// Los dos lados de un partido listos para guardar, o null si falta algo. `perdidas` es lo que mete un equipo después de una pérdida del rival; hay fuentes que lo apuntan al que perdió el balón (encajados: true) y se le devuelve a quien lo metió.
export function cerrarPartido([a, b], { encajados = false } = {}) {
  if (![a, b].every((x) => x && FIJOS.every((k) => Number.isFinite(x[k])) && x.fga > 0 && x.pintura <= x.pts)) return null;
  const limpio = (x, perdidas) => Object.fromEntries([...FIJOS.map((k) => [k, k === 'perdidas' ? perdidas : x[k]]), ...OPCIONALES.flatMap((k) => (Number.isFinite(x[k]) ? [[k, x[k]]] : []))]);
  return [limpio(a, encajados ? b.perdidas : a.perdidas), limpio(b, encajados ? a.perdidas : b.perdidas)];
}

const entre = (a, b) => (b > 0 && Number.isFinite(a) ? a / b : null); const v = (x) => x ?? 0;
const lado = (p, q, pre) => {
  const juego = (k) => (s) => entre(v(s[p + k]), s.n); const suelto = (k) => (s) => entre(v(s[p + k]), s[`${p}n_${k}`]); const jug = (s, x = p) => s[`${x}fga`] + 0.44 * s[`${x}fta`] + s[`${x}tov`]; const pos = (s, x = p) => jug(s, x) - s[`${x}oreb`]; const parte = (k) => (s) => entre(v(s[p + k]), s[`${p}pts`]);
  return Object.fromEntries(Object.entries({
    PTS: juego('pts'), FGM: juego('fgm'), FGA: juego('fga'), 'FG%': (s) => entre(s[`${p}fgm`], s[`${p}fga`]), '2PM': (s) => entre(s[`${p}fgm`] - s[`${p}tpm`], s.n), '2PA': (s) => entre(s[`${p}fga`] - s[`${p}tpa`], s.n), '2P%': (s) => entre(s[`${p}fgm`] - s[`${p}tpm`], s[`${p}fga`] - s[`${p}tpa`]),
    '3PM': juego('tpm'), '3PA': juego('tpa'), '3P%': (s) => entre(s[`${p}tpm`], s[`${p}tpa`]), FTM: juego('ftm'), FTA: juego('fta'), 'FT%': (s) => entre(s[`${p}ftm`], s[`${p}fta`]), 'eFG%': (s) => entre(s[`${p}fgm`] + 0.5 * s[`${p}tpm`], s[`${p}fga`]), 'TS%': (s) => entre(s[`${p}pts`], 2 * (s[`${p}fga`] + 0.44 * s[`${p}fta`])),
    '3PAr': (s) => entre(s[`${p}tpa`], s[`${p}fga`]), FTr: (s) => entre(s[`${p}fta`], s[`${p}fga`]), OREB: juego('oreb'), DREB: juego('dreb'), REB: (s) => entre(s[`${p}oreb`] + s[`${p}dreb`], s.n), 'ORB%': (s) => entre(s[`${p}oreb`], s[`${p}oreb`] + s[`${q}dreb`]), 'TRB%': (s) => entre(s[`${p}oreb`] + s[`${p}dreb`], s[`${p}oreb`] + s[`${p}dreb`] + s[`${q}oreb`] + s[`${q}dreb`]),
    AST: juego('ast'), 'AST%': (s) => entre(s[`${p}ast`], s[`${p}fgm`]), 'AST/TO': (s) => entre(s[`${p}ast`], s[`${p}tov`]), STL: juego('stl'), 'STL%': (s) => entre(s[`${p}stl`], pos(s, q)), BLK: juego('blk'), 'BLK%': (s) => entre(s[`${p}blk`], s[`${q}fga`] - s[`${q}tpa`]), TOV: juego('tov'), 'TOV%': (s) => entre(s[`${p}tov`], jug(s)), PF: juego('pf'), FanDuel: (s) => entre(s[`${p}pts`] + 1.2 * (s[`${p}oreb`] + s[`${p}dreb`]) + 1.5 * s[`${p}ast`] + 3 * (s[`${p}stl`] + s[`${p}blk`]) - s[`${p}tov`], s.n), ORtg: (s) => entre(s[`${p}pts`], pos(s)),
    'Points in the Paint': juego('pintura'), '% PTS Paint': parte('pintura'), 'Fast Break Points': juego('contra'), '% PTS Fast Break': parte('contra'), 'Points Off Turnovers': juego('perdidas'), 'PTS por pérdida del rival': (s) => entre(s[`${p}perdidas`], s[`${q}tov`]),
    'Second Chance Points': suelto('segunda'), 'Second Chance FGA': suelto('segunda_t'), 'Mayor ventaja': suelto('ventaja'), '% tiempo por delante': suelto('delante'),
  }).map(([k, f]) => [pre + k, [f]]));
};
const valor = (s, p) => s[`${p}pts`] + s[`${p}fgm`] + s[`${p}ftm`] - s[`${p}fga`] - s[`${p}fta`] + s[`${p}dreb`] + 0.5 * s[`${p}oreb`] + s[`${p}ast`] + s[`${p}stl`] + 0.5 * s[`${p}blk`] - s[`${p}pf`] - s[`${p}tov`]; const posesiones = (s, p) => s[`${p}fga`] + 0.44 * s[`${p}fta`] + s[`${p}tov`] - s[`${p}oreb`];
// nombre: [fórmula]. «Rival …»: lo que le hacen (su defensa).
export const INDICADORES = { ...lado('e_', 'r_', ''), ...lado('r_', 'e_', 'Rival '), PACE: [(s) => entre(posesiones(s, 'e_') + posesiones(s, 'r_'), 2 * s.n)], '+/-': [(s) => entre(s.e_pts - s.r_pts, s.n)], NetRtg: [(s) => { const [a, b] = [posesiones(s, 'e_'), posesiones(s, 'r_')]; return a > 0 && b > 0 ? s.e_pts / a - s.r_pts / b : null; }], PIE: [(s) => entre(valor(s, 'e_'), valor(s, 'e_') + valor(s, 'r_'))] };
export const NOMBRES_EQUIPO = Object.keys(INDICADORES); const lista = Object.values(INDICADORES);

// Lo que suma un partido: lo suyo (e_) y lo del rival (r_).
export const cuentas = ({ e, r }) => { const x = { n: 1 }; for (const [p, d] of [['e_', e], ['r_', r]]) { for (const k of FIJOS) x[p + k] = d[k]; for (const k of OPCIONALES) if (Number.isFinite(d[k])) { x[p + k] = d[k]; x[`${p}n_${k}`] = 1; } } return x; };
// El valor de cada indicador con lo que se lleva sumado (null si no se puede calcular), en el orden de NOMBRES_EQUIPO.
export const valores = (s) => lista.map(([f]) => { const x = f(s); return Number.isFinite(x) ? x : null; });
