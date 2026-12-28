// Lo que va a pasar hoy entre dos equipos concretos, en los deportes en los que cada temporada tiene pocos partidos o el rival manda mucho (fútbol americano, béisbol y hockey). En baloncesto lo hace rival.mjs, con el que comparte la fuerza y el tono de cada equipo.
// 1) La fuerza y el tono (seguir, rival.mjs): cuánto le saca a un rival medio y cuántos puntos hay en sus partidos. 2) En cada indicador, cada equipo tiene un ataque y una defensa que ya cuentan contra quién ha jugado (seguirIndicadores): lo que se espera hoy en ese indicador
// sale de cruzar el ataque de uno con la defensa del otro. 3) Encima, lo que cambia hoy: el campo, el descanso, el quarterback, el lanzador o el portero que sale y los que faltan (bajas.mjs). Cuánto cuenta cada cosa lo mide ajustarCruces() con las temporadas anteriores y esta. Lógica pura.
import { AMBITOS_GANADOR, EQUIPOS, puntosDe } from './equipos-calculo.mjs';
import { resolver } from './indicadores-baloncesto.mjs';
import { dia, enParte, resolverPlana, seguir } from './rival.mjs';

const suma = (v) => v.reduce((a, b) => a + b, 0); const QUE = ['dif', 'suma'];
// arrastre, freno y vida: como en rival.mjs, pero de los indicadores. castigo: lo que se frena el peso de cada indicador; castigoHoy: el de cada cosa que cambia ese día (sin él, casi nada). minimo y minimoActual: partidos para tener fuerza propia en una temporada terminada y en la que se juega.
// propias: cada parte del partido se mide por su cuenta, porque no la deciden los mismos (en béisbol, las primeras entradas son del lanzador que abre). Elegidos con las temporadas 2022 a 2026, siempre pronosticando cada una solo con las anteriores.
export const CALCULO = 5; // súbelo al cambiar lo que se cuenta: los pesos guardados dejan de valer y se mide todo otra vez al arrancar
export const CRUCES = {
  nfl: { minimo: 3, minimoActual: 1, dif: { arrastre: 0.5, freno: 8, vida: 90, castigo: 6000, castigoHoy: [1, 1, 1000, 1000] }, suma: { arrastre: 0.85, freno: 4, vida: 90, castigo: 8000, castigoHoy: [1, 1, 5000, 5000] } }, // hoy: el quarterback, el descanso (en el total, el techo) y lo que falta en ataque y en defensa
  ncaaf: { minimo: 5, minimoActual: 3, dif: { arrastre: 0.85, freno: 3, vida: 0, castigo: 6000, castigoHoy: 300 }, suma: { arrastre: 0.5, freno: 4.5, vida: 90, castigo: 12000, castigoHoy: 300 } }, // hoy: lo que falta en ataque y en defensa
  mlb: { minimo: 12, minimoActual: 1, propias: true, dif: { arrastre: 0.75, freno: 60, vida: 120, castigo: 30000, castigoHoy: 3000 }, suma: { arrastre: 0.75, freno: 60, vida: 120, castigo: 60000, castigoHoy: [...Array(9).fill(3000), 1, 3000] } }, // hoy: las nueve cuentas del lanzador que abre, en el total el estadio, y los bateadores que faltan
  ncaabe: { minimo: 20, minimoActual: 1, propias: true, dif: { arrastre: 0.75, freno: 15, vida: 0, castigo: 20000, castigoHoy: 3000 }, suma: { arrastre: 0.5, freno: 15, vida: 90, castigo: 30000, castigoHoy: 3000 } }, // hoy: en el total, el estadio y el día de la semana, y los bateadores que faltan
  nhl: { minimo: 12, minimoActual: 1, propias: true, dif: { arrastre: 0.5, freno: 10, vida: 90, castigo: 15000, castigoHoy: 1000 }, suma: { arrastre: 0.4, freno: 12, vida: 90, castigo: 20000, castigoHoy: 300 } }, // hoy: el portero que sale, si se jugó ayer y los que faltan
  ncaah: { minimo: 12, minimoActual: 1, propias: true, dif: { arrastre: 0.8, freno: 10, vida: 0, castigo: 1000, castigoHoy: 1000 }, suma: { arrastre: 0.7, freno: 20, vida: 90, castigo: 1000, castigoHoy: 100 } }, // hoy: si se jugó ayer
};

// Sigue el ataque y la defensa de cada equipo en K indicadores a la vez. juegos: [{ id, inicio, equipos, neutral, z: [local, visitante] }]; z: sus indicadores ya en la misma escala (0: normal), o null si ese partido aún no los tiene.
// Devuelve { antes: Map id → rasgos(local, visitante), ahora: (local, visitante) → rasgos, estado }. estado: el arranque de la temporada siguiente.
export function seguirIndicadores(juegos, c, K, arranque, { minimo, hasta = null, seguido = true, signo }) {
  const previa = arranque?.equipos ?? null; const n = new Map(); for (const j of juegos) for (const e of j.equipos) n.set(e, (n.get(e) ?? 0) + 1);
  const ids = [...new Set([...(previa ? Object.keys(previa).map(Number) : []), ...[...n].filter(([, x]) => x >= minimo).map(([e]) => e)])].sort((a, b) => a - b); const ix = new Map(ids.map((e, i) => [e, i]));
  const T = ids.length + 1; const OTRO = T - 1; const CAMPO = 2 * T; const MEDIA = 2 * T + 1; const P = 2 * T + 2; const flojos = arranque?.flojos ?? [new Array(K).fill(0), new Array(K).fill(0)];
  const m = Array.from({ length: K }, (_, k) => { const v = new Float64Array(P); ids.forEach((e, i) => { const de = previa?.[e]; for (const l of [0, 1]) v[l * T + i] = !previa ? 0 : de ? c.arrastre * de[l][k] : 0.45 * flojos[l][k]; }); v[OTRO] = flojos[0][k]; v[T + OTRO] = flojos[1][k]; v[CAMPO] = arranque?.campo[k] ?? 0; v[MEDIA] = arranque?.media[k] ?? 0; return v; });
  const F = new Float64Array(P).fill(c.freno); F[OTRO] = 10; F[T + OTRO] = 10; F[CAMPO] = 300; F[MEDIA] = 50; const A = new Float64Array(P * P); const z = Array.from({ length: K }, () => new Float64Array(P)); let x = m.map((v) => v.slice()); let ayer = null; const antes = new Map();
  const resuelve = () => { const L = resolverPlana(A, F, null, P); return z.map((zk, k) => { const r = zk.slice(); const mk = m[k]; for (let i = 0; i < P; i++) for (let j = 0; j <= i; j++) { const a = A[i * P + j]; if (a) { r[i] -= a * mk[j]; if (i !== j) r[j] -= a * mk[i]; } } const d = L(r); for (let i = 0; i < P; i++) d[i] += mk[i]; return d; }); };
  const olvida = (dias) => { if (!c.vida || !dias) return; const f = 0.5 ** (dias / c.vida); for (let i = 0; i < A.length; i++) A[i] *= f; for (const v of z) for (let i = 0; i < P; i++) v[i] *= f; };
  const lugar = (e) => ix.get(e) ?? OTRO; // rasgos: en cada indicador, lo que ponen los dos ataques y lo que ponen las dos defensas; restados para la diferencia y sumados para el total
  const rasgos = (local, visitante) => { const [h, a] = [lugar(local), lugar(visitante)]; const r = new Float64Array(2 * K); for (let k = 0; k < K; k++) { const v = x[k]; r[k] = v[h] + signo * v[a]; r[K + k] = v[T + a] + signo * v[T + h]; } return r; };
  for (const [d, hoy] of Map.groupBy(juegos, (j) => dia(j.inicio))) {
    if (ayer !== null) { olvida(d - ayer); if (seguido) x = resuelve(); } ayer = d; if (seguido) for (const j of hoy) antes.set(j.id, rasgos(...j.equipos));
    for (const j of hoy) {
      if (!j.z) continue; const [h, a] = j.equipos.map(lugar); const campo = j.neutral ? 0 : 0.5;
      for (const [l, ataca, defiende] of [[0, h, a], [1, a, h]]) { const donde = [[ataca, 1], [T + defiende, 1], [CAMPO, l ? -campo : campo], [MEDIA, 1]]; for (const [p, v] of donde) { for (let k = 0; k < K; k++) z[k][p] += v * j.z[l][k]; for (const [q, w] of donde) if (q <= p) A[p * P + q] += v * w; } }
    }
  }
  if (hasta !== null && ayer !== null && hasta > ayer) olvida(hasta - ayer); x = resuelve();
  const centro = [0, 1].map((l) => x.map((v) => (T > 1 ? suma([...v.slice(l * T, l * T + T - 1)]) / (T - 1) : 0))); const red = (y) => Math.round(y * 1e4) / 1e4;
  const estado = { equipos: Object.fromEntries(ids.map((e, i) => [e, [0, 1].map((l) => x.map((v, k) => red(v[l * T + i] - centro[l][k])))])), flojos: [0, 1].map((l) => x.map((v, k) => red(v[l * T + OTRO] - centro[l][k]))), campo: x.map((v) => red(v[CAMPO])), media: x.map((v, k) => red(v[MEDIA] + centro[0][k] + centro[1][k])) };
  return { antes, ahora: rasgos, estado, conoce: (e) => ix.has(e) };
}

// Cada y ≈ fijo + pesos·x, con todo en la misma escala. castigos: lo que se frena el peso de cada columna. ys: varias y de los mismos casos. Devuelve [{ pesos, fijo }], una por y.
export function regresiones(X, ys, castigos) {
  const n = X.length; const P = X[0].length; const mu = new Float64Array(P); const sd = new Float64Array(P); for (const x of X) for (let k = 0; k < P; k++) mu[k] += x[k] / n; for (const x of X) for (let k = 0; k < P; k++) sd[k] += (x[k] - mu[k]) ** 2 / n; for (let k = 0; k < P; k++) sd[k] = Math.sqrt(sd[k]) + 1e-9;
  const raiz = castigos.map(Math.sqrt); const my = ys.map((y) => suma(y) / n); const A = Array.from({ length: P }, () => new Float64Array(P)); const z = ys.map(() => new Float64Array(P)); const t = new Float64Array(P); // cada columna dividida por la raíz de su freno: así resolver() las frena todas con 1
  X.forEach((x, i) => { for (let k = 0; k < P; k++) t[k] = (x[k] - mu[k]) / sd[k] / raiz[k]; for (let v = 0; v < ys.length; v++) { const r = ys[v][i] - my[v]; const zv = z[v]; for (let k = 0; k < P; k++) zv[k] += t[k] * r; } for (let k = 0; k < P; k++) { const a = t[k]; const f = A[k]; for (let j = 0; j <= k; j++) f[j] += a * t[j]; } });
  return ys.map((_, v) => { const pesos = [...resolver(A, z[v], 1)].map((w, k) => w / sd[k] / raiz[k]); return { pesos, fijo: my[v] - suma(pesos.map((w, k) => w * mu[k])) }; });
}
export const aplica = ({ pesos, fijo }, x) => { let s = fijo; for (let k = 0; k < x.length; k++) s += pesos[k] * x[k]; return s; };

// La escala de cada indicador: { media: […], escala: […] } de todos los partidos que lo traen. datos: { indicador: n }.
export function escalas(cajas, nombres) {
  const r = { media: [], escala: [] }; for (const k of nombres) { const v = cajas.map((c) => c[k]).filter(Number.isFinite); const m = v.length ? suma(v) / v.length : 0; r.media.push(m); r.escala.push(v.length ? Math.sqrt(suma(v.map((x) => (x - m) ** 2)) / v.length) || 1 : 1); } return r;
}
const enEscala = (datos, nombres, { media, escala }) => Float64Array.from(nombres, (k, i) => (Number.isFinite(datos[k]) ? (datos[k] - media[i]) / escala[i] : 0));
// Lo que se espera en cada parte del partido. x: { dif, suma }, los rasgos de ese partido. Con pesos propios de cada parte (propias) salen de ellos; si no, del partido entero repartido.
const porPartes = (m, x) => { const todo = m.dif ? Object.fromEntries(QUE.map((q) => [q, aplica(m[q], x[q])])) : null; return Object.fromEntries(Object.entries(m.partes).map(([a, y]) => { const p = y.pesos ? Object.fromEntries(QUE.map((q) => [q, aplica(y.pesos[q], x[q])])) : todo; return [a, enParte(y, p.dif, p.suma)]; })); };
const conZ = (juegos, datos, nombres, esc) => juegos.map((j) => { const d = j.equipos.map((e) => datos.get(`${j.id}|${e}`)); return { ...j, z: d.every(Boolean) ? d.map((x) => enEscala(x, nombres, esc)) : null }; });

// temporadas: [{ juegos, datos: Map 'partido|equipo' → { indicador: n }, hoy: Map partido → { dif: [n], suma: [n] } }], de la más antigua a la de ahora; la primera solo sirve de punto de partida. hoy: lo que cambia ese día (descanso, quarterback…), ya restado o sumado.
// Devuelve { casos, error, modelo }, como ajustarRival (rival.mjs): el error es el de la temporada de ahora con lo medido solo en las anteriores.
export function ajustarCruces(deporte, temporadas, nombres) {
  const cfg = EQUIPOS[deporte]; const partes = Object.keys(cfg.ambitos); const cr = CRUCES[deporte]; const K = nombres.length; const esc = escalas(temporadas.flatMap((t) => [...t.datos.values()]), nombres); const arranque = { dif: null, suma: null }; const indicadores = { dif: null, suma: null }; let ultimo; const casos = [];
  temporadas.forEach(({ juegos, datos, hoy }, t) => {
    const actual = t === temporadas.length - 1; if (actual) ultimo = structuredClone({ arranque, indicadores }); const op = { minimo: actual ? cr.minimoActual : cr.minimo }; const jz = conZ(juegos, datos, nombres, esc);
    const f = Object.fromEntries(QUE.map((q) => [q, seguir(juegos, deporte, q, arranque[q], op)])); const s = Object.fromEntries(QUE.map((q) => [q, seguirIndicadores(jz, cr[q], K, indicadores[q], { ...op, signo: q === 'dif' ? -1 : 1 })]));
    for (const q of QUE) { const { fuerza, media, casa, flojos } = f[q]; arranque[q] = { fuerza, media, casa, flojos }; indicadores[q] = s[q].estado; } if (!t) return; const lleva = new Map();
    for (const j of juegos) {
      const previos = j.equipos.map((e) => lleva.get(e) ?? { n: 0, a: 0, menos: 0 }); const puntos = Object.fromEntries(partes.map((a) => [a, [0, 1].map((k) => puntosDe(j, k, a, cfg))])); const m = Math.min(...puntos.FG); j.equipos.forEach((e, k) => lleva.set(e, { n: previos[k].n + 1, a: previos[k].a + puntos.FG[k], menos: previos[k].menos + m }));
      if (!j.equipos.every((e) => f.dif.primera.has(e))) continue;
      casos.push({ t, x: Object.fromEntries(QUE.map((q) => [q, Float64Array.from([f[q].antes.get(j.id), j.neutral ? 0 : 1, ...hoy.get(j.id)[q], ...s[q].antes.get(j.id)])])), puntos, prom: previos.every((p) => p.n >= 3) ? { a: previos.map((p) => p.a / p.n), menos: suma(previos.map((p) => p.menos / p.n)) / 2 } : null });
    }
  });
  const ultima = temporadas.length - 1; const antes = casos.filter((c) => c.t < ultima); if (antes.length < 500 || new Set(antes.map((c) => c.t)).size < 2) return { casos: casos.length }; const cosas = temporadas.map((t) => t.hoy.values().next().value).find(Boolean);
  const castigos = Object.fromEntries(QUE.map((q) => [q, [1, 1, ...cosas[q].map((_, i) => [cr[q].castigoHoy ?? 1].flat()[i] ?? [cr[q].castigoHoy ?? 1].flat()[0]), ...new Array(2 * K).fill(cr[q].castigo)]]));
  const deParte = (c, a, q) => (q === 'dif' ? c.puntos[a][0] - c.puntos[a][1] : suma(c.puntos[a])); const med = (v) => suma(v) / v.length; const recta = (x, y) => { const [mx, my] = [med(x), med(y)]; const pend = suma(x.map((v, i) => (v - mx) * (y[i] - my))) / suma(x.map((v) => (v - mx) ** 2)); return { pend, fijo: my - pend * mx }; };
  const medidas = cr.propias ? partes : ['FG']; const pesosDe = (l) => { const r = Object.fromEntries(QUE.map((q) => [q, regresiones(l.map((c) => c.x[q]), medidas.map((a) => l.map((c) => deParte(c, a, q))), castigos[q])])); return Object.fromEntries(medidas.map((a, i) => [a, { dif: r.dif[i], suma: r.suma[i] }])); };
  const ajusta = (l) => { // el reparto por partes y lo que suele variar se miden pronosticando cada temporada con las demás: así no parece más seguro de lo que es
    const p = new Map(); for (const t of new Set(l.map((c) => c.t))) { const m = pesosDe(l.filter((c) => c.t !== t)); for (const c of l) if (c.t === t) p.set(c, Object.fromEntries(medidas.map((a) => [a, Object.fromEntries(QUE.map((q) => [q, aplica(m[a][q], c.x[q])]))]))); } const final = pesosDe(l);
    if (cr.propias) return { partes: Object.fromEntries(partes.map((a) => { // en béisbol muchas entradas acaban a cero: lo que hará el que menos anote se corrige con lo que ha pasado de verdad
      const P = l.map((c) => p.get(c)[a]); const base = { pesos: final[a], dif: 1, suma: 1, fijo: 0, desvio: Math.sqrt(med(P.map((x, i) => (deParte(l[i], a, 'dif') - x.dif) ** 2))) }; const { pend, fijo } = recta(P.map((x) => enParte(base, x.dif, x.suma).menos), l.map((c) => Math.min(...c.puntos[a]))); return [a, { ...base, menos: [fijo, pend] }];
    })) };
    const P = l.map((c) => p.get(c).FG); return { ...final.FG, partes: Object.fromEntries(partes.map((a) => { const d = l.map((c) => deParte(c, a, 'dif')); const dif = suma(P.map((x, i) => x.dif * d[i])) / suma(P.map((x) => x.dif ** 2)); const { pend, fijo } = recta(P.map((x) => x.suma), l.map((c) => deParte(c, a, 'suma'))); return [a, { dif, suma: pend, fijo, desvio: Math.sqrt(med(P.map((x, i) => (d[i] - dif * x.dif) ** 2))) }]; })) };
  };
  const hoy = casos.filter((c) => c.t === ultima); let error = null;
  if (hoy.length) {
    const m = ajusta(antes); const x = hoy.map((c) => porPartes(m, c.x)); const raiz = (v) => (v.length ? Math.round(Math.sqrt(suma(v.map((y) => y * y)) / v.length) * 100) / 100 : null); const con = hoy.map((c, i) => [c, x[i].FG]).filter(([c]) => c.prom); const pct = (l) => (l.length ? Math.round((1000 * l.filter(([, s]) => s).length) / l.length) / 10 : null);
    const favoritos = (parte) => hoy.flatMap((c, i) => { const [a, b] = c.puntos[parte]; const { gana } = x[i][parte]; return a !== b ? [[Math.max(gana, 1 - gana), (gana > 0.5) === (a > b)]] : []; }); const de75 = (parte) => { const l = favoritos(parte).filter(([g]) => g >= 0.75); return { partidos: l.length, dice: l.length ? Math.round((1000 * suma(l.map(([g]) => g))) / l.length) / 10 : null, acierta: pct(l) }; };
    error = { partidos: hoy.length, dif: raiz(hoy.map((c, i) => deParte(c, 'FG', 'dif') - x[i].FG.dif)), suma: raiz(hoy.map((c, i) => deParte(c, 'FG', 'suma') - x[i].FG.suma)), equipo: { promedio: raiz(con.flatMap(([c]) => [0, 1].map((k) => c.puntos.FG[k] - c.prom.a[k]))), hoy: raiz(con.flatMap(([c, y]) => [0, 1].map((k) => c.puntos.FG[k] - (y.suma + (k ? -y.dif : y.dif)) / 2))) }, ambos: { promedio: raiz(con.map(([c]) => Math.min(...c.puntos.FG) - c.prom.menos)), hoy: raiz(con.map(([c, y]) => Math.min(...c.puntos.FG) - y.menos)) },
      ganador: pct(favoritos('FG')), gana75: de75('FG'), ...Object.fromEntries(AMBITOS_GANADOR.filter((a) => a !== 'FG' && partes.includes(a)).map((a) => [`gana75${a}`, de75(a)])) };
  }
  return { casos: casos.length, error, modelo: { nombres, escalas: esc, ...ultimo, ...ajusta(casos) } };
}

// Para los partidos que vienen. juegos y datos: los de esta temporada, ya jugados. Devuelve ({ local, visitante, inicio, neutral, hoy: { dif, suma } }) → { FG: { dif, suma, menos, gana }, H1: … }, o null si no se conoce a alguno de los dos.
export function pronosticarCruces(deporte, modelo, { juegos, datos }, ahora = Date.now()) {
  const cr = CRUCES[deporte]; const op = { minimo: cr.minimoActual, hasta: dia(ahora), seguido: false }; const jz = conZ(juegos, datos, modelo.nombres, modelo.escalas);
  const f = { dif: seguir(juegos, deporte, 'dif', modelo.arranque.dif, op), suma: seguir(juegos, deporte, 'suma', modelo.arranque.suma, { ...op, seguido: true }) }; const s = Object.fromEntries(QUE.map((q) => [q, seguirIndicadores(jz, cr[q], modelo.nombres.length, modelo.indicadores[q], { ...op, signo: q === 'dif' ? -1 : 1 })]));
  return ({ local, visitante, neutral, hoy }) => {
    const es = [local, visitante]; if (!es.some((e) => f.dif.primera.has(e))) return null; const de = (q, e) => f[q].fuerza[e] ?? f[q].flojos; const base = { dif: de('dif', local) - de('dif', visitante) + (neutral ? 0 : f.dif.casa), suma: de('suma', local) + de('suma', visitante) + f.suma.media + f.suma.paso };
    return porPartes(modelo, Object.fromEntries(QUE.map((q) => [q, Float64Array.from([base[q], neutral ? 0 : 1, ...hoy[q], ...s[q].ahora(local, visitante)])])));
  };
}
