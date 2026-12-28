// Fútbol: quién no juega en los partidos de las competiciones que salen de ESPN, que no publica lista de lesionados. Sale de tres sitios:
// 1) Sanciones: las tarjetas de su último partido en esa competición. 2) Lesionados de los equipos de la Premier: la lista oficial de la liga (Fantasy Premier League). 3) La alineación oficial, cerca de una hora antes (futbol-espn.mjs): manda sobre lo demás.
// Quien lleva tres partidos seguidos sin jugar también cuenta como baja (bajas.mjs). Se guarda en fut_bajas, como la lista de las demás competiciones (futbol-hoy.mjs).
import { q } from './db.mjs';
import { getJson } from './http.mjs';
import { DE_ESPN } from './futbol-competiciones.mjs';
import { enlazarJugadores, parecido } from './futbol-enlace.mjs';

// Cada cuántas amarillas se pierde el partido siguiente. Solo donde se ha comprobado con los partidos de esta temporada que pasa más del 70 % de las veces. hasta: en Inglaterra las cinco primeras solo cuentan en los 19 primeros partidos.
const PREMIER = 39; const AMARILLAS = { [PREMIER]: { cada: 5, hasta: 19 }, 40: { cada: 5, hasta: 19 }, 140: { cada: 5 }, 135: { cada: 5 }, 78: { cada: 5 }, 71: { cada: 3 }, 13: { cada: 3 } };
// Si un jugador se pierde el partido siguiente. comp: la competición; roja y amarilla: las de su último partido; van: las amarillas que lleva en ella (sin contar las que acabaron en roja); jugados: los partidos de su equipo.
export function sancionado(comp, { roja, amarilla, van, jugados }) { if (roja) return 'Sancionado por roja'; const r = AMARILLAS[comp]; return r && amarilla && van > 0 && van % r.cada === 0 && !(r.hasta && van === r.cada && jugados > r.hasta) ? `Sancionado por ${van} amarillas` : null; }

// El día en que se le espera, si lo dice el aviso ("Expected back 30 Dec", "Suspended until 2 Jan"): AAAA-MM-DD, el más cercano a hoy.
const MESES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export function diaDe(aviso, hoy = new Date()) { const [, d, m] = String(aviso ?? '').match(/(?:Expected back|until) (\d{1,2}) ([A-Za-z]{3})/) ?? []; const mes = MESES.indexOf(m?.toLowerCase()); if (mes < 0) return null; const l = [-1, 0, 1].map((a) => Date.UTC(hoy.getUTCFullYear() + a, mes, Number(d))); return new Date(l.reduce((a, b) => (Math.abs(b - hoy) < Math.abs(a - hoy) ? b : a))).toISOString().slice(0, 10); }
// La lista de la Premier → [{ id, nombre, corto, club, fuera, soloLiga, vuelve, motivo }], todos los jugadores. fuera: true no juega, false es duda, null está bien. soloLiga: la sanción solo vale en la Premier.
export const lesionadosPremier = (r) => (r?.elements ?? []).map((e) => { const p = e.chance_of_playing_next_round; const mal = e.status !== 'a'; return { id: e.id, nombre: `${e.first_name} ${e.second_name}`, corto: e.web_name, club: e.team, fuera: !mal ? null : p === null || p === undefined || e.status !== 'd' ? e.status !== 'd' : p <= 25, soloLiga: e.status === 's', vuelve: diaDe(e.news), motivo: e.news || null }; });
// Qué equipo nuestro es cada club de la lista: aquel con el que comparte más jugadores (cinco o más). suyos: [{ id, nombre, equipo_id }]. Map club → equipo.
export function clubesPremier(lista, suyos) {
  const nombres = Map.groupBy(suyos, (j) => j.equipo_id); const r = new Map();
  for (const [club, l] of Map.groupBy(lista, (j) => j.club)) { const [mejor] = [...nombres].map(([e, js]) => [e, l.filter((x) => js.some((j) => parecido(x.nombre, j.nombre) === 1 || parecido(j.nombre, x.nombre) === 1)).length]).sort((a, b) => b[1] - a[1]); if (mejor?.[1] >= 5) r.set(club, mejor[0]); } return r;
}
// Los de la lista con aviso, con nuestro número: [{ jugador, equipo, fuera, soloLiga, vuelve, motivo }]. Por el nombre completo y, si no, por el corto; sin una pareja clara no se cuenta.
export function avisosPremier(lista, suyos) {
  const clubes = clubesPremier(lista, suyos); const con = lista.filter((j) => j.fuera !== null && clubes.has(j.club)); const de = (k, l) => enlazarJugadores(l.map((j) => ({ id: j.id, nombre: j[k], equipo: clubes.get(j.club) })), suyos); const uno = de('nombre', con); const dos = de('corto', con.filter((j) => !uno.has(j.id))); const usados = new Set(uno.values());
  return con.flatMap((j) => { const jugador = uno.get(j.id) ?? (usados.has(dos.get(j.id)) ? undefined : dos.get(j.id)); return jugador === undefined ? [] : [{ jugador, equipo: clubes.get(j.club), fuera: j.fuera, soloLiga: j.soloLiga, vuelve: j.vuelve, motivo: j.motivo }]; });
}
const HORA = 3600000; let premier = { t: 0, lista: [] };
async function listaPremier() { if (Date.now() - premier.t > HORA * 0.9) premier = { t: Date.now(), lista: lesionadosPremier(await getJson('https://fantasy.premierleague.com/api/bootstrap-static/')) }; return premier.lista; }

// Las bajas de unos partidos por jugar. Devuelve { cambian: Set de los partidos en los que ha cambiado algo, error }. Si falla la lista de la Premier, se quedan las que había de ella.
export async function bajasEspn(ids) {
  const { rows: partidos } = await q(`SELECT id, competicion_id AS comp, temporada, local_id, visitante_id, to_char(inicio AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS dia,
      ARRAY(SELECT e FROM unnest(ARRAY[p.local_id, p.visitante_id]) AS e WHERE NOT EXISTS (SELECT 1 FROM fut_partidos z WHERE z.competicion_id = p.competicion_id AND z.estado IN ('programado', 'en_juego') AND z.inicio < p.inicio AND z.inicio > now() - interval '1 day' AND e IN (z.local_id, z.visitante_id))) AS siguiente
    FROM fut_partidos p WHERE id = ANY($1) AND competicion_id = ANY($2) AND estado = 'programado'`, [ids, [...DE_ESPN]]); if (!partidos.length) return { cambian: new Set(), error: null };
  const equipos = [...new Set(partidos.flatMap((p) => [p.local_id, p.visitante_id]))];
  // siguiente: los equipos para los que este es su próximo partido en la competición, que es el que se pierde el sancionado. De cada jugador que jugó el último partido de su equipo en cada competición: las tarjetas de ese día y las que lleva.
  const { rows: tarjetas } = await q(`WITH t AS (SELECT p.id, p.competicion_id AS comp, p.temporada, e.equipo, row_number() OVER w AS desde, count(*) OVER (PARTITION BY p.competicion_id, p.temporada, e.equipo)::int AS jugados FROM fut_partidos p, LATERAL (VALUES (p.local_id), (p.visitante_id)) AS e(equipo)
        WHERE p.estado = 'final' AND e.equipo = ANY($1) AND p.competicion_id = ANY($2) AND p.jugadores_ok WINDOW w AS (PARTITION BY p.competicion_id, p.temporada, e.equipo ORDER BY p.inicio DESC, p.id DESC))
      SELECT t.comp, t.temporada, t.equipo, t.jugados, jp.jugador_id AS jugador, bool_or(t.desde = 1 AND jp.rojas > 0) AS roja, bool_or(t.desde = 1 AND jp.amarillas > 0 AND COALESCE(jp.rojas, 0) = 0) AS amarilla, sum(CASE WHEN jp.rojas > 0 THEN 0 ELSE LEAST(jp.amarillas, 1) END)::int AS van
      FROM t JOIN fut_jugador_partido jp ON jp.partido_id = t.id AND jp.equipo_id = t.equipo GROUP BY 1, 2, 3, 4, 5 HAVING bool_or(t.desde = 1 AND (jp.rojas > 0 OR jp.amarillas > 0))`, [equipos, [...new Set(partidos.map((p) => p.comp))]]);
  let avisos = []; let error = null; const { rows: suyos } = await q(`SELECT DISTINCT j.id, j.nombre, x.equipo_id FROM (SELECT jp.jugador_id, jp.equipo_id FROM fut_jugador_partido jp JOIN fut_partidos p ON p.id = jp.partido_id WHERE p.inicio > now() - interval '150 days' UNION SELECT jugador_id, equipo_id FROM fut_plantillas) x JOIN fut_jugadores j ON j.id = x.jugador_id
    WHERE x.equipo_id IN (SELECT l.local_id FROM fut_partidos l WHERE l.competicion_id = $1 AND l.temporada = (SELECT max(temporada) FROM fut_partidos WHERE competicion_id = $1))`, [PREMIER]);
  if (suyos.some((j) => equipos.includes(j.equipo_id))) try { avisos = avisosPremier(await listaPremier(), suyos); } catch (e) { error = `lista de la Premier: ${e.message}`; }
  const filas = partidos.flatMap((p) => {
    const m = new Map(); const es = [p.local_id, p.visitante_id]; for (const a of avisos) if (es.includes(a.equipo) && !(a.soloLiga && p.comp !== PREMIER)) m.set(a.jugador, { partido: p.id, jugador: a.jugador, equipo: a.equipo, fuera: a.fuera && !(a.vuelve && a.vuelve <= p.dia), motivo: a.motivo, dia: p.dia }); // desde el día en que se le espera, es duda
    for (const t of tarjetas) if (t.comp === p.comp && t.temporada === p.temporada && p.siguiente.includes(t.equipo)) { const motivo = sancionado(p.comp, t); if (motivo) m.set(t.jugador, { partido: p.id, jugador: t.jugador, equipo: t.equipo, fuera: true, motivo, dia: p.dia }); } return [...m.values()];
  });
  const { rows } = await q(`WITH x AS (SELECT * FROM jsonb_to_recordset($2::jsonb) AS x(partido int, jugador int, equipo int, fuera boolean, motivo text, dia date)),
      quita AS (DELETE FROM fut_bajas b WHERE b.partido_id = ANY($1) AND NOT $3 AND NOT EXISTS (SELECT 1 FROM x WHERE x.partido = b.partido_id AND x.jugador = b.jugador_id) RETURNING partido_id),
      pone AS (INSERT INTO fut_bajas AS b (partido_id, jugador_id, equipo_id, fuera, motivo, fecha) SELECT partido, jugador, equipo, fuera, motivo, dia FROM x ON CONFLICT (partido_id, jugador_id) DO UPDATE SET fuera = EXCLUDED.fuera, motivo = EXCLUDED.motivo, equipo_id = EXCLUDED.equipo_id, fecha = EXCLUDED.fecha WHERE b.fuera <> EXCLUDED.fuera RETURNING partido_id)
    SELECT partido_id FROM quita UNION SELECT partido_id FROM pone`, [partidos.map((p) => p.id), JSON.stringify(filas), error !== null]);
  return { cambian: new Set(rows.map((r) => r.partido_id)), error };
}
