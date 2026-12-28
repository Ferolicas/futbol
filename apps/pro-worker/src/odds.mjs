import { q } from './db.mjs';
import { getJson } from './http.mjs';
import {
  ESPN_CORE, APISPORTS_BASKET, APISPORTS_LIGA_NBA, TEMPORADA_API_SPORTS, requerida,
} from './config.mjs';
import { CASAS } from './equipos-cuotas.mjs';

// ───────── DraftKings (a través de ESPN, proveedor 100) ─────────
const idDe = (ref, tipo) => {
  const m = String(ref || '').match(new RegExp(`/${tipo}/(\\d+)`));
  return m ? Number(m[1]) : null;
};

export async function descargarDraftKings(partidoId) {
  const base = `${ESPN_CORE}/events/${partidoId}/competitions/${partidoId}/odds/100/propBets?lang=en&region=us&limit=1000`;
  const primera = await getJson(`${base}&page=1`, { permite404: true });
  if (!primera) return null;
  const items = [...(primera.items || [])];
  for (let p = 2; p <= (primera.pageCount || 1); p++) {
    const pag = await getJson(`${base}&page=${p}`);
    items.push(...(pag.items || []));
  }
  return items;
}

export function filasDraftKings(items) {
  const contador = new Map();
  const filas = [];
  for (const it of items) {
    const cuota = Number(it.odds?.decimal?.value);
    if (!Number.isFinite(cuota) || cuota <= 1) continue;
    const jugador = idDe(it.athlete?.$ref, 'athletes');
    const equipo = idDe(it.team?.$ref, 'teams');
    const objetivo = it.current?.target?.value;
    const linea = Number.isFinite(Number(objetivo)) && objetivo !== null && objetivo !== undefined ? Number(objetivo) : null;
    const clave = `${it.type.name}|${jugador}|${equipo}|${linea}`;
    const indice = contador.get(clave) || 0;
    contador.set(clave, indice + 1);
    filas.push({
      mercado: it.type.name, jugador_id: jugador, equipo_id: equipo, linea, seleccion: null, indice,
      cuota, americana: it.odds?.american?.value ?? null,
      actualizada_fuente: it.lastUpdated ? new Date(it.lastUpdated).toISOString() : null,
      crudo: it,
    });
  }
  return filas;
}

// ───────── API-Sports — cuotas de equipo ─────────
const limpiar = (s) => String(s).toLowerCase().replace('la clippers', 'los angeles clippers').replace(/[^a-z0-9 ]/g, '').trim();

async function apiSports(ruta) {
  return getJson(`${APISPORTS_BASKET}${ruta}`, { headers: { 'x-apisports-key': requerida('PRO_APISPORTS_KEY') } });
}

export async function buscarPartidoApiSports(partido) {
  const inicio = new Date(partido.inicio);
  for (const delta of [0, -1, 1]) {
    const d = new Date(inicio.getTime() + delta * 86400000).toISOString().slice(0, 10);
    const r = await apiSports(`/games?league=${APISPORTS_LIGA_NBA}&season=${TEMPORADA_API_SPORTS}&date=${d}`);
    const g = (r.response || []).find((x) => limpiar(x.teams.home.name) === limpiar(partido.local) && limpiar(x.teams.away.name) === limpiar(partido.visitante));
    if (g) return g.id;
  }
  return null;
}

export async function apiSportsGet(ruta) { return apiSports(ruta); }

// Las cuotas de un partido en todas las casas que da API-Sports: [{ fuente, filas }], en el orden de equipos-cuotas.mjs.
export async function descargarCasas(apiSportsId) {
  const r = await apiSports(`/odds?game=${apiSportsId}`); const de = (id) => (r.response || []).flatMap((reg) => reg.bookmakers || []).filter((b) => b.id === id).flatMap((b) => b.bets);
  return CASAS.filter((c) => c.id).map(({ fuente, id }) => ({ fuente, filas: filasBet365(de(id)) })).filter((c) => c.filas.length);
}

export function filasBet365(bets) {
  const contador = new Map();
  const filas = [];
  for (const b of bets) {
    for (const v of b.values || []) {
      const cuota = Number(v.odd);
      if (!Number.isFinite(cuota) || cuota <= 1) continue;
      const mercado = `${b.id}:${b.name}`;
      const clave = `${mercado}|${v.value}`;
      const indice = contador.get(clave) || 0;
      contador.set(clave, indice + 1);
      const m = String(v.value).match(/(-?\d+(?:\.\d+)?)\s*$/);
      filas.push({
        mercado, jugador_id: null, equipo_id: null, linea: m ? Number(m[1]) : null, seleccion: String(v.value), indice,
        cuota, americana: null, actualizada_fuente: null, crudo: { apuesta: { id: b.id, nombre: b.name }, valor: v },
      });
    }
  }
  return filas;
}

// ───────── guardado inmutable ─────────
export async function guardarCuotas(fuente, partidoId, filas, origen, tabla = 'cuotas') {
  let nuevas = 0;
  for (let i = 0; i < filas.length; i += 400) {
    const lote = filas.slice(i, i + 400);
    const params = [];
    const valores = lote.map((f, k) => {
      const o = k * 13;
      params.push(origen, fuente, partidoId, f.mercado, f.jugador_id, f.equipo_id, f.linea, f.seleccion, f.indice,
        f.cuota, f.americana, f.actualizada_fuente, JSON.stringify(f.crudo));
      return `($${o + 1},$${o + 2},$${o + 3},$${o + 4},$${o + 5},$${o + 6},$${o + 7},$${o + 8},$${o + 9},$${o + 10},$${o + 11},$${o + 12},$${o + 13}::jsonb)`;
    });
    const r = await q(
      `INSERT INTO ${tabla} (origen, fuente, partido_id, mercado, jugador_id, equipo_id, linea, seleccion, indice, cuota, americana, actualizada_fuente, crudo)
       VALUES ${valores.join(',')} ON CONFLICT DO NOTHING`,
      params,
    );
    nuevas += r.rowCount;
  }
  return nuevas;
}

// Historial de la NBA: lo que da una casa en cada análisis en puntos del partido y en ambos equipos anotan, con la hora. En `cuotas` solo queda la primera cuota de cada línea; aquí, cómo se mueven. No entra en ningún cálculo; la última línea de puntos del partido sirve para el O/U (ou.mjs).
const HISTORICO = { 4: 'total_partido', 92: 'ambos' }; // id de cada mercado en API-Sports. El 92, a día de hoy, no lo trae ninguna casa
export function lineasHistorico(filas) {
  return [...Map.groupBy(filas.filter((f) => HISTORICO[String(f.mercado).split(':')[0]]), (f) => HISTORICO[String(f.mercado).split(':')[0]])].map(([mercado, l]) => ({ mercado, lineas: l.map(({ seleccion, cuota }) => ({ seleccion, cuota })) }));
}
export async function guardarHistoricoLineas(partidoId, casa, filas) {
  return (await q('INSERT INTO historico_lineas (partido_id, casa, mercado, lineas) SELECT $1, $2, mercado, lineas FROM jsonb_to_recordset($3::jsonb) AS x(mercado text, lineas jsonb)', [partidoId, casa, JSON.stringify(lineasHistorico(filas))])).rowCount;
}
// La última vez que se guardaron los puntos del partido: Map partido → [{ mercado, ambito, lado, linea, cuota }], como las ofertas de equipos-cuotas.mjs.
export async function ultimoTotal(partidoIds, casa) {
  const { rows } = await q(`SELECT DISTINCT ON (partido_id) partido_id, lineas FROM historico_lineas WHERE partido_id = ANY($1) AND casa = $2 AND mercado = 'total_partido' ORDER BY partido_id, tomada_en DESC`, [partidoIds, casa]);
  return new Map(rows.map((r) => [r.partido_id, ofertasTotal(r.lineas)]));
}
export const ofertasTotal = (lineas) => lineas.flatMap(({ seleccion, cuota }) => { const m = String(seleccion).match(/^(Over|Under) (\d+(?:\.\d+)?)$/); return m ? [{ mercado: 'total_partido', ambito: 'FG', lado: m[1].toLowerCase(), linea: Number(m[2]), cuota }] : []; });

// Mercados que ya tienen cuota guardada en cada partido: Map partido → Set. De Bet365 se devuelve el id del mercado; de DraftKings, su nombre.
export async function mercadosConCuota(partidoIds, fuente, tabla = 'cuotas') {
  const { rows } = await q(`SELECT partido_id, array_agg(DISTINCT ${fuente === 'bet365' ? "split_part(mercado, ':', 1)" : 'mercado'}) AS m FROM ${tabla} WHERE fuente = $1 AND partido_id = ANY($2) GROUP BY partido_id`, [fuente, partidoIds]);
  return new Map(rows.map((r) => [r.partido_id, new Set(r.m)]));
}
