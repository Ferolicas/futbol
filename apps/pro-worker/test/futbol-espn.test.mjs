// Fútbol desde ESPN: lo que se lee de cada partido (futbol-espn.mjs), a quién corresponde en la base (futbol-enlace.mjs), quién falta (futbol-bajas.mjs) y lo que se espera de cada jugador (futbol-jugador-hoy.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.PRO_DATABASE_URL ||= 'postgres://prueba:prueba@localhost:5432/prueba'; process.env.PRO_APISPORTS_KEY ||= 'prueba';
const E = await import('../src/futbol-espn.mjs'); const L = await import('../src/futbol-enlace.mjs'); const B = await import('../src/futbol-bajas.mjs'); const J = await import('../src/futbol-jugador-hoy.mjs'); const C = await import('../src/futbol-competiciones.mjs'); const { notaDe } = await import('../src/futbol-nota.mjs');
const estado = (name, state, displayClock = "10'", period = 1) => ({ type: { name, state, completed: state === 'post' }, displayClock, period });

test('ESPN: cada competición existe, no se repite y las principales están dentro', () => {
  const ids = new Set(C.COMPETICIONES.map((c) => c.id)); for (const id of C.DE_ESPN) assert.ok(ids.has(id), `${id}`); for (const id of [...C.CON_TODO, ...Object.keys(C.TAMBIEN).map(Number)]) assert.ok(C.DE_ESPN.has(id), `${id}`);
  const ligas = [...Object.values(C.LIGAS_ESPN), ...Object.values(C.TAMBIEN).flat()]; assert.equal(new Set(ligas).size, ligas.length);
});
test('ESPN: el estado de un partido con las siglas de siempre', () => {
  const e = (...a) => { const x = E.estadoEspn(estado(...a)); return [x.estado, x.estado_api, x.minuto]; };
  assert.deepEqual(e('STATUS_FIRST_HALF', 'in', "37'"), ['en_juego', '1H', 37]); assert.deepEqual(e('STATUS_HALFTIME', 'in', "45'+2'"), ['en_juego', 'HT', 45]); assert.deepEqual(e('STATUS_SECOND_HALF', 'in', "90'+4'", 2), ['en_juego', '2H', 90]);
  assert.deepEqual(e('STATUS_FULL_TIME', 'post'), ['final', 'FT', 90]); assert.deepEqual(e('STATUS_FINAL_PEN', 'post'), ['final', 'PEN', 120]); assert.deepEqual(e('STATUS_POSTPONED', 'post'), ['aplazado', 'PST', null]); assert.deepEqual(e('STATUS_SCHEDULED', 'pre'), ['programado', 'NS', null]);
});
test('ESPN: una fila del calendario, y los cruces sin equipos conocidos no son partidos', () => {
  const eq = (homeAway, id, displayName, score) => ({ homeAway, team: { id, displayName }, score }); const ev = (l, v, st = estado('STATUS_FULL_TIME', 'post')) => ({ id: '9', date: '2026-12-27T14:00Z', season: { year: 2026 }, status: st, competitions: [{ competitors: [v, l] }] });
  const f = E.filaCalendario(39, ev(eq('home', '1', 'Coventry City', '1'), eq('away', '2', 'Chelsea', '3'))); assert.deepEqual([f.espn, f.comp, f.local.espn, f.visitante.nombre, f.goles, f.estado], [9, 39, 1, 'Chelsea', [1, 3], 'final']);
  assert.deepEqual(E.filaCalendario(39, ev(eq('home', '1', 'A', '0'), eq('away', '2', 'B', '0'), estado('STATUS_SCHEDULED', 'pre'))).goles, [null, null]); assert.equal(E.filaCalendario(2, ev(eq('home', '1', 'Winner QF1', '0'), eq('away', '2', 'B', '0'))), null);
});
test('ESPN: el marcador por partes, con prórroga y penaltis', () => {
  assert.deepEqual(E.marcador('FT', [2, 1], [['1', '1'], ['0', '1']]), { goles: [2, 1], ht: [1, 0], ft: [2, 1], et: [null, null], pen: [null, null] });
  const p = E.marcador('PEN', [2, 2], [['1', '0', '1', '0'], ['0', '1', '0', '1']], [4, 3]); assert.deepEqual([p.ht, p.ft, p.et, p.pen], [[1, 0], [1, 1], [1, 1], [4, 3]]); assert.deepEqual(E.marcador('1H', [1, 0], [['1'], ['0']]).ht, [null, null]);
});
const resumen = () => {
  const jugador = (id, extra = {}, stats = {}) => ({ starter: true, athlete: { id: String(id), displayName: `Jugador ${id}` }, position: { abbreviation: id % 100 === 1 ? 'G' : 'CM' }, stats: Object.entries(stats).map(([name, value]) => ({ name, value })), ...extra });
  const equipo = (id) => ({ team: { id: String(id) }, roster: [...Array.from({ length: 11 }, (_, i) => jugador(id * 100 + i + 1, i === 5 ? { subbedOut: true } : {}, i === 8 ? { totalShots: 3, shotsOnTarget: 2, totalGoals: 1 } : {})), jugador(id * 100 + 12, { starter: false, subbedIn: true }), jugador(id * 100 + 13, { starter: false })] });
  const caja = (id, x) => ({ team: { id: String(id) }, statistics: Object.entries(x).map(([name, v]) => ({ name, displayValue: String(v) })) }); const k = (text, type, minuto, equipoId, quienes, gol = false, periodo = 2) => ({ type: { text, type }, clock: { displayValue: minuto }, period: { number: periodo }, team: { id: String(equipoId) }, scoringPlay: gol, participants: quienes.map((i) => ({ athlete: { id: String(i) } })) });
  return { header: { league: { slug: 'eng.1' }, competitions: [{ date: '2026-12-27T14:00Z', status: estado('STATUS_SECOND_HALF', 'in', "70'", 2), competitors: [{ id: '1', homeAway: 'home', team: { displayName: 'Local' }, score: '1', linescores: [{ displayValue: '0' }, { displayValue: '1' }] }, { id: '2', homeAway: 'away', team: { displayName: 'Visitante' }, score: '0', linescores: [{ displayValue: '0' }, { displayValue: '0' }] }] }] },
    boxscore: { teams: [caja(1, { possessionPct: 61.2, totalShots: 9, shotsOnTarget: 4, wonCorners: 5, yellowCards: 1, saves: 2, foulsCommitted: 7 }), caja(2, { possessionPct: 38.8, totalShots: 5, shotsOnTarget: 2, wonCorners: 2, saves: 3 })] }, rosters: [equipo(1), equipo(2)],
    keyEvents: [k('Goal', 'goal', "55'", 1, [109, 107], true), k('Penalty - Saved', 'penalty---saved', "61'", 2, [209]), k('Yellow Card', 'yellow-card', "64'", 1, [104]), k('Substitution', 'substitution', "60'", 1, [112, 106]), k('Start 2nd Half', 'kickoff', "45'", 1, [])] };
};
test('ESPN: en directo se leen las cifras de los equipos, los minutos de cada jugador y los eventos', () => {
  const d = E.leerResumen(9, resumen()); const [l, v] = d.lados; const min = (i) => l.jug.find((j) => j.id === i)?.st.minutes; assert.deepEqual([min(101), min(106), min(112), min(113)], [70, 60, 10, undefined]); assert.deepEqual(l.banquillo, [113]);
  assert.deepEqual((({ tiros, tiros_puerta, corners, amarillas, paradas, posesion, xg, ocasiones }) => [tiros, tiros_puerta, corners, amarillas, paradas, posesion, xg, ocasiones])(E.filaEquipo(l)), [9, 4, 5, 1, 2, 61, null, null]); assert.equal(E.filaEquipo(v).amarillas, 0);
  assert.deepEqual(E.eventosDe(d).map((e) => [e.tipo, e.detalle, e.minuto, e.equipo, e.jugador, e.asistente]), [['Goal', 'Normal Goal', 55, 1, 109, 107], ['Goal', 'Missed Penalty', 61, 2, 209, null], ['Card', 'Yellow Card', 64, 1, 104, null], ['subst', null, 60, 1, 106, 112]]);
  const j = l.jug.find((x) => x.id === 109); assert.deepEqual((({ tiros, tiros_puerta, goles, entradas, posicion, titular, toques, xg }) => [tiros, tiros_puerta, goles, entradas, posicion, titular, toques, xg])(E.filaJugador(j, { entradas: false })), [3, 2, 1, null, 'M', true, null, null]);
});
test('ESPN: donde no publica las cifras de un partido, los tiros no son 0: no se saben', () => {
  const f = E.filaJugador({ id: 1, n: ['X', 'F', '9'], tit: true, st: { minutes: 90, totalGoals: 1, yellowCards: 1 } }, { cifras: false }); assert.deepEqual([f.tiros, f.entradas, f.faltas_cometidas, f.paradas, f.nota], [null, null, null, null, null]); assert.deepEqual([f.goles, f.amarillas, f.minutos], [1, 1, 90]);
});
test('ESPN: la clasificación, con grupos solo si los hay', () => {
  const e = (id, rank, w, t, l) => ({ team: { id: String(id) }, stats: Object.entries({ rank, wins: w, ties: t, losses: l }).map(([name, value]) => ({ name, value })) }); const uno = { children: [{ name: 'Liga', standings: { entries: [e(1, 1, 10, 2, 3), e(2, 2, 9, 1, 5)] } }] };
  assert.deepEqual(E.filasClasificacion(uno), [{ espn: 1, puesto: 1, grupo: null, balance: '10-2-3' }, { espn: 2, puesto: 2, grupo: null, balance: '9-1-5' }]); assert.deepEqual(E.filasClasificacion({ children: [...uno.children, { name: 'B', standings: { entries: [e(3, 1, 1, 0, 0)] } }] }).map((x) => x.grupo), ['Liga', 'Liga', 'B']); assert.deepEqual(E.filasClasificacion(null), []);
});
test('enlace: cada equipo de ESPN con el suyo por el calendario; los juveniles no son el primer equipo', () => {
  const T = Date.parse('2026-12-27T14:00Z'); const ev = (a, an, b, bn, g, t = T) => ({ comp: 39, t, local: { espn: a, nombre: an }, visitante: { espn: b, nombre: bn }, goles: g }); const p = (l, ln, v, vn, g, t = T) => ({ comp: 39, t, local_id: l, visitante_id: v, local: ln, visitante: vn, le: null, ve: null, goles_local: g[0], goles_visitante: g[1] });
  const r = L.enlazarEquipos([ev(1, 'Coventry City', 2, 'Chelsea', [1, 3]), ev(3, 'FC København', 2, 'Chelsea', [0, 1], T + 864e5)], [p(10, 'Coventry', 20, 'Chelsea', [1, 3]), p(30, 'FC Copenhagen', 20, 'Chelsea', [0, 1], T + 864e5)]); assert.deepEqual([...r].sort(), [[1, 10], [2, 20], [3, 30]]);
  assert.equal(L.enlazarEquipos([ev(5, 'San Marino', 2, 'Chelsea', [0, 0])], [p(50, 'Dinamo U19', 20, 'Chelsea', [0, 0])]).get(5), undefined);
});
test('enlace: cada partido con el suyo aunque cambie de día o de campo; un terminado de otra fecha no es el mismo', () => {
  const T = 1e12; const f = (espn, l, v, t) => ({ espn, comp: 1, local_id: l, visitante_id: v, t }); const p = (id, l, v, t, estado = 'programado') => ({ id, espn_id: null, comp: 1, local_id: l, visitante_id: v, t, estado });
  assert.deepEqual([...L.enlazarPartidos([f(100, 1, 2, T + 40 * 864e5), f(101, 3, 4, T), f(102, 5, 6, T)], [p(7, 1, 2, T), p(8, 4, 3, T + 864e5), p(9, 5, 6, T - 90 * 864e5, 'final')])], [[100, 7], [101, 8]]);
});
test('enlace: los jugadores por su nombre dentro del equipo, y si hay duda no se adivina', () => {
  const r = L.enlazarJugadores([{ id: 1, nombre: 'Viktor Gyökeres', equipo: 5 }, { id: 2, nombre: 'Juan García', equipo: 5 }], [{ id: 10, nombre: 'V. Gyökeres', equipo_id: 5 }, { id: 11, nombre: 'J. García', equipo_id: 5 }, { id: 12, nombre: 'J. Garcia', equipo_id: 5 }, { id: 13, nombre: 'V. Gyökeres', equipo_id: 6 }]); assert.deepEqual([...r], [[1, 10]]);
});
test('bajas: el sancionado se pierde el siguiente partido, con las amarillas de cada liga', () => {
  const s = (comp, x) => B.sancionado(comp, { roja: false, amarilla: true, van: 5, jugados: 15, ...x }); assert.equal(s(39, { roja: true }), 'Sancionado por roja'); assert.equal(s(39, {}), 'Sancionado por 5 amarillas'); assert.equal(s(39, { jugados: 25 }), null); // pasada la mitad de la liga, la quinta ya no cuenta
  assert.equal(s(140, { van: 4 }), null); assert.equal(s(140, { van: 10, jugados: 30 }), 'Sancionado por 10 amarillas'); assert.equal(s(71, { van: 3 }), 'Sancionado por 3 amarillas'); assert.equal(s(61, {}), null); assert.equal(s(140, { amarilla: false }), null);
});
test('bajas: la lista de la Premier dice quién no juega, quién es duda y cuándo vuelve', () => {
  const e = (id, first_name, second_name, team, status, chance_of_playing_next_round = null, news = '') => ({ id, first_name, second_name, web_name: second_name, team, status, chance_of_playing_next_round, news }); const nombres = ['Ana Uno', 'Bea Dos', 'Cris Tres', 'Dani Cuatro', 'Eva Cinco', 'Fran Seis']; const st = [['i', 0, 'Knee injury - Unknown return date'], ['d', 75, 'Knock - 75% chance of playing'], ['d', 25, 'x'], ['s', 0, 'Suspended until 2 Jan'], ['a'], ['a']];
  const lista = B.lesionadosPremier({ elements: nombres.map((n, i) => e(i + 1, ...n.split(' '), 3, ...st[i])) }); const suyos = nombres.map((nombre, i) => ({ id: 100 + i, nombre, equipo_id: 7 })); assert.deepEqual([...B.clubesPremier(lista, suyos)], [[3, 7]]);
  assert.deepEqual(B.avisosPremier(lista, suyos).map((x) => [x.jugador, x.fuera, x.soloLiga]), [[100, true, false], [101, false, false], [102, true, false], [103, true, true]]); assert.equal(B.diaDe('Suspended until 2 Jan', new Date('2026-12-27')), '2027-01-02'); assert.equal(B.diaDe('Thigh injury - Expected back 30 Dec', new Date('2026-12-27')), '2026-12-30'); assert.equal(B.diaDe('Unknown return date'), null);
});
test('nota: sube con lo que hace el jugador, con todos los indicadores o solo con lo básico', () => {
  const f = { posicion: 'M', minutos: 90, goles: 0, asistencias: 0, pases: 40, pases_ok: 34, toques: 60, duelos: 8, duelos_ganados: 4 }; for (const toques of [60, null]) { assert.ok(notaDe({ ...f, toques, goles: 2 }) > notaDe({ ...f, toques }) + 1); assert.ok(notaDe({ ...f, toques, rojas: 1 }) < notaDe({ ...f, toques }) - 0.5); } assert.ok(notaDe({ posicion: 'G', minutos: 90, paradas: 7, encajados: 0, pases: 20, pases_ok: 15, toques: null }) > 7.5);
});

// Jugadores: el equipo 1 tira mucho y el 2 poco; el 11 remata el triple que el 12; el 13 solo sale desde el banquillo.
let s = 7; const azar = () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; const poco = (m) => { let n = 0; for (let i = 0; i < 30; i++) if (azar() < m / 30) n++; return n; };
const DIA = 864e5; const filas = []; const esperados = new Map(); const N = 22; const cero = Object.fromEntries(J.INDICADORES.map((k) => [k, 0]));
for (let p = 1; p <= 400; p++) {
  const eq = [1 + (p % 10), 11 + ((p * 7) % 10)]; const nivel = eq.map((_, i) => 0.6 + azar() * 1.4); esperados.set(p, new Map(eq.map((e, i) => [e, Array.from({ length: N }, (_, k) => (k === 0 ? 1.3 : k === 3 ? 12 : k === 4 ? 4 : 1) * nivel[i])])));
  eq.forEach((e, i) => { for (const [n, tasa, titular, posicion] of [[1, 0, true, 'G'], [2, 2.4, true, 'F'], [3, 0.8, true, 'M'], [4, 0.8, false, 'M'], [5, 0.3, true, 'D'], [6, 1.2, true, 'F'], [7, 0.5, true, 'D']]) { const minutos = titular ? 90 : 20; const tiros = poco((tasa * nivel[i] * minutos) / 90); filas.push({ ...cero, partido_id: p, jugador_id: e * 100 + n, equipo_id: e, minutos, titular, posicion, comp: 39, temporada: 2026, inicio: Date.now() - (400 - p) * DIA / 4, tiros, tiros_puerta: poco(tiros * 0.4), goles: poco(tiros * 0.12), entradas: poco(1.5 * minutos / 90), faltas_cometidas: poco(minutos / 90), toques: minutos / 2, paradas: posicion === 'G' ? poco(2.7 * nivel[1 - i]) : 0 }); } });
}
const A = J.ajustarJugadores(filas, esperados); const deJugador = (id) => J.estadoJugador(filas.filter((f) => f.jugador_id === id)); const cifras = (n) => Array.from({ length: N }, (_, k) => (k === 0 ? 1.3 : k === 3 ? 12 : k === 4 ? 4 : 1) * n); const hoy = (id, a, b, titular = null) => J.pronosticarJugador(A.modelo, deJugador(id), { yo: cifras(a), el: cifras(b), titular });
test('jugadores: lo que se espera hoy depende de él, de sus minutos y del partido', () => {
  assert.ok(A.error.tiros.hoy < A.error.tiros.promedio); const normal = hoy(102, 1.3, 1.3); assert.ok(hoy(102, 1.9, 1.3).tiros > normal.tiros + 0.3); assert.ok(normal.tiros > hoy(103, 1.3, 1.3).tiros + 0.8); // más cuando su equipo va a tirar más
  assert.ok(hoy(104, 1.3, 1.3, true).tiros > hoy(104, 1.3, 1.3, false).tiros * 2); assert.ok(J.minutosHoy(deJugador(104), false) < 25 && J.minutosHoy(deJugador(102), true) > 85); // con la alineación oficial se sabe si sale de inicio
  for (const id of [92, 257, 354, 350]) assert.ok(normal[id] >= 0 && normal[id] <= 1); assert.equal(normal.paradas, undefined);
});
test('jugadores: las paradas del portero salen de lo que se espera que tire el rival', () => { const p = hoy(101, 1.3, 1.9); assert.ok(p.paradas > hoy(101, 1.3, 0.8).paradas + 1); assert.deepEqual(Object.keys(p), ['paradas']); });
test('jugadores: sin todos los indicadores no se inventa nada', () => { assert.equal(J.estadoJugador([{ minutos: 90, toques: null }]), null); assert.equal(J.pronosticarJugador(A.modelo, null, { yo: cifras(1), el: cifras(1) }), null); assert.equal(J.pronosticarJugador(A.modelo, deJugador(102), { yo: [...cifras(1).slice(0, 13), null], el: cifras(1) }), null); });
