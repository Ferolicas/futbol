const test = require('node:test');
const assert = require('node:assert/strict');

test('en directo solo cambian los partidos que han cambiado', async () => {
  const { juntar } = await import('../app/pro/directo.js');
  const dia = { deporte: 'nba', fecha: '2026-12-27', partidos: [{ id: 1, puntos: 0 }, { id: 2, puntos: 5 }], recomendaciones: [{ id: 10, partido_id: 1, real: 0 }, { id: 20, partido_id: 2, real: 4 }], jugadores: [], resumen: [{ mercado: 'pts' }], generado: 'a' };
  const r = juntar(dia, { partidos: [{ id: 1, puntos: 9 }, { id: 3, puntos: 1 }], recomendaciones: [{ id: 10, partido_id: 1, real: 7 }, { id: 30, partido_id: 3, real: 1 }], jugadores: [{ jugador_id: 5, partido_id: 1 }], resumen: [], generado: 'b' });
  assert.deepEqual(r.partidos, [{ id: 1, puntos: 9, version: 'b' }, { id: 2, puntos: 5 }]); assert.deepEqual(r.recomendaciones, [{ id: 20, partido_id: 2, real: 4 }, { id: 10, partido_id: 1, real: 7 }]);
  assert.deepEqual(r.jugadores, [{ jugador_id: 5, partido_id: 1 }]); assert.deepEqual(r.resumen, [{ mercado: 'pts' }]); assert.equal(r.fecha, '2026-12-27'); assert.equal(dia.partidos[0].puntos, 0);
});

test('el reloj corre con segundos y con la hora del servidor', async () => {
  const { horaServidor, minutoSegundo, ponerHora } = await import('../app/pro/directo.js'); const cero = '2026-12-27T16:30:27Z'; const en = (h) => minutoSegundo(cero, Date.parse(`2026-12-27T${h}Z`));
  assert.equal(en('16:30:27'), '00:00'); assert.equal(en('16:39:25'), '08:58'); assert.equal(en('17:18:05'), '47:38'); assert.equal(en('18:15:30'), '105:03'); assert.equal(en('16:30:00'), '00:00');
  ponerHora('2026-12-27T16:00:00Z', Date.parse('2026-12-27T15:00:00Z')); assert.equal(horaServidor(0), 3600000); ponerHora('2026-12-27T16:00:00Z', Date.parse('2026-12-27T15:00:01Z')); assert.equal(horaServidor(0), 3600000, 'una respuesta más lenta no lo atrasa');
});
