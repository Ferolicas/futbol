// Lo que se enseña en la tarjeta de cada partido: la posición y el balance de los dos equipos y el hándicap principal de la casa (en fútbol no, que no lleva cuotas). Solo para verlo: nunca entra en ningún cálculo.
import { q } from './db.mjs';
import { getJson } from './http.mjs';
import { DEPORTES_ESPN } from './espn-deportes.mjs';
import { handicapPrincipal } from './equipos-cuotas.mjs';
export { handicapPrincipal };
import { fApi, hayPresupuesto } from './futbol.mjs';
import { DE_ESPN } from './futbol-competiciones.mjs';
import { clasificacionEspn } from './futbol-espn.mjs';

const RUTA = { nba: 'basketball/nba', ncaab: 'basketball/mens-college-basketball' }; const ruta = (d) => RUTA[d] ?? DEPORTES_ESPN[d].web;
export const DEPORTES_TABLA = ['nba', 'ncaab', ...Object.keys(DEPORTES_ESPN)];

// ───────── hándicap principal (handicapPrincipal, equipos-cuotas.mjs) ─────────
// Bet365 manda; otra casa solo si Bet365 no lo ha dado.
export async function guardarHandicap(deporte, partidoId, linea, casa) {
  if (linea === null || !Number.isFinite(linea)) return;
  await q(`INSERT INTO partido_handicap AS h (deporte, partido_id, linea, casa) VALUES ($1,$2,$3,$4) ON CONFLICT (deporte, partido_id) DO UPDATE SET linea = EXCLUDED.linea, casa = EXCLUDED.casa
    WHERE (EXCLUDED.casa = 'bet365' OR h.casa <> 'bet365') AND (h.linea, h.casa) IS DISTINCT FROM (EXCLUDED.linea, EXCLUDED.casa)`, [deporte, partidoId, linea, casa]);
}

// Baloncesto: las cuotas de API-Sports de cada casa ({ mercado: '3:Asian Handicap', seleccion, cuota }), en su orden. invertido: la casa tiene al visitante como local.
export async function handicapBaloncesto(deporte, partidoId, casas, invertido = false) {
  for (const { fuente, filas } of casas) {
    const de = (id) => filas.filter((f) => f.mercado.startsWith(`${id}:`)); const gana = Object.fromEntries(de(2).map((f) => [f.seleccion.toLowerCase(), Number(f.cuota)]));
    const n = handicapPrincipal(de(3).filter((f) => (f.indice ?? 0) === 0).map((f) => ({ v: f.seleccion, o: f.cuota })), gana);
    if (n !== null) { await guardarHandicap(deporte, partidoId, invertido ? 0 - n : n, fuente); return; }
  }
}
// Fútbol americano: los mercados de Bet365 tal como llegan. 2: hándicap; 1: ganador.
export async function handicapAmericano(deporte, partidoId, bets, invertido = false) {
  const de = (id) => bets.find((b) => b.id === id)?.values ?? []; const gana = Object.fromEntries(de(1).map((x) => [String(x.value).toLowerCase(), Number(x.odd)]));
  const n = handicapPrincipal(de(2).map((x) => ({ v: x.value, o: x.odd })), gana); await guardarHandicap(deporte, partidoId, invertido && n !== null ? 0 - n : n, 'bet365');
}

// DraftKings, por ESPN, para los partidos de los próximos días que Bet365 todavía no tiene. En hockey y béisbol no viene en el calendario: se pide partido a partido.
export async function handicapsEspn(deporte) {
  const tabla = { nba: 'partidos', ncaab: 'ncaab_partidos' }[deporte] ?? 'dep_partidos'; const suyo = tabla === 'dep_partidos' ? 'p.deporte = $1' : '$1::text IS NOT NULL';
  const { rows } = await q(`SELECT p.id, to_char(p.inicio AT TIME ZONE 'America/New_York', 'YYYYMMDD') AS dia FROM ${tabla} p WHERE ${suyo} AND p.estado = 'programado' AND p.inicio BETWEEN now() AND now() + interval '3 days'
    AND NOT EXISTS (SELECT 1 FROM partido_handicap h WHERE h.deporte = $1 AND h.partido_id = p.id AND h.casa = 'bet365')`, [deporte]);
  const faltan = new Set(rows.map((r) => r.id)); if (!faltan.size) return;
  if (DEPORTES_ESPN[deporte]?.cuotasEspn) return; // llega con las demás cuotas, en cada análisis (espn.mjs)
  if (['nhl', 'mlb', 'ncaah'].includes(deporte)) {
    for (const id of faltan) { const o = await getJson(`https://sports.core.api.espn.com/v2/sports/${DEPORTES_ESPN[deporte].core}/events/${id}/competitions/${id}/odds?lang=en&region=us`, { permite404: true }); const x = (o?.items || []).find((i) => Number.isFinite(i.spread)); if (x) await guardarHandicap(deporte, id, x.spread, 'draftkings'); }
    return;
  }
  const grupo = { ncaab: '&groups=50', ncaaf: '&groups=80' }[deporte] ?? '';
  for (const dia of new Set(rows.map((r) => r.dia))) for (const ev of (await getJson(`https://site.web.api.espn.com/apis/site/v2/sports/${ruta(deporte)}/scoreboard?dates=${dia}&limit=400${grupo}`)).events || []) {
    const x = (ev.competitions?.[0]?.odds || []).find((o) => Number.isFinite(o?.spread)); if (x && faltan.has(Number(ev.id))) await guardarHandicap(deporte, Number(ev.id), x.spread, 'draftkings');
  }
}

// Partidos de las dos últimas semanas en adelante con cuotas de Bet365 guardadas y sin su hándicap.
export async function recuperarHandicaps() {
  for (const [deporte, pre] of [['nba', ''], ['ncaab', 'ncaab_']]) {
    const { rows } = await q(`SELECT p.id, ${pre ? 'p.odds_local_id IS DISTINCT FROM p.local_id AND p.odds_local_id IS NOT NULL' : 'false'} AS invertido, json_agg(json_build_object('mercado', c.mercado, 'seleccion', c.seleccion, 'cuota', c.cuota, 'indice', c.indice)) AS filas
      FROM ${pre}partidos p JOIN ${pre}cuotas c ON c.partido_id = p.id AND c.fuente = 'bet365' AND (c.mercado LIKE '3:%' OR c.mercado LIKE '2:%') WHERE p.inicio > now() - interval '14 days'
        AND NOT EXISTS (SELECT 1 FROM partido_handicap h WHERE h.deporte = $1 AND h.partido_id = p.id) GROUP BY p.id`, [deporte]);
    for (const r of rows) await handicapBaloncesto(deporte, r.id, [{ fuente: 'bet365', filas: r.filas }], r.invertido);
  }
}

// ───────── posición y balance ─────────
const GRUPO = { 'Eastern Conference': 'Este', 'Western Conference': 'Oeste', 'American League': 'Americana', 'National League': 'Nacional', 'American Football Conference': 'AFC', 'National Football Conference': 'NFC' };
// Clasificación de ESPN → [{ equipo_id, puesto, grupo, balance }]. puesto null cuando la liga no lo publica. Función pura.
export function filasTabla(r) {
  const filas = [];
  const ver = (n, grupo) => {
    for (const e of n.standings?.entries || []) {
      const s = (t) => e.stats?.find((x) => x.type === t)?.displayValue; const puesto = parseInt(s('playoffseed'), 10); const balance = String(s('total') ?? '').match(/^\d+(?:-\d+){1,2}/)?.[0];
      if (Number(e.team?.id) > 0 && balance) filas.push({ equipo_id: Number(e.team.id), puesto: puesto > 0 ? puesto : null, grupo, balance });
    }
    for (const c of n.children || []) ver(c, GRUPO[c.name] ?? c.shortName ?? c.abbreviation ?? c.name);
  };
  ver(r, null); return [...new Map(filas.map((f) => [f.equipo_id, f])).values()];
}
// Clasificación de API-Sports → las mismas filas; balance: ganados-empatados-perdidos. grupo solo si la competición tiene varios. Función pura.
export function filasTablaFutbol(standings) {
  return standings.flatMap((g) => g.map((e) => ({ equipo_id: e.team?.id, puesto: e.rank, grupo: standings.length > 1 ? e.group : null, balance: `${e.all?.win ?? 0}-${e.all?.draw ?? 0}-${e.all?.lose ?? 0}` }))).filter((f) => f.equipo_id && f.puesto);
}
async function guardarTabla(deporte, competicion, filas) {
  const u = [...new Map(filas.map((f) => [f.equipo_id, f])).values()]; if (!u.length) return;
  await q(`WITH n AS (SELECT * FROM unnest($3::int[], $4::int[], $5::text[], $6::text[]) AS t(equipo_id, puesto, grupo, balance)),
      fuera AS (DELETE FROM equipo_tabla WHERE deporte = $1 AND competicion_id = $2 AND equipo_id <> ALL($3::int[]))
    INSERT INTO equipo_tabla (deporte, competicion_id, equipo_id, puesto, grupo, balance) SELECT $1, $2, * FROM n
    ON CONFLICT (deporte, competicion_id, equipo_id) DO UPDATE SET puesto = EXCLUDED.puesto, grupo = EXCLUDED.grupo, balance = EXCLUDED.balance`, [deporte, competicion, u.map((f) => f.equipo_id), u.map((f) => f.puesto), u.map((f) => f.grupo), u.map((f) => f.balance)]);
}
// Béisbol universitario: ESPN solo da el balance de unos pocos equipos; sale de los resultados de la temporada, que están todos.
async function balances(deporte) {
  return (await q(`SELECT x.equipo AS equipo_id, NULL::int AS puesto, NULL::text AS grupo, concat_ws('-', sum((x.suyos > x.rival)::int), sum((x.suyos < x.rival)::int), NULLIF(sum((x.suyos = x.rival)::int), 0)) AS balance
    FROM dep_partidos p, LATERAL (VALUES (p.local_id, p.puntos_local, p.puntos_visitante), (p.visitante_id, p.puntos_visitante, p.puntos_local)) AS x(equipo, suyos, rival)
    WHERE p.deporte = $1 AND p.estado = 'final' AND x.suyos IS NOT NULL AND x.rival IS NOT NULL AND p.temporada = (SELECT max(temporada) FROM dep_partidos WHERE deporte = $1) GROUP BY 1`, [deporte])).rows;
}
export async function tablaEspn(deporte) { if (DEPORTES_ESPN[deporte]?.deFichero) { await guardarTabla(deporte, 0, await balances(deporte)); return; } await guardarTabla(deporte, 0, filasTabla(await getJson(`https://site.web.api.espn.com/apis/v2/sports/${ruta(deporte)}/standings`))); }
// Las competiciones con partidos cerca. Las que no tienen clasificación (eliminatorias) vuelven vacías.
export async function tablasFutbol() {
  const { rows } = await q(`SELECT competicion_id AS id, MAX(temporada) AS temporada FROM fut_partidos WHERE inicio BETWEEN now() - interval '7 days' AND now() + interval '7 days' GROUP BY competicion_id ORDER BY 1`); let n = 0; const mal = [];
  for (const c of rows.filter((x) => DE_ESPN.has(x.id))) try {
    const filas = await clasificacionEspn(c.id); if (!filas.length) continue; const de = new Map((await q('SELECT id, espn_id FROM fut_equipos WHERE espn_id = ANY($1)', [filas.map((f) => f.espn)])).rows.map((e) => [e.espn_id, e.id]));
    await guardarTabla('futbol', c.id, filas.filter((f) => de.has(f.espn)).map((f) => ({ ...f, equipo_id: de.get(f.espn) }))); n++;
  } catch (e) { mal.push(`${c.id}: ${e.message}`); }
  if (mal.length) throw new Error(mal.slice(0, 3).join(' | '));
  for (const c of rows.filter((x) => !DE_ESPN.has(x.id))) { if (!(await hayPresupuesto())) break; const s = (await fApi(`/standings?league=${c.id}&season=${c.temporada}`)).response?.[0]?.league?.standings; if (s?.length) { await guardarTabla('futbol', c.id, filasTablaFutbol(s)); n++; } }
  return n;
}
