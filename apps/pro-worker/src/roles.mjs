// El fuerte de cada jugador es la función de su puesto, no lo que más hace. Se guarda en jugador_rol y se rehace cada hora con los partidos nuevos.
import { q } from './db.mjs';
import { TEMPORADA, TEMPORADA_NCAAB } from './config.mjs';

// Media de una lista ordenada por debajo de un valor: 0 el que menos, 1 el que más.
const porDebajo = (orden, v) => { let a = 0; let b = orden.length; while (a < b) { const m = (a + b) >> 1; if (orden[m] < v) a = m + 1; else b = m; } return orden.length ? a / orden.length : 0; };

// Estrella, titular habitual o suplente, y cuánto rinde frente a los titulares habituales con los que se compara (peso: 0 el que menos, 1 el que más).
// jugadores: [{ id, n, inicios, valor, clase }]: partidos, parte de sus últimos 10 en los que fue titular, lo que rinde por partido y con quién se compara. Estrella: titular habitual entre el 25 % que más rinde.
export const CORTE_ESTRELLA = 0.75;
export function niveles(jugadores, minimo = 5) {
  const orden = new Map(); const habitual = (j) => j.inicios >= 0.5; const vale = (j) => j.n >= minimo && Number.isFinite(j.valor);
  for (const j of jugadores) if (habitual(j) && vale(j)) (orden.get(j.clase) || orden.set(j.clase, []).get(j.clase)).push(j.valor);
  for (const l of orden.values()) l.sort((a, b) => a - b);
  return new Map(jugadores.map((j) => { const peso = Number.isFinite(j.valor) ? porDebajo(orden.get(j.clase) ?? [], j.valor) : 0; return [j.id, { nivel: !habitual(j) ? 3 : vale(j) && peso >= CORTE_ESTRELLA ? 1 : 2, peso }]; }));
}

// Los minutos que juega cada uno por partido, de los partidos de esta temporada en los que ha jugado. En fútbol americano no los publica nadie y en béisbol no hay.
export const minutosDe = (rows) => new Map(rows.filter((x) => x.minutos != null).map((x) => [x.id, x.minutos]));

// La función de cada puesto. Baloncesto: base y exterior reparten el balón; escolta y alero anotan; ala-pívot, ala y pívot rebotean (la NCAA solo publica exterior, G, ala, F, y pívot, C). Hockey: el centro reparte, el extremo marca, el defensa bloquea y el portero para.
// Fútbol americano: el quarterback pasa, el corredor corre, el receptor y el ala cerrada reciben, la defensa placa y el pateador patea. Béisbol: el lanzador poncha y los demás batean. Fútbol: el portero para, el defensa roba, el medio crea juego y el delantero marca.
const puestos = (o) => Object.fromEntries(Object.entries(o).flatMap(([fuerte, l]) => l.split(' ').map((x) => [x, fuerte])));
const cancha = puestos({ ast: 'PG G', pts: 'SG SF', reb: 'PF F C' }); const campo = puestos({ pases: 'QB', acarreos: 'RB FB', recepciones: 'WR TE', asistidas: 'LB ILB OLB MLB CB S FS SS DB DE EDGE DT DL NT', pie: 'PK K' });
const beisbol = puestos({ p_ponches: 'P SP RP CP', hits: 'B C 1B 2B 3B SS IF LF CF RF OF DH UT' });
export const FUERTE_PUESTO = { nba: cancha, ncaab: cancha, nfl: campo, ncaaf: campo, nhl: puestos({ asist: 'C', goles: 'LW RW W F', bloqueos: 'D', paradas: 'G' }), mlb: beisbol, ncaabe: beisbol, futbol: puestos({ paradas: 'G', robo: 'D', crear: 'M', gol: 'F' }) };
// rows: [{ id, posicion }] → Map id → fuerte.
const fuertes = (deporte, rows) => new Map(rows.flatMap((x) => (FUERTE_PUESTO[deporte][x.posicion] ? [[x.id, FUERTE_PUESTO[deporte][x.posicion]]] : [])));

async function baloncesto(deporte) {
  const pre = deporte === 'ncaab' ? 'ncaab_' : '';
  const { rows } = await q(`WITH x AS (SELECT jp.*, row_number() OVER (PARTITION BY jp.jugador_id ORDER BY p.inicio DESC) AS i
      FROM ${pre}jugador_partido jp JOIN ${pre}partidos p ON p.id = jp.partido_id AND p.estado = 'final' AND p.temporada = $1 WHERE jp.jugo AND jp.minutos > 0)
    SELECT x.jugador_id AS id, r.posicion, COUNT(*)::float8 AS n, AVG(x.minutos)::float8 AS minutos,
      AVG(x.titular::int) FILTER (WHERE x.i <= 10)::float8 AS inicios, AVG(x.pts + x.reb + x.ast + x.stl + x.blk)::float8 AS valor FROM x LEFT JOIN jugador_rol r ON r.deporte = $2 AND r.jugador_id = x.jugador_id GROUP BY x.jugador_id, r.posicion`, [deporte === 'ncaab' ? TEMPORADA_NCAAB : TEMPORADA, deporte]);
  return { roles: fuertes(deporte, rows), niveles: niveles(rows), minutos: minutosDe(rows) };
}

// Con quién se compara cada uno y lo que rinde por partido. En hockey no se publica quién es titular: lo son los 6 delanteros y los 4 defensas con más minutos en pista de su equipo, y el portero que juega la mitad de los partidos.
const v = (k) => `COALESCE((jp.stats->>'${k}')::numeric, 0)`;
const NIVEL_ESPN = {
  nhl: {
    clase: "CASE WHEN jp.stats ? 'porteria' THEN 'G' WHEN r.posicion = 'D' THEN 'D' ELSE 'F' END",
    valor: `CASE WHEN jp.stats ? 'porteria' THEN ${v('paradas')} / NULLIF(${v('paradas')} + ${v('encajados')}, 0) ELSE ${v('goles')} + ${v('asist')} + 0.1 * (${v('tiros')} + ${v('bloqueos')}) END`,
  },
  mlb: {
    clase: "CASE WHEN jp.stats ? 'outs' AND NOT jp.stats ? 'turnos' THEN 'P' ELSE 'B' END",
    valor: `CASE WHEN jp.stats ? 'outs' AND NOT jp.stats ? 'turnos' THEN ${v('outs')} + ${v('p_ponches')} - ${v('p_hits')} - ${v('p_bases')} - 2 * ${v('p_carreras')} ELSE ${v('hits')} + ${v('dobles')} + 2 * ${v('triples')} + 3 * ${v('jonrones')} + ${v('bases')} + ${v('carreras')} + ${v('impulsadas')} END`,
  },
  americano: {
    clase: "CASE WHEN r.posicion = 'QB' THEN 'QB' WHEN r.posicion IN ('RB', 'FB') THEN 'RB' WHEN r.posicion = 'WR' THEN 'WR' WHEN r.posicion = 'TE' THEN 'TE' WHEN jp.stats ? 'pateador' THEN 'K' ELSE 'DEF' END",
    valor: `CASE WHEN r.posicion = 'QB' THEN ${v('completados')} - 3 * ${v('interceptados')} + ${v('acarreos')} + 6 * ${v('tds')} WHEN jp.stats ? 'pateador' THEN ${v('puntos_pie')} WHEN r.posicion IN ('RB', 'FB', 'WR', 'TE') THEN ${v('acarreos')} + 2 * ${v('recepciones')} + 6 * ${v('tds')} ELSE ${v('asistidas')} + 4 * ${v('capturas')} + 5 * ${v('intercepciones')} END`,
  },
};
async function espn(deporte) {
  const nhl = deporte === 'nhl'; const beis = ['mlb', 'ncaabe'].includes(deporte); const { clase, valor } = NIVEL_ESPN[deporte] ?? NIVEL_ESPN[beis ? 'mlb' : 'americano'];
  const { rows } = await q(`WITH b AS (SELECT jp.partido_id, jp.equipo_id, jp.jugador_id, jp.titular, r.posicion, (jp.stats->>'pista')::numeric AS pista, COALESCE(jp.stats->>'pista', jp.stats->>'porteria')::numeric AS minutos, ${clase} AS clase, ${valor} AS valor, p.inicio
      FROM dep_jugador_partido jp JOIN dep_partidos p ON p.deporte = jp.deporte AND p.id = jp.partido_id AND p.estado = 'final' LEFT JOIN jugador_rol r ON r.deporte = jp.deporte AND r.jugador_id = jp.jugador_id
      WHERE jp.deporte = $1 AND p.temporada = (SELECT MAX(temporada) FROM dep_partidos WHERE deporte = $1 AND estado = 'final')),
    x AS (SELECT *, row_number() OVER (PARTITION BY jugador_id ORDER BY inicio DESC) AS i, rank() OVER (PARTITION BY partido_id, equipo_id, clase ORDER BY pista DESC NULLS LAST) AS puesto FROM b),
    e AS (SELECT equipo_id, COUNT(DISTINCT partido_id) AS partidos FROM b GROUP BY equipo_id)
    SELECT x.jugador_id AS id, COUNT(*)::float8 AS n, mode() WITHIN GROUP (ORDER BY x.clase) AS clase, MAX(x.posicion) AS posicion, AVG(x.valor)::float8 AS valor, AVG(x.minutos)::float8 AS minutos,
      ${nhl ? "CASE WHEN mode() WITHIN GROUP (ORDER BY x.clase) = 'G' THEN COUNT(*)::float8 / MAX(e.partidos) ELSE AVG((x.puesto <= CASE WHEN x.clase = 'D' THEN 4 ELSE 6 END)::int) FILTER (WHERE x.i <= 10) END" : 'AVG(x.titular::int) FILTER (WHERE x.i <= 10)'}::float8 AS inicios
    FROM x JOIN e USING (equipo_id) GROUP BY x.jugador_id`, [deporte]);
  // Sin posición publicada, el portero, el pateador, el lanzador y el bateador se saben por lo que hacen.
  return { roles: fuertes(deporte, rows.map((x) => ({ id: x.id, posicion: x.posicion ?? (['G', 'K', 'P', 'B'].includes(x.clase) ? x.clase : null) }))), niveles: niveles(rows, nhl || beis ? 5 : 3), minutos: minutosDe(rows) };
}
// Fútbol: la posición es la que más ha ocupado en la temporada en curso de cada competición.
async function futbol() {
  const { rows } = await q(`WITH actual AS (SELECT competicion_id, MAX(temporada) AS temporada FROM fut_partidos WHERE estado = 'final' GROUP BY competicion_id),
    x AS (SELECT jp.*, p.competicion_id, row_number() OVER (PARTITION BY jp.jugador_id ORDER BY p.inicio DESC) AS i FROM fut_jugador_partido jp JOIN fut_partidos p ON p.id = jp.partido_id AND p.estado = 'final'
      JOIN actual a ON a.competicion_id = p.competicion_id AND a.temporada = p.temporada WHERE jp.minutos > 0)
    SELECT x.jugador_id AS id, mode() WITHIN GROUP (ORDER BY x.posicion) AS posicion,
      mode() WITHIN GROUP (ORDER BY x.competicion_id) AS clase, COUNT(x.nota)::float8 AS notas, (SUM(x.nota * x.minutos) / NULLIF(SUM(x.minutos) FILTER (WHERE x.nota IS NOT NULL), 0))::float8 AS media_nota, AVG(x.titular::int) FILTER (WHERE x.i <= 10)::float8 AS inicios, AVG(x.minutos)::float8 AS minutos
    FROM x GROUP BY x.jugador_id`);
  // Lo que rinde: la nota media que le ponen en cada partido, comparada con la de los titulares de su competición.
  return { niveles: niveles(rows.map((x) => ({ id: x.id, n: x.notas, clase: x.clase, inicios: x.inicios ?? 0, valor: x.media_nota ?? undefined }))), roles: fuertes('futbol', rows), minutos: minutosDe(rows), posiciones: new Map(rows.filter((x) => x.posicion).map((x) => [x.id, x.posicion])) };
}

export const DEPORTES_ROL = ['nba', 'ncaab', 'nhl', 'nfl', 'ncaaf', 'mlb', 'ncaabe', 'futbol'];
export const calcularRoles = (deporte) => (deporte === 'futbol' ? futbol() : ['nba', 'ncaab'].includes(deporte) ? baloncesto(deporte) : espn(deporte));
// Guarda los fuertes, los niveles y los minutos por partido de un deporte (y en fútbol las posiciones; en los demás las ponen las plantillas). Devuelve cuántos han cambiado.
export async function guardarRoles(deporte) {
  const { roles, posiciones, minutos, niveles: niv } = await calcularRoles(deporte); const ids = [...new Set([...roles.keys(), ...niv.keys(), ...(posiciones?.keys() ?? [])])]; if (!ids.length) return 0;
  return (await q(`INSERT INTO jugador_rol AS r (deporte, jugador_id, rol, posicion, nivel, peso, minutos) SELECT $1, * FROM unnest($2::int[], $3::text[], $4::text[], $5::smallint[], $6::real[], $7::real[])
    ON CONFLICT (deporte, jugador_id) DO UPDATE SET rol = EXCLUDED.rol, posicion = COALESCE(EXCLUDED.posicion, r.posicion), nivel = EXCLUDED.nivel, peso = EXCLUDED.peso, minutos = EXCLUDED.minutos
      WHERE (r.rol, r.posicion, r.nivel, r.peso, r.minutos) IS DISTINCT FROM (EXCLUDED.rol, COALESCE(EXCLUDED.posicion, r.posicion), EXCLUDED.nivel, EXCLUDED.peso, EXCLUDED.minutos)`,
  [deporte, ids, ids.map((i) => roles.get(i) ?? null), ids.map((i) => posiciones?.get(i) ?? null), ids.map((i) => niv.get(i)?.nivel ?? null), ids.map((i) => niv.get(i)?.peso ?? null), ids.map((i) => minutos.get(i) ?? null)])).rowCount;
}
