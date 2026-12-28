// Lo que se espera de cada jugador en el partido de hoy (jugadores-cruces.mjs, jugadores-datos.mjs) y de dónde salen sus cuentas (hockey-jugadores.mjs, americano-jugadores.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.PRO_DATABASE_URL ||= 'postgres://prueba:prueba@localhost:5432/prueba'; process.env.PRO_APISPORTS_KEY ||= 'prueba';
const { ajustarGente, esperarGente } = await import('../src/jugadores-cruces.mjs'); const { JUGADORES, hoyJugadores } = await import('../src/jugadores-datos.mjs'); const { CUENTAS_NHL, INDICADORES_NHL, filasNhl, sumarAccion } = await import('../src/hockey-jugadores.mjs'); const { CUENTAS_AMERICANO, INDICADORES_AMERICANO } = await import('../src/americano-jugadores.mjs'); const { DEPORTES_ESPN, lineasEspn } = await import('../src/espn-deportes.mjs');

// Una liga inventada: ocho equipos con seis jugadores que hacen siempre lo suyo, más contra los equipos de defensa floja (los pares) y más cuando falta el 0, que es quien más hace. El portero del equipo 5 lo para casi todo.
const azar = (() => { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })(); const DIA = 864e5; const T0 = Date.UTC(2025, 0, 1);
const C = { cuentas: ['tiros', 'minutos', 'marca', 'porteria', 'paradas'], principal: 'jugador', larga: 20, corta: 4, freno: 4, arrastre: 0.5, castigo: { propio: 1000, partido: 300 }, equipo: { vida: 30, freno: 4, puesto: 10 }, plantilla: {}, papeles: {
  jugador: { indicadores: { tiros: ['tiros'], minutos: ['minutos'], ritmo: ['tiros', 'minutos'] }, contra: 'portero', mercados: { tiros: { de: [['tiros']], minimo: 0.2 }, gol: { de: [['marca']], si: true, minimo: 0.01 } } }, portero: { indicadores: { paradas: ['paradas'] }, mercados: { paradas: { de: [['paradas']], minimo: 1 } } } } };
const base = (i) => [9, 6, 5, 4, 3, 2][i]; const id = (e, i) => e * 10 + i;
function temporada(t, dias) {
  const juegos = []; const datos = new Map(); const gente = new Map(); const delante = new Map(); let n = 0;
  for (let d = 0; d < dias; d++) { const orden = [1, 2, 3, 4, 5, 6, 7, 8].map((e) => [azar(), e]).sort((a, b) => a[0] - b[0]).map(([, e]) => e); for (let k = 0; k < 8; k += 2) {
    const equipos = [orden[k], orden[k + 1]]; const j = { id: t * 10000 + n++, inicio: T0 + (t * 365 + d * 2) * DIA, equipos, neutral: false }; juegos.push(j);
    equipos.forEach((e, q) => { const o = equipos[1 - q]; const falta = azar() < 0.15; const f = (o % 2 ? 0.8 : 1.2) * (falta ? 1.25 : 1); const l = []; for (let i = 0; i < 6; i++) { if (i === 0 && falta) continue; const x = Math.max(0, Math.round(base(i) * f + (azar() - 0.5) * 3)); l.push({ id: id(e, i), papel: 'jugador', puesto: i < 3 ? 'A' : 'D', c: Float32Array.from([x, 15, azar() < (0.06 * x) / (o === 5 ? 6 : 1) ? 1 : 0, 0, 0]) }); } l.push({ id: id(e, 9), papel: 'portero', puesto: 'P', c: Float32Array.from([0, 0, 0, 60, (e === 5 ? 30 : 20) + Math.round(azar() * 4)]) }); gente.set(`${j.id}|${e}`, l); datos.set(`${j.id}|${e}`, { tiros: l.reduce((a, x) => a + x.c[0], 0) }); delante.set(`${j.id}|${e}`, { portero: id(e, 9) }); });
  } } return { t, juegos, datos, gente, delante, del: new Map() };
}
const T = [temporada(0, 60), temporada(1, 60), temporada(2, 40)]; const r = ajustarGente(C, T, ['tiros']); const guardado = JSON.parse(JSON.stringify(r.modelo)); const inicio = T[2].juegos.at(-1).inicio + 2 * DIA;
const pide = (o = {}) => esperarGente(C, guardado)({ jugador: id(1, 1), equipo: 1, rival: 2, inicio, campo: 0.5, fuera: [new Set(), new Set()], delante: null, del: [], ...o });

test('jugadores: lo de hoy falla menos que el promedio y que solo lo suyo', () => {
  const { tiros } = r.error; assert.ok(tiros.n > 500); assert.ok(tiros.hoy < 0.9 * tiros.suyo, JSON.stringify(tiros)); assert.ok(tiros.hoy < 0.9 * tiros.promedio); assert.ok(Math.abs(tiros.dice - tiros.media) < 0.15);
});
test('jugadores: cuentan la defensa del rival, el compañero que falta y el portero que hay delante', () => {
  const [floja, dura] = [pide().tiros, pide({ rival: 3 }).tiros]; assert.ok(floja > 6.5 && floja < 8, `${floja}`); assert.ok(dura > 4 && dura < 5.6, `${dura}`);
  const sin = pide({ fuera: [new Set([id(1, 0)]), new Set()] }).tiros; assert.ok(sin > floja * 1.1, `${sin} ${floja}`); const p = (portero) => pide({ rival: 5, delante: { portero } }).gol; assert.ok(p(id(5, 9)) < p(id(7, 9)));
  assert.equal(pide({ jugador: 999 }), null); assert.ok(pide().gol >= 0 && pide().gol <= 1);
});
test('jugadores: con lo guardado sale lo mismo que se midió partido a partido', () => {
  const u = T[2]; const dia = u.juegos.at(-1).inicio; const hoy = u.juegos.filter((j) => j.inicio === dia); const antes = ajustarGente(C, [T[0], T[1], { ...u, juegos: u.juegos.filter((j) => j.inicio < dia) }], ['tiros']).modelo; const f = esperarGente(C, JSON.parse(JSON.stringify(antes))); let n = 0;
  for (const j of hoy) { const jugaron = j.equipos.map((e) => new Set(u.gente.get(`${j.id}|${e}`).map((x) => x.id))); const fuera = j.equipos.map((e, k) => new Set([0, 1, 2, 3, 4, 5].map((i) => id(e, i)).filter((x) => !jugaron[k].has(x)))); const lados = [fuera, [fuera[1], fuera[0]]];
    j.equipos.forEach((e, k) => { for (const x of u.gente.get(`${j.id}|${e}`)) { const p = r.previas.get(`${j.id}|${x.id}`); if (p?.tiros === undefined) continue; const s = f({ jugador: x.id, equipo: e, rival: j.equipos[1 - k], inicio: j.inicio, campo: k ? -0.5 : 0.5, fuera: lados[k], delante: u.delante.get(`${j.id}|${j.equipos[1 - k]}`) }); assert.ok(Math.abs(s.tiros - p.tiros) < 0.35, `${s.tiros} ${p.tiros}`); n++; } }); } assert.ok(n > 30);
});
test('jugadores: los de una fuente con otros números se buscan por el nombre, y las bajas también', () => {
  const nombres = Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].flatMap((e) => [0, 1, 2, 3, 4, 5, 9].map((i) => [id(e, i), `Jugador ${'abcdefghij'[i]}${'abcdefghij'[e]}`]))); JUGADORES.prueba = C; const hoy = hoyJugadores('prueba', { ...guardado, nombres }); const p = { equipos: [1, 2], inicio: new Date(inicio).toISOString(), neutral: false, abridores: [null, null] }; const yo = { id: 5555, nombre: 'Jugador BB', equipo: 1 };
  const [sano, sin] = [hoy(p)(yo).tiros, hoy({ ...p, bajas: { fuera: [{ id: 4444, nombre: 'Jugador ab', equipo: 1 }], vuelven: [] } })(yo).tiros]; assert.ok(sin > sano * 1.1); assert.equal(hoy(p)({ id: 1, nombre: 'Nadie Nunca', equipo: 1 }), null); assert.equal(hoy(p)({ ...yo, equipo: 3 }), null); delete JUGADORES.prueba;
});
test('jugadores: las cuentas, los indicadores y los mercados de cada deporte existen', () => {
  for (const [d, c] of Object.entries(JUGADORES)) { const hay = new Set(c.cuentas); assert.equal(hay.size, c.cuentas.length, d); for (const p of Object.values(c.papeles)) { for (const [k, l] of Object.entries(p.indicadores)) for (const x of l) assert.ok(hay.has(x), `${d} ${k} ${x}`); for (const [m, y] of Object.entries(p.mercados)) { assert.ok(DEPORTES_ESPN[d].mercados[m], `${d} ${m}`); assert.equal(Boolean(y.si), Boolean(DEPORTES_ESPN[d].mercados[m].fijo), `${d} ${m}`); for (const [x] of y.de) assert.ok(hay.has(x), `${d} ${m} ${x}`); if (y.uso) assert.ok(hay.has(y.uso)); } }
    const con = Object.values(c.papeles).flatMap((p) => Object.keys(p.mercados)); assert.deepEqual(Object.keys(DEPORTES_ESPN[d].mercados).filter((m) => !con.includes(m) && !(d === 'ncaabe' && DEPORTES_ESPN[d].mercados[m].uso === 'abre')), [], d); } // en el universitario nadie anuncia quién abre: no hay líneas de lanzador
  assert.ok(Object.keys(INDICADORES_NHL.jugador).length >= 35 && Object.keys(INDICADORES_NHL.portero).length >= 14); assert.ok(Object.keys(INDICADORES_AMERICANO).length >= 60 && CUENTAS_AMERICANO.length >= 60);
});
test('hockey: cada jugada va a quien la hace', () => {
  const g = { gente: new Map(), lista: [] }; const x = (event_type, a, b, o = {}) => sumarAccion(g.gente, g.lista, { event_type, event_player_1_id: a, event_player_2_id: b, period: 1, ...o }, { k: a < 10 ? 0 : 1, sup: Boolean(o.sup), inf: false, xg: o.xg ?? 0 });
  x('GOAL', 1, 2, { event_player_3_id: 3, event_goalie_id: 19, xg: 0.3, sup: true }); x('SHOT', 1, 19, { event_goalie_id: 19, xg: 0.1 }); x('GOAL', 11, 12, { empty_net: true }); x('GOAL', 2, null, { event_goalie_id: 19, period: 4 }); x('BLOCKED_SHOT', 1, 12); x('PENALTY', 12, 1); x('FACEOFF', 2, 12); x('HIT', 11, 3);
  const [local, visita] = filasNhl(g, [{ jugadores: [1, 2, 3].map((i) => ({ id: i, puesto: i === 3 ? 'D' : 'C', minutos: 15, turnos: 20, bloqueos: 0, castigo: 0, mas_menos: 1 })), porteros: [] }, { jugadores: [11, 12].map((i) => ({ id: i, puesto: 'L', minutos: 15, turnos: 20, bloqueos: i === 12 ? 1 : 0, castigo: 0, mas_menos: -1 })), porteros: [{ id: 19, sale: true, minutos: 62, decide: 'O' }] }], [2, 1]);
  const de = (l, i) => Object.fromEntries(CUENTAS_NHL.map((k, q) => [k, l.find((f) => f.id === i).c[q]])); const [uno, dos, portero] = [de(local, 1), de(local, 2), de(visita, 19)];
  assert.deepEqual([uno.goles, uno.puntos, uno.tiros, uno.intentos, uno.taponados, uno.primer_gol, uno.goles_sup, uno.puntos_sup, uno.marca, uno.marca2, uno.provocados], [1, 1, 2, 3, 1, 1, 1, 1, 1, 0, 1]); assert.deepEqual([dos.goles, dos.asistencias, dos.gol_victoria, dos.gol_prorroga, dos.saques_ganados], [1, 1, 1, 1, 1]);
  assert.deepEqual([portero.paradas, portero.encajados, portero.tiros_contra, portero.encajados_sup, portero.pierde_prorroga, portero.a_cero], [1, 2, 3, 1, 1, 0]); assert.equal(local.find((f) => f.id === 3).puesto, 'D'); assert.equal(de(visita, 12).bloqueos, 1);
});
test('un sí o no tan raro en él que no se guarda cuenta como que hoy no lo hace; lo que lleva número, como que no se sabe', () => {
  const g = JSON.parse(JSON.stringify(guardado)); const { m } = g.jugadores[id(1, 1)].jugador; assert.ok(m.gol > 0 && m.tiros > 0); delete m.gol; delete m.tiros;
  const x = esperarGente(C, g)({ jugador: id(1, 1), equipo: 1, rival: 2, inicio, campo: 0.5, fuera: [new Set(), new Set()], delante: null, del: [] }); assert.equal(x.gol, 0); assert.equal(x.tiros, undefined);
  assert.equal(lineasEspn('nhl', [{ pista: 18, goles: 1, asist: 0, tiros: 2, bloqueos: 0, golpes: 0, pp: 0 }], new Proxy({}, { get: () => 1 }), x).find((l) => l.mercado === 'gol'), undefined); // 1 de 1 no es un 100 %
});
test('líneas: con lo de hoy manda lo que se espera; quien no lo ha hecho nunca no la tiene; el gol y el touchdown, si hoy llegan al 75 %', () => {
  const s = [3, 4, 5, 4].map((tiros) => ({ pista: 18, goles: 1, asist: 0, tiros, bloqueos: 0, golpes: 0, pp: 0 })); const l = (hoy) => Object.fromEntries(lineasEspn('nhl', s, new Proxy({}, { get: () => 1 }), hoy).map((x) => [x.mercado, x]));
  const a = l({ tiros: 2.7, bloqueos: 1.4, gol: 0.4 }); assert.deepEqual([a.tiros.linea, a.tiros.ahora, a.tiros.promedio], [2.5, 2.7, 4]); assert.equal(a.bloqueos, undefined); assert.equal(a.gol, undefined); assert.equal(l({ gol: 0.74 }).gol, undefined); assert.ok(l({ gol: 0.75 }).gol); assert.equal(l(null).gol, undefined);
  const td = (marca, hoy = null) => lineasEspn('nfl', marca.map((tds) => ({ inicio: 1, tds })), new Proxy({}, { get: () => 1 }), hoy).map((x) => x.mercado).filter((m) => m.startsWith('td')); const veces = (si, de) => Array.from({ length: de }, (_, i) => +(i < si));
  assert.deepEqual([td(veces(20, 20)), td(veces(17, 20), { td: 0.74, td2: 0.1 }), td(veces(2, 20), { td: 0.75, td2: 0.74 }), td(veces(2, 20), { td: 0.95, td2: 0.76 })], [[], [], ['td'], ['td', 'td2']]); assert.equal(l(null).tiros.ahora, 4);
});
