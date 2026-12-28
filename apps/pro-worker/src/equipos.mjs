// Resultado de los picks de equipo y partido, en todos los deportes menos el fútbol. El cálculo y los picks están en equipos-calculo.mjs y equipos-picks.mjs.
import { EQUIPOS, juegosDe, marcadorFinal } from './equipos-calculo.mjs';
import { q } from './db.mjs';
import { hoyAmericano } from './americano-abiertos.mjs';
import { hoyMlb } from './beisbol-abiertos.mjs';
import { hoyUniversitario } from './beisbol-universitario.mjs';
import { hoyNcaah, hoyNhl } from './hockey-abiertos.mjs';
import { CALCULO, CRUCES, pronosticarCruces } from './cruces.mjs';
import { BANQUILLO } from './nba-abiertos.mjs';
import { APORTA, pronosticarNba } from './nba-hoy.mjs';
import { pronosticar } from './rival.mjs';

// Tablas de cada deporte. En las de los deportes de ESPN hay varios: suyo es la condición que los separa.
export function tablasDe(deporte) {
  const pre = { nba: '', ncaab: 'ncaab_' }[deporte] ?? 'dep_'; const dep = pre === 'dep_';
  return { pre, dep, partidos: `${pre}partidos`, periodos: dep ? 'dep_partido_periodos' : `${pre}partido_cuartos`, picks: `${pre}recomendaciones_equipo`, suyo: (t) => (dep ? `${t}.deporte = '${deporte}'` : 'true') };
}

// Lo que suman los jugadores de cada equipo en cada partido terminado de la temporada, para la tendencia (tendencia.mjs): Map "partido|equipo" → sumas. En los deportes de ESPN, también los puntos (pts).
const SUMAS = { baloncesto: ['minutos', 'fga', 'fgm', 'tpa', 'tpm', 'fta', 'ftm', 'tov', 'oreb', 'dreb', 'ast'], nfl: ['pases', 'completados', 'acarreos', 'tds', 'puntos_pie'], ncaaf: ['pases', 'completados', 'acarreos', 'tds', 'puntos_pie'], nhl: ['tiros'], mlb: ['hits', 'turnos'], ncaabe: ['hits', 'turnos'] };
export async function totalesDe(deporte, temporada) {
  const t = tablasDe(deporte); const columnas = t.dep ? SUMAS[deporte] : SUMAS.baloncesto; if (!columnas) return new Map(); // el hockey universitario no tiene estadísticas de jugadores
  const { rows } = await q(`SELECT jp.partido_id, jp.equipo_id, ${columnas.map((c) => `SUM(${t.dep ? `(jp.stats->>'${c}')` : `jp.${c}`}::float8) AS ${c}`).join(', ')}${t.dep ? ', MAX(CASE WHEN jp.equipo_id = p.local_id THEN p.puntos_local ELSE p.puntos_visitante END)::int AS pts' : ''}
    FROM ${t.pre}jugador_partido jp JOIN ${t.partidos} p ON p.id = jp.partido_id AND ${t.suyo('p')} AND p.estado = 'final' AND p.temporada = $1 WHERE ${t.dep ? t.suyo('jp') : 'jp.jugo'} GROUP BY 1, 2`, [temporada]);
  return new Map(rows.map((r) => [`${r.partido_id}|${r.equipo_id}`, r]));
}

// Lo que se espera hoy en un partido, contando el rival (nba-hoy.mjs en la NBA, rival.mjs en la NCAA y cruces.mjs en los demás), con todos los partidos terminados de la temporada. null si aún no se ha medido cuánto cuenta cada cosa. Se guarda hasta que acabe otro partido, cambie el día o se vuelva a medir.
const pronosticos = new Map();
// Los partidos terminados de una temporada, por orden, con lo que se hizo en cada periodo, y lo que hizo cada equipo: { juegos, datos: Map 'partido|equipo' → sus estadísticas, cajas: lo mismo con las del rival }.
export async function jugadosDe(deporte, temporada, corte = null) {
  const t = tablasDe(deporte); const [{ rows: partidos }, { rows: filas }, { rows: hechos }] = await Promise.all([q(`SELECT id, inicio, local_id, visitante_id, puntos_local, puntos_visitante, ${deporte === 'nba' ? 'false AS neutral' : 'neutral'} FROM ${t.partidos} p WHERE ${t.suyo('p')} AND p.estado = 'final' AND p.temporada = $1 AND ($2::timestamptz IS NULL OR p.inicio < $2)`, [temporada, corte]),
    q(`SELECT c.partido_id, c.equipo_id, c.periodo, c.puntos FROM ${t.periodos} c JOIN ${t.partidos} p ON p.id = c.partido_id AND ${t.suyo('p')} WHERE ${t.suyo('c')} AND p.estado = 'final' AND p.temporada = $1`, [temporada]), q(`SELECT x.partido_id, x.equipo_id, x.datos FROM equipo_partido x JOIN ${t.partidos} p ON p.id = x.partido_id AND ${t.suyo('p')} AND p.estado = 'final' AND p.temporada = $2 WHERE x.deporte = $1`, [deporte, temporada])]);
  const neutral = new Map(partidos.map((p) => [p.id, p.neutral])); const juegos = juegosDe(partidos, filas, EQUIPOS[deporte]).map((j) => ({ ...j, neutral: neutral.get(j.id) })); const datos = new Map(hechos.map((h) => [`${h.partido_id}|${h.equipo_id}`, h.datos]));
  return { juegos, datos, cajas: juegos.flatMap((j) => { const d = j.equipos.map((x) => datos.get(`${j.id}|${x}`)); return d.every(Boolean) ? [0, 1].map((k) => ({ partido: j.id, equipo: j.equipos[k], inicio: j.inicio, e: d[k], r: d[1 - k] })) : []; }) };
}
// Lo que cambia ese día en cada deporte: quién sale, los que faltan, el descanso, el estadio… p: { equipos, inicio, anteriores, neutral, abridores, qb, bajas }.
const HOY = { nfl: (x, p) => hoyAmericano('nfl', x, p), ncaaf: (x, p) => hoyAmericano('ncaaf', x, p), mlb: hoyMlb, ncaabe: hoyUniversitario, nhl: hoyNhl, ncaah: (_, p) => hoyNcaah(p) };
export const CON_RIVAL = new Set(['nba', 'ncaab', ...Object.keys(CRUCES)]);
export async function pronosticoDe(deporte, temporada) {
  const t = tablasDe(deporte); if (!CON_RIVAL.has(deporte)) return null; const { rows: [m] } = await q('SELECT creado, mercados FROM tendencia_pesos WHERE deporte = $1', [`${deporte}-rival`]); if (!m || (t.dep && m.mercados.calculo !== CALCULO)) return null;
  const { rows: [n] } = await q(`SELECT count(*)::int AS n, max(finalizado_en) AS fin, (SELECT count(*)::int FROM equipo_partido WHERE deporte = $2) AS cajas FROM ${t.partidos} p WHERE ${t.suyo('p')} AND p.estado = 'final' AND p.temporada = $1`, [temporada, deporte]);
  const clave = [temporada, +m.creado, n.n, +(n.fin ?? 0), n.cajas, new Date().toISOString().slice(0, 10)].join('|'); if (pronosticos.get(deporte)?.clave === clave) return pronosticos.get(deporte).de;
  const { juegos, datos, cajas } = await jugadosDe(deporte, temporada);
  if (t.dep) {
    const ultimo = new Map(); for (const j of juegos) for (const e of j.equipos) ultimo.set(e, j.inicio); const cruce = pronosticarCruces(deporte, m.mercados, { juegos, datos });
    const de = (p) => { const inicio = new Date(p.inicio).getTime(); const equipos = [p.local, p.visitante]; return cruce({ ...p, hoy: HOY[deporte](m.mercados.extra, { ...p, equipos, inicio, anteriores: equipos.map((e) => ultimo.get(e)) }) }); }; pronosticos.set(deporte, { clave, de }); return de;
  }
  let de; if (m.mercados.nba) { const { rows } = await q(`SELECT jp.partido_id, jp.jugador_id, jp.equipo_id, jp.minutos > 0 AS jugo, ${APORTA.map((k) => `COALESCE(jp.${k}, 0)::float8 AS ${k}`).join(', ')} FROM jugador_partido jp JOIN partidos p ON p.id = jp.partido_id WHERE p.estado = 'final' AND p.temporada = $1 AND (jp.minutos > 0 OR jp.motivo_no_juega = $2)`, [temporada, BANQUILLO]); de = pronosticarNba(m.mercados, { juegos, cajas, filas: rows.map((r) => ({ partido: r.partido_id, jugador: r.jugador_id, equipo: r.equipo_id, ...(r.jugo ? { v: APORTA.map((k) => r[k]) } : { banquillo: true }) })) }); } else de = pronosticar(deporte, m.mercados, { juegos, cajas });
  pronosticos.set(deporte, { clave, de }); return de;
}
// Guarda lo que hizo cada equipo. filas: [{ partido_id, equipo_id, datos }]. Lo que ya había y no viene ahora se queda.
export async function guardarCajas(db, deporte, filas) {
  return (await db.query(`INSERT INTO equipo_partido AS e (deporte, partido_id, equipo_id, datos) SELECT $1, x.partido_id, x.equipo_id, x.datos FROM jsonb_to_recordset($2::jsonb) AS x(partido_id int, equipo_id int, datos jsonb) JOIN ${tablasDe(deporte).partidos} p ON p.id = x.partido_id AND ${tablasDe(deporte).suyo('p')} AND x.equipo_id IN (p.local_id, p.visitante_id)
    ON CONFLICT (deporte, partido_id, equipo_id) DO UPDATE SET datos = e.datos || EXCLUDED.datos WHERE e.datos IS DISTINCT FROM e.datos || EXCLUDED.datos`, [deporte, JSON.stringify(filas)])).rowCount;
}

// Puntos de un equipo en una parte (porPeriodo: { periodo: puntos }). FG = partido completo, con prórroga; las demás no la cuentan. null si ese deporte no tiene esa parte.
export function puntosAmbito(porPeriodo, ambito, { ambitos } = EQUIPOS.nba) {
  if (ambito === 'FG') return Object.values(porPeriodo).reduce((s, p) => s + p, 0);
  return ambitos[ambito]?.reduce((s, i) => s + (porPeriodo[i + 1] ?? 0), 0) ?? null;
}

// Resultado de una recomendación con los puntos reales. pts[ambito][equipoId] = puntos.
export function resultadoEquipo(rec, pts, localId, visitanteId) {
  const a = pts[rec.ambito];
  if (!a) return null;
  const rival = rec.equipo_id === localId ? visitanteId : localId;
  const linea = Number(rec.linea);
  if (rec.mercado === 'ganador') {
    const margen = a[rec.equipo_id] - a[rival];
    if (margen === 0) return { estado: 'anulada', valor: margen };
    return { estado: margen > 0 ? 'acierto' : 'fallo', valor: margen };
  }
  if (['total_equipo', 'total_partido', 'ambos'].includes(rec.mercado)) {
    const v = rec.mercado === 'total_equipo' ? a[rec.equipo_id] : rec.mercado === 'ambos' ? Math.min(a[localId], a[visitanteId]) : a[localId] + a[visitanteId];
    if (v === linea) return { estado: 'anulada', valor: v };
    return { estado: (rec.lado === 'over' ? v > linea : v < linea) ? 'acierto' : 'fallo', valor: v };
  }
  const margen = a[rec.equipo_id] - a[rival]; // handicap
  const r = margen + linea;
  if (r === 0) return { estado: 'anulada', valor: margen };
  return { estado: r > 0 ? 'acierto' : 'fallo', valor: margen };
}

// ───────── base de datos ─────────
export async function liquidarEquipo(partidoId, deporte = 'nba') {
  const t = tablasDe(deporte);
  const { rows: recs } = await q(`SELECT r.* FROM ${t.picks} r WHERE ${t.suyo('r')} AND r.partido_id = $1 AND r.estado = 'activa'`, [partidoId]);
  if (!recs.length) return 0;
  const { rows: [p] } = await q(`SELECT p.local_id, p.visitante_id, p.puntos_local, p.puntos_visitante FROM ${t.partidos} p WHERE ${t.suyo('p')} AND p.id = $1`, [partidoId]);
  const { rows: cuartos } = await q(`SELECT c.equipo_id, c.periodo, c.puntos FROM ${t.periodos} c WHERE ${t.suyo('c')} AND c.partido_id = $1`, [partidoId]);
  if (!p) return 0;
  const porEquipo = {};
  for (const c of cuartos) (porEquipo[c.equipo_id] ||= {})[c.periodo] = c.puntos;
  const cfg = EQUIPOS[deporte]; const conPartes = porEquipo[p.local_id] && porEquipo[p.visitante_id]; if (!conPartes && p.puntos_local === null) return 0; // sin el marcador de cada parte (béisbol universitario: llega al día siguiente) solo se resuelve el partido entero
  if (!conPartes) for (const [e, n] of [[p.local_id, p.puntos_local], [p.visitante_id, p.puntos_visitante]]) porEquipo[e] = { 1: n };
  const pts = Object.fromEntries(Object.keys(cfg.ambitos).map((a) => [a, { [p.local_id]: puntosAmbito(porEquipo[p.local_id], a, cfg), [p.visitante_id]: puntosAmbito(porEquipo[p.visitante_id], a, cfg) }]));
  pts.FG = { [p.local_id]: marcadorFinal(pts.FG[p.local_id], p.puntos_local), [p.visitante_id]: marcadorFinal(pts.FG[p.visitante_id], p.puntos_visitante) };
  const hechas = recs.filter((r) => conPartes || r.ambito === 'FG').map((r) => ({ id: r.id, ...resultadoEquipo(r, pts, p.local_id, p.visitante_id) })).filter((r) => r.estado);
  return (await q(`UPDATE ${t.picks} r SET estado = x.estado, valor_real = x.valor, liquidada_en = now() FROM jsonb_to_recordset($1::jsonb) AS x(id bigint, estado text, valor int) WHERE r.id = x.id AND r.estado = 'activa'`, [JSON.stringify(hechas)])).rowCount;
}

export async function anularEquipo(partidoId, deporte = 'nba') {
  const t = tablasDe(deporte);
  await q(`UPDATE ${t.picks} r SET estado='anulada', liquidada_en=now() WHERE ${t.suyo('r')} AND r.partido_id=$1 AND r.estado='activa'`, [partidoId]);
}
