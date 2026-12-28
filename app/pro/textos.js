// Textos de los picks, compartidos por la página, las APIs, Telegram y la app.
import { MERCADOS as MERCADOS_FUT, MERCADOS_JUGADOR_TEXTO, nombreMercadoFutbol, traducirSeleccion } from '../../apps/pro-worker/src/futbol-mercados.mjs';
import { DEPORTES_ESPN } from '../../apps/pro-worker/src/espn-deportes.mjs';

export const MERCADOS = {
  pts: 'Puntos', reb: 'Rebotes', ast: 'Asistencias', tpm: 'Triples', pra: 'Puntos + Reb + Asist',
  pr: 'Puntos + Reb', pa: 'Puntos + Asist', ar: 'Asist + Reb', stl: 'Robos', blk: 'Tapones', sb: 'Robos y tapones',
  ...Object.fromEntries([['q1', '1º cuarto'], ['q2', '2º cuarto'], ['q3', '3º cuarto'], ['q4', '4º cuarto'], ['h1', '1ª mitad'], ['h2', '2ª mitad']].flatMap(([p, n]) => [[`${p}pts`, `Puntos ${n}`], [`${p}reb`, `Rebotes ${n}`], [`${p}ast`, `Asistencias ${n}`]])),
  dd: 'Double double', td: 'Triple double',
  ...Object.fromEntries([['ganador', 'Ganador'], ['total_equipo', 'Puntos del equipo'], ['total_partido', 'Puntos del partido'], ['handicap', 'Hándicap'], ['ambos', 'Ambos equipos anotan']].flatMap(([m, n]) => [['FG', ''], ['H1', ' 1ª mitad'], ['H2', ' 2ª mitad'], ['Q1', ' 1º cuarto'], ['Q2', ' 2º cuarto'], ['Q3', ' 3º cuarto'], ['Q4', ' 4º cuarto'], ['P1', ' 1º periodo'], ['P2', ' 2º periodo'], ['P3', ' 3º periodo'], ['E1', ' 1ª entrada'], ['E3', ' primeras 3 entradas'], ['E5', ' primeras 5 entradas'], ['E7', ' primeras 7 entradas']].map(([a, t]) => [`${m}_${a}`, n + t]))),
};
export const TITULO_ENC = { ganador: 'Ganador', total_equipo: 'Puntos del equipo', total_partido: 'Puntos del partido', handicap: 'Hándicap', ambos: 'Ambos equipos anotan' };
// En hockey se marcan goles y en béisbol, carreras.
const UNIDAD = { nhl: 'Goles', ncaah: 'Goles', mlb: 'Carreras', ncaabe: 'Carreras' }; const enSuUnidad = (t, deporte) => (UNIDAD[deporte] ? t.replace(/^Puntos del/, `${UNIDAD[deporte]} del`) : t);
export const tituloEnc = (mercado, deporte) => enSuUnidad(TITULO_ENC[mercado], deporte);
export const AMBITO_TXT = { FG: '', H1: ' · 1ª mitad', H2: ' · 2ª mitad', Q1: ' · 1º cuarto', Q2: ' · 2º cuarto', Q3: ' · 3º cuarto', Q4: ' · 4º cuarto', P1: ' · 1º periodo', P2: ' · 2º periodo', P3: ' · 3º periodo', E1: ' · 1ª entrada', E3: ' · primeras 3 entradas', E5: ' · primeras 5 entradas', E7: ' · primeras 7 entradas' };
export const CASA = { bet365: 'Bet365', draftkings: 'DraftKings', williamhill: 'William Hill', betvictor: 'BetVictor', marathonbet: 'Marathon Bet', '1xbet': '1xBet', pinnacle: 'Pinnacle' };
export const signo = (n) => (n > 0 ? `+${n}` : `${n}`);
// Los dos deportes con el mismo cálculo y las mismas tarjetas.
export const BALONCESTO = new Set(['nba', 'ncaab']);
// Mercados sí/no: categorías con 10 o más que se necesitan.
export const BINARIOS_NBA = { dd: 2, td: 3 };
export const binarios = (deporte) => (DEPORTES_ESPN[deporte] ? {} : BINARIOS_NBA); // en fútbol americano 'td' es touchdown
// Mercados de los deportes de ESPN: nombre y línea ("N o más" o sí/no).
export const nombreMercado = (m, deporte) => DEPORTES_ESPN[deporte]?.mercados[m]?.nombre ?? (MERCADOS[m] ? enSuUnidad(MERCADOS[m], deporte) : m);
// Líneas fijas de jugador que acaban en ,5 (ESCALONES, nba-calculo.mjs; en fútbol americano y béisbol, todas): 17 se enseña como 16.5+.
const DE_MEDIO = /^(q[1-4]pts|h[12](pts|ast))$/; const acabaEnMedio = (m, deporte) => DE_MEDIO.test(m) || (deporte === 'ncaab' && m === 'pra') || !!DEPORTES_ESPN[deporte]?.medio;
export const metaJugador = (m, escalon, deporte, fija = false) => (DEPORTES_ESPN[deporte]?.mercados[m]?.fijo !== 1 && fija && acabaEnMedio(m, deporte) ? escalon - 0.5 : Number(escalon));
export const textoLinea = (m, escalon, deporte, fija = false) => (DEPORTES_ESPN[deporte]?.mercados[m]?.fijo === 1 ? 'Sí' : `${metaJugador(m, escalon, deporte, fija)}+`);
// Rachas de una línea fija (rachas, lineas-fijas.mjs): la más larga, en cuántos partidos suele fallar y por cuál va. null si no las tiene.
export const textoRachas = (r) => (r.racha_fallo == null ? null : `✅${r.racha_max} ❌${r.racha_fallo} 🛡️${r.racha}/${r.racha_fallo}`);
// Cómo está hoy frente a una línea fija (meta), con todos los indicadores de ese mercado (tendencia.mjs): cuanto por encima o por debajo está de ella ("▲0.4", "▼1.0", "0.0") y de qué promedio viene ("19.3 → 15.4"; en los hándicaps, la diferencia con el rival: "+4.6 → -2.0"). null si no se sabe.
const marcha = (r, meta, margen = false) => {
  if (r.ahora == null) return null; const d = Math.round((r.ahora - meta) * 10) / 10; const sentido = Math.sign(d); const n = (x) => (margen && x > 0 ? '+' : '') + x.toFixed(1);
  return { sentido, distancia: `${sentido > 0 ? '▲' : sentido < 0 ? '▼' : ''}${Math.abs(d).toFixed(1)}`, camino: `${n(r.promedio)} → ${n(r.ahora)}` };
};
export const textoMarcha = (r, deporte) => marcha(r, acabaEnMedio(r.mercado, deporte) ? r.escalon - 0.5 : r.escalon);
// Equipos: la línea es lo que se espera hoy (el ,5 justo debajo) y debajo va su promedio en la temporada ("promedio 118.8"). Los picks de antes, con la línea sacada del promedio, se quedan como estaban.
export const textoMarchaEquipo = (r) => {
  const margen = r.mercado === 'handicap'; const meta = margen ? 0 - Number(r.linea) : Number(r.linea); if (r.ahora == null || r.promedio == null || Math.floor(r.ahora - 0.5) + 0.5 !== meta) return marcha(r, meta, margen);
  return { sentido: 0, distancia: null, camino: `promedio ${margen && r.promedio > 0 ? '+' : ''}${r.promedio.toFixed(1)}` };
};
// Fútbol: igual, en equipos y en jugadores (los hándicaps, por su margen).
export const HANDICAP_FUT = new Set([4, 19, 56, 81]);
export const textoMarchaFutbol = (r) => (HANDICAP_FUT.has(r.mercado_id) ? marcha(r, -Number(r.linea), true) : marcha(r, Number(r.linea)));

// O/U en la línea única de la casa (ou.mjs): "O:6.5" o "U:10.5"; null si la casa no la da. En ambos equipos anotan, el número al que llegan los dos: "O:100" (99,5 guardado).
export const textoOU = (r) => (r.ou ? `${r.ou}:${r.mercado === 'ambos' ? Math.ceil(Number(r.ou_linea)) : Number(r.ou_linea)}` : null);
// Si se cumplió, con el partido terminado: 'acierto', 'fallo' o null si no se sabe. El fútbol lo guarda (ou_estado); en los demás sale de lo que hizo.
export const estadoOU = (r) => (!r.ou || !['acierto', 'fallo'].includes(r.estado) ? null : r.ou_estado !== undefined ? (r.ou_estado === 'anulada' ? null : r.ou_estado) : r.valor_real == null ? null : Number(r.valor_real) > Number(r.ou_linea) === (r.ou === 'O') ? 'acierto' : 'fallo');

// La línea de un pick de equipo o partido, sin decir de quién: "104+", "U 122.5", "+12.5", "98+ Sí", "117+ No".
export const lineaEncuentro = (r) => {
  const n = r.linea === null ? null : Number(r.linea);
  if (r.mercado === 'ganador') return 'Gana'; if (r.mercado === 'handicap') return signo(n); if (r.fija) return `${n}+`;
  if (r.mercado === 'ambos') return `${Math.floor(n) + 1}+ ${r.lado === 'over' ? 'Sí' : 'No'}`;
  return r.lado === 'over' ? `${Math.floor(n) + 1}+` : `U ${n}`;
};
export const tituloEncuentro = (r) => (r.mercado === 'ganador' ? `${r.equipo_abr} gana` : r.mercado === 'handicap' ? `${r.equipo_abr} ${lineaEncuentro(r)}`
  : `${r.mercado === 'total_equipo' ? r.equipo_abr : r.mercado === 'ambos' ? 'Ambos equipos' : 'Partido'} ${lineaEncuentro(r)}`);

// Un pick de cualquier lista de datosPro() con la misma forma para todos los deportes. Las líneas fijas (fija) no llevan porcentaje: null. partido es opcional: sin él no hay título en los de equipo de fútbol.
export function normalizarPick(deporte, lista, r, partido = null) {
  const futbol = deporte === 'futbol'; const jugador = lista === 'recomendacionesJugador' || (!futbol && lista === 'recomendaciones');
  let titulo; let mercado; let linea;
  if (futbol && jugador) { mercado = nombreMercadoFutbol(r.mercado_id); titulo = MERCADOS_JUGADOR_TEXTO[r.mercado_id]?.(r.linea) ?? mercado; linea = titulo; }
  else if (futbol) { mercado = MERCADOS_FUT[r.mercado_id]?.nombre ?? String(r.mercado_id); titulo = partido ? traducirSeleccion(r.mercado_id, r.seleccion, partido.local, partido.visitante, r.linea) : ''; linea = titulo; }
  else if (jugador) { mercado = nombreMercado(r.mercado, deporte); linea = binarios(deporte)[r.mercado] ? 'Sí' : textoLinea(r.mercado, r.escalon, deporte, r.fija); titulo = binarios(deporte)[r.mercado] ? mercado : `${linea} ${mercado}`; }
  else { mercado = `${tituloEnc(r.mercado, deporte)}${AMBITO_TXT[r.ambito]}`; titulo = tituloEncuentro(r); linea = r.mercado === 'ganador' ? 'Gana' : lineaEncuentro(r); }
  const de = futbol && !jugador ? r.cumplidos_de ?? (r.cumplidos == null ? null : r.partidos_previos) : r.partidos_previos;
  const cuenta = r.fija || r.cumplidos == null || !de ? null : { cumplidos: r.cumplidos, de };
  return {
    clave: `${deporte}:${lista}:${r.id}`, deporte, partido_id: r.partido_id, jugador_id: jugador ? r.jugador_id : null, jugador: jugador ? r.jugador : null, titulo, mercado, linea,
    porcentaje: r.fija ? null : Number(BALONCESTO.has(deporte) && jugador ? r.probabilidad ?? r.frecuencia : (futbol ? r.tipo !== 'frecuencia' : true) && !jugador ? r.probabilidad : r.frecuencia ?? r.probabilidad), cuenta, cuota: r.cuota, valor: r.valor, estado: r.estado,
  };
}

// Picks terminados con cada jugador (o equipo) una sola vez: sus mercados y, dentro, sus picks. Los O/U (ou: true) van en su mercado con su propia cuenta. picks: con quien (nombre), mercado y estado, del más reciente al más antiguo; clave(p): de quién es cada uno.
export function porJugador(picks, clave) {
  const suma = (l) => { const aciertos = l.filter((p) => p.estado === 'acierto').length; return { aciertos, fallos: l.length - aciertos }; }; const cuenta = (l) => ({ ...suma(l.filter((p) => !p.ou)), ou: suma(l.filter((p) => p.ou)) }); const grupos = new Map();
  for (const p of picks) { const k = clave(p); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(p); }
  return [...grupos].map(([k, l]) => {
    const mercados = new Map(); for (const p of l) { if (!mercados.has(p.mercado)) mercados.set(p.mercado, []); mercados.get(p.mercado).push(p); }
    return { clave: k, deporte: l[0].deporte, jugador_id: l[0].jugador_id ?? null, quien: l[0].quien, ...cuenta(l), mercados: [...mercados].map(([mercado, x]) => ({ mercado, ...cuenta(x), picks: x })).sort((a, b) => b.picks.length - a.picks.length || a.mercado.localeCompare(b.mercado)) };
  });
}

// Parte del partido de un mercado de jugador de baloncesto: q1 a q4 (solo NBA), h1, h2, o 'picks' si es el partido entero.
export const parteNba = (mercado) => /^(q[1-4]|h[12])(pts|reb|ast)$/.exec(mercado)?.[1] ?? 'picks';

// Pestaña de la tarjeta en la que sale un pick: [vista, sub].
export function pestanaDe(deporte, lista, r) {
  if (deporte === 'futbol') return lista === 'recomendacionesJugador' ? ['picks', 'jugadores'] : [r.ambito === 'total' ? 'picks' : r.ambito, 'encuentro'];
  if (lista === 'recomendaciones') return [BALONCESTO.has(deporte) ? parteNba(r.mercado) : 'picks', 'jugadores'];
  return [r.ambito === 'FG' ? 'picks' : r.ambito.toLowerCase(), 'encuentro'];
}

export const picksDe = (datos) => {
  const por = new Map(datos.partidos.map((p) => [p.id, p]));
  return ['recomendacionesJugador', 'recomendaciones', 'encuentro'].flatMap((l) => (datos[l] ?? []).map((r) => normalizarPick(datos.deporte, l, r, por.get(r.partido_id))));
};

export const hora = (iso) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });
export const pct = (n) => `${Math.round(n * 100)}%`;
