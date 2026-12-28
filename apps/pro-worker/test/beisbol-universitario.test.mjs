// Béisbol universitario: de las actas a los partidos, a cada partido el suyo de ESPN, los jugadores, el estadio y las cuotas de equipo.
import assert from 'node:assert/strict';
import test from 'node:test';

process.env.PRO_DATABASE_URL ||= 'postgres://x@127.0.0.1/x';
const { NOMBRES_UNIVERSITARIO, casar, hoyUniversitario, idSuelto, indicadoresUniversitarios, instante, jugadoresDe, numerar, partidosUniversitarios } = await import('../src/beisbol-universitario.mjs');
const { seguirEstadios } = await import('../src/beisbol-abiertos.mjs'); const { CUENTAS_ACTA, filasActa } = await import('../src/beisbol-jugadores.mjs'); const { ofertasEquipoEspn } = await import('../src/equipos-cuotas.mjs'); const ed = await import('../src/espn-deportes.mjs'); const { DEPORTES_PLANTILLA } = await import('../src/plantillas.mjs');
const tabla = (campos, filas) => ({ n: filas.length, ...Object.fromEntries(campos.map((c, i) => [c, filas.map((f) => f[i] ?? null)])) });
const equipos = tabla(['season', 'ncaa_team', 'ncaa_season_team_id', 'espn_team_id'], [[2026, 'LSU', 501, 99], [2026, 'Rice', 502, 242], [2025, 'LSU', 401, 7]]);
const entradas = (id, espn, fecha, casa, fuera, l, v) => [[l, casa, 'home', 1], [v, fuera, 'away', 2]].flatMap(([runs, team, lado, errores]) => runs.map((r, i) => [id, team, lado, i + 1, r, runs.reduce((a, b) => a + (b ?? 0), 0), errores, fecha, espn, 'Alex Box']));
const E = (l) => tabla(['contest_id', 'team', 'home_away', 'inning', 'runs', 'runs_total', 'errors', 'game_date', 'espn_game_id', 'venue'], l);
const CAMPOS = ['contest_id', 'team_id', 'number', 'name', 'position', 'category', 'ab', 'r', 'h', '2b', '3b', 'hr', 'rbi', 'bb', 'hbp', 'k', 'sf', 'sh', 'sb', 'cs', 'ip', 'er', 'so', 'hr_a'];
// En la fuente los números llegan a veces como texto.
const J = tabla(CAMPOS, [[1, 900, null, 'LSU', null, 'batting', '34', '5', '9', '2', '0', '1', '5', '4', '1', '8', '1', '0', '2', '0'], [1, 901, null, 'Rice', null, 'batting', '31', '3', '6', '1', '0', '0', '3', '2', '0', '11', '0', '1', '0', '1'],
  [1, 900, '7', 'Ana Uno', 'CF', 'batting', '4', '1', '2', '1', '0', '1', '3', '1', '0', '1', '0', '0', '1', '0'], [1, 900, '9', 'Banquillo Dos', 'PH', 'batting', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0'],
  [1, 900, '20', 'Lanza Tres', 'P', 'pitching', null, '2', '4', null, null, null, null, '1', null, null, null, null, null, null, '5.1', '2', '8', '0'], [1, 900, '21', 'Cierra Cuatro', 'P', 'pitching', null, '1', '2', null, null, null, null, '1', null, null, null, null, null, null, '3.2', '1', '3', '0']]);
const leer = (l) => partidosUniversitarios(2026, { entradas: E(l), jugadores: J, equipos });

test('NCAA béisbol: del acta al partido, con su hora, sus entradas y sus jugadores', () => {
  assert.equal(new Date(instante('02/13/2026 07:00 PM')).toISOString(), '2026-02-14T00:00:00.000Z'); assert.equal(new Date(instante('05/16/2026 12:30 PM')).toISOString(), '2026-05-16T16:30:00.000Z'); assert.equal(new Date(instante('05/16/2026 TBA')).toISOString(), '2026-05-16T19:00:00.000Z');
  const [g, ...mas] = leer([...entradas(1, 401, '05/16/2026 12:30 PM', 'LSU', 'Rice', [2, 0, 3, 0, 0, 0, 0, 0, null], [0, 0, 0, 1, 0, 0, 0, 0, 2]), ...entradas(2, null, '05/16/2026 12:30 PM', 'LSU', 'Rice', [1], [1])]);
  assert.equal(mas.length, 0, 'un empate no cuenta'); assert.deepEqual([g.equipos, g.equipoNcaa, g.final, g.espn, g.errores], [[99, 242], [501, 502], [5, 3], 401, [1, 2]]); assert.equal(g.entradas[0][8], undefined, 'la última que no se bateó'); assert.equal(g.entradas[1][8], 2);
  const i = indicadoresUniversitarios(g.bateo[0], g.final[0], g.errores[1]); assert.equal(NOMBRES_UNIVERSITARIO.length, 60); assert.deepEqual([i.carreras, i.hits, i.extrabase, i.bases, i.turnos, i.errores, i.embasado], [5, 9, 3, 14, 40, 2, 0.35]);
  const l = jugadoresDe(g, new Map([['501|Ana Uno', 11], ['501|Banquillo Dos', 12], ['501|Lanza Tres', 13], ['501|Cierra Cuatro', 14]])); assert.deepEqual(l.map((j) => [j.jugador_id, j.titular]), [[11, true], [13, true], [14, false]], 'quien no bateó no jugó');
  assert.deepEqual([l[0].stats.turnos, l[0].stats.hits, l[0].stats.impulsadas], [5, 2, 3]); assert.deepEqual([l[1].stats.outs, l[1].stats.abre, l[1].stats.p_ponches, l[2].stats.outs, l[2].stats.abre], [16, 16, 8, 11, undefined]); assert.equal(jugadoresDe(g, new Map()).length, 0);
});
test('NCAA béisbol: cada jugador lleva el mismo número aunque cambie de universidad; dos que se llaman igual, no', () => {
  const n = numerar(); const [a, b, c, d, e] = [n.de(2025, 'Ana Uno', 1), n.de(2026, 'Ana Uno', 2), n.de(2026, 'José Dos', 1), n.de(2026, 'José Dos', 2), n.de(2025, 'José Dos', 1)]; const { nombres, numero } = n.cerrar(); assert.equal(numero(a), numero(b)); assert.notEqual(numero(c), numero(d)); assert.equal(numero(c), numero(e)); assert.deepEqual([nombres.get(numero(a)), nombres.get(numero(d))], ['Ana Uno', 'José Dos']);
  const b2 = filasActa([{ nombre: 'Ana Uno', posicion: 'CF', ab: 4, r: 1, h: 2, '2b': 1, '3b': 0, hr: 1, rbi: 3, bb: 1, hbp: 0, k: 1, sf: 0, sh: 0, sb: 1, cs: 0, ibb: 0, opp_dp: 0, picked: 0, po: 2, a: 0, tc: 3, e: 1, pb: 0, sba: 0, csb: 0, idp: 0, tp: 0 }, { nombre: 'No Bateó', posicion: 'P', ab: 0, r: 0, h: 0, '2b': 0, '3b': 0, hr: 0, bb: 0, hbp: 0, sf: 0, sh: 0 }], (x) => x); assert.equal(b2.length, 1); const f = Object.fromEntries(CUENTAS_ACTA.map((k, i) => [k, b2[0].c[i]])); assert.equal(b2[0].puesto, 'O'); assert.deepEqual([f.turnos, f.hits, f.single, f.bases, f.extrabase, f.impulsadas, f.robos, f.lances, f.fallos, f.titular], [5, 2, 0, 6, 2, 3, 1, 3, 1, 1]);
});
test('NCAA béisbol: a cada acta, su partido de ESPN, aunque no traiga el número o el local sea el otro', () => {
  const l = leer([...entradas(1, 401, '05/16/2026 12:30 PM', 'LSU', 'Rice', [5], [3]), ...entradas(3, null, '05/17/2026 01:00 PM', 'LSU', 'Rice', [2], [7]), ...entradas(4, null, '05/18/2026 01:00 PM', 'LSU', 'Pueblo', [9], [0])]); const p = (id, dia, l, v, pl, pv, estado = 'final') => ({ id, inicio: Date.parse(dia), estado, neutral: true, local_id: l, visitante_id: v, puntos_local: pl, puntos_visitante: pv });
  const sueltos = casar(l, [p(401, '2026-05-16T17:00Z', 99, 242, null, null, 'programado'), p(402, '2026-05-17T17:00Z', 242, 99, 7, 2), p(403, '2026-05-18T17:00Z', 99, 242, 9, 0)]);
  assert.deepEqual(l.map((g) => [g.id, g.equipos, g.final]), [[401, [99, 242], [5, 3]], [402, [242, 99], [7, 2]], [4, [99, idSuelto('Pueblo')], [9, 0]]]); assert.deepEqual(l[1].equipoNcaa, [502, 501]); assert.deepEqual(sueltos.map((g) => g.id), [4]); assert.ok(l[0].neutral);
  assert.equal(idSuelto('Pueblo'), idSuelto('Pueblo')); assert.notEqual(idSuelto('Pueblo'), idSuelto('Tampa')); assert.ok(idSuelto('Pueblo') >= 1e9 && idSuelto('Pueblo') < 2 ** 31);
});
test('NCAA béisbol: el estadio donde se anota más y el día de la semana', () => {
  const e = seguirEstadios({ media: 13, freno: 20 }); const i = Date.UTC(2026, 2, 1); for (let d = 0; d < 60; d++) { e.sumar([1, 2], i + d * 864e5, 20); e.sumar([2, 1], i + d * 864e5, 12); } const extra = { estadios: e.todos(i + 60 * 864e5) }; assert.ok(extra.estadios[1] > 1 && extra.estadios[2] < 0, JSON.stringify(extra));
  const hoy = (dia, neutral = false) => hoyUniversitario(extra, { equipos: [1, 2], neutral, inicio: Date.parse(dia) }); assert.deepEqual(hoy('2026-05-16T19:00Z'), { dif: [0], suma: [extra.estadios[1], 0, 0, 0] }); assert.deepEqual(hoy('2026-05-13T01:00Z', true).suma, [0, 1, 0, 0], 'el martes por la noche, allí'); assert.deepEqual(hoy('2026-05-15T23:00Z').suma.slice(1), [0, 1, 0]);
  const b = (faltas, fijo) => ({ id: 'Uno', parte: 0.8, sano: 1, faltas, fijo, nivel: [1] }); const con = (j) => Math.round(hoyUniversitario({ ...extra, plantillas: { 1: [j] } }, { equipos: [1, 2], neutral: true, inicio: Date.parse('2026-05-16T19:00Z') }).dif[0] * 100) / 100; assert.deepEqual([con(b(8, 1)), con(b(7, 1)), con(b(8, 0.5))], [-0.8, 0.2, 0.2], 'falta el fijo que lleva ocho partidos sin salir');
});
test('NCAA béisbol: cuotas de equipo de DraftKings y líneas fijas sin lanzadores', () => {
  const x = { spread: -7.5, overUnder: 12.5, overOdds: -110, underOdds: 105, homeTeamOdds: { moneyLine: 900, current: { moneyLine: { decimal: 1.05 }, spread: { decimal: 1.87 }, pointSpread: { american: '-7.5' } } }, awayTeamOdds: { moneyLine: -2000, current: { moneyLine: { decimal: 10 }, spread: { decimal: 1.95 }, pointSpread: { american: '+7.5' } } } };
  assert.deepEqual(ofertasEquipoEspn(x).map((o) => [o.mercado, o.k, o.lado, o.linea, o.cuota]), [['ganador', 0, 'favorito', null, 1.05], ['handicap', 0, 'over', -7.5, 1.87], ['ganador', 1, 'favorito', null, 10], ['handicap', 1, 'over', 7.5, 1.95], ['total_partido', null, 'over', 12.5, 1.909], ['total_partido', null, 'under', 12.5, 2.05]]);
  assert.deepEqual(ofertasEquipoEspn({ overUnder: 12, overOdds: -110, underOdds: -110 }), []); const c = ed.DEPORTES_ESPN.ncaabe; assert.deepEqual(c.tipos, [2, 3, 4, 5, 6]); assert.deepEqual(Object.keys(c.mercados), Object.keys(ed.DEPORTES_ESPN.mlb.mercados)); assert.ok(!DEPORTES_PLANTILLA.includes('ncaabe'));
});
