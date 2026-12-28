// Baloncesto (NBA y NCAA): lo que va a pasar hoy entre dos equipos concretos. La fuerza y el tono (seguir) sirven también para los demás deportes (cruces.mjs). Cuentan el rival, quién juega en casa o si es campo neutral, el ritmo de los dos y todos sus indicadores (indicadores-equipo.mjs).
// 1) Cada equipo tiene una fuerza (cuánto le saca a un rival medio) y un tono (cuántos puntos hay en sus partidos), sacados de todos los partidos de la temporada a la vez: ganar de 20 a uno flojo no vale lo que ganar de 20 a uno bueno.
//    Se empieza con lo que quedó de la temporada anterior, que pesa cada vez menos. 2) Encima, lo que sus indicadores dicen de más, y el descanso. 3) De ahí salen el partido y cada mitad o cuarto.
// Cuánto cuenta cada cosa lo mide ajustarRival() con las temporadas anteriores y esta, y se repite cada día. Lógica pura.
import { EQUIPOS, puntosDe } from './equipos-calculo.mjs';
import { menos, resolver, sumar } from './indicadores-baloncesto.mjs';
import { NOMBRES_EQUIPO, cuentas, valores } from './indicadores-equipo.mjs';

// arrastre: cuánto vale lo de la temporada anterior al empezar. freno: partidos que hacen falta para dejar de fiarse de ello. vida: días en los que un partido pasa a contar la mitad (0: cuentan todos igual). Elegidos con las temporadas 2024 a 2026.
// flojos: de dónde parten los que no son de primera; media y casa: puntos del partido y ventaja de campo con los que se empieza la primera temporada.
export const SISTEMAS = {
  ncaab: { dif: { arrastre: 0.9, freno: 3.5, vida: 0, flojos: -20, casa: 3 }, suma: { arrastre: 0.7, freno: 5, vida: 60, flojos: -2, media: 144 } },
  nba: { dif: { arrastre: 0.9, freno: 3.5, vida: 60, flojos: 0, casa: 3 }, suma: { arrastre: 0.7, freno: 8, vida: 45, flojos: -2, media: 226 } },
  nfl: { dif: { arrastre: 0.6, freno: 6, vida: 120, flojos: 0, casa: 2 }, suma: { arrastre: 0.8, freno: 12, vida: 60, flojos: 0, media: 46 } }, // de aquí abajo, elegidos con las temporadas 2022 a 2026
  ncaaf: { dif: { arrastre: 0.9, freno: 3, vida: 0, flojos: -20, casa: 2.5 }, suma: { arrastre: 0.5, freno: 5, vida: 60, flojos: -2, media: 54 } },
  mlb: { dif: { arrastre: 0.7, freno: 60, vida: 150, flojos: 0, casa: 0.15 }, suma: { arrastre: 0.6, freno: 60, vida: 60, flojos: 0, media: 9 } },
  ncaabe: { dif: { arrastre: 0.8, freno: 10, vida: 0, flojos: -4, casa: 0.7 }, suma: { arrastre: 0.5, freno: 25, vida: 60, flojos: 0, media: 13 } },
  nhl: { dif: { arrastre: 0.5, freno: 45, vida: 120, flojos: 0, casa: 0.25 }, suma: { arrastre: 0.3, freno: 60, vida: 60, flojos: 0, media: 6.1 } },
  ncaah: { dif: { arrastre: 0.65, freno: 25, vida: 0, flojos: -1, casa: 0.4 }, suma: { arrastre: 0.7, freno: 50, vida: 60, flojos: 0, media: 6 } },
};
export const MINIMO_TEMPORADA = 14; const MINIMO_ACTUAL = 7; // partidos para ser de primera en una temporada terminada y en la que se juega
const PREVIOS = 5; const CASTIGO = 3000; const DIA = 864e5; export const dia = (t) => Math.floor(t / DIA - 0.4); const suma = (v) => v.reduce((a, b) => a + b, 0);
const PASO = { racha: 10, freno: 100 }; // si en los últimos días se anota más o menos de lo que toca en toda la liga

// Cholesky de (A + K)·x = z sobre una matriz plana de n×n (solo el triángulo de abajo). Sin z devuelve la función que resuelve cualquier z con esa misma matriz.
export function resolverPlana(A, K, z, n) {
  const L = Float64Array.from(A); for (let i = 0; i < n; i++) L[i * n + i] += K[i];
  for (let i = 0; i < n; i++) { const fi = i * n; for (let j = 0; j <= i; j++) { const fj = j * n; let s = L[fi + j]; for (let k = 0; k < j; k++) s -= L[fi + k] * L[fj + k]; L[fi + j] = i === j ? Math.sqrt(s) : s / L[fj + j]; } }
  const resuelve = (zz) => { const x = Float64Array.from(zz); for (let i = 0; i < n; i++) { const f = i * n; let s = x[i]; for (let k = 0; k < i; k++) s -= L[f + k] * x[k]; x[i] = s / L[f + i]; } for (let i = n - 1; i >= 0; i--) { let s = x[i]; for (let k = i + 1; k < n; k++) s -= L[k * n + i] * x[k]; x[i] = s / L[i * n + i]; } return x; }; return z ? resuelve(z) : resuelve;
}

// Sigue una temporada día a día. juegos: [{ id, inicio, equipos: [local, visitante], q, neutral }] en orden. que: 'dif' (local menos visitante) o 'suma', sin prórrogas. arranque: lo que devolvió la temporada anterior.
// Devuelve { antes: Map id → lo que se esperaba antes de jugarse, primera: Set de equipos, fuerza: { equipo: n }, media, casa, flojos, paso }. hasta: el día de hoy. seguido = false: solo el final, sin `antes`.
export function seguir(juegos, deporte, que, arranque = null, { minimo = MINIMO_TEMPORADA, hasta = null, seguido = true } = {}) {
  const c = SISTEMAS[deporte][que]; const dif = que === 'dif'; const base = arranque ?? { fuerza: null, media: c.media ?? 0, casa: c.casa ?? 0, flojos: c.flojos }; const previa = base.fuerza;
  const n = new Map(); for (const j of juegos) for (const e of j.equipos) n.set(e, (n.get(e) ?? 0) + 1);
  const primera = new Set([...(previa ? Object.keys(previa).map(Number) : []), ...[...n].filter(([, x]) => x >= minimo).map(([e]) => e)]); const ids = [...primera].sort((a, b) => a - b); const ix = new Map(ids.map((e, i) => [e, i]));
  const T = ids.length; const P = T + 2; const OTRO = T; const FIJO = T + 1; // FIJO: la ventaja de campo en 'dif' y la media en 'suma'
  const m = new Float64Array(P); ids.forEach((e, i) => { m[i] = previa ? (e in previa ? c.arrastre * previa[e] : 0.45 * base.flojos) : 0; }); m[OTRO] = base.flojos; m[FIJO] = dif ? base.casa : base.media;
  const K = new Float64Array(P).fill(c.freno); K[OTRO] = 30; K[FIJO] = dif ? 300 : 50; const A = new Float64Array(P * P); const z = new Float64Array(P); let x = m.slice(); let [rs, rn] = [0, 0]; let ayer = null; const antes = new Map();
  const resuelve = () => { const r = z.slice(); for (let i = 0; i < P; i++) for (let j = 0; j <= i; j++) { const a = A[i * P + j]; if (a) { r[i] -= a * m[j]; if (i !== j) r[j] -= a * m[i]; } } const d = resolverPlana(A, K, r, P); return d.map((y, i) => m[i] + y); };
  const olvida = (dias) => { if (c.vida) { const f = 0.5 ** (dias / c.vida); for (let i = 0; i < A.length; i++) A[i] *= f; for (let i = 0; i < P; i++) z[i] *= f; } const f = 0.5 ** (dias / PASO.racha); rs *= f; rn *= f; };
  const lugar = (e) => ix.get(e) ?? OTRO; const espera = ([h, a], campo) => (dif ? x[h] - x[a] + campo * x[FIJO] : x[h] + x[a] + x[FIJO]);
  for (const [d, hoy] of Map.groupBy(juegos, (j) => dia(j.inicio))) {
    if (ayer !== null) { olvida(d - ayer); if (seguido) x = resuelve(); } ayer = d; const paso = dif ? 0 : rs / (rn + PASO.freno); const crudo = hoy.map((j) => espera(j.equipos.map(lugar), j.neutral ? 0 : 1)); if (seguido) hoy.forEach((j, i) => antes.set(j.id, crudo[i] + paso));
    hoy.forEach((j, i) => {
      const [h, a] = j.equipos.map(lugar); if (h === OTRO && a === OTRO) return; const [ph, pa] = j.q.map(suma); const y = dif ? ph - pa : ph + pa; const donde = [[h, 1], [a, dif ? -1 : 1], [FIJO, dif && j.neutral ? 0 : 1]];
      for (const [p, v] of donde) { z[p] += v * y; for (const [q, w] of donde) if (q <= p) A[p * P + q] += v * w; } if (!dif && h !== OTRO && a !== OTRO) { rs += y - crudo[i]; rn += 1; }
    });
  }
  if (hasta !== null && ayer !== null && hasta > ayer) olvida(hasta - ayer); x = resuelve(); const centro = T ? suma([...x.slice(0, T)]) / T : 0;
  return { antes, primera, fuerza: Object.fromEntries(ids.map((e, i) => [e, x[i] - centro])), media: dif ? 0 : x[FIJO] + 2 * centro, casa: dif ? x[FIJO] : 0, flojos: x[OTRO] - centro, paso: dif ? 0 : rs / (rn + PASO.freno) };
}
const arranqueDe = ({ fuerza, media, casa, flojos }) => ({ fuerza, media, casa, flojos });

// ───────── lo que añaden los indicadores ─────────
// cajas: [{ partido, equipo, inicio, e, r }]. Map equipo → { ac: sumas hasta cada partido, inicios, puesto: Map partido → cuántos llevaba antes }.
export function historiales(cajas) {
  return new Map([...Map.groupBy(cajas, (c) => c.equipo)].map(([equipo, l]) => { l.sort((a, b) => a.inicio - b.inicio); const ac = [{ n: 0 }]; for (const c of l) ac.push(sumar([ac.at(-1), cuentas(c)])); return [equipo, { ac, inicios: l.map((c) => c.inicio), puesto: new Map(l.map((c, i) => [c.partido, i])) }]; }));
}
const I = NOMBRES_EQUIPO.length; const R = 2 * I + 2; // nivel de la temporada y cambio en los últimos 5 de cada indicador, si jugó ayer y días de descanso
function rasgos(h, i, inicio) {
  const v = valores(h.ac[i]); const u = valores(menos(h.ac[i], h.ac[i - Math.min(5, i)])); const x = new Float64Array(R); const d = (inicio - h.inicios[i - 1]) / DIA;
  for (let k = 0; k < I; k++) { x[k] = v[k] ?? NaN; x[I + k] = v[k] === null || u[k] === null ? 0 : u[k] - v[k]; } x[2 * I] = d < 1.6 ? 1 : 0; x[2 * I + 1] = Math.max(0, Math.min(10, d)); return x;
}
const signoDe = { dif: -1, suma: 1 }; const juntar = (a, b, s, base, medias) => { const x = new Float64Array(R + 1); for (let k = 0; k < R; k++) x[k] = (Number.isNaN(a[k]) ? medias[k] : a[k]) + s * (Number.isNaN(b[k]) ? medias[k] : b[k]); x[R] = base; return x; };
function regresion(X, y, s) { // y ≈ base + pesos·x, con todo en la misma escala y cada peso frenado; en 'dif' no hay término fijo: los dos equipos son intercambiables
  const n = X.length; const P = R + 1; const mu = new Float64Array(P); const sd = new Float64Array(P); for (const x of X) for (let k = 0; k < P; k++) mu[k] += x[k] / n; for (const x of X) for (let k = 0; k < P; k++) sd[k] += (x[k] - mu[k]) ** 2 / n; for (let k = 0; k < P; k++) { sd[k] = Math.sqrt(sd[k]) + 1e-9; if (s < 0) mu[k] = 0; }
  const my = s < 0 ? 0 : suma(y) / n; const A = Array.from({ length: P }, () => new Float64Array(P)); const z = new Float64Array(P); const t = new Float64Array(P);
  X.forEach((x, i) => { for (let k = 0; k < P; k++) t[k] = (x[k] - mu[k]) / sd[k]; const r = y[i] - my; for (let k = 0; k < P; k++) { const a = t[k]; z[k] += a * r; const f = A[k]; for (let j = 0; j <= k; j++) f[j] += a * t[j]; } });
  const w = resolver(A, z, CASTIGO); const pesos = [...w].map((v, k) => v / sd[k]); return { pesos, fijo: my - suma(pesos.map((v, k) => v * mu[k])) };
}
const aplica = ({ pesos, fijo }, x) => { let s = fijo; for (let k = 0; k < x.length; k++) s += pesos[k] * x[k]; return s; };

// ───────── del partido a cada mercado y cada parte ─────────
const acumulada = (z) => { const t = 1 / (1 + 0.2316419 * Math.abs(z)); const p = Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return z > 0 ? 1 - p : p; };
// Lo que hará el que menos anote de los dos, con la diferencia y la suma que se esperan y lo que suele variar la diferencia (desvio).
export const elQueMenos = (dif, total, desvio) => total / 2 - (desvio * Math.sqrt(2 / Math.PI) * Math.exp(-(dif ** 2) / 2 / desvio ** 2) + dif * (1 - 2 * acumulada(-dif / desvio))) / 2;
export const enParte = (p, dif, total) => { const d = p.dif * dif; const t = p.suma * total + p.fijo; const m = elQueMenos(d, t, p.desvio); return { dif: d, suma: t, menos: p.menos ? Math.max(0, p.menos[0] + p.menos[1] * m) : m, gana: acumulada(d / p.desvio) }; };
// Lo que se espera hoy en cada mercado para un equipo (k: 0 local, 1 visitante); en ganador, la probabilidad de que gane. x: su parte del pronóstico.
export const deHoy = (mercado, x, k) => { const d = k ? -x.dif : x.dif; return { total_equipo: (x.suma + d) / 2, total_partido: x.suma, handicap: d, ambos: x.menos, ganador: k ? 1 - x.gana : x.gana }[mercado]; };

// temporadas: [{ juegos, cajas }], de la más antigua a la de ahora; la primera solo sirve de punto de partida. Devuelve { casos, error, modelo } o { casos } si aún no hay bastante para medir.
// error: el de la temporada de ahora con lo medido solo en las anteriores (partidos que no había visto): puntos de un equipo y el que menos anota, con el promedio de la temporada y con este cálculo, y cuántas veces acierta el ganador.
export function ajustarRival(deporte, temporadas) {
  const cfg = EQUIPOS[deporte]; const partes = Object.keys(cfg.ambitos); const arranque = { dif: null, suma: null }; let ultimo; const casos = [];
  temporadas.forEach(({ juegos, cajas }, t) => {
    const actual = t === temporadas.length - 1; if (actual) ultimo = { dif: arranque.dif, suma: arranque.suma }; const r = Object.fromEntries(['dif', 'suma'].map((q) => [q, seguir(juegos, deporte, q, arranque[q], { minimo: actual ? MINIMO_ACTUAL : MINIMO_TEMPORADA })])); for (const q of ['dif', 'suma']) arranque[q] = arranqueDe(r[q]); if (!t) return;
    const h = historiales(cajas); const lleva = new Map(); const primera = r.dif.primera;
    for (const j of juegos) {
      const previos = j.equipos.map((e) => lleva.get(e) ?? { n: 0, a: 0, menos: 0 }); const puntos = Object.fromEntries(partes.map((a) => [a, [0, 1].map((k) => puntosDe(j, k, a, cfg))])); const m = Math.min(...puntos.FG); j.equipos.forEach((e, k) => lleva.set(e, { n: previos[k].n + 1, a: previos[k].a + puntos.FG[k], menos: previos[k].menos + m }));
      if (!j.equipos.every((e) => primera.has(e)) || previos.some((p) => p.n < PREVIOS)) continue; const hs = j.equipos.map((e) => h.get(e)); const is = hs.map((x) => x?.puesto.get(j.id) ?? 0); if (is.some((i) => i < 3)) continue;
      casos.push({ t, rasgos: hs.map((x, k) => rasgos(x, is[k], j.inicio)), base: { dif: r.dif.antes.get(j.id), suma: r.suma.antes.get(j.id) }, real: { dif: suma(j.q[0]) - suma(j.q[1]), suma: suma(j.q[0]) + suma(j.q[1]) }, puntos, prom: previos.map((p) => p.a / p.n), promMenos: suma(previos.map((p) => p.menos / p.n)) / 2 });
    }
  });
  const antes = casos.filter((c) => c.t < temporadas.length - 1); if (antes.length < 1000) return { casos: casos.length };
  const ajusta = (l) => {
    const medias = Array.from({ length: R }, (_, k) => { let [s, n] = [0, 0]; for (const c of l) for (const x of c.rasgos) if (!Number.isNaN(x[k])) { s += x[k]; n++; } return n ? s / n : 0; });
    const m = { medias }; for (const q of ['dif', 'suma']) m[q] = regresion(l.map((c) => juntar(...c.rasgos, signoDe[q], c.base[q], medias)), l.map((c) => c.real[q] - c.base[q]), signoDe[q]);
    const p = l.map((c) => pasa(m, c)); m.partes = Object.fromEntries(partes.map((a) => {
      const d = l.map((c) => c.puntos[a][0] - c.puntos[a][1]); const s = l.map((c) => suma(c.puntos[a])); const dif = suma(p.map((x, i) => x.dif * d[i])) / suma(p.map((x) => x.dif ** 2)); const [mx, my] = [suma(p.map((x) => x.suma)) / l.length, suma(s) / l.length]; const pend = suma(p.map((x, i) => (x.suma - mx) * (s[i] - my))) / suma(p.map((x) => (x.suma - mx) ** 2));
      return [a, { dif, suma: pend, fijo: my - pend * mx, desvio: Math.sqrt(suma(p.map((x, i) => (d[i] - dif * x.dif) ** 2)) / l.length) }];
    })); return m;
  };
  const hoy = casos.filter((c) => c.t === temporadas.length - 1); let error = null;
  if (hoy.length) { const m = ajusta(antes); const x = hoy.map((c) => { const p = pasa(m, c); return enParte(m.partes.FG, p.dif, p.suma); }); const raiz = (v) => Math.round(Math.sqrt(suma(v.map((y) => y * y)) / v.length) * 100) / 100; const cada = (f) => hoy.flatMap((c, i) => [0, 1].map((k) => c.puntos.FG[k] - f(c, i, k)));
    error = { partidos: hoy.length, equipo: { promedio: raiz(cada((c, i, k) => c.prom[k])), hoy: raiz(cada((c, i, k) => deHoy('total_equipo', x[i], k))) }, ambos: { promedio: raiz(hoy.map((c) => Math.min(...c.puntos.FG) - c.promMenos)), hoy: raiz(hoy.map((c, i) => Math.min(...c.puntos.FG) - x[i].menos)) }, ganador: Math.round((1000 * hoy.filter((c, i) => (x[i].dif > 0) === (c.puntos.FG[0] > c.puntos.FG[1])).length) / hoy.length) / 10 }; }
  return { casos: casos.length, error, modelo: { arranque: ultimo, ...ajusta(casos) } };
}
const pasa = (m, c) => Object.fromEntries(['dif', 'suma'].map((q) => [q, c.base[q] + aplica(m[q], juntar(...c.rasgos, signoDe[q], c.base[q], m.medias))]));

// Para los partidos que vienen. juegos y cajas: los de esta temporada, ya jugados. Devuelve ({ local, visitante, inicio, neutral }) → { FG: { dif, suma, menos, gana }, H1: … }, o null si no se conoce a ninguno de los dos.
// ajuste: { dif, suma } que se añade a lo que se espera; en la NBA, por los que no juegan hoy (bajas-nba.mjs).
// Mientras uno de los dos lleva menos de 5 partidos, o no es de primera, cuentan solo la fuerza y el tono, sin los indicadores.
export function pronosticar(deporte, modelo, { juegos, cajas }, ahora = Date.now()) {
  const op = { minimo: MINIMO_ACTUAL, hasta: dia(ahora) }; const s = { dif: seguir(juegos, deporte, 'dif', modelo.arranque.dif, { ...op, seguido: false }), suma: seguir(juegos, deporte, 'suma', modelo.arranque.suma, op) }; const h = historiales(cajas); const cuantos = new Map(); for (const j of juegos) for (const e of j.equipos) cuantos.set(e, (cuantos.get(e) ?? 0) + 1);
  return ({ local, visitante, inicio, neutral, ajuste = null }) => {
    const es = [local, visitante]; if (!es.some((e) => s.dif.primera.has(e))) return null; const de = (q, e) => s[q].fuerza[e] ?? s[q].flojos; const base = { dif: de('dif', local) - de('dif', visitante) + (neutral ? 0 : s.dif.casa), suma: de('suma', local) + de('suma', visitante) + s.suma.media + s.suma.paso };
    const hs = es.map((e) => h.get(e)); const conTodo = es.every((e, k) => s.dif.primera.has(e) && cuantos.get(e) >= PREVIOS && hs[k]?.inicios.length >= 3); const p = conTodo ? pasa(modelo, { rasgos: hs.map((x) => rasgos(x, x.inicios.length, +new Date(inicio))), base }) : base; const { dif, suma: total } = { dif: p.dif + (ajuste?.dif ?? 0), suma: p.suma + (ajuste?.suma ?? 0) };
    return Object.fromEntries(Object.entries(modelo.partes).map(([a, x]) => [a, enParte(x, dif, total)]));
  };
}
