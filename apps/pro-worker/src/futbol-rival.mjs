// Fútbol: lo que se espera hoy de un equipo contra el rival que tiene delante. Lógica pura.
// 1) En cada competición, por separado, cada equipo tiene un ataque y una defensa en cada indicador, que ya cuentan contra quién ha jugado (seguirCompeticion). La defensa es lo que deja hacer: goles encajados, xG y xGOT en contra, portería a cero… Donde se publican el xG y el xGOT, el ataque y la defensa se miden sobre todo con ellos: dependen menos de la suerte que los goles.
// 2) Lo que hará hoy en cada uno sale de cruzar todo su ataque con toda la defensa del rival, el campo y los que faltan en los dos (bajas.mjs). En todos los mercados cuentan todos los indicadores (DICTADOS).
// 3) Lo del partido (goles, córners, hándicaps…) es la suma o la resta de lo que se espera de los dos, y los mercados de sí o no salen de esos mismos números, nunca de cuántas veces los ha cumplido. Cuánto cuenta cada cosa se mide a diario con todos los partidos jugados (ajustarFutbol).
// Si un equipo aún no ha jugado en la competición, cuenta lo de su liga local, como en las líneas (futbol-lineas.mjs).
import { cambioHoy, guardable, seguirPlantillas } from './bajas.mjs';
import { aplica, regresiones } from './cruces.mjs';
import { MERCADOS_SI_NO, minimoSiNo } from './futbol-lineas.mjs';
import { parsearSeleccion, vista } from './futbol-motor.mjs';
import { resolver } from './indicadores-baloncesto.mjs';

// Los indicadores de un equipo. Los que hay en todas las competiciones, como en vista() (futbol-motor.mjs): goles, goles de cada parte, tiros, tiros a puerta, córners, tarjetas, faltas, fueras de juego, posesión, si marca (la portería a cero del rival), amarillas y rojas.
// Y los que solo se publican en las principales (futbol-espn.mjs): xG, xGOT, asistencias, xA, ocasiones creadas, acierto en el pase, intercepciones, entradas ganadas y despejes.
export const ESTADISTICAS = ['', '1', '2', 's', 'g', 'c', 't', 'f', 'o', 'p', 'marca', 'am', 'ro', 'xg', 'xgot', 'as', 'xa', 'oc', 'pc', 'in', 'en', 'de']; const K = ESTADISTICAS.length; const SI_NO_CON = 10; const TODAS = 13; const ix = (k) => ESTADISTICAS.indexOf(k); // las diez primeras son las de los mercados y las trece primeras están en todas
const rico = (f) => (e) => (e.xg == null ? null : f(e)); const DEL_PARTIDO = { am: (e) => e.amarillas, ro: (e) => e.rojas ?? 0, xg: (e) => e.xg, xgot: (e) => e.xgot, as: rico((e) => e.asistencias), xa: (e) => e.xa, oc: rico((e) => e.ocasiones), pc: rico((e) => (e.pases > 0 ? (100 * e.pases_ok) / e.pases : null)), in: rico((e) => e.intercepciones), en: rico((e) => e.entradas_ganadas), de: rico((e) => e.despejes) };
const GOLES = { xg: 0.35, xgot: 0.35 }; // con qué se miden los goles de un equipo donde se publican: el resto, hasta 1, son los que marcó
// Los indicadores que cuentan, los mismos 18 en todos los mercados de equipo (regla del dueño; la lista es la de realapp.com): goles, xG, xGOT, asistencias, xA, tiros a puerta, tiros, acierto en el pase, córners, amarillas, rojas, intercepciones, entradas ganadas y despejes; y, de la defensa, goles encajados, xG y xGOT en contra y porterías a cero, que salen de lo que deja hacer.
const DICTADOS = ['', 'xg', 'xgot', 'as', 'xa', 'g', 's', 'pc', 'c', 'am', 'ro', 'marca', 'in', 'en', 'de']; const LOS18 = DICTADOS.map(ix); const EN_TODAS = LOS18.filter((k) => k < TODAS); // los que se publican en todas las competiciones
// freno: partidos de lo normal que se suman a los de cada equipo. VIDA: días en los que un partido pasa a contar la mitad. Elegidos con los partidos de 2026, siempre pronosticando cada mes con los anteriores.
export const FRENO = { equipo: 2, media: 8, campo: 200 }; const VIDA = 90; const PLANTILLA = { habitual: 0.5, freno: 10 }; // en el fútbol se rota mucho: ya se echa de menos a quien juega la mitad
const DIA = 864e5; const dia = (t) => Math.floor(t / DIA); const suma = (v) => v.reduce((a, b) => a + b, 0); const red = (x) => Math.round(x * 1e4) / 1e4;

// Una competición, de una temporada. juegos: [{ id, inicio, equipos: [local, visitante], z: [[…], […]] }], en orden; z: lo que hizo cada uno en cada estadística, en la misma escala (0: normal), o null si falta. campo: la ventaja de campo de partida en cada estadística.
// pedidos: [{ inicio, equipo, dar }], en orden: lo que valía un equipo antes de una fecha. hasta: el día de hoy. Devuelve { antes: Map id → { equipos: [rasgos del local, del visitante], media }, ahora: equipo → rasgos, media, equipos }. Los rasgos de un equipo: { a: su ataque, d: lo que deja hacer }.
// Cada número es lo que mejor explica todos los marcadores a la vez, frenado hacia lo normal: se recalculan por turnos, partiendo de los del día anterior, hasta que dejan de moverse.
const VUELTAS = 200; const QUIETO = 1e-4;
export function seguirCompeticion(juegos, campo, pedidos = [], hasta = Date.now(), freno = FRENO) {
  const HAY = ESTADISTICAS.map((_, k) => k).filter((k) => juegos.some((j) => j.z.some((l) => l[k] !== null))); // las que se publican en esta competición
  const ids = [...new Set(juegos.flatMap((j) => j.equipos))]; const ix = new Map(ids.map((e, i) => [e, i])); const T = ids.length;
  // Dos filas por partido: quién ataca, quién defiende, en casa (0.5) o fuera (-0.5) y lo que hizo. val: 1 si se sabe.
  const N = 2 * juegos.length; const ataca = new Int32Array(N); const defiende = new Int32Array(N); const casa = new Float64Array(N); const y = new Float64Array(N * K); const val = new Uint8Array(N * K); const cuando = new Int32Array(N); const peso = new Float64Array(N); let n = 0; const filas = [Array.from({ length: T }, () => []), Array.from({ length: T }, () => [])];
  const a = new Float64Array(T * K); const d = new Float64Array(T * K); const media = new Float64Array(K); const ventaja = Float64Array.from(campo); let sucio = false; const arriba = new Float64Array(K); const abajo = new Float64Array(K);
  const resto = (i, k) => y[i * K + k] - a[ataca[i] * K + k] - d[defiende[i] * K + k] - casa[i] * ventaja[k] - media[k]; let mueve = 0;
  const pon = (v, i, x) => { mueve = Math.max(mueve, Math.abs(x - v[i])); v[i] = x; };
  const deEquipo = (v, l) => { for (let e = 0; e < T; e++) { const suyas = filas[l][e]; if (!suyas.length) continue; arriba.fill(0); abajo.fill(freno.equipo); for (const i of suyas) for (const k of HAY) if (val[i * K + k]) { arriba[k] += peso[i] * resto(i, k); abajo[k] += peso[i]; } for (const k of HAY) { const s = v[e * K + k]; pon(v, e * K + k, (arriba[k] + (abajo[k] - freno.equipo) * s) / abajo[k]); } } };
  const generales = () => { for (const k of HAY) { let [s, m] = [0, 0]; for (let i = 0; i < n; i++) if (val[i * K + k]) { s += peso[i] * (resto(i, k) + media[k]); m += peso[i]; } pon(media, k, s / (m + freno.media)); [s, m] = [0, 0]; for (let i = 0; i < n; i++) if (val[i * K + k]) { s += peso[i] * casa[i] * (resto(i, k) + casa[i] * ventaja[k]); m += peso[i] * casa[i] ** 2; } pon(ventaja, k, (s + freno.campo * campo[k]) / (m + freno.campo)); } };
  const resuelve = (hoy) => { if (!sucio) return; for (let i = 0; i < n; i++) peso[i] = 0.5 ** ((hoy - cuando[i]) / VIDA); for (let v = 0; v < VUELTAS; v++) { mueve = 0; deEquipo(a, 0); deEquipo(d, 1); generales(); if (mueve < QUIETO) break; } sucio = false; };
  const rasgos = (e) => { const i = ix.get(e); return i === undefined ? { a: new Float64Array(K), d: new Float64Array(K) } : { a: a.slice(i * K, i * K + K), d: d.slice(i * K, i * K + K) }; };
  const antes = new Map(); let p = 0; const atiende = (t) => { while (p < pedidos.length && pedidos[p].inicio <= t) { resuelve(dia(pedidos[p].inicio)); pedidos[p].dar(rasgos(pedidos[p].equipo)); p++; } };
  for (const [d0, hoy] of Map.groupBy(juegos, (j) => dia(j.inicio))) {
    atiende(hoy[0].inicio); resuelve(d0); const m = media.slice(); for (const j of hoy) antes.set(j.id, { equipos: j.equipos.map(rasgos), media: m });
    for (const j of hoy) { const e = j.equipos.map((x) => ix.get(x)); for (const l of [0, 1]) { cuando[n] = d0; ataca[n] = e[l]; defiende[n] = e[1 - l]; casa[n] = l ? -0.5 : 0.5; j.z[l].forEach((x, k) => { if (x !== null) { y[n * K + k] = x; val[n * K + k] = 1; } }); filas[0][e[l]].push(n); filas[1][e[1 - l]].push(n); n++; } } sucio = true;
  }
  resuelve(dia(hasta)); atiende(Infinity); return { antes, ahora: rasgos, media: media.slice(), equipos: ids };
}

// ───────── los partidos, preparados ─────────
// De cada jugador: goles y asistencias (la mitad, con los que se esperaban de él: xG y xA, donde se publican), lo que su nota pasa de la normal, y los minutos de los que juegan de campo, según el puesto. Son las cosas que se pierden si falta.
const NOTA = 6.8; const PUESTOS = ['D', 'M', 'F']; export const COSAS = 2 + PUESTOS.length;
export const loDeJugador = (j) => { const parte = Math.min(90, j.minutos) / 90; return { id: j.jugador_id, v: [((j.goles ?? 0) + (j.asistencias ?? 0) + (j.xg == null ? (j.goles ?? 0) + (j.asistencias ?? 0) : Number(j.xg) + Number(j.xa))) / 2, j.nota ? (Number(j.nota) - NOTA) * parte : 0, ...PUESTOS.map((p) => (j.posicion === p ? parte : 0))] }; };
const clave = (comp, temporada) => `${comp}|${temporada}`;
// Las estadísticas de los equipos, como hacen falta: ESPN deja a veces a cero el xG, el xGOT o el xA de un equipo que sí lo tuvo (valen los de sus jugadores), y las entradas ganadas de los partidos en los que aún no se han pedido salen de las totales. filas: fut_estadisticas_equipo; deJugadores: Map 'partido|equipo' → { xg, xgot, xa }.
export function arreglarEstadisticas(filas, deJugadores) {
  let [ganadas, todas] = [0, 0]; for (const e of filas) if (e.entradas_ganadas != null && e.entradas != null) { ganadas += e.entradas_ganadas; todas += e.entradas; } const parte = todas ? ganadas / todas : 1;
  return filas.map((e) => { if (e.xg == null) return e; const suyo = deJugadores.get(`${e.partido_id}|${e.equipo_id}`); const r = { ...e, entradas_ganadas: e.entradas_ganadas ?? (e.entradas == null ? null : e.entradas * parte) }; for (const k of ['xg', 'xgot', 'xa']) if (!(Number(e[k]) > 0) && suyo?.[k] > 0.05) r[k] = suyo[k]; return r; });
}
// La escala de cada estadística y la ventaja de campo, de todos los partidos. crudos: [[del local], [del visitante]] de cada uno, con null donde falta.
function escalasDe(crudos) {
  const r = { media: [], escala: [], campo: [] }; for (let k = 0; k < K; k++) { const l = crudos.filter((c) => c[0][k] !== null); const v = l.flatMap((c) => [c[0][k], c[1][k]]); const m = v.length ? suma(v) / v.length : 0; const s = v.length ? Math.sqrt(suma(v.map((x) => (x - m) ** 2)) / v.length) || 1 : 1; r.media.push(m); r.escala.push(s); r.campo.push(l.length ? suma(l.map((c) => c[0][k] - c[1][k])) / l.length / s : 0); } return r;
}
// Los mercados de sí o no, escritos desde el equipo: 1 si se cumplió, 0 si no y null si no se sabe.
const SI_NO = MERCADOS_SI_NO.map(([id, sel]) => ({ id, fn: parsearSeleccion(id, sel).fn }));
const crudo = (r) => {
  const d = vista(r, true, 'A'); for (const [l, e] of [['A', r.est?.l], ['B', r.est?.v]]) { d[`${l}marca`] = d[l] == null ? null : +(d[l] > 0); for (const [k, f] of Object.entries(DEL_PARTIDO)) d[l + k] = e ? f(e) : null; }
  return ['A', 'B'].map((l) => ESTADISTICAS.map((k) => { const n = d[l + k]; const o = d[(l === 'A' ? 'B' : 'A') + k]; return n == null || o == null ? null : Number(n); }));
};
// Lo que hizo un equipo, en la escala de todos (0: normal). Los goles, mezclados con los que se esperaban.
const XG = ix('xg'); const XGOT = ix('xgot'); const enEscala = (l, esc) => l.map((n, k) => (n === null ? null : ((k === 0 && l[XG] !== null && l[XGOT] !== null ? (1 - GOLES.xg - GOLES.xgot) * n + GOLES.xg * l[XG] + GOLES.xgot * l[XGOT] : n) - esc.media[k]) / esc.escala[k]));
// Los rasgos de un equipo contra otro en un partido: el ataque de uno, la defensa del otro, lo normal en la competición, el campo y los que faltan en cada uno. campo: 0.5 en casa, -0.5 fuera, 0 en campo neutral.
const rasgosDe = (yo, rival, media, campo, falta, faltaRival) => Float64Array.from([...yo.a, ...rival.d, ...media, campo, ...falta, ...faltaRival]);

// registros: crearRegistro() de cada partido terminado, con su temporada, en orden. jugadores: Map partido → Map equipo → [{ id, v }]. ligaDe: Map equipo → su liga local.
export function prepararFutbol(registros, jugadores, ligaDe, escala = null) {
  const crudos = registros.map(crudo); const esc = escala ?? escalasDe(crudos); const grupos = new Map(); const temporadas = new Map();
  registros.forEach((r, i) => { const c = clave(r.comp, r.temporada); (grupos.get(c) || grupos.set(c, []).get(c)).push({ id: r.id, inicio: r.t, equipos: [r.L, r.V], r, crudo: crudos[i], z: crudos[i].map((l) => enEscala(l, esc)) }); (temporadas.get(r.comp) || temporadas.set(r.comp, new Set()).get(r.comp)).add(r.temporada); });
  // El primer partido de un equipo en una competición: lo que valía en su liga ese día.
  const pedidos = new Map(); const deLiga = new Map(); for (const [c, juegos] of grupos) { const vistos = new Set(); for (const j of juegos) for (const e of j.equipos) if (!vistos.has(e)) { vistos.add(e); const liga = ligaDe.get(e); const suya = liga === undefined || liga === j.r.comp ? null : [...temporadas.get(liga) ?? []].sort((a, b) => b - a).map((t) => clave(liga, t)).find((k) => grupos.get(k)[0].inicio < j.inicio); if (suya) (pedidos.get(suya) || pedidos.set(suya, []).get(suya)).push({ inicio: j.inicio, equipo: e, dar: (x) => deLiga.set(`${j.id}|${e}`, x) }); } }
  const estados = new Map(); for (const [c, juegos] of grupos) estados.set(c, seguirCompeticion(juegos, esc.campo, (pedidos.get(c) ?? []).sort((a, b) => a.inicio - b.inicio)));
  // Las que traen los indicadores en la mayoría de sus partidos.
  const completas = new Set([...grupos].filter(([, l]) => l.filter((j) => j.crudo[0][XG] !== null).length * 2 > l.length).map(([c]) => c));
  const casos = []; const plantillas = new Map(); const nada = new Array(COSAS).fill(0);
  for (const [c, juegos] of grupos) {
    const s = seguirPlantillas({ columnas: COSAS, ...PLANTILLA }); plantillas.set(c, s);
    for (const j of juegos) {
      const antes = estados.get(c).antes.get(j.id); const gente = jugadores.get(j.id); const equipos = j.equipos.map((e, l) => deLiga.get(`${j.id}|${e}`) ?? antes.equipos[l]); const falta = j.equipos.map((e) => (gente?.get(e)?.length ? s.cambio(e, new Set(gente.get(e).map((x) => x.id))) : nada));
      casos.push({ id: j.id, inicio: j.inicio, comp: j.r.comp, temporada: j.r.temporada, equipos: j.equipos, completa: completas.has(c), r: j.r, crudo: j.crudo, x: [0, 1].map((l) => rasgosDe(equipos[l], equipos[1 - l], antes.media, l ? -0.5 : 0.5, falta[l], falta[1 - l])) }); if (gente) for (const e of j.equipos) if (gente.get(e)?.length) s.sumar(e, gente.get(e));
    }
  }
  casos.sort((a, b) => a.inicio - b.inicio || a.id - b.id); for (const j of casos) j.hecho = [true, false].map((local) => { const d = vista(j.r, local, 'A'); return SI_NO.map(({ fn }) => fn(d) ?? null); }); // si se cumplió cada mercado de sí o no
  return { casos, estados, plantillas, completas, escalas: esc };
}

// ───────── cuánto cuenta cada cosa ─────────
const NECESARIOS = 300; // casos que hacen falta para medir algo; hasta entonces no sale
export const CASTIGO = { cruce: 1000, media: 300, falta: 1000, mas: 4000, siNo: 300 };
// De los rasgos de un partido (rasgosDe), los que cuentan para todas las competiciones y los que se añaden donde están todos los indicadores.
const FALTAN = Array.from({ length: 2 * COSAS + 1 }, (_, i) => 3 * K + i); const freno = (i) => (i < 2 * K ? CASTIGO.cruce : i < 3 * K ? CASTIGO.media : i === 3 * K ? 1 : CASTIGO.falta); const conEl = (l, k) => (l.includes(k) ? l : [...l, k]);
// En cada mercado, además, lo que ya hace el equipo en eso mismo (los goles de una parte, las tarjetas, los fueras de juego).
const COMUNES = ESTADISTICAS.map((_, k) => { const l = conEl(EN_TODAS, k); return [...l, ...l.map((i) => K + i), ...l.map((i) => 2 * K + i), ...FALTAN]; });
const RICAS = (k) => { const l = conEl(LOS18, k); return [...l, ...l.map((i) => K + i), 2 * K + k, ...FALTAN]; }; const saca = (x, cols) => Float64Array.from(cols, (i) => x[i]);
const cruces = (x) => Float64Array.from(LOS18, (i) => x[i] + x[K + i]); // el ataque de uno más lo que deja hacer el otro, en cada indicador
// En goles, tiros y córners, lo que es atacar más solo puede sumar: se quitan, uno a uno, los que restarían y se vuelve a medir con los demás.
const ATACAN = new Set(['', '1', '2', 's', 'g', 'c', 'marca', 'xg', 'xgot', 'as', 'xa', 'oc', 'pc'].map(ix)); const CON_SENTIDO = new Set(['', '1', '2', 's', 'g', 'c'].map(ix));
function conSentido(X, y, castigos, soloSuma) {
  const vale = soloSuma.map(() => true); for (;;) { const c = vale.flatMap((si, i) => (si ? [i] : [])); const m = regresiones(X.map((x) => saca(x, c)), [y], c.map((i) => castigos[i]))[0]; const mal = c.filter((i, q) => soloSuma[i] && m.pesos[q] < 0); if (!mal.length) { const pesos = new Array(soloSuma.length).fill(0); c.forEach((i, q) => { pesos[i] = m.pesos[q]; }); return { ...m, pesos }; } for (const i of mal) vale[i] = false; }
}
// Los pesos de cada estadística: { pesos, fijo } con todos los partidos que la traen y, en los mercados, mas: la corrección con los 18 indicadores, medida en lo que esos pesos no explican donde están todos.
export function pesosFutbol(casos) {
  return ESTADISTICAS.map((_, k) => {
    const l = casos.filter((c) => c.crudo[0][k] !== null); const y = (c) => [c.crudo[0][k], c.crudo[1][k]]; const suma1 = (i) => CON_SENTIDO.has(k) && i < 2 * K && ATACAN.has(i % K); const mide = (de, cols) => (de.length ? conSentido(de.flatMap((c) => c.x.map((x) => saca(x, cols))), de.flatMap(y), cols.map(freno), cols.map(suma1)) : null); if (k >= TODAS) return mide(l, RICAS(k));
    const m = mide(l, COMUNES[k]); const r = l.filter((c) => c.completa); if (!m || k >= SI_NO_CON || r.length < NECESARIOS) return m; const X = r.flatMap((c) => c.x.map(cruces)); const resto = r.flatMap((c) => y(c).map((n, q) => n - aplica(m, saca(c.x[q], COMUNES[k])))); const mas = conSentido(X, resto, LOS18.map(() => CASTIGO.mas), LOS18.map(suma1)); mas.fijo -= suma(resto) / resto.length; return { ...m, mas };
  });
}
// Lo que se espera de un equipo hoy en cada estadística. completa: si la competición trae todos los indicadores. Los goles de las dos partes suman los del partido.
export const esperado = (pesos, x, completa) => {
  const e = pesos.map((m, k) => (!m || (k >= TODAS && !completa) ? null : Math.max(0, aplica(m, saca(x, k < TODAS ? COMUNES[k] : RICAS(k))) + (completa && m.mas ? aplica(m.mas, cruces(x)) : 0)))); const partes = e[1] + e[2]; if (partes > 0) { e[1] *= e[0] / partes; e[2] *= e[0] / partes; } return e;
};

// ───────── los mercados de sí o no ─────────
export const logit = (p) => { const q = Math.min(0.999, Math.max(0.001, p)); return Math.log(q / (1 - q)); };
export const curva = (z) => 1 / (1 + Math.exp(-z));
// Cuántas veces pasa cada cosa si cada equipo hace, de media, lo que se espera de él (Poisson). a y b: lo que se espera de los dos.
const veces = (m, n) => { const r = [Math.exp(-m)]; for (let i = 1; i < n; i++) r.push((r[i - 1] * m) / i); return r; }; const alguno = (m) => 1 - Math.exp(-m); const poco = (m) => Math.max(0.03, m ?? 0);
const masQue = (a, b, n) => { const x = veces(poco(a), n); const y = veces(poco(b), n); let r = 0; let menos = 0; for (let i = 0; i < n; i++) { r += x[i] * menos; menos += y[i]; } return r; }; const marcadores = (a, b, si) => { const x = veces(poco(a), 10); const y = veces(poco(b), 10); let r = 0; for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) if (si(i, j)) r += x[i] * y[j]; return r; };
const PRIMERO = (a, b) => (poco(a) / (poco(a) + poco(b))) * alguno(poco(a) + poco(b)); const PARTES = (a, b) => [masQue(a[1], b[1], 10), masQue(a[2], b[2], 10)];
const SALE = { 8: (a, b) => alguno(poco(a[0])) * alguno(poco(b[0])), 34: (a, b) => alguno(poco(a[1])) * alguno(poco(b[1])), 35: (a, b) => alguno(poco(a[2])) * alguno(poco(b[2])), 48: (a) => alguno(poco(a[1])) * alguno(poco(a[2])), 49: (a, b) => marcadores(a[0], b[0], (i, j) => i > 0 && j > 0 && i + j > 2), 24: (a, b) => marcadores(a[0], b[0], (i, j) => j > 0 && i > j),
  32: (a, b) => { const [x, y] = PARTES(a, b); return x * y; }, 39: (a, b) => { const [x, y] = PARTES(a, b); return 1 - (1 - x) * (1 - y); }, 14: (a, b) => PRIMERO(a[0], b[0]), 15: (a, b) => PRIMERO(a[0], b[0]), 250: (a, b) => PRIMERO(a[6], b[6]), 55: (a, b) => masQue(a[5], b[5], 40), 176: (a, b) => masQue(a[4], b[4], 40), 340: (a, b) => masQue(a[3], b[3], 70) };
// Lo que dice el partido de un mercado: lo que se espera de los dos en cada indicador, el campo y cuántas veces pasaría con esos números. Y, donde están todos, una corrección con los 18 de los dos equipos.
const todos = (yo, rival) => Float64Array.from([...LOS18.map((i) => yo[i]), ...LOS18.map((i) => rival[i])]); const conTodos = (x) => x.every((v) => LOS18.every((i) => v[i] !== null));
const rasgosSiNo = (yo, rival, id, campo) => Float64Array.from([...EN_TODAS.map((i) => yo[i]), ...EN_TODAS.map((i) => rival[i]), campo, SALE[id] ? logit(SALE[id](yo, rival)) : 0]);
// La probabilidad de 1 según x: cada columna en la misma escala y frenada. base: lo que ya decía otra medida (en logit), si esta solo la corrige. Devuelve { pesos, fijo } para aplica().
export function logistica(X, y, castigo = 30, base = null) {
  const n = X.length; const P = X[0].length; const mu = new Float64Array(P); const sd = new Float64Array(P); for (const x of X) for (let k = 0; k < P; k++) mu[k] += x[k] / n; for (const x of X) for (let k = 0; k < P; k++) sd[k] += (x[k] - mu[k]) ** 2 / n; for (let k = 0; k < P; k++) sd[k] = Math.sqrt(sd[k]) || 1;
  const m = suma(y) / n; let fijo = base ? 0 : logit(Math.min(0.999, Math.max(0.001, m))); let w = new Float64Array(P); const t = new Float64Array(P + 1); t[P] = 1;
  for (let v = 0; v < 8; v++) {
    const A = Array.from({ length: P + 1 }, () => new Float64Array(P + 1)); const z = new Float64Array(P + 1);
    X.forEach((x, i) => { const b = base ? base[i] : 0; let s = fijo + b; for (let k = 0; k < P; k++) { t[k] = (x[k] - mu[k]) / sd[k]; s += w[k] * t[k]; } const p = curva(s); const f = Math.max(p * (1 - p), 1e-6); const r = y[i] - p + f * (s - b); for (let k = 0; k <= P; k++) { z[k] += t[k] * r; const a = f * t[k]; const fila = A[k]; for (let j = 0; j <= k; j++) fila[j] += a * t[j]; } });
    for (let k = 0; k < P; k++) A[k][k] += castigo; const s = resolver(A, z, 1e-6); const cambio = Math.max(Math.abs(s[P] - fijo), ...w.map((q, k) => Math.abs(s[k] - q))); w = Float64Array.from(s.slice(0, P)); fijo = s[P]; if (cambio < 1e-4) break;
  }
  const pesos = [...w].map((q, k) => q / sd[k]); return { pesos, fijo: fijo - suma(pesos.map((q, k) => q * mu[k])) };
}
const espera = (pesos, caso) => caso.x.map((x) => esperado(pesos, x, caso.completa));
export function pesosSiNo(casos, pesos) {
  const e = casos.map((c) => espera(pesos, c));
  return SI_NO.map(({ id }, k) => {
    const l = casos.flatMap((c, i) => [0, 1].filter((q) => c.hecho[q][k] !== null).map((q) => [c, e[i], q])); if (l.length < NECESARIOS) return { id, normal: null }; const y = l.map(([c, , q]) => c.hecho[q][k]);
    const suyo = ([, x, q]) => rasgosSiNo(x[q], x[1 - q], id, q ? -0.5 : 0.5); const m = { id, normal: suma(y) / y.length, ...logistica(l.map(suyo), y) }; const r = l.filter(([c, x]) => c.completa && conTodos(x)); if (r.length < NECESARIOS) return m;
    return { ...m, mas: logistica(r.map(([, x, q]) => todos(x[q], x[1 - q])), r.map(([c, , q]) => c.hecho[q][k]), CASTIGO.siNo, r.map((x) => aplica(m, suyo(x)))) };
  });
}
// La probabilidad de cada mercado para un equipo (q: 0 local, 1 visitante): Map mercado → 0 a 1. x: lo que se espera de los dos.
export const probabilidades = (siNo, x, q) => new Map(siNo.flatMap((m) => (m.normal === null ? [] : [[m.id, curva(aplica(m, rasgosSiNo(x[q], x[1 - q], m.id, q ? -0.5 : 0.5)) + (m.mas && conTodos(x) ? aplica(m.mas, todos(x[q], x[1 - q])) : 0))]])));

// ───────── el partido de hoy ─────────
// Mide cuánto cuenta cada cosa y deja cómo está hoy cada equipo en cada competición. Devuelve { modelo, equipos: [{ comp, temporada, equipo, datos }], error }. error: en el último mes, pronosticado solo con lo de antes.
const PRUEBA = 30; const NOMBRES = ['goles', 'goles1', 'goles2', 'tiros', 'puerta', 'corners', 'tarjetas', 'faltas', 'fuera', 'posesion'];
export function ajustarFutbol(registros, jugadores, ligaDe) {
  const { casos, estados, plantillas, completas, escalas } = prepararFutbol(registros, jugadores, ligaDe); if (casos.length < 1000) return { casos: casos.length };
  const corte = casos.at(-1).inicio - PRUEBA * DIA; const antes = casos.filter((c) => c.inicio < corte); const ultimos = casos.filter((c) => c.inicio >= corte); let error = null;
  if (antes.length >= 1000 && ultimos.length) {
    const pesos = pesosFutbol(antes); const siNo = pesosSiNo(antes, pesos); const e = NOMBRES.map(() => ({ hoy: 0, promedio: 0, n: 0 })); const p = { dice: 0, si: 0, n: 0 }; const sumas = new Map(); const medias = new Map();
    for (const c of casos) { const ref = c.equipos.map((x) => sumas.get(`${clave(c.comp, c.temporada)}|${x}`)); if (c.inicio >= corte) medias.set(c.id, ref.map((x) => x && ESTADISTICAS.map((_, k) => (x[2 * k + 1] ? x[2 * k] / x[2 * k + 1] : null)))); c.equipos.forEach((x, l) => { const s = [...sumas.get(`${clave(c.comp, c.temporada)}|${x}`) ?? new Array(2 * K).fill(0)]; c.crudo[l].forEach((n, k) => { if (n !== null) { s[2 * k] += n; s[2 * k + 1]++; } }); sumas.set(`${clave(c.comp, c.temporada)}|${x}`, s); }); }
    for (const c of ultimos) { const x = espera(pesos, c); for (const q of [0, 1]) { c.crudo[q].slice(0, SI_NO_CON).forEach((n, k) => { const m = medias.get(c.id)[q]?.[k]; if (n === null || m == null) return; e[k].hoy += (n - x[q][k]) ** 2; e[k].promedio += (n - m) ** 2; e[k].n++; }); const pr = probabilidades(siNo, x, q); SI_NO.forEach(({ id }, k) => { const h = pr.get(id); if (c.hecho[q][k] === null || !(h >= minimoSiNo(id))) return; p.dice += h; p.si += c.hecho[q][k]; p.n++; }); } }
    const r2 = (x) => Math.round(x * 100) / 100; error = { partidos: ultimos.length, ...Object.fromEntries(NOMBRES.map((n, k) => [n, e[k].n ? { promedio: r2(Math.sqrt(e[k].promedio / e[k].n)), hoy: r2(Math.sqrt(e[k].hoy / e[k].n)) } : null])), siNo: p.n ? { n: p.n, dice: r2((100 * p.dice) / p.n), acierta: r2((100 * p.si) / p.n) } : null };
  }
  const pesos = pesosFutbol(casos); const equipos = []; for (const [c, s] of estados) { const [comp, temporada] = c.split('|').map(Number); for (const e of s.equipos) { const x = s.ahora(e); equipos.push({ comp, temporada, equipo: e, datos: { a: [...x.a].map(red), d: [...x.d].map(red), plantilla: guardable(plantillas.get(c).plantilla(e)) } }); } }
  // esperado: lo que se esperaba en cada partido de las competiciones con todos los indicadores, para medir a los jugadores (futbol-jugador-hoy.mjs).
  const esperados = new Map(casos.filter((c) => c.completa).map((c) => [c.id, new Map(espera(pesos, c).map((x, q) => [c.equipos[q], x]))]));
  return { casos: casos.length, error, equipos, esperados, modelo: { pesos, siNo: pesosSiNo(casos, pesos), escalas, completas: [...completas], medias: Object.fromEntries([...estados].map(([c, s]) => [c, [...s.media].map(red)])) } };
}
// Lo que se espera de los dos en un partido que viene. equipos: los datos de cada uno (los de esa competición o, si no ha jugado en ella, los de su liga; null si no se sabe nada). fuera: [Set, Set] de los jugadores de cada uno que no juegan, o null si no se sabe. Devuelve [del local, del visitante]: { A: { estadística: n }, B: lo mismo del rival, si: Map mercado → probabilidad }.
export function pronosticarFutbol(modelo, { comp, temporada, equipos, fuera }) {
  const nadie = { a: new Array(K).fill(0), d: new Array(K).fill(0), plantilla: [] }; const es = equipos.map((e) => e ?? nadie); const c = clave(comp, temporada); const completa = modelo.completas.includes(c); const media = modelo.medias[c] ?? new Array(K).fill(0); const falta = es.map((e, l) => (fuera ? cambioHoy(e.plantilla, COSAS, fuera[l]) : new Array(COSAS).fill(0)));
  const x = [0, 1].map((l) => esperado(modelo.pesos, rasgosDe(es[l], es[1 - l], media, l ? -0.5 : 0.5, falta[l], falta[1 - l]), completa)); const de = (l) => Object.fromEntries(ESTADISTICAS.map((k, i) => [k, x[l][i]]));
  return [0, 1].map((l) => ({ A: de(l), B: de(1 - l), si: probabilidades(modelo.siNo, x, l) }));
}
