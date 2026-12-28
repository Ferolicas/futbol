import test from 'node:test';
import assert from 'node:assert/strict';
process.env.PRO_DATABASE_URL ??= 'postgres://prueba@127.0.0.1:1/prueba'; // las funciones puras no la usan
const calculo = await import('../src/equipos-calculo.mjs'); const cuotas = await import('../src/equipos-cuotas.mjs'); const { puntosAmbito, resultadoEquipo } = await import('../src/equipos.mjs');
const nba = await import('../src/nba-calculo.mjs'); const { entero, medioPunto } = await import('../src/lineas-fijas.mjs');
const { MODELOS, cambios, conParte } = await import('../src/tendencia.mjs'); const ind = await import('../src/indicadores-baloncesto.mjs'); const { DEPORTES_ESPN } = await import('../src/espn-deportes.mjs'); const { MERCADOS_JUGADOR_FIJOS } = await import('../src/futbol-lineas.mjs');

// Partidos inventados de un equipo (1): [lo que hace él por periodo, lo que hace el rival].
const partidos = (lista, cfg) => calculo.juegosDe(lista.map((_, i) => ({ id: i + 1, inicio: new Date(Date.UTC(2026, 10, 1 + i)).toISOString(), local_id: i % 2 ? 50 + i : 1, visitante_id: i % 2 ? 1 : 50 + i })),
  lista.flatMap(([suyos, rival], i) => [[1, suyos], [50 + i, rival]].flatMap(([equipo_id, p]) => p.map((puntos, n) => ({ partido_id: i + 1, equipo_id, periodo: n + 1, puntos })))), cfg);
test('línea fija: el .5 que queda justo debajo del promedio, y el número entero en las de "N o más"', () => {
  assert.deepEqual([118.8, 118.9, 118.3, 113.6, 118.5, 22.8, 4.6, -6.2, 0.2].map(medioPunto), [118.5, 118.5, 117.5, 113.5, 118.5, 22.5, 4.5, -6.5, -0.5]); assert.deepEqual([0.9, 1, 2.9].map(entero), [null, 1, 2]);
});
test('equipos: una sola línea por mercado y parte, solo por encima y con sus propios partidos', () => {
  const cfg = calculo.EQUIPOS.nba; const juegos = partidos([[[30, 30, 30, 30], [25, 25, 25, 25]], [[20, 30, 30, 30], [28, 28, 28, 28]], [[29, 29, 29, 27], [26, 26, 26, 26]], [[30, 30, 30, 30, 9], [30, 30, 30, 30, 4]]], cfg);
  const l = calculo.lineasEquipo(1, juegos, cfg, 'nba'); const de = (m, a = 'FG') => l.find((x) => x.mercado === m && x.ambito === a);
  assert.equal(new Set(l.map((x) => `${x.mercado}|${x.ambito}`)).size, l.length); assert.ok(l.every((x) => ['over', 'favorito'].includes(x.lado))); assert.equal(new Set(l.map((x) => x.ambito)).size, 7);
  assert.deepEqual(de('total_equipo'), { mercado: 'total_equipo', ambito: 'FG', lado: 'over', valores: [120, 110, 114, 129], linea: 117.5, de: 4, cumplidos: 2, racha_max: 1, racha_fallo: 1, racha: 1, promedio: 118.3, ahora: 118.3 }); // 120, 110, 114 y 129 con la prórroga
  assert.equal(de('total_equipo', 'Q1').linea, 26.5); assert.equal(de('total_equipo', 'H2').promedio, 59); // las partes no cuentan la prórroga
  assert.equal(de('handicap').promedio, 8.3); assert.equal(de('handicap').linea, -7.5); assert.equal(de('ganador').cumplidos, 3); assert.equal(de('ganador').linea, null); assert.equal(de('ganador').promedio, null);
  assert.equal(de('ambos').linea, 109.5); assert.equal(calculo.lineasEquipo(99, juegos, cfg, 'nba').length, 0);
});
test('equipos: el que pierde de media lleva el hándicap a favor y no lleva ganador; en hockey, periodos', async () => {
  const { lineaDeHoy } = await import('../src/equipos-picks.mjs');
  const cfg = calculo.EQUIPOS.nhl; const l = calculo.lineasEquipo(1, partidos([[[0, 1, 1], [2, 1, 2]], [[1, 1, 1], [1, 1, 3]], [[1, 0, 1], [0, 0, 1]]], cfg), cfg, 'nhl'); const de = (m, a = 'FG') => l.find((x) => x.mercado === m && x.ambito === a);
  assert.deepEqual([...new Set(l.map((x) => x.ambito))], ['FG', 'P1', 'P2', 'P3']); assert.equal(de('handicap').promedio, -1.3); assert.equal(de('handicap').linea, 1.5); assert.equal(lineaDeHoy(de('ganador'), 0, null, true), null); assert.equal(de('total_equipo').linea, 1.5); assert.equal(de('ambos', 'P1').linea, null); assert.equal(lineaDeHoy(de('ambos', 'P1'), 0, null, true), null); // no llega a 0,5
});
// Un partido de un jugador de baloncesto: él, su equipo y el rival. tiros: de 2 intentados y metidos.
const caja = { minutos: 240, fga: 88, fgm: 42, tpa: 34, tpm: 12, fta: 22, ftm: 17, tov: 14 }; const partes = Object.fromEntries(nba.COLUMNAS_CUARTOS.map((c) => [c, 0]));
const jugado = (minutos, fga, fgm, o = {}) => ({ minutos, fga, fgm, tpa: 0, tpm: 0, fta: 0, ftm: 0, tov: 2, oreb: 1, dreb: 5, reb: 6, ast: 4, stl: 1, blk: 1, pts: fgm * 2, con_partes: true, ...partes, q1_pts: fgm, eq: caja, riv: caja, ...o });
test('tendencia: el volumen que cae baja la línea; fallar tiros con el mismo volumen, casi nada', () => {
  const { nba: { jugador } } = MODELOS; const de = (...p) => cambios(jugador, p.map(conParte)); const base = Array(15).fill(jugado(34, 16, 8));
  assert.ok(Object.values(de(...base)).every((c) => Math.abs(c - 1) < 1e-9)); assert.ok(Object.values(cambios(jugador, [])).every((c) => c === 1)); // si nada cambia, sigue en su promedio
  const lanzaMenos = de(...base, ...Array(5).fill(jugado(34, 8, 4))).pts; const falla = de(...base, ...Array(5).fill(jugado(34, 16, 4))).pts; const juegaMenos = de(...base, ...Array(5).fill(jugado(20, 9.4, 4.7))); const sube = de(...base, ...Array(5).fill(jugado(40, 24, 12)));
  assert.ok(lanzaMenos < 0.93 && lanzaMenos < falla - 0.05 && falla > 0.95, `${lanzaMenos} ${falla}`); assert.ok(juegaMenos.pts < 0.9 && juegaMenos.reb < 1); assert.ok(sube.pts > 1.1);
  const l = nba.lineasDe([...base, ...Array(5).fill(jugado(20, 9.4, 4.7))]); const m = (k) => l.find((x) => x.mercado === k); const combo = m('pra').ahora - m('pts').ahora - m('reb').ahora - m('ast').ahora; assert.ok(Math.abs(combo) < 0.2); // el combo es la suma de sus partes
  assert.ok(m('q1pts').ahora < m('q1pts').promedio); assert.equal(m('dd'), undefined);
});
test('tendencia: todos los mercados con número de todos los deportes tienen sus indicadores', () => {
  for (const d of ['nba', 'ncaab']) assert.deepEqual(Object.values(nba.MERCADOS).flatMap((m) => (m.binario ? [] : m.de)).filter((k) => !MODELOS[d].jugador.mercados[k]), []);
  for (const d of ['nfl', 'ncaaf', 'nhl']) assert.deepEqual(Object.entries(DEPORTES_ESPN[d].mercados).filter(([k, m]) => !m.fijo && !MODELOS[d].jugador.mercados[k]).map(([k]) => k), []);
  for (const d of Object.keys(calculo.EQUIPOS)) assert.ok(MODELOS[d].equipo.mercados.pts); assert.deepEqual(MERCADOS_JUGADOR_FIJOS.filter((m) => !m.siNo && !MODELOS.futbol.jugador.mercados[m.dato]), []);
  for (const m of new Set(Object.values(MODELOS).flatMap((x) => Object.values(x)))) { for (const [k, [, , w]] of Object.entries(m.indicadores)) assert.ok(Math.abs(w.reduce((a, b) => a + b, 0) - 1) < 1e-9 && w.length === 3, k); for (const f of Object.values(m.mercados).flat(2)) for (const k of f.slice(1)) assert.ok(m.indicadores[k], k); }
});
test('tendencia: en los equipos cuenta lo que mete y lo que le meten; sin estadísticas, sus puntos', () => {
  const cfg = calculo.EQUIPOS.nba; const q = (n) => [n, n, n, n]; const juegos = partidos([...Array(10).fill([q(28), q(27)]), ...Array(5).fill([q(24), q(27)])], cfg);
  const l = calculo.lineasEquipo(1, juegos, cfg, 'nba'); const de = (m) => l.find((x) => x.mercado === m && x.ambito === 'FG'); assert.ok(de('total_equipo').ahora < de('total_equipo').promedio); assert.ok(de('handicap').ahora < de('handicap').promedio && de('total_partido').ahora < de('total_partido').promedio && de('ambos').ahora < de('ambos').promedio);
  const totales = new Map(juegos.flatMap((j, i) => j.equipos.map((e) => [`${j.id}|${e}`, { ...caja, fga: e === 1 && i >= 10 ? 70 : 88 }]))); const r = calculo.lineasEquipo(1, juegos, cfg, 'nba', totales).find((x) => x.mercado === 'total_equipo' && x.ambito === 'FG'); assert.ok(r.ahora < r.promedio);
});
test('indicadores: las fórmulas son las de siempre', () => {
  const { DE_PARTIDO: I, DE_TOTALES: F, cuentas, acumulado } = ind; const l = { vop: 1.1216, drb: 0.727, ft_pf: 0.8763, fta_pf: 1.1258, ppg: 112.57, ast_fg: 0.6539, fg_ft: 2.1574 }; const red = (x) => Math.round(x * 1000) / 1000;
  const h = { minutos: 36, titular: true, pts: 30, fgm: 11, fga: 20, tpm: 3, tpa: 7, ftm: 5, fta: 6, oreb: 1, dreb: 9, reb: 10, ast: 11, stl: 1, blk: 0, tov: 3, pf: 2, mas_menos: 8, eq: { ...caja, oreb: 10, dreb: 33, ast: 27 }, riv: { ...caja, oreb: 9, dreb: 34, ast: 24 }, av: { min: 36, pos_ataque: 75, pts_ataque: 90, pos_defensa: 75, pts_defensa: 75, pos_fuera: 25, pts_fuera: 25, pos_rival_fuera: 25, pts_rival_fuera: 30, fgm_asistidos: 4, fgm_solo: 7, dfga: 10, dfgm: 4 } }; const s = cuentas(h); const de = (k) => red(I[k][0](s, l));
  assert.deepEqual([de('FG%'), de('2P%'), de('3P%'), de('FT%'), de('eFG%'), de('TS%'), de('3PAr'), de('FTr'), de('AST/TO'), de('DD2'), de('TD3')], [0.55, 0.615, 0.429, 0.833, 0.625, 0.663, 0.35, 0.3, 3.667, 1, 1]); assert.equal(de('GmSc'), red(30 + 4.4 - 14 - 0.4 + 0.7 + 2.7 + 1 + 7.7 - 0.8 - 3));
  assert.deepEqual([de('ORtg'), de('DRtg'), de('NetRtg'), de('On/Off'), de('%UAST'), de('DFG%')], [1.2, 1, 0.2, 0.4, 0.636, 0.4]); assert.equal(de('USG%'), red((20 + 2.64 + 3) / ((88 + 9.68 + 14) * 0.75))); assert.ok(de('ORtg individual') > 1.1 && de('ORtg individual') < 1.6); assert.ok(I.PER[0](s, l) * 15 * 2 > 15); assert.ok(I.OWS[0](s, l) > 0);
  const f = acumulado({ gp: 10, min: 300, pie: 0.1, pos: 600, oreb: 10, dreb: 40, oreb_opciones: 20, dreb_opciones: 60, oreb_cedidos: 5, dreb_cedidos: 5, posesion: 50, toques: 600 }); assert.deepEqual([F['REB Chance %'][0](f), red(F['Adjusted REB Chance %'][0](f)), red(F.PIE[0](f)), red(F['Seconds per Touch'][0](f))], [0.625, 0.714, 0.1, 0.083]);
});
test('indicadores: los totales de la NBA se restan entre fechas, y los pesos salen de lo que pasa después', () => {
  const foto = (gp, porPartido) => ({ gp, min: gp * 30, desvios: porPartido }); const t = (n) => n * 86400000; const historial = Array(12).fill(jugado(30, 15, 7)); const fotos = [foto(7, 14), foto(12, 39)].map((x, i) => ({ t: t(i), x })); const pesos = { stl: { Deflections: [0.5, 0] } };
  const normal = ind.cambiosBaloncesto('nba', historial).stl; assert.equal(normal, 1); const con = ind.cambiosBaloncesto('nba', historial, fotos, pesos).stl; assert.ok(Math.abs(con - (1 + 0.5 * (25 / 150 / (39 / 360) - 1))) < 1e-9); // 5 desvíos por partido en los 5 últimos, 3,25 en la temporada
  assert.equal(ind.cambiosBaloncesto('nba', historial, fotos.slice(1), pesos).stl, 1); assert.equal(ind.cambiosBaloncesto('nba', historial, [foto(2, 4), foto(12, 39)].map((x, i) => ({ t: t(i), x })), pesos).stl, 1); // sin foto de hace 5 partidos no se inventa
  let semilla = 7; const azar = () => (semilla = (semilla * 16807) % 2147483647) / 2147483647; // el que sube los tiros en sus últimos 5 mete más de lo que dicen sus minutos; nada más cambia nada
  const jugadores = Array.from({ length: 220 }, (_, j) => ({ historial: Array.from({ length: 20 }, (_, i) => { const mas = i > 13 && j % 2; const tiros = 14 + (mas ? 6 : 0) + Math.floor(azar() * 3); return { ...jugado(30, tiros, tiros * 0.5), inicio: t(i + j / 300) }; }) }));
  const r = ind.ajustar('nba', jugadores); assert.equal(r.casos, 220 * 12); assert.ok(Object.values(r.mercados).every((m) => m.error.todos <= m.error.principales * 1.01 + 0.005), JSON.stringify(Object.entries(r.mercados).map(([m, x]) => [m, x.error]))); assert.deepEqual(ind.ajustar('nba', jugadores.slice(0, 20)).mercados, {});
});
test('equipos: pintura, contraataque, tras pérdida y segunda oportunidad cuentan, cada uno para quien lo hizo', async () => {
  const ie = await import('../src/indicadores-equipo.mjs'); const ab = await import('../src/nba-abiertos.mjs'); const { parsearEquipos } = await import('../src/sync.mjs');
  for (const n of ['Points in the Paint', 'Fast Break Points', 'Points Off Turnovers', 'Second Chance Points']) for (const p of ['', 'Rival ']) assert.ok(ie.NOMBRES_EQUIPO.includes(p + n), p + n);
  const lado = (o) => ({ pts: 110, fgm: 40, fga: 88, tpm: 12, tpa: 35, ftm: 18, fta: 22, oreb: 10, dreb: 34, ast: 25, stl: 7, blk: 5, tov: 14, pf: 19, pintura: 46, contra: 13, perdidas: 16, ...o });
  // Quien pierde el balón no mete esos puntos: si la fuente se los apunta, pasan al otro.
  const [a, b] = ie.cerrarPartido([lado({ perdidas: 24 }), lado({ perdidas: 9 })], { encajados: true }); assert.deepEqual([a.perdidas, b.perdidas], [9, 24]); assert.equal(ie.cerrarPartido([lado(), lado({ perdidas: 9 })])[1].perdidas, 9);
  assert.equal(ie.cerrarPartido([lado(), lado({ pintura: null })]), null); assert.equal(ie.cerrarPartido([lado(), undefined]), null); assert.ok(!('segunda' in a)); assert.equal(ie.cerrarPartido([lado({ segunda: 14 }), lado()])[0].segunda, 14);
  const stats = (o, label) => Object.entries({ 'fieldGoalsMade-fieldGoalsAttempted': '34-92', 'threePointFieldGoalsMade-threePointFieldGoalsAttempted': '11-33', 'freeThrowsMade-freeThrowsAttempted': '23-24', offensiveRebounds: '15', defensiveRebounds: '28', assists: '19', steals: '10', blocks: '4', totalTurnovers: '12', turnoverPoints: '16', fastBreakPoints: '15', pointsInPaint: '38', fouls: '20', largestLead: '7', ...o }).map(([name, displayValue]) => ({ name, displayValue, label: name === 'turnoverPoints' ? label : name }));
  const sm = (label, o = {}) => ({ header: { competitions: [{ competitors: [{ team: { id: '28' }, score: '102' }, { team: { id: '27' }, score: '109' }] }] }, boxscore: { teams: [{ team: { id: '28' }, statistics: stats(o, label) }, { team: { id: '27' }, statistics: stats({ turnoverPoints: '24', totalTurnovers: '18' }, label) }] } });
  const n = parsearEquipos(sm('Points Conceded Off Turnovers'), 5); assert.deepEqual(n.map((x) => [x.partido_id, x.equipo_id, x.datos.pts, x.datos.perdidas, x.datos.pintura, x.datos.tpa]), [[5, 28, 102, 24, 38, 33], [5, 27, 109, 16, 38, 33]]); assert.equal(parsearEquipos(sm('Points Off Turnovers'), 5)[0].datos.perdidas, 16);
  assert.deepEqual(parsearEquipos(sm('x', { pointsInPaint: '' }), 5), []); assert.deepEqual(parsearEquipos({}, 5), []);
  // De quién son los puntos tras pérdida se ve en los datos; si no está claro, error.
  const pares = (deQuien) => Array.from({ length: 80 }, (_, i) => { const t = [8 + (i * 7) % 13, 8 + (i * 5) % 11]; return t.map((tov, k) => ({ tov, perdidas: t[deQuien === 'suyo' ? k : 1 - k] + (i % 3) })); });
  assert.equal(ab.encajadosTrasPerdida(pares('suyo')), true); assert.equal(ab.encajadosTrasPerdida(pares('rival')), false); assert.throws(() => ab.encajadosTrasPerdida(pares('suyo').slice(0, 20)), /no se sabe/); assert.throws(() => ab.encajadosTrasPerdida(pares('suyo').map(([x, y]) => [{ ...x, perdidas: 1 + (x.tov * y.tov) % 7 }, { ...y, perdidas: 2 }])), /no se sabe/);
  const v = Object.fromEntries(ie.valores(ie.cuentas({ e: lado(), r: lado({ pts: 100, pintura: 30 }) })).map((x, k) => [ie.NOMBRES_EQUIPO[k], x])); assert.equal(v['Points in the Paint'], 46); assert.equal(v['Rival Points in the Paint'], 30); assert.equal(v['+/-'], 10); assert.equal(v['Second Chance Points'], null);
});

test('equipos de NBA y NCAA: el partido de hoy cuenta el rival, la sede y quién es mejor, y solo gana uno', async () => {
  const rv = await import('../src/rival.mjs'); const { lineaDeHoy } = await import('../src/equipos-picks.mjs'); let s = 11; const azar = () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; const ruido = (d) => (azar() + azar() + azar() - 1.5) * d;
  // Liga inventada de 40 equipos: del 1 (el mejor) al 40, a 1 punto cada puesto; en casa, +4. Los buenos juegan más contra los flojos, así que su promedio engaña.
  const caja = (pts) => ({ pts, fgm: 27, fga: 60, tpm: 8, tpa: 22, ftm: 12, fta: 17, oreb: 9, dreb: 25, ast: 14, stl: 6, blk: 3, tov: 12, pf: 17, pintura: 30, contra: 10, perdidas: 13 }); const fuerza = (e) => 20 - e;
  const temporada = (y) => { const juegos = []; const cajas = []; for (let d = 0; d < 30; d++) { const orden = Array.from({ length: 40 }, (_, i) => i + 1).sort(() => azar() - 0.5); for (let k = 0; k < 40; k += 2) {
    const [h, a] = [orden[k], orden[k + 1]]; const neutral = azar() < 0.2; const dif = fuerza(h) - fuerza(a) + (neutral ? 0 : 4) + ruido(14); const total = 144 + ruido(20); const p = [(total + dif) / 2, (total - dif) / 2].map((x) => Math.max(30, Math.round(x))); if (p[0] === p[1]) p[0]++;
    const id = y * 10000 + d * 100 + k; const inicio = Date.UTC(y, 10, 1 + d * 3, 20); const q = p.map((x) => [Math.round(x * 0.47), x - Math.round(x * 0.47)]); juegos.push({ id, inicio, neutral, equipos: [h, a], q, extra: [0, 0] }); [0, 1].forEach((i) => cajas.push({ partido: id, equipo: [h, a][i], inicio, e: caja(p[i]), r: caja(p[1 - i]) })); } } return { juegos, cajas }; };
  const T = [2022, 2023, 2024, 2025, 2026].map(temporada); const r = rv.ajustarRival('ncaab', T); assert.ok(r.error.equipo.hoy < r.error.equipo.promedio && r.error.ambos.hoy < r.error.ambos.promedio, JSON.stringify(r.error)); assert.ok(r.error.ganador > 75, JSON.stringify(r.error)); assert.deepEqual(Object.keys(rv.ajustarRival('ncaab', T.slice(0, 2))), ['casos']);
  const modelo = JSON.parse(JSON.stringify(r.modelo)); const fin = T[4].juegos.at(-1).inicio; const de = rv.pronosticar('ncaab', modelo, T[4], fin + 864e5); const hoy = (local, visitante, neutral = false) => de({ local, visitante, neutral, inicio: new Date(fin + 3 * 864e5) });
  const x = hoy(5, 25); assert.ok(Math.abs(x.FG.dif - 24) < 5, `${x.FG.dif}`); assert.ok(x.FG.dif > hoy(5, 25, true).FG.dif + 2); assert.ok(hoy(25, 5).FG.dif < -10); assert.ok(hoy(5, 6, true).FG.dif < x.FG.dif); // contra uno peor saca más
  const n = [hoy(5, 25, true), hoy(25, 5, true)]; assert.ok(Math.abs(n[0].FG.dif + n[1].FG.dif) < 1e-6 && Math.abs(n[0].FG.suma - n[1].FG.suma) < 1e-6); // en campo neutral da igual a quién se ponga de local
  assert.ok(Math.abs(x.H1.suma + x.H2.suma - x.FG.suma) < 0.5); assert.ok(x.FG.menos < (x.FG.suma - x.FG.dif) / 2 + 1e-6); assert.equal(rv.deHoy('total_equipo', x.FG, 0) + rv.deHoy('total_equipo', x.FG, 1), rv.deHoy('total_partido', x.FG, 0)); assert.equal(rv.deHoy('handicap', x.FG, 1), -x.FG.dif); assert.equal(rv.deHoy('ambos', x.FG, 0), rv.deHoy('ambos', x.FG, 1)); assert.ok(rv.deHoy('ganador', x.FG, 0) > 0.9 && Math.abs(rv.deHoy('ganador', x.FG, 0) + rv.deHoy('ganador', x.FG, 1) - 1) < 1e-9);
  assert.ok(hoy(5, 999).FG.dif > 0); assert.equal(hoy(998, 999), null); assert.ok(Math.abs(rv.elQueMenos(0, 140, 10) - (70 - 10 / Math.sqrt(2 * Math.PI))) < 1e-4); assert.ok(Math.abs(rv.elQueMenos(60, 140, 10) - 40) < 0.01);
  // La línea es lo que se espera hoy (el .5 justo debajo), con sus rachas; el promedio va aparte. «Gana» solo sale desde el 68 %.
  const l = { mercado: 'ambos', ambito: 'FG', valores: [80, 40, 90, 95], linea: 75.5, promedio: 76.3, ahora: 76.3, de: 4, cumplidos: 3 }; const hecha = lineaDeHoy(l, 0, x); const esperado = Math.round(x.FG.menos * 10) / 10; assert.equal(hecha.ahora, esperado); assert.equal(hecha.linea, Math.floor(esperado - 0.5) + 0.5); assert.ok(hecha.linea !== 75.5); assert.equal(hecha.promedio, 76.3); assert.deepEqual([hecha.cumplidos, hecha.racha], [3, 2]); assert.equal(lineaDeHoy(l, 0, null), l);
  const h = [0, 1].map((k) => lineaDeHoy({ mercado: 'handicap', ambito: 'FG', valores: [3, -5] }, k, { FG: { dif: 4.6 } })); assert.deepEqual(h.map((y) => [y.ahora, y.linea]), [[4.6, -4.5], [-4.6, 5.5]]); assert.equal(lineaDeHoy({ mercado: 'total_equipo', ambito: 'FG', valores: [1, 2] }, 0, { FG: { suma: 0.6, dif: 0 } }), null);
  for (const ambito of ['FG', 'H1', 'H2']) { const g = { mercado: 'ganador', ambito, de: 20, cumplidos: 15 }; assert.ok(lineaDeHoy(g, 0, x)); assert.equal(lineaDeHoy(g, 1, x), null); assert.ok(lineaDeHoy({ ...g, cumplidos: 5 }, 0, x)); }
  const g = { mercado: 'ganador', ambito: 'FG', de: 20, cumplidos: 15 }; const con = (gana) => ({ FG: { ...x.FG, gana } }); assert.ok(lineaDeHoy(g, 0, con(0.68))); assert.equal(lineaDeHoy(g, 0, con(0.67)), null); assert.equal(lineaDeHoy(g, 1, con(0.67)), null); assert.ok(lineaDeHoy(g, 1, con(0.3))); assert.equal(lineaDeHoy(g, 0, null), null); // igualado o sin pronóstico: en ninguno
  assert.equal(lineaDeHoy({ ...g, cumplidos: 9 }, 0, null, true), null); assert.ok(lineaDeHoy({ ...g, cumplidos: 10 }, 0, null, true));
});

test('calendario abierto: puntos por periodo, prórrogas y campo neutral', async () => {
  const { juegosCalendario } = await import('../src/nba-abiertos.mjs'); const l = (...v) => `[${v.map((x, i) => `{'displayValue': '${x}', 'period': ${i + 1}.0, 'value': ${x}.0}`).join('\n ')}]`;
  const t = { n: 4, id: [1, 2, 3, 4], date: ['2026-03-20T22:50Z', '2026-03-19T22:50Z', '2026-03-21T22:50Z', '2026-03-22T22:50Z'], neutral_site: [true, false, false, false], status_type_completed: [true, true, false, true], home_id: [7, 8, 9, 9], away_id: [1, 2, 3, 3], home_score: [61, 80, 0, 70], away_score: [67, 78, 0, 60], home_linescores: [l(25, 36), l(35, 35, 10), l(0, 0), l(30, 30)], away_linescores: [l(32, 35), l(30, 40, 8), l(0, 0), l(30, 30)] };
  assert.deepEqual(juegosCalendario(t, 2), [{ id: 2, inicio: Date.UTC(2026, 2, 19, 22, 50), neutral: false, equipos: [8, 2], q: [[35, 35], [30, 40]], extra: [10, 8] }, { id: 1, inicio: Date.UTC(2026, 2, 20, 22, 50), neutral: true, equipos: [7, 1], q: [[25, 36], [32, 35]], extra: [0, 0] }]);
});
test('O/U: el lado de la línea única de la casa sale del nivel de hoy, y sin línea o de sí o no, nada', async () => {
  const ou = await import('../src/ou.mjs'); const casa = { linea: 17.5, over: 1.8, under: 1.97 };
  assert.deepEqual(ou.conOU({ promedio: 16, ahora: 18.1 }, casa), { ou: 'O', ou_linea: 17.5, ou_cuota: 1.8 }); assert.deepEqual(ou.conOU({ promedio: 19, ahora: 17.4 }, casa), { ou: 'U', ou_linea: 17.5, ou_cuota: 1.97 });
  assert.equal(ou.conOU({ promedio: 18, ahora: 17.5 }, casa).ou, 'O'); assert.equal(ou.conOU({ promedio: 17.5, ahora: 17.5 }, casa).ou, 'U'); const nada = { ou: null, ou_linea: null, ou_cuota: null };
  assert.deepEqual([ou.conOU({ promedio: null, ahora: null }, casa), ou.conOU({ promedio: 9, ahora: 9 }, undefined), ou.conOU({ promedio: 9, ahora: 9 }, { linea: 8 })], [nada, nada, nada]);
  const item = (name, id, valor, decimal) => ({ type: { name }, athlete: { $ref: `http://x/athletes/${id}?lang=en` }, current: { target: { displayValue: String(valor) } }, odds: { decimal: { value: decimal } } });
  assert.deepEqual(ou.lineasDK('nba', [item('Total Points', 1, 17.5, '1.80'), item('Total Points', 1, 17.5, '1.97'), item('Points Milestones', 1, '20+', '2'), item('Total Assists', 2, 4, '1.9')]), [{ mercado: 'pts', jugador_id: 1, linea: 17.5, over: 1.8, under: 1.97 }]);
  assert.deepEqual(ou.lineasDK('nfl', [item('Total Receptions (incl. overtime)', 3, 4.5), item('Total Receptions (incl. overtime)', 3, 4.5)]), [{ mercado: 'recepciones', jugador_id: 3, linea: 4.5, over: null, under: null }]);
  for (const [d, m] of Object.entries(ou.NOMBRES_DK)) for (const k of Object.values(m)) assert.ok(d === 'nba' ? nba.MERCADOS[k] : DEPORTES_ESPN[d].mercados[k], `${d} ${k}`);
  assert.deepEqual(ou.lineasBet365('pra', [{ value: 'Ian Jackson - Over 16.5', odd: 1.95 }, { value: 'Ian Jackson - Under 16.5', odd: 1.83 }, { value: 'Otro - Over 9.5', odd: 1.9 }], [{ id: 7, nombre: 'Ian Jackson' }]), [{ mercado: 'pra', jugador_id: 7, linea: 16.5, over: 1.95, under: 1.83 }]);
  const o = (linea, over, under, k = 0) => [{ mercado: 'total_equipo', ambito: 'FG', k, lado: 'over', linea, cuota: over }, { mercado: 'total_equipo', ambito: 'FG', k, lado: 'under', linea, cuota: under }]; const dk = [0, 1].map((indice) => ({ mercado: 'Team Total Points', linea: 111.5, indice, cuota: indice ? 1.85 : 1.95 }));
  assert.deepEqual(ou.lineaEquipo([{ ofertas: [...o(108.5, 1.5, 2.5), ...o(112.5, 1.87, 1.92), ...o(115.5, 2.4, 1.55), ...o(99.5, 1.9, 1.9, 1)] }], 'FG', 0, dk), { linea: 112.5, over: 1.87, under: 1.92 }); assert.deepEqual(ou.lineaEquipo([{ ofertas: [] }], 'FG', 0, dk), { linea: 111.5, over: 1.95, under: 1.85 }); assert.equal(ou.lineaEquipo([], 'H1', 0, dk), null);
});
const fila = (id, seleccion, cuota) => ({ mercado: `${id}:x`, seleccion, cuota, indice: 0 });
test('cuotas: mercados por parte, solo líneas de medio punto y el hándicap con el signo de su escalera', () => {
  const o = cuotas.ofertasApi([fila(54, 'Over 25.5', 1.3), fila(54, 'Over 26', 1.4), fila(47, 'Under 60.5', 1.2), fila(18, 'Home', 1.5), ...[-3.5, -1.5, 1.5, 3.5].map((n) => fila(10, `Away ${n}`, 2 + n * 0.1))]);
  assert.deepEqual(o.slice(0, 3).map(({ mercado, ambito, k, lado, linea }) => [mercado, ambito, k, lado, linea]), [['total_equipo', 'Q3', 0, 'over', 25.5], ['total_partido', 'Q4', null, 'under', 60.5], ['ganador', 'H1', 0, 'favorito', null]]);
  const h = o.filter((x) => x.mercado === 'handicap'); assert.equal(h.length, 4); assert.ok(h.every((x) => x.k === 1)); assert.equal(h.find((x) => x.cuota < 1.7).linea, 3.5); // cuota baja = mucho hándicap a favor
  assert.deepEqual(cuotas.ofertasDraftKings([{ mercado: '2nd Half Moneyline', equipo_id: 5, linea: null, cuota: 1.6, indice: 0 }], [4, 5]).map((x) => [x.mercado, x.ambito, x.k]), [['ganador', 'H2', 1]]);
});
test('cuotas: la de la primera casa que da esa misma línea, pague lo que pague', () => {
  const o = (linea, cuota, k = 0) => ({ mercado: 'total_equipo', ambito: 'Q3', k, lado: 'over', linea, cuota }); const linea = { mercado: 'total_equipo', ambito: 'Q3', lado: 'over', linea: 27.5 };
  const casas = [{ fuente: 'bet365', ofertas: [o(26.5, 1.5), o(27.5, 1.9, 1)] }, { fuente: 'draftkings', ofertas: [] }, { fuente: 'williamhill', ofertas: [o(27.5, 1.05)] }];
  assert.deepEqual([cuotas.ofertaDe(casas, linea, 0).fuente, cuotas.ofertaDe(casas, linea, 0).oferta.cuota], ['williamhill', 1.05]); assert.equal(cuotas.ofertaDe(casas, linea, 1).fuente, 'bet365'); assert.equal(cuotas.ofertaDe(casas, { ...linea, linea: 30.5 }, 0), null);
});
test('cuotas: fútbol americano y hockey, cada mercado por su id y el hándicap corto con el signo del favorito', () => {
  const v = (...l) => l.map(([value, odd]) => ({ value, odd })); const de = (r, f) => r.find((x) => x.fuente === f).ofertas;
  const a = cuotas.casasDe('ncaaf', [{ id: 7, bets: [{ id: 8, name: 'Total - Home', values: v(['Over 33.5', 1.91]) }] }, { id: 4, bets: [{ id: 1, name: 'Home/Away', values: v(['Home', 1.5], ['Away', 2.6]) }, { id: 2, name: 'Asian Handicap', values: v(['Home -3.5', 1.91], ['Away -3.5', 1.9]) }] }]);
  assert.deepEqual(a.map((x) => x.fuente), ['bet365', 'pinnacle']); assert.deepEqual(de(a, 'bet365').filter((x) => x.mercado === 'handicap').map((x) => [x.k, x.linea, x.cuota]), [[0, -3.5, 1.91], [1, 3.5, 1.9]]); assert.deepEqual(de(a, 'pinnacle').map((x) => [x.mercado, x.k, x.linea]), [['total_equipo', 0, 33.5]]);
  const h = cuotas.casasDe('nhl', [{ id: 3, bets: [{ id: 55, name: 'Away Team Total Goals (Including OT)', values: v(['Over 2.5', 1.8]) }, { id: 52, name: 'Over/Under (Reg Time)', values: v(['Over 5.5', 1.9]) }] }]); assert.deepEqual(de(h, 'bet365').map((x) => [x.mercado, x.ambito, x.k, x.linea]), [['total_equipo', 'FG', 1, 2.5]]);
});
test('equipos: liquidación de más de, menos de, ambos anotan, cuartos y mitades; la prórroga solo cuenta en el partido', () => {
  const porCuartos = { 1: { 1: 30, 2: 20, 3: 25, 4: 25, 5: 10 }, 2: { 1: 25, 2: 25, 3: 20, 4: 30, 5: 5 } }; const pts = Object.fromEntries(['FG', 'H1', 'H2', 'Q1', 'Q2', 'Q3', 'Q4'].map((a) => [a, { 1: puntosAmbito(porCuartos[1], a), 2: puntosAmbito(porCuartos[2], a) }]));
  const r = (mercado, ambito, lado, linea, equipo_id = null) => resultadoEquipo({ mercado, ambito, lado, linea, equipo_id }, pts, 1, 2);
  assert.deepEqual(r('total_equipo', 'FG', 'over', 109.5, 1), { estado: 'acierto', valor: 110 }); assert.deepEqual(r('total_equipo', 'Q4', 'under', 24.5, 1), { estado: 'fallo', valor: 25 }); assert.deepEqual(r('total_partido', 'H2', 'over', 99.5), { estado: 'acierto', valor: 100 });
  assert.deepEqual(r('ambos', 'Q3', 'over', 20.5), { estado: 'fallo', valor: 20 }); assert.deepEqual(r('ambos', 'Q3', 'under', 20.5), { estado: 'acierto', valor: 20 }); assert.deepEqual(r('ganador', 'H1', 'favorito', null, 1), { estado: 'anulada', valor: 0 }); assert.deepEqual(r('handicap', 'Q2', 'local', 5.5, 1), { estado: 'acierto', valor: -5 });
});
test('NCAAB jugadores: la mitad es el periodo y la línea de la casa se lee por el nombre', async () => {
  const { ofertasPra, liquidarPartido } = await import('../src/picks.mjs'); assert.equal(typeof liquidarPartido, 'function');
  const sql = nba.cuartosSQL('r', 'ncaab_'); assert.match(sql, /FROM ncaab_jugador_cuarto/); assert.match(sql, /c\.periodo = 1\), 0\)::int AS q1_pts/); assert.match(sql, /c\.periodo = 2\), 0\)::int AS q3_pts/); assert.match(nba.cuartosSQL('r'), /c\.periodo = 3\), 0\)::int AS q3_pts/);
  const o = ofertasPra([{ id: 4, partido_id: 7, seleccion: 'Tre White - Over 23.5', cuota: '1.87' }, { id: 5, partido_id: 7, seleccion: 'Tre White - Under 23.5', cuota: '1.87' }, { id: 6, partido_id: 7, seleccion: 'Otro - Over 9.5', cuota: '1.8' }], [{ id: 7, local_id: 1, visitante_id: 2 }], [{ id: 5, nombre: 'Tre White', equipo_id: 1 }, { id: 6, nombre: 'Tre White', equipo_id: 3 }]);
  assert.deepEqual(o, [{ id: 4, partido_id: 7, jugador_id: 5, mercado: 'pra', linea: 24, cuota: '1.87' }]);
});
test('si a los periodos les falta un gol del marcador, el partido entero vale el marcador y los periodos no cambian', () => {
  const [j] = calculo.juegosDe([{ id: 1, inicio: '2026-10-07', local_id: 1, visitante_id: 2, puntos_local: 5, puntos_visitante: 3 }], [[1, [2, 2, 0]], [2, [1, 1, 1]]].flatMap(([equipo_id, p]) => p.map((puntos, i) => ({ partido_id: 1, equipo_id, periodo: i + 1, puntos }))), calculo.EQUIPOS.nhl);
  assert.deepEqual([calculo.puntosDe(j, 0, 'FG', calculo.EQUIPOS.nhl), calculo.puntosDe(j, 1, 'FG', calculo.EQUIPOS.nhl), calculo.puntosDe(j, 0, 'P3', calculo.EQUIPOS.nhl)], [5, 3, 0]); assert.equal(calculo.marcadorFinal(73, 71), 73);
});
test('NBA: ambos equipos anotan sale con la decena más pegada y los puntos del partido, con la línea de la casa', async () => {
  const ou = await import('../src/ou.mjs'); const { ofertasTotal } = await import('../src/odds.mjs'); const de = (n) => { const r = ou.ouAmbos(n); return `${r.ou}:${r.ou_linea}`; };
  assert.deepEqual([102.4, 98.1, 100, 99.9, 104.9, 105, 108, 110, 114.2, 116].map(de), ['O:99.5', 'U:99.5', 'O:99.5', 'U:99.5', 'O:99.5', 'U:109.5', 'U:109.5', 'O:109.5', 'O:109.5', 'U:119.5']); assert.deepEqual([ou.ouAmbos(null).ou, ou.ouAmbos(undefined).ou], [null, null]);
  const linea = (l, over, under) => [{ seleccion: `Over ${l}`, cuota: over }, { seleccion: `Under ${l}`, cuota: under }]; const ultimas = ofertasTotal([...linea(221.5, 1.7, 2.1), ...linea(223.5, 1.91, 1.9), { seleccion: 'raro', cuota: 2 }]); assert.equal(ultimas.length, 4);
  const viejas = ofertasTotal(linea(219.5, 1.9, 1.9)); assert.deepEqual(ou.lineaPartido([{ ofertas: ultimas }, { ofertas: viejas }], 'FG'), { linea: 223.5, over: 1.91, under: 1.9 }); assert.equal(ou.lineaPartido([{ ofertas: [] }, { ofertas: viejas }], 'FG').linea, 219.5); assert.equal(ou.lineaPartido([{ ofertas: ultimas }], 'H1'), null);
});
// Liga inventada de 10 equipos con 9 jugadores cada uno. El 1 juega rápido, el 2 ataca bien y el 3 defiende bien; en casa, +3. En el 2, su mejor jugador mete 30 y sin él el equipo baja 12.
function ligaNba(temporadas, { dias = 70, azar }) {
  const fin = (e) => ({ ritmo: e === 1 ? 6 : 0, ataque: e === 2 ? 0.09 : 0, defensa: e === 3 ? -0.09 : 0 });
  return temporadas.map((y) => {
    const juegos = []; const cajas = []; const filas = []; for (let d = 0; d < dias; d++) for (let k = 0; k < 5; k++) {
      const h = 1 + ((d + k * 2) % 10); const a = 1 + ((h + (d % 9)) % 10); if (juegos.some((j) => j.d === d && j.equipos.some((e) => e === h || e === a))) continue; const id = y * 1000 + d * 10 + k; const inicio = Date.UTC(y, 9, 20 + d * 2, 24); const p = 99 + fin(h).ritmo + fin(a).ritmo; const falta = azar() < 0.2;
      const pts = [[h, a, 1.5], [a, h, -1.5]].map(([x, z, c]) => p * (1.13 + fin(x).ataque + fin(z).defensa) + c - (x === 2 && falta ? 12 : 0) + (azar() + azar() + azar() - 1.5) * 12); const q = pts.map((t) => { const c = [0.26, 0.25, 0.25].map((f) => Math.round(t * f + (azar() - 0.5) * 3)); return [...c, Math.round(t) - c[0] - c[1] - c[2]]; }); const tot = q.map((v) => v.reduce((x, z) => x + z, 0));
      juegos.push({ id, d, inicio, equipos: [h, a], q, extra: [0, 0], neutral: false }); const caja = (t, o) => ({ pts: t, fga: p - 8, fgm: Math.round((t - 28) / 2), tpm: 12, tpa: 34, ftm: 16, fta: 20, oreb: 10, dreb: 32, ast: 24, stl: 7, blk: 5, tov: 9, pf: 19, pintura: 46, contra: 13, perdidas: 15, segunda: 13, o }); [0, 1].forEach((i) => cajas.push({ partido: id, equipo: [h, a][i], inicio, e: caja(tot[i]), r: caja(tot[1 - i]) }));
      [h, a].forEach((e, i) => { for (let n = 0; n < 9; n++) { if (e === 2 && n === 0 && falta) continue; const pt = e === 2 && n === 0 ? 30 : (tot[i] - (e === 2 && !falta ? 30 : 0)) / (e === 2 && !falta ? 8 : 9); filas.push({ partido: id, jugador: e * 100 + n, equipo: e, v: [n === 0 ? 36 : 25, pt, pt * 0.8, 4, 2, 4, 3, 1, 1, 1, tot[i] - tot[1 - i]] }); } });
    } return { juegos, cajas, filas };
  });
}
test('NBA: el partido de hoy separa ritmo, ataque y defensa, cada parte tiene su cálculo y cuenta quién juega', async () => {
  const { PARTES, medirNba, pronosticarNba } = await import('../src/nba-hoy.mjs'); let s = 5; const azar = () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; const T = ligaNba([2020, 2021, 2022, 2023, 2024, 2025, 2026], { azar }); assert.deepEqual(Object.keys(medirNba(T.slice(0, 2))), ['casos']);
  const r = medirNba(T); assert.equal(r.modelo.nba, true); assert.ok(r.casos > 1000 && r.error.partidos > 100); assert.deepEqual(Object.keys(r.modelo.partes), PARTES); const ruido = 9; assert.ok(r.error.FG.partido < ruido && r.error.FG.equipo < ruido && r.error.Q1.partido < r.error.H1.partido + 1, JSON.stringify(r.error)); for (const a of PARTES) assert.ok(Math.abs(r.modelo.partes[a].menos[1] - 1) < 0.35, a);
  const fin = T.at(-1).juegos.at(-1).inicio; const de = pronosticarNba(JSON.parse(JSON.stringify(r.modelo)), T.at(-1), fin + 864e5); const x = (local, visitante, plantel, neutral = false) => de({ local, visitante, neutral, inicio: new Date(fin + 2 * 864e5), plantel }); const normal = x(5, 6);
  assert.ok(Math.abs(normal.FG.suma - 2 * 99 * 1.13) < 5, `${normal.FG.suma}`); assert.ok(x(1, 6).FG.suma > normal.FG.suma + 7); assert.ok(x(2, 6).FG.dif > normal.FG.dif + 3 && x(2, 6).FG.suma > normal.FG.suma + 3); assert.ok(x(3, 6).FG.dif > normal.FG.dif + 3 && x(3, 6).FG.suma < normal.FG.suma - 3); // ganar por atacar sube el total; por defender lo baja
  assert.ok(x(5, 6).FG.dif > x(5, 6, undefined, true).FG.dif); assert.ok(Math.abs(x(5, 6, undefined, true).FG.dif + x(6, 5, undefined, true).FG.dif) < 1e-6); assert.equal(x(5, 99), null); assert.ok(Math.abs(['Q1', 'Q2', 'Q3', 'Q4'].reduce((t, a) => t + normal[a].suma, 0) - normal.FG.suma) < 2 && Math.abs(normal.H1.suma + normal.H2.suma - normal.FG.suma) < 2);
  const sin = x(2, 6, { fuera: new Set([200]) }).FG; const con = x(2, 6).FG; assert.ok(sin.dif < con.dif - 5 && sin.suma < con.suma - 5, `${con.dif} ${sin.dif}`); assert.ok(Math.abs(x(2, 6, { fuera: new Set([777]) }).FG.dif - con.dif) < 1e-9); assert.ok(con.menos < (con.suma - Math.abs(con.dif)) / 2 + 1 && con.gana > 0.5 && con.gana < 1);
  // Uno que lleva tiempo sin jugar solo cuenta si acaba de salir de la lista de lesionados o ha llegado al equipo.
  const t = T.at(-1); const sinEl = { ...t, filas: t.filas.filter((f) => f.jugador !== 200 || f.partido % 1000 < 550) }; const de2 = pronosticarNba(r.modelo, sinEl, fin + 864e5); const y = (plantel) => de2({ local: 2, visitante: 6, inicio: new Date(fin + 2 * 864e5), plantel }).FG.dif; assert.ok(y({ vuelven: new Set([200]) }) > y({}) + 2); assert.ok(y({ plantilla: new Map([[200, 6]]) }) < y({ vuelven: new Set([200]) }));
});
