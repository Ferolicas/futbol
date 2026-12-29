// El directo rápido del fútbol: ESPN publica entre medio minuto y dos minutos tarde. Goles, córners y tarjetas salen de PAF; remates, remates a puerta, faltas, cambios, penaltis, quién marca y las cifras de cada jugador, de 365Scores (futbol-rapido.mjs).
// Va por encima de lo guardado de ESPN y solo mientras se juega: los picks se resuelven siempre con lo de ESPN. Si una fuente falta, se para o no cuadra, vale ESPN. Lógica pura: la usan el motor y la web.
import { limpio } from './futbol-enlace.mjs';

const VALE = 60000; // sin contestar ese tiempo, una fuente ya no vale
const SIN_CUADRAR = 240000; // lo que puede ir distinta de ESPN: si es el marcador, más es que se ha parado o que no es ese partido
const ent = (v) => { const n = v === null || v === '' ? NaN : Number(v); return Number.isInteger(n) && n >= 0 ? n : null; }; const dos = (a, b) => (a === null || b === null ? null : [a, b]);

// ───────── lectura ─────────
export function leerPaf(x) {
  const s = x.liveData?.statistics?.football; const m = x.liveData?.score; const de = (k) => dos(ent(s?.home?.[k]), ent(s?.away?.[k]));
  return { goles: m && !/PEN/i.test(x.liveData.matchClock?.periodId ?? '') ? dos(ent(m.home), ent(m.away)) : null, corners: de('corners'), amarillas: de('yellowCards'), rojas: de('redCards') };
}
const CIFRAS = { 3: 'tiros', 4: 'tiros_puerta', 12: 'faltas', 29: 'cambios' }; // los números de cada dato en 365Scores
export function leer365(j) {
  const g = j?.games?.[0]; if (!g) return null; const equipos = [g.homeCompetitor, g.awayCompetitor]; const r = { goles: dos(ent(equipos[0]?.score), ent(equipos[1]?.score)) };
  for (const [id, k] of Object.entries(CIFRAS)) { const l = (j.statistics ?? []).filter((x) => x.id === Number(id)); r[k] = l.length ? equipos.map((e) => ent(l.find((x) => x.competitorId === e.id)?.value ?? 0) ?? 0) : null; }
  return r;
}
const SUCESOS = { 1: 'gol', 2: 'amarilla', 3: 'roja', 6: 'fallado', 11: 'anulado', 1000: 'cambio' }; const GOL = { 2: 'Own Goal', 3: 'Penalty' }; const TANDA = 11; // los de la tanda de penaltis no son goles del partido
// Lo que ha pasado en un partido, en orden. En los cambios, jugador es el que entra y otro el que sale. El gol en propia puerta es del equipo al que le cuenta.
export function sucesos365(g) {
  const n = new Map((g?.members ?? []).map((m) => [m.id, m.name])); const lado = (id) => [g.homeCompetitor?.id, g.awayCompetitor?.id].indexOf(id);
  return [...(g?.events ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).filter((e) => SUCESOS[e.eventType?.id] && e.stageId !== TANDA && lado(e.competitorId) >= 0).map((e) => ({ tipo: SUCESOS[e.eventType.id], lado: lado(e.competitorId), min: String(e.gameTimeDisplay ?? '').replaceAll("'", '').trim(), jugador: n.get(e.playerId) ?? null, otro: n.get(e.extraPlayers?.[0]) ?? null, detalle: (e.eventType.id === 1 && GOL[e.eventType.subTypeId]) || null }));
}
// Las cifras de los jugadores que ya llevan algo. Las entradas no: 365Scores solo cuenta las ganadas.
const DE_JUGADOR = { 27: 'goles', 26: 'asistencias', 3: 'tiros', 4: 'tiros_puerta', 42: 'faltas_cometidas', 23: 'paradas' };
export function jugadores365(g) {
  const n = new Map((g?.members ?? []).map((m) => [m.id, m.name])); const suyas = (x) => Object.fromEntries((x.stats ?? []).filter((s) => DE_JUGADOR[s.type] && parseInt(s.value, 10) > 0).map((s) => [DE_JUGADOR[s.type], parseInt(s.value, 10)]));
  return [g?.homeCompetitor, g?.awayCompetitor].flatMap((l, lado) => (l?.lineups?.members ?? []).filter((x) => n.get(x.id)).map((x) => ({ n: n.get(x.id), lado, s: suyas(x) })).filter((x) => Object.keys(x.s).length));
}
// Los penaltis pitados, del texto del partido: cada uno sale dos veces, por quien lo comete y por quien lo recibe.
export const penaltis365 = (j) => (j?.Messages ?? []).filter((m) => m.Type === 25 || m.Type === 28).map((m) => ({ min: parseInt(m.Timeline, 10) || 0, texto: String(m.Comment ?? 'Penalti').slice(0, 200) })).sort((a, b) => a.min - b.min).filter((m, i, l) => !i || m.min - l[i - 1].min > 2);
const volver = (d) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'number') ? [v[1], v[0]] : v])); // en la otra fuente el campo está cambiado
export const girar = (d, alreves) => (d && alreves ? volver(d) : d);

// ───────── qué partido es ─────────
const CLASE = (n) => `${/\((w|f)\)|\b(women|femenino|feminino|femminile|ladies|w)$/i.test(n.trim()) ? 'f' : ''}${n.match(/\b(?:U|Sub)-?\s?(\d\d)\b/i)?.[1] ?? ''}${/\b(ii|b|reserves?)$/i.test(n.trim()) ? 'b' : ''}`; // femenino, juvenil o filial
const VACIAS = new Set(['fc', 'cf', 'sc', 'ac', 'afc', 'cd', 'ud', 'sd', 'fk', 'sk', 'bk', 'if', 'the', 'de', 'club', 'women', 'w', 'f']); const palabras = (n) => limpio(n).split(' ').filter((p) => p && !VACIAS.has(p));
const siglas = (l) => l.map((p) => p[0]).join(''); const casi = (a, b) => a === b || (Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a)));
// Cuánto se parecen dos nombres de equipo, de 0 a 1: la parte del más corto que está en el otro («Sheffield Utd», «QPR»…).
export function seParecen(a, b) {
  const x = palabras(a); const y = palabras(b); if (!x.length || !y.length) return 0; const [c, l] = x.length <= y.length ? [x, y] : [y, x]; if (c.length === 1 && l.length > 1 && c[0] === siglas(l)) return 1;
  return c.filter((p) => l.some((z) => casi(p, z) || (p === 'utd' && z === 'united') || (z === 'utd' && p === 'united'))).length / c.length;
}
// partidos: [{ id, t, local, visitante, femenino }]; otros: [{ id, t, local, visitante }], los de la otra fuente. Mismo saque, los dos equipos parecidos (o uno igual y ningún otro candidato) y sin dudas. Map id → { id: el de la otra, alreves }.
export function enlazarDirecto(partidos, otros) {
  const puntos = [];
  for (const p of partidos) {
    const clase = (n) => CLASE(n).replace('f', ''); const l = [];
    for (const o of otros) {
      if (Math.abs(o.t - p.t) > 20 * 60000 || !!p.femenino !== (CLASE(o.local).includes('f') || CLASE(o.visitante).includes('f') || !!o.femenino)) continue;
      for (const alreves of [false, true]) { const [a, b] = alreves ? [o.visitante, o.local] : [o.local, o.visitante]; if (clase(p.local) !== clase(a) || clase(p.visitante) !== clase(b)) continue; const s = [seParecen(p.local, a), seParecen(p.visitante, b)]; if (Math.max(...s) >= 0.99) l.push({ o: o.id, alreves, v: s[0] + s[1], los2: Math.min(...s) >= 0.5 }); }
    }
    l.sort((a, b) => b.v - a.v); const [x, y] = l; if (x && (x.los2 ? !y || x.v > y.v : !y)) puntos.push([p.id, x]);
  }
  const r = new Map(); const usados = new Set(); for (const [id, x] of puntos.sort((a, b) => b[1].v - a[1].v)) if (!usados.has(x.o)) { usados.add(x.o); r.set(id, { id: x.o, alreves: x.alreves }); } return r;
}

// ───────── lo último de una fuente ─────────
// Junta lo que acaba de decir una fuente con lo que decía. desde: cuándo cambió cada dato. Devuelve { datos, cambia }.
export function actualizar(antes, nueva, ahora) {
  const datos = { ...antes, t: ahora, desde: { ...antes?.desde } }; let cambia = false;
  for (const [k, v] of Object.entries(nueva)) { if (v === null) continue; if (JSON.stringify(antes?.[k]) !== JSON.stringify(v)) { cambia = true; datos.desde[k] = ahora; } datos[k] = v; } return { datos, cambia };
}

// ───────── lo que se enseña ─────────
const mayor = (a, b) => (a && b ? [Math.max(a[0], b[0]), Math.max(a[1], b[1])] : a ?? b ?? null);
const vale = (f, goles, ahora) => (f && ahora - f.t < VALE && (!f.goles || !goles || (f.goles[0] === goles[0] && f.goles[1] === goles[1]) || ahora - (f.desde?.goles ?? 0) < SIN_CUADRAR) ? f : null);
// p: { estado, estado_api, goles: [local, visitante] }. espn: lo guardado, { corners: [l, v], … }. rapido: { paf, s365 } de fut_rapido. Devuelve { cuentas, fuentes, s365 }.
export function vista(p, espn, rapido, ahora = Date.now()) {
  const jugando = p.estado === 'en_juego' && p.estado_api !== 'P'; const paf = jugando ? vale(rapido?.paf, p.goles, ahora) : null; const s365 = jugando ? vale(rapido?.s365, p.goles, ahora) : null; const cuentas = {}; const fuentes = {};
  // Lo rápido vale mientras es nuevo: si pasa ese tiempo y ESPN no lo confirma, es que lo cuentan distinto, y manda ESPN.
  const poner = (k, f, nombre) => { const suya = f?.[k] && (!espn[k] || ahora - (f.desde?.[k] ?? 0) < SIN_CUADRAR) ? f[k] : null; cuentas[k] = mayor(suya, espn[k] ?? null); fuentes[k] = suya ? nombre : 'espn'; };
  if (paf?.goles) { cuentas.goles = paf.goles; fuentes.goles = 'paf'; } else if (s365?.goles) { cuentas.goles = s365.goles; fuentes.goles = 's365'; } else { cuentas.goles = p.goles; fuentes.goles = 'espn'; }
  for (const k of ['corners', 'amarillas', 'rojas']) poner(k, paf, 'paf'); for (const k of ['tiros', 'tiros_puerta', 'faltas', 'cambios']) poner(k, s365, 's365'); return { cuentas, fuentes, s365 };
}
const DE_LA_CAJA = ['corners', 'amarillas', 'rojas', 'tiros', 'tiros_puerta', 'faltas'];
// Pone lo rápido en los partidos y en las estadísticas de los equipos que va a enseñar la web. rapidos: filas de fut_rapido. campos: cómo se llaman los goles en esos partidos.
export function ponerRapido(partidos, estadisticas, rapidos, ahora = Date.now(), campos = ['goles_local', 'goles_visitante']) {
  const de = new Map(rapidos.map((r) => [r.partido_id, r.datos])); const est = estadisticas.map((e) => ({ ...e })); const [gl, gv] = campos;
  const nuevos = partidos.map((p) => {
    const r = de.get(p.id); if (!r || p.estado !== 'en_juego') return p; const suyas = [p.local_id, p.visitante_id].map((id) => est.find((e) => e.partido_id === p.id && e.equipo_id === id)); const conCaja = suyas.every(Boolean);
    const { cuentas } = vista({ ...p, goles: [p[gl] ?? 0, p[gv] ?? 0] }, conCaja ? Object.fromEntries(DE_LA_CAJA.map((k) => [k, dos(suyas[0][k], suyas[1][k])])) : {}, r, ahora);
    if (conCaja) for (const k of DE_LA_CAJA) if (cuentas[k]) suyas.forEach((e, i) => { e[k] = cuentas[k][i]; }); return { ...p, [gl]: cuentas.goles[0], [gv]: cuentas.goles[1] };
  });
  return { partidos: nuevos, estadisticas: est };
}

// Quién es, entre los de su equipo, un jugador de 365Scores: el mismo nombre, el mismo apellido e inicial o un nombre dentro del otro («Vinícius Júnior», «Vinícius José»…). Si hay dos posibles, ninguno.
export function mismoJugador(nombre, suyos) {
  const w = limpio(nombre).split(' '); const con = (f) => suyos.filter((j) => f(limpio(j.jugador).split(' '))); const pruebas = [(y) => y.join(' ') === w.join(' '), (y) => y.at(-1) === w.at(-1) && y[0][0] === w[0][0], (y) => { const [a, b] = y.length < w.length ? [y, w] : [w, y]; return a.every((q) => b.includes(q)); }];
  for (const f of pruebas) { const l = con(f); if (l.length) return l.length === 1 ? l[0] : null; } return null;
}
// jugadores: las filas que va a enseñar la web, con lo de ESPN. Lo rápido solo sube una cifra.
export function ponerJugadores(partidos, jugadores, rapidos, ahora = Date.now()) {
  const r = jugadores.map((j) => ({ ...j })); const de = new Map(rapidos.map((x) => [x.partido_id, x.datos]));
  for (const p of partidos) {
    const f = p.estado === 'en_juego' ? vale(de.get(p.id)?.s365, [p.goles_local ?? 0, p.goles_visitante ?? 0], ahora) : null; if (!f?.jugadores) continue; const lados = [p.local_id, p.visitante_id].map((id) => r.filter((j) => j.partido_id === p.id && j.equipo_id === id));
    for (const x of f.jugadores) { const j = mismoJugador(x.n, lados[x.lado]); if (j) for (const [k, v] of Object.entries(x.s)) j[k] = Math.max(j[k] ?? 0, v); }
  }
  return r;
}

// ───────── lectura para los avisos ─────────
const DE_ESPN = (e) => (e.tipo === 'Goal' ? (e.detalle === 'Missed Penalty' ? 'fallado' : 'gol') : e.tipo === 'Card' ? (e.detalle === 'Red Card' ? 'roja' : 'amarilla') : e.tipo === 'subst' ? 'cambio' : null);
const CUANTOS = { goles: 'gol', cambios: 'cambio', amarillas: 'amarilla', rojas: 'roja', fallados: 'fallado' };
// p: la fila del partido, con los nombres de los equipos. est: sus dos filas de estadísticas (o undefined). ev: sus filas de fut_eventos. rapido: { paf, s365 } o undefined.
export function lecturaFutbol(p, est, ev, rapido, ahora = Date.now()) {
  const suyos = ev.flatMap((e) => { const tipo = DE_ESPN(e); const lado = [p.local_id, p.visitante_id].indexOf(e.equipo_id); return tipo && lado >= 0 ? [{ tipo, lado, min: e.extra ? `${e.minuto}+${e.extra}` : `${e.minuto}`, jugador: (tipo === 'cambio' ? e.asistente : e.jugador) ?? null, otro: tipo === 'cambio' ? e.jugador ?? null : null, detalle: ['Penalty', 'Own Goal'].includes(e.detalle) ? e.detalle : null }] : []; });
  const cuantos = (l, tipo) => [0, 1].map((i) => l.filter((e) => e.tipo === tipo && e.lado === i).length); const caja = est?.every(Boolean) ? est : null;
  const espn = { ...Object.fromEntries(DE_LA_CAJA.map((k) => [k, caja ? dos(caja[0][k], caja[1][k]) : null])), cambios: cuantos(suyos, 'cambio') }; espn.amarillas ??= cuantos(suyos, 'amarilla'); espn.rojas ??= cuantos(suyos, 'roja');
  const v = vista({ ...p, goles: [p.goles_local ?? 0, p.goles_visitante ?? 0] }, espn, rapido, ahora); const { cuentas, fuentes, s365 } = v; const sucesos = s365?.sucesos ?? suyos;
  cuentas.fallados = cuantos(sucesos, 'fallado'); fuentes.fallados = s365?.sucesos ? 's365' : 'espn'; fuentes.penaltis = s365?.penaltis ? 's365' : 'espn';
  const varios = ev.filter((e) => e.tipo === 'Var' && /^Penalty confirmed/.test(e.detalle ?? '')).map((e) => ({ min: e.minuto, texto: `Penalti para ${e.equipo_id === p.visitante_id ? p.visitante : p.local}` }));
  return { estado: p.estado, periodo: 0, marcador: cuentas.goles, equipos: [p.local, p.visitante], jugadores: {}, cuentas, fuentes, sucesos: sucesos.filter((e) => Object.values(CUANTOS).includes(e.tipo)), penaltis: s365?.penaltis ?? varios };
}
// Hasta dónde se ha avisado ya de cada dato: al cambiar de fuente la nueva puede ir por detrás, y no se avisa dos veces de lo mismo. Si la misma fuente lo baja (un gol anulado, un córner que no era), baja también.
export function topes(antes, ahora) {
  const r = {}; for (const [k, v] of Object.entries(ahora.cuentas)) { const t = antes?.topes?.[k] ?? null; r[k] = !v ? t : !t ? v : v.map((n, i) => (n >= t[i] || bajan(antes, ahora, k, i) ? n : t[i])); } return r;
}
export const bajan = (antes, ahora, k, i) => antes.fuentes?.[k] === ahora.fuentes[k] && ahora.cuentas[k][i] < (antes.cuentas?.[k]?.[i] ?? 0);
export const suceso = (lectura, k, i, n) => lectura.sucesos.filter((e) => e.tipo === CUANTOS[k] && e.lado === i)[n - 1] ?? null;
