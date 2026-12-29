// El directo rápido del fútbol (apps/pro-worker/src/futbol-rapido.mjs): lo último de PAF y de 365Scores de los partidos en juego. Si no se puede leer, se enseña lo de ESPN.
export async function rapidosDe(db, partidos) {
  const ids = partidos.filter((p) => p.estado === 'en_juego').map((p) => p.id); if (!ids.length) return [];
  try { return (await db.query('SELECT partido_id, datos FROM fut_rapido WHERE partido_id = ANY($1)', [ids])).rows; } catch { return []; }
}
