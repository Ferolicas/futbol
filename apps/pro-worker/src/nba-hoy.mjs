// NBA: lo que se espera hoy en un partido entre dos equipos concretos, entero, por mitades y por cuartos. Cada parte tiene su propio cálculo: no se reparte el total. Cuentan:
// 1) La fuerza y el tono de cada equipo, en el partido y en esa parte (seguir, rival.mjs). 2) Cada estadística que hace y que le hacen (puntos, tiros, triples, libres, rebotes, asistencias, robos, tapones, pérdidas…), ajustada por los rivales que ha tenido, en la temporada y en las últimas semanas,
// y con ellas sus porcentajes (tiro, triple, libres), su ritmo y sus puntos por posesión. 3) Quién juega hoy, quién falta y quién vuelve, con todo lo que aporta cada uno. 4) La pista y el descanso.
// Cuánto cuenta cada cosa se mide con todos los partidos desde la temporada 2020-21, siempre con lo que se sabía antes de cada uno, y se vuelve a medir cada día con los de la noche anterior. Lógica pura.
import { EQUIPOS, puntosDe } from './equipos-calculo.mjs';
import { SISTEMAS, dia, elQueMenos, resolverPlana, seguir } from './rival.mjs';

const CFG = EQUIPOS.nba; export const PARTES = Object.keys(CFG.ambitos); const TROZO = Object.fromEntries(PARTES.map((a) => [a, CFG.ambitos[a].length / CFG.periodos])); const OBJETIVOS = PARTES.flatMap((a) => ['suma', 'dif'].map((que) => ({ a, que, clave: `${a}|${que}` })));
const suma = (v) => v.reduce((a, b) => a + b, 0); const media = (v) => suma(v) / v.length; const normal = (z) => { const t = 1 / (1 + 0.2316419 * Math.abs(z)); const p = Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return z > 0 ? 1 - p : p; };
const PREVIOS = 5; const MINIMO_CASOS = 1000; // partidos de cada equipo para que uno sirva de medida, y partidos medidos para predecir con ellos
const sistema = (que, a) => { const s = SISTEMAS.nba[que]; const t = TROZO[a]; return { ...s, freno: s.freno / t, flojos: s.flojos * t, ...(que === 'suma' ? { media: s.media * t } : { casa: s.casa * t }) }; }; // en una parte hay menos puntos y más azar
const enParte = (j, a) => (a === 'FG' ? j : { ...j, q: j.q.map((v) => CFG.ambitos[a].map((i) => v[i])), extra: [0, 0] });

// ───────── cada estadística, ajustada por los rivales ─────────
const CAJA = ['pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'ast', 'stl', 'blk', 'tov', 'pf', 'pintura', 'contra', 'perdidas', 'segunda']; const SUELTAS = PARTES.filter((a) => a !== 'FG'); const S = CAJA.length + SUELTAS.length;
const VIDAS = [200, 20]; // días en los que un partido pasa a contar la mitad: la temporada y las últimas semanas
const FRENO = { equipo: 6, otros: 30, media: 40, casa: 150 }; const ARRASTRE = 0.7; const MINIMO = 7; // partidos para dejar de fiarse de lo anterior, cuánto vale lo de la temporada pasada, y partidos para contar como equipo de la liga
// base: el `fin` de la temporada anterior. Devuelve { antes: Map id → [lo que se espera de cada estadística en el local, en el visitante], de, fin }. hasta: el día de hoy.
export function seguirEstadisticas({ juegos, cajas }, base, vida, { seguido = true, hasta = null } = {}) {
  const n = new Map(); for (const j of juegos) for (const e of j.equipos) n.set(e, (n.get(e) ?? 0) + 1); const ids = [...new Set([...Object.keys(base?.equipos ?? {}).map(Number), ...[...n].filter(([, x]) => x >= MINIMO).map(([e]) => e)])].sort((a, b) => a - b); const ix = new Map(ids.map((e, i) => [e, i]));
  const N = ids.length + 1; const OTRO = N - 1; const MEDIA = 2 * N; const CASA = MEDIA + 1; const P = MEDIA + 2; const K = new Float64Array(P).fill(FRENO.equipo); K[OTRO] = K[N + OTRO] = FRENO.otros; K[MEDIA] = FRENO.media; K[CASA] = FRENO.casa; const G = new Float64Array(P * P); const Z = Array.from({ length: S }, () => new Float64Array(P)); const lugar = (e) => ix.get(e) ?? OTRO;
  const de = new Map(cajas.map((c) => [`${c.partido}|${c.equipo}`, c])); const hizo = (j) => { const c = de.get(`${j.id}|${j.equipos[0]}`); if (!c) return null; const f = suma(j.extra) > 0 ? 48 / 53 : 1; return [c.e, c.r].map((x, k) => [...CAJA.map((s) => (Number.isFinite(x[s]) ? x[s] * f : NaN)), ...SUELTAS.map((a) => puntosDe(j, k, a, CFG))]); }; // con prórroga, lo de 48 minutos
  const medias = base?.media ?? (() => { const l = juegos.map(hizo).filter(Boolean).flat(); return Array.from({ length: S }, (_, s) => { const v = l.map((x) => x[s]).filter(Number.isFinite); return v.length ? media(v) : 0; }); })();
  const M = Z.map((_, s) => { const m = new Float64Array(P); ids.forEach((e, i) => { m[i] = ARRASTRE * (base?.equipos[e]?.[0][s] ?? 0); m[N + i] = ARRASTRE * (base?.equipos[e]?.[1][s] ?? 0); }); m[OTRO] = base?.otros[0][s] ?? 0; m[N + OTRO] = base?.otros[1][s] ?? 0; m[MEDIA] = medias[s]; m[CASA] = base?.casa[s] ?? 0; return m; });
  let X = M.map((m) => m.slice()); let ayer = null; const antes = new Map(); const olvida = (dias) => { const f = 0.5 ** (dias / vida); for (let i = 0; i < G.length; i++) G[i] *= f; for (const z of Z) for (let i = 0; i < P; i++) z[i] *= f; };
  const resuelve = () => { const f = resolverPlana(G, K, null, P); X = Z.map((z, s) => { const m = M[s]; const r = z.slice(); for (let i = 0; i < P; i++) for (let j = 0; j <= i; j++) { const a = G[i * P + j]; if (a) { r[i] -= a * m[j]; if (i !== j) r[j] -= a * m[i]; } } return f(r).map((y, i) => m[i] + y); }); };
  const espera = ([local, visitante], neutral) => { const [h, a] = [lugar(local), lugar(visitante)]; return [[h, a, 0.5], [a, h, -0.5]].map(([x, y, c]) => X.map((v) => v[MEDIA] + v[x] + v[N + y] + (neutral ? 0 : c) * v[CASA])); };
  for (const [d, hoy] of Map.groupBy(juegos, (j) => dia(j.inicio))) {
    if (ayer !== null) { olvida(d - ayer); if (seguido) resuelve(); } ayer = d; if (seguido) for (const j of hoy) antes.set(j.id, espera(j.equipos, j.neutral));
    for (const j of hoy) {
      const v = hizo(j); if (!v) continue; const [h, a] = j.equipos.map(lugar); if (h === OTRO && a === OTRO) continue;
      [[h, a, 0.5], [a, h, -0.5]].forEach(([x, y, c], k) => { const donde = [[x, 1], [N + y, 1], [MEDIA, 1], [CASA, j.neutral ? 0 : c]]; for (const [p, w] of donde) { for (const [o, u] of donde) if (o <= p) G[p * P + o] += w * u; for (let s = 0; s < S; s++) Z[s][p] += w * (Number.isFinite(v[k][s]) ? v[k][s] : X[s][MEDIA] + X[s][x] + X[s][N + y]); } });
    }
  }
  if (hasta !== null && ayer !== null && hasta > ayer) olvida(hasta - ayer); resuelve(); const centro = [0, 1].map((k) => X.map((x) => (ids.length ? media(ids.map((_, i) => x[k * N + i])) : 0)));
  return { antes, de: espera, fin: { equipos: Object.fromEntries(ids.map((e, i) => [e, [0, 1].map((k) => X.map((x, s) => x[k * N + i] - centro[k][s]))])), otros: [0, 1].map((k) => X.map((x, s) => x[k * N + OTRO] - centro[k][s])), media: X.map((x, s) => x[MEDIA] + centro[0][s] + centro[1][s]), casa: X.map((x) => x[CASA]) } };
}
const de = (n) => CAJA.indexOf(n); const [PTS, FGM, FGA, TPM, TPA, FTM, FTA, OREB, DREB, AST, TOV] = ['pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'ast', 'tov'].map(de);
// FG%, 3FG%, FT%, tiro de 2, tiro efectivo, pérdidas y rebote de ataque por jugada, libres y triples por tiro, ritmo, puntos por posesión, canastas asistidas y rebotes. x: lo que se espera del equipo; y: del otro.
const porcentajes = (x, y) => { const pos = x[FGA] + 0.44 * x[FTA] + x[TOV] - x[OREB]; return [x[FGM] / x[FGA], x[TPM] / x[TPA], x[FTM] / x[FTA], (x[FGM] - x[TPM]) / (x[FGA] - x[TPA]), (x[FGM] + 0.5 * x[TPM]) / x[FGA], x[TOV] / pos, x[OREB] / (x[OREB] + y[DREB]), x[FTA] / x[FGA], x[TPA] / x[FGA], pos, x[PTS] / pos, x[AST] / x[FGM], x[OREB] + x[DREB]]; };

// ───────── quién juega ─────────
export const APORTA = ['minutos', 'pts', 'fga', 'tpa', 'fta', 'reb', 'ast', 'stl', 'blk', 'tov', 'mas_menos']; const J = APORTA.length;
const JUGADOR = { minutos: 8, previos: 6, conocido: 3, vida: 55, freno: 5, ausente: 60, recientes: 5 }; // minutos de media para contar, partidos de la temporada anterior que cuentan en su media, partidos para conocerlo, días en los que uno pasa a contar la mitad, días sin verlo para dejar de contar con él, y últimos partidos del equipo en los que hay que haber estado para contar con él hoy
// filas: quién jugó: [{ partido, jugador, equipo, v: [lo de APORTA] }]. Lo que hace falta de una temporada para empezar la siguiente.
export function resumenJugadores(todas, partidosLiga) {
  const filas = todas.filter((f) => partidosLiga.has(f.partido)); const jugadores = {}; const parte = {}; const partidos = new Map(); const liga = Array(J).fill(0);
  for (const f of filas) { const x = (jugadores[f.jugador] ??= [0, ...Array(J).fill(0)]); x[0]++; f.v.forEach((y, k) => { x[k + 1] += y; liga[k] += y; }); const k = `${f.jugador}|${f.equipo}`; parte[k] = (parte[k] ?? 0) + 1; (partidos.get(f.equipo) ?? partidos.set(f.equipo, new Set()).get(f.equipo)).add(f.partido); }
  return { jugadores, parte, equipos: Object.fromEntries([...partidos].map(([e, s]) => [e, s.size])), liga: liga.map((x) => x / Math.max(1, filas.length)) };
}
// Lo que cambia un equipo hoy por los que juegan y los que no: de cada jugador, (juega hoy − la parte de los últimos partidos en la que estuvo) × lo que hace de media. Así cuentan el que falta, el que vuelve y el que llega, y el que ya llevaba tiempo fuera no se resta dos veces.
// Devuelve { antes: Map id → [local, visitante], de(equipo, d, juega) }; cada lado: [lo de APORTA, y otra vez solo con los que faltan].
export function seguirJugadores({ juegos, filas }, previa, { seguido = true } = {}) {
  const porPartido = Map.groupBy(filas, (f) => f.partido); const lleva = new Map(); const equipos = new Map(); const visto = new Map(); const antes = new Map();
  const mediaDe = (id) => { const x = lleva.get(id); const a = previa?.jugadores[id]; const n = x?.n ?? 0; if (n + (a?.[0] ?? 0) < JUGADOR.conocido) return null; const base = a?.[0] >= 10 ? a.slice(1).map((v) => v / a[0]) : n ? x.v.map((v) => v / n) : previa.liga; return base.map((b, k) => ((x?.v[k] ?? 0) + JUGADOR.previos * b) / (n + JUGADOR.previos)); };
  const lado = (equipo, d, ids, juega) => {
    const suyos = equipos.get(equipo) ?? []; const r = Array(2 * J).fill(0);
    for (const id of ids) {
      const m = mediaDe(id); if (!m || m[0] < JUGADOR.minutos) continue; let con = (JUGADOR.freno * (previa?.parte[`${id}|${equipo}`] ?? 0)) / (previa?.equipos[equipo] ?? 82); let todo = JUGADOR.freno; for (const g of suyos) { const w = 0.5 ** ((d - g.d) / JUGADOR.vida); todo += w; if (g.jug.has(id)) con += w; }
      const y = (juega(id) ? 1 : 0) - con / todo; m.forEach((v, k) => { r[k] += y * v; if (y < 0) r[J + k] += y * v; });
    }
    return r;
  };
  const suyosDe = (equipo, d) => [...visto].filter(([, v]) => v.e === equipo && d - v.d <= JUGADOR.ausente).map(([id]) => id);
  for (const [d, hoy] of Map.groupBy(juegos, (j) => dia(j.inicio))) {
    if (seguido) for (const j of hoy) { const f = porPartido.get(j.id); if (f) antes.set(j.id, j.equipos.map((e) => { const juegan = new Set(f.filter((x) => x.equipo === e).map((x) => x.jugador)); return lado(e, d, new Set([...juegan, ...suyosDe(e, d)]), (id) => juegan.has(id)); })); }
    for (const j of hoy) {
      const f = porPartido.get(j.id) ?? []; for (const x of f) { const l = lleva.get(x.jugador) ?? { n: 0, v: Array(J).fill(0) }; l.n++; x.v.forEach((y, k) => { l.v[k] += y; }); lleva.set(x.jugador, l); visto.set(x.jugador, { e: x.equipo, d }); }
      for (const e of j.equipos) (equipos.get(e) ?? equipos.set(e, []).get(e)).push({ d, jug: new Set(f.filter((x) => x.equipo === e).map((x) => x.jugador)) });
    }
  }
  // hoy: { fuera: Set, vuelven: Set, plantilla: Map jugador → equipo }. Se cuenta con los que han jugado alguno de los últimos partidos del equipo, los que acaban de salir de la lista de lesionados y los recién llegados, menos los que están fuera.
  const deHoy = (equipo, d, { fuera = new Set(), vuelven = new Set(), plantilla = new Map() } = {}) => {
    const recientes = (equipos.get(equipo) ?? []).slice(-JUGADOR.recientes); const nuevos = [...plantilla].filter(([id, e]) => e === equipo && visto.has(id) && visto.get(id).e !== equipo && d - visto.get(id).d <= JUGADOR.ausente).map(([id]) => id); const ids = new Set([...suyosDe(equipo, d), ...nuevos]);
    return lado(equipo, d, ids, (id) => !fuera.has(id) && (!plantilla.has(id) || plantilla.get(id) === equipo) && (!recientes.length || nuevos.includes(id) || vuelven.has(id) || recientes.some((g) => g.jug.has(id))));
  };
  return { antes, de: deHoy };
}

// ───────── del partido a sus rasgos ─────────
// Los rasgos de un partido para la suma o la diferencia de una parte, y el grupo de cada uno (cuánto se le exige para contar). x: { fuerza: { 'FG|dif': n… }, est: [temporada, últimas semanas], jug: [local, visitante], descanso: [días, días], neutral }.
const EXIGE = [1, 2000, 10000, 300]; // fuerza, pista y descanso; estadísticas de la temporada; lo que cambian en las últimas semanas; quién juega
function rasgos(x, { a, que }) {
  const s = que === 'dif' ? -1 : 1; const r = []; const g = []; const pon = (h, v, k) => { r.push(h + s * v); g.push(k); }; const suelto = (v) => { r.push(v); g.push(0); };
  suelto(x.fuerza[`FG|${que}`]); if (a !== 'FG') suelto(x.fuerza[`${a}|${que}`]); if (que === 'dif') suelto(x.neutral ? 0 : 1); const [h, v] = x.descanso; pon(+(h <= 1), +(v <= 1), 0); pon(Math.min(h, 4), Math.min(v, 4), 0);
  const [[th, tv], [uh, uv]] = x.est; for (let k = 0; k < S; k++) pon(th[k], tv[k], 1); for (let k = 0; k < S; k++) pon(uh[k] - th[k], uv[k] - tv[k], 2); const [ph, pv] = [porcentajes(th, tv), porcentajes(tv, th)]; ph.forEach((y, k) => pon(y, pv[k], 1)); for (let k = 0; k < 2 * J; k++) pon(x.jug[0][k], x.jug[1][k], 3);
  return { r, g };
}

// ───────── cuánto cuenta cada cosa ─────────
// Mínimos cuadrados con freno que van sumando partidos. En la diferencia no hay término fijo: los dos equipos son intercambiables.
const vacio = (P) => ({ P, n: 0, sy: 0, G: new Float64Array((P * (P + 1)) / 2), sx: new Float64Array(P), sxy: new Float64Array(P) });
function mete(c, x, y) { let p = 0; for (let i = 0; i < c.P; i++) { const a = x[i]; c.sx[i] += a; c.sxy[i] += a * y; for (let j = 0; j <= i; j++) c.G[p++] += a * x[j]; } c.n++; c.sy += y; }
function resuelve(c, grupos, conFijo) {
  const { P, n } = c; const mx = Float64Array.from(c.sx, (v) => (conFijo ? v / n : 0)); const my = conFijo ? c.sy / n : 0; const en = (i, j) => c.G[(i * (i + 1)) / 2 + j]; const sd = Float64Array.from(mx, (m, i) => Math.sqrt(Math.max(0, en(i, i) / n - m * m))); const quieto = sd.map((v, i) => +(v < 1e-6 * (1 + Math.abs(mx[i])))); // lo que no cambia de un partido a otro no dice nada
  const A = new Float64Array(P * P); const z = new Float64Array(P); for (let i = 0; i < P; i++) { if (quieto[i]) continue; z[i] = (c.sxy[i] - n * mx[i] * my) / sd[i]; for (let j = 0; j <= i; j++) if (!quieto[j]) A[i * P + j] = (en(i, j) - n * mx[i] * mx[j]) / sd[i] / sd[j]; }
  const w = resolverPlana(A, Float64Array.from(grupos, (g) => EXIGE[g]), z, P).map((v, i) => (quieto[i] ? 0 : v / sd[i])); return { w: [...w], fijo: my - suma([...w].map((v, i) => v * mx[i])) };
}
const aplica = ({ w, fijo }, x) => { let s = fijo; for (let i = 0; i < w.length; i++) s += w[i] * x[i]; return s; };

// Solo los partidos entre equipos de la liga (el All-Star no cuenta).
function deLiga(t, arranque) { const n = new Map(Object.keys(arranque?.estadisticas[0].equipos ?? {}).map((e) => [Number(e), MINIMO])); for (const j of t.juegos) for (const e of j.equipos) n.set(e, (n.get(e) ?? 0) + 1); return { ...t, juegos: t.juegos.filter((j) => j.equipos.every((e) => n.get(e) >= MINIMO)) }; }
// Una temporada, día a día: primero se predice cada partido con lo medido hasta la víspera y después se suma. ac: lo sumado (se modifica); balance: cómo ha salido lo que se predijo (se modifica). Devuelve { arranque, errores }, para la siguiente temporada y para el control de cada día.
function recorrer(temporada, arranque, ac, balance) {
  const t = deLiga(temporada, arranque);
  const jugados = new Map(); const ultimo = new Map(); const f = Object.fromEntries(OBJETIVOS.map(({ a, que, clave }) => [clave, seguir(t.juegos.map((j) => enParte(j, a)), 'nba', que, arranque?.fuerza[clave] ?? null, { minimo: MINIMO, sistema: sistema(que, a) })])); const est = VIDAS.map((v, i) => seguirEstadisticas(t, arranque?.estadisticas[i] ?? null, v)); const jug = seguirJugadores(t, arranque?.jugadores ?? null); const errores = Object.fromEntries(PARTES.map((a) => [a, []]));
  for (const [d, hoy] of Map.groupBy(t.juegos, (j) => dia(j.inicio))) {
    let pesos = null; const casos = hoy.filter((j) => ac && jug.antes.has(j.id) && j.equipos.every((e) => (jugados.get(e) ?? 0) >= PREVIOS && f['FG|dif'].primera.has(e))).map((j) => ({ j, x: { fuerza: Object.fromEntries(OBJETIVOS.map(({ clave }) => [clave, f[clave].antes.get(j.id)])), est: est.map((e) => e.antes.get(j.id)), jug: jug.antes.get(j.id), descanso: j.equipos.map((e) => Math.min(10, d - ultimo.get(e))), neutral: j.neutral } }));
    for (const c of casos) { c.r = Object.fromEntries(OBJETIVOS.map((o) => [o.clave, rasgos(c.x, o)])); c.p = Object.fromEntries(PARTES.map((a) => [a, [0, 1].map((k) => puntosDe(c.j, k, a, CFG))])); }
    if (casos.length && ac[OBJETIVOS[0].clave]?.n >= MINIMO_CASOS) { pesos = Object.fromEntries(OBJETIVOS.map((o) => [o.clave, resuelve(ac[o.clave], casos[0].r[o.clave].g, o.que === 'suma')])); for (const c of casos) for (const a of PARTES) errores[a].push({ suma: aplica(pesos[`${a}|suma`], c.r[`${a}|suma`].r), dif: aplica(pesos[`${a}|dif`], c.r[`${a}|dif`].r), p: c.p[a] }); }
    for (const c of casos) for (const { a, que, clave } of OBJETIVOS) mete(ac[clave] ??= vacio(c.r[clave].r.length), c.r[clave].r, que === 'suma' ? c.p[a][0] + c.p[a][1] : c.p[a][0] - c.p[a][1]);
    for (const j of hoy) for (const e of j.equipos) { jugados.set(e, (jugados.get(e) ?? 0) + 1); ultimo.set(e, d); }
  }
  // Lo que varía la diferencia de verdad frente a la prevista (desvio) y, con ella, lo que hace el que menos mete frente a lo previsto.
  for (const a of PARTES) { const b = balance[a]; for (const x of errores[a]) { b.n++; b.dd += (x.dif - (x.p[0] - x.p[1])) ** 2; } if (!b.n) continue; const desvio = Math.sqrt(b.dd / b.n); for (const x of errores[a]) { const m = elQueMenos(x.dif, x.suma, desvio); const y = Math.min(...x.p); b.m += m; b.y += y; b.mm += m * m; b.my += m * y; } }
  const fin = { fuerza: Object.fromEntries(OBJETIVOS.map(({ clave }) => { const { fuerza, media: x, casa, flojos } = f[clave]; return [clave, { fuerza, media: x, casa, flojos }]; })), estadisticas: est.map((e) => e.fin), jugadores: resumenJugadores(t.filas, new Set(t.juegos.map((j) => j.id))) }; return { arranque: fin, errores };
}

// temporadas: [{ juegos, cajas, filas }], de la más antigua a la de ahora; la primera solo sirve de punto de partida. Devuelve { casos, error, modelo }, o { casos } si aún no hay bastante para medir.
// error: en cada parte, lo que se falla de media esta temporada en los puntos del partido, de cada equipo, del que menos mete y en la diferencia, con lo que se decía antes de cada partido.
export function medirNba(temporadas) {
  const acumulado = {}; const balance = Object.fromEntries(PARTES.map((a) => [a, { n: 0, dd: 0, m: 0, y: 0, mm: 0, my: 0 }])); let arranque = null; let inicio = null; let errores;
  temporadas.forEach((t, i) => { inicio = arranque; ({ arranque, errores } = recorrer(t, arranque, i ? acumulado : null, balance)); }); const casos = acumulado['FG|suma']?.n ?? 0; if (casos < MINIMO_CASOS || PARTES.some((a) => !balance[a].n)) return { casos };
  const partes = Object.fromEntries(PARTES.map((a) => { const { n, dd, m, y, mm, my } = balance[a]; const pend = (my - (m * y) / n) / (mm - (m * m) / n); return [a, { desvio: Math.sqrt(dd / n), menos: [y / n - (pend * m) / n, pend] }]; }));
  const pesos = Object.fromEntries(OBJETIVOS.map((o) => { const { g } = rasgos({ fuerza: {}, est: VIDAS.map(() => [Array(S).fill(1), Array(S).fill(1)]), jug: [[], []], descanso: [1, 1], neutral: false }, o); return [o.clave, resuelve(acumulado[o.clave], g, o.que === 'suma')]; }));
  const error = Object.fromEntries(PARTES.map((a) => { const l = errores[a].map((x) => ({ ...salida(partes[a], x.dif, x.suma), p: x.p })); if (!l.length) return [a, null]; const e = (h) => Math.round(100 * media(l.flatMap(h).map(Math.abs))) / 100; return [a, { partido: e((x) => [x.suma - x.p[0] - x.p[1]]), equipo: e((x) => [(x.suma + x.dif) / 2 - x.p[0], (x.suma - x.dif) / 2 - x.p[1]]), ambos: e((x) => [x.menos - Math.min(...x.p)]), handicap: e((x) => [x.dif - x.p[0] + x.p[1]]) }]; }));
  return { casos, error: { partidos: errores.FG.length, ...error }, modelo: { nba: true, arranque: inicio, pesos, partes } };
}
const salida = ({ desvio, menos }, dif, total) => ({ dif, suma: total, menos: Math.max(0, menos[0] + menos[1] * elQueMenos(dif, total, desvio)), gana: normal(dif / desvio) });

// Para los partidos que vienen. actual: { juegos, cajas, filas } de esta temporada, ya jugados. Devuelve ({ local, visitante, inicio, neutral, plantel }) → { FG: { dif, suma, menos, gana }, H1: … }, como pronosticar (rival.mjs), o null si no conoce a uno de los dos. plantel: quién está fuera, quién vuelve y la plantilla de hoy (seguirJugadores).
export function pronosticarNba({ arranque, pesos, partes }, temporada, ahora = Date.now()) {
  const actual = deLiga(temporada, arranque); const hasta = dia(ahora); const f = Object.fromEntries(OBJETIVOS.map(({ a, que, clave }) => [clave, seguir(actual.juegos.map((j) => enParte(j, a)), 'nba', que, arranque.fuerza[clave], { minimo: MINIMO, sistema: sistema(que, a), hasta, seguido: que === 'suma' })])); const est = VIDAS.map((v, i) => seguirEstadisticas(actual, arranque.estadisticas[i], v, { seguido: false, hasta })); const jug = seguirJugadores(actual, arranque.jugadores, { seguido: false });
  const ultimo = new Map(); for (const j of actual.juegos) for (const e of j.equipos) ultimo.set(e, dia(j.inicio));
  return ({ local, visitante, inicio, neutral = false, plantel }) => {
    const equipos = [local, visitante]; if (!equipos.every((e) => f['FG|dif'].primera.has(e))) return null; const d = dia(new Date(inicio).getTime()); const fuerza = Object.fromEntries(OBJETIVOS.map(({ que, clave }) => { const s = f[clave]; const [h, a] = equipos.map((e) => s.fuerza[e]); return [clave, que === 'dif' ? h - a + (neutral ? 0 : s.casa) : h + a + s.media + s.paso]; }));
    const x = { fuerza, est: est.map((e) => e.de(equipos, neutral)), jug: equipos.map((e) => jug.de(e, d, plantel)), descanso: equipos.map((e) => (ultimo.has(e) ? Math.min(10, d - ultimo.get(e)) : 10)), neutral }; const p = Object.fromEntries(OBJETIVOS.map((o) => [o.clave, aplica(pesos[o.clave], rasgos(x, o).r)]));
    return Object.fromEntries(PARTES.map((a) => [a, salida(partes[a], p[`${a}|dif`], p[`${a}|suma`])]));
  };
}
