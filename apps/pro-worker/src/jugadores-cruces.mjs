// Jugadores de fútbol americano, hockey y béisbol: lo que se espera de cada uno en el partido de hoy, con todos los indicadores que se miden en su deporte, los suyos y los de los dos equipos. En baloncesto lo hace jugadores-hoy.mjs y en fútbol, futbol-jugador-hoy.mjs.
// 1) Lo suyo: cada indicador del jugador, a la larga y en sus últimos partidos, cerca de lo normal de su puesto mientras lleva pocos. De ahí sale lo que haría contra un rival cualquiera.
// 2) Encima, el partido de hoy: el ataque y la defensa de los dos equipos en cada indicador, lo que el rival deja hacer a los de su puesto, el portero o el lanzador que tiene delante, los compañeros que faltan o vuelven y los que le faltan al rival, el campo y el descanso.
// Cuánto cuenta cada cosa en cada mercado se mide con las temporadas anteriores y esta, siempre con lo que se sabía antes de cada partido, y se vuelve a medir cada día con los de la noche anterior. Lógica pura.
import { ausente as yaFaltaba, seguirPlantillas } from './bajas.mjs';
import { escalas } from './cruces.mjs';
import { dia, resolverPlana } from './rival.mjs';

const suma = (v) => { let s = 0; for (const x of v) s += x; return s; }; const red = (x) => Math.round(x * 1e4) / 1e4; const corto = (x) => Number(x.toPrecision(5)); const DIA = 864e5;
const LARGO = 20; // días sin jugar a partir de los que el descanso ya no cuenta más
// Cuánto se le exige a cada cosa para contar, en partidos de jugador: `propio`, los demás indicadores suyos; `partido`, los de los dos equipos, los que faltan y el que tiene delante; `extra`, el puesto, el campo y el descanso. Lo suyo en ese mismo mercado, casi nada.
export const CASTIGO = { propio: 300, partido: 3000, extra: 100 };

// ───────── lo de cada jugador y lo de cada equipo, partido a partido ─────────
// c, la configuración del deporte (JUGADORES, jugadores-datos.mjs): cuentas, lo que se cuenta de cada jugador en un partido; papeles: { papel: { indicadores: { nombre: [cuenta, entre cuál] }, mercados: { mercado: { de: [[cuenta, veces]], uso: la cuenta que dice que jugó en ese papel, minimo } }, contra: el papel del que tiene delante } };
// principal, el papel del que se cuentan las bajas; larga y corta, partidos en los que uno pasa a contar la mitad; freno, partidos de lo normal en su puesto que se suman a los suyos; arrastre, lo que queda de la temporada anterior; equipo: { vida, freno, puesto }; plantilla: como en bajas.mjs.
const armar = (c) => { const ix = new Map(c.cuentas.map((k, i) => [k, i])); const de = (k) => { const i = ix.get(k); if (i === undefined) throw new Error(`cuenta desconocida: ${k}`); return i; }; return Object.fromEntries(Object.entries(c.papeles).map(([p, x]) => [p, { ...x, lista: Object.values(x.indicadores).map((l) => l.map(de)), mercados: Object.fromEntries(Object.entries(x.mercados).map(([m, y]) => { const l = y.de.map(([k, v = 1]) => [de(k), v]); const uso = y.uso === undefined ? null : de(y.uso); return [m, { ...y, l, valor: (v) => { let s = 0; for (const [i, w] of l) s += w * v[i]; return s; }, cuenta: (v) => uso === null || v[uso] > 0 }]; })) }])); };
const normalesDe = (c, papeles, temporadas) => { const r = Object.fromEntries(Object.keys(papeles).map((p) => [p, {}])); for (const { gente } of temporadas) for (const l of gente.values()) for (const f of l) for (const q of [f.puesto, 'todos']) { const x = (r[f.papel][q] ??= { n: 0, v: new Float64Array(c.cuentas.length) }); x.n++; f.c.forEach((y, i) => { x.v[i] += y; }); } return Object.fromEntries(Object.entries(r).map(([p, x]) => [p, Object.fromEntries(Object.entries(x).map(([q, { n, v }]) => [q, v.map((y) => y / n)]))])); };

function seguirGente(c, papeles, normales, K) {
  const C = c.cuentas.length; const [vl, vc, ve] = [c.larga, c.corta, c.equipo.vida].map((n) => 0.5 ** (1 / n)); const jugadores = new Map(); const equipos = new Map(); const cede = new Map(); const ultimo = new Map(); const plantillas = seguirPlantillas({ columnas: C, ...c.plantilla }); const habitual = c.plantilla?.habitual ?? 0.85;
  const eq = (e) => equipos.get(e) ?? equipos.set(e, { w: 0, a: new Float64Array(K), d: new Float64Array(K) }).get(e); const nivel = (e) => { const x = equipos.get(e); const f = x ? 1 / (x.w + c.equipo.freno) : 0; const v = (l) => (x ? l.map((y) => y * f) : new Float64Array(K)); return { a: v(x?.a), d: v(x?.d) }; };
  const largo = (x, mu, i) => (x.l[i] + c.freno * mu[i]) / (x.wl + c.freno); const muDe = (papel, puesto) => normales[papel][puesto] ?? normales[papel].todos;
  const g = { jugadores, equipos, ultimo, plantillas, nivel,
    // Empieza una temporada: de lo anterior queda una parte.
    nueva() { for (const x of jugadores.values()) { for (const v of [x.l, x.s]) for (let i = 0; i < C; i++) v[i] *= c.arrastre; x.wl *= c.arrastre; x.ws *= c.arrastre; x.n = 0; } for (const x of equipos.values()) { for (const v of [x.a, x.d]) for (let i = 0; i < K; i++) v[i] *= c.arrastre; x.w *= c.arrastre; } for (const m of cede.values()) for (const v of Object.values(m)) for (let i = 0; i < 3; i++) v[i] *= c.arrastre; },
    // Los indicadores de un jugador: los de la larga y lo que se han movido últimamente. null si aún no ha jugado.
    indicadores(papel, id) {
      const x = jugadores.get(`${papel}|${id}`); if (!x?.wl) return null; const { lista } = papeles[papel]; const mu = muDe(papel, x.puesto); const todos = normales[papel].todos; const N = lista.length; const r = new Float64Array(2 * N); // una entre otra: con pocas ocasiones, cerca de lo normal de todos
      for (let i = 0; i < N; i++) { const [a, b] = lista[i]; if (b === undefined) { r[i] = largo(x, mu, a); r[N + i] = (x.s[a] + c.corta * r[i]) / (x.ws + c.corta) - r[i]; continue; } const la = largo(x, mu, a) + todos[a]; const lb = largo(x, mu, b) + todos[b]; if (lb > 1e-9) { r[i] = la / lb; r[N + i] = (x.s[a] + c.corta * la) / (x.s[b] + c.corta * lb) - r[i]; } } return r;
    },
    // Lo que hace en un mercado: [a la larga, lo que se ha movido últimamente].
    base(papel, id, mercado) { const x = jugadores.get(`${papel}|${id}`); const mu = muDe(papel, x.puesto); let [a, b] = [0, 0]; for (const [i, w] of papeles[papel].mercados[mercado].l) { const l = largo(x, mu, i); a += w * l; b += w * ((x.s[i] + c.corta * l) / (x.ws + c.corta) - l); } return [a, b]; },
    // Lo que un equipo deja hacer a los de un puesto en un mercado frente a lo que esos jugadores suelen hacer (0: lo mismo).
    cedePuesto(e, puesto, mercado) { const v = cede.get(`${e}|${puesto}`)?.[mercado]; if (!v || !(v[1] > 0)) return 0; const n = (c.equipo.puesto * v[1]) / v[2]; return (v[0] + n) / (v[1] + n) - 1; },
    // Lo que pierde o recupera un equipo en cada cuenta: entero y por puestos. fuera: Set de los que no juegan; null: no se sabe.
    faltan(e, fuera) { const todo = new Float64Array(C); const puestos = {}; if (fuera) for (const j of plantillas.plantilla(e)) { const d = (fuera.has(j.id) ? 0 : j.sano) - j.parte; if (Math.abs(d) < 1e-6) continue; const p = jugadores.get(`${c.principal}|${j.id}`)?.puesto; const v = (puestos[p] ??= new Float64Array(C)); for (let i = 0; i < C; i++) { todo[i] += d * j.nivel[i]; v[i] += d * j.nivel[i]; } } return { todo, puestos }; },
    // Los que se echaron de menos en un partido ya jugado: los habituales que no salieron.
    ausentes: (e, jugaron) => new Set(plantillas.plantilla(e).filter((j) => j.sano >= habitual && !jugaron.has(j.id)).map((j) => j.id)),
    // Suma un partido. gente: [[filas del local], [del visitante]]: { id, papel, puesto, c }; z: los indicadores de los dos equipos en la misma escala, o null; medias: Map 'papel|id' → { mercado: lo que hace a la larga }, de antes del partido.
    sumar(j, gente, z, medias) {
      if (z) { const [h, a] = j.equipos; const n = j.equipos.map(nivel); [[h, a, 0], [a, h, 1]].forEach(([e, o, k]) => { const [x, y] = [eq(e), eq(o)]; for (let i = 0; i < K; i++) { x.a[i] = x.a[i] * ve + z[k][i] - n[1 - k].d[i]; y.d[i] = y.d[i] * ve + z[k][i] - n[k].a[i]; } }); for (const e of j.equipos) eq(e).w = eq(e).w * ve + 1; }
      j.equipos.forEach((e, k) => {
        const principales = gente[k].filter((f) => f.papel === c.principal); if (principales.length) plantillas.sumar(e, principales.map((f) => ({ id: f.id, v: f.c }))); ultimo.set(e, j.inicio); const hecho = new Map(); const rival = j.equipos[1 - k];
        for (const f of gente[k]) {
          const clave = `${f.papel}|${f.id}`; const x = jugadores.get(clave) ?? jugadores.set(clave, { l: new Float64Array(C), s: new Float64Array(C), wl: 0, ws: 0, n: 0, puesto: 'todos' }).get(clave);
          for (const [m, b] of Object.entries(medias?.get(clave) ?? {})) { const y = papeles[f.papel].mercados[m]; if (!y.cuenta(f.c)) continue; const q = `${x.puesto}|${m}`; const v = hecho.get(q) ?? hecho.set(q, [0, 0]).get(q); v[0] += y.valor(f.c); v[1] += b; }
          for (let i = 0; i < C; i++) { x.l[i] = x.l[i] * vl + f.c[i]; x.s[i] = x.s[i] * vc + f.c[i]; } x.wl = x.wl * vl + 1; x.ws = x.ws * vc + 1; x.n++; if (f.puesto) x.puesto = f.puesto; x.equipo = e; x.inicio = j.inicio;
        }
        for (const [q, [n, b]] of hecho) { const [puesto, m] = q.split('|'); const o = cede.get(`${rival}|${puesto}`) ?? cede.set(`${rival}|${puesto}`, {}).get(`${rival}|${puesto}`); const v = (o[m] ??= [0, 0, 0]); v[0] = v[0] * ve + n; v[1] = v[1] * ve + b; v[2] = v[2] * ve + 1; }
      });
    } };
  return g;
}

// ───────── los rasgos de un partido ─────────
// Lo que es igual para todos los de un papel en un equipo: [ataque y defensa del suyo, ataque y defensa del rival, lo que le falta al suyo, lo que le falta al rival, el que tiene delante, campo, descanso, los del día].
const descanso = (inicio, antes) => (antes && inicio - antes < 60 * DIA ? Math.min(LARGO, (inicio - antes) / DIA) : LARGO); const seguido = (inicio, antes) => (antes && inicio - antes < 1.4 * DIA ? 1 : 0);
function delLado(g, papeles, papel, { equipo, rival, campo, inicio, suyos, otros, delante, del }) {
  const [x, y] = [g.nivel(equipo), g.nivel(rival)]; const p = papeles[papel]; const N = p.contra ? papeles[p.contra].lista.length : 0; const de = p.contra && delante ? g.indicadores(p.contra, delante) : null; const [a, b] = [g.ultimo.get(equipo), g.ultimo.get(rival)];
  return Float64Array.from([...x.a, ...x.d, ...y.a, ...y.d, ...suyos.todo, ...otros.todo, ...(N ? [de ? 1 : 0, ...(de ? de.slice(0, N) : new Array(N).fill(NaN))] : []), campo, descanso(inicio, a), descanso(inicio, b), seguido(inicio, a), seguido(inicio, b), ...del]);
}
const EXTRAS = 7; // lo de cada jugador ese día, por mercado: lo que deja hacer el rival a los de su puesto, los que faltan de su puesto (solo y por lo que hace él), si vuelve de una baja, si es nuevo en el equipo, si lleva mucho sin jugar y él mismo
const extras = (p, { cede, grupo, vuelve, nuevo, parado }) => [p * cede, grupo, p * grupo, p * vuelve, p * nuevo, p * parado, p];
const suEstado = (x, g, equipo, inicio) => { const u = g.ultimo.get(equipo); return { vuelve: u && x.inicio < u - DIA ? 1 : 0, nuevo: x.equipo !== equipo ? 1 : 0, parado: inicio - x.inicio > 21 * DIA ? 1 : 0 }; };

const recorta = (z) => Math.max(-TOPE, Math.min(TOPE, z)); const TOPE = 5; // un dato rarísimo no manda más que uno muy raro
// Los pesos de y ≈ fijo + w·x, con cada columna en la misma escala. fila(i, x): escribe la fila i en x.
function regresion(n, P, fila, y, castigo, tope) {
  const x = new Float64Array(P); const mu = new Float64Array(P); const sd = new Float64Array(P); for (let i = 0; i < n; i++) { fila(i, x); for (let k = 0; k < P; k++) { mu[k] += x[k]; sd[k] += x[k] * x[k]; } } for (let k = 0; k < P; k++) { mu[k] /= n; sd[k] = Math.sqrt(Math.max(0, sd[k] / n - mu[k] ** 2)); } let my = 0; for (let i = 0; i < n; i++) my += y[i] / n;
  const A = new Float64Array(P * P); const z = new Float64Array(P); for (let i = 0; i < n; i++) { fila(i, x); const r = y[i] - my; for (let k = 0; k < P; k++) x[k] = sd[k] > 1e-9 ? tope[k]((x[k] - mu[k]) / sd[k]) : 0; for (let k = 0; k < P; k++) { const a = x[k]; if (!a) continue; z[k] += a * r; const f = k * P; for (let q = 0; q <= k; q++) A[f + q] += a * x[q]; } }
  return { w: resolverPlana(A, castigo, z, P), mu, sd, fijo: my, tope };
}
const aplica = ({ w, mu, sd, fijo, tope }, x) => { let s = fijo; for (let k = 0; k < w.length; k++) if (sd[k] > 1e-9) s += w[k] * tope[k]((x[k] - mu[k]) / sd[k]); return s; };

// ───────── cuánto cuenta cada cosa ─────────
// temporadas: [{ juegos: [{ id, inicio, equipos, neutral }], datos: Map 'partido|equipo' → { indicador: n }, gente: Map 'partido|equipo' → [{ id, papel, puesto, c }], delante: Map 'partido|equipo' → { papel: id } (el portero o el lanzador que sale), del: Map partido → [n] }], de la más antigua a la de ahora. nombres: los indicadores de equipo.
// Devuelve { casos, error, previas, modelo }. error: en la temporada de ahora, con lo medido solo en las anteriores, lo que falla el promedio del jugador, lo que falla solo con lo suyo y lo que falla con el partido de hoy. previas: Map 'partido|jugador' → lo que se esperaba de él. modelo: lo que necesita esperarGente(), para guardarlo.
const NECESARIOS = 400;
export function ajustarGente(c, temporadas, nombres, castigo = { ...CASTIGO, ...c.castigo }) {
  const papeles = armar(c); const K = nombres.length; const normales = normalesDe(c, papeles, temporadas); const esc = escalas(temporadas.flatMap((t) => [...t.datos.values()]), nombres); const g = seguirGente(c, papeles, normales, K); const enEscala = (d) => (d ? Float64Array.from(nombres, (k, i) => (Number.isFinite(d[k]) ? (d[k] - esc.media[i]) / esc.escala[i] : 0)) : null);
  const lados = Object.fromEntries(Object.keys(papeles).map((p) => [p, []])); const casos = Object.fromEntries(Object.values(papeles).flatMap((p) => Object.keys(p.mercados)).map((m) => [m, []])); const puestos = Object.fromEntries(Object.entries(normales).map(([p, x]) => [p, Object.keys(x).filter((q) => q !== 'todos')])); const dados = {}; const ultima = temporadas.length - 1;
  temporadas.forEach(({ juegos, datos, gente, delante, del }, t) => {
    if (t) g.nueva(); dados.t = new Map(); const D = del?.values().next().value?.length ?? 0;
    for (const hoy of Map.groupBy(juegos, (j) => dia(j.inicio)).values()) {
      const listos = hoy.map((j) => {
        const filas = j.equipos.map((e) => gente.get(`${j.id}|${e}`) ?? []); const medias = new Map(); const jugaron = filas.map((l) => new Set(l.filter((f) => f.papel === c.principal).map((f) => f.id))); const fuera = j.equipos.map((e, k) => (!jugaron[k].size ? null : c.previsto ? new Set(g.plantillas.plantilla(e).filter((x) => yaFaltaba(x, c.previsto)).map((x) => x.id)) : g.ausentes(e, jugaron[k]))); const falta = j.equipos.map((e, k) => g.faltan(e, fuera[k]));
        j.equipos.forEach((e, k) => { const deLado = {}; for (const f of filas[k]) {
          const x = g.jugadores.get(`${f.papel}|${f.id}`); if (!x?.wl) continue; const p = papeles[f.papel]; const med = {}; medias.set(`${f.papel}|${f.id}`, med); let ind = null; const lleva = dados.t.get(`${f.papel}|${f.id}`);
          for (const [m, y] of Object.entries(p.mercados)) {
            const [b, corta] = g.base(f.papel, f.id, m); med[m] = b; if (!t || !y.cuenta(f.c) || b < y.minimo || (y.papel && g.base(f.papel, f.id, y.papel)[0] === 0)) continue;
            ind ??= Float32Array.from([...g.indicadores(f.papel, f.id), ...puestos[f.papel].map((q) => (q === x.puesto ? 1 : 0))]);
            if (!deLado[f.papel]) { deLado[f.papel] = lados[f.papel].length; lados[f.papel].push(delLado(g, papeles, f.papel, { equipo: e, rival: j.equipos[1 - k], campo: j.neutral ? 0 : k ? -0.5 : 0.5, inicio: j.inicio, suyos: falta[k], otros: falta[1 - k], delante: delante?.get(`${j.id}|${j.equipos[1 - k]}`)?.[p.contra], del: del?.get(j.id) ?? new Array(D).fill(0) })); }
            const grupo = y.l.reduce((a, [i, w]) => a + w * (falta[k].puestos[x.puesto]?.[i] ?? 0), 0); const u = lleva?.[m]; casos[m].push({ t, lado: deLado[f.papel], ind, b, corta, y: y.valor(f.c), e: { cede: g.cedePuesto(j.equipos[1 - k], x.puesto, m), grupo, ...suEstado(x, g, e, j.inicio) }, prom: u?.n >= 3 ? u.s / u.n : null, quien: `${j.id}|${f.id}` });
          }
        } });
        return [j, filas, medias];
      });
      for (const [j, filas, medias] of listos) {
        const z = j.equipos.map((e) => enEscala(datos.get(`${j.id}|${e}`))); g.sumar(j, filas, z.every(Boolean) ? z : null, medias);
        for (const f of filas.flat()) { const k = `${f.papel}|${f.id}`; const u = dados.t.get(k) ?? dados.t.set(k, {}).get(k); for (const [m, y] of Object.entries(papeles[f.papel].mercados)) if (y.cuenta(f.c)) { const v = (u[m] ??= { n: 0, s: 0 }); v.n++; v.s += y.valor(f.c); } }
      }
    }
  });
  const papelDe = Object.fromEntries(Object.entries(papeles).flatMap(([p, x]) => Object.keys(x.mercados).map((m) => [m, p]))); const mide = (m, l) => pesosDe(l, lados[papelDe[m]], castigo, papeles[papelDe[m]].lista.length); const r3 = (x) => Math.round(x * 1000) / 1000;
  const error = {}; const pesos = {}; let n = 0; const previas = new Map();
  for (const [m, l] of Object.entries(casos)) {
    n += l.length; const antes = l.filter((x) => x.t < ultima); const hoy = l.filter((x) => x.t === ultima && x.prom !== null); const si = papeles[papelDe[m]].mercados[m].si;
    if (antes.length >= NECESARIOS && hoy.length) { const w = mide(m, antes); const p = hoy.map((x) => predice(w, x, lados[papelDe[m]][x.lado], si)); const falla = (f) => r3(Math.sqrt(suma(hoy.map((x, i) => (f(x, i) - x.y) ** 2)) / hoy.length)); error[m] = { n: hoy.length, media: r3(suma(hoy.map((x) => x.y)) / hoy.length), dice: r3(suma(p) / p.length), promedio: falla((x) => x.prom), suyo: falla((x) => w.uno(x)), hoy: falla((x, i) => p[i]) }; hoy.forEach((x, i) => { const o = previas.get(x.quien) ?? previas.set(x.quien, {}).get(x.quien); o[m] = p[i]; }); }
    if (l.length >= NECESARIOS) pesos[m] = mide(m, l);
  }
  return { casos: n, error, previas, modelo: resumen(c, g, papeles, puestos, pesos, temporadas.at(-1)) };
}
const predice = (w, x, lado, si) => { const p = w.uno(x); const y = p + w.dos(p, lado, x.e); return Math.max(0, si ? Math.min(1, y) : y); };

const SUYOS = 3; // lo que hace en ese mercado a la larga, lo que se ha movido y lo mismo al cuadrado: los muy buenos se alejan de los demás más de lo que parece
function pesosDe(l, lados, castigo, N) {
  const Q = l[0].ind.length; const P = Q + SUYOS; const poner = (c, x) => { x[0] = c.b; x[1] = c.corta; x[2] = c.b * c.b; for (let k = 0; k < Q; k++) x[k + SUYOS] = c.ind[k]; }; const fila = (i, x) => poner(l[i], x); const y = l.map((c) => c.y);
  const uno = regresion(l.length, P, fila, y, Float64Array.from({ length: P }, (_, k) => (k < SUYOS ? [1, 30, 30][k] : k < SUYOS + 2 * N ? castigo.propio : castigo.extra)), Array.from({ length: P }, (_, k) => (k < SUYOS ? (z) => z : recorta)));
  const x = new Float64Array(P); const p1 = l.map((c, i) => { fila(i, x); return Math.max(0, aplica(uno, x)); }); const dos = pesosPartido(l, lados, p1, castigo); return { uno: (c) => { poner(c, x); return Math.max(0, aplica(uno, x)); }, dos: (p, lado, e) => corrige(dos, p, lado, e), w1: uno, w2: dos };
}
// Lo que cambia el partido de hoy, por lo que hace él: y − p ≈ p·(z del lado · w) + extras·v. Los del mismo lado comparten z: se suman juntos.
function pesosPartido(l, lados, p1, castigo) {
  const S = lados[0].length; const P = S + EXTRAS; const usados = new Map(); l.forEach((c, i) => { const u = usados.get(c.lado) ?? usados.set(c.lado, { pp: 0, pr: 0, pe: new Float64Array(EXTRAS) }).get(c.lado); const p = p1[i]; const e = extras(p, c.e); u.pp += p * p; u.pr += p * (c.y - p); for (let k = 0; k < EXTRAS; k++) u.pe[k] += p * e[k]; });
  const mu = new Float64Array(S); const sd = new Float64Array(S); const n = new Float64Array(S); for (const i of usados.keys()) { const z = lados[i]; for (let k = 0; k < S; k++) if (Number.isFinite(z[k])) { mu[k] += z[k]; sd[k] += z[k] ** 2; n[k]++; } } for (let k = 0; k < S; k++) { mu[k] = n[k] ? mu[k] / n[k] : 0; sd[k] = n[k] ? Math.sqrt(Math.max(0, sd[k] / n[k] - mu[k] ** 2)) : 0; }
  const A = new Float64Array(P * P); const b = new Float64Array(P); const z = new Float64Array(S); let todo = 0;
  for (const [i, u] of usados) { const c = lados[i]; for (let k = 0; k < S; k++) z[k] = sd[k] > 1e-9 && Number.isFinite(c[k]) ? recorta((c[k] - mu[k]) / sd[k]) : 0; todo += u.pp; for (let k = 0; k < S; k++) { if (!z[k]) continue; b[k] += z[k] * u.pr; const a = u.pp * z[k]; const f = k * P; for (let q = 0; q <= k; q++) A[f + q] += a * z[q]; for (let q = 0; q < EXTRAS; q++) A[(S + q) * P + k] += z[k] * u.pe[q]; } }
  l.forEach((c, i) => { const e = extras(p1[i], c.e); const r = c.y - p1[i]; for (let k = 0; k < EXTRAS; k++) { b[S + k] += e[k] * r; for (let q = 0; q <= k; q++) A[(S + k) * P + S + q] += e[k] * e[q]; } });
  const media = todo / l.length; const F = Float64Array.from({ length: P }, (_, k) => (k < S - 5 ? castigo.partido : castigo.extra) * (k < S ? media : Math.max(1e-9, A[k * P + k] / l.length))); const w = resolverPlana(A, F, b, P); return { w: w.slice(0, S), mu, sd, e: w.slice(S) };
}
const deLosEquipos = ({ w, mu, sd }, lado) => { let z = 0; for (let k = 0; k < w.length; k++) if (sd[k] > 1e-9 && Number.isFinite(lado[k])) z += w[k] * recorta((lado[k] - mu[k]) / sd[k]); return z; };
const corrige = (dos, p, lado, x) => { let r = p * deLosEquipos(dos, lado); const v = extras(p, x); for (let k = 0; k < EXTRAS; k++) r += dos.e[k] * v[k]; return r; };

// ───────── el partido de hoy ─────────
// Lo que se guarda: lo que haría cada jugador contra un rival cualquiera, cómo está cada equipo, su plantilla, los porteros o lanzadores que puede tener delante y lo que cuenta cada cosa.
function resumen(c, g, papeles, puestos, pesos, { juegos }) {
  const v = (l) => [...l].map(corto); const delante = new Set(Object.values(papeles).map((p) => p.contra).filter(Boolean)); const vivos = [...g.jugadores].filter(([, x]) => x.n > 0 || !juegos.length); const r = { mercados: {}, jugadores: {}, equipos: {}, plantillas: {}, delante: {} };
  for (const [m, { w2 }] of Object.entries(pesos)) r.mercados[m] = { w: v(w2.w), mu: v(w2.mu), sd: v(w2.sd), e: v(w2.e) };
  for (const [clave, x] of vivos) {
    const [papel, id] = clave.split('|'); const suyos = {}; const ind = g.indicadores(papel, id); if (delante.has(papel)) (r.delante[papel] ??= {})[id] = v(ind); const todo = Float32Array.from([...ind, ...puestos[papel].map((q) => (q === x.puesto ? 1 : 0))]);
    for (const [m, y] of Object.entries(papeles[papel].mercados)) { if (!pesos[m]) continue; const [b, corta] = g.base(papel, id, m); if (b >= y.minimo) suyos[m] = red(pesos[m].uno({ b, corta, ind: todo })); } if (Object.keys(suyos).length) (r.jugadores[id] ??= {})[papel] = { equipo: x.equipo, puesto: x.puesto, inicio: x.inicio, m: suyos };
  }
  const equipos = new Set(vivos.map(([, x]) => x.equipo)); for (const e of equipos) {
    const { a, d } = g.nivel(e); const cede = {}; for (const [p, l] of Object.entries(puestos)) for (const q of l) for (const m of Object.keys(papeles[p].mercados)) { const x = g.cedePuesto(e, q, m); if (Math.abs(x) > 5e-4) (cede[q] ??= {})[m] = red(x); } r.equipos[e] = { a: v(a), d: v(d), cede, ultimo: g.ultimo.get(e) ?? null };
    r.plantillas[e] = g.plantillas.plantilla(e).map((j) => ({ id: j.id, parte: red(j.parte), sano: red(j.sano), faltas: j.faltas, fijo: red(j.fijo), puesto: g.jugadores.get(`${c.principal}|${j.id}`)?.puesto ?? null, nivel: Object.fromEntries([...j.nivel].flatMap((x, i) => (Math.abs(x * j.parte) > 1e-3 ? [[i, red(x)]] : []))) })).filter((j) => Object.keys(j.nivel).length);
  }
  return r;
}
const SIN_SABER = [null, null];
// Para los partidos que vienen. modelo: el de ajustarGente(). Devuelve ({ jugador, equipo, rival, inicio, campo, fuera, delante, del }) → { mercado: lo que se espera de él hoy } (en los de sí o no, de 0 a 1), o null si no se sabe nada de él.
// campo: 0.5 en casa, -0.5 fuera, 0 en campo neutral; fuera: [Set de los que no juegan en su equipo, los del rival], la misma lista para todos los de un equipo en un partido y una distinta para cada partido; delante: { papel: id } del portero o del lanzador del rival, si se ha anunciado; del: lo del día (el techo, el estadio).
export function esperarGente(c, modelo) {
  const papeles = armar(c); const C = c.cuentas.length; const K = Object.values(modelo.equipos)[0]?.a.length ?? 0; const nada = { a: new Array(K).fill(0), d: new Array(K).fill(0), cede: {}, ultimo: null }; const vistos = new WeakMap(); const eq = (e) => modelo.equipos[e] ?? nada;
  const deEse = (fuera, clave, f) => { const m = vistos.get(fuera) ?? vistos.set(fuera, new Map()).get(fuera); return m.get(clave) ?? m.set(clave, f()).get(clave); }; // lo que es igual para todos los de un partido se calcula una vez
  const faltan = (e, fuera) => { const todo = new Float64Array(C); const puestos = {}; if (fuera) for (const j of modelo.plantillas[e] ?? []) { const d = (fuera.has(j.id) ? 0 : j.sano) - j.parte; if (Math.abs(d) < 1e-6) continue; const v = (puestos[j.puesto] ??= new Float64Array(C)); for (const [i, n] of Object.entries(j.nivel)) { todo[i] += d * n; v[i] += d * n; } } return { todo, puestos }; };
  const g = { nivel: eq, ultimo: { get: (e) => eq(e).ultimo }, indicadores: (p, id) => modelo.delante[p]?.[id] ?? null }; const EQ = Object.fromEntries(Object.entries(papeles).flatMap(([p, x]) => Object.keys(x.mercados).map((m) => [m, p])));
  return ({ jugador, equipo, rival, inicio, campo, fuera = SIN_SABER, delante = null, del = [] }) => {
    const suyo = modelo.jugadores[jugador]; if (!suyo) return null; const r = {}; const [suyos, otros] = [equipo, rival].map((e, k) => deEse(fuera, e, () => faltan(e, fuera[k])));
    for (const [papel, x] of Object.entries(suyo)) {
      const lado = deEse(fuera, `${papel}|${equipo}`, () => delLado(g, papeles, papel, { equipo, rival, campo, inicio, suyos, otros, delante: delante?.[papeles[papel].contra], del })); const estado = suEstado(x, g, equipo, inicio);
      for (const [m, p] of Object.entries(x.m)) { if (EQ[m] !== papel || !modelo.mercados[m]) continue; const y = papeles[papel].mercados[m]; const grupo = y.l.reduce((a, [i, w]) => a + w * (suyos.puestos[x.puesto]?.[i] ?? 0), 0); const n = Math.max(0, p + corrige(modelo.mercados[m], p, lado, { cede: eq(rival).cede[x.puesto]?.[m] ?? 0, grupo, ...estado })); r[m] = y.si ? Math.min(1, n) : n; }
    } return r;
  };
}
