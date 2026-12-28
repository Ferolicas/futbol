// Picks ya resueltos de todos los deportes, los mismos que se han visto en la página, para el rendimiento público.
import { DEPORTES_ESPN } from '../../../apps/pro-worker/src/espn-deportes.mjs';
import { CON_TODO } from '../../../apps/pro-worker/src/futbol-competiciones.mjs';
import { MERCADOS_RETIRADOS, TIPOS_VIGENTES } from '../../../apps/pro-worker/src/futbol-mercados.mjs';
import { estadoOU, normalizarPick, porJugador, textoOU } from '../textos.js';
import { CTE_NBA_JUGADORES, CTE_NCAAB_JUGADORES, CUOTA_MINIMA_NBA_JUGADORES, CUOTA_MINIMA_UI, cteDep, mostradasCTE, mostradasEquipoCTE, mostradasEquipoDepCTE } from './datos.js';
import { proPool } from './db.js';

const RES = `r.estado IN ('acierto','fallo')`; const ET = `to_char(p.inicio AT TIME ZONE 'America/New_York', 'YYYY-MM-DD') AS fecha`; const MAD = `to_char(p.inicio AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD') AS fecha`;
// En NCAAB hay miles de picks al día sin cuota: aquí van solo los que la tienen (y los O/U, que van siempre en una línea de la casa); el rendimiento de todos está en su página.
// El fútbol no lleva cuotas y también son miles al día: aquí van los de las competiciones con todos los indicadores, de los últimos 30 días.
const CON_CUOTA_NCAAB = ' AND (r.cuota IS NOT NULL OR r.ou IS NOT NULL)'; const RECIENTES_FUTBOL = ` AND p.competicion_id IN (${[...CON_TODO].join(',')}) AND p.inicio > now() - interval '30 days'`; const SOLO_CUOTA = new Set(['ncaab']);
const OU = 'r.ou, r.ou_linea, r.ou_cuota';
const jugadores = (deporte, pre, cte, j) => `WITH ${cte}
  SELECT r.id, r.partido_id, r.jugador_id, j.nombre AS jugador, r.mercado, r.escalon, r.partidos_previos, r.cumplidos, r.frecuencia, r.fija, r.promedio, r.ahora, ${['nba', 'ncaab'].includes(deporte) ? 'r.probabilidad, ' : ''}r.cuota, r.valor, r.estado, r.valor_real, ${OU}, p.inicio, ${ET}, l.nombre AS local, v.nombre AS visitante
  FROM mostradas r JOIN ${pre}partidos p ON ${j('p')}p.id = r.partido_id JOIN ${pre}jugadores j ON ${j('j')}j.id = r.jugador_id JOIN ${pre}equipos l ON ${j('l')}l.id = p.local_id JOIN ${pre}equipos v ON ${j('v')}v.id = p.visitante_id WHERE ${RES}${deporte === 'ncaab' ? CON_CUOTA_NCAAB : ''}`;
const equipos = (pre) => `WITH ${mostradasEquipoCTE(false, pre)}
  SELECT r.id, r.partido_id, r.equipo_id, e.abreviatura AS equipo_abr, e.nombre AS equipo, r.mercado, r.ambito, r.lado, r.linea, r.partidos_previos, r.cumplidos, r.frecuencia, r.probabilidad, r.fija, r.cuota, r.valor, r.estado, r.valor_real, ${OU}, p.inicio, ${ET}, l.nombre AS local, v.nombre AS visitante
  FROM eq_mostradas r JOIN ${pre}partidos p ON p.id = r.partido_id LEFT JOIN ${pre}equipos e ON e.id = r.equipo_id JOIN ${pre}equipos l ON l.id = p.local_id JOIN ${pre}equipos v ON v.id = p.visitante_id WHERE ${RES}${pre ? CON_CUOTA_NCAAB : ''}`;
const equiposDep = (d) => `WITH ${mostradasEquipoDepCTE(d, false)}
  SELECT r.id, r.partido_id, r.equipo_id, e.abreviatura AS equipo_abr, e.nombre AS equipo, r.mercado, r.ambito, r.lado, r.linea, r.partidos_previos, r.cumplidos, r.fija, r.cuota, r.estado, r.valor_real, ${OU}, p.inicio, ${ET}, l.nombre AS local, v.nombre AS visitante
  FROM eq_mostradas r JOIN dep_partidos p ON p.deporte = r.deporte AND p.id = r.partido_id JOIN dep_equipos e ON e.deporte = r.deporte AND e.id = r.equipo_id JOIN dep_equipos l ON l.deporte = r.deporte AND l.id = p.local_id JOIN dep_equipos v ON v.deporte = r.deporte AND v.id = p.visitante_id WHERE ${RES} AND $1::numeric IS NOT NULL`;
const VIGENTES = `r.tipo IN (${TIPOS_VIGENTES.map((t) => `'${t}'`).join(',')}) AND r.mercado_id NOT IN (${MERCADOS_RETIRADOS.join(',')})`;
const FUT = `FROM fut_partidos p JOIN fut_equipos l ON l.id = p.local_id JOIN fut_equipos v ON v.id = p.visitante_id JOIN fut_competiciones c ON c.id = p.competicion_id`;
const CONSULTAS = [
  ['nba', 'recomendaciones', jugadores('nba', '', mostradasCTE(false, { ...CTE_NBA_JUGADORES, minima: '$1' }), () => ''), CUOTA_MINIMA_NBA_JUGADORES],
  ['nba', 'encuentro', equipos('')],
  ['ncaab', 'recomendaciones', jugadores('ncaab', 'ncaab_', mostradasCTE(false, { ...CTE_NCAAB_JUGADORES, minima: '$1' }), () => ''), CUOTA_MINIMA_NBA_JUGADORES],
  ['ncaab', 'encuentro', equipos('ncaab_')],
  ...Object.keys(DEPORTES_ESPN).map((d) => [d, 'recomendaciones', jugadores(d, 'dep_', mostradasCTE(false, cteDep(d)), (x) => `${x}.deporte = r.deporte AND `)]),
  ...Object.keys(DEPORTES_ESPN).map((d) => [d, 'encuentro', equiposDep(d)]),
  ['futbol', 'recomendaciones', `SELECT r.id, r.partido_id, r.equipo_id, e.nombre AS equipo, r.mercado_id, r.ambito, r.seleccion, r.linea::float8 AS linea, r.tipo, r.fija, r.partidos_previos, r.cumplidos, r.cumplidos_de, r.frecuencia::float8 AS frecuencia, r.probabilidad::float8 AS probabilidad, r.estado, p.inicio, ${MAD}, l.nombre AS local, v.nombre AS visitante, c.nombre AS competicion ${FUT} JOIN fut_recomendaciones r ON r.partido_id = p.id LEFT JOIN fut_equipos e ON e.id = r.equipo_id WHERE ${RES} AND ${VIGENTES}${RECIENTES_FUTBOL}`],
  ['futbol', 'recomendacionesJugador', `SELECT r.id, r.partido_id, r.jugador_id, j.nombre AS jugador, r.mercado_id, r.linea, r.fija, r.partidos_previos, r.cumplidos, r.frecuencia::float8 AS frecuencia, r.probabilidad::float8 AS probabilidad, r.estado, p.inicio, ${MAD}, l.nombre AS local, v.nombre AS visitante, c.nombre AS competicion ${FUT} JOIN fut_recomendaciones_jugador r ON r.partido_id = p.id JOIN fut_jugadores j ON j.id = r.jugador_id WHERE ${RES}${RECIENTES_FUTBOL}`],
];
const SIN_MINIMA = new Set(['futbol']);

// De cada línea terminada, el pick de su línea fija y, aparte, el de su O/U.
export function conSuOU(r, pick) {
  const estado = estadoOU(r); const o = SOLO_CUOTA.has(pick.deporte) && pick.cuota == null ? [] : [pick]; const linea = textoOU(r);
  if (estado) o.push({ ...pick, clave: `${pick.clave}:ou`, ou: true, linea, titulo: `${linea} ${pick.mercado}`, porcentaje: null, cuenta: null, valor: null, cuota: r.ou_cuota, estado });
  return o;
}
let guardado = null; let enCurso = null;
async function leer() {
  const db = proPool();
  const listas = await Promise.all(CONSULTAS.map(async ([deporte, lista, sql, minima = CUOTA_MINIMA_UI]) => (await db.query(sql, SIN_MINIMA.has(deporte) ? [] : [minima])).rows.flatMap((r) => conSuOU(r, {
    ...normalizarPick(deporte, lista, r, r), quien: r.jugador ?? r.equipo ?? `${r.local} vs ${r.visitante}`, de: r.jugador_id ? `j${r.jugador_id}` : r.equipo_id ? `e${r.equipo_id}` : `p${r.partido_id}`, inicio: r.inicio, fecha: r.fecha, local: r.local, visitante: r.visitante, competicion: r.competicion ?? null,
  }))));
  return listas.flat().sort((a, b) => new Date(b.inicio) - new Date(a.inicio) || Number(!!b.jugador) - Number(!!a.jugador) || a.clave.localeCompare(b.clave));
}
// Se lee una vez por minuto y los filtros se aplican en memoria.
export async function liquidados() {
  if (guardado && Date.now() - guardado.t < 60000) return guardado.filas;
  enCurso ??= leer().then((filas) => { guardado = { t: Date.now(), filas }; return filas; }).finally(() => { enCurso = null; });
  return enCurso;
}

const cuenta = (l) => { const aciertos = l.filter((p) => p.estado === 'acierto').length; return { aciertos, fallos: l.length - aciertos, porcentaje: l.length ? aciertos / l.length : null }; };
const agrupar = (l, f) => { const m = new Map(); for (const p of l) { const k = f(p); (m.get(k) || m.set(k, []).get(k)).push(p); } return m; };
// Las líneas fijas y los O/U llevan cada uno su rendimiento: total, desde cuándo, por mercado y día a día.
function resumen(l) {
  let a = 0; let n = 0;
  return {
    total: cuenta(l), desde: l.at(-1)?.fecha ?? null,
    mercados: [...agrupar(l, (p) => `${p.deporte}|${p.mercado}`)].map(([k, x]) => ({ deporte: k.split('|')[0], mercado: x[0].mercado, ...cuenta(x) })).sort((x, y) => y.porcentaje - x.porcentaje || y.aciertos - x.aciertos),
    curva: [...agrupar(l, (p) => p.fecha)].sort(([x], [y]) => x.localeCompare(y)).map(([fecha, x]) => { const c = cuenta(x); a += c.aciertos; n += x.length; return { fecha, aciertos: c.aciertos, fallos: c.fallos, acumulado: a / n }; }),
  };
}
export function rendimiento(filas, { deporte, desde, hasta, texto, resultado, pagina = 1, porPagina = 20, normalizar }) {
  const q = texto ? normalizar(texto) : '';
  const base = filas.filter((p) => (!deporte || p.deporte === deporte) && (!desde || p.fecha >= desde) && (!hasta || p.fecha <= hasta)
    && (!q || normalizar(`${p.local} ${p.visitante} ${p.quien ?? ''} ${p.mercado} ${p.titulo} ${p.competicion ?? ''}`).includes(q)));
  const lista = resultado ? base.filter((p) => p.estado === resultado) : base;
  const grupos = porJugador(lista, (p) => `${p.deporte}|${p.de}`); const fijas = base.filter((p) => !p.ou);
  return {
    ...resumen(fijas), ou: resumen(base.filter((p) => p.ou)),
    deportes: [...agrupar(base, (p) => p.deporte)].map(([id, l]) => ({ deporte: id, ...cuenta(l.filter((p) => !p.ou)) })).sort((x, y) => y.aciertos + y.fallos - x.aciertos - x.fallos),
    jugadores: grupos.slice((pagina - 1) * porPagina, pagina * porPagina).map((g) => ({ ...g, mercados: g.mercados.map((m) => ({ ...m, picks: m.picks.map(({ clave, linea, ou = false, estado, fecha, local, visitante, cuota }) => ({ clave, linea, ou, estado, fecha, local, visitante, cuota })) })) })), paginas: Math.max(1, Math.ceil(grupos.length / porPagina)), pagina, cantidad: lista.length,
  };
}
