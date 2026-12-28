// Fútbol, jugadores: lo que se espera hoy de cada uno, con todos sus indicadores, sus minutos y lo que se espera de su equipo y del rival en este partido. Lógica pura.
// 1) De cada jugador, en cada competición, cuánto hace por minuto en cada indicador (cuentan más sus últimos partidos y, con pocos minutos, se acerca a lo normal de su puesto) y cuántos minutos juega según salga de inicio o desde el banquillo.
// 2) Lo que hará hoy en cada mercado sale de cruzarlo con lo que se espera hoy de los dos equipos (futbol-rival.mjs): más tiros contra quien deja tirar, más entradas contra quien tiene el balón, más paradas contra quien más tira.
// Cuánto cuenta cada cosa se mide a diario con todos los partidos jugados en las competiciones que publican todos los indicadores (ajustarJugadores).
import { aplica, regresiones } from './cruces.mjs';
import { curva, logistica, logit } from './futbol-rival.mjs';

// Lo que hace un jugador: goles, asistencias, tiros, tiros a puerta, xG, xGOT, xA, ocasiones creadas, ocasiones claras creadas y falladas, pases y acertados, duelos y ganados, entradas, intercepciones, balones perdidos, toques, toques en el área rival, faltas y tarjetas. De los porteros: paradas, goles encajados, xG y xGOT en contra.
export const INDICADORES = ['goles', 'asistencias', 'tiros', 'tiros_puerta', 'xg', 'xgot', 'xa', 'pases_clave', 'claras_creadas', 'claras_falladas', 'pases', 'pases_ok', 'duelos', 'duelos_ganados', 'entradas', 'intercepciones', 'perdidas', 'toques', 'toques_area', 'faltas_cometidas', 'faltas_recibidas', 'amarillas', 'rojas', 'regates', 'paradas', 'encajados', 'xga', 'xgota'];
// Y las porterías a cero, que salen de los goles encajados.
const TODOS = [...INDICADORES, 'a_cero']; const valorDe = (f, k) => (k === 'a_cero' ? +(f.posicion === 'G' && Number(f.encajados) === 0) : Number(f[k] ?? 0)); const P = TODOS.length; const ix = (k) => TODOS.indexOf(k); const uno = (n) => Math.min(1, n);
// Los mercados: qué se mide (en los de sí o no, si lo hizo) y de qué indicadores suyos sale lo que se multiplica por lo que se espera de los equipos.
const MERCADOS = {
  92: { valor: (f) => uno(f.goles), de: ['goles', 'xg'] }, 257: { valor: (f) => uno(f.goles + f.asistencias), de: ['goles', 'asistencias', 'xg', 'xa'] }, 354: { valor: (f) => uno(f.asistencias), de: ['asistencias', 'xa'] }, 350: { valor: (f) => uno(f.amarillas + f.rojas), de: ['amarillas', 'rojas'] },
  tiros: { valor: (f) => f.tiros, de: ['tiros'] }, entradas: { valor: (f) => f.entradas, de: ['entradas'] }, faltas_cometidas: { valor: (f) => f.faltas_cometidas, de: ['faltas_cometidas'] }, paradas: { portero: true, valor: (f) => f.paradas },
};
// VIDA: partidos en los que uno pasa a contar la mitad. FRENO: minutos de lo normal en su puesto que se suman a los suyos. INICIO y BANQUILLO: lo que juega cualquiera que sale de inicio o desde el banquillo; cuentan como dos partidos. Elegidos con los partidos de 2026, siempre pronosticando con los anteriores.
const VIDA = 20; const FRENO = 360; const INICIO = 80; const BANQUILLO = 22; const POCOS = 2; const MINIMO = 3; const CASTIGO = { campo: 300, portero: 200 }; const L = 0.5 ** (1 / VIDA);
const vacio = () => ({ n: 0, w: 0, min: 0, s: new Array(P).fill(0), inicio: 0, minInicio: 0, wInicio: 0, minBanquillo: 0, wBanquillo: 0, puesto: null });
function sumar(e, f) {
  e.n++; e.w = e.w * L + 1; e.min = e.min * L + f.minutos; for (let i = 0; i < P; i++) e.s[i] = e.s[i] * L + valorDe(f, TODOS[i]); e.inicio = e.inicio * L + (f.titular ? 1 : 0); if (f.posicion) e.puesto = f.posicion;
  if (f.titular) { e.minInicio = e.minInicio * L + f.minutos; e.wInicio = e.wInicio * L + 1; } else { e.minBanquillo = e.minBanquillo * L + f.minutos; e.wBanquillo = e.wBanquillo * L + 1; }
}
// Cómo está un jugador. filas: sus partidos con minutos en una competición, del más antiguo al más reciente. null si no hay ninguno con todos los indicadores.
export function estadoJugador(filas) { const e = vacio(); for (const f of filas) if (f.toques != null) sumar(e, f); return e.n ? e : null; }
const porMinuto = (e, normal) => { const suyo = normal[e.puesto] ?? normal.M; return e.s.map((n, i) => (n + FRENO * suyo[i]) / (e.min + FRENO)); };
// Los minutos que se esperan de él si juega. titular: true o false con la alineación oficial; null si aún no ha salido (cuenta cuántas veces sale de inicio).
export const minutosHoy = (e, titular = null) => { const t = titular === null ? e.inicio / e.w : +titular; return (t * (e.minInicio + INICIO * POCOS)) / (e.wInicio + POCOS) + ((1 - t) * (e.minBanquillo + BANQUILLO * POCOS)) / (e.wBanquillo + POCOS); };
// Lo que dice el partido de un jugador en un mercado. yo y el: lo que se espera hoy de su equipo y del rival en cada estadística (ESTADISTICAS, futbol-rival.mjs: 0 goles, 3 tiros, 4 tiros a puerta, 9 posesión, 13 xG, 14 xGOT).
// De él: los minutos, cuántas veces sale de inicio, el acierto en el pase y todos sus indicadores.
const titularidad = (e) => (e.inicio + 0.5 * POCOS) / (e.w + POCOS); const acierto = (tasa) => tasa[ix('pases_ok')] / Math.max(tasa[ix('pases')], 1e-6);
function rasgos(m, tasa, min, sale, yo, el) {
  if (m.portero) return Float64Array.from([el[4] - el[0], el[4], el[3], el[13], el[14], yo[9], min / 90, sale, ...['paradas', 'encajados', 'xga', 'xgota', 'a_cero'].map((k) => tasa[ix(k)] * 90)]);
  const suyo = m.de.reduce((a, k) => a + tasa[ix(k)], 0) * min; return Float64Array.from([min / 90, sale, acierto(tasa), ...tasa.map((t) => t * min), ...yo.map((v) => (v * min) / 90), ...el.map((v) => (v * min) / 90), ...yo.map((v) => v * suyo), ...el.map((v) => v * suyo)]);
}

export const SI_NO = { 92: 1, 257: 1, 354: 1, 350: 1 };
// Lo que dice un mercado, corregido (los de sí o no).
const ajustada = (w, q, n) => (w.ajuste ? curva(aplica(w.ajuste[q], [logit(n)])) : n);
// Mide cuánto cuenta cada cosa. filas: los partidos de todos los jugadores con minutos, en orden, con comp y temporada. esperados: Map partido → Map equipo → lo que se esperaba de él. Devuelve { modelo, casos, error }: antes y con la alineación oficial. error: en el último mes, medido solo con lo de antes: lo que se equivoca el promedio del jugador y lo que se equivoca esto.
const DIA = 864e5; const PRUEBA = 30; const NECESARIOS = 300; const suma = (v) => v.reduce((a, b) => a + b, 0);
export function ajustarJugadores(filas, esperados) {
  const normal = Object.fromEntries(['G', 'D', 'M', 'F'].map((p) => { const l = filas.filter((f) => (f.posicion ?? 'M') === p); const min = suma(l.map((f) => f.minutos)) || 1; return [p, TODOS.map((k) => l.reduce((a, f) => a + valorDe(f, k), 0) / min)]; }));
  const estados = new Map(); const casos = []; for (const f of filas) {
    const k = `${f.jugador_id}|${f.comp}|${f.temporada}`; const e = estados.get(k) || estados.set(k, { ...vacio(), hechos: {} }).get(k); const partido = esperados.get(f.partido_id); const yo = partido?.get(f.equipo_id); const el = partido && [...partido].find(([t]) => t !== f.equipo_id)?.[1]; const portero = (e.puesto ?? f.posicion) === 'G';
    if (e.n >= MINIMO && yo && el && !yo.includes(null) && !el.includes(null)) casos.push({ f, portero, tasa: porMinuto(e, normal), sale: titularidad(e), min: [minutosHoy(e), minutosHoy(e, !!f.titular)], yo, el, promedio: { ...e.hechos }, n: e.n }); sumar(e, f); for (const [m, x] of Object.entries(MERCADOS)) e.hechos[m] = (e.hechos[m] ?? 0) + x.valor(f);
  }
  const medir = (l) => Object.fromEntries(Object.entries(MERCADOS).map(([id, m]) => { const suyos = l.filter((c) => c.portero === !!m.portero && (!m.portero || c.f.titular)); if (suyos.length < NECESARIOS) return [id, null]; const y = [suyos.map((c) => m.valor(c.f))]; const pesos = (q) => { const X = suyos.map((c) => rasgos(m, c.tasa, c.min[q], c.sale, c.yo, c.el)); return regresiones(X, y, Array.from(X[0], (_, i) => (m.portero ? CASTIGO.portero : i ? CASTIGO.campo : 1)))[0]; }; const antes = pesos(0); return [id, [antes, m.portero ? antes : pesos(1)]]; }));
  if (casos.length < 10 * NECESARIOS) return { casos: casos.length };
  // Los de sí o no prometen de más si se miden con los mismos partidos con los que se aprende: se corrigen con lo que pasó en los siguientes (el último tercio).
  const dice = (w, m, c, q) => Math.max(0, aplica(w[q], rasgos(m, c.tasa, c.min[q], c.sale, c.yo, c.el))); const conAjuste = (l) => { const corte = Math.floor((l.length * 2) / 3); const antes = medir(l.slice(0, corte)); const w = medir(l); const despues = l.slice(corte); for (const id of Object.keys(SI_NO)) { if (!antes[id] || !w[id]) continue; const m = MERCADOS[id]; const suyos = despues.filter((c) => !c.portero); w[id].ajuste = [0, 1].map((q) => logistica(suyos.map((c) => [logit(dice(antes[id], m, c, q))]), suyos.map((c) => m.valor(c.f)), 1)); } return w; };
  const corte = Math.max(...casos.map((c) => c.f.inicio)) - PRUEBA * DIA; const viejos = conAjuste(casos.filter((c) => c.f.inicio < corte)); const error = {}; const nuevos = casos.filter((c) => c.f.inicio >= corte); const r3 = (l) => Math.round(1000 * Math.sqrt(suma(l) / l.length)) / 1000;
  for (const [id, m] of Object.entries(MERCADOS)) {
    const l = nuevos.filter((c) => c.portero === !!m.portero && (!m.portero || c.f.titular)); if (!viejos[id] || !l.length) continue; const falla = (f) => r3(l.map((c) => (f(c) - m.valor(c.f)) ** 2)); const hoy = (q) => (c) => ajustada(viejos[id], q, dice(viejos[id], m, c, q)); error[id] = { n: l.length, promedio: falla((c) => c.promedio[id] / c.n), hoy: falla(hoy(0)), once: falla(hoy(1)) };
    if (id in SI_NO) { const g = l.map((c) => [hoy(0)(c), m.valor(c.f)]).filter(([p]) => p >= 0.5); error[id].siNo = g.length ? { n: g.length, dice: Math.round((100 * suma(g.map(([p]) => p))) / g.length), acierta: Math.round((100 * suma(g.map(([, y]) => y))) / g.length) } : null; }
  }
  return { casos: casos.length, error, modelo: { normal, mercados: Object.fromEntries(Object.entries(conAjuste(casos)).map(([id, w]) => [id, w && { pesos: [w[0], w[1]], ajuste: w.ajuste ?? null }])) } };
}
// Lo que se espera hoy de un jugador: { mercado: n } (en los de sí o no, la probabilidad), o null si no se sabe. estado: estadoJugador(). yo y el: los de los dos equipos hoy. titular: como en minutosHoy().
export function pronosticarJugador(modelo, estado, { yo, el, titular = null }) {
  if (!estado || yo.includes(null) || el.includes(null)) return null; const tasa = porMinuto(estado, modelo.normal); const min = minutosHoy(estado, titular); const portero = estado.puesto === 'G';
  return Object.fromEntries(Object.entries(MERCADOS).flatMap(([id, m]) => { const w = modelo.mercados[id]; const q = titular === null ? 0 : 1; if (!w || portero !== !!m.portero) return []; return [[id, ajustada(w, q, Math.max(0, aplica(w.pesos[q], rasgos(m, tasa, min, titularidad(estado), yo, el))))]]; }));
}
