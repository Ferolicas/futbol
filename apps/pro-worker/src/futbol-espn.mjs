// Fútbol: todas las competiciones que tiene ESPN (LIGAS_ESPN, futbol-competiciones.mjs) salen de allí; las principales, con todos los indicadores de equipos y jugadores. Aquí se pide y se guarda todo lo suyo: calendario, directo, alineaciones, estadísticas, plantillas y clasificación.
// Los equipos, partidos y jugadores conservan el número que ya tenían en la base (futbol-enlace.mjs); lo que no existía lleva el de ESPN.
import { pool, q } from './db.mjs';
import { CON_TODO, GRUPO_DE, LIGAS_ESPN, TAMBIEN } from './futbol-competiciones.mjs';
import { NUEVO, enlazarEquipos, enlazarJugadores, enlazarNombres, enlazarPartidos } from './futbol-enlace.mjs';
import { notaDe } from './futbol-nota.mjs';

const WEB = 'https://site.web.api.espn.com/apis/site/v2/sports/soccer'; const CORE = 'https://sports.core.api.espn.com/v2/sports/soccer/leagues'; const TABLAS = 'https://site.web.api.espn.com/apis/v2/sports/soccer';
export const COMPS_ESPN = Object.keys(LIGAS_ESPN).map(Number); const ligasDe = (comp) => [LIGAS_ESPN[comp], ...TAMBIEN[comp] ?? []]; const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// ───────── cliente ─────────
// El detalle por jugador va de uno en uno, sin prisas; si ESPN pide parar (403 o 429), se le deja descansar un cuarto de hora.
const POR_SEGUNDO = { web: 8, core: 6 }; const DESCANSO = 900000; const turnos = { web: 0, core: 0 }; const parado = { web: 0, core: 0 };
async function pedir(cual, url) {
  let ultimo;
  for (let i = 0; i < 4; i++) {
    if (Date.now() < parado[cual]) throw new Error(`ESPN (${cual}) ha pedido parar un rato`);
    const mio = Math.max(Date.now(), turnos[cual]); turnos[cual] = mio + 1000 / POR_SEGUNDO[cual]; await espera(mio - Date.now());
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(30000) }); if (r.status === 404) return null;
      if (r.status === 403 || r.status === 429) { parado[cual] = Date.now() + DESCANSO; throw new Error(`ESPN (${cual}) responde ${r.status}: se para un cuarto de hora`); }
      if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`); return await r.json();
    } catch (e) { ultimo = e; await espera(800 * (i + 1)); }
  } throw ultimo;
}
const web = (ruta) => pedir('web', `${WEB}/${ruta}`); const core = (ruta) => pedir('core', `${CORE}/${ruta}`);

// ───────── lectura (puras) ─────────
const PARADOS = { STATUS_POSTPONED: 'PST', STATUS_CANCELED: 'CANC', STATUS_ABANDONED: 'ABD', STATUS_SUSPENDED: 'SUSP', STATUS_FORFEIT: 'AWD' }; const FINALES = { STATUS_FINAL_AET: 'AET', STATUS_FINAL_PEN: 'PEN' };
const EN_JUEGO = { STATUS_FIRST_HALF: '1H', STATUS_HALFTIME: 'HT', STATUS_SECOND_HALF: '2H', STATUS_END_OF_REGULATION: 'BT', STATUS_HALFTIME_ET: 'BT', STATUS_OVERTIME: 'ET', STATUS_END_OF_EXTRATIME: 'P', STATUS_SHOOTOUT: 'P' };
// El estado de un partido, con las siglas de siempre (1H, HT, 2H, ET, P, FT, AET, PEN, PST…).
export function estadoEspn(status) {
  const { name, state, completed } = status?.type ?? {}; const parte = Number(status?.period) || 0; const n = parseInt(status?.displayClock, 10); const minuto = Number.isFinite(n) ? n : null;
  if (PARADOS[name]) return { estado: 'aplazado', estado_api: PARADOS[name], minuto: null }; if (state === 'post' || completed) return { estado: 'final', estado_api: FINALES[name] ?? 'FT', minuto: FINALES[name] ? 120 : 90 };
  if (state === 'in') return { estado: 'en_juego', estado_api: EN_JUEGO[name] ?? (parte <= 1 ? '1H' : parte === 2 ? '2H' : parte <= 4 ? 'ET' : 'P'), minuto };
  return { estado: 'programado', estado_api: 'NS', minuto: null };
}
// El reloj con segundos: el instante en que marcaba 0:00, para que cada pantalla lo haga correr sola (el descuento sigue: 45:00, 46:10…). ESPN solo da el minuto, pero en muchas ligas da también la hora exacta del saque de cada parte;
// donde no, sale de cuándo cambia el minuto. previo: { estado_api, reloj_cero } de lo último guardado. null si el reloj no corre (descanso, penaltis…).
const EMPIEZA = { 1: 0, 2: 45, 3: 90, 4: 105 }; const MIN = 60000; const SAQUE = /^(kickoff|start(?! delay))/i;
export function ceroReloj({ estado_api, minuto }, status, eventos, previo, ahora = Date.now()) {
  if (!['1H', '2H', 'ET'].includes(estado_api)) return null; const parte = Number(status?.period) || (estado_api === '1H' ? 1 : estado_api === '2H' ? 2 : 3); const base = EMPIEZA[parte]; if (base === undefined || minuto === null) return null;
  const mas = Number(String(status?.displayClock).match(/\+\s*(\d+)/)?.[1]) || 0; const dice = Math.max(minuto - 1 + mas, base); // minutos enteros que lleva según ESPN
  const saque = Date.parse((eventos ?? []).findLast((k) => k.period?.number === parte && SAQUE.test(k.type?.text ?? ''))?.wallclock); const lleva = (ahora - (saque - base * MIN)) / MIN;
  if (Number.isFinite(saque) && lleva > dice - 2 && lleva < dice + (mas || minuto === EMPIEZA[parte + 1] ? 20 : 5)) return new Date(saque - base * MIN);
  const suyo = ahora - dice * MIN; const antes = previo?.estado_api === estado_api && previo.reloj_cero ? new Date(previo.reloj_cero).getTime() : null;
  return new Date(antes !== null && Math.abs(suyo - antes) < (minuto === EMPIEZA[parte + 1] ? 20 : 1.5) * MIN ? Math.min(suyo, antes) : suyo); // el aviso nunca llega antes de tiempo: vale el más temprano
}
const entero = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : null; };
// Los cruces que aún no se conocen vienen con equipos inventados ("Winner QF1"): no son partidos todavía.
const DE_VERDAD = (t) => Number(t?.id) > 0 && !/\b(winner|loser|tbd|runner-?up|seed|qualifier|bye)\b/i.test(t.displayName ?? 'TBD');
// Un partido del calendario, o null si no están los dos equipos.
export function filaCalendario(comp, ev) {
  const c = ev.competitions?.[0]; const [l, v] = ['home', 'away'].map((k) => c?.competitors?.find((x) => x.homeAway === k)); if (!DE_VERDAD(l?.team) || !DE_VERDAD(v?.team)) return null;
  const e = estadoEspn(ev.status ?? c.status); const equipo = (x) => ({ espn: Number(x.team.id), nombre: x.team.displayName, logo: x.team.logo ?? null }); const jugado = e.estado === 'en_juego' || e.estado === 'final';
  return { espn: Number(ev.id), comp, temporada: ev.season?.year ?? null, ronda: ev.season?.slug ?? null, inicio: new Date(ev.date).toISOString(), t: Date.parse(ev.date), ...e, local: equipo(l), visitante: equipo(v), goles: jugado ? [entero(l.score) ?? 0, entero(v.score) ?? 0] : [null, null], pen: [entero(l.shootoutScore), entero(v.shootoutScore)] };
}
// El marcador por partes. partes: los goles de cada equipo en cada tiempo (1ª, 2ª y las dos de la prórroga).
export function marcador(estado_api, goles, partes, pen = [null, null]) {
  const p = (l, i) => entero(partes[l]?.[i]) ?? 0; const hay = (i) => partes.some((x) => x?.[i] !== undefined); const extra = hay(2) || ['AET', 'ET', 'P', 'PEN'].includes(estado_api) && hay(2); const los2 = (f) => [f(0), f(1)];
  return { goles, ht: estado_api === '1H' || !hay(0) ? [null, null] : los2((l) => p(l, 0)), ft: estado_api === 'FT' ? goles : ['AET', 'PEN', 'ET', 'BT', 'P'].includes(estado_api) && hay(1) ? los2((l) => p(l, 0) + p(l, 1)) : [null, null], et: extra ? los2((l) => p(l, 2) + p(l, 3)) : [null, null], pen };
}
const plano = (j) => Object.fromEntries((j?.splits?.categories ?? []).flatMap((c) => c.stats.filter((x) => x.value).map((x) => [x.name, x.value]))); const claves = (j) => new Set((j?.splits?.categories ?? []).flatMap((c) => c.stats.map((x) => x.name)));
const NO_CUENTAN = /delay|kickoff|half|regular time|extra|end/i;
// Un partido con lo que da su resumen: equipos, jugadores (con los minutos que llevan), banquillo y eventos. Sirve en directo y para la alineación; al terminar, completar() lo cambia por las cifras definitivas.
export function leerResumen(id, sm) {
  const c = sm.header.competitions[0]; const { estado, estado_api, minuto } = estadoEspn(c.status); const eventos = sm.keyEvents ?? []; const reloj = (k) => Math.min(120, parseInt(k.clock?.displayValue, 10) || 0); const ahora = estado === 'final' ? (FINALES[c.status.type.name] ? 120 : 90) : estado_api === 'HT' ? 45 : minuto ?? 0;
  const entra = new Map(); const sale = new Map(); for (const k of eventos) { const [a, b] = (k.participants ?? []).map((x) => Number(x.athlete.id)); if (/substitution/i.test(k.type.type)) { if (a) entra.set(a, reloj(k)); if (b) sale.set(b, reloj(k)); } else if (/^Red Card/.test(k.type.text) && a) sale.set(a, reloj(k)); }
  const lados = c.competitors.map((t) => {
    const lista = (sm.rosters ?? []).find((r) => Number(r.team?.id) === Number(t.id))?.roster ?? []; const caja = (sm.boxscore?.teams ?? []).find((x) => Number(x.team?.id) === Number(t.id)); const jugo = (p) => p.starter || p.subbedIn === true || p.subbedIn?.didSub;
    const st = Object.fromEntries((caja?.statistics ?? []).map((x) => [x.name, parseFloat(x.displayValue)]).filter(([, n]) => n));
    return { id: Number(t.id), equipo: t.team.displayName, casa: t.homeAway, goles: t.score, pen: t.shootoutScore ?? null, partes: (t.linescores ?? []).map((x) => x.displayValue), claves: (caja?.statistics ?? []).length, conXg: false, st, banquillo: lista.filter((p) => !jugo(p)).map((p) => Number(p.athlete.id)), nombres: Object.fromEntries(lista.map((p) => [p.athlete.id, p.athlete.displayName])),
      jug: lista.filter(jugo).map((p) => { const j = Number(p.athlete.id); const de = p.starter ? 0 : entra.get(j) ?? ahora; const minutes = Math.max(estado === 'programado' ? 0 : 1, (sale.get(j) ?? ahora) - de); return { id: j, n: [p.athlete.displayName, p.position?.abbreviation ?? null, p.jersey ?? null], tit: !!p.starter, xg: false, st: { ...Object.fromEntries((p.stats ?? []).filter((x) => x.value).map((x) => [x.name, x.value])), minutes } }; }) };
  });
  return { id: Number(id), liga: sm.header.league.slug, inicio: c.date, estado: c.status.type.name, status: c.status, neutral: !!c.neutralSite, lados, saques: eventos.filter((k) => k.wallclock && SAQUE.test(k.type.text)), ev: eventos.filter((k) => !NO_CUENTAN.test(k.type.text)).map((k) => ({ t: k.type.text, r: k.clock?.displayValue, p: k.period?.number, e: Number(k.team?.id) || null, g: k.scoringPlay, q: (k.participants ?? []).map((x) => Number(x.athlete.id)) })) };
}
// Si ESPN da las cifras de los equipos (tiros, córners, posesión…) en ese partido.
const conCaja = (d) => d.lados.every((l) => l.claves > 0) && d.lados.some((l) => l.st.possessionPct > 0);
// Los que faltan por cada cosa: lo que ESPN solo publica con el detalle (entradas, pases, xG, toques, duelos…).
async function completar(d, conTodo) {
  if (!conTodo && !conCaja(d)) return d; // en esa competición ESPN solo da goles, tarjetas y alineaciones
  const base = `${d.liga}/events/${d.id}/competitions/${d.id}/competitors`;
  for (const l of d.lados) {
    const st = await core(`${base}/${l.id}/statistics`); if (st) { l.st = plano(st); l.claves = claves(st).size; l.conXg = claves(st).has('expectedGoals'); }
    for (const j of l.jug) { const x = await core(`${base}/${l.id}/roster/${j.id}/statistics/0`); if (!x) { j.sinDatos = true; continue; } const { minutes } = j.st; j.st = plano(x); j.st.minutes ??= minutes; j.xg = claves(x).has('expectedGoals'); }
  } return d;
}

// Los eventos con los nombres de siempre: goles (y si fue de penalti o en propia puerta), penaltis fallados, tarjetas y cambios (jugador es el que sale y asistente el que entra). La tanda de penaltis no cuenta.
const FALLADO = /^Penalty - (Saved|Missed|Hit Woodwork)/;
export function eventosDe(d) {
  return d.ev.filter((e) => e.p !== 5).flatMap((e) => {
    const [, m, extra] = String(e.r ?? '').match(/^(\d+)'?(?:\+(\d+))?/) ?? []; if (m === undefined) return []; const x = { minuto: Number(m), extra: extra ? Number(extra) : null, equipo: e.e, jugador: e.q?.[0] ?? null, asistente: null };
    if (e.g) return [{ ...x, asistente: /^Own/.test(e.t) ? null : e.q?.[1] ?? null, tipo: 'Goal', detalle: /^Own Goal/.test(e.t) ? 'Own Goal' : /^Penalty/.test(e.t) ? 'Penalty' : 'Normal Goal' }];
    if (/^Substitution/i.test(e.t)) return [{ ...x, jugador: e.q?.[1] ?? null, asistente: e.q?.[0] ?? null, tipo: 'subst', detalle: null }];
    return FALLADO.test(e.t) ? [{ ...x, tipo: 'Goal', detalle: 'Missed Penalty' }] : /^(Yellow|Red) Card/.test(e.t) ? [{ ...x, tipo: 'Card', detalle: /^Red/.test(e.t) ? 'Red Card' : 'Yellow Card' }] : [];
  });
}
const PUESTO = (sigla) => (!sigla || sigla === 'SUB' ? null : sigla === 'G' ? 'G' : /^(CD|LB|RB|SW|LWB|RWB|D)(-|$)/.test(sigla) ? 'D' : /(M)(-|$)/.test(sigla) ? 'M' : 'F');
// Lo que hizo un equipo. Lo que ESPN no publica en esa competición se queda sin dato (null), no a cero. conXg: si ese partido trae los goles esperados.
export function filaEquipo(l) {
  const n = (k) => Math.round(l.st[k] ?? 0); const x = (k) => (l.conXg ? Math.round((l.st[k] ?? 0) * 1000) / 1000 : null); const ricos = l.conXg || l.st.touches > 0 || l.st.shotAssists > 0; const r = (k) => (ricos ? n(k) : null); const hay = l.st.totalPasses > 0;
  return { tiros: n('totalShots'), tiros_puerta: n('shotsOnTarget'), corners: n('wonCorners'), faltas: n('foulsCommitted'), amarillas: n('yellowCards'), rojas: n('redCards'), fueras_juego: n('offsides'), posesion: n('possessionPct'), paradas: n('saves'),
    xg: x('expectedGoals'), xgot: x('expectedGoalsOnTarget'), xa: x('expectedAssists'), asistencias: r('goalAssists'), ocasiones: r('shotAssists'), pases: hay ? n('totalPasses') : null, pases_ok: hay ? n('accuratePasses') : null, intercepciones: hay ? n('interceptions') : null, entradas: hay ? n('totalTackles') : null, entradas_ganadas: hay ? n('effectiveTackles') : null, despejes: hay ? n('totalClearance') : null };
}
// cifras: si ESPN da las de ese partido; si no, solo se saben los minutos, los goles, las asistencias y las tarjetas.
export function filaJugador(j, { entradas = true, cifras = true } = {}) {
  const n = (k) => Math.round(j.st[k] ?? 0); const x = (k) => (j.xg ? Math.round((j.st[k] ?? 0) * 1000) / 1000 : null); const todo = (k) => (j.st.touches > 0 || j.xg ? n(k) : null); const si = (k) => (cifras ? n(k) : null); const pases = (k) => (j.st.totalPasses > 0 || j.st.touches > 0 || j.xg ? n(k) : null); const posicion = PUESTO(j.n?.[1]);
  const f = { minutos: n('minutes'), titular: j.tit, posicion, goles: n('totalGoals'), asistencias: n('goalAssists'), tiros: si('totalShots'), tiros_puerta: si('shotsOnTarget'), faltas_cometidas: si('foulsCommitted'), faltas_recibidas: si('foulsSuffered'), amarillas: n('yellowCards'), rojas: n('redCards'), paradas: si('saves'), pen_marcados: n('penaltyKickGoals'), pen_fallados: n('penaltyKicksMissed'),
    entradas: entradas && cifras ? n('totalTackles') : null, pases_clave: todo('shotAssists'), regates: todo('wonContest'), intercepciones: todo('interceptions'), xg: x('expectedGoals'), xgot: x('expectedGoalsOnTarget'), xa: x('expectedAssists'), pases: pases('totalPasses'), pases_ok: pases('accuratePasses'), claras_creadas: todo('bigChanceCreated'), claras_falladas: todo('bigChanceMissed'),
    duelos: todo('duels'), duelos_ganados: todo('duelsWon'), perdidas: todo('timesTackled'), toques: todo('touches'), toques_area: todo('touchesInOppBox'), encajados: si('goalsConceded'), xga: x('expectedGoalsConceded'), xgota: x('expectedGoalsOnTargetConceded') };
  return { ...f, nota: f.pases === null ? null : notaDe(f) };
}

// ───────── guardado ─────────
const tipar = (c) => Object.entries(c).map(([k, t]) => `${k} ${t}`).join(', '); const enTx = async (fn) => { const c = await pool.connect(); try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); } };
const ENT = 'int'; const REAL = 'real';
const EQUIPO = { partido_id: ENT, equipo_id: ENT, tiros: ENT, tiros_puerta: ENT, corners: ENT, faltas: ENT, amarillas: ENT, rojas: ENT, fueras_juego: ENT, posesion: ENT, paradas: ENT, xg: REAL, xgot: REAL, xa: REAL, asistencias: ENT, ocasiones: ENT, pases: ENT, pases_ok: ENT, intercepciones: ENT, entradas: ENT, entradas_ganadas: ENT, despejes: ENT };
const JUGADOR = { partido_id: ENT, jugador_id: ENT, equipo_id: ENT, minutos: ENT, titular: 'boolean', posicion: 'text', goles: ENT, asistencias: ENT, tiros: ENT, tiros_puerta: ENT, faltas_cometidas: ENT, faltas_recibidas: ENT, amarillas: ENT, rojas: ENT, paradas: ENT, pen_marcados: ENT, pen_fallados: ENT, entradas: ENT, pases_clave: ENT, regates: ENT, intercepciones: ENT, xg: REAL, xgot: REAL, xa: REAL, pases: ENT, pases_ok: ENT, claras_creadas: ENT, claras_falladas: ENT, duelos: ENT, duelos_ganados: ENT, perdidas: ENT, toques: ENT, toques_area: ENT, encajados: ENT, xga: REAL, xgota: REAL, nota: 'numeric' };
const EVENTO = { partido_id: ENT, minuto: ENT, extra: ENT, equipo_id: ENT, jugador_id: ENT, jugador: 'text', asistente_id: ENT, asistente: 'text', tipo: 'text', detalle: 'text' };
const poner = (c, tabla, columnas, clave, filas) => { const cols = Object.keys(columnas); return filas.length && c.query(`INSERT INTO ${tabla} (${cols.join(', ')}) SELECT ${cols.join(', ')} FROM jsonb_to_recordset($1::jsonb) AS x(${tipar(columnas)})${clave ? ` ON CONFLICT (${clave}) DO UPDATE SET ${cols.filter((k) => !clave.split(', ').includes(k)).map((k) => `${k} = EXCLUDED.${k}`).join(', ')}` : ''}`, [JSON.stringify(filas)]); };

const CLASE = (grupo) => ({ femenino: 'femenino', seleccion: 'seleccion', seleccion_f: 'seleccion_f' })[grupo] ?? 'club';
// Los números de casa de unos equipos: Map de ESPN → el nuestro. Los que no se conocen se buscan entre los que juegan a esa hora en esa competición y, si no están, se dan de alta. eventos: filaCalendario().
async function equiposDe(eventos) {
  const vistos = new Map(eventos.flatMap((e) => [[e.local.espn, e.local], [e.visitante.espn, e.visitante]])); const ids = [...vistos.keys()];
  const mapa = new Map((await q('SELECT id, espn_id FROM fut_equipos WHERE espn_id = ANY($1)', [ids])).rows.map((r) => [r.espn_id, r.id])); if (ids.every((i) => mapa.has(i))) return mapa;
  const { rows: partidos } = await q(`SELECT p.competicion_id AS comp, extract(epoch FROM p.inicio)::float8 * 1000 AS t, p.local_id, p.visitante_id, p.goles_local, p.goles_visitante, l.nombre AS local, v.nombre AS visitante, l.espn_id AS le, v.espn_id AS ve FROM fut_partidos p JOIN fut_equipos l ON l.id = p.local_id JOIN fut_equipos v ON v.id = p.visitante_id
    WHERE p.competicion_id = ANY($1) AND p.inicio BETWEEN $2 AND $3`, [[...new Set(eventos.map((e) => e.comp))], new Date(Math.min(...eventos.map((e) => e.t)) - 864e5), new Date(Math.max(...eventos.map((e) => e.t)) + 864e5)]);
  const nuevos = enlazarEquipos(eventos, partidos, mapa); const faltan = ids.filter((i) => !mapa.has(i) && !nuevos.has(i)); const puestos = new Set(nuevos.values());
  // Por el nombre solo entre los de su clase (clubes o selecciones, de hombres o de mujeres): los de mujeres se llaman igual que los de hombres.
  if (faltan.length) {
    const { rows: sueltos } = await q(`SELECT DISTINCT e.id, e.nombre, c.grupo FROM fut_equipos e JOIN fut_partidos p ON e.id IN (p.local_id, p.visitante_id) JOIN fut_competiciones c ON c.id = p.competicion_id WHERE e.espn_id IS NULL`);
    for (const [clase, l] of Map.groupBy(faltan, (i) => CLASE(GRUPO_DE.get(eventos.find((e) => e.local.espn === i || e.visitante.espn === i).comp)))) for (const [i, id] of enlazarNombres(l.map((i) => vistos.get(i)), [...new Map(sueltos.filter((e) => CLASE(e.grupo) === clase && !puestos.has(e.id)).map((e) => [e.id, e])).values()])) nuevos.set(i, id);
  }
  for (const i of ids) if (!mapa.has(i)) { const x = vistos.get(i); const id = nuevos.get(i) ?? NUEVO + i; mapa.set(i, id); await q('INSERT INTO fut_equipos AS e (id, nombre, logo, espn_id) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO UPDATE SET espn_id = EXCLUDED.espn_id WHERE e.espn_id IS NULL', [id, x.nombre, x.logo, i]); }
  return mapa;
}
// Los terminados hace más de dos meses que no estaban en la base no se añaden: ya no se piden sus estadísticas.
const VIEJO = 60 * 864e5;
// Guarda un trozo de calendario. Devuelve cuántos partidos cambian. Los terminados no vuelven atrás; el marcador al descanso y a los 90 minutos lo pone el detalle.
export async function guardarCalendario(eventos) {
  if (!eventos.length) return 0; const equipos = await equiposDe(eventos); const filas = eventos.map((e) => ({ ...e, local_id: equipos.get(e.local.espn), visitante_id: equipos.get(e.visitante.espn) }));
  const { rows: suyos } = await q(`SELECT id, espn_id, competicion_id AS comp, temporada, extract(epoch FROM inicio)::float8 * 1000 AS t, estado, local_id, visitante_id FROM fut_partidos WHERE espn_id = ANY($1) OR (espn_id IS NULL AND competicion_id = ANY($2) AND inicio BETWEEN $3 AND $4)`,
    [filas.map((e) => e.espn), [...new Set(filas.map((e) => e.comp))], new Date(Math.min(...filas.map((e) => e.t)) - 250 * 864e5), new Date(Math.max(...filas.map((e) => e.t)) + 250 * 864e5)]);
  const de = enlazarPartidos(filas, suyos); const temporada = new Map(suyos.map((p) => [p.id, p.temporada]));
  // La temporada de un partido nuevo: la que llevan en la base los demás de esa temporada de ESPN en esa competición.
  const votos = new Map(); for (const e of filas) { const t = temporada.get(de.get(e.espn)); if (t) { const k = `${e.comp}|${e.temporada}`; const m = votos.get(k) || votos.set(k, new Map()).get(k); m.set(t, (m.get(t) ?? 0) + 1); } } const suya = (e) => [...votos.get(`${e.comp}|${e.temporada}`) ?? []].sort((a, b) => b[1] - a[1])[0]?.[0] ?? e.temporada;
  const cols = { id: ENT, espn_id: ENT, competicion_id: ENT, temporada: ENT, ronda: 'text', inicio: 'timestamptz', estado: 'text', estado_api: 'text', minuto: ENT, local_id: ENT, visitante_id: ENT, goles_local: ENT, goles_visitante: ENT, pen_local: ENT, pen_visitante: ENT };
  const datos = filas.map((e) => { const id = de.get(e.espn) ?? e.espn; return { id, espn_id: e.espn, competicion_id: e.comp, temporada: temporada.get(id) ?? suya(e), ronda: e.ronda, inicio: e.inicio, estado: e.estado, estado_api: e.estado_api, minuto: e.minuto, local_id: e.local_id, visitante_id: e.visitante_id, goles_local: e.goles[0], goles_visitante: e.goles[1], pen_local: e.pen[0], pen_visitante: e.pen[1] }; }).filter((x) => x.temporada && (temporada.has(x.id) || x.estado !== 'final' || Date.parse(x.inicio) > Date.now() - VIEJO));
  const cambian = ['espn_id', 'inicio', 'estado', 'estado_api', 'minuto', 'local_id', 'visitante_id', 'goles_local', 'goles_visitante', 'pen_local', 'pen_visitante'];
  return (await q(`INSERT INTO fut_partidos AS p (${Object.keys(cols).join(', ')}, finalizado_en) SELECT ${Object.keys(cols).join(', ')}, CASE WHEN estado = 'final' THEN now() END FROM jsonb_to_recordset($1::jsonb) AS x(${tipar(cols)})
    ON CONFLICT (id) DO UPDATE SET ${cambian.map((k) => `${k} = EXCLUDED.${k}`).join(', ')}, ronda = COALESCE(p.ronda, EXCLUDED.ronda), actualizado_en = now(), finalizado_en = CASE WHEN EXCLUDED.estado = 'final' THEN COALESCE(p.finalizado_en, now()) END
    WHERE (${cambian.map((k) => `p.${k}`).join(', ')}) IS DISTINCT FROM (${cambian.map((k) => `EXCLUDED.${k}`).join(', ')}) AND NOT (p.estado = 'final' AND EXCLUDED.estado IN ('programado', 'en_juego'))`, [JSON.stringify(datos)])).rowCount;
}

// Los números de casa de los jugadores de un partido: Map de ESPN → el nuestro. Los nuevos se buscan por el nombre entre los que han jugado en ese equipo; si no hay uno claro, se dan de alta.
async function jugadoresDe(c, d, equipos) {
  const nombres = new Map(d.lados.flatMap((l) => [...Object.entries(l.nombres ?? {}).map(([i, n]) => [Number(i), [n, equipos.get(l.id)]]), ...l.jug.map((j) => [j.id, [j.n?.[0] ?? `Jugador ${j.id}`, equipos.get(l.id)]])])); const ids = [...nombres.keys()];
  const mapa = new Map((await c.query('SELECT id, espn_id FROM fut_jugadores WHERE espn_id = ANY($1)', [ids])).rows.map((r) => [r.espn_id, r.id])); const faltan = ids.filter((i) => !mapa.has(i)); if (!faltan.length) return mapa;
  const { rows } = await c.query(`SELECT DISTINCT j.id, j.nombre, jp.equipo_id FROM fut_jugador_partido jp JOIN fut_jugadores j ON j.id = jp.jugador_id JOIN fut_partidos p ON p.id = jp.partido_id WHERE jp.equipo_id = ANY($1) AND j.espn_id IS NULL AND p.inicio > now() - interval '400 days'`, [[...equipos.values()]]);
  const suyos = enlazarJugadores(faltan.map((i) => ({ id: i, nombre: nombres.get(i)[0], equipo: nombres.get(i)[1] })), rows);
  for (const i of faltan) { const id = suyos.get(i) ?? NUEVO + i; mapa.set(i, id); await c.query('INSERT INTO fut_jugadores (id, nombre, espn_id) VALUES ($1, $2, $3) ON CONFLICT (id) DO UPDATE SET nombre = EXCLUDED.nombre, espn_id = EXCLUDED.espn_id', [id, nombres.get(i)[0], i]); }
  return mapa;
}
// Guarda lo que hizo cada equipo y cada jugador de un partido, sus eventos y su marcador. partido: { id, local_id, visitante_id }. final: las cifras ya son las definitivas. entradas: Map jugador de ESPN → las que lleva (en directo solo se piden las de los jugadores con pick).
export async function guardarDetalle(partido, d, { final = true, entradas = null } = {}) {
  const lado = (casa) => d.lados.find((l) => l.casa === casa); const [L, V] = [lado('home'), lado('away')]; const equipos = new Map([[L.id, partido.local_id], [V.id, partido.visitante_id]]); const e = d.status ? estadoEspn(d.status) : { estado: 'final', estado_api: FINALES[d.estado] ?? 'FT', minuto: FINALES[d.estado] ? 120 : 90 };
  const m = marcador(e.estado_api, [entero(L.goles) ?? 0, entero(V.goles) ?? 0], [L.partes, V.partes], [entero(L.pen), entero(V.pen)]); const cifras = conCaja(d);
  return enTx(async (c) => {
    const jugadores = await jugadoresDe(c, d, equipos); const nombre = new Map(d.lados.flatMap((l) => [...Object.entries(l.nombres ?? {}).map(([i, n]) => [Number(i), n]), ...l.jug.map((j) => [j.id, j.n?.[0] ?? null])]));
    if (cifras) await poner(c, 'fut_estadisticas_equipo', EQUIPO, 'partido_id, equipo_id', [L, V].map((l) => ({ partido_id: partido.id, equipo_id: equipos.get(l.id), ...filaEquipo(l) })));
    const filas = [L, V].flatMap((l) => l.jug.map((j) => ({ partido_id: partido.id, jugador_id: jugadores.get(j.id), equipo_id: equipos.get(l.id), ...filaJugador(j, { entradas: final && !j.sinDatos, cifras }), ...(entradas?.has(j.id) ? { entradas: entradas.get(j.id) } : {}) }))); const unicas = [...new Map(filas.map((f) => [f.jugador_id, f])).values()];
    if (unicas.length) { await c.query('DELETE FROM fut_jugador_partido WHERE partido_id = $1 AND jugador_id <> ALL($2)', [partido.id, unicas.map((f) => f.jugador_id)]); await poner(c, 'fut_jugador_partido', JUGADOR, 'partido_id, jugador_id', unicas); }
    await c.query('DELETE FROM fut_eventos WHERE partido_id = $1', [partido.id]); const ev = eventosDe(d); await poner(c, 'fut_eventos', EVENTO, null, ev.map((x) => ({ partido_id: partido.id, ...x, equipo_id: equipos.get(x.equipo) ?? null, jugador_id: jugadores.get(x.jugador) ?? null, jugador: nombre.get(x.jugador) ?? null, asistente_id: jugadores.get(x.asistente) ?? null, asistente: nombre.get(x.asistente) ?? null })));
    // Los goles de los eventos tienen que sumar el marcador; si no, faltan eventos.
    const cuadra = [L, V].every((l, i) => ev.filter((x) => x.tipo === 'Goal' && x.detalle !== 'Missed Penalty' && x.equipo === l.id).length === m.goles[i]);
    const cero = e.estado === 'en_juego' ? ceroReloj(e, d.status, d.saques, (await c.query('SELECT estado_api, reloj_cero FROM fut_partidos WHERE id = $1', [partido.id])).rows[0]) : null;
    await c.query(`UPDATE fut_partidos SET estado = $2, estado_api = $3, minuto = $4, goles_local = $5, goles_visitante = $6, ht_local = $7, ht_visitante = $8, ft_local = $9, ft_visitante = $10, et_local = $11, et_visitante = $12, pen_local = $13, pen_visitante = $14, reloj_cero = $15, actualizado_en = now(),
        finalizado_en = CASE WHEN $2 = 'final' THEN COALESCE(finalizado_en, now()) END${final ? ', estadisticas_ok = $16, jugadores_ok = $17, creacion_ok = $17, nota_ok = $17, eventos_ok = $18, indicadores_ok = $19, stats_intentos = stats_intentos + 1, stats_ultimo = now()' : ''} WHERE id = $1`,
    [partido.id, e.estado, e.estado_api, e.minuto, ...m.goles, ...m.ht, ...m.ft, ...m.et, ...m.pen, cero, ...(final ? [cifras, unicas.length >= 20, cuadra, L.conXg && V.conXg] : [])]);
    return { jugadores: unicas.length, cuadra, cifras };
  });
}

// ───────── ciclos ─────────
const DIA = 864e5; const TOPE = 1000; // partidos que da ESPN como mucho en una petición
// Las hojas del calendario que hacen falta de cada competición: los meses entre dos fechas o, si son muchos, los años.
const hojas = (desde, hasta) => { const n = hasta - desde > 90 * DIA ? 4 : 7; const r = new Set(); for (let t = desde; t <= hasta; t += DIA) r.add(new Date(t).toISOString().slice(0, n).replace('-', '')); r.add(new Date(hasta).toISOString().slice(0, n).replace('-', '')); return [...r]; };
async function hoja(liga, cual) {
  const l = (await web(`${liga}/scoreboard?dates=${cual}&limit=${TOPE}`))?.events ?? []; if (l.length < TOPE || cual.length > 4) return l;
  const r = []; for (let m = 1; m <= 12; m++) r.push(...await hoja(liga, `${cual}${String(m).padStart(2, '0')}`)); return r;
}
export async function calendarioFutbol(desde = Date.now() - 2 * DIA, hasta = Date.now() + 9 * DIA) {
  let n = 0; const errores = []; const por = new Map(); for (const comp of COMPS_ESPN) for (const liga of ligasDe(comp)) for (const m of hojas(desde, hasta)) try { por.set(comp, [...por.get(comp) ?? [], ...(await hoja(liga, m)).map((e) => filaCalendario(comp, e)).filter(Boolean)]); } catch (e) { errores.push(`${liga} ${m}: ${e.message}`); }
  const todos = [...por.values()].flat(); if (todos.length) await equiposDe(todos); // los equipos, con todo el calendario a la vista: cuantos más partidos, más seguro
  for (const [comp, l] of por) try { n += await guardarCalendario([...new Map(l.map((e) => [e.espn, e])).values()]); } catch (e) { errores.push(`${LIGAS_ESPN[comp]}: ${e.message}`); }
  // Los que quedaban por jugar de la otra fuente y ESPN no tiene: si ya ha pasado su hora, o si uno de los dos equipos juega otro partido de esa competición esos días, no se van a jugar así.
  if (hasta - desde > 90 * DIA && !errores.length) n += (await q(`UPDATE fut_partidos p SET estado = 'aplazado', estado_api = 'CANC', minuto = NULL, actualizado_en = now() WHERE p.espn_id IS NULL AND p.competicion_id = ANY($1) AND p.estado IN ('programado', 'en_juego') AND (p.inicio < now() - interval '12 hours'
    OR EXISTS (SELECT 1 FROM fut_partidos z WHERE z.competicion_id = p.competicion_id AND z.espn_id IS NOT NULL AND z.estado = 'programado' AND z.inicio BETWEEN p.inicio - interval '2 days' AND p.inicio + interval '2 days' AND (z.local_id IN (p.local_id, p.visitante_id) OR z.visitante_id IN (p.local_id, p.visitante_id))))`, [[...por.keys()]])).rowCount;
  return { cambian: n, errores };
}

const RESUMEN = async (p, doc = null) => { const sm = doc ?? await web(`all/summary?event=${p.espn_id}`); return sm?.header?.competitions?.[0] ? leerResumen(p.espn_id, sm) : null; };
const SUS_DATOS = 'p.id, p.espn_id, p.competicion_id AS comp, p.local_id, p.visitante_id';
// Los partidos que se están jugando o tenían que haber empezado: marcador, minuto, estadísticas, jugadores y eventos al momento. Las entradas de los jugadores con pick, que no vienen en el resumen, se piden cada pocos minutos.
const ENTRADAS = 180000; const pedidas = new Map(); const ultimas = new Map();
async function entradasDe(p, d) {
  if (Date.now() - (pedidas.get(p.id) ?? 0) < ENTRADAS) return ultimas.get(p.id) ?? null; pedidas.set(p.id, Date.now());
  const quienes = new Set((await q(`SELECT j.espn_id FROM fut_recomendaciones_jugador r JOIN fut_jugadores j ON j.id = r.jugador_id WHERE r.partido_id = $1 AND r.mercado_id = 213 AND r.estado = 'activa'`, [p.id])).rows.map((r) => r.espn_id)); const m = ultimas.get(p.id) ?? new Map();
  for (const l of d.lados) for (const j of l.jug) if (quienes.has(j.id)) { const x = await core(`${d.liga}/events/${d.id}/competitions/${d.id}/competitors/${l.id}/roster/${j.id}/statistics/0`); if (x) m.set(j.id, Math.round(plano(x).totalTackles ?? 0)); } ultimas.set(p.id, m); return m;
}
// Los que se están jugando o a punto de empezar (antes: minutos), con su liga en ESPN (LIGAS_ESPN).
export const partidosVivoFutbol = async (antes) => (await q(`SELECT ${SUS_DATOS}, p.inicio, p.estado FROM fut_partidos p WHERE p.espn_id IS NOT NULL AND p.competicion_id = ANY($1) AND (p.estado = 'en_juego' OR (p.estado = 'programado' AND p.inicio BETWEEN now() - interval '6 hours' AND now() + $2 * interval '1 minute')) ORDER BY p.inicio`, [COMPS_ESPN, antes])).rows;
// Guarda cómo va un partido y devuelve su estado (null si ESPN no lo da). doc: el resumen si ya se tiene; si no, se pide. Las entradas se piden aparte, sin hacer esperar al resto.
export async function vivoPartidoFutbol(p, doc = null) {
  const d = await RESUMEN(p, doc); if (!d) return null; const { estado, estado_api } = estadoEspn(d.status);
  if (estado === 'en_juego') { entradasDe(p, d).catch(() => {}); await guardarDetalle(p, d, { final: false, entradas: ultimas.get(p.id) ?? null }); } else if (estado === 'final') { await guardarDetalle(p, d, { final: false, entradas: ultimas.get(p.id) ?? null }); pedidas.delete(p.id); ultimas.delete(p.id); }
  else if (estado === 'aplazado') await q(`UPDATE fut_partidos SET estado = 'aplazado', estado_api = $2, minuto = NULL, reloj_cero = NULL WHERE id = $1`, [p.id, estado_api]);
  return estado;
}
// Los terminados sin las cifras definitivas, primero los más recientes. Se piden otra vez al día siguiente, por si ESPN las ha corregido (repasado).
export async function detalleFutbol(cuantos = 6) {
  const { rows } = await q(`SELECT ${SUS_DATOS}, p.estadisticas_ok FROM fut_partidos p WHERE p.espn_id IS NOT NULL AND p.competicion_id = ANY($1) AND p.estado = 'final' AND p.inicio > now() - interval '60 days' AND (
      (NOT (p.estadisticas_ok AND p.jugadores_ok AND p.eventos_ok AND (p.indicadores_ok IS NOT NULL OR p.competicion_id <> ALL($3))) AND p.stats_intentos < 8 AND (p.stats_ultimo IS NULL OR p.stats_ultimo < now() - interval '1 minute' * least(180, 5 * 2 ^ p.stats_intentos)))
      OR (p.indicadores_ok IS NOT NULL AND p.estadisticas_ok AND NOT p.repasado AND p.inicio BETWEEN now() - interval '6 days' AND now() - interval '20 hours')) ORDER BY p.estadisticas_ok, p.inicio DESC LIMIT $2`, [COMPS_ESPN, cuantos, [...CON_TODO]]); let n = 0; const errores = [];
  for (const p of rows) {
    try { const d = await RESUMEN(p); if (!d || estadoEspn(d.status).estado !== 'final') throw new Error('sin resumen'); await guardarDetalle(p, await completar(d, CON_TODO.has(p.comp))); if (p.estadisticas_ok) await q('UPDATE fut_partidos SET repasado = true WHERE id = $1', [p.id]); n++; } catch (e) { errores.push(`${p.id}: ${e.message}`); if (/pedido parar|se para/.test(e.message)) break; await q('UPDATE fut_partidos SET stats_intentos = stats_intentos + 1, stats_ultimo = now() WHERE id = $1', [p.id]); }
  } return { partidos: n, errores };
}

// Las entradas ganadas de los partidos que se guardaron sin ellas: de uno en uno y sin prisa. Devuelve cuántos partidos quedan completos; los que ESPN no trae no se vuelven a pedir hasta que se reinicie.
const sinGanadas = new Set();
export async function ganadasFutbol(cuantos = 20) {
  const { rows } = await q(`SELECT ${SUS_DATOS}, jsonb_object_agg(q.espn_id, e.equipo_id) AS equipos FROM fut_estadisticas_equipo e JOIN fut_partidos p ON p.id = e.partido_id JOIN fut_equipos q ON q.id = e.equipo_id
    WHERE e.xg IS NOT NULL AND e.entradas IS NOT NULL AND e.entradas_ganadas IS NULL AND p.estado = 'final' AND p.espn_id IS NOT NULL AND q.espn_id IS NOT NULL AND p.id <> ALL($1) GROUP BY p.id ORDER BY p.inicio DESC LIMIT $2`, [[...sinGanadas], cuantos]); let n = 0;
  for (const p of rows) {
    let todas = true;
    for (const [espn, equipo] of Object.entries(p.equipos)) {
      let st = null; for (const liga of ligasDe(p.comp)) { st = await core(`${liga}/events/${p.espn_id}/competitions/${p.espn_id}/competitors/${espn}/statistics`); if (st) break; }
      if (!claves(st).has('effectiveTackles')) { todas = false; continue; } await q('UPDATE fut_estadisticas_equipo SET entradas_ganadas = $3 WHERE partido_id = $1 AND equipo_id = $2', [p.id, equipo, Math.round(plano(st).effectiveTackles ?? 0)]);
    } if (todas) n++; else sinGanadas.add(p.id);
  } return n;
}

// Las alineaciones oficiales salen cerca de una hora antes. Devuelve los partidos que la acaban de publicar.
export async function alineacionesFutbol() {
  const { rows } = await q(`SELECT ${SUS_DATOS} FROM fut_partidos p WHERE p.espn_id IS NOT NULL AND p.competicion_id = ANY($1) AND p.estado = 'programado' AND p.inicio BETWEEN now() AND now() + interval '100 minutes' AND NOT EXISTS (SELECT 1 FROM fut_alineaciones a WHERE a.partido_id = p.id)`, [COMPS_ESPN]); const salen = [];
  for (const p of rows) {
    const d = await RESUMEN(p); if (!d || !d.lados.every((l) => l.jug.filter((j) => j.tit).length === 11)) continue;
    await enTx(async (c) => { const equipos = new Map(d.lados.map((l) => [l.id, l.casa === 'home' ? p.local_id : p.visitante_id])); const de = await jugadoresDe(c, d, equipos); await poner(c, 'fut_alineaciones', { partido_id: ENT, jugador_id: ENT, equipo_id: ENT, titular: 'boolean' }, 'partido_id, jugador_id', d.lados.flatMap((l) => [...l.jug.map((j) => [j.id, true]), ...l.banquillo.map((i) => [i, false])].map(([i, titular]) => ({ partido_id: p.id, jugador_id: de.get(i), equipo_id: equipos.get(l.id), titular })))); }); salen.push(p.id);
  } return salen;
}

// La plantilla de un equipo en ESPN (ids de ESPN), o null si no la publica. liga: una en la que juega.
export async function plantillaEspn(liga, equipo) { const r = await web(`${liga}/teams/${equipo}/roster`); const ids = [...new Set((r?.athletes ?? []).flatMap((a) => a.items ?? [a]).map((a) => Number(a.id)).filter((i) => i > 0))]; return ids.length ? ids : null; }
// Clasificación → [{ espn, puesto, grupo, balance: ganados-empatados-perdidos }]. grupo solo si la competición tiene varios. Función pura.
export function filasClasificacion(r) {
  const grupos = []; const ver = (n) => { if (n.standings?.entries?.length) grupos.push([n.name ?? n.abbreviation ?? null, n.standings.entries]); for (const c of n.children ?? []) ver(c); }; ver(r ?? {});
  return grupos.flatMap(([g, l]) => l.map((e) => { const v = (k) => e.stats?.find((s) => s.name === k)?.value; return { espn: Number(e.team?.id), puesto: v('rank') ?? null, grupo: grupos.length > 1 ? g : null, balance: `${v('wins') ?? 0}-${v('ties') ?? 0}-${v('losses') ?? 0}` }; })).filter((f) => f.espn > 0 && f.puesto);
}
export const clasificacionEspn = async (comp) => filasClasificacion(await pedir('web', `${TABLAS}/${LIGAS_ESPN[comp]}/standings`));
