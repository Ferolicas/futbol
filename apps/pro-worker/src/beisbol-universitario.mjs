// Béisbol universitario (primera división de la NCAA). ESPN da el calendario, los marcadores y las cuotas, pero las entradas y los jugadores solo de unos pocos partidos: salen de los datos abiertos de SportsDataverse
// (https://github.com/sportsdataverse/sportsdataverse-data, CC-BY-4.0), con las actas oficiales de todos los partidos. Se publican cada mañana, de febrero a junio, con la temporada entera.
import { q } from './db.mjs';
import { cambioHoy, conFaltas, faltanHoy, guardable, seguirPlantillas } from './bajas.mjs';
import { seguirEstadios } from './beisbol-abiertos.mjs';
import { filasActa } from './beisbol-jugadores.mjs';
import { columnas, descargar, publicado } from './nba-abiertos.mjs';

const DEPORTE = 'ncaabe'; const DIA = 864e5; const PRIMERA = 2024; // la primera temporada con las estadísticas de los jugadores
const suma = (v) => v.reduce((a, b) => a + b, 0); const red = (x) => Math.round(x * 1e4) / 1e4; const num = (v) => Number(v ?? 0);
const ENTRADAS = (t) => `ncaa_baseball_linescore/ncaa_baseball_linescore_${t}.parquet`; const JUGADORES = (t) => `ncaa_baseball_player_stats/ncaa_baseball_player_stats_${t}.parquet`; const PLANTILLAS = (t) => `ncaa_baseball_rosters/ncaa_baseball_rosters_${t}.parquet`; const EQUIPOS = 'ncaa_baseball_crosswalk/ncaa_baseball_espn_team_crosswalk.parquet';
const BATEO = ['ab', 'r', 'h', '2b', '3b', 'hr', 'rbi', 'bb', 'hbp', 'k', 'sf', 'sh', 'sb', 'cs', 'ibb', 'opp_dp', 'picked']; const LANZA = ['ip', 'er', 'so', 'hr_a', 'wp', 'bk', 'pickoffs', 'bf']; const DEFENSA = ['po', 'a', 'tc', 'e', 'pb', 'sba', 'csb', 'idp', 'tp'];
const COL = { entradas: ['contest_id', 'team', 'home_away', 'inning', 'runs', 'runs_total', 'errors', 'game_date', 'espn_game_id', 'venue'], jugadores: ['contest_id', 'team_id', 'number', 'name', 'position', 'category', ...BATEO, ...LANZA, ...DEFENSA], plantillas: ['team_id', 'player_id', 'player_name'], equipos: ['season', 'ncaa_team', 'ncaa_season_team_id', 'espn_team_id'] };

// Los que ESPN no tiene (rivales de otras divisiones) llevan un número sacado de su nombre, siempre el mismo.
export const idSuelto = (nombre) => { let h = 2166136261; for (const c of nombre) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0; return 1e9 + (h % 1e9); };
// "02/13/2026 09:00 PM", hora de Nueva York (sin hora, "TBA": las 15:00) → instante. En invierno son 5 horas menos y en verano 4.
const HORA_NY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' });
export function instante(fecha) {
  const [, mm, dd, aa] = fecha.match(/^(\d\d)\/(\d\d)\/(\d{4})/).map(Number); const h = fecha.match(/ (\d+):(\d+) (AM|PM)/); const minutos = h ? ((Number(h[1]) % 12) + (h[3] === 'PM' ? 12 : 0)) * 60 + Number(h[2]) : 900;
  const u = Date.UTC(aa, mm - 1, dd); const ver = Number(HORA_NY.format(u + 17 * 36e5)); return u + (17 - ver) * 36e5 + minutos * 6e4;
}
const outs = (ip) => { const [a, b] = String(ip ?? '0').split('.'); return num(a) * 3 + num(b); }; // "5.1": cinco entradas y un out

// Los ficheros de una temporada → [{ id, espn, inicio, estadio, nombres, equipos, equipoNcaa, final, errores, entradas: [[…], […]], bateo: [totales, totales], lanza: [totales, totales], defensa: [totales, totales], bateadores: [[…], […]], lanzadores: [[…], […]] }], [local, visitante], en orden. Función pura.
export function partidosUniversitarios(t, { entradas: l, jugadores: p, equipos: e }) {
  const conocidos = new Map(); for (let i = 0; i < e.n; i++) if (e.season[i] === t) conocidos.set(e.ncaa_team[i], { espn: num(e.espn_team_id[i]) || null, ncaa: e.ncaa_season_team_id[i] });
  const m = new Map();
  for (let i = 0; i < l.n; i++) {
    const id = l.contest_id[i]; const g = m.get(id) ?? m.set(id, { id, espn: num(l.espn_game_id[i]) || null, inicio: instante(l.game_date[i]), estadio: l.venue[i], nombres: [null, null], final: [0, 0], errores: [0, 0], entradas: [[], []], bateo: [null, null], lanza: [null, null], defensa: [null, null], bateadores: [[], []], lanzadores: [[], []] }).get(id);
    const k = l.home_away[i] === 'home' ? 0 : 1; g.nombres[k] = l.team[i]; g.final[k] = num(l.runs_total[i]); g.errores[k] = num(l.errors[i]); if (l.runs[i] !== null) g.entradas[k][l.inning[i] - 1] = num(l.runs[i]);
  }
  const lee = (l, i) => Object.fromEntries(l.map((c) => [c, num(p[c]?.[i])])); const lanza = (i) => ({ outs: outs(p.ip[i]), hits: num(p.h[i]), carreras: num(p.er[i]), bases: num(p.bb[i]), ponches: num(p.so[i]), jonrones: num(p.hr_a[i]) });
  const lados = new Map(); // cada acta numera a sus dos equipos: la fila sin dorsal que se llama como el equipo es la de los totales
  for (let i = 0; i < p.n; i++) if (p.category[i] === 'batting' && p.number[i] === null) { const g = m.get(p.contest_id[i]); const k = g ? g.nombres.indexOf(p.name[i]) : -1; if (k >= 0) { lados.set(`${p.contest_id[i]}|${p.team_id[i]}`, k); g.bateo[k] = lee(BATEO, i); } }
  const deDefensa = new Map(); for (let i = 0; i < p.n; i++) if (p.category[i] === 'fielding') deDefensa.set(`${p.contest_id[i]}|${p.team_id[i]}|${p.number[i]}|${p.name[i]}`, i); const nada = lee(DEFENSA, -1);
  for (let i = 0; i < p.n; i++) {
    const k = lados.get(`${p.contest_id[i]}|${p.team_id[i]}`); if (k === undefined || p.category[i] === 'fielding') continue; const g = m.get(p.contest_id[i]); const d = p.category[i] === 'batting' ? deDefensa.get(`${p.contest_id[i]}|${p.team_id[i]}|${p.number[i]}|${p.name[i]}`) : undefined; if (p.number[i] === null && p.name[i] === g.nombres[k]) { if (p.category[i] === 'pitching') g.lanza[k] = { ...lanza(i), ...lee(['wp', 'bk', 'pickoffs', 'bf'], i) }; else if (d !== undefined) g.defensa[k] = lee(DEFENSA, d); continue; }
    if (p.category[i] === 'batting') { if (p.ab[i] !== null) g.bateadores[k].push({ nombre: p.name[i], posicion: p.position[i], ...lee(BATEO, i), ...(d === undefined ? nada : lee(DEFENSA, d)) }); } else g.lanzadores[k].push({ nombre: p.name[i], ...lanza(i) });
  }
  const r = [...m.values()].filter((g) => g.nombres.every(Boolean) && g.final[0] !== g.final[1]); for (const g of r) { g.equipos = g.nombres.map((n) => conocidos.get(n)?.espn ?? idSuelto(n)); g.equipoNcaa = g.nombres.map((n) => conocidos.get(n)?.ncaa ?? null); }
  return neutrales(r.sort((a, b) => a.inicio - b.inicio || a.id - b.id));
}
// Campo neutral: el que figura como local no juega casi nunca en ese estadio.
function neutrales(l) {
  const casa = new Map(); for (const g of l) { const c = casa.get(g.equipos[0]) ?? casa.set(g.equipos[0], new Map()).get(g.equipos[0]); c.set(g.estadio, (c.get(g.estadio) ?? 0) + 1); }
  for (const g of l) { const c = casa.get(g.equipos[0]); g.neutral = c.get(g.estadio) < 3 && Math.max(...c.values()) >= 8; } return l;
}

// ───────── los indicadores de cada equipo en cada partido ─────────
const entre = (a, b) => (b > 0 ? a / b : null); const extrabase = (c) => c['2b'] + c['3b'] + c.hr; const bases = (c) => c.h + c['2b'] + 2 * c['3b'] + 3 * c.hr; const turnos = (c) => c.ab + c.bb + c.hbp + c.sf + c.sh; const embasados = (c) => c.h + c.bb + c.hbp; const embasado = (c) => entre(embasados(c), turnos(c) - c.sh); const slugging = (c) => entre(bases(c), c.ab);
// c: lo que hizo al batear; r: sus carreras; e: los errores del rival; l: lo que hicieron los lanzadores del rival. Los del rival son los que concede.
const ATAQUE = {
  carreras: (c, r) => r, hits: (c) => c.h, sencillos: (c) => c.h - extrabase(c), dobles: (c) => c['2b'], triples: (c) => c['3b'], jonrones: (c) => c.hr, extrabase, bases, impulsadas: (c) => c.rbi, boletos: (c) => c.bb, intencionados: (c) => c.ibb, golpeados: (c) => c.hbp, ponches: (c) => c.k, turnos, oficiales: (c) => c.ab, robos: (c) => c.sb, cazados: (c) => c.cs, sorprendidos: (c) => c.picked, sacrificios: (c) => c.sf, toques: (c) => c.sh, dobles_matanzas: (c) => c.opp_dp, errores: (c, r, e) => e,
  media: (c) => entre(c.h, c.ab), embasado, slugging, ops: (c) => embasado(c) + slugging(c), poder: (c) => entre(bases(c) - c.h, c.ab), babip: (c) => entre(c.h - c.hr, c.ab - c.k - c.hr + c.sf), ponches_turno: (c) => entre(c.k, turnos(c)), boletos_turno: (c) => entre(c.bb, turnos(c)), jonrones_turno: (c) => entre(c.hr, turnos(c)), jonrones_oficial: (c) => entre(c.hr, c.ab), ponches_boleto: (c) => entre(c.k, c.bb), extrabase_turno: (c) => entre(extrabase(c), turnos(c)), carreras_embasado: (c, r) => entre(r, embasados(c)), robos_embasado: (c) => entre(c.sb, embasados(c)), robos_acierto: (c) => entre(c.sb, c.sb + c.cs),
  en_base: (c, r, e, l) => l && Math.max(0, turnos(c) - r - l.outs), limpias: (c, r, e, l) => l?.carreras, descontrolados: (c, r, e, l) => l?.wp, balks: (c, r, e, l) => l?.bk, carreras_entrada: (c, r, e, l) => entre(r, l?.outs), limpias_entrada: (c, r, e, l) => entre(l?.carreras, l?.outs), embasados_entrada: (c, r, e, l) => entre(c.h + c.bb, l?.outs), hits_entrada: (c, r, e, l) => entre(c.h, l?.outs), ponches_entrada: (c, r, e, l) => entre(c.k, l?.outs), boletos_entrada: (c, r, e, l) => entre(c.bb, l?.outs), jonrones_entrada: (c, r, e, l) => entre(c.hr, l?.outs),
};
// d: su defensa; g: { gana, completo, blanqueo, calidad }, sus lanzadores.
const PROPIOS = { lances: (d) => d.tc, puestas: (d) => d.po, asistencias: (d) => d.a, fildeo: (d) => entre(d.tc - d.e, d.tc), rango: (d) => entre(d.po + d.a, d.po), jugadas_dobles: (d) => d.idp, jugadas_triples: (d) => d.tp, pasados: (d) => d.pb, gana: (d, g) => g.gana, completo: (d, g) => g.completo, blanqueo: (d, g) => g.blanqueo, calidad: (d, g) => g.calidad };
export const NOMBRES_UNIVERSITARIO = [...Object.keys(ATAQUE), ...Object.keys(PROPIOS)];
export const indicadoresUniversitarios = (c, carreras, errores, { lanza = null, defensa = null, propio = {} } = {}) => { const r = {}; const poner = (k, v) => { if (Number.isFinite(v)) r[k] = red(v); }; for (const [k, f] of Object.entries(ATAQUE)) poner(k, f(c, carreras, errores, lanza)); if (defensa) for (const [k, f] of Object.entries(PROPIOS)) poner(k, f(defensa, propio)); return r; };
const propioDe = (g, k) => { const [abre, ...resto] = g.lanzadores[k]; return { gana: g.final[k] > g.final[1 - k] ? 1 : 0, completo: abre && !resto.length ? 1 : 0, blanqueo: g.final[1 - k] ? 0 : 1, calidad: abre?.outs >= 18 && abre.carreras <= 3 ? 1 : 0 }; };
const datosDe = (l) => new Map(l.flatMap((g) => (g.bateo.every(Boolean) ? g.equipos.map((e, k) => [`${g.id}|${e}`, indicadoresUniversitarios(g.bateo[k], g.final[k], g.errores[1 - k], { lanza: g.lanza[1 - k], defensa: g.defensa[k], propio: propioDe(g, k) })]) : [])));

// ───────── lo que cambia ese día ─────────
// El estadio y el día de la semana: los buenos lanzadores abren los fines de semana y, entre semana, hay más carreras. El abridor no se anuncia; medido con el de verdad, tampoco mejora el pronóstico.
const diaSemana = (inicio) => new Date(new Date(inicio).getTime() - 10 * 36e5).getUTCDay(); // el día de Estados Unidos, aunque allí se acabe de madrugada
const rasgosHoy = (estadio, inicio) => { const d = diaSemana(inicio); return { dif: [], suma: [estadio, [1, 2, 3].includes(d) ? 1 : 0, [4, 5].includes(d) ? 1 : 0] }; };
// Los bateadores que faltan: nadie publica la lista, así que cuenta como baja el fijo que lleva SIN_JUGAR partidos seguidos sin salir. Cada uno vale las carreras que añade en un partido (lo que suele valer cada jugada).
const SIN_JUGAR = 8; const PLANTILLA = { columnas: 1, vida: 20, freno: 10, ventana: 50 }; const carrerasDe = (b) => 0.47 * (b.h - b['2b'] - b['3b'] - b.hr) + 0.77 * b['2b'] + 1.04 * b['3b'] + 1.4 * b.hr + 0.31 * b.bb + 0.33 * b.hbp + 0.15 * b.sb - 0.2 * (b.ab - b.h);
const batearon = (g, k) => g.bateadores[k].filter((b) => b.ab + b.bb + b.hbp > 0).map((b) => ({ id: b.nombre, v: [carrerasDe(b)] }));
export const hoyUniversitario = (extra, { equipos, neutral, inicio, bajas }) => conFaltas(rasgosHoy(neutral ? 0 : extra.estadios[equipos[0]] ?? 0, inicio), equipos.map((e) => cambioHoy(extra.plantillas?.[e], 1, faltanHoy(extra.plantillas?.[e], e, bajas, SIN_JUGAR))));

// ───────── lo que usa rival-indicadores.mjs ─────────
export async function publicadoUniversitario(deporte, t) {
  const de = async (x) => (await Promise.all([ENTRADAS, JUGADORES, PLANTILLAS].map((f) => publicado(f(x))))).map((y) => new Date(y).toISOString()).join('|');
  try { return `${t}:${await de(t)}`; } catch (e) { if (!/HTTP 404/.test(e.message)) throw e; return `${t}:${await de(t - 1)}`; }
}
async function leer(t, equipos) {
  const [entradas, jugadores] = await Promise.all([ENTRADAS(t), JUGADORES(t)].map(descargar)); if (!entradas || !jugadores) return null;
  return partidosUniversitarios(t, { entradas: await columnas(entradas, COL.entradas), jugadores: await columnas(jugadores, COL.jugadores), equipos });
}
// Un número para cada jugador, el mismo todas las temporadas: por su nombre si en ninguna lo comparte con otro, aunque haya cambiado de universidad; si no, por su nombre y su equipo. de(temporada, nombre, equipo) → número de momento; cerrar() → { nombres: Map número → nombre, numero(de momento) → el definitivo }, cuando ya se han visto todos.
export function numerar() {
  const vistos = new Map(); const lista = []; const donde = new Map(); const repetidos = new Set();
  return {
    de(t, nombre, equipo) { const c = `${nombre}|${equipo}`; let i = vistos.get(c); if (i === undefined) { vistos.set(c, i = lista.length); lista.push([nombre, c]); } const x = donde.get(`${t}|${nombre}`); if (x === undefined) donde.set(`${t}|${nombre}`, equipo); else if (x !== equipo) repetidos.add(nombre); return i; },
    cerrar() { const ids = new Map(); const nombres = new Map(); const final = lista.map(([nombre, c]) => { const k = repetidos.has(nombre) ? c : nombre; let id = ids.get(k); if (!id) { ids.set(k, id = ids.size + 1); nombres.set(id, nombre); } return id; }); return { nombres, numero: (i) => final[i] }; },
  };
}
export async function temporadasUniversitario(deporte, desde, hasta) {
  const equipos = await columnas(await descargar(EQUIPOS), COL.equipos); const temporadas = []; const estadios = seguirEstadios({ media: 13, freno: 20 }); const plantillas = seguirPlantillas(PLANTILLA); const numeros = numerar(); let ultimo = 0;
  for (let t = Math.max(desde, PRIMERA); t <= hasta; t++) { // de una en una: las actas enteras de varias temporadas no caben
    const l = await leer(t, equipos); if (!l && t < hasta) throw new Error(`Béisbol universitario ${t}: no está publicada`); if (t === hasta && l) { await guardar(t, l); l.sort((a, b) => a.inicio - b.inicio || a.id - b.id); } const juegos = l ?? [];
    const hoy = new Map(); const del = new Map(); const gente = new Map();
    for (const g of juegos) { const estadio = g.neutral ? 0 : estadios.de(g.equipos[0], g.inicio); del.set(g.id, [estadio]); hoy.set(g.id, conFaltas(rasgosHoy(estadio, g.inicio), g.equipos.map((e) => plantillas.previsto(e, SIN_JUGAR)))); g.equipos.forEach((e, k) => { const b = batearon(g, k); if (b.length) plantillas.sumar(e, b); gente.set(`${g.id}|${e}`, filasActa(g.bateadores[k], (n) => numeros.de(t, n, e))); }); estadios.sumar(g.equipos, g.inicio, suma(g.final), g.neutral); ultimo = g.inicio; }
    temporadas.push({ t, datos: datosDe(juegos), hoy, del, gente, juegos: juegos.map((g) => { const nueve = g.entradas.map((x) => Array.from({ length: 9 }, (_, i) => x[i] ?? 0)); return { id: g.id, inicio: g.inicio, equipos: g.equipos, neutral: g.neutral, q: nueve, extra: nueve.map((x, k) => g.final[k] - suma(x)) }; }) });
  }
  const { nombres, numero } = numeros.cerrar(); for (const { gente } of temporadas) for (const l of gente.values()) for (const f of l) f.id = numero(f.id);
  const extra = { estadios: estadios.todos(Math.max(ultimo, Date.now())), plantillas: Object.fromEntries([...new Set(temporadas.at(-1).juegos.concat(temporadas.at(-2)?.juegos ?? []).flatMap((g) => g.equipos))].map((e) => [e, guardable(plantillas.plantilla(e))]).filter(([, l]) => l.length)) }; return { temporadas, extra, nombres, casa: Object.fromEntries(Object.entries(extra.estadios).map(([e, n]) => [e, [n]])) };
}

// ───────── a la base de datos ─────────
// A cada partido del fichero, el suyo de ESPN: por su número o, si no lo trae, por el día (uno antes o después), los dos equipos y el resultado. deEspn: los de la base. Pone g.id, g.equipos, g.inicio y g.neutral como están en la base (y todo al revés si allí el local es el otro). Devuelve los que ESPN no tiene. Función pura.
export function casar(l, deEspn) {
  const porId = new Map(deEspn.map((p) => [p.id, p])); const dia = (i) => Math.floor((i - 10 * 36e5) / DIA); const clave = (d, a, b, x, y) => [d, ...(a < b ? [a, b, x, y] : [b, a, y, x])].join('|'); const porClave = Map.groupBy(deEspn.filter((p) => p.estado === 'final'), (p) => clave(dia(p.inicio), p.local_id, p.visitante_id, p.puntos_local, p.puntos_visitante)); const usados = new Set(); const sueltos = [];
  const poner = (g, p) => { usados.add(p.id); g.contest = g.id; g.id = p.id; g.inicio = p.inicio; g.neutral = p.neutral; const mismos = g.equipos[0] === p.local_id || g.equipos[1] === p.visitante_id; const alReves = !mismos && (g.equipos[0] === p.visitante_id || g.equipos[1] === p.local_id); if (alReves) for (const c of ['nombres', 'final', 'errores', 'entradas', 'bateo', 'lanza', 'defensa', 'bateadores', 'lanzadores', 'equipoNcaa']) g[c].reverse(); g.equipos = [p.local_id, p.visitante_id]; };
  const resto = []; for (const g of l) { const p = porId.get(g.espn); if (p && !usados.has(p.id)) poner(g, p); else resto.push(g); }
  for (const g of resto) { const p = [0, -1, 1].flatMap((d) => porClave.get(clave(dia(g.inicio) + d, ...g.equipos, ...g.final)) ?? []).find((x) => !usados.has(x.id)); if (p) poner(g, p); else sueltos.push(g); }
  return sueltos;
}
const estadisticasDe = (b) => ({ turnos: b.ab + b.bb, hits: b.h, carreras: b.r, impulsadas: b.rbi, jonrones: b.hr, bases: b.bb, ponches: b.k, dobles: b['2b'], triples: b['3b'], robos: b.sb });
// Los jugadores de un partido, como los de la MLB (cajaMlb): { id: { equipo, titular, stats } }. ids: Map 'equipo de la NCAA|nombre' → id. Titular: el que tuvo tres turnos o más y el lanzador que abrió. Función pura.
export function jugadoresDe(g, ids) {
  const r = new Map(); const de = (k, nombre) => { const id = ids.get(`${g.equipoNcaa[k]}|${nombre}`); return id ? r.get(id) ?? r.set(id, { jugador_id: id, nombre, equipo_id: g.equipos[k], titular: false, stats: {} }).get(id) : null; };
  for (const k of [0, 1]) { for (const b of g.bateadores[k]) { const s = estadisticasDe(b); const j = s.turnos ? de(k, b.nombre) : null; if (j) { Object.assign(j.stats, s); j.titular ||= s.turnos >= 3; } } g.lanzadores[k].forEach((x, i) => { const j = de(k, x.nombre); if (j) { Object.assign(j.stats, { outs: x.outs, p_hits: x.hits, p_carreras: x.carreras, p_bases: x.bases, p_ponches: x.ponches, p_jonrones: x.jonrones, ...(i ? {} : { abre: x.outs }) }); j.titular ||= !i; } }); }
  return [...r.values()];
}
const trozos = (l, n) => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));
// Lo que falta en la base de la temporada en curso: las entradas y los jugadores de los partidos de ESPN, y enteros los que ESPN no tiene (aparte: no salen en la web, pero cuentan en los promedios).
async function guardar(t, l) {
  const { rows } = await q("SELECT id, inicio, estado, neutral, local_id, visitante_id, puntos_local, puntos_visitante FROM dep_partidos WHERE deporte = $1 AND temporada = $2 AND NOT aparte AND inicio < now()", [DEPORTE, t]);
  const sueltos = casar(l, rows.map((p) => ({ ...p, inicio: new Date(p.inicio).getTime() }))); const suelto = new Set(sueltos.map((g) => g.id)); const plantilla = await columnas(await descargar(PLANTILLAS(t)), COL.plantillas); const ids = new Map(); for (let i = 0; i < plantilla.n; i++) ids.set(`${plantilla.team_id[i]}|${plantilla.player_name[i]}`, plantilla.player_id[i]);
  await q(`INSERT INTO dep_equipos (deporte, id, nombre, abreviatura) SELECT DISTINCT ON (id) $1, id, nombre, nombre FROM jsonb_to_recordset($2::jsonb) AS x(id int, nombre text) ON CONFLICT DO NOTHING`, [DEPORTE, JSON.stringify(sueltos.flatMap((g) => g.equipos.map((id, k) => ({ id, nombre: g.nombres[k] }))))]);
  await q('DELETE FROM equipo_partido WHERE deporte = $1 AND partido_id = ANY($2)', [DEPORTE, l.filter((g) => !suelto.has(g.id)).map((g) => g.contest)]); await q('DELETE FROM dep_partidos WHERE deporte = $1 AND aparte AND id = ANY($2)', [DEPORTE, l.filter((g) => !suelto.has(g.id)).map((g) => g.contest)]); // los que ESPN no tenía y ahora sí
  const F = 'x(id int, inicio timestamptz, neutral boolean, local int, visitante int, pl int, pv int)'; const filas = (gs) => JSON.stringify(gs.map((g) => ({ id: g.id, inicio: new Date(g.inicio).toISOString(), neutral: g.neutral, local: g.equipos[0], visitante: g.equipos[1], pl: g.final[0], pv: g.final[1] })));
  await q(`INSERT INTO dep_partidos AS p (deporte, id, temporada, inicio, estado, local_id, visitante_id, puntos_local, puntos_visitante, neutral, con_caja, aparte, finalizado_en) SELECT $1, id, $3, inicio, 'final', local, visitante, pl, pv, neutral, true, true, now() FROM jsonb_to_recordset($2::jsonb) AS ${F}
    ON CONFLICT (deporte, id) DO UPDATE SET puntos_local = EXCLUDED.puntos_local, puntos_visitante = EXCLUDED.puntos_visitante WHERE (p.puntos_local, p.puntos_visitante) IS DISTINCT FROM (EXCLUDED.puntos_local, EXCLUDED.puntos_visitante)`, [DEPORTE, filas(sueltos), t]);
  await q(`UPDATE dep_partidos p SET estado = 'final', con_caja = true, puntos_local = x.pl, puntos_visitante = x.pv, finalizado_en = COALESCE(p.finalizado_en, now()) FROM jsonb_to_recordset($2::jsonb) AS ${F} WHERE p.deporte = $1 AND p.id = x.id AND (p.estado, p.con_caja, p.puntos_local, p.puntos_visitante) IS DISTINCT FROM ('final', true, x.pl, x.pv)`, [DEPORTE, filas(l.filter((g) => !suelto.has(g.id)))]);
  const periodos = l.flatMap((g) => g.equipos.flatMap((e, k) => g.entradas[k].flatMap((n, i) => (n === undefined ? [] : [{ p: g.id, e, n: i + 1, c: n }]))));
  for (const x of trozos(periodos, 40000)) await q(`INSERT INTO dep_partido_periodos AS c (deporte, partido_id, equipo_id, periodo, puntos) SELECT $1, p, e, n, c FROM jsonb_to_recordset($2::jsonb) AS x(p int, e int, n int, c int) ON CONFLICT (deporte, partido_id, equipo_id, periodo) DO UPDATE SET puntos = EXCLUDED.puntos WHERE c.puntos <> EXCLUDED.puntos`, [DEPORTE, JSON.stringify(x)]);
  const jugadores = l.flatMap((g) => jugadoresDe(g, ids).map((j) => ({ p: g.id, ...j })));
  for (const x of trozos([...new Map(jugadores.map((j) => [j.jugador_id, { id: j.jugador_id, nombre: j.nombre, e: j.equipo_id }])).values()], 20000)) await q(`INSERT INTO dep_jugadores AS j (deporte, id, nombre, equipo_id) SELECT $1, id, nombre, e FROM jsonb_to_recordset($2::jsonb) AS x(id int, nombre text, e int) ON CONFLICT (deporte, id) DO UPDATE SET nombre = EXCLUDED.nombre, equipo_id = EXCLUDED.equipo_id WHERE (j.nombre, j.equipo_id) IS DISTINCT FROM (EXCLUDED.nombre, EXCLUDED.equipo_id)`, [DEPORTE, JSON.stringify(x)]);
  for (const x of trozos(jugadores, 20000)) await q(`INSERT INTO dep_jugador_partido AS j (deporte, partido_id, jugador_id, equipo_id, titular, stats) SELECT $1, p, jugador_id, equipo_id, titular, stats FROM jsonb_to_recordset($2::jsonb) AS x(p int, jugador_id int, equipo_id int, titular boolean, stats jsonb)
    ON CONFLICT (deporte, partido_id, jugador_id) DO UPDATE SET equipo_id = EXCLUDED.equipo_id, titular = EXCLUDED.titular, stats = EXCLUDED.stats WHERE (j.equipo_id, j.titular, j.stats) IS DISTINCT FROM (EXCLUDED.equipo_id, EXCLUDED.titular, EXCLUDED.stats)`, [DEPORTE, JSON.stringify(x)]);
}
