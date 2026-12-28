// Líneas de los equipos, de lo que se espera hoy (cálculo en equipos-calculo.mjs), con la cuota de la primera casa que da esa misma línea (equipos-cuotas.mjs). Todos los deportes menos el fútbol.
import { EQUIPOS, conLinea, juegosDe, lineasEquipo } from './equipos-calculo.mjs';
import { CASAS, ofertaDe, ofertasApi, ofertasDraftKings } from './equipos-cuotas.mjs';
import { CON_RIVAL, pronosticoDe, tablasDe, totalesDe } from './equipos.mjs';
import { pool, q } from './db.mjs';
import { conOU, guardarLineasCasa, lineaEquipo, lineaPartido, lineasCasa, ouAmbos } from './ou.mjs';
import { guardarCuotas, ultimoTotal } from './odds.mjs';
import { DEPORTES_ESPN } from './espn-deportes.mjs';
import { descargarBajas } from './picks.mjs';
import { quarterbacks } from './quarterbacks.mjs';
import { deHoy } from './rival.mjs';

// Las líneas de cada equipo: Map equipo → [líneas], de sus partidos terminados de la temporada de los que se van a jugar.
async function lineasDeEquipos(deporte, partidos) {
  const t = tablasDe(deporte); const equipos = [...new Set(partidos.flatMap((p) => [p.local_id, p.visitante_id]))]; const temporada = partidos.map((p) => p.temporada).sort().at(-1);
  const SUYOS = `${t.suyo('p')} AND p.estado = 'final' AND p.temporada = $1 AND (p.local_id = ANY($2) OR p.visitante_id = ANY($2))`;
  const [{ rows: jugados }, { rows: filas }, totales] = await Promise.all([q(`SELECT p.id, p.inicio, p.local_id, p.visitante_id, p.puntos_local, p.puntos_visitante FROM ${t.partidos} p WHERE ${SUYOS}`, [temporada, equipos]),
    q(`SELECT c.partido_id, c.equipo_id, c.periodo, c.puntos FROM ${t.periodos} c JOIN ${t.partidos} p ON p.id = c.partido_id AND ${t.suyo('c')} WHERE ${SUYOS}`, [temporada, equipos]), totalesDe(deporte, temporada)]);
  const juegos = juegosDe(jugados, filas, EQUIPOS[deporte]); return new Map(equipos.map((e) => [e, lineasEquipo(e, juegos, EQUIPOS[deporte], deporte, totales)]));
}

// Baloncesto: lo que da cada casa en un partido, en orden. filas: las cuotas guardadas; otras: [{ fuente, filas }] de las casas que no se guardan enteras: de esas solo se guarda la que se usa.
function casasBaloncesto(p, filas, otras) {
  const aparte = new Map(otras.map((o) => [o.fuente, o.filas])); const invertido = p.odds_local_id != null && p.odds_local_id !== p.local_id; // el local de la casa es el visitante de ESPN
  return CASAS.map(({ fuente }) => {
    const f = aparte.get(fuente) ?? filas.filter((c) => c.fuente === fuente); const ofertas = fuente === 'draftkings' ? ofertasDraftKings(f, [p.local_id, p.visitante_id]) : ofertasApi(f);
    return { fuente, ofertas: invertido && fuente !== 'draftkings' ? ofertas.map((o) => (o.k === null ? o : { ...o, k: 1 - o.k })) : ofertas };
  });
}
async function idCuota(pre, partido, { fuente, oferta: { fila: f } }) {
  if (f.id) return f.id;
  await guardarCuotas(fuente, partido, [f], 'captura', `${pre}cuotas`);
  return (await q(`SELECT id FROM ${pre}cuotas WHERE partido_id = $1 AND fuente = $2 AND mercado = $3 AND seleccion = $4 AND indice = $5 AND cuota = $6`, [partido, fuente, f.mercado, f.seleccion, f.indice, f.cuota])).rows[0]?.id ?? null;
}

// Una línea de un equipo (k: 0 local, 1 visitante) en el partido de hoy. Con cálculo del rival (hoy: pronosticoDe, equipos.mjs) la línea y su `ahora` cuentan con quién juega, y «gana» solo sale si gana hoy con un 75 % o más (regla del dueño); sin pronóstico, no sale. En los deportes que no lo tienen (sinRival), el que ha ganado la mitad de sus partidos o más. null si no sale.
export const GANADOR_MINIMO = 0.75;
export function lineaDeHoy(l, k, hoy, sinRival = false) {
  if (l.mercado === 'ganador') return (sinRival ? l.cumplidos * 2 >= l.de : hoy && deHoy('ganador', hoy[l.ambito], k) >= GANADOR_MINIMO) ? l : null;
  const x = hoy ? conLinea(l, deHoy(l.mercado, hoy[l.ambito], k)) : l; return x.linea === null ? null : x;
}

export const CON_LISTA = new Set(['nfl', 'nhl', 'mlb', 'ncaaf']); // en la universitaria ESPN solo apunta a unos pocos
// Los que faltan hoy y los que vuelven: los que son duda y los que han salido de la lista en los últimos días. Se guarda cuándo se vio a cada uno en ella. lista: la de leerBajas (picks.mjs).
const VUELVE = 4; // días
export async function bajasDe(deporte, lista) {
  const fuera = lista.filter((x) => x.fuera); await q(`INSERT INTO dep_bajas (deporte, jugador_id, nombre, equipo_id) SELECT DISTINCT ON (id) $1, id, nombre, equipo FROM jsonb_to_recordset($2::jsonb) AS x(id int, nombre text, equipo int) ON CONFLICT (deporte, jugador_id) DO UPDATE SET visto = now(), nombre = EXCLUDED.nombre, equipo_id = EXCLUDED.equipo_id`, [deporte, JSON.stringify(fuera)]);
  const { rows } = await q(`SELECT jugador_id AS id, nombre, equipo_id AS equipo FROM dep_bajas WHERE deporte = $1 AND visto > now() - interval '${VUELVE} days' AND jugador_id <> ALL($2)`, [deporte, fuera.map((x) => x.id)]); return { fuera, vuelven: [...lista.filter((x) => !x.fuera), ...rows] };
}
// NBA: quién está fuera hoy, quién acaba de salir de la lista de lesionados y en qué equipo está cada uno. Los que son duda cuentan como que juegan. También para sus jugadores (picks.mjs).
export async function plantelNba({ lista }) {
  const enLista = lista.map((x) => x.id); const [{ rows: salidos }, { rows: plantilla }] = await Promise.all([q(`SELECT DISTINCT (x->>'id')::int AS id FROM historico_bajas h, jsonb_array_elements(h.lista) x WHERE h.deporte = 'nba' AND h.tomada_en > now() - interval '10 days' AND x->>'estado' = 'Out' AND (x->>'id')::int <> ALL($1)`, [enLista]), q('SELECT id, equipo_id FROM jugadores WHERE equipo_id IS NOT NULL')]);
  return { fuera: new Set(lista.filter((x) => x.fuera).map((x) => x.id)), vuelven: new Set(salidos.map((x) => x.id)), plantilla: new Map(plantilla.map((x) => [x.id, x.equipo_id])) };
}
// En la tabla, el lado del hándicap dice de quién es.
const ladoTabla = (l, k) => (l.mercado === 'handicap' ? (k ? 'visitante' : 'local') : l.lado);
// Guarda las líneas de los dos equipos de cada partido. Se rehacen en cada análisis y solo cambian si lo que se espera hoy cruza otro .5; la primera cuota de cada línea queda fija. Devuelve cuántas son nuevas.
// otras (baloncesto): Map partido → [{ fuente, filas }]. bajas (deportes con lista de lesionados en ESPN): { fuera, lista }, si ya se han pedido. En los deportes de ESPN, las cuotas ya están en dep_cuotas_equipo, cada una con el equipo al que se refiere.
export async function generarEquipos(ids, deporte, { otras = new Map(), bajas = null } = {}) {
  const t = tablasDe(deporte); const { pre, dep } = t;
  const { rows: partidos } = await q(`SELECT p.id, p.temporada, p.inicio, p.local_id, p.visitante_id${deporte === 'ncaab' ? ', p.odds_local_id' : ''}${deporte === 'nba' ? '' : ', p.neutral'}${dep ? ', p.abridores' : ''} FROM ${t.partidos} p WHERE ${t.suyo('p')} AND p.id = ANY($1) AND p.estado = 'programado'`, [ids]); if (!partidos.length) return 0;
  const suyos = partidos.map((p) => p.id);
  const [lineas, pronostico, guardadas, { rows: cuotas }] = await Promise.all([lineasDeEquipos(deporte, partidos), pronosticoDe(deporte, partidos.map((p) => p.temporada).sort().at(-1)), lineasCasa(deporte, suyos), dep
    ? q('SELECT id, partido_id, casa, mercado, ambito, equipo_id, lado, linea::float8 AS linea, cuota FROM dep_cuotas_equipo WHERE deporte = $2 AND partido_id = ANY($1) ORDER BY id', [suyos, deporte])
    : q(`SELECT id, partido_id, fuente, mercado, equipo_id, linea, seleccion, indice, cuota FROM ${pre}cuotas WHERE partido_id = ANY($1) AND jugador_id IS NULL ORDER BY id`, [suyos])]);
  const deCuotas = Map.groupBy(cuotas, (c) => c.partido_id); const nuevas = []; const lista = !pronostico || !CON_LISTA.has(deporte) ? null : bajas ?? await descargarBajas(`https://site.web.api.espn.com/apis/site/v2/sports/${DEPORTES_ESPN[deporte].web}`); const faltan = lista ? await bajasDe(deporte, lista.lista) : undefined;
  const qb = deporte === 'nfl' && pronostico ? await quarterbacks([...new Set(partidos.flatMap((p) => [p.local_id, p.visitante_id]))], lista.fuera) : null;
  // NBA: quién juega hoy (nba-hoy.mjs) y la última línea de puntos del partido que ha dado la casa.
  const nba = deporte === 'nba'; const [plantel, totales] = nba && pronostico ? await Promise.all([plantelNba(bajas ?? await descargarBajas()), ultimoTotal(suyos, 'bet365')]) : [null, new Map()];
  for (const p of partidos) {
    const filas = deCuotas.get(p.id) ?? []; const equipos = [p.local_id, p.visitante_id]; const hoy = pronostico?.({ local: p.local_id, visitante: p.visitante_id, inicio: p.inicio, neutral: Boolean(p.neutral), abridores: p.abridores ?? null, bajas: faltan, plantel, ...(qb ? { qb: equipos.map((e) => qb.get(e)) } : {}) }) ?? null;
    const casas = dep ? CASAS.map(({ fuente }) => ({ fuente, ofertas: filas.filter((c) => c.casa === fuente).map((c) => ({ ...c, k: c.equipo_id === null ? null : equipos.indexOf(c.equipo_id), fila: c })) })) : casasBaloncesto(p, filas, otras.get(p.id) ?? []);
    // La línea de la casa de cada equipo y parte se guarda: al rehacer las líneas sin volver a pedir las cuotas sigue estando la última.
    const deCasa = new Map(equipos.flatMap((equipo_id, k) => Object.keys(EQUIPOS[deporte].ambitos).flatMap((ambito) => { const x = lineaEquipo(casas, ambito, k, dep ? [] : filas.filter((f) => f.fuente === 'draftkings' && f.equipo_id === equipo_id)); return x ? [[`${k}|${ambito}`, { jugador_id: equipo_id, mercado: `equipo_${ambito}`, ...x }]] : []; })));
    await guardarLineasCasa(deporte, p.id, [...deCasa.values()]); const total = nba ? lineaPartido([{ ofertas: totales.get(p.id) ?? [] }, ...casas], 'FG') : null;
    for (const [k, equipo_id] of equipos.entries()) for (const fija of lineas.get(equipo_id)) {
      const l = lineaDeHoy(fija, k, hoy, !CON_RIVAL.has(deporte)); if (!l) continue;
      const { valores, ...suya } = l; const o = ofertaDe(casas, l, k); const cuota_id = o ? await idCuota(pre, p.id, o) : null;
      nuevas.push({ ...suya, partido_id: p.id, equipo_id, lado: ladoTabla(l, k), cuota_id, cuota: cuota_id ? o.oferta.cuota : null, ...(nba && hoy && l.ambito === 'FG' && l.mercado === 'ambos' ? ouAmbos(l.ahora) : nba && hoy && l.ambito === 'FG' && l.mercado === 'total_partido' ? conOU({ ahora: l.ahora, promedio: deHoy(l.mercado, hoy.FG, k) }, total) : conOU(l, l.mercado === 'total_equipo' ? deCasa.get(`${k}|${l.ambito}`) ?? guardadas.get(`${p.id}|${equipo_id}|equipo_${l.ambito}`) : null)) });
    }
  }
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const { rows } = await c.query(`INSERT INTO ${t.picks} AS r (${dep ? 'deporte, ' : ''}partido_id, equipo_id, mercado, ambito, lado, linea, partidos_previos, cumplidos, racha_max, racha_fallo, racha, promedio, ahora, fija, cuota_id, cuota, ou, ou_linea, ou_cuota)
      SELECT ${dep ? `'${deporte}', ` : ''}partido_id, equipo_id, mercado, ambito, lado, linea, de, cumplidos, racha_max, racha_fallo, racha, promedio, ahora, true, cuota_id, cuota, ou, ou_linea, ou_cuota
      FROM jsonb_to_recordset($1::jsonb) AS x(partido_id int, equipo_id int, mercado text, ambito text, lado text, linea numeric, de int, cumplidos int, racha_max int, racha_fallo int, racha int, promedio real, ahora real, cuota_id bigint, cuota numeric, ou text, ou_linea numeric, ou_cuota numeric)
      ON CONFLICT (${dep ? 'deporte, partido_id, mercado, ambito, equipo_id' : 'partido_id, mercado, ambito, COALESCE(equipo_id, 0)'}, lado, COALESCE(linea, -9999)) DO UPDATE SET fija = true, estado = 'activa', partidos_previos = EXCLUDED.partidos_previos, cumplidos = EXCLUDED.cumplidos,
        racha_max = EXCLUDED.racha_max, racha_fallo = EXCLUDED.racha_fallo, racha = EXCLUDED.racha, promedio = EXCLUDED.promedio, ahora = EXCLUDED.ahora, ou = EXCLUDED.ou, ou_linea = EXCLUDED.ou_linea, ou_cuota = EXCLUDED.ou_cuota${dep ? '' : ', frecuencia = NULL, probabilidad = NULL, probabilidad_base = NULL, esperado = NULL, jugaron_ayer = NULL, valor = NULL'},
        cuota_id = CASE WHEN r.cuota IS NULL THEN EXCLUDED.cuota_id ELSE r.cuota_id END, cuota = COALESCE(r.cuota, EXCLUDED.cuota)
      WHERE r.estado IN ('activa', 'sin_valor') RETURNING xmax = 0 AS nueva`, [JSON.stringify(nuevas)]);
    await c.query(`UPDATE ${t.picks} r SET estado = 'sin_valor' WHERE ${t.suyo('r')} AND r.partido_id = ANY($1) AND r.estado = 'activa' AND NOT EXISTS (SELECT 1 FROM jsonb_to_recordset($2::jsonb) AS x(partido_id int, equipo_id int, mercado text, ambito text, lado text, linea numeric)
      WHERE x.partido_id = r.partido_id AND x.equipo_id = r.equipo_id AND x.mercado = r.mercado AND x.ambito = r.ambito AND x.lado = r.lado AND x.linea IS NOT DISTINCT FROM r.linea)`, [suyos, JSON.stringify(nuevas)]);
    await c.query('COMMIT'); return rows.filter((r) => r.nueva).length;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}
