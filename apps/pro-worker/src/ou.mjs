// O/U: la casa da una sola línea de más o menos por mercado, y aquí se decide el lado. O si el nivel de hoy (ahora, tendencia.mjs: su promedio con lo que ha cambiado en todos los indicadores) queda por encima de esa línea; si no, U.
// No cambia las líneas fijas: va guardado en la misma fila. Jugadores (todos los mercados con esa línea) y puntos, goles, córners y tarjetas de cada equipo; en la NBA, también los puntos del partido y ambos equipos anotan.
import { q } from './db.mjs';
import { buscarJugador } from './espn-deportes.mjs';

const SIN = { ou: null, ou_linea: null, ou_cuota: null }; const deMedio = (n) => Number.isFinite(n) && Math.abs(n % 1) === 0.5; // las enteras devuelven la apuesta
// l: línea fija ({ promedio, ahora }); casa: { linea, over, under } o nada si la casa no la da. Si hoy está justo en la línea, decide el promedio.
export function conOU(l, casa) {
  if (!casa || l.ahora === null || l.ahora === undefined || !deMedio(casa.linea)) return SIN; const ou = (l.ahora === casa.linea ? l.promedio : l.ahora) > casa.linea ? 'O' : 'U';
  return { ou, ou_linea: casa.linea, ou_cuota: (ou === 'O' ? casa.over : casa.under) ?? null };
}
// Ambos equipos anotan (NBA): la casa ofrece decenas (100, 110…) y nuestras fuentes no traen ese mercado. Se toma la decena más pegada a lo que se espera hoy, y el lado en que queda. Se guarda como línea de medio punto (99,5 es llegar los dos a 100) para poder resolverla.
export function ouAmbos(ahora) {
  if (ahora === null || ahora === undefined || !Number.isFinite(ahora)) return SIN; const decena = Math.round(ahora / 10) * 10; return { ou: ahora >= decena ? 'O' : 'U', ou_linea: decena - 0.5, ou_cuota: null };
}
// Puntos del partido: la línea principal de la primera casa que la da. casas: como en lineaEquipo.
export function lineaPartido(casas, ambito) {
  for (const { ofertas } of casas) { const l = principal(ofertas.filter((o) => o.mercado === 'total_partido' && o.ambito === ambito).map((o) => ({ ...o, linea: Number(o.linea), cuota: Number(o.cuota) }))); if (l) return l; } return null;
}
// De varias líneas de una casa, la principal: la que tiene las dos cuotas más iguales. ofertas: [{ lado: 'over' | 'under', linea, cuota }], de la más antigua a la más reciente. null si no hay ninguna con los dos lados.
export function principal(ofertas) {
  const pares = new Map(); for (const { lado, linea, cuota } of ofertas) if (deMedio(linea) && cuota > 1) (pares.get(linea) || pares.set(linea, {}).get(linea))[lado] = cuota;
  let mejor = null; for (const [linea, { over, under }] of pares) if (over && under) { const d = Math.abs(Math.log(over / under)); if (!mejor || d < mejor.d) mejor = { linea, over, under, d }; }
  return mejor && { linea: mejor.linea, over: mejor.over, under: mejor.under };
}

// ───────── jugadores ─────────
// Nombre en DraftKings (sin "(incl. overtime)") → mercado. Cada línea llega dos veces: primero el más y después el menos; en fútbol americano, sin cuota.
const AMERICANO = { 'Total Passing Attempts': 'pases', 'Total Pass Completions': 'completados', 'Total Passing Interceptions': 'interceptados', 'Longest Passing Completion': 'pase_largo', 'Total Carries': 'acarreos', 'Total Receptions': 'recepciones', 'Longest Reception': 'recepcion_larga', 'Total Kicking Points': 'puntos_pie' };
export const NOMBRES_DK = {
  nba: { 'Total Points': 'pts', 'Total Rebounds': 'reb', 'Total Assists': 'ast', 'Total 3-Point Field Goals': 'tpm', 'Total Points, Rebounds, and Assists': 'pra', 'Total Points and Rebounds': 'pr', 'Total Points and Assists': 'pa', 'Total Assists and Rebounds': 'ar', 'Total Steals': 'stl', 'Total Blocks': 'blk', 'Total Steals and Blocks': 'sb' },
  nhl: { 'Total Points': 'puntos', 'Total Assists': 'asist', 'Total Shots on Goal': 'tiros', 'Total Blocked Shots': 'bloqueos', 'Total Saves': 'paradas' }, nfl: AMERICANO, ncaaf: AMERICANO,
  mlb: { 'Total Hits': 'hits', 'Total Singles Hit': 'sencillos', 'Total Doubles Hit': 'dobles', 'Total Bases': 'totales', 'Total Runs Scored': 'carreras', 'Total RBIs': 'impulsadas', 'Total Stolen Bases': 'robos', 'Total Walks (Batter)': 'bases', 'Total Hits + Runs + RBIs': 'hci', 'Total Strikeouts': 'p_ponches', 'Total Outs Recorded': 'outs', 'Total Hits Allowed': 'p_hits', 'Total Walks Allowed': 'p_bases', 'Earned Runs Allowed': 'p_carreras' },
};
export function lineasDK(deporte, items) {
  const de = new Map();
  for (const it of items) {
    const mercado = NOMBRES_DK[deporte]?.[String(it.type?.name ?? '').replace(/ \(incl\. overtime\)$/, '')]; const jugador_id = Number(String(it.athlete?.$ref ?? '').match(/\/athletes\/(\d+)/)?.[1]); const linea = Number(it.current?.target?.displayValue ?? it.current?.target?.value);
    if (!mercado || !jugador_id || !deMedio(linea)) continue; const cuota = Number(it.odds?.decimal?.value); const k = `${mercado}|${jugador_id}`; const x = de.get(k) || de.set(k, { mercado, jugador_id, lineas: new Map() }).get(k);
    (x.lineas.get(linea) || x.lineas.set(linea, []).get(linea)).push(cuota > 1 ? cuota : null);
  }
  return [...de.values()].flatMap(({ mercado, jugador_id, lineas }) => {
    const l = [...lineas].map(([linea, [over, under]]) => ({ linea, over: over ?? null, under: under ?? null })); const una = l.length === 1 ? l[0] : principal(l.flatMap((x) => [{ lado: 'over', linea: x.linea, cuota: x.over }, { lado: 'under', linea: x.linea, cuota: x.under }]));
    return una ? [{ mercado, jugador_id, ...una }] : [];
  });
}
// Bet365: "James Cook - Over 1.5" y "James Cook - Under 1.5". valores: [{ value, odd }]; plantilla: los jugadores de los dos equipos.
export function lineasBet365(mercado, valores, plantilla) {
  const de = new Map(); for (const v of valores) { const m = String(v.value).match(/^(.+) - (Over|Under) (\d+(?:\.\d+)?)$/); if (m) (de.get(m[1]) || de.set(m[1], []).get(m[1])).push({ lado: m[2].toLowerCase(), linea: Number(m[3]), cuota: Number(v.odd) }); }
  return [...de].flatMap(([nombre, ofertas]) => { const l = principal(ofertas); const j = l && buscarJugador(nombre, plantilla); return j ? [{ mercado, jugador_id: j.id, ...l }] : []; });
}
// La última línea de la casa de cada jugador o de cada equipo (jugador_id: el equipo, y mercado: equipo_FG, equipo_H1…). filas: [{ mercado, jugador_id, linea, over, under }]; si se repite un mercado, vale la última.
export async function guardarLineasCasa(deporte, partido, filas) {
  const unicas = [...new Map(filas.map((f) => [`${f.mercado}|${f.jugador_id}`, f])).values()]; if (!unicas.length) return 0;
  return (await q(`INSERT INTO lineas_casa AS l (deporte, partido_id, jugador_id, mercado, linea, over, under) SELECT $1, $2, jugador_id, mercado, linea, over, under FROM jsonb_to_recordset($3::jsonb) AS x(jugador_id int, mercado text, linea numeric, over numeric, under numeric)
    ON CONFLICT (deporte, partido_id, jugador_id, mercado) DO UPDATE SET linea = EXCLUDED.linea, over = EXCLUDED.over, under = EXCLUDED.under, tomada_en = now()`, [deporte, partido, JSON.stringify(unicas)])).rowCount;
}
export async function lineasCasa(deporte, partidos) {
  const { rows } = await q('SELECT partido_id, jugador_id, mercado, linea::float8 AS linea, over::float8 AS over, under::float8 AS under FROM lineas_casa WHERE deporte = $1 AND partido_id = ANY($2)', [deporte, partidos]);
  return new Map(rows.map((r) => [`${r.partido_id}|${r.jugador_id}|${r.mercado}`, r]));
}

// ───────── equipos ─────────
// Línea principal de lo que mete el equipo k en una parte: la de la primera casa que la da. casas: [{ fuente, ofertas }] en orden (equipos-cuotas.mjs). dk: las filas de DraftKings de ese equipo (NBA), que da una sola línea; se usa si no la da ninguna otra.
const PARTE_DK = { 'Team Total Points': 'FG', 'Team 1st Half Total Points': 'H1', 'Team Total Points - 2nd Half': 'H2', 'Team Total Points - 1st Quarter': 'Q1', 'Team Total Points - 2nd Quarter': 'Q2', 'Team Total Points - 3rd Quarter': 'Q3', 'Team Total Points - 4th Quarter': 'Q4' };
export function lineaEquipo(casas, ambito, k, dk = []) {
  for (const { ofertas } of casas) { const l = principal(ofertas.filter((o) => o.mercado === 'total_equipo' && o.ambito === ambito && o.k === k).map((o) => ({ ...o, linea: Number(o.linea), cuota: Number(o.cuota) }))); if (l) return l; }
  const suyas = dk.filter((f) => PARTE_DK[f.mercado] === ambito && f.linea !== null); const linea = Number(suyas.at(-1)?.linea); if (!deMedio(linea)) return null; const cuota = (i) => { const c = suyas.findLast((f) => Number(f.linea) === linea && f.indice === i)?.cuota; return c ? Number(c) : null; };
  return { linea, over: cuota(0), under: cuota(1) };
}
