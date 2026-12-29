// Los partidos favoritos se guardan solo hasta que terminan. usuarios: la base de usuarios; q: consulta a la de los partidos.
import { DEPORTES_ESPN } from './espn-deportes.mjs';

const TABLAS = { nba: 'partidos', ncaab: 'ncaab_partidos', futbol: 'fut_partidos' };

// Los favoritos de partidos ya terminados: [{ deporte, ids }].
export async function favoritosTerminados(usuarios, q) {
  const { rows } = await usuarios.query('SELECT deporte, array_agg(DISTINCT partido_id::float8) AS ids FROM pro_favoritos GROUP BY deporte'); const r = [];
  for (const { deporte, ids } of rows) {
    const espn = !!DEPORTES_ESPN[deporte]; const tabla = espn ? 'dep_partidos' : TABLAS[deporte]; if (!tabla) continue;
    const suyos = (await q(`SELECT id FROM ${tabla} WHERE estado = 'final' AND id = ANY($1)${espn ? ' AND deporte = $2' : ''}`, espn ? [ids, deporte] : [ids])).rows.map((p) => Number(p.id)); if (suyos.length) r.push({ deporte, ids: suyos });
  }
  return r;
}
// Los quita de todos los usuarios. Devuelve cuántos eran.
export async function quitarFavoritos(usuarios, lista) {
  let n = 0; for (const { deporte, ids } of lista) n += (await usuarios.query('DELETE FROM pro_favoritos WHERE deporte = $1 AND partido_id = ANY($2)', [deporte, ids])).rowCount; return n;
}
