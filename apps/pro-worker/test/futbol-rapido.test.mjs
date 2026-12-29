import assert from 'node:assert/strict';
import test from 'node:test';
import { completar, eventosEntre } from '../src/avisos-eventos.mjs';
import { actualizar, enlazarDirecto, girar, jugadores365, lecturaFutbol, leer365, leerPaf, mismoJugador, penaltis365, ponerJugadores, ponerRapido, seParecen, sucesos365, topes, vista } from '../src/futbol-rapido-calculo.mjs';

const T = 1.8e12; const P = (o) => ({ id: 1, estado: 'en_juego', estado_api: '2H', local_id: 10, visitante_id: 20, local: 'Hull', visitante: 'Leeds', goles_local: 0, goles_visitante: 1, ...o });
const CAJA = (o = {}, z = {}) => [{ partido_id: 1, equipo_id: 10, corners: 2, amarillas: 1, rojas: 0, tiros: 5, tiros_puerta: 2, faltas: 6, posesion: 40, ...o }, { partido_id: 1, equipo_id: 20, corners: 3, amarillas: 0, rojas: 0, tiros: 9, tiros_puerta: 4, faltas: 4, posesion: 60, ...z }];
const paf = (o, desde = {}) => ({ t: T, goles: [0, 1], corners: [2, 3], amarillas: [1, 0], rojas: [0, 0], desde: { goles: T - 1000, corners: T - 1000, amarillas: T - 1000, rojas: T - 1000, ...desde }, ...o });
const s365 = (o, desde = {}) => ({ t: T, goles: [0, 1], tiros: [5, 9], tiros_puerta: [2, 4], faltas: [6, 4], cambios: [0, 0], desde: { goles: T - 1000, tiros: T - 1000, tiros_puerta: T - 1000, faltas: T - 1000, cambios: T - 1000, ...desde }, ...o });

test('directo rápido: lo que se lee de PAF y de 365Scores', () => {
  const x = { liveData: { score: { home: '0', away: '3' }, statistics: { football: { home: { yellowCards: 1, redCards: 0, corners: 0 }, away: { yellowCards: 0, redCards: 0, corners: 7 } } } } };
  assert.deepEqual(leerPaf(x), { goles: [0, 3], corners: [0, 7], amarillas: [1, 0], rojas: [0, 0] }); assert.deepEqual(leerPaf({ liveData: {} }), { goles: null, corners: null, amarillas: null, rojas: null });
  assert.deepEqual(girar(leerPaf(x), true).corners, [7, 0]); assert.equal(leerPaf({ liveData: { ...x.liveData, matchClock: { periodId: 'PENALTIES' } } }).goles, null); assert.deepEqual(leerPaf({ liveData: { ...x.liveData, matchClock: { periodId: 'SECOND_HALF' } } }).goles, [0, 3]); // la tanda no cuenta
  const j = { games: [{ homeCompetitor: { id: 11, score: 0 }, awayCompetitor: { id: 36, score: 3 } }], statistics: [{ id: 3, competitorId: 11, value: '1' }, { id: 3, competitorId: 36, value: '10' }, { id: 4, competitorId: 36, value: '4' }, { id: 12, competitorId: 11, value: '7' }, { id: 12, competitorId: 36, value: '1' }] };
  assert.deepEqual(leer365(j), { goles: [0, 3], tiros: [1, 10], tiros_puerta: [0, 4], faltas: [7, 1], cambios: null }); assert.equal(leer365({}), null); assert.equal(leer365({ games: [{ homeCompetitor: { score: -1 }, awayCompetitor: { score: -1 } }] }).goles, null);
  const g = { homeCompetitor: { id: 28 }, awayCompetitor: { id: 18 }, members: [{ id: 1, name: 'Widell' }, { id: 2, name: 'Entra' }, { id: 3, name: 'Sale' }], events: [{ competitorId: 18, playerId: 1, gameTimeDisplay: "25'", eventType: { id: 1, subTypeId: 2 } }, { competitorId: 28, playerId: 2, extraPlayers: [3], gameTimeDisplay: "46'", eventType: { id: 1000 } }, { competitorId: 28, playerId: 2, gameTimeDisplay: "50'", eventType: { id: 12 } }, { competitorId: 28, playerId: 2, stageId: 11, eventType: { id: 1, subTypeId: 3 } }] };
  assert.deepEqual(sucesos365(g), [{ tipo: 'gol', lado: 1, min: '25', jugador: 'Widell', otro: null, detalle: 'Own Goal' }, { tipo: 'cambio', lado: 0, min: '46', jugador: 'Entra', otro: 'Sale', detalle: null }]);
  assert.deepEqual(penaltis365({ Messages: [{ Type: 28, Timeline: '58', Comment: 'Penalti a favor del Hull.' }, { Type: 25, Timeline: '57', Comment: 'Penalti cometido por X (Leeds).' }, { Type: 9, Timeline: '3' }] }), [{ min: 57, texto: 'Penalti cometido por X (Leeds).' }]);
});

test('directo rápido: qué partido es en la otra fuente', () => {
  assert.equal(seParecen('Sheffield Utd', 'Sheffield United'), 1); assert.equal(seParecen('QPR', 'Queens Park Rangers'), 1); assert.ok(seParecen('Hull City', 'Leeds United') < 0.5);
  const p = (id, local, visitante, o) => ({ id, t: T, local, visitante, ...o }); const e = (a, b) => Object.fromEntries(enlazarDirecto(a, b));
  assert.deepEqual(e([p(1, 'Sheffield Utd', 'Derby'), p(2, 'Sheffield Wednesday', 'Mansfield Town')], [p('a', 'Sheffield Wed', 'Mansfield'), p('b', 'Derby County', 'Sheffield United')]), { 1: { id: 'b', alreves: true }, 2: { id: 'a', alreves: false } });
  assert.deepEqual(e([p(1, 'Anderlecht', 'St. Truiden')], [p('a', 'Anderlecht', 'STVV')]), { 1: { id: 'a', alreves: false } }); // uno igual y ningún otro candidato
  assert.deepEqual(e([p(1, 'Arsenal', 'Chelsea')], [p('a', 'Arsenal (W)', 'Chelsea (W)'), p('b', 'Arsenal U21', 'Chelsea U21'), { ...p('c', 'Arsenal', 'Chelsea'), t: T + 36e5 }, { ...p('d', 'Arsenal', 'Chelsea'), femenino: true }]), {});
  assert.deepEqual(e([p(1, 'Arsenal W', 'Chelsea W', { femenino: true })], [p('a', 'Arsenal', 'Chelsea'), { ...p('d', 'Arsenal', 'Chelsea'), femenino: true }]), { 1: { id: 'd', alreves: false } });
});

test('directo rápido: manda la fuente rápida, y sin ella o si no cuadra, ESPN', () => {
  const p = { ...P(), goles: [0, 1] }; const espn = { corners: [2, 3], amarillas: [1, 0], rojas: [0, 0], tiros: [5, 9], tiros_puerta: [2, 4], faltas: [6, 4], cambios: [0, 0] };
  const v = vista(p, espn, { paf: paf({ goles: [0, 2], corners: [2, 4] }), s365: s365({ tiros: [5, 10], faltas: [5, 4] }) }, T); assert.deepEqual([v.cuentas.goles, v.cuentas.corners, v.cuentas.tiros, v.cuentas.faltas, v.fuentes.goles, v.fuentes.corners, v.fuentes.tiros], [[0, 2], [2, 4], [5, 10], [6, 4], 'paf', 'paf', 's365']);
  assert.deepEqual(vista(p, espn, { s365: s365({ goles: [0, 2] }) }, T).cuentas.goles, [0, 2]); // sin PAF, el marcador de 365Scores
  const viejo = vista(p, espn, { paf: paf({ goles: [0, 2], corners: [9, 9], t: T - 61000 }) }, T); assert.deepEqual([viejo.cuentas.goles, viejo.cuentas.corners, viejo.fuentes.corners], [[0, 1], [2, 3], 'espn']);
  assert.deepEqual(vista(p, espn, { paf: paf({ goles: [3, 3], corners: [9, 9] }, { goles: T - 300000 }) }, T).cuentas.corners, [2, 3]); // cinco minutos sin cuadrar con ESPN: no es ese partido
  const de = (hace, e = espn) => vista(p, e, { paf: paf({ corners: [2, 4] }, { corners: T - hace }) }, T).cuentas.corners; assert.deepEqual([de(200000), de(300000), de(300000, {})], [[2, 4], [2, 3], [2, 4]]); // a los cuatro minutos sin que ESPN lo confirme, ESPN; si ESPN no da ese dato, el rápido
  assert.deepEqual(vista(p, espn, { paf: paf({ goles: [0, 0] }) }, T).cuentas.goles, [0, 0]); // gol anulado que ESPN aún no ha quitado
  for (const o of [{ estado: 'final' }, { estado_api: 'P' }]) assert.equal(vista({ ...p, ...o }, espn, { paf: paf({ goles: [5, 5] }) }, T).fuentes.goles, 'espn');
});

test('directo rápido: la web lo enseña en el partido y en sus estadísticas, sin tocar lo demás', () => {
  const otro = P({ id: 2, estado: 'final' }); const caja = CAJA(); const r = ponerRapido([P(), otro], caja, [{ partido_id: 1, datos: { paf: paf({ goles: [1, 1], corners: [3, 3] }), s365: s365({ tiros: [6, 9] }) } }, { partido_id: 2, datos: { paf: paf({ goles: [9, 9] }) } }], T);
  assert.deepEqual([r.partidos[0].goles_local, r.partidos[0].goles_visitante], [1, 1]); assert.equal(r.partidos[1], otro); assert.deepEqual([r.estadisticas[0].corners, r.estadisticas[0].tiros, r.estadisticas[0].posesion, r.estadisticas[1].corners], [3, 6, 40, 3]); assert.equal(caja[0].corners, 2);
  assert.equal(ponerRapido([P()], [], [{ partido_id: 1, datos: { paf: paf({ goles: [1, 1] }) } }], T).estadisticas.length, 0); assert.deepEqual(ponerRapido([{ id: 1, estado: 'en_juego', puntos_local: 0, puntos_visitante: 0 }], [], [{ partido_id: 1, datos: { paf: paf({ goles: [1, 0] }) } }], T, ['puntos_local', 'puntos_visitante']).partidos[0].puntos_local, 1);
});

test('directo rápido: las cifras de los jugadores', () => {
  const g = { homeCompetitor: { id: 1, lineups: { members: [{ id: 5, stats: [{ type: 3, value: '2' }, { type: 4, value: '1' }, { type: 39, value: '4' }, { type: 30, value: "60'" }] }, { id: 6, stats: [{ type: 3, value: '0' }] }] } }, awayCompetitor: { id: 2, lineups: { members: [{ id: 7, stats: [{ type: 42, value: '3' }, { type: 23, value: '5' }] }] } }, members: [{ id: 5, name: 'Vinícius Júnior' }, { id: 6, name: 'Nada' }, { id: 7, name: 'Portero' }] };
  const l = jugadores365(g); assert.deepEqual(l, [{ n: 'Vinícius Júnior', lado: 0, s: { tiros: 2, tiros_puerta: 1 } }, { n: 'Portero', lado: 1, s: { faltas_cometidas: 3, paradas: 5 } }]); assert.deepEqual(jugadores365(null), []);
  const de = (n, ...l2) => mismoJugador(n, l2.map((jugador) => ({ jugador })))?.jugador ?? null;
  assert.deepEqual([de('Vinícius Júnior', 'Vinicius Junior', 'Rodrygo'), de('Dominic Calvert-Lewin', 'D. Calvert-Lewin'), de('Pedri', 'Pedri González'), de('João Silva', 'José Silva', 'Júlio Silva'), de('Otro', 'Pedri')], ['Vinicius Junior', 'D. Calvert-Lewin', 'Pedri González', null, null]);
  const filas = [{ partido_id: 1, equipo_id: 10, jugador: 'Vinicius Junior', tiros: 1, tiros_puerta: null, minutos: 60 }, { partido_id: 1, equipo_id: 20, jugador: 'Portero', faltas_cometidas: 4, paradas: 4 }, { partido_id: 1, equipo_id: 10, jugador: 'Portero', paradas: 0 }];
  const r = ponerJugadores([P()], filas, [{ partido_id: 1, datos: { s365: s365({ jugadores: l }) } }], T); assert.deepEqual([r[0].tiros, r[0].tiros_puerta, r[0].minutos, r[1].faltas_cometidas, r[1].paradas, r[2].paradas], [2, 1, 60, 4, 5, 0]); assert.equal(filas[0].tiros, 1);
  assert.deepEqual(ponerJugadores([P({ estado: 'final' })], filas, [{ partido_id: 1, datos: { s365: s365({ jugadores: l }) } }], T), filas);
});
test('directo rápido: lo que dice una fuente, con cuándo cambió', () => {
  const a = actualizar(undefined, { goles: [0, 0], corners: null }, T); assert.deepEqual([a.cambia, a.datos.goles, a.datos.corners], [true, [0, 0], undefined]);
  assert.equal(actualizar(a.datos, { goles: [0, 0] }, T + 5).cambia, false); const b = actualizar(a.datos, { goles: [0, 1] }, T + 9).datos; assert.deepEqual([b.desde.goles, b.goles, b.t], [T + 9, [0, 1], T + 9]);
});

// Una vuelta tras otra, como avisar(): cada lectura lleva hasta dónde se ha avisado.
function seguir() { let antes = null; return (p, est, ev, rapido, ahora) => { const l = lecturaFutbol(p, est, ev, rapido, ahora); l.topes = topes(antes, l); const r = eventosEntre('futbol', antes, l); antes = JSON.parse(JSON.stringify(l)); return r.map((e) => e.texto); }; }
test('avisos de fútbol: cada cosa una sola vez, aunque cambie la fuente', () => {
  const di = seguir(); const p = P(); assert.deepEqual(di(p, CAJA(), [], { paf: paf(), s365: s365() }, T), []); // la primera lectura no avisa
  assert.deepEqual(di(p, CAJA(), [], { paf: paf({ corners: [2, 4], amarillas: [1, 1] }), s365: s365() }, T), ['🟨 Amarilla · Leeds', '🚩 Córner de Leeds (2-4)']);
  assert.deepEqual(di(p, CAJA(), [], undefined, T), []); assert.deepEqual(di(p, CAJA({}, { corners: 4 }), [], undefined, T), []); // PAF se cae y ESPN lo cuenta después
  assert.deepEqual(di(p, CAJA({}, { corners: 4 }), [], { paf: paf({ corners: [2, 5], amarillas: [1, 1] }) }, T), ['🚩 Córner de Leeds (2-5)']);
  assert.deepEqual(di(p, CAJA({}, { corners: 4 }), [], { paf: paf({ corners: [2, 4], amarillas: [1, 1] }) }, T), []); assert.deepEqual(di(p, CAJA({}, { corners: 4 }), [], { paf: paf({ corners: [2, 5], amarillas: [1, 1] }) }, T), ['🚩 Córner de Leeds (2-5)']); // quita uno que no era y luego hay otro
  assert.deepEqual(di(P({ estado: 'final', estado_api: 'FT' }), CAJA({}, { corners: 5 }), [], { paf: paf({ corners: [2, 9] }) }, T), ['🏁 Final: Hull 0-1 Leeds']);
});
test('avisos de fútbol: el gol sale al momento y se completa cuando se sabe quién marca; si se anula, se dice', () => {
  const di = seguir(); const p = P(); const uno = [{ tipo: 'gol', lado: 1, min: '5', jugador: 'Calvert-Lewin', otro: null, detalle: null }]; const dos = [...uno, { tipo: 'gol', lado: 0, min: '60', jugador: 'Joseph', otro: null, detalle: 'Penalty' }]; const gol = paf({ goles: [1, 1] });
  di(p, CAJA(), [], { paf: paf(), s365: s365({ sucesos: uno }) }, T); assert.deepEqual(di(p, CAJA(), [], { paf: gol, s365: s365({ sucesos: uno }) }, T), ['⚽ Gol · Hull · Hull 1-1 Leeds']);
  assert.deepEqual(di(p, CAJA(), [], { paf: gol, s365: s365({ sucesos: dos, goles: [1, 1] }) }, T), []); assert.deepEqual(di(p, CAJA(), [], { paf: paf({ goles: [0, 1] }), s365: s365({ sucesos: uno }) }, T), ['🚫 Gol anulado · Hull · Hull 0-1 Leeds']);
  const lee = (rapido) => lecturaFutbol(p, CAJA(), [], rapido, T); const antes = lee({ paf: paf(), s365: s365({ sucesos: uno }) }); antes.topes = topes(null, antes); const eventos = eventosEntre('futbol', antes, lee({ paf: paf({ goles: [1, 1], corners: [3, 3] }), s365: s365({ sucesos: uno }) }));
  const envio = [{ tag: 'a', t: T, eventos }]; const nada = completar(envio, lee({ paf: gol, s365: s365({ sucesos: uno }) }), T + 5000); assert.deepEqual([nada.completos.length, nada.siguen.length], [0, 1]);
  const { completos, siguen } = completar(nada.siguen, lee({ paf: paf({ goles: [2, 1] }), s365: s365({ sucesos: dos, goles: [1, 1] }) }), T + 9000); assert.equal(siguen.length, 0);
  assert.deepEqual([completos[0].tag, completos[0].eventos.map((e) => [e.tipo, e.texto, e.nuevo])], ['a', [['goles|penaltis', "⚽ 60' Gol de penalti · Joseph · Hull · Hull 1-1 Leeds", true], ['corners', '🚩 Córner de Hull (3-3)', false]]]); // con el marcador de cuando se marcó
  assert.equal(completar(envio, lee({ paf: gol, s365: s365({ sucesos: uno }) }), T + 241000).siguen.length, 0); // no se espera siempre
});
test('avisos de fútbol: cambios, penaltis pitados y fallados', () => {
  const di = seguir(); const p = P(); const pen = [{ min: 3, texto: 'Penalti cometido por Crooks (Hull).' }]; di(p, CAJA(), [], { s365: s365({ sucesos: [], penaltis: pen }) }, T);
  assert.deepEqual(di(p, CAJA(), [], { s365: s365({ cambios: [1, 0], sucesos: [{ tipo: 'cambio', lado: 0, min: '61', jugador: 'Cho', otro: 'Ansah', detalle: null }], penaltis: [...pen, { min: 61, texto: 'Penalti a favor del Leeds.' }] }) }, T), ["🔄 61' Cambio en Hull: Cho / Ansah", "🅿️ 61' Penalti a favor del Leeds."]);
  assert.deepEqual(di(p, CAJA(), [], { s365: s365({ cambios: [1, 0], sucesos: [{ tipo: 'cambio', lado: 0, min: '61', jugador: 'Cho', otro: 'Ansah', detalle: null }, { tipo: 'fallado', lado: 1, min: '62', jugador: 'Piroe', otro: null, detalle: null }], penaltis: [...pen, { min: 61, texto: 'Penalti a favor del Leeds.' }] }) }, T), ["❌ 62' Penalti fallado · Piroe · Leeds"]);
});
test('avisos de fútbol: solo con ESPN, como siempre, y ahora también los cambios', () => {
  const di = seguir(); const ev = (o) => ({ partido_id: 1, minuto: 10, extra: null, equipo_id: 10, jugador: 'X', asistente: null, ...o }); di(P({ goles_visitante: 0 }), [undefined, undefined], [], undefined, T);
  assert.deepEqual(di(P({ goles_local: 1, goles_visitante: 0 }), [undefined, undefined], [ev({ tipo: 'Goal', detalle: 'Normal Goal' }), ev({ tipo: 'Card', detalle: 'Yellow Card', minuto: 45, extra: 2 }), ev({ tipo: 'subst', jugador: 'Sale', asistente: 'Entra', minuto: 60 })], undefined, T), ["⚽ 10' Gol · X · Hull · Hull 1-0 Leeds", "🟨 45+2' Amarilla · X · Hull", "🔄 60' Cambio en Hull: Entra / Sale"]);
  assert.deepEqual(eventosEntre('futbol', { estado: 'en_juego', marcador: [0, 0], equipos: ['Hull', 'Leeds'], eventos: [], totales: {}, jugadores: {} }, lecturaFutbol(P(), CAJA(), [], undefined, T)), []); // una lectura de antes de este cambio
});
