// Fútbol, el partido de hoy: el rival, las bajas y los mercados de sí o no (futbol-rival.mjs, futbol-hoy.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.PRO_DATABASE_URL ||= 'postgres://prueba:prueba@localhost:5432/prueba'; process.env.PRO_APISPORTS_KEY ||= 'prueba';
const F = await import('../src/futbol-rival.mjs'); const H = await import('../src/futbol-hoy.mjs'); const { lineasDeEquipo, minimoSiNo } = await import('../src/futbol-lineas.mjs'); const { crearRegistro } = await import('../src/futbol-motor.mjs');
let s = 5; const azar = () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; const DIA = 864e5; const AHORA = Date.now();
// Dos ligas de 12 equipos: el ataque y la defensa de cada uno se notan en goles, tiros y córners. El delantero 900 + equipo marca la mitad de los goles y falta en uno de cada cuatro partidos: ese día su equipo marca menos.
const poco = (m) => { let n = 0; for (let i = 0; i < 40; i++) if (azar() < m / 40) n++; return n; }; const registros = []; const jugadores = new Map(); let id = 1;
for (const liga of [1, 2]) for (let v = 0; v < 12; v++) for (let d = 0; d < 11; d++) for (let k = 0; k < 6; k++) { // todos contra todos, doce vueltas
  const n = 12; const a0 = k === 0 ? n - 1 : (d + k) % (n - 1); const b0 = (d + n - 1 - k) % (n - 1); const [L, V] = (v + d + k) % 2 ? [a0, b0] : [b0, a0]; const e = [L, V].map((x) => liga * 100 + x); const falta = e.map(() => azar() < 0.25);
  const esp = [0, 1].map((l) => Math.max(0.1, 0.6 + 0.2 * ([L, V][l] % 4) + 0.25 * ([L, V][1 - l] % 3) + (l ? 0 : 0.4) - (falta[l] ? 0.6 : 0))); const g1 = esp.map((m) => poco(m * 0.45)); const g = esp.map((m, l) => g1[l] + poco(m * 0.55)); const pid = id++;
  const est = e.map((x, l) => ({ equipo_id: x, tiros: 6 + poco(5 * esp[l]), tiros_puerta: 2 + poco(2 * esp[l]), corners: 2 + poco(2 * esp[l]), faltas: 8 + poco(4), amarillas: poco(2), rojas: null, fueras_juego: poco(2), posesion: 50 }));
  registros.push(Object.assign(crearRegistro({ id: pid, competicion_id: liga, inicio: new Date(AHORA - (134 - v * 11 - d) * DIA).toISOString(), estado_api: 'FT', local_id: e[0], visitante_id: e[1], ft_local: g[0], ft_visitante: g[1], goles_local: g[0], goles_visitante: g[1], ht_local: g1[0], ht_visitante: g1[1] }, est, []), { temporada: 2026 }));
  jugadores.set(pid, new Map(e.map((x, l) => [x, [...(falta[l] ? [] : [F.loDeJugador({ jugador_id: 900 + x, minutos: 90, posicion: 'F', goles: Math.ceil(g[l] / 2), asistencias: 0, nota: 7.5 })]), F.loDeJugador({ jugador_id: 5000 + x, minutos: 90, posicion: 'D', goles: 0, asistencias: 0, nota: 6.8 })]])));
}
registros.sort((a, b) => a.t - b.t || a.id - b.id); const ligaDe = new Map([1, 2].flatMap((l) => Array.from({ length: 12 }, (_, i) => [l * 100 + i, l]))); const r = F.ajustarFutbol(registros, jugadores, ligaDe); const de = (e) => r.equipos.find((x) => x.equipo === e).datos;
const partido = (a, b, fuera = null, comp = 1) => F.pronosticarFutbol(r.modelo, { comp, temporada: 2026, equipos: [de(a), de(b)], fuera });

test('fútbol: contra una defensa floja se espera más que contra una buena, y en casa más que fuera', () => {
  assert.equal(r.casos, 1584); const facil = partido(103, 102)[0]; const dificil = partido(103, 100)[0]; assert.ok(facil.A[''] > dificil.A[''] + 0.25, `${facil.A['']} ${dificil.A['']}`); assert.ok(facil.A.s > dificil.A.s + 0.8); assert.ok(partido(103, 101)[0].A[''] > partido(101, 103)[1].A[''] + 0.15);
  const [l, v] = partido(103, 100); assert.deepEqual(l.A, v.B); assert.deepEqual(l.B, v.A); assert.ok(r.error.goles.hoy < r.error.goles.promedio && r.error.tiros.hoy < r.error.tiros.promedio);
});
test('fútbol: sin su goleador se esperan menos goles de su equipo; sin lista de bajas no cambia nada', () => {
  const nadie = [new Set(), new Set()]; const sin = partido(103, 100, [new Set([1003]), new Set()])[0].A['']; const con = partido(103, 100, nadie)[0].A['']; assert.ok(sin < con - 0.2, `${sin} ${con}`); assert.equal(partido(103, 100, [new Set([1000]), new Set()])[0].A[''], con); // el 1000 es del rival: en el equipo local no falta nadie
  assert.ok(Math.abs(partido(103, 100)[0].A[''] - con) < 0.25);
});
test('fútbol: los mercados de sí o no salen por la probabilidad del partido de hoy, no por lo que lleva hecho', () => {
  const suyos = registros.filter((x) => x.L === 103 || x.V === 103); const hoy = partido(103, 102)[0]; const l = lineasDeEquipo(103, suyos, true, hoy); const si = l.filter((x) => x.linea === null).map((x) => x.mercado_id); assert.deepEqual(si.sort(), [...hoy.si].filter(([m, p]) => p >= minimoSiNo(m)).map(([m]) => m).sort());
  const forzado = lineasDeEquipo(103, suyos, true, { ...hoy, si: new Map([[32, 0.76], [39, 0.74], [8, 0.64], [34, 0.65]]) }); const u = forzado.filter((x) => x.linea === null); assert.deepEqual(u.map((x) => x.mercado_id).sort(), [32, 34]); const gana = u.find((x) => x.mercado_id === 32); assert.equal(gana.de, suyos.length); assert.ok(gana.cumplidos * 2 < gana.de); // gana las dos partes: hoy sí, aunque lo haga menos de la mitad de las veces
  const goles = l.find((x) => x.mercado_id === 16); const sin = lineasDeEquipo(103, suyos, true).find((x) => x.mercado_id === 16); assert.equal(goles.promedio, sin.promedio); assert.equal(goles.ahora, Math.round(hoy.A[''] * 10) / 10); assert.equal(goles.linea, Math.floor(goles.ahora - 0.5) + 0.5); // la línea es la de hoy; el promedio no cambia
  assert.equal(l.find((x) => x.mercado_id === 5).ahora, Math.round((hoy.A[''] + hoy.B['']) * 10) / 10); assert.equal(l.find((x) => x.mercado_id === 4).ahora, Math.round((hoy.A[''] - hoy.B['']) * 10) / 10 || 0);
});
test('fútbol: quien no ha jugado en la competición lleva lo de su liga, y nadie se queda sin pronóstico', () => {
  const copa = registros.map((x) => x).concat(Object.assign(crearRegistro({ id: 9999, competicion_id: 7, inicio: new Date(AHORA - DIA).toISOString(), estado_api: 'FT', local_id: 103, visitante_id: 200, ft_local: 2, ft_visitante: 0, goles_local: 2, goles_visitante: 0, ht_local: 1, ht_visitante: 0 }, [], null), { temporada: 2026 })); const { casos } = F.prepararFutbol(copa, new Map(), ligaDe);
  const suyo = casos.find((c) => c.id === 9999); assert.ok(Math.abs(suyo.x[0][0] - de(103).a[0]) < 0.05); // su ataque en la liga
  const x = F.pronosticarFutbol(r.modelo, { comp: 55, temporada: 2026, equipos: [null, null], fuera: null }); assert.ok(x[0].A[''] > 0.5 && x[0].A[''] < 2.5); assert.ok([...x[0].si.values()].every((p) => p >= 0 && p < 1));
});
test('fútbol: la lista de la fuente dice quién falta; quien estaba en la anterior y ya no está, vuelve', () => {
  const f = (jugador, equipo, type) => ({ player: { id: jugador, type, reason: 'x' }, team: { id: equipo }, fixture: { id: 77 } }); assert.deepEqual(H.filasBajas([f(1, 5, 'Missing Fixture'), f(2, 5, 'Questionable'), f(1, 5, 'Missing Fixture'), { player: {}, team: {}, fixture: {} }]), [{ partido: 77, jugador: 1, equipo: 5, fuera: true, motivo: 'x' }, { partido: 77, jugador: 2, equipo: 5, fuera: false, motivo: 'x' }]);
  const j = (i, faltas) => ({ id: i, faltas }); const b = (jugador_id, equipo_id, fuera = true) => ({ jugador_id, equipo_id, fuera }); const plantillas = [[j(1, 0), j(2, 5), j(3, 5), j(4, 5), j(5, 0)], [j(8, 0)]];
  assert.equal(H.faltanFutbol([5, 6], plantillas, [], []), null); const x = H.faltanFutbol([5, 6], plantillas, [b(1, 5), b(2, 5, false), b(8, 6)], [b(3, 5), b(1, 5)]); assert.deepEqual(x.map((y) => [...y]), [[1, 4], [8]]); // 2 es duda y 3 ya no está en la lista: juegan; 4 lleva cinco partidos sin jugar y nadie dice por qué
});
test('fútbol: los 18 indicadores cuentan en todos los mercados de equipo, y atacar más no resta goles, tiros ni córners', () => {
  const rico = (g, x) => ({ xg: g * 0.9 + 0.1, xgot: g * 0.8 + 0.1, xa: g * 0.5 + 0.1, asistencias: Math.floor(g / 2), ocasiones: 6 + g, pases: 400, pases_ok: 320 + 10 * g, intercepciones: 8 + (x % 3), entradas: 15 + (x % 4), entradas_ganadas: 9 + (x % 4), despejes: 20 - g });
  const con = registros.map((r, i) => Object.assign(crearRegistro({ id: r.id ?? i, competicion_id: r.comp ?? 1, inicio: new Date(r.t).toISOString(), estado_api: 'FT', local_id: r.L, visitante_id: r.V, ft_local: r.ftl, ft_visitante: r.ftv, goles_local: r.ftl, goles_visitante: r.ftv, ht_local: r.htl, ht_visitante: r.htv }, [[r.L, r.ftl], [r.V, r.ftv]].map(([e, g], l) => ({ equipo_id: e, tiros: 8 + 2 * g + (i % 3), tiros_puerta: 2 + g, corners: 3 + g + ((i + l) % 3), faltas: 10, amarillas: (i + l) % 3, rojas: 0, fueras_juego: 1, posesion: 50, ...rico(g, i + l) })), []), { temporada: 2026 }));
  const { casos } = F.prepararFutbol(con, new Map(), ligaDe); assert.ok(casos.length > 1000 && casos.every((c) => c.completa)); const pesos = F.pesosFutbol(casos);
  ['', '1', '2', 's', 'g', 'c', 't', 'f', 'o'].forEach((k) => assert.equal(pesos[F.ESTADISTICAS.indexOf(k)].mas.pesos.length, 15, k)); // 11 de lo que hace y deja hacer cada uno; los 4 de la defensa salen de lo que encaja
  for (const k of ['', '1', '2', 's', 'g', 'c']) assert.ok(pesos[F.ESTADISTICAS.indexOf(k)].mas.pesos.slice(0, 10).every((n, i) => [9].includes(i) || n >= 0), `${k}: ${pesos[F.ESTADISTICAS.indexOf(k)].mas.pesos}`);
  const siNo = F.pesosSiNo(casos, pesos); assert.ok(siNo.filter((m) => m?.mas).every((m) => m.mas.pesos.length === 30)); assert.ok(siNo.some((m) => m?.mas));
});
test('fútbol: el xG a cero de un equipo se toma de sus jugadores, y las entradas ganadas que faltan salen de las totales', () => {
  const e = (partido_id, equipo_id, x) => ({ partido_id, equipo_id, xg: 1, xgot: 1, xa: 1, entradas: 20, entradas_ganadas: 12, ...x }); const l = F.arreglarEstadisticas([e(1, 5, {}), e(1, 6, { xg: 0, xa: 0 }), e(2, 5, { entradas_ganadas: null, entradas: 10 }), e(2, 6, { xg: null, entradas: null, entradas_ganadas: null })], new Map([['1|6', { xg: 1.4, xgot: 0.9, xa: 0.01 }]]));
  assert.deepEqual([l[0].xg, l[1].xg, l[1].xgot, l[1].xa, l[2].entradas_ganadas, l[3].entradas_ganadas], [1, 1.4, 1, 0, 6, null]);
});
