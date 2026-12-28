import test from 'node:test';
import assert from 'node:assert/strict';

process.env.PRO_DATABASE_URL ||= 'postgresql://x:x@127.0.0.1:5432/x';
const { leerBajas, listaLesionados, resultadoMenos, resultadoRecomendacion } = await import('../src/picks.mjs');
const nba = await import('../src/nba-calculo.mjs');
const { estadisticasPorCuarto, estadoPartido, parsearCaja } = await import('../src/sync.mjs');
const { filasDraftKings, filasBet365, lineasHistorico } = await import('../src/odds.mjs');
const { pool } = await import('../src/db.mjs');
test.after(() => pool.end());

test('liquidación: acierto, fallo y anulada', () => {
  const fila = { jugo: true, pts: 12, reb: 5, ast: 3, stl: 1, blk: 1, tpm: 2 };
  assert.deepEqual(resultadoRecomendacion('pts', 10, fila), { estado: 'acierto', valor: 12 });
  assert.deepEqual(resultadoRecomendacion('pts', 13, fila), { estado: 'fallo', valor: 12 });
  assert.deepEqual(resultadoRecomendacion('pra', 20, fila), { estado: 'acierto', valor: 20 });
  assert.deepEqual(resultadoRecomendacion('sb', 3, fila), { estado: 'fallo', valor: 2 });
  assert.deepEqual(resultadoRecomendacion('pts', 10, { ...fila, jugo: false }), { estado: 'anulada', valor: null });
  assert.deepEqual(resultadoRecomendacion('pts', 10, null), { estado: 'anulada', valor: null });
});
test('estado de partido ESPN', () => {
  assert.equal(estadoPartido({ type: { state: 'pre', name: 'STATUS_SCHEDULED' } }), 'programado');
  assert.equal(estadoPartido({ type: { state: 'in', name: 'STATUS_IN_PROGRESS' } }), 'en_juego');
  assert.equal(estadoPartido({ type: { state: 'post', completed: true, name: 'STATUS_FINAL' } }), 'final');
  assert.equal(estadoPartido({ type: { state: 'pre', name: 'STATUS_POSTPONED' } }), 'aplazado');
});
test('estadísticas por cuarto desde la jugada a jugada', () => {
  const a = (id) => ({ athlete: { id } });
  const plays = [
    { id: '1', period: { number: 1 }, type: { text: 'Jump Shot' }, text: 'A makes three point jumper (B assists)', scoringPlay: true, scoreValue: 3, shootingPlay: true, participants: [a('10'), a('11')] },
    { id: '2', period: { number: 1 }, type: { text: 'Defensive Rebound' }, text: 'C defensive rebound', participants: [a('12')] },
    { id: '3', period: { number: 2 }, type: { text: 'Free Throw - 1 of 2' }, text: 'A makes free throw 1 of 2', scoringPlay: true, scoreValue: 1, shootingPlay: true, participants: [a('10')] },
    { id: '4', period: { number: 2 }, type: { text: 'Layup Shot' }, text: 'D blocks A\'s layup', scoringPlay: false, scoreValue: 0, shootingPlay: true, participants: [a('10'), a('13')] },
    { id: '5', period: { number: 2 }, type: { text: 'Bad Pass' }, text: 'A bad pass (E steals)', participants: [a('10'), a('14')] },
    { id: '5', period: { number: 2 }, type: { text: 'Bad Pass' }, text: 'A bad pass (E steals)', participants: [a('10'), a('14')] },
  ];
  const r = estadisticasPorCuarto(plays);
  const g = (j, p) => r.find((x) => x.jugador_id === j && x.periodo === p);
  assert.deepEqual([g(10, 1).pts, g(10, 1).tpm, g(11, 1).ast, g(12, 1).reb], [3, 1, 1, 1]);
  assert.deepEqual([g(10, 2).pts, g(13, 2).blk, g(14, 2).stl], [1, 1, 1]);
});
test('caja de puntuación: DNP y jugadores con minutos', () => {
  const sm = { boxscore: { players: [{ team: { id: '5' }, statistics: [{ labels: ['MIN', 'PTS', 'FG', '3PT', 'FT', 'REB', 'AST', 'TO', 'STL', 'BLK', 'OREB', 'DREB', 'PF', '+/-'], athletes: [
    { athlete: { id: '1', displayName: 'Uno' }, starter: true, didNotPlay: false, stats: ['30', '20', '8-15', '2-5', '2-2', '5', '4', '1', '1', '0', '1', '4', '2', '+7'] },
    { athlete: { id: '2', displayName: 'Dos' }, starter: false, didNotPlay: true, reason: 'COACH\'S DECISION', stats: [] },
    { athlete: { displayName: 'Aún Sin Número' }, starter: false, didNotPlay: false, stats: ['3', '0', '0-1', '0-0', '0-0', '0', '0', '0', '0', '0', '0', '0', '0', '0'] },
  ] }] }] } };
  const f = parsearCaja(sm);
  assert.equal(f[0].jugo, true); assert.equal(f[0].pts, 20); assert.equal(f[0].tpm, 2); assert.equal(f[0].mas_menos, 7);
  assert.equal(f[1].jugo, false); assert.equal(f[1].minutos, 0);
  assert.equal(f.length, 2, 'quien llega sin número no impide guardar a los demás');
});
test('cuotas DraftKings y Bet365 → filas', () => {
  const it = { athlete: { $ref: 'http://x/athletes/6583?lang=en' }, type: { name: 'Points Milestones' }, odds: { decimal: { value: '1.12' }, american: { value: '-800' } }, current: { target: { value: 15 } }, lastUpdated: '2026-12-18T04:54Z' };
  const f = filasDraftKings([it, it]);
  assert.equal(f.length, 2); assert.equal(f[0].jugador_id, 6583); assert.equal(f[0].linea, 15); assert.equal(f[1].indice, 1); assert.equal(f[0].cuota, 1.12);
  const b = filasBet365([{ id: 2, name: 'Home/Away', values: [{ value: 'Home', odd: '1.50' }, { value: 'Away', odd: '2.60' }] }, { id: 4, name: 'Over/Under', values: [{ value: 'Over 215.5', odd: '1.90' }] }]);
  assert.equal(b.length, 3); assert.equal(b[2].linea, 215.5); assert.equal(b[0].linea, null);
});

test('cuartos y mitades: liquidación con los datos de su parte', () => {
  const partes = { jugo: true, q1_pts: 9, q2_pts: 4, q3_pts: 6, q4_pts: 0, q3_reb: 2, q4_reb: 3 };
  assert.deepEqual(resultadoRecomendacion('h1pts', 13, partes), { estado: 'acierto', valor: 13 });
  assert.deepEqual(resultadoRecomendacion('h2pts', 7, partes), { estado: 'fallo', valor: 6 });
  assert.deepEqual(resultadoRecomendacion('q4reb', 3, partes), { estado: 'acierto', valor: 3 });
  assert.deepEqual(resultadoRecomendacion('h2reb', 5, partes), { estado: 'acierto', valor: 5 });
  const fila = { jugo: true, pts: 20, reb: 5, ast: 3, stl: 0, blk: 0, tpm: 2, q1_pts: 9, q1_reb: 1, q1_ast: 2 };
  assert.deepEqual(resultadoRecomendacion('q1pts', 8, fila), { estado: 'acierto', valor: 9 });
  assert.deepEqual(resultadoRecomendacion('q1reb', 2, fila), { estado: 'fallo', valor: 1 });
  assert.deepEqual(resultadoRecomendacion('q1ast', 2, { ...fila, jugo: false }), { estado: 'anulada', valor: null });
});
test('double double y triple double: 1 si cumple, 0 si no, anulada si no juega', () => {
  const dd = { jugo: true, pts: 22, reb: 11, ast: 4, stl: 0, blk: 0 };
  const td = { jugo: true, pts: 22, reb: 11, ast: 10, stl: 0, blk: 0 };
  const no = { jugo: true, pts: 22, reb: 9, ast: 9, stl: 3, blk: 1 };
  assert.deepEqual(resultadoRecomendacion('dd', 1, dd), { estado: 'acierto', valor: 1 });
  assert.deepEqual(resultadoRecomendacion('td', 1, dd), { estado: 'fallo', valor: 0 });
  assert.deepEqual(resultadoRecomendacion('td', 1, td), { estado: 'acierto', valor: 1 });
  assert.deepEqual(resultadoRecomendacion('dd', 1, no), { estado: 'fallo', valor: 0 });
  assert.deepEqual(resultadoRecomendacion('dd', 1, { ...dd, jugo: false }), { estado: 'anulada', valor: null });
  assert.deepEqual(nba.serie('dd', [dd, td, no]), [1, 1, 0]); assert.deepEqual(nba.serie('td', [dd, td, no]), [0, 1, 0]);
});

const { resultadoEquipo, puntosAmbito } = await import('../src/equipos.mjs');
test('equipos: puntos por ámbito', () => {
  assert.equal(puntosAmbito({ 1: 25, 2: 30, 3: 20, 4: 28, 5: 10 }, 'FG'), 113);
  assert.equal(puntosAmbito({ 1: 25, 2: 30, 3: 20, 4: 28, 5: 10 }, 'H1'), 55);
  assert.equal(puntosAmbito({ 1: 25, 2: 30, 3: 20, 4: 28 }, 'Q1'), 25);
});
test('equipos: liquidación de ganador, under y hándicap', () => {
  const pts = { FG: { 1: 100, 2: 110 }, H1: { 1: 50, 2: 50 }, Q1: { 1: 20, 2: 30 } };
  const r = (mercado, ambito, equipo_id, linea) => ({ mercado, ambito, equipo_id, linea });
  assert.deepEqual(resultadoEquipo(r('ganador', 'FG', 2, null), pts, 1, 2), { estado: 'acierto', valor: 10 });
  assert.deepEqual(resultadoEquipo(r('ganador', 'H1', 1, null), pts, 1, 2), { estado: 'anulada', valor: 0 });
  assert.deepEqual(resultadoEquipo(r('total_equipo', 'FG', 1, 100.5), pts, 1, 2), { estado: 'acierto', valor: 100 });
  assert.deepEqual(resultadoEquipo(r('total_equipo', 'Q1', 2, 29.5), pts, 1, 2), { estado: 'fallo', valor: 30 });
  assert.deepEqual(resultadoEquipo(r('total_partido', 'FG', null, 210.5), pts, 1, 2), { estado: 'acierto', valor: 210 });
  assert.deepEqual(resultadoEquipo(r('handicap', 'FG', 1, 10), pts, 1, 2), { estado: 'anulada', valor: -10 });
  assert.deepEqual(resultadoEquipo(r('handicap', 'FG', 1, 10.5), pts, 1, 2), { estado: 'acierto', valor: -10 });
  assert.deepEqual(resultadoEquipo(r('handicap', 'FG', 2, -10.5), pts, 1, 2), { estado: 'fallo', valor: 10 });
});

const { normalizar, emparejar } = await import('../src/ncaab.mjs');
test('ncaab: emparejar ESPN con la casa por nombre y orientación', () => {
  assert.equal(normalizar('Saint Mary’s (CA)'), 'saint mary s ca');
  assert.equal(emparejar({ local: { nombre: 'San Diego State Aztecs', location: 'San Diego State', corto: 'San Diego St' }, visitante: { nombre: 'Long Island University Sharks', location: 'Long Island University', corto: 'Long Island' } }, [{ id: 5, teams: { home: { name: 'San Diego State' }, away: { name: 'LIU Sharks' } } }]).api.id, 5);
  const alias = [{ id: 9, timestamp: 1000, teams: { home: { name: 'Brigham Young' }, away: { name: 'CSU Bakersfield' } } }];
  assert.equal(emparejar({ inicio: new Date(1000 * 1000).toISOString(), local: { nombre: 'BYU Cougars', location: 'BYU', corto: 'BYU' }, visitante: { nombre: 'Cal State Bakersfield Roadrunners', location: 'Cal State Bakersfield', corto: 'Bakersfield' } }, alias).api.id, 9);
  assert.equal(emparejar({ inicio: new Date((1000 + 5 * 3600) * 1000).toISOString(), local: { nombre: 'BYU Cougars', location: 'BYU', corto: 'BYU' }, visitante: { nombre: 'Cal State Bakersfield Roadrunners', location: 'Cal State Bakersfield', corto: 'Bakersfield' } }, alias), null);
  const eq = (nombre, location, corto) => ({ nombre, location, corto });
  const juegos = [
    { id: 1, teams: { home: { name: 'Ohio State' }, away: { name: 'Kansas' } } },
    { id: 2, teams: { home: { name: 'Charleston Southern' }, away: { name: 'Charleston' } } },
    { id: 3, teams: { home: { name: 'Kansas State' }, away: { name: 'UALR' } } },
  ];
  const kansas = eq('Kansas Jayhawks', 'Kansas', 'Kansas');
  const osu = eq('Ohio State Buckeyes', 'Ohio State', 'Ohio St');
  assert.deepEqual(emparejar({ local: kansas, visitante: osu }, juegos), { api: juegos[0], invertido: true });
  assert.deepEqual(emparejar({ local: osu, visitante: kansas }, juegos), { api: juegos[0], invertido: false });
  // "Charleston" no se confunde con "Charleston Southern"
  assert.equal(emparejar({ local: eq('Charleston Southern Buccaneers', 'Charleston Southern', 'Charleston So'), visitante: eq('Charleston Cougars', 'Charleston', 'Charleston') }, juegos).api.id, 2);
  assert.equal(emparejar({ local: eq('Kansas State Wildcats', 'Kansas State', 'Kansas St'), visitante: eq('Little Rock Trojans', 'Little Rock', 'Little Rock') }, juegos).api.id, 3);
  assert.equal(emparejar({ local: kansas, visitante: eq('Duke Blue Devils', 'Duke', 'Duke') }, juegos), null);
});
test('ncaab: mitades — 1ª mitad es el periodo 1 y no hay cuartos', async () => {
  const { EQUIPOS: { ncaab: MITADES, nhl } } = await import('../src/equipos-calculo.mjs'); assert.equal(puntosAmbito({ 1: 1, 2: 0, 3: 2, 5: 1 }, 'P3', nhl), 2);
  assert.equal(puntosAmbito({ 1: 30, 2: 40, 3: 8 }, 'H1', MITADES), 30);
  assert.equal(puntosAmbito({ 1: 30, 2: 40, 3: 8 }, 'FG', MITADES), 78);
  assert.equal(puntosAmbito({ 1: 30, 2: 40 }, 'Q1', MITADES), null);
});

const fut = await import('../src/futbol.mjs');
test('fútbol: estados y conversión de un partido de API-Sports', () => {
  assert.equal(fut.estadoFut('NS'), 'programado');
  assert.equal(fut.estadoFut('HT'), 'en_juego');
  assert.equal(fut.estadoFut('AET'), 'final');
  assert.equal(fut.estadoFut('PST'), 'aplazado');
  const f = {
    fixture: { id: 7, date: '2026-08-21T19:00:00+00:00', status: { short: 'FT', elapsed: 90 } },
    league: { id: 39, season: 2026, round: 'Regular Season - 1' },
    teams: { home: { id: 42, name: 'Arsenal', logo: 'a.png' }, away: { id: 1346, name: 'Coventry' } },
    goals: { home: 3, away: 0 },
    score: { halftime: { home: 2, away: 0 }, fulltime: { home: 3, away: 0 }, extratime: { home: null, away: null }, penalty: { home: null, away: null } },
  };
  const p = fut.filaPartido(f);
  assert.equal(p.estado, 'final'); assert.equal(p.ht_local, 2); assert.equal(p.ft_local, 3); assert.equal(p.et_local, null);
  assert.equal(p.local.id, 42); assert.equal(p.visitante.logo, null);
});
test('fútbol: estadísticas de equipo y de jugadores', () => {
  const eq = fut.filasEstadisticas([{ team: { id: 42 }, statistics: [
    { type: 'Total Shots', value: 20 }, { type: 'Shots on Goal', value: 6 }, { type: 'Corner Kicks', value: 8 }, { type: 'Fouls', value: 10 },
    { type: 'Yellow Cards', value: 1 }, { type: 'Red Cards', value: null }, { type: 'Ball Possession', value: '64%' }, { type: 'Goalkeeper Saves', value: 1 }] }]);
  assert.deepEqual(eq[0], { equipo_id: 42, tiros: 20, tiros_puerta: 6, corners: 8, faltas: 10, amarillas: 1, rojas: null, fueras_juego: null, posesion: 64, paradas: 1 });
  const j = fut.filasJugadores([{ team: { id: 42 }, players: [
    { player: { id: 9, name: 'X' }, statistics: [{ games: { minutes: 90, position: 'F', substitute: false }, goals: { total: 2, assists: 1, saves: null }, shots: { total: 5, on: 3 }, fouls: { committed: 1, drawn: 2 }, cards: { yellow: 1, red: 0 }, penalty: { scored: 1, missed: 0 } }] },
    { player: { id: 10, name: 'sin datos' }, statistics: [] }] }]);
  assert.equal(j.length, 1);
  assert.deepEqual([j[0].goles, j[0].asistencias, j[0].tiros_puerta, j[0].titular, j[0].pen_marcados], [2, 1, 3, true, 1]);
});
test('fútbol: el registro de competiciones no repite ids', async () => {
  const { COMPETICIONES } = await import('../src/futbol-competiciones.mjs');
  const ids = COMPETICIONES.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes(140) && ids.includes(1) && ids.includes(2));
});
test('fútbol: eventos del partido', () => {
  const ev = fut.filasEventos([
    { time: { elapsed: 15, extra: null }, team: { id: 42 }, player: { id: 978, name: 'K. Havertz' }, assist: { id: 1, name: 'R. Calafiori' }, type: 'Goal', detail: 'Normal Goal' },
    { time: { elapsed: 90, extra: 3 }, team: { id: 9 }, player: { id: 5, name: 'Y' }, assist: { id: null, name: null }, type: 'Card', detail: 'Yellow Card' },
    { time: { elapsed: null }, team: { id: 9 }, type: 'Var', detail: 'x' },
    { time: { elapsed: 10, extra: null }, team: { id: 9 }, type: null, detail: 'x' }]);
  assert.equal(ev.length, 2);
  assert.deepEqual([ev[0].minuto, ev[0].tipo, ev[0].asistente], [15, 'Goal', 'R. Calafiori']);
  assert.deepEqual([ev[1].minuto, ev[1].extra, ev[1].asistente_id], [90, 3, null]);
});

const fp = await import('../src/futbol-picks.mjs');
const reg = (id, t, L, V, ftl, ftv, htl, htv, extra = {}) => fp.crearRegistro(
  { id, competicion_id: 1, inicio: new Date(2026, 0, t).toISOString(), local_id: L, visitante_id: V, ft_local: ftl, ft_visitante: ftv, goles_local: ftl, goles_visitante: ftv, ht_local: htl, ht_visitante: htv, estado_api: 'FT', ...extra },
  extra.est ?? null, extra.ev ?? null);
const fl = await import('../src/futbol-lineas.mjs');
// liguilla de 6 equipos ida y vuelta: el 10 gana a todos 3-0, el 20 pierde con todos 0-2 y los demás empatan 1-1
const liguilla = (comp, invertida = false) => {
  const eq = [10, 20, 30, 31, 32, 33]; const out = []; let id = comp * 1000; const [F, D] = invertida ? [20, 10] : [10, 20];
  for (const a of eq) for (const b of eq) {
    if (a === b) continue;
    const [gl, gv] = a === F ? [3, 0] : b === F ? [0, 3] : a === D ? [0, 2] : b === D ? [2, 0] : [1, 1];
    out.push({ ...reg(id++, out.length + 1, a, b, gl, gv, gl > gv ? 1 : 0, gv > gl ? 1 : 0, { est: [{ equipo_id: a, corners: 7, tiros: 14, tiros_puerta: 5, amarillas: 2, rojas: null, fueras_juego: 2 }, { equipo_id: b, corners: 4, tiros: 9, tiros_puerta: 3, amarillas: 2, rojas: null, fueras_juego: 1 }] }), comp });
  }
  return out;
};
const lineasDe = (equipo, registros, esLocal = true) => fl.lineasDeEquipo(equipo, registros.filter((r) => r.L === equipo || r.V === equipo), esLocal);
test('fútbol: cada equipo tiene una sola línea por mercado, la de justo debajo de lo que se espera hoy, y nunca un Under', () => {
  const l = lineasDe(10, liguilla(1)); const de = (id) => l.find((x) => x.mercado_id === id); // gana los 10 por 3-0, 1-0 al descanso
  assert.equal(new Set(l.map((x) => x.mercado_id)).size, l.length); assert.ok(l.every((x) => !/Under|^u\//.test(x.seleccion)));
  assert.deepEqual([16, 5, 6, 26, 4, 19].map((id) => de(id).seleccion), ['Over 2.5', 'Over 2.5', 'Over 0.5', 'Over 1.5', 'Home -2.5', 'Home -0.5']);
  assert.deepEqual([57, 45, 56, 82, 80, 87, 211, 167, 164].map((id) => de(id).linea), [4.5, 10.5, 0.5, 1.5, 3.5, 7.5, 22.5, 1.5, 2.5]); // 7 córners en casa y 4 fuera: 5,5 de media y 5,4 hoy; empatado a córners con sus rivales, lleva +0,5
  const si = (p) => fl.lineasDeEquipo(10, liguilla(1).filter((r) => r.L === 10 || r.V === 10), true, { A: {}, B: {}, si: new Map(p) }).filter((x) => x.linea === null).map((x) => x.seleccion); assert.deepEqual([32, 39, 48, 8].map(de), [undefined, undefined, undefined, undefined]); assert.deepEqual(si([[32, 0.75], [39, 0.74], [48, 0.9], [8, 0.66]]).sort(), ['Home', 'Home', 'Yes']); // sin la probabilidad de hoy, los de sí o no no salen por muchas veces que lo haya hecho
  const v = lineasDe(10, liguilla(1), false); assert.deepEqual([17, 4].map((id) => v.find((x) => x.mercado_id === id).seleccion), ['Over 2.5', 'Away -2.5']); assert.equal(v.find((x) => x.mercado_id === 16), undefined);
  const p = lineasDe(20, liguilla(1)); const suya = (id) => p.find((x) => x.mercado_id === id); assert.equal(suya(16), undefined); assert.deepEqual([suya(4).linea, suya(4).promedio, suya(4).seleccion], [2.5, -2.2, 'Home +2.5']); // no marca ningún gol: sin línea de goles suya
});
test('fútbol: las rachas, lo cumplido y la marcha salen de sus partidos en orden; sin el dato, el partido no cuenta', async () => {
  const { textoMarchaFutbol, textoRachas } = await import('../../../app/pro/textos.js'); const goles = [3, 0, 2, 2, 1, 2, 4]; const conEst = (n) => ({ est: [{ equipo_id: 1, corners: n, amarillas: 1, rojas: 0 }, { equipo_id: 2, corners: 1, amarillas: 1, rojas: 0 }] });
  const l = fl.lineasDeEquipo(1, goles.map((g, i) => reg(i, i + 1, 1, 2, g, 1, 0, 0, i < 2 ? {} : conEst(6))), true); const g = l.find((x) => x.mercado_id === 16);
  assert.deepEqual([g.linea, g.de, g.cumplidos, g.promedio, g.ahora, textoRachas(g)], [1.5, 7, 5, 2, 2, '✅2 ❌2 🛡️2/2']); assert.deepEqual(textoMarchaFutbol(g), { sentido: 0, distancia: null, camino: 'promedio 2.0' });
  assert.equal(l.find((x) => x.mercado_id === 57).de, 5); const h = l.find((x) => x.mercado_id === 4); assert.deepEqual([h.seleccion, textoMarchaFutbol(h).camino], ['Home -0.5', 'promedio +1.0']);
});
test('fútbol: cada competición y temporada va aparte, y con 0 partidos en ella cuenta la última de su liga', () => {
  const f = (comp, temporada, n) => ({ comp, temporada, n }); const filas = [f(1, 2025, 1), f(1, 2026, 2), f(1, 2026, 3), f(7, 2025, 4)]; const ids = (comp, liga) => fl.partidosPropios(filas, { competicion_id: comp, temporada: 2026 }, liga).map((x) => x.n);
  assert.deepEqual(ids(1, 1), [2, 3]); assert.deepEqual(ids(7, 1), [2, 3]); assert.deepEqual(ids(7), []); assert.deepEqual(ids(9, 8), []);
});
test('fútbol picks: los mercados retirados no tienen línea y las vigentes se ven', async () => {
  const { MERCADOS, MERCADOS_RETIRADOS, TIPOS_VIGENTES } = await import('../src/futbol-mercados.mjs'); assert.deepEqual(TIPOS_VIGENTES, ['fija', 'modelo']);
  for (const id of [2, 12, 20, 9, 18, 239, 79, 85, 7, 21, 22, 63, 23, 60, 47, 25, 78, 11, 192, 193]) assert.ok(MERCADOS_RETIRADOS.includes(id), `mercado ${id}`);
  assert.ok([...fl.MERCADOS_NUMERO.flatMap((m) => m.ids.flat()), ...fl.MERCADOS_SI_NO.map(([id]) => id)].every((id) => MERCADOS[id] && !MERCADOS_RETIRADOS.includes(id)));
});
test('fútbol: tarjetas sin rojas en la fuente cuentan como 0 y las estadísticas con prórroga no se usan', () => {
  const est = [{ equipo_id: 1, amarillas: 3, rojas: null, corners: 5 }, { equipo_id: 2, amarillas: null, rojas: 1, corners: 4 }];
  const p = { id: 1, competicion_id: 1, inicio: '2026-01-01T12:00:00Z', local_id: 1, visitante_id: 2, ft_local: 1, ft_visitante: 1, goles_local: 2, goles_visitante: 1, ht_local: 0, ht_visitante: 0, et_local: 1 };
  assert.equal(fp.resultadoFutbol({ mercado_id: 80, seleccion: 'Over 3.5' }, fp.crearRegistro({ ...p, estado_api: 'FT', et_local: null }, est, null)), 'acierto');
  assert.equal(fp.resultadoFutbol({ mercado_id: 45, seleccion: 'Over 3.5' }, fp.crearRegistro({ ...p, estado_api: 'AET' }, est, null)), null);
});
test('fútbol picks: liquidación con estadísticas y eventos', () => {
  const est = [{ equipo_id: 1, corners: 7, tiros: 12, tiros_puerta: 5, fueras_juego: 2, amarillas: 3, rojas: 0 }, { equipo_id: 2, corners: 3, tiros: 8, tiros_puerta: 2, fueras_juego: 1, amarillas: 1, rojas: 1 }];
  const ev = [
    { tipo: 'Goal', detalle: 'Own Goal', minuto: 20, extra: null, equipo_id: 1 },
    { tipo: 'Goal', detalle: 'Normal Goal', minuto: 50, extra: null, equipo_id: 2 },
    { tipo: 'Goal', detalle: 'Penalty', minuto: 80, extra: null, equipo_id: 2 },
    { tipo: 'Card', detalle: 'Yellow Card', minuto: 30, extra: null, equipo_id: 2 }];
  const r = fp.crearRegistro({ id: 1, competicion_id: 1, inicio: '2026-01-01T12:00:00Z', local_id: 1, visitante_id: 2, ft_local: 1, ft_visitante: 2, goles_local: 1, goles_visitante: 2, ht_local: 1, ht_visitante: 0, estado_api: 'FT' }, est, ev);
  const rr = (mercado_id, seleccion, orientacion = null) => fp.resultadoFutbol({ mercado_id, seleccion, orientacion }, r);
  assert.equal(rr(1, 'Away'), 'acierto'); assert.equal(rr(2, 'Home'), 'fallo');
  assert.equal(rr(3, 'Away'), 'acierto');                       // 2ª parte 0-2
  assert.equal(rr(5, 'Over 2.5'), 'acierto'); assert.equal(rr(5, 'Under 3'), 'anulada');                    // 3 goles justos: devolución
  assert.equal(rr(45, 'Over 9.5'), 'acierto');                   // 10 córners
  assert.equal(rr(80, 'Over 4.5'), 'acierto');                  // 3 + 0 + 1 + 1 = 5 tarjetas
  assert.equal(rr(14, 'Home'), 'acierto');                       // el autogol del equipo 1 cuenta para el local: primer gol del local
  assert.equal(rr(14, 'Away'), 'fallo'); assert.equal(rr(99, 'Away'), 'acierto'); assert.equal(rr(59, 'Yes'), 'acierto');
  assert.equal(rr(250, 'Away'), 'acierto'); assert.equal(rr(222, 'Away'), 'acierto');   // remontada: 1-0 y gana 1-2
});

const fm = await import('../src/futbol-mercados.mjs');
test('fútbol: textos de las selecciones en español y registro de mercados', () => {
  const t = (mid, sel, linea) => fm.traducirSeleccion(mid, sel, 'Arsenal', 'Chelsea', linea);
  assert.equal(t(1, 'Home'), 'Arsenal gana'); assert.equal(t(1, 'Draw'), 'Empate');
  assert.equal(t(5, 'Over 2.5'), 'Más de 2.5'); assert.equal(t(16, 'Under 1.5'), 'Arsenal · Menos de 1.5');
  assert.equal(t(4, 'Away +1', -1), 'Chelsea -1');
  assert.equal(t(12, 'Home/Draw'), 'Arsenal o empate'); assert.equal(t(47, '2 by 3'), 'Chelsea gana por 3');
  assert.equal(t(25, 'Draw/Under 2.5'), 'Empate y menos de 2.5 goles'); assert.equal(t(14, 'No goal'), 'Sin goles');
  assert.equal(t(298, '1/Extra Time'), 'Arsenal gana en la prórroga');
  for (const id of fm.ORDEN_MERCADOS) assert.ok(fm.MERCADOS[id], `mercado ${id} sin definir`);
  for (const id of Object.keys(fm.MERCADOS)) assert.ok(fm.ORDEN_MERCADOS.includes(Number(id)), `mercado ${id} sin orden`);
});

const fj = await import('../src/futbol-jugadores.mjs');
test('fútbol jugadores: línea por lo que se espera hoy, su promedio y liquidación', () => {
  const f = (tiros, goles = 0, o = {}) => ({ tiros, goles, asistencias: 0, amarillas: 0, rojas: 0, entradas: null, faltas_cometidas: 1, paradas: null, sin: ['entradas'], ...o });
  const l = fl.lineasDeJugador([f(3, 1), f(3), f(4, 2, { amarillas: 1 }), f(1, 1)], true); assert.deepEqual(l.map((x) => [x.mercado_id, x.linea, x.cumplidos, x.de, x.promedio]), [[240, 2.5, 3, 4, 2.8], [266, 0.5, 4, 4, 1]]); // sin entradas publicadas no es que hiciera 0
  assert.deepEqual(fl.lineasDeJugador([f(3, 1)], false).map((x) => x.mercado_id), [241, 266]); assert.deepEqual(fl.lineasDeJugador([], true), []);
  const hoy = fl.lineasDeJugador([f(3, 1), f(3), f(4, 2), f(1)], true, { 92: 0.74, 257: 0.75, 354: 0.1, 350: 0.8, tiros: 1.44, faltas_cometidas: 1.26 }); // la línea y los de sí o no salen de lo que se espera hoy
  assert.deepEqual(hoy.map((x) => [x.mercado_id, x.linea, x.promedio, x.ahora]), [[257, 1, null, null], [350, 1, null, null], [240, 0.5, 2.8, 1.4], [266, 0.5, 1, 1.3]]);
  assert.equal(fj.resultadoJugador({ mercado_id: 240, linea: 3 }, { minutos: 80, tiros: 3 }), 'acierto'); assert.deepEqual([3, 2].map((tiros) => fj.resultadoJugador({ mercado_id: 240, linea: 2.5 }, { minutos: 80, tiros })), ['acierto', 'fallo']);
  assert.equal(fj.resultadoJugador({ mercado_id: 240, linea: 3 }, { minutos: 80, tiros: null }), 'fallo');
  assert.equal(fj.resultadoJugador({ mercado_id: 240, linea: 3 }, { minutos: 0 }), 'anulada');
  assert.equal(fj.resultadoJugador({ mercado_id: 240, linea: 3 }, undefined), null);
});

test('fútbol: avance en vivo de las picks', () => {
  const est = [{ equipo_id: 1, corners: 4, tiros: 5, tiros_puerta: 2, fueras_juego: 1, amarillas: 1, rojas: 0 }, { equipo_id: 2, corners: 3, tiros: 4, tiros_puerta: 1, fueras_juego: 0, amarillas: 0, rojas: 0 }];
  const vivo = fp.crearRegistro({ id: 1, competicion_id: 1, inicio: '2026-01-01T12:00:00Z', local_id: 1, visitante_id: 2, ft_local: null, ft_visitante: null, goles_local: 1, goles_visitante: 0, ht_local: null, ht_visitante: null, estado_api: '1H' }, est, null);
  const av = (mercado_id, seleccion, linea = null) => fp.avanceFutbol({ mercado_id, seleccion, linea, orientacion: null }, vivo, 'Arsenal', 'Chelsea');
  assert.deepEqual(av(5, 'Over 2.5'), { real: 'Van 1 gol', meta: 'Línea 2.5', ok: false, modo: 'mas', valor: 1, objetivo: 3 });
  assert.equal(av(5, 'Under 2.5').ok, true); assert.equal(av(5, 'Under 2.5').modo, 'menos'); assert.equal(av(5, 'Under 2.5').objetivo, 3);
  assert.equal(av(6, 'Under 1.5').real, 'Van 1 gol');                  // en la 1ª parte el marcador actual es el de la 1ª parte
  assert.equal(av(45, 'Over 6.5').real, 'Van 7 córners'); assert.equal(av(45, 'Over 6.5').ok, true);
  assert.equal(av(1, 'Home').real, 'Marcador 1–0'); assert.equal(av(1, 'Home').ok, true);
  assert.deepEqual(av(14, 'Home'), { real: 'Marcador 1–0', meta: null, ok: null, modo: 'bin', valor: null, objetivo: null }); // sin eventos todavía: marcador sin va bien/mal
  assert.equal(av(26, 'Over 0.5').real, 'Van 0 goles');          // goles de la 2ª parte
  const ev = fm.avanceJugador({ mercado_id: 240, linea: 3 }, { tiros: 2 });
  assert.deepEqual(ev, { real: 'Lleva 2 tiros', meta: '3 o más', ok: false, modo: 'mas', valor: 2, objetivo: 3 });
  assert.equal(fm.avanceJugador({ mercado_id: 240, linea: 3 }, undefined), null);
});

const av = await import('../../../app/pro/avance.js'); const fmo = await import('../src/futbol-motor.mjs');
test('barra de cada pick: se llena hasta la meta, verde al cumplirla y roja si ya no puede', () => {
  const b = (d, e) => { const x = av.dibujarBarra(d, e); return x && [Math.round(x.ancho * 10) / 10, x.texto, x.marca, x.clase]; };
  assert.deepEqual(b({ modo: 'mas', valor: 3, meta: 10 }), [29, '3', '10', '']); assert.deepEqual(b({ modo: 'mas', valor: 0, meta: 1 }), [0, '0', '1', '']); assert.deepEqual(b({ modo: 'mas', valor: 3, meta: 2.5 }), [100, '3', null, 'ok']); assert.deepEqual(b({ modo: 'mas', valor: 15, meta: 15 }), [100, '15', null, 'ok']);
  assert.deepEqual(b({ modo: 'mas', valor: 12, meta: 15 }, 'fallo'), [77.2, '12', '15', 'mal']); assert.equal(b({ modo: 'mas', valor: 3, meta: 10 }, 'anulada'), null); assert.deepEqual(b({ modo: 'mas', valor: null, meta: 10 }), [0, '–', '10', '']);
  assert.deepEqual(b({ modo: 'menos', valor: 2, meta: 4.5 }), [42.9, '2', '4.5', '']); assert.deepEqual(b({ modo: 'menos', valor: 5, meta: 4.5 }), [100, '5', null, 'mal']); assert.deepEqual(b({ modo: 'menos', valor: 2, meta: 4.5 }, 'acierto'), [42.9, '2', '4.5', 'ok']);
  const h = (valor, linea, e) => b(av.barraEncuentro({ mercado: 'handicap', linea }, valor, 'nba'), e); assert.deepEqual(h(-3, 6.5), [100, '-3', null, 'ok']); assert.deepEqual(h(-7, 6.5), [94.9, '-7', '-6', '']); assert.deepEqual(h(0, -3.5), [85.2, '0', '+4', '']); assert.deepEqual(h(-60, -3.5), [0, '-60', '+4', '']); assert.deepEqual(h(null, 6.5), [0, '–', '-6', '']);
  assert.deepEqual(b(av.barraEncuentro({ mercado: 'ganador', linea: null }, 0, 'nhl')), [86.9, '0', '+1', '']); assert.deepEqual(b(av.barraEncuentro({ mercado: 'ganador', linea: null }, 2, 'nhl')), [100, '+2', null, 'ok']); assert.deepEqual(av.barraEncuentro({ mercado: 'total_partido', lado: 'over', linea: '220.5' }, null, 'nba'), { modo: 'mas', valor: 0, meta: 220.5 });
  assert.deepEqual(b({ modo: 'bin', valor: null }), [0, '–', 'Sí', '']); assert.deepEqual(b({ modo: 'bin', valor: false }), [0, 'No', 'Sí', '']); assert.deepEqual(b({ modo: 'bin', valor: true }), [100, 'Sí', null, 'ok']); assert.deepEqual(b({ modo: 'bin', valor: true }, 'fallo'), [0, 'No', 'Sí', 'mal']);
});
test('fútbol: con qué se llena la barra de cada mercado de equipo', () => {
  const est = [{ equipo_id: 1, corners: 4, tiros: 5, tiros_puerta: 2, fueras_juego: 1, amarillas: 1, rojas: 0 }, { equipo_id: 2, corners: 3, tiros: 9, tiros_puerta: 1, fueras_juego: 0, amarillas: 0, rojas: 0 }];
  const de = (est, ev = null) => fp.crearRegistro({ id: 1, competicion_id: 1, inicio: '2026-01-01T12:00:00Z', local_id: 1, visitante_id: 2, goles_local: 2, goles_visitante: 0, ht_local: 1, ht_visitante: 0, estado_api: '2H' }, est, ev);
  const b = (mercado_id, seleccion, linea = null, r = de(est)) => { const x = fmo.barraFutbol({ mercado_id, seleccion, linea, orientacion: linea === null ? null : 1 }, r); return [x.modo, x.valor, x.meta]; };
  assert.deepEqual(b(5, 'Over 2.5'), ['mas', 2, 2.5]); assert.deepEqual(b(17, 'Over 0.5'), ['mas', 0, 0.5]); assert.deepEqual(b(26, 'Over 0.5'), ['mas', 1, 0.5]); assert.deepEqual(b(45, 'Over 8.5'), ['mas', 7, 8.5]); assert.deepEqual(b(45, 'Over 8.5', null, de([])), ['mas', null, 8.5]);
  assert.deepEqual(b(4, 'Away +1.5', 1.5), ['margen', -2, -1.5]); assert.deepEqual(b(4, 'Home -1.5', -1.5), ['margen', 2, 1.5]); assert.deepEqual(b(340, 'Away'), ['margen', 4, 0.5]); assert.deepEqual(b(8, 'Yes'), ['mas', 1, 2]); assert.deepEqual(b(48, 'Home'), ['mas', 2, 2]); assert.deepEqual(b(39, 'Away'), ['mas', 0, 1]); assert.deepEqual(b(24, 'Home/Yes'), ['mas', 1, 2]);
  assert.deepEqual(b(14, 'Home'), ['bin', null, undefined]); assert.deepEqual(b(14, 'Home', null, de(est, [{ tipo: 'Goal', minuto: 7, equipo_id: 1, detalle: 'Normal Goal' }])), ['bin', true, undefined]); assert.deepEqual(b(49, 'o/yes 2.5'), ['bin', false, undefined]);
});

test('fútbol: liquidación anticipada solo en contadores que no se pueden deshacer', () => {
  const est = [{ equipo_id: 1, corners: 7, tiros: 5, tiros_puerta: 2, fueras_juego: 1, amarillas: 1, rojas: 0 }, { equipo_id: 2, corners: 5, tiros: 4, tiros_puerta: 1, fueras_juego: 0, amarillas: 0, rojas: 0 }];
  const reg = fp.crearRegistro({ id: 1, competicion_id: 1, inicio: '2026-01-01T12:00:00Z', local_id: 1, visitante_id: 2, goles_local: 0, goles_visitante: 0, estado_api: '2H' }, est, null);
  const a = (mid, sel) => fp.avanceFutbol({ mercado_id: mid, seleccion: sel, linea: null, orientacion: null }, reg, 'A', 'B');
  assert.equal(a(45, 'Over 10.5').valor >= a(45, 'Over 10.5').objetivo, true);   // 12 córners: el más de 10.5 ya está ganado
  assert.equal(a(45, 'Under 11.5').valor >= a(45, 'Under 11.5').objetivo, true); // ya perdido
  assert.equal(a(45, 'Over 12.5').valor >= a(45, 'Over 12.5').objetivo, false);  // todavía no
  assert.ok(fp.MERCADOS_ANTICIPADOS.includes(45) && !fp.MERCADOS_ANTICIPADOS.includes(5));
});

const tu = await import('../src/turnos.mjs');
test('turnos: 5:00 completo, 12:00 y 18:00 solo pendientes, hora de España', () => {
  const a = (iso, ...h) => tu.turnoPendiente(new Set(h), new Date(iso));
  assert.equal(a('2026-12-20T03:59:00Z'), null); // 4:59
  const c = a('2026-12-20T04:00:00Z'); assert.equal(c.turno, 5); assert.equal(c.soloPendientes, false); assert.equal(c.desde.toISOString(), '2026-12-20T04:00:00.000Z'); assert.equal(c.hasta.toISOString(), '2026-12-21T04:00:00.000Z');
  assert.equal(a('2026-12-20T10:59:00Z', 5), null); const d = a('2026-12-20T11:00:00Z', 5); assert.ok(d.turno === 12 && d.soloPendientes && d.hasta.toISOString() === '2026-12-21T04:00:00.000Z');
  assert.equal(a('2026-12-20T16:59:00Z', 5, 12), null); assert.equal(a('2026-12-20T17:00:00Z', 5, 12).turno, 18); assert.equal(a('2026-12-20T22:59:00Z', 5, 12, 18), null);
  const e = a('2026-12-20T12:00:00Z'); assert.ok(e.turno === 12 && !e.soloPendientes); // parado a las 5:00: el completo se hace al volver
  assert.equal(a('2026-07-01T03:00:00Z').turno, 5); // verano
  assert.equal(tu.instanteMadrid('2026-10-24', 5, 1).toISOString(), '2026-10-25T04:00:00.000Z'); assert.equal(tu.instanteMadrid('2027-03-27', 5, 1).toISOString(), '2027-03-28T03:00:00.000Z'); // cambios de hora
});

const ed = await import('../src/espn-deportes.mjs');
test('deportes de ESPN: cuotas de DraftKings y anulada si no jugó', () => {
  const items = [['Points Milestones', '1+', 1.5], ['Anytime Goalscorer', undefined, 1.2], ['Points Milestones', '1+', null], ['First Goalscorer', undefined, 9]].map(([name, v, c]) => ({ type: { name }, athlete: { $ref: 'http://x/athletes/7?lang=en' }, odds: { decimal: { value: c } }, current: { target: { displayValue: v } } }));
  const cuotas = ed.filasCuotasEspn('nhl', items); assert.deepEqual(cuotas.map((c) => [c.mercado, c.jugador_id, c.linea]), [['puntos', 7, 1], ['gol', 7, 1]]);
  const l = { outs: 18, abre: 18, p_hits: 4 }; assert.deepEqual([4, 5].map((linea) => ed.resultadoEspn('mlb', { mercado: 'p_hits', linea }, l).estado), ['acierto', 'fallo']); assert.equal(ed.resultadoEspn('mlb', { mercado: 'p_hits', linea: 1 }, { outs: 3, p_hits: 2 }).estado, 'anulada'); // no abrió: salió a relevar
  assert.equal(ed.resultadoEspn('mlb', { mercado: 'hits', linea: 1 }, l).estado, 'anulada'); assert.equal(ed.resultadoEspn('nhl', { mercado: 'gol', linea: 1 }, undefined).estado, 'anulada');
});
test('NHL, NFL y NCAAF: una línea por mercado, la de lo que se espera hoy', async () => {
  const { textoLinea, textoMarcha, textoMarchaEquipo, nombreMercado, normalizarPick } = await import('../../../app/pro/textos.js');
  const h = (tiros, goles = 0, asist = 0) => ({ pista: 9, goles, asist, tiros, bloqueos: 0, golpes: 0, pp: 0 }); const { MODELOS, cambios } = await import('../src/tendencia.mjs'); const lineas = (d, x) => ed.lineasEspn(d, x, cambios(MODELOS[d].jugador, x)); const nhl = lineas('nhl', [h(4, 1), h(2, 0, 1), h(3, 1), h(2)]); const de = (l, m) => l.find((x) => x.mercado === m);
  assert.deepEqual(nhl.map((l) => l.mercado), ['tiros']); const gol = de(ed.lineasEspn('nhl', [h(4, 1), h(2, 1), h(3, 2)], cambios(MODELOS.nhl.jugador, [h(4, 1), h(2, 1), h(3, 2)]), { gol: 0.8 }), 'gol');
  assert.deepEqual(de(nhl, 'tiros'), { mercado: 'tiros', linea: 2.5, escalon: 3, de: 4, cumplidos: 2, racha_max: 1, racha_fallo: 1, racha: 0, promedio: 2.8, ahora: 2.8 }); // 0,75 puntos de media no llega a 1
  assert.deepEqual([gol.cumplidos, gol.promedio, gol.escalon], [3, null, 1]); assert.equal(textoLinea({ mercado: 'tiros', escalon: 2, fija: true, promedio: 2.8, ahora: 3.1 }, 'nhl'), '2+'); assert.equal(textoLinea({ ...de(nhl, 'tiros'), fija: true }, 'nhl'), '2.5+'); // las de antes se quedan como estaban
  const f = (recepcion_larga, pases) => ({ inicio: 0, acarreos: 0, recepciones: 1, recepcion_larga, tds: 0, asistidas: 0, ...(pases === undefined ? {} : { pases, completados: 1, interceptados: 0 }) });
  const nfl = lineas('nfl', [f(20), f(30, 1), f(18.4)]); const l = de(nfl, 'recepcion_larga'); assert.deepEqual([l.linea, l.escalon, l.promedio, textoLinea({ ...l, fija: true }, 'nfl'), textoMarcha(l, 'nfl').camino], [22.5, 23, 22.8, '22.5+', 'promedio 22.8']);
  assert.equal(de(nfl, 'pases'), undefined); assert.equal(de(nfl, 'acarreos'), undefined); assert.deepEqual(lineas('nfl', [f(1, 30), f(1, 41)]).find((x) => x.mercado === 'pases').linea, 35.5); // un pase suelto no hace lanzador
  assert.deepEqual(textoMarchaEquipo({ mercado: 'handicap', linea: '-4.5', promedio: 4.6, ahora: -2 }), { sentido: -1, distancia: '▼6.5', camino: '+4.6 → -2.0' }); assert.equal(textoMarchaEquipo({ mercado: 'total_equipo', linea: 118.5, promedio: 118.8, ahora: 121 }).distancia, '▲2.5');
  // La línea de equipo es lo que se espera hoy y debajo va su promedio.
  assert.deepEqual(textoMarchaEquipo({ mercado: 'total_equipo', linea: '120.5', promedio: 118.8, ahora: 121 }), { sentido: 0, distancia: null, camino: 'promedio 118.8' }); assert.deepEqual([['-4.5', 2, 4.6], ['5.5', -3, -4.6]].map(([linea, promedio, ahora]) => textoMarchaEquipo({ mercado: 'handicap', linea, promedio, ahora }).camino), ['promedio +2.0', 'promedio -3.0']); assert.equal(textoMarchaEquipo({ mercado: 'ganador', linea: null, promedio: null, ahora: null }), null);
  assert.equal(nombreMercado('total_equipo_P1', 'nhl'), 'Goles del equipo 1º periodo'); const p = normalizarPick('nhl', 'encuentro', { id: 1, equipo_abr: 'BOS', mercado: 'total_equipo', ambito: 'FG', lado: 'over', linea: '2.5', fija: true, partidos_previos: 9, cumplidos: 5, cuota: null }); assert.deepEqual([p.titulo, p.mercado, p.porcentaje, p.cuenta], ['BOS 2.5+', 'Goles del equipo', null, null]);
});
test('MLB: bases totales y mercados del lanzador (primera cuota = más)', () => {
  const it = (name, v, c) => ({ type: { name }, athlete: { $ref: 'x/athletes/7' }, odds: { decimal: { value: c } }, current: { target: { displayValue: v } } });
  const f = ed.filasCuotasEspn('mlb', [it('Total Outs Recorded', '14.5', 1.62), it('Total Outs Recorded', '14.5', 2.21), it('Total Bases Milestones', '2+', 2.5), it('Earned Runs Allowed', '1.5', 1.9), it('Earned Runs Allowed', '1.5', 1.8), it('Walks Allowed Milestones', '1 or Fewer', 2)]);
  assert.deepEqual(f.map((x) => [x.mercado, x.linea, x.cuota]), [['outs', 15, 1.62], ['totales', 2, 2.5], ['p_carreras', 2, 1.9]]);
  assert.equal(ed.resultadoEspn('mlb', { mercado: 'totales', linea: 6 }, { turnos: 4, hits: 2, dobles: 1, triples: 0, jonrones: 1 }).valor, 6);
});
test('nombres de jugador: sufijos, puntos y diminutivos', () => {
  const pl = [{ id: 1, nombre: 'Cam Ward' }, { id: 2, nombre: 'Aaron Jones Sr.' }, { id: 3, nombre: 'Josh Allen' }, { id: 4, nombre: 'Joshua Allen' }]; const id = (n) => ed.buscarJugador(n, pl)?.id ?? null;
  assert.deepEqual(['Cameron Ward', 'Aaron Jones', 'Josh Allen', 'Jos Allen', 'Greg Ward'].map(id), [1, 2, 3, null, null]);
});
test('fútbol americano: mercados de la casa por id y nombres', () => {
  const pl = [{ id: 1, nombre: 'James Cook III' }, { id: 2, nombre: 'Amon-Ra St. Brown' }, { id: 3, nombre: 'Jared Goff' }];
  const bets = [{ id: 98, values: [{ value: 'Yes', odd: 2 }, { value: 'James Cook - Over 1.5', odd: '1.90' }, { value: 'James Cook - Under 1.5', odd: 1.8 }, { value: 'Amon-Ra St.Brown - Over 6.5', odd: 1.9 }, { value: 'Nadie Conocido - Over 1.5', odd: 2 }] }, { id: 47, values: [{ value: 'James Cook', odd: 1.8 }] }, { id: 345, values: [{ value: 'Jared Goff - Over 0.5', odd: 1.9 }] }, { id: 329, values: [{ value: 'Jared Goff - 1', odd: 1.9 }, { value: 'Jared Goff - 2', odd: 5 }] }];
  const r = ed.filasCuotasBet365('nfl', bets, pl); assert.deepEqual(r.sinJugador, ['Nadie Conocido']);
  assert.deepEqual(r.filas.map((f) => `${f.mercado} ${f.jugador_id} ${f.linea}+`), ['interceptados 3 1+', 'interceptados 3 2+', 'recepciones 1 2+', 'recepciones 2 7+', 'td 1 1+']);
});

test('avisos: eventos entre dos lecturas y solo los que eligió cada uno', async () => {
  const { eventosEntre, losSuyos } = await import('../src/avisos-eventos.mjs');
  const b = (o) => ({ estado: 'en_juego', periodo: 1, marcador: [0, 0], equipos: ['A', 'B'], jugadores: {}, eventos: [], totales: {}, ...o }); const ev = (tipo, detalle) => JSON.stringify({ m: '10', tipo, detalle, jugador: 'X', equipo: 'A' });
  assert.deepEqual(eventosEntre('futbol', null, b({})), []);
  const f = eventosEntre('futbol', b({ totales: { corners: [1, 0] } }), b({ marcador: [1, 0], eventos: [ev('Goal', 'Penalty'), ev('Card', 'Yellow Card')], totales: { corners: [2, 0] } }));
  assert.deepEqual(f.map((e) => e.tipo), ['goles|penaltis', 'tarjetas', 'corners']); assert.equal(losSuyos(f, ['penaltis']).length, 1); assert.equal(losSuyos(f, []).length, 0);
  const j = (n) => ({ 7: { n: 'J', s: { pts: n } } }); const n = eventosEntre('nba', b({ jugadores: j(10) }), b({ periodo: 2, marcador: [30, 28], jugadores: j(13) }));
  assert.deepEqual(n.map((e) => e.tipo), ['puntos', 'marcador']); assert.match(n[0].texto, /\+3 puntos \(13 pts\)/); assert.match(n[1].texto, /Fin del 1º cuarto: A 30-28 B/);
  assert.deepEqual(eventosEntre('nba', b({}), b({ marcador: [2, 0] })), []); assert.match(eventosEntre('nhl', b({}), b({ estado: 'final', marcador: [2, 1] }))[0].texto, /Final: A 2-1 B/);
});
test('plantillas: ids de la lista directa (baloncesto) y por posiciones (los demás), sin repetir', async () => {
  const { DEPORTES_PLANTILLA, idsPlantilla } = await import('../src/plantillas.mjs');
  assert.deepEqual(idsPlantilla({ athletes: [{ id: '4066648', displayName: 'Rui Hachimura' }, { id: '1' }, { id: '1' }] }), [4066648, 1]);
  assert.deepEqual(idsPlantilla({ athletes: [{ position: 'offense', items: [{ id: '5' }, { id: '6' }] }, { position: 'defense', items: [{ id: '7' }] }, { position: 'coach', items: [] }] }), [5, 6, 7]);
  assert.deepEqual(idsPlantilla(null), []); assert.deepEqual(idsPlantilla({}), []);
  assert.deepEqual(DEPORTES_PLANTILLA, ['nba', 'ncaab', 'nfl', 'ncaaf', 'nhl', 'mlb', 'futbol']);
});

test('jugadores: la línea es el ,5 justo debajo de lo que se espera hoy; el mercado sale si llegan a su mínimo el promedio o lo de hoy', async () => {
  const { lineaDeHoy } = await import('../src/lineas-fijas.mjs'); const de = (x, ahora, o) => lineaDeHoy(x, ahora, o)?.linea ?? null;
  assert.deepEqual([[26.3, 25.5], [26.5, 26.5], [26.96, 26.5], [0.5, 0.5], [0.4, null]].map(([hoy]) => de([20, 30], hoy)), [25.5, 26.5, 26.5, 0.5, null]);
  assert.deepEqual([de([4, 4], 4.9, { desde: 5 }), de([4, 4], 12.2, { desde: 5 }), de([6, 6], 3.1, { desde: 5 }), de([], 9)], [null, 11.5, 2.5, null]); assert.equal(de([-3, 1], -4.2, { margen: true }), -4.5);
  assert.deepEqual(lineaDeHoy([20, 30, 27], 26.3), { linea: 25.5, de: 3, cumplidos: 2, racha_max: 2, racha_fallo: 2, racha: 2, promedio: 25.7, ahora: 26.3 });
  assert.deepEqual(['pr', 'pa', 'ar', 'sb', 'q1pts'].filter((m) => m in nba.DESDE.ncaab), []); assert.deepEqual(Object.keys(nba.DESDE.nba).sort(), Object.keys(nba.MERCADOS).sort());
});
test('jugadores: sus líneas salen solo de sus partidos; sin jugada a jugada no cuentan las partes', () => {
  const h = (pts, q1, con_partes = true) => ({ pts, reb: 10, ast: 0, stl: 0, blk: 0, tpm: 0, con_partes, ...Object.fromEntries(nba.COLUMNAS_CUARTOS.map((c) => [c, 0])), q1_pts: q1 });
  const l = Object.fromEntries(nba.lineasDe([h(20, 6), h(9, 6), h(16, 0, false)]).map((x) => [x.mercado, x]));
  assert.deepEqual(l.pts, { mercado: 'pts', linea: 14.5, escalon: 15, de: 3, cumplidos: 2, racha_max: 1, racha_fallo: 1, racha: 1, promedio: 15, ahora: 15 }); assert.deepEqual(l.q1pts, { mercado: 'q1pts', linea: 5.5, escalon: 6, de: 2, cumplidos: 2, racha_max: 2, racha_fallo: 2, racha: 2, promedio: 6, ahora: 6 });
  const dobles = (hoy) => nba.lineasDe(Array.from({ length: 20 }, (_, i) => h(i < 17 ? 20 : 9, 6)), 'nba', { hoy }).find((x) => x.mercado === 'dd'); assert.equal(l.dd, undefined); assert.equal(dobles(null), undefined); assert.equal(dobles({ dd: 0.74 }), undefined); // el doble-doble, por lo probable que es hoy y no por las veces que lo ha hecho
  assert.deepEqual(dobles({ dd: 0.75 }), { mercado: 'dd', linea: 1, escalon: 1, de: 20, cumplidos: 17, racha_max: 17, racha_fallo: 0, racha: 0, promedio: null, ahora: null });
  assert.ok(!l.ast && !l.td); assert.deepEqual(nba.lineasDe([]), []);
});
test('jugadores: rachas de una línea, la más larga, en cuántos suele fallar y por cuál va', async () => { const { rachas } = await import('../src/lineas-fijas.mjs');
  const { textoRachas } = await import('../../../app/pro/textos.js');
  // Cada número, una racha cumplida que acaba en fallo; el último, los que lleva ahora.
  const texto = (...n) => textoRachas(rachas(n.flatMap((x, i) => [...Array(x).fill(true), ...(i < n.length - 1 ? [false] : [])])));
  assert.equal(texto(7, 4, 2), '✅7 ❌4 🛡️2/4'); assert.equal(texto(7, 4, 2, 0), '✅7 ❌2 🛡️0/2'); assert.equal(texto(7, 4, 2, 3), '✅7 ❌3 🛡️3/3'); assert.equal(texto(7, 4, 2, 4), '✅7 ❌4 🛡️4/4');
  assert.equal(texto(1, 1, 12, 7, 2), '✅12 ❌7 🛡️2/7'); assert.equal(texto(3, 7, 0, 0, 0), '✅7 ❌0 🛡️0/0'); assert.equal(texto(3, 7, 0, 0, 1), '✅7 ❌1 🛡️1/1');
  assert.equal(texto(5), '✅5 ❌5 🛡️5/5'); assert.equal(texto(0), '✅0 ❌0 🛡️0/0'); assert.equal(textoRachas({ racha_fallo: null }), null);
});
test('jugadores: cómo está hoy frente a su línea y su promedio', async () => {
  const { textoMarcha } = await import('../../../app/pro/textos.js'); const h = (pts) => ({ pts, reb: 0, ast: 0, stl: 0, blk: 0, tpm: 0, con_partes: true, ...Object.fromEntries(nba.COLUMNAS_CUARTOS.map((c) => [c, 0])), q1_pts: pts });
  const linea = (deporte, m, ...pts) => { const l = nba.lineasDe(pts.map(h), deporte).find((x) => x.mercado === m); const t = textoMarcha(l, deporte); return `${l.linea} ${t.distancia} ${t.camino} ${t.sentido}`; }; // sin minutos ni tiros no se sabe si cambia: sigue en su promedio
  assert.equal(linea('nba', 'pts', 30, 20, 9, 7, 14, 28, 12), '16.5 null promedio 17.1 0'); assert.equal(linea('nba', 'h1pts', 30, 18, 17, 16, 16, 15), '18.5 null promedio 18.7 0'); assert.equal(linea('ncaab', 'pra', 28, 28, 26), '26.5 null promedio 27.3 0');
  assert.deepEqual(textoMarcha({ mercado: 'pts', escalon: 24, promedio: 27.3, ahora: 24.1 }, 'nba'), { sentido: 0, distancia: null, camino: 'promedio 27.3' });
  // Los picks de antes, con la línea sacada del promedio, se siguen leyendo igual.
  assert.deepEqual(textoMarcha({ mercado: 'pts', escalon: 15, promedio: 17.1, ahora: 14 }, 'nba'), { sentido: -1, distancia: '▼1.0', camino: '17.1 → 14.0' }); assert.equal(textoMarcha({ mercado: 'dd', escalon: 1, promedio: null, ahora: null }, 'nba'), null);
});
test('jugadores: cómo se escribe cada línea', async () => {
  const { metaJugador, textoLinea } = await import('../../../app/pro/textos.js'); const t = (deporte, mercado, escalon, o = {}) => textoLinea({ mercado, escalon, fija: true, ...o }, deporte);
  assert.equal(t('nba', 'pts', 26, { promedio: 24.8, ahora: 26.3 }), '25.5+'); assert.equal(metaJugador({ mercado: 'pts', escalon: 26, fija: true, promedio: 24.8, ahora: 26.3 }, 'nba'), 25.5); assert.equal(t('nba', 'reb', 5, { promedio: 7.2, ahora: 5.4 }), '4.5+');
  assert.deepEqual([t('nba', 'pts', 20, { promedio: 22, ahora: 23.4 }), t('nba', 'pts', 20), t('nba', 'q1pts', 6), t('ncaab', 'pra', 27), t('nfl', 'pases', 36), t('nfl', 'td', 1)], ['20+', '20+', '5.5+', '26.5+', '35.5+', 'Sí']); // las de antes
  assert.equal(textoLinea({ mercado: 'h1pts', escalon: 17 }, 'nba'), '17+');
});
test('NBA U: acierta si se queda por debajo; sin jugar se anula', () => {
  const fila = { jugo: true, pts: 12, reb: 5, ast: 3, stl: 1, blk: 1, tpm: 0 };
  assert.deepEqual(resultadoMenos('pts', 12.5, fila), { estado: 'acierto', valor: 12 }); assert.deepEqual(resultadoMenos('pts', 11.5, fila), { estado: 'fallo', valor: 12 });
  assert.deepEqual(resultadoMenos('tpm', 0.5, fila), { estado: 'acierto', valor: 0 }); assert.deepEqual(resultadoMenos('pts', 12.5, null), { estado: 'anulada', valor: null });
});
test('jugadores: quién jugó el último partido de cada equipo', async () => {
  const { ultimosPartidos } = await import('../src/nba-datos.mjs'); const f = (partido_id, equipo_id, jugador_id) => ({ partido_id, equipo_id, jugador_id });
  const u = ultimosPartidos([f(1, 1, 10), f(1, 1, 11), f(1, 2, 20), f(2, 1, 10)]); assert.deepEqual([...u.get(1).jugaron], [10]); assert.equal(u.get(1).partido_id, 2); assert.deepEqual([...u.get(2).jugaron], [20]);
});
test('NBA: lesionados de ESPN, fuera y en duda', () => {
  const j = (id, status) => ({ status, athlete: { links: [{ href: `https://www.espn.com/nba/player/_/id/${id}/x` }] } });
  const b = leerBajas({ injuries: [{ injuries: [j(1, 'Out'), j(2, 'Day-To-Day')] }, { injuries: [j(3, 'Out'), j(4, 'Injured Reserve'), j(5, 'Active')] }] });
  assert.deepEqual([[...b.fuera], [...b.duda]], [[1, 3, 4], [2]]); assert.equal(leerBajas({}).fuera.size, 0);
});

test('rol: en todos los deportes el fuerte es la función de su puesto', async () => {
  const { FUERTE_PUESTO } = await import('../src/roles.mjs'); const { ROLES, afinidad, textoRol } = await import('../src/roles-texto.mjs'); const texto = (d, p) => textoRol(d, FUERTE_PUESTO[d][p]);
  assert.deepEqual(['C', 'LW', 'D', 'G'].map((p) => texto('nhl', p)), ['Asistencias', 'Gol', 'Bloqueos', 'Paradas']); assert.deepEqual(['QB', 'RB', 'WR', 'TE', 'CB', 'PK', 'OL'].map((p) => FUERTE_PUESTO.ncaaf[p]), ['pases', 'acarreos', 'recepciones', 'recepciones', 'asistidas', 'pie', undefined]);
  assert.deepEqual(['G', 'D', 'M', 'F'].map((p) => texto('futbol', p)), ['Paradas', 'Robo de balón', 'Crear juego', 'Gol']); assert.equal(textoRol('futbol', null), null);
  for (const [d, m] of Object.entries(FUERTE_PUESTO)) for (const [p, r] of Object.entries(m)) assert.ok(ROLES[d][r], `${d} ${p} ${r}`);
  assert.deepEqual(['q1pts', 'pra', 'reb'].map((x) => afinidad('nba', 'pts', x)), [0, 1, 2]);
});
test('rol: en baloncesto el fuerte es la función de su puesto', async () => {
  const { FUERTE_PUESTO } = await import('../src/roles.mjs'); const { afinidad, textoRol } = await import('../src/roles-texto.mjs'); const { puestosAlineacion } = await import('../src/plantillas.mjs');
  const texto = (deporte, p) => textoRol(deporte, FUERTE_PUESTO[deporte][p]);
  assert.deepEqual(['PG', 'SG', 'SF', 'PF', 'C'].map((p) => texto('nba', p)), ['Asistencias', 'Puntos', 'Puntos', 'Rebotes', 'Rebotes']); assert.deepEqual(['G', 'F', 'C'].map((p) => texto('ncaab', p)), ['Asistencias', 'Rebotes', 'Rebotes']); assert.equal(texto('ncaab', 'NA'), null);
  assert.deepEqual(['reb', 'h1reb', 'pr', 'ar', 'pra', 'pa', 'pts', 'sb', 'dd'].map((m) => afinidad('nba', 'reb', m)), [0, 0, 1, 1, 1, 2, 2, 2, 2]);
  const a = (...ids) => ({ athletes: ids.map((id) => ({ id: String(id) })) });
  assert.deepEqual(puestosAlineacion({ depthchart: [{ positions: { pg: a(1, 2), sg: a(3, 4, 2), pf: a(5), c: a(6, 7, 5) } }] }), [[1, 'PG'], [2, 'PG'], [3, 'SG'], [4, 'SG'], [5, 'PF'], [6, 'C'], [7, 'C']]); assert.deepEqual(puestosAlineacion(null), []);
});

test('hándicap de la casa: la línea con las cuotas más iguales, con el signo del favorito', async () => {
  const { filasTabla, filasTablaFutbol, handicapPrincipal } = await import('../src/casa.mjs'); const v = (...l) => l.flatMap(([n, h, a]) => { const t = n > 0 ? `+${n}` : `${n}`; return [{ v: `Home ${t}`, o: h }, { v: `Away ${t}`, o: a }]; });
  const e = v([-7.5, 2.4, 1.6], [-5.5, 1.92, 1.9], [-3.5, 1.65, 2.3]); assert.equal(handicapPrincipal(e, { home: 1.45, away: 2.8 }), -5.5); assert.equal(handicapPrincipal(e), -5.5);
  assert.equal(handicapPrincipal(v([-10.5, 1.91, 1.9]), { home: 5.75, away: 1.15 }), 10.5); // el número que llega es el del rival
  assert.equal(handicapPrincipal(v([-10.5, 1.91, 1.9])), null); assert.equal(handicapPrincipal(v([0, 1.9, 1.9])), 0); assert.equal(handicapPrincipal(v([-20.5, 13, 1.01])), null); assert.equal(handicapPrincipal([]), null);
  const eq = (id, puesto, total) => ({ team: { id }, stats: [{ type: 'playoffseed', displayValue: puesto }, { type: 'total', displayValue: total }] });
  assert.deepEqual(filasTabla({ children: [{ name: 'Eastern Conference', abbreviation: 'East', standings: { entries: [eq('15', '15', '5-26')] } }, { name: 'Hockey East', abbreviation: 'HE', standings: { entries: [eq('7', '0', '21-11-5, 47 PTS')] } }] }),
    [{ equipo_id: 15, puesto: 15, grupo: 'Este', balance: '5-26' }, { equipo_id: 7, puesto: null, grupo: 'HE', balance: '21-11-5' }]);
  assert.deepEqual(filasTablaFutbol([[{ rank: 3, team: { id: 51 }, group: 'Premier League', all: { win: 9, draw: 3, lose: 4 } }]]), [{ equipo_id: 51, puesto: 3, grupo: null, balance: '9-3-4' }]);
});

test('nivel: estrella, titular habitual o suplente, comparando con los titulares de su clase', async () => {
  const { niveles } = await import('../src/roles.mjs'); const j = (id, valor, inicios, n = 20, clase = 'x') => ({ id, valor, inicios, n, clase });
  const r = niveles([...Array.from({ length: 20 }, (_, i) => j(100 + i, i, 1)), j(1, 50, 1), j(2, 5, 0.6), j(3, 50, 0.2), j(4, 50, 1, 2), j(5, undefined, 1), j(6, 1, 1, 20, 'y')]);
  assert.deepEqual([1, 2, 3, 4, 5].map((i) => r.get(i).nivel), [1, 2, 3, 2, 2]); // el suplente que rinde mucho sigue siendo suplente; con 2 partidos aún no se sabe
  assert.ok(r.get(1).peso > r.get(2).peso); assert.equal(r.get(5).peso, 0);
});

test('fútbol: la nota de un jugador solo cuenta si jugó', async () => {
  const { filasJugadores } = await import('../src/futbol.mjs'); const p = (id, minutes, rating) => ({ player: { id, name: `J${id}` }, statistics: [{ games: { minutes, rating, position: 'M', substitute: false } }] });
  const f = filasJugadores([{ team: { id: 9 }, players: [p(1, 90, '7.4'), p(2, null, '6.3'), p(3, 20, null)] }]); assert.deepEqual([1, 2, 3].map((i) => f.find((x) => x.jugador_id === i)?.nota ?? null), [7.4, null, null]);
});

test('minutos por partido: solo de quien los tiene publicados', async () => {
  const { minutosDe } = await import('../src/roles.mjs');
  assert.deepEqual([...minutosDe([{ id: 1, minutos: 23.6 }, { id: 2, minutos: null }, { id: 3 }])], [[1, 23.6]]);
});

test('historial: la lista de lesionados sale entera y en orden, y vacía es un error', () => {
  const j = (id, status, details) => ({ status, date: '2026-12-28T15:34Z', details, athlete: { displayName: `J${id}`, links: [{ href: `https://www.espn.com/nba/player/_/id/${id}/j` }] } });
  const l = listaLesionados({ injuries: [{ id: '9', injuries: [j(7, 'Out', { type: 'Calf', returnDate: '2026-12-29' }), j(3, 'Day-To-Day')] }, { id: '2', injuries: [j(5, 'Out')] }] });
  assert.deepEqual(l.map((x) => [x.id, x.equipo, x.estado]), [[3, 9, 'Day-To-Day'], [5, 2, 'Out'], [7, 9, 'Out']]); assert.deepEqual(l[2], { id: 7, nombre: 'J7', equipo: 9, estado: 'Out', lesion: 'Calf', vuelve: '2026-12-29', fecha: '2026-12-28T15:34Z' });
  assert.throws(() => listaLesionados({}), /vacía/); assert.throws(() => listaLesionados({ injuries: [] }), /vacía/);
});
test('historial: de la casa se guardan los puntos del partido y ambos equipos anotan, con todas sus líneas', () => {
  const filas = filasBet365([{ id: 4, name: 'Over/Under', values: [{ value: 'Over 223.5', odd: '1.91' }, { value: 'Under 223.5', odd: '1.90' }] }, { id: 28, name: 'Home Team Total Goals (Including OT)', values: [{ value: 'Over 110.5', odd: '1.80' }] }, { id: 92, name: 'Both Teams To Score', values: [{ value: 'Yes 100', odd: '1.40' }] }]);
  assert.deepEqual(lineasHistorico(filas), [{ mercado: 'total_partido', lineas: [{ seleccion: 'Over 223.5', cuota: 1.91 }, { seleccion: 'Under 223.5', cuota: 1.9 }] }, { mercado: 'ambos', lineas: [{ seleccion: 'Yes 100', cuota: 1.4 }] }]);
  assert.deepEqual(lineasHistorico([]), []);
});
