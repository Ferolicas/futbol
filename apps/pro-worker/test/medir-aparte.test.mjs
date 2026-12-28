// Las mediciones, de una en una.
import assert from 'node:assert/strict';
import test from 'node:test';

process.env.PRO_DATABASE_URL ||= 'postgres://x@127.0.0.1/x';
const { enFila } = await import('../src/medir-aparte.mjs'); const { buscadorJugadores, buscarJugador } = await import('../src/espn-deportes.mjs');

test('mediciones: nunca dos a la vez, y si una falla siguen las demás', async () => {
  let dentro = 0; let maximo = 0; const uno = (x, falla) => enFila(async () => { dentro++; maximo = Math.max(maximo, dentro); await new Promise((r) => setTimeout(r, 5)); dentro--; if (falla) throw new Error(x); return x; });
  const r = await Promise.allSettled([uno('a'), uno('b', true), uno('c')]); assert.equal(maximo, 1); assert.deepEqual(r.map((x) => x.value ?? x.reason.message), ['a', 'b', 'c']);
});
test('jugadores: buscar entre miles da lo mismo que repasarlos todos', () => {
  const l = ['Fernando Tatis Jr.', 'José Ramírez', 'Elly De La Cruz', 'Cameron Ward', 'Luis García', 'Luis Garcia'].map((nombre, id) => ({ id, nombre })); const de = buscadorJugadores(l);
  for (const [n, id] of [['Fernando Tatis', 0], ['Jose Ramirez', 1], ['Elly DeLaCruz', 2], ['Cam Ward', 3], ['Luis Garcia', undefined], ['Nadie Así', undefined]]) { assert.equal(de(n)?.id, id, n); assert.equal(buscarJugador(n, l)?.id, id, n); }
});
