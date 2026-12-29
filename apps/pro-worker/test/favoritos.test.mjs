import assert from 'node:assert/strict';
import test from 'node:test';
import { favoritosTerminados, quitarFavoritos } from '../src/favoritos.mjs';

// Dos bases de mentira: la de usuarios, con sus favoritos, y la de partidos, con el estado de cada uno.
function bases(favoritos, estados) {
  const usuarios = { async query(sql, v) {
    if (sql.startsWith('SELECT')) { const de = {}; for (const f of favoritos) (de[f.deporte] ??= new Set()).add(f.id); return { rows: Object.entries(de).map(([deporte, ids]) => ({ deporte, ids: [...ids] })) }; }
    assert.match(sql, /^DELETE FROM pro_favoritos WHERE deporte = \$1 AND partido_id = ANY\(\$2\)$/); const antes = favoritos.length;
    for (let i = favoritos.length - 1; i >= 0; i--) if (favoritos[i].deporte === v[0] && v[1].includes(favoritos[i].id)) favoritos.splice(i, 1); return { rowCount: antes - favoritos.length };
  } };
  const q = async (sql, [ids, deporte]) => { const tabla = sql.match(/FROM (\w+)/)[1]; assert.match(sql, /estado = 'final'/); return { rows: ids.filter((id) => estados[`${tabla}${deporte ? `/${deporte}` : ''}:${id}`] === 'final').map((id) => ({ id: String(id) })) }; };
  return { usuarios, q };
}

test('al terminar un partido sale de los favoritos de todos; los demás se quedan', async () => {
  const favoritos = [['a', 'futbol', 1], ['b', 'futbol', 1], ['a', 'futbol', 2], ['a', 'futbol', 3], ['a', 'futbol', 4], ['a', 'nba', 1], ['a', 'ncaab', 9], ['a', 'nfl', 7], ['a', 'nhl', 7]].map(([u, deporte, id]) => ({ u, deporte, id }));
  const { usuarios, q } = bases(favoritos, { 'fut_partidos:1': 'final', 'fut_partidos:2': 'en_juego', 'fut_partidos:3': 'aplazado', 'partidos:1': 'programado', 'ncaab_partidos:9': 'final', 'dep_partidos/nfl:7': 'final', 'dep_partidos/nhl:7': 'en_juego' });
  const lista = await favoritosTerminados(usuarios, q); assert.deepEqual(lista, [{ deporte: 'futbol', ids: [1] }, { deporte: 'ncaab', ids: [9] }, { deporte: 'nfl', ids: [7] }]);
  assert.equal(await quitarFavoritos(usuarios, lista), 4); assert.deepEqual(favoritos.map((f) => `${f.u}:${f.deporte}:${f.id}`), ['a:futbol:2', 'a:futbol:3', 'a:futbol:4', 'a:nba:1', 'a:nhl:7']);
});

test('sin partidos terminados no se quita nada', async () => {
  const favoritos = [{ u: 'a', deporte: 'futbol', id: 2 }]; const { usuarios, q } = bases(favoritos, { 'fut_partidos:2': 'en_juego' });
  assert.equal(await quitarFavoritos(usuarios, await favoritosTerminados(usuarios, q)), 0); assert.equal(favoritos.length, 1);
});
