// Los que faltan (bajas.mjs) y el hockey: rival, portero y bajas (hockey-abiertos.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.PRO_DATABASE_URL ||= 'postgres://prueba:prueba@localhost:5432/prueba'; process.env.PRO_APISPORTS_KEY ||= 'prueba';
const { seguirPlantillas, guardable, cambioHoy, buscarBajas, faltanHoy } = await import('../src/bajas.mjs'); const h = await import('../src/hockey-abiertos.mjs'); const { leerBajas } = await import('../src/picks.mjs');
const red = (o) => JSON.parse(JSON.stringify(o), (_, v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v));

test('bajas: la de hoy resta lo que aporta; quien ya llevaba mucho fuera no cambia nada y quien vuelve suma', () => {
  const s = seguirPlantillas({ columnas: 1, vida: 1e9, freno: 0, ventana: 30 }); const j = (id, v) => ({ id, v: [v] });
  for (let i = 0; i < 20; i++) s.sumar(7, [j(1, 4), ...(i < 10 ? [j(2, 6)] : []), ...(i >= 18 ? [] : [j(3, 2)])]); // el 2 falta desde hace diez partidos; el 3, los dos últimos
  assert.deepEqual(red(s.cambio(7, new Set([1, 3]))), [-3]); // falta el 2, que estuvo en la mitad de los partidos
  s.sumar(8, [j(5, 9), j(6, 1)]); s.sumar(8, [j(6, 1)]); s.sumar(8, [j(6, 1)]); assert.deepEqual(red(s.cambio(8, new Set([6]))), [0]); // el 5 jugó uno de tres: no es habitual
  const p = s.plantilla(7); const de = (id) => p.find((x) => x.id === id); assert.ok(Math.abs(de(2).parte - 0.5) < 0.01); assert.equal(de(2).sano, 1); assert.ok(Math.abs(de(3).sano - 0.9) < 0.001); assert.equal(de(1).nivel[0], 4);
  const g = guardable(p); assert.deepEqual(red(cambioHoy(g, 1, new Set([1]))), [red(-4 + 6 * 0.5)]); assert.deepEqual(red(cambioHoy(g, 1, new Set([2]))), [-3]); assert.deepEqual(red(cambioHoy(g, 1, new Set([1, 2, 3]))), [-8.8]); assert.deepEqual(cambioHoy(undefined, 2, new Set()), [0, 0]);
});
test('bajas: quien se va a otro equipo deja de contar en el suyo; la lista se cruza por id o por nombre', () => {
  const s = seguirPlantillas({ columnas: 1 }); s.sumar(1, [{ id: 9, v: [3] }]); assert.equal(s.plantilla(1).length, 1); s.sumar(2, [{ id: 9, v: [3] }]); assert.equal(s.plantilla(1).length, 0); assert.equal(s.plantilla(2).length, 1);
  const l = [{ id: 5, nombre: 'Aleksander Barkov' }, { id: 77 }, { id: 8, nombre: 'Tim Stützle' }]; assert.deepEqual([...buscarBajas(l, [{ id: 1, nombre: 'Tim Stutzle' }, { id: 77, nombre: 'Como Sea' }, { id: 2, nombre: 'Nadie' }])], [8, 77]);
  const b = leerBajas({ injuries: [{ id: '26', injuries: [{ status: 'Out', athlete: { displayName: 'Aleksander Barkov', links: [{ href: 'https://x/id/4024/a' }] } }, { status: 'Day-To-Day', athlete: { displayName: 'Otro', links: [{ href: 'https://x/id/3/a' }] } }] }] }); assert.deepEqual(b.lista, [{ id: 4024, nombre: 'Aleksander Barkov', equipo: 26, fuera: true }, { id: 3, nombre: 'Otro', equipo: 26, fuera: false }]);
  const pl = [{ id: 1, nombre: 'Sano Fijo', faltas: 0 }, { id: 2, nombre: 'Lleva Fuera', faltas: 9 }, { id: 3, nombre: 'Vuelve Hoy', faltas: 9 }, { id: 4, nombre: 'Baja Nueva', faltas: 0 }]; const e = (nombre, equipo = 7) => ({ id: 0, nombre, equipo });
  assert.deepEqual([...faltanHoy(pl, 7, { fuera: [e('Baja Nueva'), e('Sano Fijo', 8)], vuelven: [e('Vuelve Hoy')] })], [4, 2]); assert.deepEqual([...faltanHoy(pl, 7)], [2, 3]); assert.equal(faltanHoy(undefined, 7).size, 0);
});
test('hockey: las jugadas se reparten entre el que tira y el que concede, sin los penaltis finales', () => {
  const m = new Map(); const x = (e, eq, o = {}) => h.sumarJugada(m, { game_id: 1, event_type: e, event_team_abbr: eq, home_abbr: 'BOS', period: 1, period_type: 'REGULAR', strength_state: '5v5', empty_net: false, xg: 0.1, event_goalie_id: 30, ...o });
  x('GOAL', 'BOS', { xg: 0.2 }); x('SHOT', 'BOS'); x('BLOCKED_SHOT', 'NYR', { xg: null }); /* tira Boston y lo bloquea Nueva York */ x('MISSED_SHOT', 'NYR'); x('GOAL', 'NYR', { period: 3, empty_net: true, xg: 0.9, event_goalie_id: null }); x('SHOT', 'NYR', { strength_state: '4v5', event_goalie_id: 31 }); x('GOAL', 'BOS', { period: 5, period_type: 'SHOOTOUT' });
  const g = m.get(1); const [a, b] = [h.indicadoresNhl(...g.lados), h.indicadoresNhl(g.lados[1], g.lados[0])]; assert.deepEqual([a.goles, a.goles1, a.tiros, a.intentos, a.xg, a.peligro, a.acierto], [1, 1, 2, 3, 0.3, 1, 0.5]); assert.deepEqual([b.goles, b.goles3, b.golesVacia, b.tiros, b.xg, b.xgSup, b.dominio], [1, 1, 1, 2, 0.2, 0.1, 0.4]);
  assert.deepEqual(red(g.porteros), { 30: { tiros: 2, esperados: 0.3, goles: 1 }, 31: { tiros: 1, esperados: 0.1, goles: 0 } });
});
test('hockey: el portero suplente, los que faltan y haber jugado ayer cambian el pronóstico de ese día', () => {
  const D = 864e5; const T0 = Date.UTC(2026, 9, 1); const juegos = Array.from({ length: 40 }, (_, i) => ({ id: i, inicio: T0 + i * 2 * D, equipos: i % 2 ? [1, 2] : [2, 1], neutral: false, porteros: i % 2 ? [10, 20] : [20, 10], paradas: { 10: { tiros: 30, esperados: 3, goles: 2 }, 20: { tiros: 30, esperados: 3, goles: 4 } }, jugaron: (i % 2 ? [100, 200] : [200, 100]).map((b) => [{ id: b, v: [1, 20, 0] }, { id: b + 1, v: [0.2, 0, 22] }]) }));
  const extra = h.diaNhl([{ t: 2026, juegos: juegos.slice(0, 20) }, { t: 2027, juegos: juegos.slice(20) }], new Map([[10, 'Bueno Bueno'], [20, 'Malo Malo'], [100, 'Estrella Uno'], [101, 'Defensa Uno']]), T0 + 80 * D); const v = Object.fromEntries(extra.porteros.map((p) => [p.id, p.v])); assert.ok(v[10] > v[20]); assert.ok(v[20] > extra.suplente - 1);
  const p = { equipos: [1, 2], inicio: T0 + 81 * D, abridores: null, anteriores: [T0 + 78 * D, T0 + 80 * D] }; const normal = h.hoyNhl(extra, p); assert.deepEqual(red(normal), { dif: [0, -1, 0, 0, 0], suma: [0, 1, 0, 0, 0] }); // el 2 jugó ayer
  const falta = h.hoyNhl(extra, { ...p, bajas: { fuera: [{ id: 1, nombre: 'Estrella Uno', equipo: 1 }, { id: 2, nombre: 'Defensa Uno', equipo: 2 }] } }); assert.ok(falta.dif[2] < -0.8 && falta.dif[3] < -15); assert.equal(falta.dif[4], 0); // el segundo es de otro equipo
  const suplente = h.hoyNhl(extra, { ...p, abridores: [{ id: 5, nombre: 'Nadie Conocido' }, null] }); assert.ok(suplente.dif[0] < 0); assert.equal(red(h.hoyNhl(extra, { ...p, abridores: [{ id: 5, nombre: 'Bueno Bueno' }, null] })).dif[0], 0); assert.equal(juegos[39].hoy.dif.length, normal.dif.length);
});
test('hockey universitario: marcadores por periodo de ESPN, con la prórroga aparte', () => {
  const e = (o = {}) => ({ id: '5', date: '2025-11-01T00:00Z', season: { type: 2 }, status: { type: { name: 'STATUS_FINAL' } }, competitions: [{ neutralSite: false, competitors: [{ homeAway: 'away', score: '3', team: { id: '9' }, linescores: [1, 1, 0, 1].map((value) => ({ value })) }, { homeAway: 'home', score: '2', team: { id: '193' }, linescores: [2, 0, 0, 0].map((value) => ({ value })) }] }], ...o });
  assert.deepEqual(h.partidosNcaah([e(), e({ id: '6', status: { type: { name: 'STATUS_POSTPONED' } } }), e({ id: '7', season: { type: 1 } })]), [{ id: 5, inicio: Date.UTC(2025, 10, 1), equipos: [193, 9], neutral: false, q: [[2, 0, 0], [1, 1, 0]], extra: [0, 1] }]);
  assert.deepEqual(h.hoyNcaah({ inicio: 10 * 864e5, anteriores: [9 * 864e5, undefined] }), { dif: [1], suma: [1] });
});
