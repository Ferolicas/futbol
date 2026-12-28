const test = require('node:test');
const assert = require('node:assert/strict');

const pick = (extra) => ({ clave: 'nba:recomendaciones:1', deporte: 'nba', mercado: 'Puntos', titulo: '10+ puntos', jugador: 'Jugador Uno', quien: 'Jugador Uno', de: 'j1', linea: '10+', local: 'Equipo Á', visitante: 'Equipo B', fecha: '2026-12-19', estado: 'acierto', ...extra });
const filas = [pick({ clave: 'a', fecha: '2026-12-20', deporte: 'futbol', mercado: 'Goles', jugador: null, quien: 'Equipo B', de: 'e2', linea: 'Más de 1.5', estado: 'fallo' }), pick({ clave: 'b' }), pick({ clave: 'c', estado: 'fallo' }), pick({ clave: 'd', fecha: '2026-12-18' })];
const normalizar = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

test('el rendimiento cuenta aciertos y fallos por total, deporte, mercado y día', async () => {
  const { rendimiento } = await import('../app/pro/_lib/liquidados.js');
  const r = rendimiento(filas, { normalizar });
  assert.deepEqual(r.total, { aciertos: 2, fallos: 2, porcentaje: 0.5 });
  assert.equal(r.desde, '2026-12-18');
  assert.deepEqual(r.deportes.map((d) => [d.deporte, d.aciertos, d.fallos]), [['nba', 2, 1], ['futbol', 0, 1]]);
  assert.deepEqual(r.mercados.map((m) => m.mercado), ['Puntos', 'Goles']);
  assert.deepEqual(r.curva.map((c) => c.acumulado), [1, 2 / 3, 0.5]);
});

test('el filtro de resultado solo afecta a la lista, y la búsqueda ignora acentos', async () => {
  const { rendimiento } = await import('../app/pro/_lib/liquidados.js');
  const r = rendimiento(filas, { resultado: 'fallo', normalizar });
  assert.equal(r.total.aciertos, 2); assert.deepEqual(r.jugadores.map((j) => [j.quien, j.mercados[0].picks.map((p) => p.clave)]), [['Equipo B', ['a']], ['Jugador Uno', ['c']]]);
  assert.equal(rendimiento(filas, { texto: 'equipo a', normalizar }).total.aciertos, 2);
  assert.equal(rendimiento(filas, { deporte: 'nba', desde: '2026-12-19', normalizar }).cantidad, 2);
});

test('cada jugador sale una sola vez, con sus mercados y cada línea cumplida o fallada', async () => {
  const { rendimiento } = await import('../app/pro/_lib/liquidados.js');
  const mas = [...filas, pick({ clave: 'e', mercado: 'Rebotes', linea: '5+' }), pick({ clave: 'f', deporte: 'nhl' })]; const r = rendimiento(mas, { normalizar });
  assert.equal(r.cantidad, 6); assert.equal(r.paginas, 1); assert.deepEqual(r.jugadores.map((j) => [j.deporte, j.quien, j.aciertos, j.fallos]), [['futbol', 'Equipo B', 0, 1], ['nba', 'Jugador Uno', 3, 1], ['nhl', 'Jugador Uno', 1, 0]]);
  assert.deepEqual(r.jugadores[1].mercados.map((m) => [m.mercado, m.aciertos, m.fallos, m.picks.map((p) => `${p.linea} ${p.estado}`)]), [['Puntos', 2, 1, ['10+ acierto', '10+ fallo', '10+ acierto']], ['Rebotes', 1, 0, ['5+ acierto']]]);
  assert.deepEqual([rendimiento(mas, { normalizar, porPagina: 2, pagina: 2 }).jugadores.map((j) => j.deporte), rendimiento(mas, { normalizar, porPagina: 2 }).paginas], [['nhl'], 2]);
});

test('los O/U llevan su propio rendimiento y salen en el mercado del jugador, cumplidos o fallados', async () => {
  const { conSuOU, rendimiento } = await import('../app/pro/_lib/liquidados.js'); const { estadoOU, textoOU } = await import('../app/pro/textos.js');
  const fila = { ou: 'O', ou_linea: '15.5', ou_cuota: '1.87', estado: 'fallo', valor_real: 17 }; assert.equal(textoOU(fila), 'O:15.5'); assert.equal(textoOU({ ou: null }), null);
  const ambos = { mercado: 'ambos', ou: 'O', ou_linea: '99.5', estado: 'acierto' }; assert.deepEqual([textoOU(ambos), textoOU({ ...ambos, ou: 'U', ou_linea: '109.5' })], ['O:100', 'U:110']); assert.deepEqual([100, 99].map((valor_real) => estadoOU({ ...ambos, valor_real })), ['acierto', 'fallo']);
  assert.deepEqual([fila, { ...fila, ou: 'U' }, { ...fila, valor_real: 15 }, { ...fila, ou: 'U', valor_real: 15 }, { ...fila, estado: 'activa' }, { ...fila, estado: 'anulada' }, { ...fila, valor_real: null }, { ...fila, ou: null }].map(estadoOU), ['acierto', 'fallo', 'fallo', 'acierto', null, null, null, null]);
  assert.deepEqual(['acierto', 'fallo', 'anulada', null].map((ou_estado) => estadoOU({ ou: 'U', ou_linea: 1.5, estado: 'acierto', ou_estado })), ['acierto', 'fallo', null, null]);
  const l = conSuOU(fila, pick({ estado: 'fallo', linea: '20+' })); assert.deepEqual(l.map((p) => [p.linea, p.estado, !!p.ou]), [['20+', 'fallo', false], ['O:15.5', 'acierto', true]]);
  assert.deepEqual(conSuOU(fila, pick({ deporte: 'ncaab', cuota: null })).map((p) => p.linea), ['O:15.5']); assert.equal(conSuOU({ ou: null, estado: 'acierto' }, pick({ deporte: 'ncaab', cuota: null })).length, 0);
  const r = rendimiento(l, { normalizar }); assert.deepEqual([r.total.aciertos, r.total.fallos, r.ou.total.aciertos, r.ou.total.fallos], [0, 1, 1, 0]); assert.deepEqual([r.mercados.length, r.ou.mercados.length, r.ou.curva.length], [1, 1, 1]);
  assert.equal(r.jugadores.length, 1); assert.deepEqual(r.jugadores[0].mercados.map((m) => [m.mercado, m.aciertos, m.fallos, m.ou.aciertos, m.ou.fallos, m.picks.map((p) => p.linea)]), [['Puntos', 0, 1, 1, 0, ['20+', 'O:15.5']]]);
});
