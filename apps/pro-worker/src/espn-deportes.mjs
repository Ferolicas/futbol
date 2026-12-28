// Deportes cuyos datos salen de ESPN (espn.mjs): NHL y MLB con cuotas de DraftKings; NFL y NCAAF con las de Bet365. Lógica pura: mercados de jugador, caja de puntuación y reglas. Sin base de datos.
// Jugadores: una línea en cada mercado, la que queda justo debajo de lo que se espera de él hoy (lineasEspn).
import { lineaDeHoy, lineaDeValores, media, siONo } from './lineas-fijas.mjs';

const conId = (a) => Number(a.athlete?.id) > 0; // en directo, ESPN a veces aún no ha dicho quién es
const ent = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : 0; };
const reloj = (v) => { const [m, s] = String(v ?? '0:00').split(':').map(Number); return (m || 0) + (s || 0) / 60; };
const tabla = (bloque, a) => Object.fromEntries((bloque.keys || []).map((k, i) => [k, a.stats?.[i]]));

// ───────── NHL ─────────
function cajaNhl(sm) {
  const pp = new Map(); // puntos en superioridad: goleador y asistentes de cada gol en power play
  for (const p of sm.plays || []) if (p.scoringPlay && p.strength?.text === 'Power Play' && p.period?.number < 5) for (const x of p.participants || []) if (['scorer', 'assister'].includes(x.type)) pp.set(Number(x.athlete.id), (pp.get(Number(x.athlete.id)) || 0) + 1);
  const filas = [];
  for (const eq of sm.boxscore?.players || []) for (const b of eq.statistics || []) for (const a of b.athletes || []) {
    if (!conId(a)) continue; const s = tabla(b, a); const id = Number(a.athlete.id); const min = reloj(s.timeOnIce); if (!(min > 0)) continue;
    const portero = b.name === 'goalies';
    filas.push({
      jugador_id: id, nombre: a.athlete.displayName, equipo_id: Number(eq.team.id), titular: !!a.starter,
      stats: portero ? { porteria: min, paradas: ent(s.saves), encajados: ent(s.goalsAgainst) }
        : { pista: min, goles: ent(s.goals), asist: ent(s.assists), tiros: ent(s.shotsTotal), bloqueos: ent(s.blockedShots), golpes: ent(s.hits), pp: pp.get(id) || 0 },
    });
  }
  return filas;
}

// ───────── MLB ─────────
function cajaMlb(sm) {
  const extra = new Map(); const suma = (id, k) => { const e = extra.get(id) || extra.set(id, { dobles: 0, triples: 0 }).get(id); e[k]++; };
  for (const p of sm.plays || []) {
    const t = p.type?.text || ''; const k = /^(Ground Rule )?Double( - .*)?$/.test(t) ? 'dobles' : /^Triple( - .*)?$/.test(t) ? 'triples' : null; if (!k) continue;
    const b = (p.participants || []).find((x) => x.type === 'batter'); if (b) suma(Number(b.athlete.id), k);
  }
  const robos = new Map(); for (const r of sm.rosters || []) for (const x of r.roster || []) { const s = (x.stats || []).find((y) => y.name === 'stolenBases'); if (s) robos.set(Number(x.athlete.id), ent(s.value)); }
  const porJugador = new Map(); const abrio = new Set(); // los lanzadores salen en el orden en que lanzan: el primero de cada equipo es el que abre
  for (const eq of sm.boxscore?.players || []) for (const b of eq.statistics || []) for (const a of b.athletes || []) {
    if (!a.stats?.length || !conId(a)) continue; const s = tabla(b, a); const id = Number(a.athlete.id);
    const f = porJugador.get(id) || porJugador.set(id, { jugador_id: id, nombre: a.athlete.displayName, equipo_id: Number(eq.team.id), titular: !!a.starter, stats: {} }).get(id);
    if (s['fullInnings.partInnings'] !== undefined) {
      const [ent1, parte] = String(s['fullInnings.partInnings']).split('.'); if (!abrio.has(eq.team.id)) { abrio.add(eq.team.id); f.stats.abre = ent(ent1) * 3 + ent(parte); }
      Object.assign(f.stats, { outs: ent(ent1) * 3 + ent(parte), p_hits: ent(s.hits), p_carreras: ent(s.earnedRuns), p_bases: ent(s.walks), p_ponches: ent(s.strikeouts), p_jonrones: ent(s.homeRuns), p_lanzamientos: ent(s.pitches), ganador: (a.notes || []).some((n) => n.type === 'pitchingDecision' && /^W\b/.test(n.text)) ? 1 : 0 });
    } else {
      const e = extra.get(id) || { dobles: 0, triples: 0 }; const turnos = ent(s.atBats) + ent(s.walks); if (!turnos && !f.titular) continue;
      Object.assign(f.stats, { turnos, hits: ent(s.hits), carreras: ent(s.runs), impulsadas: ent(s.RBIs), jonrones: ent(s.homeRuns), bases: ent(s.walks), ponches: ent(s.strikeouts), dobles: e.dobles, triples: e.triples, robos: robos.get(id) ?? 0 });
    }
  }
  return [...porJugador.values()].filter((f) => Object.keys(f.stats).length);
}

// ───────── NFL y NCAAF ─────────
// extras (solo con el partido terminado): { plantilla: [{ id, nombre, equipo_id, jugo, titular, posicion }], pases: Map jugador → pase completado más largo }.
// La NFL dice quién jugó aunque no tocara el balón; en NCAAF solo se sabe de los titulares y de quien sale en la caja.
const PATEADOR = 22;
function cajaAmericano(sm, extras) {
  const m = new Map(); const plantilla = new Map((extras?.plantilla || []).map((x) => [x.id, x]));
  const de = (id, nombre, equipo_id, corto = false) => m.get(id) || m.set(id, { jugador_id: id, nombre, equipo_id, corto, titular: !!plantilla.get(id)?.titular, stats: { inicio: plantilla.get(id)?.titular ? 1 : 0, acarreos: 0, recepciones: 0, recepcion_larga: 0, tds: 0, asistidas: 0 } }).get(id);
  for (const eq of sm.boxscore?.players || []) for (const b of eq.statistics || []) for (const a of b.athletes || []) {
    if (!a.stats?.length || !conId(a)) continue; const s = tabla(b, a); const f = de(Number(a.athlete.id), a.athlete.displayName, Number(eq.team.id)).stats; const id = Number(a.athlete.id);
    if (b.name === 'passing') { const [c, i] = String(s['completions/passingAttempts']).split('/').map(ent); Object.assign(f, { pases: i, completados: c, interceptados: ent(s.interceptions) }); if (extras?.pases.has(id)) f.pase_largo = extras.pases.get(id); }
    if (b.name === 'rushing') { f.acarreos = ent(s.rushingAttempts); f.tds += ent(s.rushingTouchdowns); }
    if (b.name === 'receiving') { f.recepciones = ent(s.receptions); f.recepcion_larga = ent(s.longReception); f.tds += ent(s.receivingTouchdowns); }
    if (b.name === 'kickReturns') f.tds += ent(s.kickReturnTouchdowns); if (b.name === 'puntReturns') f.tds += ent(s.puntReturnTouchdowns);
    if (b.name === 'defensive') { f.asistidas = ent(s.totalTackles) - ent(s.soloTackles); f.tds += ent(s.defensiveTouchdowns); f.capturas = Number.parseFloat(s.sacks) || 0; }
    if (b.name === 'interceptions') f.intercepciones = ent(s.interceptions);
    if (b.name === 'fumbles') f.perdidos = ent(s.fumblesLost);
    if (b.name === 'kicking') { f.pateador = 1; f.puntos_pie = ent(s.totalKickingPoints); f.goles_campo = ent(String(s['fieldGoalsMade/fieldGoalAttempts']).split('/')[0]); }
  }
  for (const x of plantilla.values()) if (x.jugo) { const f = de(x.id, x.nombre, x.equipo_id, true).stats; if (x.posicion === PATEADOR && f.pateador === undefined) { f.pateador = 1; f.puntos_pie = 0; } }
  return [...m.values()];
}

// uso: lo que mide cuánto jugó (y que jugó en ese papel). fijo: mercado sin línea, con su número. total: DraftKings lo da con más y menos.
// desde: lo mínimo para que salga un mercado (si no, 0,5). medio: las líneas de antes, sacadas del promedio, acababan en ,5; donde no lo pone eran de número entero ("2 o más"). papel: lo mínimo de media para tener líneas de ese papel (quien lanza un pase suelto no es lanzador). abridores: ESPN anuncia quién va a abrir (dep_partidos.abridores) y solo él lleva líneas de lanzador (abre).
const nhl = (dk, nombre, valor, extra = {}) => ({ dk, nombre, valor, uso: 'pista', ...extra });
const bat = (dk, nombre, valor) => ({ dk, nombre, valor, uso: 'turnos' }); const pit = (dk, nombre, valor, extra = {}) => ({ dk, nombre, valor, uso: 'abre', ...extra }); // solo cuentan los partidos que abre
// Los nombres con los que Bet365 publica estos mercados en API-Sports no siempre son los suyos: manda el id (comprobados con las líneas y las estadísticas de los jugadores).
const ame = (id, nombre, valor, extra = {}) => ({ id, nombre, valor, uso: 'inicio', ...extra });
const americano = (web, liga, extra) => ({
  web: `football/${web}`, core: `football/leagues/${web}`, periodos: 4, casa: 'bet365', liga, caja: cajaAmericano, medio: true, papel: { pases: 15, pateador: 1 }, ...extra,
  mercados: {
    pases: ame(325, 'Intentos de pase', (s) => s.pases, { uso: 'pases' }), completados: ame(326, 'Pases completados', (s) => s.completados, { uso: 'pases' }),
    interceptados: ame(345, 'Intercepciones lanzadas', (s) => s.interceptados, { uso: 'pases', escalones: 329 }), pase_largo: ame(342, 'Pase más largo', (s) => s.pase_largo, { uso: 'pases' }),
    acarreos: ame(332, 'Acarreos', (s) => s.acarreos), recepciones: ame(98, 'Recepciones', (s) => s.recepciones), recepcion_larga: ame(327, 'Recepción más larga', (s) => s.recepcion_larga),
    td: ame(47, 'Marca touchdown', (s) => s.tds, { fijo: 1, desde: 0.85 }), td2: ame(361, 'Marca 2 o más touchdowns', (s) => s.tds, { fijo: 2, desde: 0.85 }),
    asistidas: ame(85, 'Placajes asistidos', (s) => s.asistidas), puntos_pie: ame(334, 'Puntos del pateador', (s) => s.puntos_pie, { uso: 'pateador' }),
  },
  columnas: [['PAS', (s) => (s.pases === undefined ? undefined : `${s.completados}/${s.pases}`)], ['ACA', (s) => s.acarreos], ['REC', (s) => s.recepciones], ['LAR', (s) => s.recepcion_larga], ['TD', (s) => s.tds], ['PLA', (s) => s.asistidas], ['PIE', (s) => s.puntos_pie]],
});
const beisbol = {
  periodos: 9, medio: true, abridores: true, papel: { turnos: 3, abre: 12 },
  mercados: {
    hits: bat('Hits Milestones', 'Hits', (s) => s.hits), sencillos: bat('Singles Milestones', 'Sencillos', (s) => s.hits - s.dobles - s.triples - s.jonrones), dobles: bat('Doubles Milestones', 'Dobles', (s) => s.dobles),
    triples: bat('Triples Milestones', 'Triples', (s) => s.triples), jonrones: bat('Home Runs Milestones', 'Jonrones', (s) => s.jonrones), extrabase: bat('Extra Base Hits Milestones', 'Hits de extrabase', (s) => s.dobles + s.triples + s.jonrones),
    totales: bat('Total Bases Milestones', 'Bases totales', (s) => s.hits + s.dobles + 2 * s.triples + 3 * s.jonrones),
    carreras: bat('Runs Milestones', 'Carreras', (s) => s.carreras), impulsadas: bat('RBIs Milestones', 'Impulsadas', (s) => s.impulsadas), robos: bat('Stolen Bases Milestones', 'Bases robadas', (s) => s.robos),
    bases: bat('Walks (Batter) Milestones', 'Bases por bolas', (s) => s.bases), ponches: bat('Strikeouts (Batter) Milestones', 'Ponches del bateador', (s) => s.ponches),
    hci: bat('Hits + Runs + RBIs Milestones', 'Hits + Carreras + Impulsadas', (s) => s.hits + s.carreras + s.impulsadas), hcr: bat('Hits + Runs + Stolen Bases Milestones', 'Hits + Carreras + Robos', (s) => s.hits + s.carreras + s.robos),
    ci: bat('Runs + RBIs Milestones', 'Carreras + Impulsadas', (s) => s.carreras + s.impulsadas), hr: bat('Hits + Stolen Bases Milestones', 'Hits + Robos', (s) => s.hits + s.robos),
    hbr: bat('Hits + Walks + Stolen Bases Milestones', 'Hits + Bases + Robos', (s) => s.hits + s.bases + s.robos),
    outs: pit('Total Outs Recorded', 'Outs del lanzador', (s) => s.outs, { total: true }),
    p_ponches: pit('Strikeouts Thrown Milestones', 'Ponches del lanzador', (s) => s.p_ponches), p_hits: pit('Total Hits Allowed', 'Hits permitidos', (s) => s.p_hits, { total: true }),
    p_bases: pit('Total Walks Allowed', 'Bases permitidas', (s) => s.p_bases, { total: true }), p_carreras: pit('Earned Runs Allowed', 'Carreras limpias permitidas', (s) => s.p_carreras, { total: true }), ganador: pit('To Record Win', 'Lanzador ganador', (s) => s.ganador, { fijo: 1 }),
  },
  columnas: [['AB+BB', (s) => s.turnos], ['H', (s) => s.hits], ['C', (s) => s.carreras], ['CI', (s) => s.impulsadas], ['HR', (s) => s.jonrones], ['ENT', (s) => (s.outs === undefined ? undefined : `${Math.floor(s.outs / 3)}.${s.outs % 3}`)], ['K', (s) => s.p_ponches ?? s.ponches]],
};
export const DEPORTES_ESPN = {
  nfl: americano('nfl', 1, { tipos: [2] }),
  ncaaf: americano('college-football', 2, { tipos: [2, 3], grupo: 80 }), // FBS; desde mediados de diciembre solo se juegan bowls, que ESPN no cuenta como temporada regular
  nhl: {
    web: 'hockey/nhl', core: 'hockey/leagues/nhl', liga: 57, desde: 1, tipos: [2], periodos: 3, caja: cajaNhl, papel: { porteria: 45 },
    mercados: {
      puntos: nhl('Points Milestones', 'Puntos', (s) => s.goles + s.asist), asist: nhl('Assists Milestones', 'Asistencias', (s) => s.asist),
      gol: nhl('Anytime Goalscorer', 'Marca gol', (s) => s.goles, { fijo: 1, desde: 0.85 }), gol2: nhl('To Score 2+ Goals', 'Marca 2 o más', (s) => s.goles, { fijo: 2, desde: 0.85 }), gol3: nhl('To Score 3+ Goals', 'Marca 3 o más', (s) => s.goles, { fijo: 3, desde: 0.85 }),
      tiros: nhl('Shots on Goal Milestones', 'Tiros a puerta', (s) => s.tiros), bloqueos: nhl('Blocked Shots Milestones', 'Tiros bloqueados', (s) => s.bloqueos),
      pp: nhl('Powerplay Points Milestones', 'Puntos en superioridad', (s) => s.pp), paradas: nhl('Goalkeeper Saves Milestones', 'Paradas', (s) => s.paradas, { uso: 'porteria' }),
    },
    columnas: [['MIN', (s) => Math.round(s.pista ?? s.porteria)], ['G', (s) => s.goles], ['A', (s) => s.asist], ['TIR', (s) => s.tiros], ['BLQ', (s) => s.bloqueos], ['GLP', (s) => s.golpes], ['PAR', (s) => s.paradas]],
  },
  // Hockey universitario: ESPN da el calendario y los marcadores por periodo, pero ni estadísticas de jugadores ni cuotas: solo hay líneas de equipo, sin cuota.
  ncaah: { web: 'hockey/mens-college-hockey', core: 'hockey/leagues/mens-college-hockey', tipos: [2, 3], periodos: 3, caja: () => [], sinJugadores: true, mercados: {}, columnas: [] },
  mlb: { web: 'baseball/mlb', core: 'baseball/leagues/mlb', liga: 1, tipos: [2], caja: cajaMlb, ...beisbol },
  // Béisbol universitario (regular, regionales, superregionales, Serie Mundial y final): ESPN da el calendario, los marcadores y las cuotas de equipo de DraftKings; las entradas y los jugadores llegan cada mañana de otro sitio (beisbol-universitario.mjs). Nadie anuncia los abridores: no hay líneas de lanzador.
  ncaabe: { web: 'baseball/college-baseball', core: 'baseball/leagues/college-baseball', tipos: [2, 3, 4, 5, 6], caja: () => [], deFichero: true, cuotasEspn: true, ...beisbol },
};
const porDk = new Map(Object.entries(DEPORTES_ESPN).map(([d, c]) => [d, new Map(Object.entries(c.mercados).map(([k, m]) => [m.dk, k]))]));

// Cuotas de DraftKings → { mercado, jugador_id, linea, cuota }. linea: "N o más"; en los `total` llegan dos cuotas con la misma línea X.5, la primera la de más. Solo mercados de jugador con precio.
export function filasCuotasEspn(deporte, items) {
  const filas = new Map(); const c = DEPORTES_ESPN[deporte];
  for (const it of items) {
    const mercado = porDk.get(deporte).get(it.type?.name); const jugador = Number(String(it.athlete?.$ref || '').match(/\/athletes\/(\d+)/)?.[1]); const cuota = Number(it.odds?.decimal?.value);
    if (!mercado || !jugador || !(cuota > 1)) continue;
    const m = c.mercados[mercado]; const texto = String(it.current?.target?.displayValue ?? '').trim();
    const t = m.total ? [0, texto.match(/^\d+\.5$/) ? Math.ceil(Number(texto)) : null] : m.fijo ? [0, m.fijo] : texto.match(/^(\d+)\+$/); if (!t?.[1]) continue;
    const k = `${mercado}|${jugador}|${t[1]}`; if (!filas.has(k)) filas.set(k, { mercado, jugador_id: jugador, linea: Number(t[1]), cuota });
  }
  return [...filas.values()];
}

const sinMarcas = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[.'’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const sinSufijo = (s) => sinMarcas(s).replace(/ (jr|sr|ii|iii|iv|v)$/, '');
// Jugador con ese nombre entre los de los dos equipos; null si no hay uno solo.
export function buscarJugador(nombre, plantilla) {
  for (const f of [sinMarcas, sinSufijo, (s) => sinSufijo(s).replaceAll(' ', '')]) { const x = plantilla.filter((j) => f(j.nombre) === f(nombre)); if (x.length === 1) return x[0]; if (x.length) return null; }
  // Diminutivo: mismo apellido y un nombre es el principio del otro ("Cameron Ward" / "Cam Ward").
  const [n, ...ape] = sinSufijo(nombre).split(' '); if (n.length < 3 || !ape.length) return null;
  const x = plantilla.filter((j) => { const [m, ...b] = sinSufijo(j.nombre).split(' '); return m.length >= 3 && b.join(' ') === ape.join(' ') && (m.startsWith(n) || n.startsWith(m)); });
  return x.length === 1 ? x[0] : null;
}
// Lo mismo entre miles, sin repasarlos todos cada vez: solo los que comparten el apellido o se escriben igual sin espacios. Devuelve (nombre) → el suyo o null.
export function buscadorJugadores(lista) {
  const por = new Map(); const claves = (n) => { const x = sinSufijo(n); return new Set([`a${x.split(' ').at(-1)}`, `j${x.replaceAll(' ', '')}`]); }; for (const j of lista) for (const c of claves(j.nombre)) (por.get(c) ?? por.set(c, []).get(c)).push(j);
  return (nombre) => buscarJugador(nombre, [...new Set([...claves(nombre)].flatMap((c) => por.get(c) ?? []))]);
}

// Cuotas de Bet365 → las mismas filas. "James Cook - Over 1.5" → 2 o más; los mercados con `fijo` traen solo el nombre; en `escalones`, "Jared Goff - 2" → 2 o más.
export function filasCuotasBet365(deporte, bets, plantilla) {
  const filas = new Map(); const sinJugador = new Set();
  const poner = (mercado, nombre, linea, odd) => {
    const cuota = Number(odd); if (!(cuota > 1)) return; const j = buscarJugador(nombre, plantilla); if (!j) { sinJugador.add(nombre); return; }
    const k = `${mercado}|${j.id}|${linea}`; if (!filas.has(k)) filas.set(k, { mercado, jugador_id: j.id, linea, cuota });
  };
  for (const [clave, m] of Object.entries(DEPORTES_ESPN[deporte].mercados)) for (const b of bets) {
    if (b.id !== m.id && b.id !== m.escalones) continue;
    for (const v of b.values || []) {
      const t = String(v.value);
      if (b.id === m.escalones) { const x = t.match(/^(.+) - (\d+)$/); if (x) poner(clave, x[1], Number(x[2]), v.odd); } else if (m.fijo) { if (!/^No /.test(t)) poner(clave, t, m.fijo, v.odd); } else { const x = t.match(/^(.+) - Over (\d+(?:\.\d+)?)$/); if (x) poner(clave, x[1], Math.floor(Number(x[2])) + 1, v.odd); }
    }
  }
  return { filas: [...filas.values()], sinJugador: [...sinJugador] };
}

// Todas las líneas de un jugador, el ,5 justo debajo de lo que se espera de él hoy (lineaDeHoy): [{ mercado, linea, escalon, de, cumplidos, racha_max, racha_fallo, racha, promedio, ahora }] (lineaDeValores). escalon: lo que tiene que hacer para cumplirla.
// historial: stats de cada partido suyo, del más antiguo al más reciente. hoy: { mercado: lo que se espera de él en el partido de hoy } (hoyJugadores, jugadores-datos.mjs), o null; en lo que no sepa, cambio: cuánto ha cambiado cada mercado respecto a su promedio (cambios, tendencia.mjs). Los de sí o no, si hoy llega a su mínimo (`desde`: touchdown y gol, el 85 %).
export function lineasEspn(deporte, historial, cambio, hoy = null) {
  const c = DEPORTES_ESPN[deporte];
  return Object.entries(c.mercados).flatMap(([mercado, m]) => {
    const suyos = historial.filter((s) => s[m.uso] !== undefined && m.valor(s) !== undefined); if (!suyos.length || suyos.reduce((a, s) => a + s[m.uso], 0) / suyos.length < (c.papel?.[m.uso] ?? 0)) return [];
    const x = suyos.map((s) => (m.fijo ? +(m.valor(s) >= m.fijo) : m.valor(s))); const suyo = hoy?.[mercado]; const l = m.fijo ? lineaDeValores(x, (total) => siONo(m.desde)(suyo ?? total), null) : lineaDeHoy(x, suyo ?? media(x) * cambio[mercado], { desde: c.desde });
    return l ? [{ mercado, ...l, linea: m.fijo ?? l.linea, escalon: m.fijo ?? Math.ceil(l.linea) }] : [];
  });
}

// Resultado con las estadísticas del partido terminado: 'anulada' si no jugó en ese papel.
export function resultadoEspn(deporte, rec, stats) {
  const m = DEPORTES_ESPN[deporte].mercados[rec.mercado]; if (!stats || stats[m.uso] === undefined || m.valor(stats) === undefined) return { estado: 'anulada', valor: null };
  const valor = m.valor(stats); return { estado: valor >= Number(rec.linea) ? 'acierto' : 'fallo', valor };
}
